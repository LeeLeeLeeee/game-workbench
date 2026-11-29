import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, describe, expect, it } from 'vitest'
import { readV2 } from '../../src/main/assets/registrationState'
import { registerMake, registeredCurrent, registrationPreview } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { sha256 } from '../../src/main/infra/jsonStore'
import { tilesetCanvas, tileEntries, type TilesetOutput } from '../../src/shared/maker/tileset'
import type { TilesetSpecFile } from '../../src/shared/maker/files'
import { copyV1RegistrationGame } from '../fixtures/registration-game'

const copies: string[] = []
afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function fixture(sourceName: string, asset: string) {
  const game = mkdtempSync(join(tmpdir(), 'wb-static-registration-'))
  copies.push(game)
  const maker = 'art/make/' + asset
  const dest = join(game, 'assets/characters', asset)
  const production = join(game, maker)
  copyV1RegistrationGame(join(homedir(), 'agent-lab/games', sourceName), game, asset,
    [maker, `assets/characters/${asset}`, 'palettes', '.workbench/settings.json'])
  const preview = () => registrationPreview(game, asset)
  const register = (approval?: string) => registerMake(game, asset, { approval })
  const record = () => readV2(game, maker, asset)
  const todo = () => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null).find(entry => entry.char === asset)
  const snapshot = () => Object.fromEntries(readdirSync(dest, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => {
      const path = join(file.parentPath, file.name)
      return [path.slice(dest.length + 1), readFileSync(path)]
    }))
  const migrate = () => {
    expect(preview()).toMatchObject({ state: 'migrate', approval: expect.any(String) })
    expect(register(preview()?.approval)).toEqual({ ok: true })
  }
  return { game, dest, production, preview, register, record, todo, snapshot, migrate }
}

function revisePng(path: string) {
  const image = PNG.sync.read(readFileSync(path))
  image.data[0] ^= 2
  writeFileSync(path, PNG.sync.write(image))
}

const withGame = describe.skipIf(process.env.WB_REGISTRATION_GAMES !== '1')
const fixtures = [['ember-miner', 'mine_tiles16'], ['ink-archive', 'archive_tiles']] as const
const tilesetFiles = ['lower.png', 'tiles.aseprite', 'tiles.png', 'tileset.json']

withGame.each(fixtures)('tileset registration in %s', (source, asset) => {
  it('requires approval to adopt the standard exports and only republishes changed roots', () => {
    const f = fixture(source, asset)
    writeFileSync(join(f.dest, '05-tileset', 'user-note.txt'), 'my notes')
    const before = f.snapshot()
    const oldRecord = readFileSync(join(f.production, 'registered.json'))
    expect(f.todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('이전') })
    expect(f.register()).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
    expect(f.record()).toBeUndefined()
    expect(f.snapshot()).toEqual(before)
    f.migrate()
    const { '.workbench-registration': marker, ...adopted } = f.snapshot()
    expect(marker).toBeDefined()
    expect(adopted).toEqual(before)
    const previous = f.record()!
    expect(previous.kind).toBe('tileset')
    expect(Object.keys(previous.files).sort()).toEqual(tilesetFiles)
    expect(previous.assetJsonFields).toHaveLength(6)
    expect(registeredCurrent(f.game, asset, '05-tileset')).toBe(true)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })

    const edited = 'lower.png'
    revisePng(join(f.production, edited))
    const next = readFileSync(join(f.production, edited))
    expect(f.preview()?.state).toBe('update')
    expect(registeredCurrent(f.game, asset, '05-tileset')).toBe(false)
    expect(f.todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('반영') })
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, '.workbench-registration': marker, [edited]: next })
    expect(f.record()).toMatchObject({ revision: previous.revision + 1, registrationId: previous.registrationId,
      files: { [edited]: { sha256: sha256(next) } } })
    expect(readFileSync(join(f.production, 'registered.json'))).toEqual(oldRecord)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })

  it('installs only the four contract paths and generated registration metadata', () => {
    const f = fixture(source, asset)
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    expect(f.preview()?.state).toBe('new')
    expect(f.register()).toEqual({ ok: true })
    expect(Object.keys(f.snapshot()).sort()).toEqual(['.workbench-registration', 'asset.json', ...tilesetFiles])
    expect(f.record()?.assetJsonFields.map(field => field.motion).sort()).toEqual(['lower', 'lower', 'lower', 'tiles', 'tiles', 'tiles'])
    expect(existsSync(join(f.production, 'registered.json'))).toBe(false)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })
})

