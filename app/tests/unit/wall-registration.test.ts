import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readV2 } from '../../src/main/assets/registrationState'
import { recoverAssetRegistrations, registeredCurrent, registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { writeSettings } from '../../src/main/workbench'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { newSpec } from '../../src/shared/maker/spec'
import { WALL_STEPS } from '../../src/shared/maker/steps'
import { newManifest } from './fixtures/maker/v3'

const asset = 'stone_wall'
const maker = 'art/make/' + asset
const dir = 'assets/characters/' + asset
const at = '2026-11-14T08:00:00.000Z'
const roots = ['wall.json', 'walls-low.png', 'walls.png']
const fixture = join(__dirname, '../../../docs/design/app-update/notes/W5-B8-exp/v4-wall')
let game: string
let status: StatusFile

const production = (file: string) => join(game, maker, file)
const installed = (file: string) => join(game, dir, file)
const preview = () => registrationPreview(game, asset)
const register = (approval?: string) => registerMake(game, asset, { approval })
const record = () => readV2(game, maker, asset)
const todo = () => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null).find(entry => entry.char === asset)
const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value))
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

function reviseLowWall() {
  const path = production('walls-low.png')
  const image = PNG.sync.read(readFileSync(path))
  image.data[0] ^= 2
  const bytes = PNG.sync.write(image)
  writeFileSync(path, bytes)
  return bytes
}

