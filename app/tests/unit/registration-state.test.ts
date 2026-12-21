import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseV2, pendingRegistration, previewLegacyRegistration, readRegistration, registrationRecordPath, type RegistrationV2 } from '../../src/main/assets/registrationState'
import { executeRegistration, registrationWorkInProgress, syncRegistrationGitignores } from '../../src/main/assets/registrationTransaction'
import { recoverAssetRegistrations, registerMake, registeredCurrent } from '../../src/main/assets/transfer'
import { scanCleanup } from '../../src/main/cleanup'
import { sha256 } from '../../src/main/infra/jsonStore'
import { copyV1RegistrationGame, registrationGameMaterials } from '../fixtures/registration-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('ink-archive', 'ember-miner')

vi.setConfig({ testTimeout: 30_000 })

let game: string
const char = 'hero'
const maker = 'art/make/hero'
const dest = 'assets/characters/hero'
const hash = sha256('tiles')
const legacy = { version: 1, asset: char, dir: dest, at: '2026-11-27T00:00:00.000Z', files: { 'tiles.png': hash } }
const marker = { version: 1, sourceId: 'source1', registrationId: 'registration1' }
const captured: RegistrationV2 = {
  ...legacy, ...marker, version: 2, outputContractVersion: 1, kind: 'material',
  updatedAt: legacy.at, revision: 1, transactionId: 'test1', assetJsonFields: [],
  files: { 'tiles.png': { sha256: hash, role: 'output', writer: 'make', source: 'tiles.png', origin: 'adopted', state: 'active' } }
}

it('only accepts canonical app timestamps in v2 records', () => {
  expect(parseV2(captured, maker, char).at).toBe('2026-11-27T00:00:00.000Z')
  for (const date of ['2026-11-27', '2026-11-27T00:00:00Z', '2026-11-27T00:00:00.000+00:00',
    '2026-W48-5T00:00:00.000Z', '2026-11-27T00:00:00.000Z\n', '2026-02-30T00:00:00.000Z']) {
    expect(() => parseV2({ ...captured, updatedAt: date }, maker, char), date).toThrow('등록 기록의 형식')
  }
})

function put(path: string, value: unknown, root = game) {
  const absolute = join(root, path)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, typeof value === 'string' ? value : JSON.stringify(value))
}

function status(root = game) {
  return readRegistration(root, maker, char, dest)
}

function snapshot(root: string, folder = ''): [string, string][] {
  return readdirSync(join(root, folder), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return [[path, 'directory'] as [string, string], ...snapshot(root, path)]
    const absolute = join(root, path)
    return entry.isFile() ? [[path, `${sha256(readFileSync(absolute))}:${statSync(absolute).mtimeMs}`]] : [[path, 'special']]
  })
}

beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-registration-state-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('adds ignore files at startup only to existing registration work folders', () => {
  const missing = join(game, 'no-registration')
  const partial = join(game, 'locks-only')
  const journals = '.workbench/registration'
  const locks = '.workbench/registration-locks'
  const journal = `${journals}/registration1/test2/journal`
  const custom = '# Existing game rules\n'
  const busy = { animation: () => false, make: () => false }
  mkdirSync(missing)
  put(journal, { maker, dir: dest, state: 'prepared' })
  mkdirSync(join(game, locks))
  put(`${locks}/.gitignore`, custom, partial)
  const before = scanCleanup(game, busy)

  syncRegistrationGitignores([game, missing, partial].map(path => ({ path, id: path, name: path, godotPath: null })))

  for (const folder of [journals, locks]) expect(readFileSync(join(game, folder, '.gitignore'), 'utf8')).toBe('*\n')
  expect(readdirSync(missing)).toEqual([])
  expect(readdirSync(join(partial, '.workbench'))).toEqual(['registration-locks'])
  expect(readFileSync(join(partial, locks, '.gitignore'), 'utf8')).toBe(custom)
  expect(pendingRegistration(game, maker, dest)).toBe(journal)
  put(journal, { maker, dir: dest, state: 'restored' })
  expect(pendingRegistration(game, maker, dest)).toBeUndefined()
  expect(registrationWorkInProgress(game)).toBe(false)
  expect(scanCleanup(game, busy)).toEqual(before)
})

it('attempts startup recovery for every nonterminal registration journal', () => {
  for (const state of ['probing', 'future-state', 'complete', 'restored']) {
    put(`.workbench/registration/registration1/${state}/journal`, { maker, dir: dest, state })
  }
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    recoverAssetRegistrations([{ path: game }])
    expect(warn.mock.calls.map(([, path]) => path).sort()).toEqual([
      join(game, '.workbench/registration/registration1/future-state/journal'),
      join(game, '.workbench/registration/registration1/probing/journal')
    ])
  } finally { warn.mockRestore() }
})

