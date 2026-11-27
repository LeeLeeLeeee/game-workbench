import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { rolldown } from 'rolldown'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { materialRegistrationPreview, registerMake, restoreMaterialRegistration } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'

const copies: string[] = []
afterEach(() => {
  for (const path of copies.splice(0)) rmSync(path, { recursive: true, force: true })
})

function fixture(name = 'ink-archive', asset = 'archive_floor', full = false) {
  const source = join(homedir(), 'agent-lab/games', name)
  const game = mkdtempSync(join(tmpdir(), 'wb-material-'))
  copies.push(game)
  const maker = 'art/make/' + asset
  const dest = 'assets/characters/' + asset
  if (full) cpSync(source, game, { recursive: true })
  else for (const path of ['.workbench/settings.json', maker, dest, 'palettes']) {
    if (existsSync(join(source, path))) cpSync(join(source, path), join(game, path), { recursive: true })
  }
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

function migrate(game: string, asset: string) {
  const preview = materialRegistrationPreview(game, asset)!
  expect(preview.state, preview.reason).toBe('migrate')
  expect(registerMake(game, asset)).toMatchObject({ ok: false })
  expect(registerMake(game, asset, { approval: preview.approval })).toEqual({ ok: true })
}

function taskFor(game: string, asset: string) {
  return makeEntries('test', game, () => null, new Date().toISOString(), false, () => null).find(entry => entry.char === asset)
}

describe.skipIf(process.env.WB_REGISTRATION_GAMES !== '1')('material v2 registration', () => {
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

  it.each([['ink-archive', 'archive_floor'], ['ember-miner', 'mine_rock']])(
    'migrates %s/%s without copying and publishes the changed root PNG only', (name, asset) => {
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
  ])('blocks writing after SIGKILL at %s and permits manual recovery', point => {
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
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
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
})