withGame('tileset conflicts', () => {
  it('publishes a taller atlas with its automatic frame height in the same generation', () => {
    const f = fixture(...fixtures[0])
    f.migrate()
    const before = f.snapshot()
    const specPath = join(f.production, 'spec.json')
    const spec = JSON.parse(readFileSync(specPath, 'utf8')) as TilesetSpecFile
    spec.tileset.layout = 47
    const [cols, rows] = tilesetCanvas(spec.tileset)
    spec.criteria.grid = { cols, rows }
    writeFileSync(specPath, JSON.stringify(spec))
    const metaPath = join(f.production, 'tileset.json')
    const metadata = JSON.parse(readFileSync(metaPath, 'utf8')) as TilesetOutput
    metadata.layout = 47
    metadata.tiles = tileEntries(spec.tileset)
    metadata.mismatches = []
    writeFileSync(metaPath, JSON.stringify(metadata))
    const atlas = PNG.sync.write(new PNG({ width: 256, height: 192 }))
    writeFileSync(join(f.production, 'tiles.png'), atlas)

    expect(f.preview()?.state).toBe('update')
    expect(f.register()).toEqual({ ok: true })
    const { 'asset.json': layoutBytes, ...rest } = f.snapshot()
    const { 'asset.json': previousLayout, ...otherFiles } = before
    const layout = JSON.parse(previousLayout.toString('utf8'))
    expect(layout.motions.tiles.frameHeight).toBe(64)
    layout.motions.tiles.frameHeight = 192
    expect(JSON.parse(layoutBytes.toString('utf8'))).toEqual(layout)
    expect(rest).toEqual({ ...otherFiles, 'tiles.png': atlas, 'tileset.json': readFileSync(metaPath) })
    expect(f.record()?.assetJsonFields).toContainEqual(expect.objectContaining({ motion: 'tiles', field: 'frameHeight', value: 192 }))
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })

  it('refuses a lower PNG of the wrong size before publishing any change', () => {
    const f = fixture(...fixtures[0])
    f.migrate()
    const before = f.snapshot()
    const previous = f.record()
    revisePng(join(f.production, 'tiles.png'))
    writeFileSync(join(f.production, 'lower.png'), PNG.sync.write(new PNG({ width: 31, height: 32 })))
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('lower.png') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)
  })

  it('preserves an independently edited contract path when the producer also changed it', () => {
    const f = fixture(...fixtures[0])
    f.migrate()
    revisePng(join(f.dest, 'lower.png'))
    writeFileSync(join(f.production, 'lower.png'), PNG.sync.write(new PNG({ width: 32, height: 32 })))
    const before = f.snapshot()
    const previous = f.record()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('lower.png') })
    expect(f.todo()?.item?.group).toBe('stopped')
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)
  })

  it('refuses to publish a new layout alongside an incompatible game-side lower PNG', () => {
    const f = fixture(...fixtures[0])
    f.migrate()
    const metaPath = join(f.production, 'tileset.json')
    const metadata = JSON.parse(readFileSync(metaPath, 'utf8')) as TilesetOutput
    writeFileSync(metaPath, JSON.stringify({ ...metadata, pairs: metadata.pairs + 1 }))
    writeFileSync(join(f.dest, 'lower.png'), PNG.sync.write(new PNG({ width: 31, height: 32 })))
    const before = f.snapshot()
    const previous = f.record()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('lower.png') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)
  })
})