it('recovers an interrupted hard-link probe at startup without changing the installed files', () => {
  const record = registrationRecordPath(maker)
  put(record, captured)
  put(dest + '/.workbench-registration', marker)
  put(dest + '/tiles.png', 'tiles')
  const previousRecord = snapshot(join(game, maker))
  const installed = snapshot(join(game, dest))
  const next = Buffer.from('updated tiles')
  expect(() => executeRegistration(game, {
    maker, record: { ...captured, revision: 2, transactionId: 'test2' },
    previousHash: sha256(readFileSync(join(game, record))),
    writes: [{ path: 'tiles.png', before: hash, bytes: next }], checks: [],
    settingsHash: null, statusHash: null, makerLayoutHash: null, destination: 'existing'
  }, point => {
    if (point === 'after-probe-link') throw new Error('interrupted while probing')
  })).toThrow('interrupted while probing')
  const journal = pendingRegistration(game, maker)!
  const probe: { state: string; name: string } = JSON.parse(readFileSync(join(game, journal), 'utf8'))
  expect(probe.state).toBe('probing')
  expect(existsSync(join(game, dest, probe.name))).toBe(true)

  recoverAssetRegistrations([{ path: game }])
  recoverAssetRegistrations([{ path: game }])

  expect(existsSync(join(game, dirname(journal)))).toBe(false)
  expect(pendingRegistration(game, maker)).toBeUndefined()
  expect(snapshot(join(game, dest))).toEqual(installed)
  expect(snapshot(join(game, maker))).toEqual(previousRecord)
})

it('reads v1, v2 and mixed games, then gives any pending journal or inconsistent link priority', () => {
  expect(status().state).toBe('none')
  put(maker + '/registered.json', legacy)
  expect(status().state).toBe('v1')
  put(dest + '/.workbench-registration', marker)
  expect(status().state).toBe('link-check')
  const record = registrationRecordPath(maker)
  put(record, captured)
  expect(status().state).toBe('v2')
  rmSync(join(game, maker, 'registered.json'))
  expect(status().state).toBe('v2')
  put(record, { ...captured, version: 99 })
  expect(status().state).toBe('recovery-needed')
  for (const field of ['files', 'transactionId']) {
    put(record, Object.fromEntries(Object.entries(captured).filter(([key]) => key !== field)))
    expect(status().state, field).toBe('recovery-needed')
  }
  put(record, captured)
  put(dest + '/.workbench-registration', { ...marker, registrationId: 'other' })
  expect(status().state).toBe('link-check')
  put(dest + '/.workbench-registration', marker)
  put('.workbench/registration/registration1/test2/journal', { maker, dir: dest, state: 'prepared' })
  expect(status()).toMatchObject({ state: 'recovery-needed', journal: '.workbench/registration/registration1/test2/journal' })
})

it('keeps the recorded registration fixed when a copy or move appears at a configured path', () => {
  put(registrationRecordPath(maker), captured)
  put(dest + '/.workbench-registration', marker)
  put('other/hero/.workbench-registration', marker)
  expect(readRegistration(game, maker, char, 'other/hero').state).toBe('copied')
  rmSync(join(game, dest), { recursive: true })
  expect(readRegistration(game, maker, char, 'other/hero').state).toBe('moved')
  put('other/hero/.workbench-registration', { ...marker, sourceId: 'other' })
  expect(readRegistration(game, maker, char, 'other/hero').state).toBe('link-check')
})

it('cannot adopt changed roots even when the exact old bytes remain in a flattened attempt', () => {
  put(maker + '/registered.json', legacy)
  put(maker + '/spec.json', { kind: 'material' })
  put(maker + '/status.json', { steps: { '05-material': { state: 'done', outputs: [{ file: 'tiles.png' }] } } })
  put(dest + '/05-material/tiles.png', 'tiles')
  put(dest + '/tiles.png', 'tiles')
  put(maker + '/05-material/_attempt-1/tiles.png', 'tiles')
  put(maker + '/tiles.png', 'new tiles')
  put(maker + '/material.json', '{}')
  put(dest + '/material.json', '{}')
  const preview = previewLegacyRegistration(game, maker, char, dest)
  expect(preview).toMatchObject({ step: '05-material', files: expect.arrayContaining([
    { path: 'tiles.png', state: 'unproven', candidates: ['05-material/_attempt-1/tiles.png'] },
    expect.objectContaining({ path: 'material.json', state: 'adopt' })
  ]) })
  expect(preview.issues).toHaveLength(1)
})

