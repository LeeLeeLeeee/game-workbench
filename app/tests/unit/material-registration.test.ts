import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, openSync, cpSync, existsSync, ftruncateSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { rolldown } from 'rolldown'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { StatusFile } from '../../src/shared/maker/files'
import type { AssetManifest } from '../../src/shared/types'
import { materialRegistrationPreview, recoverMaterialRegistrations, registerMake, restoreMaterialRegistration } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { sha256 } from '../../src/main/infra/jsonStore'
import { readRegistration, readV2, REGISTRATION_MARKER } from '../../src/main/assets/registrationState'
import { registrationWorkInProgress, saveRegistrationSettings, withRegistrationLock } from '../../src/main/assets/registrationTransaction'
import { readSettings } from '../../src/main/workbench'
import { copyAsV1RegistrationGame, copyV1RegistrationGame, registrationGameMaterials, skipUnlessRegistrationGames, type RegistrationGame } from '../fixtures/registration-game'

const fault = vi.hoisted(() => ({
  read: undefined as undefined | ((path: string) => void),
  link: undefined as undefined | ((path: string) => void),
  linked: undefined as undefined | ((from: string, to: string) => void),
  rename: undefined as undefined | ((from: string, to: string) => void),
  directory: undefined as undefined | ((path: string) => void),
  opened: undefined as undefined | ((path: string) => void)
}))
const psOptions = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async importOriginal => {
  const child = await importOriginal<typeof import('node:child_process')>()
  return {
    ...child,
    spawnSync(...args: Parameters<typeof child.spawnSync>) {
      if (args[0] === '/bin/ps') psOptions({ TZ: args[2]?.env?.TZ, LC_ALL: args[2]?.env?.LC_ALL })
      return child.spawnSync(...args)
    }
  }
})
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    readFileSync(...args: Parameters<typeof fs.readFileSync>) {
      const bytes = fs.readFileSync(...args)
      fault.read?.(String(args[0]))
      return bytes
    },
    linkSync(from: string, to: string) {
      fault.link?.(String(to))
      fs.linkSync(from, to)
      fault.linked?.(from, to)
    },
    renameSync(from: string, to: string) {
      fault.rename?.(from, to)
      return fs.renameSync(from, to)
    },
    mkdirSync(path: string, options?: Parameters<typeof fs.mkdirSync>[1]) {
      const result = fs.mkdirSync(path, options)
      fault.directory?.(String(path))
      return result
    },
    openSync(...args: Parameters<typeof fs.openSync>) {
      const fd = fs.openSync(...args)
      try {
        fault.opened?.(String(args[0]))
        return fd
      } catch (error) {
        fs.closeSync(fd)
        throw error
      }
    }
  }
})

const copies: string[] = []
afterEach(() => {
  fault.read = fault.link = fault.linked = fault.rename = fault.directory = fault.opened = undefined
  psOptions.mockClear()
  vi.unstubAllEnvs()
  for (const path of copies.splice(0)) rmSync(path, { recursive: true, force: true })
})

function fixture(name: RegistrationGame = 'ink-archive', asset = 'archive_floor', full = false) {
  const game = mkdtempSync(join(tmpdir(), 'wb-material-'))
  copies.push(game)
  const maker = 'art/make/' + asset
  const dest = 'assets/characters/' + asset
  copyV1RegistrationGame(name, game, asset, full ? ['.'] : [maker, dest, '.workbench/settings.json', 'palettes'])
  return { game, asset, maker, dest }
}

function snapshot(path: string, timestamps = false): Record<string, string> {
  return Object.fromEntries(readdirSync(path, { recursive: true, withFileTypes: true }).filter(file => file.isFile())
    .map(file => {
      const full = join(file.parentPath, file.name)
      return [full.slice(path.length + 1), readFileSync(full).toString('base64') + (timestamps ? ':' + statSync(full).mtimeMs : '')]
    }))
}

function changePixel(path: string) {
  const png = PNG.sync.read(readFileSync(path))
  png.data[0] ^= 1
  writeFileSync(path, PNG.sync.write(png))
}

function prepareNewWithPose(path: string, listOutput = false) {
  const { game, maker, dest, asset } = fixture()
  const layout = JSON.parse(readFileSync(join(game, dest, 'asset.json'), 'utf8')) as AssetManifest
  rmSync(join(game, dest), { recursive: true })
  unlinkSync(join(game, maker, 'registered.json'))
  const source = join(game, maker, path)
  mkdirSync(dirname(source), { recursive: true })
  cpSync(join(game, maker, 'tiles.png'), source)
  layout.motions.tiles.keyPoses = { file: path, columns: 1, frames: [1] }
  const layoutPath = join(game, maker, 'asset.json')
  writeFileSync(layoutPath, JSON.stringify(layout))
  if (listOutput) {
    const statusPath = join(game, maker, 'status.json')
    const status = JSON.parse(readFileSync(statusPath, 'utf8')) as StatusFile
    status.steps['05-material'].outputs.push({ file: path, label: '선택 자세' })
    writeFileSync(statusPath, JSON.stringify(status))
  }
  return { game, maker, dest, asset, source, layoutPath, layout }
}

function migrate(game: string, asset: string) {
  const preview = materialRegistrationPreview(game, asset)!
  expect(preview.state, preview.reason).toBe('migrate')
  expect(registerMake(game, asset)).toMatchObject({ ok: false })
  expect(registerMake(game, asset, { approval: preview.approval })).toEqual({ ok: true })
}

function taskFor(game: string, asset: string) {
  return makeEntries('test', game, () => null, new Date().toISOString(), false, () => null).find(entry => entry.char === asset)
}

for (const [name, asset] of registrationGameMaterials) {
  const material = it.skipIf(skipUnlessRegistrationGames(name))
  material(`copies a migrated ${name}/${asset} back to the v1 fixture state`, () => {
    const { game, maker, dest } = fixture(name, asset)
    const v1 = snapshot(game)
    migrate(game, asset)
    expect(readRegistration(game, maker, asset, dest).state).toBe('v2')
    const migrated = snapshot(game, true)

    const copy = mkdtempSync(join(tmpdir(), 'wb-material-'))
    copies.push(copy)
    copyAsV1RegistrationGame(game, copy, asset)
    const restored = snapshot(copy)
    expect(Object.keys(restored).sort()).toEqual(Object.keys(v1).sort())
    expect(restored).toEqual(v1)
    expect(materialRegistrationPreview(copy, asset)?.state).toBe('migrate')
    expect(snapshot(game, true)).toEqual(migrated)
  })

  material(`migrates ${name}/${asset} without copying and publishes the changed root PNG only`, () => {
    const { game, maker, dest } = fixture(name, asset, true)
    const root = join(game, dest)
    writeFileSync(join(root, 'my-tiles.aseprite'), 'manual editor file')
    writeFileSync(join(root, 'tiles.png.import'), 'manual import')
    const before = snapshot(root, true)
    const v1 = readFileSync(join(game, maker, 'registered.json'))
    expect(taskFor(game, asset)).toMatchObject({ place: 'todo', item: { group: 'review', task: expect.stringContaining('이전하세요') } })
    migrate(game, asset)
    const after = snapshot(root, true)
    expect(Object.keys(after).filter(key => !(key in before))).toEqual(['.workbench-registration'])
    expect(Object.fromEntries(Object.entries(after).filter(([key]) => key in before))).toEqual(before)
    const recordPath = join(game, maker, 'registered-v2.json')
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
    expect(taskFor(game, asset)).toMatchObject({ place: 'registered', item: null })
    const noOp = snapshot(game, true)
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(snapshot(game, true)).toEqual(noOp)
    changePixel(join(game, maker, 'tiles.png'))
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'update' })
    expect(taskFor(game, asset)).toMatchObject({ place: 'todo', item: { group: 'review', task: expect.stringContaining('반영하세요') } })
    expect(registerMake(game, asset)).toEqual({ ok: true })
    const updated = snapshot(root, true)
    expect(Object.keys(updated).filter(key => updated[key] !== after[key])).toEqual(['tiles.png'])
    expect(readFileSync(join(root, 'tiles.png'))).toEqual(readFileSync(join(game, maker, 'tiles.png')))
    expect(readFileSync(join(game, maker, 'registered.json'))).toEqual(v1)
    expect(JSON.parse(readFileSync(recordPath, 'utf8')).revision).toBe(2)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
  })
}