withGame('tileset v1 proof and retained layout', () => {
  it('does not claim a root that the v1 output list did not publish', () => {
    const f = fixture(...fixtures[0])
    const path = join(f.production, 'status.json')
    const status = JSON.parse(readFileSync(path, 'utf8'))
    status.steps['05-tileset'].outputs = status.steps['05-tileset'].outputs.filter((output: { file: string }) => output.file !== 'lower.png')
    writeFileSync(path, JSON.stringify(status))
    const before = f.snapshot()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('lower.png') })
    expect(f.register().ok).toBe(false)
    expect(f.record()).toBeUndefined()
    expect(f.snapshot()).toEqual(before)
  })

  it.each([true, false])('identifies a prior tileset export from the archived registration attempt (proof usable: %s)', (valid) => {
    const f = fixture(...fixtures[0])
    const step = '05-tileset'
    const statusPath = join(f.production, 'status.json')
    const status = JSON.parse(readFileSync(statusPath, 'utf8'))
    const last = status.steps[step]
    const archive = join(f.production, step, '_attempt-' + last.attempt)
    mkdirSync(join(archive, 'outputs'), { recursive: true })
    for (const root of tilesetFiles) {
      const archived = root.endsWith('.png') ? join(archive, 'outputs', root) : join(archive, root)
      writeFileSync(archived, readFileSync(join(f.production, root)))
    }
    writeFileSync(join(archive, 'checks.json'), valid ? readFileSync(join(f.dest, step, 'checks.json')) : 'another attempt')
    const v1 = JSON.parse(readFileSync(join(f.production, 'registered.json'), 'utf8'))
    last.startedAt = last.endedAt = new Date(Date.parse(v1.at) + 1000).toISOString()
    last.attempt++
    writeFileSync(statusPath, JSON.stringify(status))
    revisePng(join(f.production, 'lower.png'))
    const before = f.snapshot()
    if (!valid) {
      expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('lower.png') })
      expect(f.register().ok).toBe(false)
      expect(f.snapshot()).toEqual(before)
      return
    }
    const review = f.preview()!
    expect(review).toMatchObject({ state: 'migrate', approval: expect.any(String),
      files: expect.arrayContaining([{ path: 'lower.png', detail: expect.stringContaining('/outputs/lower.png') }]) })
    expect(f.register(review.approval)).toEqual({ ok: true })
    const { '.workbench-registration': marker, ...files } = f.snapshot()
    expect(marker).toBeDefined()
    expect(files).toEqual(before)
    expect(f.preview()?.state).toBe('update')
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()['lower.png']).toEqual(readFileSync(join(f.production, 'lower.png')))
  })

  it('validates retained manual frames while publishing new metadata', () => {
    const f = fixture(...fixtures[0])
    f.migrate()
    const framesPath = join(f.dest, 'asset.json')
    const layout = JSON.parse(readFileSync(framesPath, 'utf8'))
    layout.motions.tiles.frameWidth--
    writeFileSync(framesPath, JSON.stringify(layout))
    const metaPath = join(f.production, 'tileset.json')
    const metadata = JSON.parse(readFileSync(metaPath, 'utf8')) as TilesetOutput
    writeFileSync(metaPath, JSON.stringify({ ...metadata, pairs: metadata.pairs + 1 }))
    const before = f.snapshot()
    const previous = f.record()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('motions.tiles.frameWidth') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)
  })

  it('adopts a previously managed game file that already matches the confirmed output', () => {
    const f = fixture(...fixtures[0])
    f.migrate()
    const path = join(f.dest, 'lower.png')
    revisePng(path)
    const bytes = readFileSync(path)
    writeFileSync(join(f.production, 'lower.png'), bytes)
    const inode = statSync(path).ino
    const before = f.snapshot()
    const previous = f.record()!
    const review = f.preview()!
    expect(review).toMatchObject({ state: 'update', approval: expect.any(String),
      files: expect.arrayContaining([{ path: 'lower.png', detail: expect.stringContaining('인수') }]) })
    expect(f.register().ok).toBe(false)
    expect(f.record()).toEqual(previous)
    expect(f.register(review.approval)).toEqual({ ok: true })
    expect(f.snapshot()).toEqual(before)
    expect(statSync(path).ino).toBe(inode)
    expect(f.record()).toMatchObject({ revision: previous.revision + 1, files: { 'lower.png': { sha256: sha256(bytes) } } })
  })
})

const items = [['ember-miner', 'ember_icon'], ['ink-archive', 'stamp_icon']] as const

