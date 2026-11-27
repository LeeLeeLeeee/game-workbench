import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { rolldown } from 'rolldown'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { materialRegistrationPreview, registerMake, restoreMaterialRegistration } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { sha256 } from '../../src/main/infra/jsonStore'

const fault = vi.hoisted(() => ({
  read: undefined as undefined | ((path: string) => void),
  link: undefined as undefined | ((path: string) => void),
  rename: undefined as undefined | ((from: string, to: string) => void),
  directory: undefined as undefined | ((path: string) => void)
}))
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
      return fs.linkSync(from, to)
    },
    renameSync(from: string, to: string) {
      fault.rename?.(from, to)
      return fs.renameSync(from, to)
    },
    mkdirSync(path: string, options?: Parameters<typeof fs.mkdirSync>[1]) {
      const result = fs.mkdirSync(path, options)
      fault.directory?.(String(path))
      return result
    }
  }
})

const copies: string[] = []
afterEach(() => {
  fault.read = fault.link = fault.rename = fault.directory = undefined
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

  it('preserves an editor save made between the last hash check and rollback', () => {
    const { game, asset, dest, target } = interruptedUpdate()
    const destPath = dest + '/tiles.png'
    const editor = target + '.editor'
    writeFileSync(editor, 'editor save')
    let reads = 0
    fault.read = path => {
      if (path.endsWith('/' + destPath) && ++reads === 2) renameSync(editor, target)
    }
    expect(restoreMaterialRegistration(game, asset)).toMatchObject({ ok: false })
    expect(readFileSync(target, 'utf8')).toBe('editor save')
  })

  it('reports the untouched editor save if rollback stops while moving it', () => {
    const { game, asset, dest, target, original } = interruptedUpdate()
    const editor = target + '.editor'
    writeFileSync(editor, 'editor save')
    let retained = ''
    fault.rename = (from, to) => {
      if (!from.endsWith('/' + dest + '/tiles.png') || !to.includes('/originals/rollback-')) return
      fault.rename = undefined
      renameSync(editor, target)
      renameSync(from, to)
      retained = to
      throw new Error('interrupted rollback')
    }
    expect(restoreMaterialRegistration(game, asset)).toMatchObject({ ok: false, message: 'interrupted rollback' })
    expect(readFileSync(retained, 'utf8')).toBe('editor save')
    const result = restoreMaterialRegistration(game, asset)
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('originals/rollback-') })
    expect(readFileSync(target, 'utf8')).toBe('editor save')
    expect(readFileSync(retained, 'utf8')).toBe('editor save')
    const recovery = materialRegistrationPreview(game, asset)!
    expect(readFileSync(join(game, recovery.journal!, '../originals/0'))).toEqual(original)
  })

  it('preserves an editor save made between the last hash check and moving the original', () => {
    const { game, asset, maker, dest } = fixture()
    migrate(game, asset)
    changePixel(join(game, maker, 'tiles.png'))
    const target = join(game, dest, 'tiles.png')
    const editor = target + '.editor'
    writeFileSync(editor, 'new game edit')
    fault.rename = (from, to) => {
      if (from.endsWith('/' + dest + '/tiles.png') && to.includes('/originals/')) {
        fault.rename = undefined
        renameSync(editor, target)
      }
    }
    expect(registerMake(game, asset)).toMatchObject({ ok: false })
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
    migrate(game, asset)
    raw.motions.walk = { ...raw.motions.tiles, keyPoses: { file: path } }
    writeFileSync(layout, JSON.stringify(raw))
    const before = readFileSync(target)
    changePixel(makerFile)
    expect(materialRegistrationPreview(game, asset)).toMatchObject({
      state: 'blocked', reason: `다른 동작의 PNG와 경로가 겹칩니다: ${dest}/${path}`
    })
    expect(registerMake(game, asset).ok).toBe(false)
    expect(readFileSync(target)).toEqual(before)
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
    expect(registerMake(game, asset)).toMatchObject({ ok: false, message: 'unsupported link' })
    expect(readFileSync(target)).toEqual(original)
    expect(materialRegistrationPreview(game, asset)?.journal).toBeUndefined()
  })

  it('recovers an empty destination interrupted immediately after publication', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    fault.directory = path => {
      if (path.endsWith('/' + dest)) throw new Error('interrupted after directory')
    }
    expect(registerMake(game, asset, { checkpoint: point => {
      if (String(point) === 'after-directory') throw new Error('interrupted after directory')
    } })).toMatchObject({ ok: false, message: 'interrupted after directory' })
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
    expect(existsSync(join(game, dest))).toBe(false)
    fault.directory = undefined
    expect(registerMake(game, asset)).toEqual({ ok: true })
  })

  it('recovers at the recorded location when configuration points outside the game', () => {
    const { game, asset, target, original } = interruptedUpdate('after-originals')
    const outside = mkdtempSync(join(tmpdir(), 'wb-material-outside-'))
    copies.push(outside)
    symlinkSync(outside, join(game, 'remote'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'remote' }))
    expect(materialRegistrationPreview(game, asset)).toMatchObject({ state: 'recovery-needed', dir: 'assets/characters/' + asset })
    expect(restoreMaterialRegistration(game, asset)).toEqual({ ok: true })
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

  it('reports an additional final PNG before a first registration can omit it', () => {
    const { game, asset, maker, dest } = fixture()
    rmSync(join(game, dest), { recursive: true })
    unlinkSync(join(game, maker, 'registered.json'))
    const path = '05-material/_attempt-guide.png'
    const review = '05-material/additional-preview.png'
    cpSync(join(game, maker, 'tiles.png'), join(game, maker, path))
    cpSync(join(game, maker, 'tiles.png'), join(game, maker, review))
    const statusPath = join(game, maker, 'status.json')
    const status = JSON.parse(readFileSync(statusPath, 'utf8'))
    status.steps['05-material'].outputs.push({ file: path, label: '추가 그림' }, { file: review, label: '추가 미리보기' })
    writeFileSync(statusPath, JSON.stringify(status))
    const pending = materialRegistrationPreview(game, asset)!
    expect(pending).toMatchObject({ state: 'blocked', reason: expect.stringContaining(path) })
    expect(pending.pngChoices?.map(choice => choice.path)).toEqual([path, review])
    expect(registerMake(game, asset).ok).toBe(false)
    const [deploy, exclude] = pending.pngChoices!
    const choices = { [deploy.token]: 'deploy', [exclude.token]: 'review' } as const
    expect(materialRegistrationPreview(game, asset, undefined, choices)).toMatchObject({ state: 'new' })
    changePixel(join(game, maker, path))
    expect(registerMake(game, asset, { pngChoices: choices }).ok).toBe(false)
    const updated = materialRegistrationPreview(game, asset, undefined, choices)!.pngChoices![0].token
    expect(updated).not.toBe(deploy.token)
    expect(registerMake(game, asset, { pngChoices: { ...choices, [updated]: 'deploy' } })).toEqual({ ok: true })
    const record = JSON.parse(readFileSync(join(game, maker, 'registered-v2.json'), 'utf8'))
    expect(record.files[path]).toMatchObject({ role: 'reference', source: path, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(record.files).not.toHaveProperty([review])
    expect(readFileSync(join(game, dest, path))).toEqual(readFileSync(join(game, maker, path)))
    expect(existsSync(join(game, dest, review))).toBe(false)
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