function snapshot() {
  return Object.fromEntries(readdirSync(installed(''), { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => {
      const path = join(file.parentPath, file.name)
      return [path.slice(installed('').length + 1), readFileSync(path)]
    }))
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-wall-registration-'))
  mkdirSync(production('requests'), { recursive: true })
  mkdirSync(production('05-wall'), { recursive: true })
  mkdirSync(dirname(installed('')), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
  const spec = newSpec(asset, { kind: 'wall', wall: { view: 'quarter', tileSize: 32, height: 2, layout: 6 } }, at, [])
  if (!spec.ok) throw new Error('Invalid wall test spec')
  const bytes = JSON.stringify(spec.value)
  writeFileSync(production('spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), char: asset, specSha256: sha256(bytes),
    steps: WALL_STEPS.map(step => ({ id: step.id, file: step.file, gate: step.gate !== null, outDir: step.outDir })) })
  writeFileSync(production('requests/manifest.json'), manifest)
  const checks = [{ id: 'seams', ok: true, detail: '정상' }]
  status = { version: 1, char: asset, updatedAt: at, manifestSha256: sha256(manifest),
    steps: Object.fromEntries(WALL_STEPS.map((step): [string, StepRecord] => [step.id, {
      state: 'done', attempt: 1, startedAt: at, endedAt: at, handled: [], candidates: [], checks, message: null,
      outputs: step.id === '05-wall' ? [...roots, 'walls.aseprite', '05-wall/seams.json'].map(file => ({ file, label: file })) : []
    }])) }
  writeJson(production('status.json'), status)
  writeJson(production('decisions.json'), { version: 1, char: asset, decisions: [] })
  writeJson(production('05-wall/checks.json'), checks)
  writeJson(production('05-wall/seams.json'), { pairs: 0, issues: [] })
  writeFileSync(production('walls.aseprite'), 'wall editor original')
  for (const file of roots) cpSync(join(fixture, file), production(file))
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

it('publishes the three wall roots and puts changes in Todo until reapplied', () => {
  expect(preview()?.state).toBe('new')
  expect(todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('완성') })
  expect(register()).toEqual({ ok: true })
  const before = snapshot()
  expect(Object.keys(before).sort()).toEqual(['.workbench-registration', 'asset.json', ...roots])
  expect(readJson(installed('asset.json'))).toMatchObject({ kind: 'wall', motions: {
    walls: { frameWidth: 192, frameHeight: 80, frameCount: 1 },
    'walls-low': { frameWidth: 192, frameHeight: 32, frameCount: 1 }
  } })
  const first = record()
  expect(first).toMatchObject({ kind: 'wall', revision: 1 })
  expect(Object.keys(first?.files ?? {}).sort()).toEqual(roots)
  expect(todo()).toMatchObject({ place: 'registered', item: null })

  const revised = reviseLowWall()
  expect(preview()?.state).toBe('update')
  expect(registeredCurrent(game, asset, '05-wall')).toBe(false)
  expect(todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('반영') })
  expect(register()).toEqual({ ok: true })
  expect(snapshot()).toEqual({ ...before, 'walls-low.png': revised })
  expect(record()).toMatchObject({ registrationId: first?.registrationId, revision: 2,
    files: { 'walls-low.png': { sha256: sha256(revised) } } })
  expect(registeredCurrent(game, asset, '05-wall')).toBe(true)
  expect(todo()).toMatchObject({ place: 'registered', item: null })
})

it.each(['new', 'update'] as const)('recovers an interrupted wall %s and lets the user retry', state => {
  if (state === 'update') expect(register()).toEqual({ ok: true })
  const before = state === 'update' ? snapshot() : undefined
  const first = record()
  const revised = reviseLowWall()
  expect(registerMake(game, asset, { checkpoint: point => {
    if (point === 'after-publish') throw new Error('interrupted')
  } })).toEqual({ ok: false, message: 'interrupted' })
  expect(readFileSync(installed('walls-low.png'))).toEqual(revised)
  expect(preview()?.state).toBe('recovery-needed')
  expect(todo()?.item).toMatchObject({ group: 'stopped', task: expect.stringContaining('중단') })

  recoverAssetRegistrations([{ path: game }])
  expect(record()).toEqual(first)
  if (before) expect(snapshot()).toEqual(before)
  else expect(existsSync(installed('walls-low.png'))).toBe(false)
  expect(preview()?.state).toBe(state)
  expect(register()).toEqual({ ok: true })
  expect(readFileSync(installed('walls-low.png'))).toEqual(revised)
})

it('adopts proven v1 wall roots and offers to keep or back up an unproven game atlas', () => {
  mkdirSync(installed('05-wall'), { recursive: true })
  for (const file of [...roots, 'walls.aseprite', '05-wall/seams.json']) cpSync(production(file), installed(file))
  const seams = readFileSync(installed('05-wall/seams.json'))
  writeJson(installed('asset.json'), { kind: 'wall', version: 1, motions: {
    walls: { frameWidth: 192, frameHeight: 80, frameCount: 1 },
    'walls-low': { frameWidth: 192, frameHeight: 32, frameCount: 1 }
  } })
  writeJson(production('registered.json'), { version: 1, asset, dir, at, files: { 'seams.json': sha256(seams) } })
  const old = snapshot()
  mkdirSync(production('05-wall/_attempt-1'))
  cpSync(production('05-wall/seams.json'), production('05-wall/_attempt-1/seams.json'))
  for (const file of roots) cpSync(production(file), production('05-wall/_attempt-1/' + file))
  const edited = reviseLowWall()
  writeFileSync(installed('walls-low.png'), edited)
  cpSync(join(fixture, 'walls-low.png'), production('walls-low.png'))
  status.steps['05-wall'].attempt = 2
  status.steps['05-wall'].startedAt = status.steps['05-wall'].endedAt = '2026-11-14T09:00:00.000Z'
  writeJson(production('status.json'), status)

  const migration = preview()
  expect(migration).toMatchObject({ state: 'migrate', approval: expect.any(String) })
  expect(migration?.files).toContainEqual({ path: 'walls.png', detail: expect.stringContaining('_attempt-1') })
  expect(register()).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
  expect(register(migration?.approval)).toEqual({ ok: true })
  const { '.workbench-registration': marker, ...adopted } = snapshot()
  expect(marker).toBeDefined()
  expect(adopted).toEqual({ ...old, 'walls-low.png': edited })
  expect(record()?.preservedLegacyPaths).toEqual(['walls-low.png'])
  const update = preview()
  expect(update).toMatchObject({ state: 'update', choicePaths: ['walls-low.png'], approval: expect.any(String), keepApproval: expect.any(String) })
  const result = register(update?.approval)
  expect(result).toMatchObject({ ok: true, backups: [{ path: 'walls-low.png', backup: expect.any(String) }] })
  if (!result.ok || !result.backups) throw new Error('Expected a wall backup')
  expect(readFileSync(join(game, result.backups[0].backup))).toEqual(edited)
  expect(snapshot()).toEqual({ ...old, '.workbench-registration': marker })
})

it('blocks an atlas whose dimensions disagree with wall.json before writing game files', () => {
  writeFileSync(production('walls-low.png'), PNG.sync.write(new PNG({ width: 192, height: 16 })))
  expect(preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/walls-low\.png.*wall\.json/) })
  expect(register()).toMatchObject({ ok: false })
  expect(existsSync(installed(''))).toBe(false)
})