function archiveExports(f: ReturnType<typeof fixture>, step: string, roots: string[], valid = true) {
  const statusPath = join(f.production, 'status.json')
  const status = JSON.parse(readFileSync(statusPath, 'utf8'))
  const last = status.steps[step]
  const archive = join(f.production, step, '_attempt-' + last.attempt)
  mkdirSync(archive, { recursive: true })
  for (const root of roots) writeFileSync(join(archive, root), readFileSync(join(f.production, root)))
  writeFileSync(join(archive, 'checks.json'), valid ? readFileSync(join(f.dest, step, 'checks.json')) : 'another attempt')
  const v1 = JSON.parse(readFileSync(join(f.production, 'registered.json'), 'utf8'))
  last.startedAt = last.endedAt = new Date(Date.parse(v1.at) + 1000).toISOString()
  last.attempt++
  writeFileSync(statusPath, JSON.stringify(status))
}

withGame.each(items)('item registration in %s', (source, asset) => {
  const roots = [`${asset}.aseprite`, `${asset}.png`, 'item.json'].sort()
  it('adopts a proven prior attempt and republishes only the changed icon', () => {
    const f = fixture(source, asset)
    writeFileSync(join(f.dest, 'user-note.txt'), 'my notes')
    const before = f.snapshot()
    const oldRecord = readFileSync(join(f.production, 'registered.json'))
    archiveExports(f, '05-item', roots)
    revisePng(join(f.production, `${asset}.png`))
    const next = readFileSync(join(f.production, `${asset}.png`))
    expect(f.todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('이전') })
    expect(f.preview()?.files).toContainEqual({ path: `${asset}.png`, detail: expect.stringContaining(`/${asset}.png`) })
    expect(f.register()).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
    f.migrate()
    const { '.workbench-registration': marker, ...adopted } = f.snapshot()
    expect(marker).toBeDefined()
    expect(adopted).toEqual(before)
    const previous = f.record()!
    expect(previous.kind).toBe('item')
    expect(Object.keys(previous.files).sort()).toEqual(roots)
    expect(previous.assetJsonFields).toHaveLength(3)
    expect(f.todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('반영') })
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, '.workbench-registration': marker, [`${asset}.png`]: next })
    expect(f.record()).toMatchObject({ revision: previous.revision + 1, registrationId: previous.registrationId,
      files: { [`${asset}.png`]: { sha256: sha256(next) } } })
    expect(readFileSync(join(f.production, 'registered.json'))).toEqual(oldRecord)
    expect(registeredCurrent(f.game, asset, '05-item')).toBe(true)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })

  it('installs only the contract roots and generated registration metadata', () => {
    const f = fixture(source, asset)
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    expect(f.preview()?.state).toBe('new')
    expect(f.register()).toEqual({ ok: true })
    expect(Object.keys(f.snapshot()).sort()).toEqual(['.workbench-registration', 'asset.json', ...roots].sort())
    expect(Object.keys(f.record()?.files ?? {}).sort()).toEqual(roots)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })
})

withGame('item conflicts', () => {
  it('blocks an invalid grip and allows a valid held-item grip in the same update', () => {
    const [source, asset] = items[0]
    const f = fixture(source, asset)
    f.migrate()
    const before = f.snapshot()
    const previous = f.record()
    const specPath = join(f.production, 'spec.json')
    const spec = JSON.parse(readFileSync(specPath, 'utf8'))
    spec.item.held = true
    writeFileSync(specPath, JSON.stringify(spec))
    const meta = join(f.production, 'item.json')
    writeFileSync(meta, JSON.stringify({ size: 16, grip: [16, 0] }))
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('item.json') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)
    writeFileSync(meta, JSON.stringify({ size: 16, grip: [15, 0] }))
    expect(f.preview()?.state).toBe('update')
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, 'item.json': readFileSync(meta) })
  })

  it('keeps valid manual game metadata and blocks publication when that metadata is incompatible', () => {
    const [source, asset] = items[0]
    const f = fixture(source, asset)
    f.migrate()
    const meta = join(f.dest, 'item.json')
    writeFileSync(meta, JSON.stringify({ size: 32, grip: null }))
    revisePng(join(f.production, `${asset}.png`))
    const before = f.snapshot()
    const previous = f.record()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('item.json') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)
    writeFileSync(meta, JSON.stringify({ size: 16, grip: null, userNote: 'keep' }))
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, 'item.json': readFileSync(meta), [`${asset}.png`]: readFileSync(join(f.production, `${asset}.png`)) })
  })
})