describe.skipIf(skipUnlessRegistrationGames('ink-archive'))('material v2 registration', () => {
  let runnerDir: string
  let runner: string
  beforeAll(async () => {
    runnerDir = mkdtempSync(join(tmpdir(), 'wb-material-process-'))
    runner = join(runnerDir, 'register.cjs')
    const bundle = await rolldown({
      input: resolve('tests/unit/fixtures/material-registration-process.ts'),
      platform: 'node',
      external: id => !id.startsWith('.') && !isAbsolute(id)
    })
    try { await bundle.write({ file: runner, format: 'cjs' }) } finally { await bundle.close() }
  })
  afterAll(() => { if (runnerDir) rmSync(runnerDir, { recursive: true, force: true }) })

  it('installs only the contract and recognizes independent missing-file repair', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    expect(materialRegistrationPreview(game, asset)?.state).toBe('new')
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(readdirSync(join(game, dest)).sort()).toEqual(['.workbench-registration', 'asset.json', 'material.json', 'tiles.png'])
    expect(existsSync(join(game, maker, 'registered.json'))).toBe(false)
    unlinkSync(join(game, dest, 'tiles.png'))
    const preview = materialRegistrationPreview(game, asset)!
    expect(preview.state).toBe('repair')
    expect(registerMake(game, asset)).toMatchObject({ ok: false })
    expect(registerMake(game, asset, { approval: preview.approval })).toEqual({ ok: true })
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
  })

  it('keeps first-registration journals and claims out of Git status', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    const git = (...args: string[]) => {
      const result = spawnSync('git', ['-c', 'core.excludesFile=/dev/null', ...args], { timeout: 10_000, killSignal: 'SIGKILL', cwd: game, encoding: 'utf8' })
      expect(result.status, result.stderr).toBe(0)
      return result.stdout
    }
    git('init', '--quiet', '--template=')
    const workbenchIgnore = join(game, '.workbench/.gitignore')
    const rules = 'runs/\nattempts/\n# game rules\n'
    writeFileSync(workbenchIgnore, rules)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('new')
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
    expect(readFileSync(workbenchIgnore, 'utf8')).toBe(rules)
    const paths = ['.workbench/registration', '.workbench/registration-locks']
    expect(git('status', '--porcelain', '--', ...paths)).toBe('')
    withRegistrationLock(game, maker, dest, () => {
      expect(registrationWorkInProgress(game, maker, dest)).toBe(true)
      expect(git('status', '--porcelain', '--untracked-files=all', '--', ...paths)).toBe('')
    })
    expect(registrationWorkInProgress(game, maker, dest)).toBe(false)
    for (const path of paths) expect(existsSync(join(game, path, '.gitignore'))).toBe(true)
  })

  it('reinstalls a deleted game folder from the latest confirmed material', async () => {
    const { searchRegistration } = await import('../../src/main/assets/registrationSearch')
    const { game, asset, maker, dest, layoutPath } = prepareNewWithPose('references/front.png')
    expect(registerMake(game, asset)).toEqual({ ok: true })
    const previous = readV2(game, maker, asset)!
    expect(previous.files).toHaveProperty(['references/front.png'])
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(layoutPath)
    changePixel(join(game, maker, 'tiles.png'))
    await searchRegistration(game, asset, 'start')

    expect(readRegistration(game, maker, asset, dest).state).toBe('removed')
    expect(materialRegistrationPreview(game, asset)).toMatchObject({
      state: 'reinstall', reason: expect.stringContaining('게임에서 빠졌습니다')
    })
    expect(taskFor(game, asset)).toMatchObject({
      place: 'todo', item: { group: 'review', task: expect.stringContaining('다시 넣으세요') }
    })
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(readdirSync(join(game, dest)).sort()).toEqual([REGISTRATION_MARKER, 'asset.json', 'material.json', 'tiles.png'])
    const next = readV2(game, maker, asset)!
    expect(next).toMatchObject({
      sourceId: previous.sourceId, registrationId: previous.registrationId, dir: dest,
      at: previous.at, revision: previous.revision + 1
    })
    expect(next.transactionId).not.toBe(previous.transactionId)
    expect(Object.keys(next.files).sort()).toEqual(['material.json', 'tiles.png'])
    for (const name of Object.keys(next.files)) {
      const bytes = readFileSync(join(game, dest, name))
      expect(bytes).toEqual(readFileSync(join(game, maker, name)))
      expect(next.files[name].sha256).toBe(sha256(bytes))
    }
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
  })

  it('blocks an occupied markerless folder and reinstalls into an empty one', async () => {
    const { searchRegistration } = await import('../../src/main/assets/registrationSearch')
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    unlinkSync(join(game, dest, REGISTRATION_MARKER))
    const before = snapshot(join(game, dest), true)
    const record = readV2(game, maker, asset)
    expect(readRegistration(game, maker, asset, dest).state).toBe('link-check')
    expect(materialRegistrationPreview(game, asset)?.state).toBe('blocked')
    expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('등록 표식') })
    expect(snapshot(join(game, dest), true)).toEqual(before)
    rmSync(join(game, dest), { recursive: true })
    mkdirSync(join(game, dest))
    await searchRegistration(game, asset, 'start')
    const inode = statSync(join(game, dest)).ino
    expect(readRegistration(game, maker, asset, dest).state).toBe('removed')
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(statSync(join(game, dest)).ino).toBe(inode)
    expect(readV2(game, maker, asset)).toMatchObject({ registrationId: record?.registrationId, revision: 2 })
  })

  it('finds the matching marker under a renamed sibling instead of registering a duplicate', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const record = readV2(game, maker, asset)
    const sibling = join(dirname(dest), asset + '_renamed')
    renameSync(join(game, dest), join(game, sibling))
    const before = snapshot(game, true)
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'blocked', reason: expect.stringContaining(sibling) })
    expect(registerMake(game, asset)).toMatchObject({ ok: false })
    expect(snapshot(game, true)).toEqual(before)
    expect(readV2(game, maker, asset)).toEqual(record)
  })

  it('rolls back interrupted publication of a reinstalled material', async () => {
    const { searchRegistration } = await import('../../src/main/assets/registrationSearch')
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const previous = readV2(game, maker, asset)
    rmSync(join(game, dest), { recursive: true })
    await searchRegistration(game, asset, 'start')
    const result = registerMake(game, asset, { checkpoint(point) {
      if (point === 'after-publish') throw new Error('interrupted after publish')
    } })
    expect(result).toEqual({ ok: false, message: 'interrupted after publish' })
    expect(materialRegistrationPreview(game, asset)?.state).toBe('recovery-needed')
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(existsSync(join(game, dest))).toBe(false)
    expect(readV2(game, maker, asset)).toEqual(previous)
    await searchRegistration(game, asset, 'start')
    expect(materialRegistrationPreview(game, asset)?.state).toBe('reinstall')
    expect(registerMake(game, asset)).toEqual({ ok: true })
  })

  it('requires the deleted destination to stay absent until reinstallation publishes', async () => {
    const { searchRegistration } = await import('../../src/main/assets/registrationSearch')
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const previous = readV2(game, maker, asset)
    rmSync(join(game, dest), { recursive: true })
    await searchRegistration(game, asset, 'start')
    const result = registerMake(game, asset, { checkpoint(point) {
      if (point === 'before-publish') mkdirSync(join(game, dest))
    } })
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('같은 ID') })
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(readdirSync(join(game, dest))).toEqual([])
    expect(readV2(game, maker, asset)).toEqual(previous)
    await searchRegistration(game, asset, 'start')
    expect(materialRegistrationPreview(game, asset)?.state).toBe('reinstall')
  })

  it('marks an edited game PNG as blocked without claiming or changing it', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const target = join(game, dest, 'tiles.png')
    changePixel(target)
    const edited = readFileSync(target)
    const path = join(game, maker, 'registered-v2.json')
    const record = readFileSync(path)
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('게임에서 변경') })
    expect(taskFor(game, asset)).toMatchObject({ place: 'todo', item: { group: 'stopped' } })
    expect(registerMake(game, asset)).toMatchObject({ ok: false })
    expect(readFileSync(target)).toEqual(edited)
    expect(readFileSync(path)).toEqual(record)
  })

  it('updates the PNG while preserving unrelated edits and their last installed hash', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const target = join(game, dest, 'material.json')
    const edited = { ...JSON.parse(readFileSync(target, 'utf8')), customNote: 'in-game metadata' }
    writeFileSync(target, JSON.stringify(edited))
    const ledger = join(game, maker, 'registered-v2.json')
    const installed = JSON.parse(readFileSync(ledger, 'utf8')).files['material.json']
    const source = join(game, maker, 'tiles.png')
    changePixel(source)
    const preview = materialRegistrationPreview(game, asset)
    expect(preview).toMatchObject({ state: 'update' })
    expect(preview?.files).toContainEqual({ path: 'material.json', detail: '게임에서 변경' })
    expect(taskFor(game, asset)).toMatchObject({ place: 'todo', item: { group: 'review' } })
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(readFileSync(join(game, dest, 'tiles.png'))).toEqual(readFileSync(source))
    expect(readFileSync(target, 'utf8')).toBe(JSON.stringify(edited))
    expect(JSON.parse(readFileSync(ledger, 'utf8')).files['material.json']).toEqual(installed)
  })

  it('rejects stale migration approval when the game layout changes', () => {
    const { game, asset, maker, dest } = fixture()
    const preview = materialRegistrationPreview(game, asset)!
    const layout = join(game, dest, 'asset.json')
    writeFileSync(layout, readFileSync(layout, 'utf8') + '\n')
    expect(registerMake(game, asset, { approval: preview.approval })).toMatchObject({ ok: false })
    expect(existsSync(join(game, maker, 'registered-v2.json'))).toBe(false)
    expect(existsSync(join(game, dest, '.workbench-registration'))).toBe(false)
    migrate(game, asset)
  })

  it('keeps other motion metadata when the automatic tiles width changes', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const layoutPath = join(game, dest, 'asset.json')
    const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
    layout.customNote = 'in-game metadata'
    layout.motions.tiles.durations = [70]
    layout.motions.manual = { frameWidth: 1, frameHeight: 1, frameCount: 1, loop: true }
    writeFileSync(layoutPath, JSON.stringify(layout))
    const specPath = join(game, maker, 'spec.json')
    const spec = JSON.parse(readFileSync(specPath, 'utf8'))
    spec.material.variants = 2
    writeFileSync(specPath, JSON.stringify(spec))
    const materialPath = join(game, maker, 'material.json')
    const material = JSON.parse(readFileSync(materialPath, 'utf8'))
    material.variants = 2
    material.seams.push(material.seams[0])
    writeFileSync(materialPath, JSON.stringify(material))
    const png = new PNG({ width: 64, height: 32 })
    writeFileSync(join(game, maker, 'tiles.png'), PNG.sync.write(png))
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'update' })
    expect(registerMake(game, asset)).toEqual({ ok: true })
    layout.motions.tiles.frameWidth = 64
    expect(JSON.parse(readFileSync(layoutPath, 'utf8'))).toEqual(layout)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
  })

  it.each([
    'before-originals', 'after-originals', 'before-publish', 'after-publish', 'before-commit', 'after-commit'
  ])('blocks writing after SIGKILL at %s until the next app start recovers', point => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const target = join(game, dest, 'tiles.png')
    const original = readFileSync(target)
    const external = join(game, dest, 'my-tiles.aseprite')
    writeFileSync(external, 'independent editor file')
    changePixel(join(game, maker, 'tiles.png'))
    const changed = readFileSync(join(game, maker, 'tiles.png'))
    const interrupted = spawnSync(process.execPath, [runner, game, asset, point], {
      env: { ...process.env, NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
    })
    expect(interrupted.signal, interrupted.stderr).toBe('SIGKILL')
    const recovery = materialRegistrationPreview(game, asset)!
    expect(recovery.state).toBe('recovery-needed')
    expect(taskFor(game, asset)).toMatchObject({ place: 'todo', item: { group: 'stopped' } })
    const backup = join(game, recovery.journal!, '../originals/0')
    expect(readFileSync(point === 'before-originals' ? target : backup)).toEqual(original)
    const revision = () => JSON.parse(readFileSync(join(game, maker, 'registered-v2.json'), 'utf8')).revision
    const committed = point === 'after-commit'
    expect(revision()).toBe(committed ? 2 : 1)
    expect(registerMake(game, asset)).toMatchObject({ ok: false })
    const restarted = spawnSync(process.execPath, [runner, game, asset, 'restart'], {
      env: { ...process.env, NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
    })
    expect(restarted.status, restarted.stderr).toBe(0)
    expect(materialRegistrationPreview(game, asset)?.state).toBe(committed ? 'current' : 'update')
    expect(taskFor(game, asset)).toMatchObject(committed
      ? { place: 'registered', item: null }
      : { place: 'todo', item: { group: 'review' } })
    expect(readFileSync(target)).toEqual(committed ? changed : original)
    expect(readFileSync(external, 'utf8')).toBe('independent editor file')
    expect(revision()).toBe(committed ? 2 : 1)
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(revision()).toBe(2)
    expect(readFileSync(target)).toEqual(changed)
  })

  it('keeps an external file when recovering a first install interrupted after publication', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    const interrupted = spawnSync(process.execPath, [runner, game, asset, 'after-publish'], {
      env: { ...process.env, NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
    })
    expect(interrupted.signal, interrupted.stderr).toBe('SIGKILL')
    const external = join(game, dest, 'my-tiles.aseprite')
    writeFileSync(external, 'independent editor file')
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(existsSync(join(game, maker, 'registered-v2.json'))).toBe(false)
    expect(readdirSync(join(game, dest))).toEqual(['my-tiles.aseprite'])
    expect(materialRegistrationPreview(game, asset)?.state).toBe('blocked')
    unlinkSync(external)
    // The folder remains after recovery because it held the user's file.
    rmdirSync(join(game, dest))
    expect(registerMake(game, asset)).toEqual({ ok: true })
  })

  it('resumes cancellation after archiving an editor replacement of a first publication', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    expect(registerMake(game, asset, { checkpoint: point => {
      if (point === 'after-publish') throw new Error(point)
    } })).toEqual({ ok: false, message: 'after-publish' })
    const target = join(game, dest, 'tiles.png')
    const edited = PNG.sync.read(readFileSync(target))
    edited.data[0] ^= 2
    const bytes = PNG.sync.write(edited)
    writeFileSync(target + '.save', bytes)
    renameSync(target + '.save', target)
    recoverMaterialRegistrations([{ path: game }])
    const first = materialRegistrationPreview(game, asset)!
    expect(first).toMatchObject({ state: 'recovery-needed', conflict: { cancelRegistration: true, current: dest + '/tiles.png' } })
    expect(readFileSync(target)).toEqual(bytes)

    const selected = join(game, dirname(first.journal!), 'originals', `selected-0-${first.conflict!.token}`)
    fault.linked = (_from, to) => {
      if (to.endsWith(`/originals/selected-0-${first.conflict!.token}`)) throw new Error('stop after linking the archived edit')
    }
    expect(restoreMaterialRegistration(game, asset, { token: first.conflict!.token, use: 'archive' }))
      .toEqual({ ok: false, message: 'stop after linking the archived edit' })
    expect(readFileSync(selected)).toEqual(bytes)
    expect(existsSync(target)).toBe(false)
    fault.linked = undefined

    recoverMaterialRegistrations([{ path: game }])
    expect(materialRegistrationPreview(game, asset)?.state).toBe('new')
    expect(JSON.parse(readFileSync(join(game, first.journal!), 'utf8')).state).toBe('restored')
    expect(existsSync(join(game, dest))).toBe(false)
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(readFileSync(selected)).toEqual(bytes)
    expect(readFileSync(target)).toEqual(readFileSync(join(game, maker, 'tiles.png')))
  })

  it('refuses to overwrite a file saved at the destination while the original is stored', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const target = join(game, dest, 'tiles.png')
    const original = readFileSync(target)
    changePixel(join(game, maker, 'tiles.png'))
    expect(registerMake(game, asset, { checkpoint: point => {
      if (point === 'after-originals') writeFileSync(target, 'external write')
    } })).toMatchObject({ ok: false })
    const recovery = materialRegistrationPreview(game, asset)!
    expect(recovery.state).toBe('recovery-needed')
    expect(readFileSync(join(game, recovery.journal!, '../originals/0'))).toEqual(original)
    expect(restoreMaterialRegistration(game, asset)).toMatchObject({ ok: false })
    expect(readFileSync(target, 'utf8')).toBe('external write')
    unlinkSync(target)
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(readFileSync(target)).toEqual(original)
    expect(registerMake(game, asset)).toEqual({ ok: true })
  })
  function interruptedUpdate(point: 'after-publish' | 'after-originals' | 'after-commit' = 'after-publish') {
    const data = fixture()
    const { game, asset, maker, dest } = data
    migrate(game, asset)
    const target = join(game, dest, 'tiles.png')
    const original = readFileSync(target)
    changePixel(join(game, maker, 'tiles.png'))
    expect(registerMake(game, asset, { checkpoint: reached => {
      if (reached === point) throw new Error('interrupted')
    } })).toMatchObject({ ok: false, message: 'interrupted' })
    return { ...data, target, original }
  }

  it('does not restore a prior v2 file into a folder with another registration marker', () => {
    const { game, asset, dest, target, original } = interruptedUpdate('after-originals')
    const marker = join(game, dest, REGISTRATION_MARKER)
    const foreign = JSON.stringify({ version: 1, sourceId: randomUUID(), registrationId: randomUUID() })
    writeFileSync(marker, foreign)
    const journal = materialRegistrationPreview(game, asset)!.journal!
    const backup = join(game, dirname(journal), 'originals/0')
    recoverMaterialRegistrations([{ path: game }])
    expect(existsSync(target)).toBe(false)
    expect(readFileSync(marker, 'utf8')).toBe(foreign)
    expect(readFileSync(backup)).toEqual(original)
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'recovery-needed', journal })
  })

  it('keeps recovery open when a newly created destination moves with its published files', () => {
    const { game, asset, maker, dest } = fixture()
    const folder = join(game, dest)
    const moved = folder + '.moved'
    rmSync(folder, { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    expect(registerMake(game, asset, { checkpoint: point => {
      if (point === 'after-publish') throw new Error(point)
    } })).toEqual({ ok: false, message: 'after-publish' })
    const journal = materialRegistrationPreview(game, asset)!.journal!
    renameSync(folder, moved)
    recoverMaterialRegistrations([{ path: game }])
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'recovery-needed', journal })
    expect(existsSync(folder)).toBe(false)
    expect(readFileSync(join(moved, 'tiles.png'))).toEqual(readFileSync(join(game, maker, 'tiles.png')))
    expect(existsSync(join(moved, REGISTRATION_MARKER))).toBe(true)
    renameSync(moved, folder)
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(existsSync(folder)).toBe(false)
  })

  it('keeps an independent copy with the contents and name of the registration temporary file', () => {
    const { game, asset, maker } = interruptedUpdate('after-commit')
    const record = join(game, maker, 'registered-v2.json')
    const temporary = join(game, maker, `.registered-v2-${readV2(game, maker, asset)!.transactionId}`)
    cpSync(record, temporary)
    const inode = statSync(temporary).ino
    expect(inode).not.toBe(statSync(record).ino)
    recoverMaterialRegistrations([{ path: game }])
    expect(existsSync(temporary)).toBe(true)
    expect(statSync(temporary).ino).toBe(inode)
    expect(readFileSync(temporary)).toEqual(readFileSync(record))
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
  })

  it('offers to keep only the edited game file after a committed first registration', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    expect(registerMake(game, asset, { checkpoint: point => {
      if (point === 'after-commit') throw new Error(point)
    } })).toEqual({ ok: false, message: 'after-commit' })
    const target = join(game, dest, 'tiles.png')
    changePixel(target)
    const current = readFileSync(target)
    recoverMaterialRegistrations([{ path: game }])
    const recovery = materialRegistrationPreview(game, asset)!
    expect(recovery).toMatchObject({ state: 'recovery-needed', conflict: { current: dest + '/tiles.png' } })
    expect(recovery.conflict!.original).toBeUndefined()
    expect(restoreMaterialRegistration(game, asset, { token: recovery.conflict!.token, use: 'original' }).ok).toBe(false)
    expect(restoreMaterialRegistration(game, asset, { token: recovery.conflict!.token, use: 'current' })).toMatchObject({
      ok: true, message: expect.stringContaining('게임에서 변경한 파일을 유지했습니다.')
    })
    expect(readFileSync(target)).toEqual(current)
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'update' })
    expect(registerMake(game, asset)).toEqual({ ok: true })
  })

  it.each(['originals/0', 'originals/rollback-0'])('does not overwrite an occupied %s during the move', slot => {
    const data = slot.includes('rollback') ? interruptedUpdate() : fixture()
    const { game, asset, maker } = data
    if (slot === 'originals/0') {
      migrate(game, asset)
      changePixel(join(game, maker, 'tiles.png'))
    }
    let collision = ''
    const occupy = (path: string) => {
      if (!path.endsWith('/' + slot)) return
      collision = path
      writeFileSync(path, 'external file in originals', { flag: 'wx' })
    }
    fault.link = occupy
    fault.rename = (_from, to) => occupy(to)
    const result = slot.includes('rollback') ? restoreMaterialRegistration(game, asset) : registerMake(game, asset)
    expect(result).toMatchObject({ ok: false })
    expect(readFileSync(collision, 'utf8')).toBe('external file in originals')
    expect(restoreMaterialRegistration(game, asset)).toMatchObject({ ok: false })
    expect(readFileSync(collision, 'utf8')).toBe('external file in originals')
    fault.link = fault.rename = undefined
    unlinkSync(collision)
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
  })

  it.each(['backup', 'capture'])('keeps both files if the %s name is replaced after linking', replaced => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const original = readFileSync(join(game, dest, 'tiles.png'))
    changePixel(join(game, maker, 'tiles.png'))
    let paths: [string, string] | undefined
    fault.linked = (from, to) => {
      if (!to.endsWith('/originals/0')) return
      paths = [from, to]
      const path = replaced === 'backup' ? to : from
      unlinkSync(path)
      writeFileSync(path, 'replacement')
    }
    expect(registerMake(game, asset).ok).toBe(false)
    expect(paths).toBeDefined()
    const [capture, backup] = paths!
    expect(readFileSync(capture)).toEqual(replaced === 'capture' ? Buffer.from('replacement') : original)
    expect(readFileSync(backup)).toEqual(replaced === 'backup' ? Buffer.from('replacement') : original)
  })

  it('preserves an editor save made between the last hash check and rollback', () => {
    const { game, asset, dest, target, original } = interruptedUpdate()
    const destPath = dest + '/tiles.png'
    const editor = target + '.editor'
    writeFileSync(editor, 'editor save')
    let reads = 0
    fault.read = path => {
      if (path.endsWith('/' + destPath) && ++reads === 2) renameSync(editor, target)
    }
    recoverMaterialRegistrations([{ path: game }])
    expect(readFileSync(target, 'utf8')).toBe('editor save')
    fault.read = undefined
    recoverMaterialRegistrations([{ path: game }])
    const conflict = materialRegistrationPreview(game, asset)?.conflict
    expect(conflict).toBeDefined()
    expect(readFileSync(join(game, conflict!.original!))).toEqual(original)
    expect(restoreMaterialRegistration(game, asset, { token: conflict!.token, use: 'current' }).ok).toBe(true)
    expect(readFileSync(target, 'utf8')).toBe('editor save')
    expect(taskFor(game, asset)?.item?.task).not.toContain('등록 일지')
  })

  it('reports the untouched editor save if rollback stops while moving it', () => {
    const { game, asset, dest, target, original } = interruptedUpdate()
    const editor = target + '.editor'
    writeFileSync(editor, 'editor save')
    let retained = ''
    fault.rename = (from, to) => {
      if (!from.endsWith('/' + dest + '/tiles.png') || !to.includes('/originals/capture-rollback-')) return
      fault.rename = undefined
      renameSync(editor, target)
      renameSync(from, to)
      retained = to
      throw new Error('interrupted rollback')
    }
    expect(restoreMaterialRegistration(game, asset)).toMatchObject({ ok: false, message: 'interrupted rollback' })
    expect(readFileSync(retained, 'utf8')).toBe('editor save')
    writeFileSync(target, 'another editor save', { flag: 'wx' })
    expect(restoreMaterialRegistration(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('originals/') })
    expect(readFileSync(target, 'utf8')).toBe('another editor save')
    unlinkSync(target)
    recoverMaterialRegistrations([{ path: game }])
    const conflict = materialRegistrationPreview(game, asset)?.conflict
    expect(conflict?.current).toContain('/originals/capture-rollback-0-')
    expect(statSync(join(game, conflict!.current)).ino).toBe(statSync(retained).ino)
    expect(restoreMaterialRegistration(game, asset, { token: conflict!.token, use: 'original' })).toMatchObject({ ok: true })
    expect(readFileSync(target)).toEqual(original)
    expect(readFileSync(retained, 'utf8')).toBe('editor save')
  })

  it.each([false, true])('preserves an editor save made while moving the original (interrupted: %s)', interrupted => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    changePixel(join(game, maker, 'tiles.png'))
    const target = join(game, dest, 'tiles.png')
    const editor = target + '.editor'
    writeFileSync(editor, 'new game edit')
    fault.rename = (from, to) => {
      if (from.endsWith('/' + dest + '/tiles.png') && to.includes('/originals/capture-')) {
        fault.rename = undefined
        renameSync(editor, target)
        if (interrupted) {
          fault.rename = (_from, to) => {
            if (to.endsWith('/journal')) throw new Error('interrupted before marking editor save')
          }
        }
      }
    }
    expect(registerMake(game, asset)).toMatchObject({ ok: false, message: interrupted
      ? 'interrupted before marking editor save' : expect.stringContaining('등록 중 다른 저장본을 발견했습니다') })
    fault.rename = undefined
    if (interrupted) expect(existsSync(target)).toBe(false)
    else expect(readFileSync(target, 'utf8')).toBe('new game edit')
    expect(materialRegistrationPreview(game, asset)?.state).toBe('recovery-needed')
    expect(restoreMaterialRegistration(game, asset)).toMatchObject({ ok: true })
    expect(materialRegistrationPreview(game, asset)?.state).toBe('blocked')
    expect(readFileSync(target, 'utf8')).toBe('new game edit')
  })

  it('does not adopt a pose PNG that belongs to another game motion', () => {
    const { game, asset, maker, dest } = fixture()
    for (const path of [maker, dest]) {
      cpSync(join(game, path, 'tiles.png'), join(game, path, 'walk.png'))
    }
    const layout = join(game, dest, 'asset.json')
    const raw = JSON.parse(readFileSync(layout, 'utf8'))
    raw.motions.walk = { ...raw.motions.tiles }
    writeFileSync(layout, JSON.stringify(raw))
    writeFileSync(join(game, maker, 'asset.json'), JSON.stringify({
      version: 1, motions: { tiles: { ...raw.motions.tiles, keyPoses: { file: 'walk.png' } } }
    }))
    const before = readFileSync(join(game, dest, 'walk.png'))
    const preview = materialRegistrationPreview(game, asset)!
    expect(preview).toMatchObject({ state: 'blocked', reason: expect.stringContaining('walk.png') })
    expect(registerMake(game, asset, { approval: preview.approval }).ok).toBe(false)
    expect(readFileSync(join(game, dest, 'walk.png'))).toEqual(before)
    expect(existsSync(join(game, maker, 'registered-v2.json'))).toBe(false)
  })

  it('does not replace a pose PNG from a v2 record when a separate motion references it', () => {
    const { game, asset, maker, dest } = fixture()
    const path = '05-material/shared-pose.png'
    const makerFile = join(game, maker, path)
    const target = join(game, dest, path)
    const layout = join(game, dest, 'asset.json')
    const raw = JSON.parse(readFileSync(layout, 'utf8'))
    cpSync(join(game, maker, 'tiles.png'), makerFile)
    cpSync(makerFile, target)
    const v1 = join(game, maker, 'registered.json')
    const legacy = JSON.parse(readFileSync(v1, 'utf8'))
    legacy.files['shared-pose.png'] = sha256(readFileSync(target))
    writeFileSync(v1, JSON.stringify(legacy))
    writeFileSync(join(game, maker, 'asset.json'), JSON.stringify({
      version: 1, motions: { tiles: { ...raw.motions.tiles, keyPoses: { file: path } } }
    }))
    const statusPath = join(game, maker, 'status.json')
    const status = JSON.parse(readFileSync(statusPath, 'utf8'))
    status.steps['05-material'].outputs.push({ file: path, label: '공유 자세' })
    writeFileSync(statusPath, JSON.stringify(status))
    migrate(game, asset)
    raw.motions.walk = { ...raw.motions.tiles, keyPoses: { file: path } }
    writeFileSync(layout, JSON.stringify(raw))
    const before = readFileSync(target)
    const modifiedAt = statSync(target).mtimeMs
    changePixel(join(game, maker, 'tiles.png'))
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'update' })
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(statSync(target).mtimeMs).toBe(modifiedAt)
    changePixel(makerFile)
    expect(materialRegistrationPreview(game, asset)).toMatchObject({
      state: 'blocked', reason: `다른 동작의 PNG와 경로가 겹칩니다: ${dest}/${path}`
    })
    expect(registerMake(game, asset).ok).toBe(false)
    expect(readFileSync(target)).toEqual(before)
  })

  it('checks the start time of a live PID when available and reaps an exited owner', () => {
    const { game, maker, dest } = fixture()
    const child = spawnSync(process.execPath, ['-e', ''], { timeout: 10_000, killSignal: 'SIGKILL' })
    expect(child.status).toBe(0)
    const folder = join(game, '.workbench/registration-locks')
    mkdirSync(folder)
    const prefix = [sha256(maker), sha256(dest)].join('.')
    const ps = spawnSync('/bin/ps', ['-o', 'lstart=', '-p', String(process.pid)], { timeout: 10_000, killSignal: 'SIGKILL', encoding: 'utf8' })
    const readable = ps.status === 0 && Boolean(ps.stdout?.trim())
    const start = Buffer.from('Thu Jan  1 00:00:00 1970').toString('base64url')
    const running = `${prefix}.${process.pid}.${randomUUID()}.${start}`
    writeFileSync(join(folder, running), '')
    writeFileSync(join(folder, `${prefix}.${child.pid}.${randomUUID()}.${start}`), '')
    expect(registrationWorkInProgress(game, maker, dest)).toBe(!readable)
    expect(readdirSync(folder)).toEqual(readable ? [] : [running])
  })

  it('ignores names that are not registration claims', () => {
    const { game, maker, dest } = fixture()
    const folder = join(game, '.workbench/registration-locks')
    mkdirSync(folder)
    const prefix = [sha256(maker), sha256(dest), process.pid, randomUUID()].join('.')
    const unrelated = ['tiles.backup.999999.png', '.DS_Store', `${prefix}.unknown.tmp`, `${sha256(maker)}.${sha256(dest)}.${process.pid}.not-a-uuid.unknown`]
    for (const name of unrelated) writeFileSync(join(folder, name), 'keep')
    const before = snapshot(folder, true)
    expect(registrationWorkInProgress(game)).toBe(false)
    expect(registrationWorkInProgress(game, maker, dest)).toBe(false)
    expect(snapshot(folder, true)).toEqual(before)
  })

  it('reads process start time in UTC and acquires a claim even when ps is unavailable', () => {
    const { game, maker, dest } = fixture()
    const folder = join(game, '.workbench/registration-locks')
    const ps = spawnSync('/bin/ps', ['-o', 'lstart=', '-p', String(process.pid)], {
      timeout: 10_000, killSignal: 'SIGKILL',
      encoding: 'utf8', env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' }
    })
    vi.stubEnv('TZ', 'Asia/Seoul')
    vi.stubEnv('LC_ALL', 'en_US.UTF-8')
    psOptions.mockClear()
    withRegistrationLock(game, maker, dest, () => {
      expect(psOptions).toHaveBeenCalledWith({ TZ: 'UTC', LC_ALL: 'C' })
      const started = ps.status === 0 && ps.stdout?.trim()
      const [claim] = readdirSync(folder).filter(name => name !== '.gitignore')
      expect(claim.split('.').at(-1)).toBe(started ? Buffer.from(started).toString('base64url') : 'unknown')
      expect(registrationWorkInProgress(game, maker, dest)).toBe(true)
    })
    expect(readdirSync(folder)).toEqual(['.gitignore'])
  })

  it('blocks on a live claim with unknown start time', () => {
    const { game, maker, dest } = fixture()
    const folder = join(game, '.workbench/registration-locks')
    mkdirSync(folder)
    const claim = [sha256(maker), sha256(dest), process.pid, randomUUID(), 'unknown'].join('.')
    writeFileSync(join(folder, claim), '')
    psOptions.mockClear()
    expect(registrationWorkInProgress(game, maker, dest)).toBe(true)
    expect(psOptions).not.toHaveBeenCalled()
    expect(readdirSync(folder)).toEqual([claim])
  })

  it.skipIf(process.platform !== 'darwin')('reaps an unlocked claim even when its recorded PID has been reused', () => {
    const { game, maker, dest } = fixture()
    const folder = join(game, '.workbench/registration-locks')
    mkdirSync(folder)
    const claim = [sha256(maker), sha256(dest), process.pid, randomUUID(), 'unknown'].join('.')
    writeFileSync(join(folder, claim), 'workbench-inode-lock-v1\n')
    expect(registrationWorkInProgress(game, maker, dest)).toBe(false)
    expect(readdirSync(folder)).toEqual([])
  })

  it('merges the fields another Workbench edits without restoring its stale directory', () => {
    const { game, asset } = fixture()
    const stale = readSettings(game)
    const changed = spawnSync(process.execPath, [runner, game, asset, 'settings'], {
      env: { ...process.env, NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
    })
    expect(JSON.parse(changed.stdout)).toEqual({ ok: true })
    expect(readSettings(game).characterDir).not.toBe(stale.characterDir)
    expect(saveRegistrationSettings(game, { palette: 'custom.gpl' })).toBe(true)
    expect(readSettings(game)).toMatchObject({ characterDir: 'other', palette: 'custom.gpl' })
  })

  it('rejects settings saved by a second process before the registration journal exists', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    changePixel(join(game, maker, 'tiles.png'))
    let competing: string | undefined
    fault.link = path => {
      if (!path.includes('/' + dest + '/.registration-probe-')) return
      fault.link = undefined
      competing = spawnSync(process.execPath, [runner, game, asset, 'settings'], {
        env: { ...process.env, TZ: 'Asia/Seoul', NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
      }).stdout
    }
    const result = registerMake(game, asset)
    expect(JSON.parse(competing ?? '{}')).toMatchObject({ ok: false, message: expect.stringContaining('등록 작업을 진행 중') })
    expect(result).toEqual({ ok: true })
    expect(readFileSync(join(game, dest, 'tiles.png'))).toEqual(readFileSync(join(game, maker, 'tiles.png')))
  })

  it('rejects a second process starting registration while settings are saved', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const target = join(game, dest, 'tiles.png')
    const before = readFileSync(target)
    changePixel(join(game, maker, 'tiles.png'))
    let competing: string | undefined
    fault.rename = (_from, path) => {
      if (!path.endsWith('/.workbench/settings.json')) return
      fault.rename = undefined
      competing = spawnSync(process.execPath, [runner, game, asset, 'register'], {
        env: { ...process.env, TZ: 'Asia/Seoul', NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
      }).stderr
    }
    saveRegistrationSettings(game, { characterDir: 'other', palette: null })
    expect(JSON.parse(competing ?? '{}')).toMatchObject({ ok: false, message: expect.stringContaining('등록 작업을 진행 중') })
    expect(readFileSync(target)).toEqual(before)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('blocked')
  })

  it.each(['settings', 'status'])('checks %s again after verifying the published game files', changed => {
    const { game, asset, maker, dest, target, original } = interruptedUpdate('after-originals')
    const changedPath = changed === 'settings' ? '.workbench/settings.json' : maker + '/status.json'
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    const result = registerMake(game, asset, { checkpoint: point => {
      if (point !== 'before-commit') return
      fault.read = path => {
        if (!path.endsWith('/' + dest + '/tiles.png')) return
        fault.read = undefined
        const file = join(game, changedPath)
        const bytes = changed === 'settings' ? JSON.stringify({ characterDir: 'other' }) : readFileSync(file, 'utf8') + '\n'
        writeFileSync(file, bytes)
      }
    } })
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining(changedPath) })
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(readFileSync(target)).toEqual(original)
  })

  it('keeps a second process from restoring a live registration', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    changePixel(join(game, maker, 'tiles.png'))
    let competing: string | undefined
    let journal: string | undefined
    const result = registerMake(game, asset, { checkpoint: point => {
      if (point !== 'before-commit') return
      journal = materialRegistrationPreview(game, asset)?.journal
      competing = spawnSync(process.execPath, [runner, game, asset, 'restore'], {
        env: { ...process.env, NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
      }).stdout
    } })
    expect(JSON.parse(competing ?? '{}')).toMatchObject({ ok: false })
    expect(journal).toBeUndefined()
    expect(result).toEqual({ ok: true })
    expect(readFileSync(join(game, dest, 'tiles.png'))).toEqual(readFileSync(join(game, maker, 'tiles.png')))
  })

  it('checks links on the game destination before moving originals', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const target = join(game, dest, 'tiles.png')
    const original = readFileSync(target)
    changePixel(join(game, maker, 'tiles.png'))
    fault.link = path => {
      if (path.includes('/' + dest + '/')) throw Object.assign(new Error('unsupported link'), { code: 'ENOTSUP' })
    }
    expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('하드 링크') })
    expect(readFileSync(target)).toEqual(original)
    expect(materialRegistrationPreview(game, asset)?.journal).toBeUndefined()
  })

  const probeFiles = (game: string) => Object.keys(snapshot(game))
    .filter(path => path.split('/').at(-1)?.startsWith('.registration-probe-'))
  const stopRegistration = (game: string, asset: string, phase: string) => {
    const child = spawnSync(process.execPath, [runner, game, asset, phase], {
      env: { ...process.env, NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
    })
    expect(child.signal, child.stderr).toBe('SIGKILL')
  }

  it.each(['after-probe-link', 'before-prepared', 'after-prepared'])(
    'restores the last durable registration stage after SIGKILL at %s', phase => {
      const { game, asset, maker, dest } = fixture()
      migrate(game, asset)
      const installed = snapshot(join(game, dest))
      const generation = readV2(game, maker, asset)
      changePixel(join(game, maker, 'tiles.png'))
      stopRegistration(game, asset, phase)
      const preview = materialRegistrationPreview(game, asset)!
      expect(preview.state).toBe('recovery-needed')
      const path = join(game, preview.journal!)
      const isPrepared = phase === 'after-prepared'
      expect(JSON.parse(readFileSync(path, 'utf8')).state).toBe(isPrepared ? 'prepared' : 'probing')
      if (phase === 'after-probe-link') {
        expect(existsSync(join(dirname(path), 'staged/record'))).toBe(false)
        expect(probeFiles(game).some(path => !path.startsWith('.workbench/'))).toBe(true)
      }
      expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
      expect(probeFiles(game)).toEqual([])
      expect(snapshot(join(game, dest))).toEqual(installed)
      expect(readV2(game, maker, asset)).toEqual(generation)
      expect(materialRegistrationPreview(game, asset)?.state).toBe('update')
      expect(registerMake(game, asset)).toEqual({ ok: true })
    }
  )

  it.each(['unchanged', 'replaced', 'overwritten', 'occupied'])(
    'recovers a game-root probe twice after the public file was %s', mode => {
      const { game, asset } = prepareNewWithPose('references/front.png')
      rmSync(join(game, 'assets'), { recursive: true })
      stopRegistration(game, asset, 'after-probe-link')
      const [probe] = probeFiles(game).filter(path => !path.includes('/'))
      expect(probe).toBeDefined()
      const target = join(game, probe)
      if (mode === 'replaced') unlinkSync(target)
      if (mode !== 'unchanged') writeFileSync(target, 'external editor save')
      stopRegistration(game, asset, 'restore-after-probe-capture')
      expect(existsSync(target)).toBe(false)
      if (mode === 'occupied') writeFileSync(target, 'new arrival')
      const restored = restoreMaterialRegistration(game, asset)
      expect(restored.ok, restored.message).toBe(true)
      if (mode === 'occupied') {
        const [captured] = Object.entries(snapshot(game)).filter(([path]) => path.includes('/originals/capture-probe-'))
        expect(captured?.[1]).toBe(Buffer.from('external editor save').toString('base64'))
        expect(restored.message).toContain(captured[0])
        expect(restored.message).toContain(probe)
        expect(readFileSync(target, 'utf8')).toBe('new arrival')
      } else if (mode !== 'unchanged') {
        expect(readFileSync(target, 'utf8')).toBe('external editor save')
      } else {
        expect(existsSync(target)).toBe(false)
      }
      const after = snapshot(game)
      expect(restoreMaterialRegistration(game, asset).ok).toBe(false)
      expect(snapshot(game)).toEqual(after)
      expect(materialRegistrationPreview(game, asset)?.state).toBe('new')
      expect(registerMake(game, asset)).toEqual({ ok: true })
    }
  )

  it('restores only the edited public probe when both links were published', () => {
    const { game, asset, maker } = prepareNewWithPose('references/front.png')
    rmSync(join(game, 'assets'), { recursive: true })
    stopRegistration(game, asset, 'after-two-probe-links')
    const publicProbes = () => probeFiles(game).filter(path => !path.startsWith('.workbench/'))
    const [probe, other] = publicProbes().sort()
    expect(probe).toMatch(/^\.registration-probe-/)
    expect(other).toMatch(maker + '/.registration-probe-')
    writeFileSync(join(game, probe), 'external editor save')
    const result = restoreMaterialRegistration(game, asset)
    expect(result.ok, result.message).toBe(true)
    expect(readFileSync(join(game, probe), 'utf8')).toBe('external editor save')
    expect(publicProbes()).toEqual([probe])
  })

  const restartRegistration = (game: string, asset: string) => {
    const restarted = spawnSync(process.execPath, [runner, game, asset, 'restart'], {
      env: { ...process.env, NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
    })
    expect(restarted.status, restarted.stderr).toBe(0)
  }

  it.each(['before-probing-journal', 'restore-after-restored-journal'])(
    'cleans private preparation at startup after SIGKILL at %s', phase => {
      const { game, asset, maker, dest } = prepareNewWithPose('references/front.png')
      const before = snapshot(join(game, maker))
      const root = join(game, '.workbench/registration')
      if (phase === 'restore-after-restored-journal') stopRegistration(game, asset, 'after-probe-link')
      stopRegistration(game, asset, phase)
      expect(readdirSync(root).some(name => name !== '.gitignore')).toBe(true)
      expect(probeFiles(game).filter(path => !path.startsWith('.workbench/'))).toEqual([])
      restartRegistration(game, asset)
      expect(readdirSync(root)).toEqual(['.gitignore'])
      expect(snapshot(join(game, maker))).toEqual(before)
      expect(existsSync(join(game, dest))).toBe(false)
      expect(registerMake(game, asset)).toEqual({ ok: true })
    }
  )

  it('keeps the captured editor save at startup after SIGKILL at the restored journal', () => {
    const { game, asset } = prepareNewWithPose('references/front.png')
    rmSync(join(game, 'assets'), { recursive: true })
    stopRegistration(game, asset, 'after-probe-link')
    const probe = probeFiles(game).find(path => !path.includes('/'))!
    const target = join(game, probe)
    writeFileSync(target, 'captured editor save')
    stopRegistration(game, asset, 'restore-after-probe-capture')
    writeFileSync(target, 'new arrival')
    stopRegistration(game, asset, 'restore-after-restored-journal')
    const [saved] = Object.keys(snapshot(game)).filter(path => path.includes('/originals/capture-probe-'))
    expect(readFileSync(join(game, saved), 'utf8')).toBe('captured editor save')
    restartRegistration(game, asset)
    expect(readFileSync(join(game, saved), 'utf8')).toBe('captured editor save')
    expect(readFileSync(target, 'utf8')).toBe('new arrival')
  })

  it.each(['ENOTSUP', 'EXDEV'])('reclaims earlier probes and the first empty registration ID on %s', code => {
    const { game, asset, maker, dest } = prepareNewWithPose('references/front.png')
    const before = snapshot(join(game, maker))
    fault.link = path => {
      if (path.includes('/' + maker + '/.registration-probe-')) throw Object.assign(new Error(code), { code })
    }
    expect(registerMake(game, asset)).toMatchObject({
      ok: false, message: expect.stringContaining(code === 'ENOTSUP' ? '하드 링크' : '같은 디스크')
    })
    expect(readdirSync(join(game, '.workbench/registration'))).toEqual(['.gitignore'])
    expect(probeFiles(game)).toEqual([])
    expect(snapshot(join(game, maker))).toEqual(before)
    expect(existsSync(join(game, dest))).toBe(false)
    expect(materialRegistrationPreview(game, asset)?.journal).toBeUndefined()
  })

  it.skipIf(process.platform !== 'darwin' || process.env.WB_REGISTRATION_DISKS !== '1').each(
    ['ExFAT', 'MS-DOS FAT32', 'APFS']
  )('refuses a first registration and an update on a temporary %s disk layout', format => {
    const makeImage = (...args: string[]) => {
      const result = spawnSync('/usr/bin/hdiutil', args, { encoding: 'utf8', timeout: 25_000 })
      expect(result.status, result.error?.message ?? result.stdout + result.stderr).toBe(0)
    }
    const scratch = mkdtempSync(join(tmpdir(), 'wb-registration-disk-'))
    copies.push(scratch)
    const image = join(scratch, 'volume.dmg')
    makeImage('create', '-size', '96m', '-fs', format, '-volname', 'WBTEST', image)
    const first = prepareNewWithPose('references/front.png')
    const update = fixture()
    migrate(update.game, update.asset)
    // An actual re-registration before copying proves the v2 generation works on the supported disk.
    changePixel(join(update.game, update.maker, 'tiles.png'))
    expect(registerMake(update.game, update.asset)).toEqual({ ok: true })
    changePixel(join(update.game, update.maker, 'tiles.png'))
    const separate = format === 'APFS'
    const mount = join(scratch, 'mounted')
    mkdirSync(mount)
    for (const [mode, basis] of [['first', first], ['update', update]] as const) {
      const game = separate ? join(scratch, mode) : join(mount, mode)
      if (separate) {
        cpSync(basis.game, game, { recursive: true })
        renameSync(join(game, 'assets'), join(scratch, mode + '-assets'))
        mkdirSync(join(game, 'assets'))
      }
      const mountPoint = separate ? join(game, 'assets') : mount
      makeImage('attach', '-nobrowse', '-mountpoint', mountPoint, image)
      try {
        if (separate) {
          expect(statSync(mountPoint).dev).not.toBe(statSync(game).dev)
          cpSync(join(scratch, mode + '-assets'), mountPoint, { recursive: true })
        } else {
          expect(statSync(mount).dev).not.toBe(statSync(scratch).dev)
          cpSync(basis.game, game, { recursive: true })
        }
        const { asset } = basis
        const before = snapshot(game)
        const journalRoot = join(game, '.workbench/registration')
        const dirs = () => existsSync(journalRoot)
          ? readdirSync(journalRoot, { recursive: true, withFileTypes: true }).filter(file => file.isDirectory())
            .map(file => join(file.parentPath, file.name)).sort()
          : []
        const beforeDirs = dirs()
        const expected = separate ? '같은 디스크' : '하드 링크를 만들 수 없습니다'
        expect(registerMake(game, asset), format + ' ' + mode).toMatchObject({
          ok: false, message: expect.stringContaining(expected)
        })
        const durable = (files: Record<string, string>) => Object.fromEntries(Object.entries(files)
          .filter(([path]) => !path.endsWith('/.gitignore') && !path.split('/').some(part => part.startsWith('._'))))
        expect(durable(snapshot(game))).toEqual(durable(before))
        expect(dirs()).toEqual(beforeDirs)
        expect(probeFiles(game)).toEqual([])
        expect(materialRegistrationPreview(game, asset)?.journal).toBeUndefined()
      } finally {
        makeImage('detach', mountPoint)
      }
    }
  }, 120_000)

  it('recovers an empty destination interrupted immediately after publication', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    fault.directory = path => {
      if (path.endsWith('/' + dest)) throw new Error('interrupted after directory')
    }
    expect(registerMake(game, asset)).toMatchObject({ ok: false, message: 'interrupted after directory' })
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(readdirSync(join(game, dest))).toEqual([])
    fault.directory = undefined
    expect(registerMake(game, asset)).toEqual({ ok: true })
  })

  it.each(['before identity creation', 'with an empty identity file', 'with an unreadable identity file'])(
    're-registers after interruption creating a pose folder %s', interruption => {
      const pose = 'references/front.png'
      const { game, asset, dest, source } = prepareNewWithPose(pose)
      const target = join(game, dest, 'references')
      const identity = '/staged/directory-' + sha256(dest + '/references')
      const stop = () => { throw new Error('interrupted creating pose directory') }
      fault.directory = path => {
        if (interruption === 'before identity creation' && path.endsWith('/' + dest + '/references')) stop()
      }
      fault.opened = path => {
        if (interruption === 'with an empty identity file' && path.endsWith(identity)) stop()
      }
      let directories = 0
      expect(registerMake(game, asset, { checkpoint: point => {
        if (interruption === 'with an unreadable identity file' && point === 'after-directory' && ++directories === 2) stop()
      } })).toMatchObject({ ok: false, message: 'interrupted creating pose directory' })
      fault.directory = fault.opened = undefined
      const before = statSync(target).ino
      if (interruption === 'with an empty identity file') {
        const journal = materialRegistrationPreview(game, asset)!.journal!
        expect(statSync(join(game, dirname(journal), identity)).size).toBe(0)
      }
      if (interruption === 'with an unreadable identity file') {
        fault.read = path => {
          if (path.endsWith(identity)) throw Object.assign(new Error('unreadable pose directory identity'), { code: 'EACCES' })
        }
      }
      expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
      fault.read = undefined
      expect(statSync(target).ino).toBe(before)
      expect(readdirSync(target)).toEqual([])
      expect(materialRegistrationPreview(game, asset)?.state).toBe('new')
      expect(restoreMaterialRegistration(game, asset).ok).toBe(false)
      expect(registerMake(game, asset)).toEqual({ ok: true })
      expect(readFileSync(join(game, dest, pose))).toEqual(readFileSync(source))
    }
  )

  it('reuses a tree of empty folders but blocks a hidden file or link', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    const nested = join(game, dest, 'references', 'empty')
    mkdirSync(nested, { recursive: true })
    const hidden = join(nested, '.external')
    writeFileSync(hidden, 'external')
    expect(materialRegistrationPreview(game, asset)?.state).toBe('blocked')
    expect(registerMake(game, asset).ok).toBe(false)
    expect(readFileSync(hidden, 'utf8')).toBe('external')
    unlinkSync(hidden)
    const link = join(nested, 'link')
    symlinkSync(join(game, maker), link)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('blocked')
    expect(registerMake(game, asset).ok).toBe(false)
    unlinkSync(link)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('new')
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(readdirSync(nested)).toEqual([])
  })

  it.each(['removed', 'replaced', 'removed with its parent', 'removed after publication', 'moved with published files'])(
    'recovers a reused destination that was %s once no published files remain', change => {
      const { game, asset, maker, dest } = fixture()
      const target = join(game, dest)
      rmSync(target, { recursive: true })
      unlinkSync(join(game, maker, 'registered.json'))
      mkdirSync(target)
      const published = change === 'removed after publication' || change === 'moved with published files'
      const changedFolder = change === 'removed with its parent' ? dirname(target) : target
      const moved = changedFolder + '.moved'
      expect(registerMake(game, asset, { checkpoint: point => {
        if (point !== (published ? 'after-publish' : 'before-originals')) return
        renameSync(changedFolder, moved)
        if (change === 'replaced' || change === 'moved with published files') mkdirSync(target)
        if (change !== 'moved with published files') rmSync(moved, { recursive: true })
        throw new Error('interrupted with changed destination')
      } })).toMatchObject({ ok: false, message: 'interrupted with changed destination' })
      expect(materialRegistrationPreview(game, asset)?.state).toBe('recovery-needed')
      if (change === 'moved with published files') {
        expect(restoreMaterialRegistration(game, asset).ok).toBe(false)
        expect(materialRegistrationPreview(game, asset)?.state).toBe('recovery-needed')
        expect(readFileSync(join(moved, 'tiles.png'))).toEqual(readFileSync(join(game, maker, 'tiles.png')))
        rmSync(moved, { recursive: true })
      }
      const replacement = existsSync(target) ? statSync(target).ino : null
      expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
      expect(materialRegistrationPreview(game, asset)?.state).toBe('new')
      if (replacement !== null) expect(statSync(target).ino).toBe(replacement)
      expect(registerMake(game, asset)).toEqual({ ok: true })
    }
  )

  it.each(['new', 'v1', 'v2'])('stops before writing if status changes immediately after it is read in %s', state => {
    const { game, asset, maker, dest } = fixture()
    if (state === 'v2') {
      migrate(game, asset)
      changePixel(join(game, maker, 'tiles.png'))
    }
    if (state === 'new') {
      rmSync(join(game, dest), { recursive: true })
      unlinkSync(join(game, maker, 'registered.json'))
    }
    const approval = materialRegistrationPreview(game, asset)?.approval
    const path = '05-material/guide.png'
    cpSync(join(game, maker, 'tiles.png'), join(game, maker, path))
    const statusPath = join(game, maker, 'status.json')
    const status = JSON.parse(readFileSync(statusPath, 'utf8'))
    status.steps['05-material'].outputs.push({ file: path, label: '추가 그림' })
    const snapshotWithoutStatus = () => Object.fromEntries(Object.entries(snapshot(game, true))
      .filter(([file]) => file !== maker + '/status.json'))
    const before = snapshotWithoutStatus()
    fault.read = file => {
      if (!file.endsWith('/' + maker + '/status.json')) return
      fault.read = undefined
      writeFileSync(statusPath, JSON.stringify(status))
    }
    expect(registerMake(game, asset, { approval })).toMatchObject({
      ok: false, message: expect.stringContaining(maker + '/status.json')
    })
    expect(snapshotWithoutStatus()).toEqual(before)
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'blocked', reason: expect.stringContaining(path) })
  })

  it.each(['removed', 'replaced', 'removed after publication', 'moved with a published pose'])(
    'recovers when a reused pose folder was %s once no published pose remains', change => {
      const pose = 'references/front.png'
      const { game, asset, dest, source } = prepareNewWithPose(pose)
      const folder = join(game, dest, 'references')
      mkdirSync(folder, { recursive: true })
      const moved = folder + '.moved'
      const published = change === 'removed after publication' || change === 'moved with a published pose'
      expect(registerMake(game, asset, { checkpoint: point => {
        if (point !== (published ? 'after-publish' : 'before-originals')) return
        renameSync(folder, moved)
        if (change === 'replaced' || change === 'moved with a published pose') mkdirSync(folder)
        if (change !== 'moved with a published pose') rmSync(moved, { recursive: true })
        throw new Error('interrupted with changed pose folder')
      } })).toMatchObject({ ok: false, message: 'interrupted with changed pose folder' })
      expect(materialRegistrationPreview(game, asset)?.state).toBe('recovery-needed')
      if (change === 'moved with a published pose') {
        expect(restoreMaterialRegistration(game, asset).ok).toBe(false)
        expect(materialRegistrationPreview(game, asset)?.state).toBe('recovery-needed')
        expect(readFileSync(join(moved, 'front.png'))).toEqual(readFileSync(source))
        expect(existsSync(join(game, dest, 'tiles.png'))).toBe(true)
        rmSync(moved, { recursive: true })
      }
      const replacement = existsSync(folder) ? statSync(folder).ino : null
      expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
      expect(existsSync(join(game, dest, 'tiles.png'))).toBe(false)
      expect(materialRegistrationPreview(game, asset)?.state).toBe('new')
      if (replacement !== null) expect(statSync(folder).ino).toBe(replacement)
      expect(registerMake(game, asset)).toEqual({ ok: true })
      expect(readFileSync(join(game, dest, pose))).toEqual(readFileSync(source))
    }
  )

  it.each([
    ['.workbench-registration/guide.png', true], ['references/.WORKBENCH/guide.png', false]
  ] as const)('rejects the reserved contract path %s before writing', (pose, listOutput) => {
    const { game, asset, maker, dest } = prepareNewWithPose(pose, listOutput)
    const locks = join(game, '.workbench/registration-locks')
    mkdirSync(locks, { recursive: true })
    const child = spawnSync(process.execPath, ['-e', ''], { timeout: 10_000, killSignal: 'SIGKILL' })
    expect(child.status).toBe(0)
    const expired = join(locks, [sha256(maker), sha256(dest), child.pid, randomUUID(), 'unknown'].join('.'))
    writeFileSync(expired, '')
    const before = snapshot(game, true)
    const reason = `앱 전용 이름이 등록 계약 경로에 있습니다: ${pose}`
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'blocked', reason })
    expect(registerMake(game, asset)).toEqual({ ok: false, message: reason })
    expect(snapshot(game, true)).toEqual(before)
    expect(existsSync(join(game, dest))).toBe(false)
  })

  it('stops before writing if the maker asset.json changes immediately after its pose list is read', () => {
    const pose = '05-material/guide.png'
    const { game, asset, maker, dest, layoutPath, layout } = prepareNewWithPose(pose, true)
    delete layout.motions.tiles.keyPoses
    const withoutLayout = () => Object.fromEntries(Object.entries(snapshot(game, true))
      .filter(([file]) => file !== maker + '/asset.json'))
    const before = withoutLayout()
    fault.read = file => {
      if (!file.endsWith('/' + maker + '/asset.json')) return
      fault.read = undefined
      writeFileSync(layoutPath, JSON.stringify(layout))
    }
    expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining(maker + '/asset.json') })
    expect(withoutLayout()).toEqual(before)
    expect(existsSync(join(game, dest))).toBe(false)
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'blocked', reason: expect.stringContaining(pose) })
  })

  it('recovers at the recorded location when configuration points outside the game', () => {
    const { game, asset, target, original } = interruptedUpdate('after-originals')
    const ignore = join(game, '.workbench/registration/.gitignore')
    unlinkSync(ignore)
    const outside = mkdtempSync(join(tmpdir(), 'wb-material-outside-'))
    copies.push(outside)
    symlinkSync(outside, join(game, 'remote'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'remote' }))
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'recovery-needed', dir: 'assets/characters/' + asset })
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(existsSync(ignore)).toBe(true)
    expect(readFileSync(target)).toEqual(original)
    expect(readdirSync(outside)).toEqual([])
  })

  it('restores the original when the edited hard link was moved elsewhere', () => {
    const { game, asset, target, original } = interruptedUpdate()
    writeFileSync(target, 'external edit')
    const manual = target + '.manual'
    renameSync(target, manual)
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(readFileSync(target)).toEqual(original)
    expect(readFileSync(manual, 'utf8')).toBe('external edit')
  })

  it.each([
    ['new', '.workbench-registration/guide.png'], ['v1', '05-material/review/additional-preview.png'], ['v2', 'walk_n.png']
  ])('blocks an unknown final PNG before writing in %s', (state, path) => {
    const { game, asset, maker, dest } = fixture()
    if (state === 'v2') migrate(game, asset)
    if (state === 'new') {
      rmSync(join(game, dest), { recursive: true })
      unlinkSync(join(game, maker, 'registered.json'))
    }
    const statusPath = join(game, maker, 'status.json')
    const status = JSON.parse(readFileSync(statusPath, 'utf8'))
    const clean = JSON.stringify(status)
    const output = join(game, maker, path)
    mkdirSync(dirname(output), { recursive: true })
    cpSync(join(game, maker, 'tiles.png'), output)
    status.steps['05-material'].outputs.push({ file: path, label: '추가 그림' })
    writeFileSync(statusPath, JSON.stringify(status))
    const locks = join(game, '.workbench/registration-locks')
    mkdirSync(locks, { recursive: true })
    const child = spawnSync(process.execPath, ['-e', ''], { timeout: 10_000, killSignal: 'SIGKILL' })
    expect(child.status).toBe(0)
    const expired = join(locks, [sha256(maker), sha256(dest), child.pid, randomUUID(), 'unknown'].join('.'))
    writeFileSync(expired, '')
    const before = snapshot(game, true)
    const reason = `계약에 없는 추가 PNG가 있습니다: ${path}. 완료 목록에서 빼면 등록할 수 있습니다.`
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'blocked', reason })
    expect(taskFor(game, asset)).toMatchObject({ place: 'todo', item: { task: expect.stringContaining(reason.slice(0, -1)) } })
    expect(registerMake(game, asset)).toEqual({ ok: false, message: reason })
    expect(snapshot(game, true)).toEqual(before)
    writeFileSync(statusPath, clean)
    expect(materialRegistrationPreview(game, asset)?.state).toBe(state === 'v1' ? 'migrate' : state === 'v2' ? 'current' : 'new')
    expect(existsSync(expired)).toBe(false)
  })

  it('cleans private preparation files after repeated preflight failures', () => {
    const { game, asset, maker } = fixture()
    migrate(game, asset)
    changePixel(join(game, maker, 'tiles.png'))
    const work = join(game, '.workbench/registration')
    const before = snapshot(work)
    fault.link = () => { throw Object.assign(new Error('unsupported link'), { code: 'ENOTSUP' }) }
    expect(registerMake(game, asset).ok).toBe(false)
    expect(registerMake(game, asset).ok).toBe(false)
    expect(snapshot(work)).toEqual(before)
  })

  it('checks the completed outputs before publishing the first game file', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    changePixel(join(game, maker, 'tiles.png'))
    let published = false
    fault.linked = (_from, to) => { if (to.endsWith('/' + dest + '/tiles.png')) published = true }
    const result = registerMake(game, asset, { checkpoint: point => {
      if (point === 'before-publish') {
        const path = join(game, maker, 'status.json')
        writeFileSync(path, readFileSync(path, 'utf8') + '\n')
      }
    } })
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('status.json') })
    expect(published).toBe(false)
  })

  it('resumes after a second SIGKILL during recovery and leaves older backups untouched', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    const target = join(game, dest, 'tiles.png')
    changePixel(join(game, maker, 'tiles.png'))
    expect(registerMake(game, asset)).toEqual({ ok: true })
    const previous = readV2(game, maker, asset)!
    const oldWork = join(game, '.workbench/registration', previous.registrationId, previous.transactionId)
    const oldFiles = snapshot(oldWork, true)
    const original = readFileSync(target)
    writeFileSync(join(game, dest, 'independent.aseprite'), 'leave alone')
    const png = PNG.sync.read(original)
    png.data[1] ^= 1
    writeFileSync(join(game, maker, 'tiles.png'), PNG.sync.write(png))

    for (const stop of ['after-publish', 'restart-after-capture']) {
      const child = spawnSync(process.execPath, [runner, game, asset, stop], {
        env: { ...process.env, NODE_PATH: resolve('node_modules') }, encoding: 'utf8', timeout: 10000
      })
      expect(child.signal, child.stderr).toBe('SIGKILL')
    }
    expect(existsSync(target)).toBe(false)
    recoverMaterialRegistrations([{ path: game }])
    expect(readFileSync(target)).toEqual(original)
    expect(readV2(game, maker, asset)).toEqual(previous)
    expect(snapshot(oldWork, true)).toEqual(oldFiles)
    expect(readFileSync(join(game, dest, 'independent.aseprite'), 'utf8')).toBe('leave alone')
    expect(materialRegistrationPreview(game, asset)?.state).toBe('update')
  })

  it.each(['current', 'original'] as const)('preserves both files and closes recovery using the %s file', use => {
    const { game, asset, target, dest, original } = interruptedUpdate('after-commit')
    const save = PNG.sync.read(readFileSync(target))
    save.data[1] ^= 2
    const external = PNG.sync.write(save)
    writeFileSync(target, external)
    recoverMaterialRegistrations([{ path: game }])
    const recovery = materialRegistrationPreview(game, asset)!
    expect(recovery).toMatchObject({ state: 'recovery-needed', conflict: { current: dest + '/tiles.png' } })
    const backup = join(game, recovery.conflict!.original!)
    const result = restoreMaterialRegistration(game, asset, { token: recovery.conflict!.token, use })
    expect(result.ok, result.message).toBe(true)
    const archived = result.message!.split(': ').at(-1)!
    expect(readFileSync(join(game, archived))).toEqual(external)
    expect(readFileSync(backup)).toEqual(original)
    expect(readFileSync(target)).toEqual(use === 'current' ? external : original)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('update')
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
    expect(taskFor(game, asset)?.item?.task).toBeUndefined()
  })

  it.each(['before record install', 'before journal close'])('resumes selected file recovery %s', point => {
    const { game, asset, maker, target, original } = interruptedUpdate('after-commit')
    changePixel(target)
    const external = readFileSync(target)
    recoverMaterialRegistrations([{ path: game }])
    const conflict = materialRegistrationPreview(game, asset)!.conflict!
    const before = readV2(game, maker, asset)!
    fault.rename = (from, to) => {
      if (point === 'before record install' ? to.endsWith('/registered-v2.json')
        : to.endsWith('/journal') && JSON.parse(readFileSync(from, 'utf8')).state === 'complete') {
        throw new Error(point)
      }
    }
    expect(restoreMaterialRegistration(game, asset, { token: conflict.token, use: 'original' })).toEqual({
      ok: false, message: point
    })
    expect(readFileSync(target)).toEqual(original)
    const archive = join(game, dirname(conflict.original!), `selected-0-${conflict.token}`)
    expect(readFileSync(archive)).toEqual(external)
    expect(readV2(game, maker, asset)!.files['tiles.png'].sha256 === before.files['tiles.png'].sha256)
      .toBe(point === 'before record install')
    fault.rename = undefined
    recoverMaterialRegistrations([{ path: game }])
    expect(materialRegistrationPreview(game, asset)?.state).toBe('update')
    expect(readFileSync(target)).toEqual(original)
    expect(readFileSync(archive)).toEqual(external)
    expect(registerMake(game, asset)).toEqual({ ok: true })
  })

  it.each(['before record install', 'before journal close'])('checks other published files on restart %s', point => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    expect(registerMake(game, asset, { checkpoint: stop => {
      if (stop === 'after-commit') throw new Error(stop)
    } })).toEqual({ ok: false, message: 'after-commit' })

    const tiles = join(game, dest, 'tiles.png')
    changePixel(tiles)
    const editedTiles = readFileSync(tiles)
    recoverMaterialRegistrations([{ path: game }])
    const first = materialRegistrationPreview(game, asset)!
    fault.rename = (from, to) => {
      if (point === 'before record install' ? to.endsWith('/registered-v2.json')
        : to.endsWith('/journal') && JSON.parse(readFileSync(from, 'utf8')).state === 'complete') {
        throw new Error(point)
      }
    }
    expect(restoreMaterialRegistration(game, asset, { token: first.conflict!.token, use: 'current' }))
      .toEqual({ ok: false, message: point })
    fault.rename = undefined

    const material = dest + '/material.json'
    const before = readFileSync(join(game, material), 'utf8')
    const editedMaterial = before.trimEnd() + '\n\n'
    writeFileSync(join(game, material), editedMaterial)
    writeFileSync(join(game, maker, 'material.json'), before.trimEnd() + '\n\n\n')
    recoverMaterialRegistrations([{ path: game }])
    const second = materialRegistrationPreview(game, asset)!
    expect(second).toMatchObject({ state: 'recovery-needed', journal: first.journal, conflict: { current: material } })
    expect(JSON.parse(readFileSync(join(game, first.journal!), 'utf8')).state).toBe('prepared')
    expect(readFileSync(tiles)).toEqual(editedTiles)
    expect(readFileSync(join(game, material), 'utf8')).toBe(editedMaterial)
    const result = restoreMaterialRegistration(game, asset, { token: second.conflict!.token, use: 'current' })
    expect(result.ok, result.message).toBe(true)
    const archives = result.message!.split(': ').at(-1)!.split(', ').map(path => readFileSync(join(game, path)))
    expect(archives).toEqual(expect.arrayContaining([editedTiles, Buffer.from(editedMaterial)]))
    expect(readV2(game, maker, asset)!.files).toMatchObject({
      'tiles.png': { sha256: sha256(editedTiles) },
      'material.json': { sha256: sha256(editedMaterial) }
    })
    expect(registerMake(game, asset)).toEqual({ ok: true })
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
  })

  it('requires a fresh choice after a new external save', () => {
    const { game, asset, target } = interruptedUpdate()
    writeFileSync(target, 'first external edit')
    recoverMaterialRegistrations([{ path: game }])
    const token = materialRegistrationPreview(game, asset)?.conflict?.token
    expect(token).toBeDefined()
    writeFileSync(target, 'second external edit')
    expect(restoreMaterialRegistration(game, asset, { token: token!, use: 'original' }).ok).toBe(false)
    expect(readFileSync(target, 'utf8')).toBe('second external edit')
    expect(materialRegistrationPreview(game, asset)?.conflict?.token).not.toBe(token)
  })

  it('finishes an approved restore after interruption and another save through the original handle', () => {
    const { game, asset, dest, target, original } = interruptedUpdate('after-commit')
    const external = Buffer.from('external edit to the published file')
    writeFileSync(target, external)
    recoverMaterialRegistrations([{ path: game }])
    const conflict = materialRegistrationPreview(game, asset)?.conflict
    expect(conflict).toBeDefined()
    const fd = openSync(join(game, conflict!.original!), 'r+')
    const edited = PNG.sync.read(original)
    edited.data[1] ^= 4
    const lateSave = PNG.sync.write(edited)
    try {
      fault.linked = (_from, to) => {
        if (!to.endsWith('/' + dest + '/tiles.png')) return
        ftruncateSync(fd, 0)
        writeFileSync(fd, lateSave)
        throw new Error('stop after restoring the original')
      }
      expect(restoreMaterialRegistration(game, asset, { token: conflict!.token, use: 'original' })).toEqual({
        ok: false, message: 'stop after restoring the original'
      })
    } finally { closeSync(fd) }
    fault.linked = undefined
    recoverMaterialRegistrations([{ path: game }])
    expect(readFileSync(target)).toEqual(lateSave)
    expect(readFileSync(join(game, conflict!.original!))).toEqual(lateSave)
    const archive = join(game, dirname(conflict!.original!), `selected-0-${conflict!.token}`)
    expect(readFileSync(archive)).toEqual(external)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('blocked')
  })

  it('preserves a late write through a handle opened before the original moved', () => {
    const { game, asset, dest, maker } = fixture()
    migrate(game, asset)
    const target = join(game, dest, 'tiles.png')
    const edited = PNG.sync.read(readFileSync(target))
    edited.data[2] ^= 2
    const bytes = PNG.sync.write(edited)
    const fd = openSync(target, 'r+')
    try {
      changePixel(join(game, maker, 'tiles.png'))
      expect(registerMake(game, asset, { checkpoint: point => {
        if (point === 'after-originals') {
          ftruncateSync(fd, 0)
          writeFileSync(fd, bytes)
          throw new Error('stop after late save')
        }
      } })).toEqual({ ok: false, message: 'stop after late save' })
      const recovery = materialRegistrationPreview(game, asset)!
      recoverMaterialRegistrations([{ path: game }])
      expect(readFileSync(target)).toEqual(bytes)
      expect(readFileSync(join(game, recovery.journal!, '../originals/0'))).toEqual(bytes)
      expect(materialRegistrationPreview(game, asset)?.state).toBe('blocked')
    } finally { closeSync(fd) }
  })

  it.each(['current', 'original'] as const)('offers the %s choice after an editor saves into the archived published file', use => {
    const { game, asset, dest, target, original } = interruptedUpdate()
    const journal = materialRegistrationPreview(game, asset)!.journal!
    const archive = join(game, dirname(journal), 'originals/rollback-0')
    const fd = openSync(target, 'r+')
    try {
      fault.linked = (_from, to) => {
        if (!to.endsWith('/originals/rollback-0')) return
        ftruncateSync(fd, 0)
        writeFileSync(fd, 'late edit to the published file')
        throw new Error('stop after archiving the published file')
      }
      expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: false, message: 'stop after archiving the published file' })
    } finally { closeSync(fd) }
    fault.linked = undefined
    recoverMaterialRegistrations([{ path: game }])
    const recovery = materialRegistrationPreview(game, asset)!
    expect(recovery).toMatchObject({ state: 'recovery-needed', conflict: {
      target: dest + '/tiles.png', current: join(dirname(journal), 'originals/rollback-0'), original: join(dirname(journal), 'originals/0')
    } })
    expect(existsSync(target)).toBe(false)
    const late = readFileSync(archive)
    expect(late.toString()).toBe('late edit to the published file')
    expect(restoreMaterialRegistration(game, asset, { token: recovery.conflict!.token, use })).toMatchObject({ ok: true })
    expect(readFileSync(target)).toEqual(use === 'current' ? late : original)
    expect(readFileSync(archive)).toEqual(late)
    expect(readFileSync(join(game, recovery.conflict!.original!))).toEqual(original)
    expect(materialRegistrationPreview(game, asset)?.state).toBe('update')
  })

  it('finishes saving the default folder after the first registration is committed', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    saveRegistrationSettings(game, { characterDir: null })
    expect(registerMake(game, asset, { checkpoint: point => {
      if (point === 'after-commit') throw new Error(point)
    } })).toEqual({ ok: false, message: 'after-commit' })
    expect(readSettings(game).characterDir).toBeNull()
    const record = readV2(game, maker, asset)
    expect(record?.revision).toBe(1)
    recoverMaterialRegistrations([{ path: game }])
    expect(readSettings(game).characterDir).toBe('assets/characters')
    expect(readV2(game, maker, asset)).toEqual(record)
    expect(readFileSync(join(game, dest, 'tiles.png'))).toEqual(readFileSync(join(game, maker, 'tiles.png')))
    expect(materialRegistrationPreview(game, asset)?.state).toBe('current')
  })

  it('retains recovery and the external edit when a committed game file changed', () => {
    const { game, asset, dest, target, original } = interruptedUpdate('after-commit')
    const recovery = materialRegistrationPreview(game, asset)!
    const backup = recovery.journal!.replace(/\/journal$/, '/originals/0')
    writeFileSync(target, 'external edit after commit')
    expect(restoreMaterialRegistration(game, asset)).toMatchObject({ ok: false,
      message: expect.stringContaining(`${dest}/tiles.png, ${backup}`) })
    expect(materialRegistrationPreview(game, asset)?.state).toBe('recovery-needed')
    expect(readFileSync(target, 'utf8')).toBe('external edit after commit')
    expect(readFileSync(join(game, backup))).toEqual(original)
  })

})