it('previews the original 16 without creating or changing a file', () => {
  let count = 0
  let rootCount = 0
  let staticMotions = 0
  for (const [name, asset] of registrationGameMaterials) {
    const root = join(game, name)
    copyV1RegistrationGame(name, root, asset)
    const before = snapshot(root)
    for (const char of readdirSync(join(root, 'art/make'))) {
      if (!before.some(([path]) => path === `art/make/${char}/registered.json`)) continue
      const folder = 'art/make/' + char
      const path = 'assets/characters/' + char
      expect(readRegistration(root, folder, char, path).state).toBe('v1')
      const preview = previewLegacyRegistration(root, folder, char, path)
      expect(preview.issues, char).toEqual([])
      rootCount += preview.files.filter(file => file.state === 'adopt' && !file.path.includes('/')).length
      if (preview.kind !== 'character') staticMotions += preview.assetJsonFields.length / 3
      count++
    }
    expect(snapshot(root)).toEqual(before)
  }
  expect({ count, rootCount, staticMotions }).toEqual({ count: 16, rootCount: 34, staticMotions: 12 })
})

it.skipIf(!process.env.WB_D1_OLD_TRANSFER)('runs the pinned old writer for each D1 asset and rechecks v2 paths', async () => {
  // The notes give the command that places the exact old transfer module beside its imports.
  const old = await import('../../src/main/assets/' + process.env.WB_D1_OLD_TRANSFER) as typeof import('../../src/main/assets/transfer')
  for (const [id, finalStep, imports] of [
    ['ore_cart', '05-prop', []],
    ['mine_tiles16', '05-tileset', ['lower.png.import', 'tiles.png.import']],
    ['rock_crab', '04-touch', ['unlisted.png.import']]
  ] as const) {
    const folder = 'art/make/' + id
    const path = 'assets/characters/' + id
    const copy = join(game, id)
    copyV1RegistrationGame('ember-miner', copy, id, ['.workbench', 'palettes', folder, path])
    // Godot generates these local sidecars, so they are not in the pinned game commit.
    for (const file of imports) put(`${path}/${finalStep}/${file}`, '; Godot import sidecar\n', copy)
    const v1Path = `${folder}/registered.json`
    const v1 = JSON.parse(readFileSync(join(copy, v1Path), 'utf8')) as { files: Record<string, string> }
    if (id === 'rock_crab') {
      const listed = 'base.png.import'
      const bytes = '; Godot import sidecar already recorded by v1\n'
      put(`${path}/${finalStep}/${listed}`, bytes, copy)
      put(`${folder}/${finalStep}/${listed}`, bytes, copy)
      v1.files[listed] = sha256(bytes)
      put(v1Path, v1, copy)
    }
    const preview = previewLegacyRegistration(copy, folder, id, path)
    expect(preview.issues).toEqual([])
    const files = Object.fromEntries(preview.files.flatMap(file => file.state === 'adopt' ? [[file.path, file.record]] : []))
    const v2 = { ...captured, asset: id, dir: path, kind: preview.kind, files, assetJsonFields: preview.assetJsonFields }
    const record = registrationRecordPath(folder)
    put(record, v2, copy)
    put(path + '/.workbench-registration', marker, copy)
    const before = readFileSync(join(copy, record))
    const extras = snapshot(join(copy, path, finalStep)).filter(([name, type]) => type !== 'directory' && name.endsWith('.import') && !(name in v1.files))
    expect(extras.map(([name]) => name)).toEqual(imports)
    const oldResult = old.registerMake(copy, id)
    expect(oldResult.ok, oldResult.ok ? undefined : oldResult.message).toBe(true)
    expect(readFileSync(join(copy, record))).toEqual(before)
    expect(readRegistration(copy, folder, id, path).state).toBe('v2')
    expect(registeredCurrent(copy, id, finalStep)).toBe(true)
    if (id !== 'rock_crab') continue
    const edit = '04-touch/base.aseprite'
    const gameOnlyEdit = path + '/04-touch/my-tiles.aseprite'
    put(gameOnlyEdit, 'game-only edit', copy)
    put(folder + '/' + edit, 'new maker edit', copy)
    expect(old.registerMake(copy, id)).toEqual({ ok: true })
    expect(readFileSync(join(copy, path, edit), 'utf8')).toBe('new maker edit')
    expect(existsSync(join(copy, gameOnlyEdit))).toBe(false)
    expect(readFileSync(join(copy, record))).toEqual(before)
    expect(registeredCurrent(copy, id, finalStep)).toBe(false)
    expect(registerMake(copy, id).ok).toBe(false)
  }
})