const props = [['ember-miner', 'ore_cart'], ['ink-archive', 'book_pile']] as const

withGame.each(props)('prop registration in %s', (source, asset) => {
  const roots = [`${asset}.aseprite`, `${asset}.png`, 'prop.json'].sort()
  it('adopts the older export with approval and republishes only the changed picture', () => {
    const f = fixture(source, asset)
    writeFileSync(join(f.dest, 'user-note.txt'), 'do not overwrite')
    const before = f.snapshot()
    const oldRecord = readFileSync(join(f.production, 'registered.json'))
    archiveExports(f, '05-prop', roots)
    const picture = `${asset}.png`
    revisePng(join(f.production, picture))
    const next = readFileSync(join(f.production, picture))
    expect(f.todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('이전') })
    expect(f.preview()?.files).toContainEqual({ path: picture, detail: expect.stringContaining(`/${picture}`) })
    expect(f.register()).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
    f.migrate()
    const { '.workbench-registration': marker, ...adopted } = f.snapshot()
    expect(marker).toBeDefined()
    expect(adopted).toEqual(before)
    const previous = f.record()!
    expect(previous.kind).toBe('prop')
    expect(Object.keys(previous.files).sort()).toEqual(roots)
    expect(previous.assetJsonFields).toHaveLength(3)
    expect(f.todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('반영') })
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, '.workbench-registration': marker, [picture]: next })
    expect(f.record()).toMatchObject({ revision: previous.revision + 1, registrationId: previous.registrationId,
      files: { [picture]: { sha256: sha256(next) } } })
    expect(readFileSync(join(f.production, 'registered.json'))).toEqual(oldRecord)
    expect(registeredCurrent(f.game, asset, '05-prop')).toBe(true)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })

  it('installs only the three contract roots and generated registration metadata', () => {
    const f = fixture(source, asset)
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    expect(f.preview()?.state).toBe('new')
    expect(f.register()).toEqual({ ok: true })
    expect(Object.keys(f.snapshot()).sort()).toEqual(['.workbench-registration', 'asset.json', ...roots].sort())
    expect(Object.keys(f.record()?.files ?? {}).sort()).toEqual(roots)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })
})

withGame('prop conflicts', () => {
  it('rejects an anchor outside the canvas or a collision box outside the footprint', () => {
    const f = fixture(...props[1])
    f.migrate()
    const before = f.snapshot()
    const previous = f.record()
    const path = join(f.production, 'prop.json')
    const metadata = JSON.parse(readFileSync(path, 'utf8'))
    for (const change of [{ anchor: [16, 49] }, { collision: { x: 5, y: 31, width: 22, height: 3 } }]) {
      writeFileSync(path, JSON.stringify({ ...metadata, ...change }))
      expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('prop.json') })
      expect(f.todo()?.item?.group).toBe('stopped')
      expect(f.register().ok).toBe(false)
      expect(f.snapshot()).toEqual(before)
      expect(f.record()).toEqual(previous)
    }
    writeFileSync(path, JSON.stringify({ ...metadata, anchor: [15, 48] }))
    expect(f.preview()?.state).toBe('update')
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, 'prop.json': readFileSync(path) })
  })

  it('preserves a compatible game-side placement and refuses an incompatible footprint', () => {
    const [source, asset] = props[0]
    const f = fixture(source, asset)
    f.migrate()
    const path = join(f.dest, 'prop.json')
    const metadata = JSON.parse(readFileSync(path, 'utf8'))
    writeFileSync(path, JSON.stringify({ ...metadata, footprint: [1, 1] }))
    revisePng(join(f.production, `${asset}.png`))
    const before = f.snapshot()
    const previous = f.record()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('prop.json') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)
    writeFileSync(path, JSON.stringify({ ...metadata, anchor: [31, 64] }))
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, 'prop.json': readFileSync(path), [`${asset}.png`]: readFileSync(join(f.production, `${asset}.png`)) })
  })
})
