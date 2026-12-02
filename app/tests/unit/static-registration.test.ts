import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { PNG } from 'pngjs'
import { afterEach, describe, expect, it } from 'vitest'
import { readV2 } from '../../src/main/assets/registrationState'
import { registerMake, registeredCurrent, registrationPreview } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { sha256 } from '../../src/main/infra/jsonStore'
import { tilesetCanvas, tileEntries, type TilesetOutput } from '../../src/shared/maker/tileset'
import type { TilesetSpecFile } from '../../src/shared/maker/files'
import { copyV1RegistrationGame, skipUnlessRegistrationGames, type RegistrationGame } from '../fixtures/registration-game'

const copies: string[] = []
afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function fixture(sourceName: RegistrationGame, asset: string) {
  const game = mkdtempSync(join(tmpdir(), 'wb-static-registration-'))
  copies.push(game)
  const maker = 'art/make/' + asset
  const dest = join(game, 'assets/characters', asset)
  const production = join(game, maker)
  copyV1RegistrationGame(sourceName, game, asset,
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

const missingInkArchive = skipUnlessRegistrationGames('ink-archive')
const missingEmberMiner = skipUnlessRegistrationGames('ember-miner')
const fixtures = [['ember-miner', 'mine_tiles16'], ['ink-archive', 'archive_tiles']] as const
const tilesetFiles = ['lower.png', 'tiles.aseprite', 'tiles.png', 'tileset.json']

describe.each(fixtures)('tileset registration in %s', (source, asset) => {
  const registration = it.skipIf(source === 'ink-archive' ? missingInkArchive : missingEmberMiner)
  registration('requires approval to adopt the standard exports and only republishes changed roots', () => {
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

  registration('installs only the four contract paths and generated registration metadata', () => {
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

describe.skipIf(missingEmberMiner)('tileset variants registration', () => {
  function makeVariants(f: ReturnType<typeof fixture>, delta = 0) {
    const metadataPath = join(f.production, 'tileset.json')
    const metadata = JSON.parse(readFileSync(metadataPath, 'utf8')) as TilesetOutput
    const variants = { file: 'variants.png', upper: 2, lower: 1, weights: { upper: [3, 1, 1], lower: [2, 1] } }
    const png = PNG.sync.write(new PNG({ width: metadata.tileWidth * 3 + delta, height: metadata.tileHeight }))
    writeFileSync(metadataPath, JSON.stringify({ ...metadata, variants }))
    writeFileSync(join(f.production, variants.file), png)
    return png
  }

  it('installs variants as an extra output and compares changes without adding a motion', () => {
    const f = fixture(...fixtures[0])
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    const png = makeVariants(f)
    expect(f.preview()).toMatchObject({ state: 'new', files: expect.arrayContaining([{ path: 'variants.png', detail: '추가' }]) })
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()['variants.png']).toEqual(png)
    expect(f.record()?.files['variants.png']).toMatchObject({ sha256: sha256(png), role: 'output' })
    expect(f.record()?.assetJsonFields.map(field => field.motion).sort()).toEqual(['lower', 'lower', 'lower', 'tiles', 'tiles', 'tiles'])
    revisePng(join(f.production, 'variants.png'))
    expect(f.preview()).toMatchObject({ state: 'update', files: expect.arrayContaining([{ path: 'variants.png', detail: '교체' }]) })
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()['variants.png']).toEqual(readFileSync(join(f.production, 'variants.png')))
  })

  it('blocks an incorrectly sized variants PNG before installation', () => {
    const f = fixture(...fixtures[0])
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    makeVariants(f, 1)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('variants.png의 크기') })
    expect(f.register().ok).toBe(false)
    expect(existsSync(f.dest)).toBe(false)
  })

  it('includes a published v1 variants PNG in the migration without rewriting it', () => {
    const f = fixture(...fixtures[0])
    const png = makeVariants(f)
    const path = join(f.production, 'status.json')
    const status = JSON.parse(readFileSync(path, 'utf8'))
    status.steps['05-tileset'].outputs.push({ file: 'variants.png', label: '바닥 변형' })
    writeFileSync(path, JSON.stringify(status))
    writeFileSync(join(f.dest, 'tileset.json'), readFileSync(join(f.production, 'tileset.json')))
    writeFileSync(join(f.dest, 'variants.png'), png)
    const before = f.snapshot()
    expect(f.preview()).toMatchObject({ state: 'migrate', files: expect.arrayContaining([
      { path: 'variants.png', detail: expect.stringContaining('제작 결과') }
    ]) })
    f.migrate()
    const { '.workbench-registration': marker, ...after } = f.snapshot()
    expect(marker).toBeDefined()
    expect(after).toEqual(before)
    expect(f.record()?.files['variants.png']).toMatchObject({ sha256: sha256(png), origin: 'adopted' })
  })

  it.each([false, true])('checks the v1 variants motion before adopting its PNG with manual fields = %s', manual => {
    const f = fixture(...fixtures[0])
    const png = makeVariants(f)
    const path = join(f.production, 'status.json')
    const status = JSON.parse(readFileSync(path, 'utf8'))
    status.steps['05-tileset'].outputs.push({ file: 'variants.png', label: '바닥 변형' })
    writeFileSync(path, JSON.stringify(status))
    writeFileSync(join(f.dest, 'tileset.json'), readFileSync(join(f.production, 'tileset.json')))
    writeFileSync(join(f.dest, 'variants.png'), png)
    const layoutPath = join(f.dest, 'asset.json')
    const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
    const { width, height } = PNG.sync.read(png)
    layout.motions.variants = { frameWidth: width, frameHeight: height, frameCount: 1, ...(manual ? { fps: 5 } : {}) }
    writeFileSync(layoutPath, JSON.stringify(layout))
    const before = f.snapshot()
    if (manual) {
      expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('variants.png') })
      expect(f.register().ok).toBe(false)
      expect(f.snapshot()).toEqual(before)
      return
    }
    expect(f.preview()).toMatchObject({ state: 'migrate', files: expect.arrayContaining([
      { path: 'variants.png', detail: expect.stringContaining('제작 결과') }
    ]) })
    f.migrate()
    const { '.workbench-registration': marker, ...after } = f.snapshot()
    expect(marker).toBeDefined()
    expect(after).toEqual(before)
    expect(f.record()?.files['variants.png']).toMatchObject({ sha256: sha256(png), origin: 'adopted' })
    expect(f.preview()?.state).toBe('current')

    const metadataPath = join(f.production, 'tileset.json')
    const metadata = JSON.parse(readFileSync(metadataPath, 'utf8'))
    metadata.variants.upper++
    metadata.variants.weights.upper.push(1)
    writeFileSync(metadataPath, JSON.stringify(metadata))
    const newWidth = metadata.tileWidth * (metadata.variants.upper + metadata.variants.lower)
    const sheetPath = join(f.production, 'variants.png')
    writeFileSync(sheetPath, PNG.sync.write(new PNG({ width: newWidth, height })))
    expect(f.register()).toEqual({ ok: true })
    const published = JSON.parse(readFileSync(layoutPath, 'utf8'))
    expect(published.motions.variants).toEqual({ frameWidth: newWidth, frameHeight: height, frameCount: 1 })

    published.motions.variants.fps = 5
    writeFileSync(layoutPath, JSON.stringify(published))
    revisePng(sheetPath)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('variants.png') })
  })

  it('migrates a v1 tileset without variants before publishing the new variant sheet', () => {
    const f = fixture(...fixtures[0])
    const png = makeVariants(f)
    const path = join(f.production, 'status.json')
    const status = JSON.parse(readFileSync(path, 'utf8'))
    const step = '05-tileset'
    const final = status.steps[step]
    const archive = join(f.production, step, '_attempt-' + final.attempt)
    mkdirSync(join(archive, 'outputs'), { recursive: true })
    for (const root of tilesetFiles) {
      writeFileSync(join(archive, root.endsWith('.png') ? 'outputs/' + root : root), readFileSync(join(f.dest, root)))
    }
    writeFileSync(join(archive, 'checks.json'), readFileSync(join(f.dest, step, 'checks.json')))
    const v1 = JSON.parse(readFileSync(join(f.production, 'registered.json'), 'utf8'))
    final.startedAt = final.endedAt = new Date(Date.parse(v1.at) + 1000).toISOString()
    final.attempt++
    final.outputs.push({ file: 'variants.png', label: '바닥 변형' })
    writeFileSync(path, JSON.stringify(status))
    f.migrate()
    expect(f.snapshot()['variants.png']).toBeUndefined()
    expect(f.preview()).toMatchObject({ state: 'update', files: expect.arrayContaining([{ path: 'variants.png', detail: '추가' }]) })
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()['variants.png']).toEqual(png)
  })
})

describe.skipIf(missingEmberMiner)('tileset conflicts', () => {
  function tallerAtlas(f: ReturnType<typeof fixture>) {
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
    return { atlas, metaPath }
  }

  it('publishes a taller atlas with its automatic frame height in the same generation', () => {
    const f = fixture(...fixtures[0])
    f.migrate()
    const before = f.snapshot()
    const { atlas, metaPath } = tallerAtlas(f)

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

  it.each(['automatic', 'unproven'])('second review: publishes the full resized atlas with %s old frames', evidence => {
    const f = fixture(...fixtures[0])
    archiveExports(f, '05-tileset', tilesetFiles)
    revisePng(join(f.production, 'tiles.png'))
    writeFileSync(join(f.dest, 'tiles.png'), readFileSync(join(f.production, 'tiles.png')))
    archiveExports(f, '05-tileset', tilesetFiles)
    const { atlas } = tallerAtlas(f)
    const layoutPath = join(f.dest, 'asset.json')
    const oldLayout = JSON.parse(readFileSync(layoutPath, 'utf8'))
    if (evidence === 'unproven') oldLayout.motions.tiles.frameHeight = 32
    writeFileSync(layoutPath, JSON.stringify(oldLayout))
    f.migrate()

    const choice = f.preview()
    expect(choice).toMatchObject({ state: 'update', approval: expect.any(String) })
    expect(choice?.files).toContainEqual({ path: 'asset.json',
      detail: expect.stringContaining(evidence === 'unproven' ? '256×32 → 256×192' : '256×64 → 256×192') })
    expect(f.register(choice?.approval).ok).toBe(true)
    expect(readFileSync(join(f.dest, 'tiles.png'))).toEqual(atlas)
    expect(JSON.parse(readFileSync(layoutPath, 'utf8')).motions.tiles).toEqual({
      ...oldLayout.motions.tiles, frameHeight: 192, frameCount: 1
    })
  })

  it('repairs only the old edit file and defers atlas adoption and layout to the next publication', () => {
    const f = fixture(...fixtures[0])
    f.migrate()
    const previous = f.record()!
    const editorPath = join(f.dest, 'tiles.aseprite')
    const oldEditor = readFileSync(editorPath)
    const { atlas, metaPath } = tallerAtlas(f)
    writeFileSync(join(f.dest, 'tiles.png'), atlas)
    rmSync(editorPath)
    const beforeRepair = f.snapshot()

    const repair = f.preview()
    expect(repair?.state).toBe('repair')
    expect(f.register(repair?.approval)).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...beforeRepair, 'tiles.aseprite': oldEditor })
    expect(f.record()).toMatchObject({ files: previous.files, assetJsonFields: previous.assetJsonFields })

    const update = f.preview()
    expect(update).toMatchObject({ state: 'update', fileChoices: { files: [{ path: 'tiles.png', keep: true, replace: true }] } })
    expect(f.register(JSON.stringify({ token: update?.fileChoices?.token, files: { 'tiles.png': 'replace' } }))).toEqual({ ok: true })
    const after = f.snapshot()
    expect(after['tiles.png']).toEqual(atlas)
    expect(after['tileset.json']).toEqual(readFileSync(metaPath))
    expect(JSON.parse(after['asset.json'].toString()).motions.tiles.frameHeight).toBe(192)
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

describe.skipIf(missingEmberMiner)('tileset v1 proof and retained layout', () => {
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
    expect(review).toMatchObject({ state: 'update', fileChoices: { files: [{ path: 'lower.png', keep: true, replace: true }] } })
    expect(f.register().ok).toBe(false)
    expect(f.record()).toEqual(previous)
    expect(f.register(JSON.stringify({ token: review.fileChoices?.token, files: { 'lower.png': 'replace' } }))).toEqual({ ok: true })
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

describe.each(items)('item registration in %s', (source, asset) => {
  const registration = it.skipIf(source === 'ink-archive' ? missingInkArchive : missingEmberMiner)
  const roots = [`${asset}.aseprite`, `${asset}.png`, 'item.json'].sort()
  registration('adopts a proven prior attempt and republishes only the changed icon', () => {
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

  registration('installs only the contract roots and generated registration metadata', () => {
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

describe.each([
  ['ember-miner', 'mine_tiles16', 'tiles.aseprite', 'lower.png'],
  ['ink-archive', 'stamp_icon', 'stamp_icon.aseprite', 'stamp_icon.png'],
  ['ember-miner', 'ore_cart', 'ore_cart.aseprite', 'ore_cart.png']
] as const)('%s %s editor conflicts', (source, asset, editor, png) => {
  const registration = it.skipIf(source === 'ink-archive' ? missingInkArchive : missingEmberMiner)
  registration.each(['keep', 'replace'])('lets the user choose to %s the game editor file and publish the PNG', decision => {
    const f = fixture(source, asset)
    f.migrate()
    const installed = f.record()!.files[editor]
    const workEditor = join(f.production, editor)
    const gameEditor = join(f.dest, editor)
    const makerBytes = readFileSync(workEditor)
    makerBytes.writeUInt32LE(makerBytes.readUInt32LE(14) + 1, 14)
    writeFileSync(workEditor, makerBytes)
    const gameBytes = readFileSync(gameEditor)
    gameBytes.writeUInt32LE(gameBytes.readUInt32LE(14) + 2, 14)
    writeFileSync(gameEditor, gameBytes)
    revisePng(join(f.production, png))
    const before = f.snapshot()

    const preview = f.preview()
    expect(preview).toMatchObject({ state: 'update', approval: expect.any(String), keepApproval: expect.any(String) })
    const keepApproval = preview?.keepApproval
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    const published = f.register(decision === 'keep' ? keepApproval : preview?.approval)
    if (!published.ok) throw new Error(published.message)

    const final = f.record()!
    expect(f.snapshot()).toEqual({ ...before, [editor]: decision === 'keep' ? gameBytes : makerBytes,
      [png]: readFileSync(join(f.production, png)) })
    if (decision === 'keep') {
      expect(final.files[editor]).toEqual(installed)
      expect(published.backups).toBeUndefined()
    } else {
      expect(published.backups).toEqual([{ path: editor, backup: expect.stringContaining('/originals/') }])
      expect(readFileSync(join(f.game, published.backups![0].backup))).toEqual(gameBytes)
      expect(f.preview()?.backups).toEqual(published.backups)
    }
    expect(f.preview()?.state).toBe('current')
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })
})

describe.skipIf(missingEmberMiner)('item conflicts', () => {
  it.each(['keep', 'replace'])('second review: rejects a stale %s approval after an editor conflict disappears', decision => {
    const f = fixture(...items[0])
    f.migrate()
    const editor = 'ember_icon.aseprite'
    const old = readFileSync(join(f.dest, editor))
    const maker = Buffer.from(old)
    maker.writeUInt32LE(old.readUInt32LE(14) + 1, 14)
    writeFileSync(join(f.production, editor), maker)
    const edited = Buffer.from(old)
    edited.writeUInt32LE(old.readUInt32LE(14) + 2, 14)
    writeFileSync(join(f.dest, editor), edited)
    revisePng(join(f.production, 'ember_icon.png'))
    const choice = f.preview()
    expect(choice).toMatchObject({ approval: expect.any(String), keepApproval: expect.any(String) })
    writeFileSync(join(f.dest, editor), old)
    const before = f.snapshot()

    expect(f.register(decision === 'keep' ? choice?.keepApproval : choice?.approval)).toMatchObject({
      ok: false, message: expect.stringContaining('미리보기가 바뀌었습니다')
    })
    expect(f.snapshot()).toEqual(before)
    expect(f.preview()).toMatchObject({ state: 'update' })
    expect(f.preview()?.choicePaths).toBeUndefined()
  })

  it.each(['keep', 'replace'])('second review: can %s an ambiguous v1 item after its picture grows', choice => {
    const f = fixture(...items[0])
    const picture = 'ember_icon.png'
    const roots = [picture, 'item.json', 'ember_icon.aseprite']
    archiveExports(f, '05-item', roots)
    revisePng(join(f.production, picture))
    writeFileSync(join(f.dest, picture), readFileSync(join(f.production, picture)))
    archiveExports(f, '05-item', roots)
    const specPath = join(f.production, 'spec.json')
    const spec = JSON.parse(readFileSync(specPath, 'utf8'))
    spec.item.size = 24
    spec.criteria.grid = { cols: 24, rows: 24 }
    writeFileSync(specPath, JSON.stringify(spec))
    const next = PNG.sync.write(new PNG({ width: 24, height: 24 }))
    writeFileSync(join(f.production, picture), next)
    writeFileSync(join(f.production, 'item.json'), JSON.stringify({ size: 24, grip: null }))
    f.migrate()
    const before = f.snapshot()

    const preview = f.preview()
    expect(preview).toMatchObject({ state: 'update', approval: expect.any(String), keepApproval: expect.any(String) })
    expect(f.register(choice === 'keep' ? preview?.keepApproval : preview?.approval).ok).toBe(true)
    const after = f.snapshot()
    if (choice === 'keep') expect(after).toEqual(before)
    else expect(after[picture]).toEqual(next)
    const size = choice === 'keep' ? 16 : 24
    expect(JSON.parse(after['item.json'].toString()).size).toBe(size)
    expect(JSON.parse(after['asset.json'].toString()).motions.ember_icon).toMatchObject({
      frameWidth: size, frameHeight: size, frameCount: 1
    })
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })

  it('second review: repairs a game-selected pose from the exact last publication', () => {
    const f = fixture(...items[0])
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    const pose = 'pose.png'
    const source = join(f.production, pose)
    const bytes = readFileSync(join(f.production, 'ember_icon.png'))
    writeFileSync(source, bytes)
    writeFileSync(join(f.production, 'asset.json'), JSON.stringify({ version: 1, motions: {
      ember_icon: { frameWidth: 16, frameHeight: 16, frameCount: 1, keyPoses: { file: pose, columns: 1, frames: [1] } }
    } }))
    expect(f.register()).toEqual({ ok: true })
    expect(f.record()?.files[pose]).toMatchObject({ role: 'reference', sha256: sha256(bytes) })
    rmSync(join(f.dest, pose))
    revisePng(join(f.production, 'ember_icon.png'))
    const before = f.snapshot()

    const repair = f.preview()
    expect(repair).toMatchObject({ state: 'repair', approval: expect.any(String),
      files: [{ path: pose, detail: '마지막 설치본으로 복구' }] })
    expect(f.register(repair?.approval)).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, [pose]: bytes })
    expect(f.preview()?.state).toBe('update')
    rmSync(join(f.dest, pose))
    revisePng(source)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining(pose) })
  })

  it.each(['zlib header', 'decoded length'])('second review: rejects a cel with an invalid %s', damage => {
    const f = fixture(...items[0])
    f.migrate()
    const editor = 'ember_icon.aseprite'
    const gamePath = join(f.dest, editor)
    const source = join(f.production, editor)
    const old = readFileSync(gamePath)
    const edited = Buffer.from(old)
    edited.writeUInt32LE(old.readUInt32LE(14) + 1, 14)
    writeFileSync(gamePath, edited)
    const bytes = readFileSync(source)
    const frameEnd = 128 + bytes.readUInt32LE(128)
    let chunk = 144
    while (chunk < frameEnd &&
        (bytes.readUInt16LE(chunk + 4) !== 0x2005 || bytes.readUInt16LE(chunk + 13) !== 2)) {
      chunk += bytes.readUInt32LE(chunk)
    }
    expect(chunk).toBeLessThan(frameEnd)
    if (damage === 'zlib header') {
      bytes.fill(0, chunk + 26, chunk + 28)
      writeFileSync(source, bytes)
    } else {
      const header = bytes.subarray(0, chunk + 26)
      const pixels = deflateSync(Buffer.alloc(1))
      const tail = bytes.subarray(chunk + bytes.readUInt32LE(chunk))
      const broken = Buffer.concat([header, pixels, tail])
      const sizeChange = broken.length - bytes.length
      broken.writeUInt32LE(broken.length, 0)
      broken.writeUInt32LE(bytes.readUInt32LE(128) + sizeChange, 128)
      broken.writeUInt32LE(26 + pixels.length, chunk)
      writeFileSync(source, broken)
    }

    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining(editor) })
    expect(f.register().ok).toBe(false)
    expect(readFileSync(gamePath)).toEqual(edited)
  })

  it('second review: forgets a retention choice when adopting a newer editor file', () => {
    const f = fixture(...items[0])
    f.migrate()
    const editor = 'ember_icon.aseprite'
    const source = join(f.production, editor)
    const target = join(f.dest, editor)
    const installed = readFileSync(target)
    const version = (revision: number) => {
      const bytes = Buffer.from(installed)
      bytes.writeUInt32LE(installed.readUInt32LE(14) + revision, 14)
      return bytes
    }
    const held = version(1)
    writeFileSync(source, held)
    writeFileSync(target, version(2))
    expect(f.register(f.preview()?.keepApproval)).toEqual({ ok: true })
    const adopted = version(3)
    writeFileSync(source, adopted)
    writeFileSync(target, adopted)
    const review = f.preview()
    expect(review?.fileChoices?.files).toEqual([{ path: editor, keep: true, replace: true }])
    expect(f.register(JSON.stringify({ token: review?.fileChoices?.token, files: { [editor]: 'replace' } }))).toEqual({ ok: true })
    expect(f.record()?.files[editor].sha256).toBe(sha256(adopted))
    writeFileSync(source, held)

    expect(f.preview()?.state).toBe('update')
    expect(f.register()).toEqual({ ok: true })
    expect(readFileSync(target)).toEqual(held)
  })

  it.each(['keep', 'replace'])('preserves ambiguous v1 output until the user chooses to %s it', decision => {
    const f = fixture(...items[0])
    const step = '05-item'
    const roots = ['ember_icon.png', 'item.json', 'ember_icon.aseprite']
    archiveExports(f, step, roots)
    const picture = 'ember_icon.png'
    revisePng(join(f.production, picture))
    writeFileSync(join(f.dest, picture), readFileSync(join(f.production, picture)))
    archiveExports(f, step, roots)
    const newest = PNG.sync.read(readFileSync(join(f.production, picture)))
    newest.data[4] ^= 2
    writeFileSync(join(f.production, picture), PNG.sync.write(newest))
    const before = f.snapshot()
    const preview = f.preview()
    expect(preview?.files).toContainEqual({ path: picture, detail: expect.stringContaining('등록 시도') })
    expect(preview?.files.find(file => file.path === picture)?.detail).not.toContain('지난 시도 보관본과 일치')
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toBeUndefined()

    expect(f.register(preview?.approval)).toEqual({ ok: true })
    expect(f.record()?.files).toEqual({})
    expect(f.record()?.preservedLegacyPaths).toEqual(expect.arrayContaining(roots))
    expect(f.snapshot()[picture]).toEqual(before[picture])
    const choice = f.preview()
    expect(choice).toMatchObject({ state: 'update', approval: expect.any(String), keepApproval: expect.any(String), choicePaths: [picture] })
    const published = f.register(decision === 'keep' ? choice?.keepApproval : choice?.approval)
    if (!published.ok) throw new Error(published.message)
    const after = f.record()!
    expect(f.snapshot()[picture]).toEqual(decision === 'keep' ? before[picture] : readFileSync(join(f.production, picture)))
    if (decision === 'keep') {
      expect(after.files).toEqual({})
      expect(published.backups).toBeUndefined()
    } else {
      expect(published.backups?.map(file => file.path)).toEqual([picture])
      for (const file of published.backups ?? []) {
        expect(readFileSync(join(f.game, file.backup))).toEqual(before[file.path])
      }
      expect(f.preview()?.backups).toEqual(published.backups)
    }
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })

  it.each(['new', 'update'])('installs only pose PNGs referenced by the published layout on %s', state => {
    const f = fixture(...items[0])
    const picture = 'ember_icon.png'
    if (state === 'new') {
      rmSync(f.dest, { recursive: true })
      rmSync(join(f.production, 'registered.json'))
    } else {
      f.migrate()
      revisePng(join(f.production, picture))
    }
    const pose = { file: 'unused.png', frames: {} }
    const motions = { discarded: { frameWidth: 16, frameHeight: 16, frameCount: 1, keyPoses: pose } }
    writeFileSync(join(f.production, 'asset.json'), JSON.stringify({ version: 1, motions }))
    writeFileSync(join(f.production, pose.file), readFileSync(join(f.production, picture)))
    expect(f.preview()?.state).toBe(state)
    expect(f.preview()?.files.some(file => file.path === pose.file)).toBe(false)
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()[pose.file]).toBeUndefined()
    expect(f.record()?.files[pose.file]).toBeUndefined()
  })

  it.each(['empty', 'wrong magic', 'broken frame'])('blocks a %s edit file before replacing the game copy', damage => {
    const f = fixture(...items[0])
    f.migrate()
    const path = join(f.production, 'ember_icon.aseprite')
    const bytes = readFileSync(path)
    if (damage === 'wrong magic') bytes.writeUInt16LE(0, 4)
    if (damage === 'broken frame') bytes.writeUInt32LE(bytes.length, 128)
    writeFileSync(path, damage === 'empty' ? Buffer.alloc(0) : bytes)
    const before = f.snapshot()
    const previous = f.record()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('ember_icon.aseprite') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)
  })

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
    expect(f.record()?.files['item.json']).toEqual(previous?.files['item.json'])
    expect(f.preview()).toMatchObject({ state: 'current', files: expect.arrayContaining([
      { path: 'item.json', detail: expect.stringContaining('보존') }
    ]) })
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })
})

const props = [['ember-miner', 'ore_cart'], ['ink-archive', 'book_pile']] as const

describe.each(props)('prop registration in %s', (source, asset) => {
  const registration = it.skipIf(source === 'ink-archive' ? missingInkArchive : missingEmberMiner)
  const roots = [`${asset}.aseprite`, `${asset}.png`, 'prop.json'].sort()
  registration('adopts the older export with approval and republishes only the changed picture', () => {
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

  registration('installs only the three contract roots and generated registration metadata', () => {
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

describe.skipIf(missingInkArchive)('prop light registration', () => {
  const settings = { color: 'warm', range: 'small' }
  const light = { color: '#ffc773', radius: 64, at: [16, 8] }

  function writeLight(folder: string, file: 'spec.json' | 'prop.json', value: unknown) {
    const path = join(folder, file)
    const data = JSON.parse(readFileSync(path, 'utf8'))
    if (file === 'spec.json') data.prop.light = value
    else data.light = value
    writeFileSync(path, JSON.stringify(data))
  }

  function newProp() {
    const f = fixture(...props[1])
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    return f
  }

  it.each([true, false])('validates the light requested in the finishing step (glow: %s)', enabled => {
    const f = newProp()
    const finishing = join(f.production, '05-prop')
    mkdirSync(finishing, { recursive: true })
    writeLight(f.production, 'spec.json', enabled ? undefined : settings)
    writeFileSync(join(finishing, 'placement.json'), JSON.stringify({
      glow: enabled ? settings : null, source: { glow: 'app' }
    }))
    writeLight(f.production, 'prop.json', enabled ? light : undefined)
    expect(f.register()).toEqual({ ok: true })
    writeLight(f.production, 'prop.json', enabled ? undefined : light)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('빛을') })
  })

  it.each([
    { issue: '빛을 냄', requested: settings, output: undefined },
    { issue: '빛을 내지', requested: undefined, output: light },
    { issue: '반경', requested: settings, output: { ...light, radius: -1 } },
    { issue: '반경', requested: settings, output: { ...light, radius: 96 } },
    { issue: '색', requested: settings, output: { ...light, color: '#ffffff' } },
    { issue: '빛 자리', requested: settings, output: { ...light, at: [33, 8] } },
    { issue: '빛 자리', requested: settings, output: { ...light, at: [16, -1] } }
  ])('blocks incompatible light metadata ($issue, $output)', ({ issue, requested, output }) => {
    const f = newProp()
    writeLight(f.production, 'spec.json', requested)
    writeLight(f.production, 'prop.json', output)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining(issue) })
    expect(f.register().ok).toBe(false)
    expect(existsSync(f.dest)).toBe(false)
  })

  it('publishes the requested light with a position along the canvas edge', () => {
    const f = newProp()
    writeLight(f.production, 'spec.json', { color: 'white', range: 'large' })
    writeLight(f.production, 'prop.json', { color: '#ffffff', radius: 128, at: [32, 48] })
    expect(f.preview()?.state).toBe('new')
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()['prop.json']).toEqual(readFileSync(join(f.production, 'prop.json')))
  })

  it.each(['prop.json', 'book_pile.aseprite'])('asks for a new preview when %s changes after a regular update preview', path => {
    const f = newProp()
    writeLight(f.production, 'spec.json', settings)
    writeLight(f.production, 'prop.json', light)
    expect(f.register()).toEqual({ ok: true })
    writeLight(f.production, 'prop.json', { ...light, at: [20, 30] })
    const preview = f.preview()
    expect(preview?.state).toBe('update')
    const before = f.snapshot()
    if (path === 'prop.json') {
      writeLight(f.production, 'prop.json', { ...light, at: [22, 32] })
    } else {
      const editor = join(f.production, path)
      const bytes = readFileSync(editor)
      bytes.writeUInt32LE(bytes.readUInt32LE(14) + 1, 14)
      writeFileSync(editor, bytes)
    }
    expect(f.register(preview?.revision)).toMatchObject({ ok: false, message: expect.stringContaining('미리보기가 바뀌었습니다') })
    expect(f.snapshot()).toEqual(before)
    const updated = f.preview()
    expect(updated).toMatchObject({ state: 'update', revision: expect.any(String) })
    expect(updated?.revision).not.toEqual(preview?.revision)
    expect(f.register(updated?.revision)).toEqual({ ok: true })
    expect(f.snapshot()[path]).toEqual(readFileSync(join(f.production, path)))
  })

  it('checks the light that will remain in the game when repairing either file', () => {
    const f = newProp()
    writeLight(f.production, 'spec.json', settings)
    writeLight(f.production, 'prop.json', light)
    expect(f.register()).toEqual({ ok: true })
    const previous = f.record()
    const picture = join(f.dest, props[1][1] + '.png')
    writeLight(f.dest, 'prop.json', undefined)
    rmSync(picture)
    const before = f.snapshot()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/assets.*prop.json.*빛을 냄/) })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toEqual(previous)

    rmSync(join(f.dest, 'prop.json'))
    expect(f.preview()).toMatchObject({ state: 'repair', approval: expect.any(String) })
    expect(f.register(f.preview()?.approval)).toEqual({ ok: true })
    expect(f.snapshot()['prop.json']).toEqual(readFileSync(join(f.production, 'prop.json')))
    expect(existsSync(picture)).toBe(true)
  })

  it('shows the game path and light problem even with no production changes', () => {
    const f = newProp()
    writeLight(f.production, 'spec.json', settings)
    writeLight(f.production, 'prop.json', light)
    expect(f.register()).toEqual({ ok: true })
    writeLight(f.dest, 'prop.json', { ...light, radius: 96 })
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/assets.*prop.json.*반경.*96.*64/) })
  })

  it('reports the actual and expected values and the step to rerun', () => {
    const f = newProp()
    writeLight(f.production, 'spec.json', settings)
    writeLight(f.production, 'prop.json', { ...light, radius: 96 })
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/반경.*96.*64.*소품 마무리.*05-prop/) })
  })

  it.each([
    { issue: '반경', output: { ...light, radius: -1 } },
    { issue: '빛 자리', output: { ...light, at: [16, 49] } }
  ])('refuses to adopt a proven v1 output with invalid light ($issue)', ({ issue, output }) => {
    const f = fixture(...props[1])
    const asset = props[1][1]
    writeLight(f.production, 'spec.json', settings)
    writeLight(f.production, 'prop.json', output)
    writeLight(f.dest, 'prop.json', output)
    archiveExports(f, '05-prop', [asset + '.png', asset + '.aseprite', 'prop.json'])
    writeLight(f.production, 'prop.json', light)
    const before = f.snapshot()
    expect(f.preview()?.files).toContainEqual({ path: 'prop.json', detail: expect.stringContaining('보관본과 일치') })
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining(issue) })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toBeUndefined()
  })

  it('migrates an unlit v1 export before publishing its first light', () => {
    const f = fixture(...props[1])
    const asset = props[1][1]
    archiveExports(f, '05-prop', [asset + '.png', asset + '.aseprite', 'prop.json'])
    writeLight(f.production, 'spec.json', settings)
    writeLight(f.production, 'prop.json', light)
    const before = f.snapshot()['prop.json']
    f.migrate()
    expect(f.snapshot()['prop.json']).toEqual(before)
    expect(f.record()?.files['prop.json'].sha256).toBe(sha256(before))
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()['prop.json']).toEqual(readFileSync(join(f.production, 'prop.json')))
  })

  it('rejects an out-of-bounds game-side light when publishing a changed drawing', () => {
    const f = newProp()
    writeLight(f.production, 'spec.json', settings)
    writeLight(f.production, 'prop.json', light)
    expect(f.register()).toEqual({ ok: true })
    revisePng(join(f.production, props[1][1] + '.png'))
    writeLight(f.dest, 'prop.json', { ...light, at: [16, 49] })
    const before = f.snapshot()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('빛 자리') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)

    writeLight(f.dest, 'prop.json', { ...light, at: [10, 12] })
    const edited = f.snapshot()['prop.json']
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()['prop.json']).toEqual(edited)
  })
})

describe('prop conflicts', () => {
  it.skipIf(missingInkArchive)('rejects an anchor outside the canvas or a collision box outside the footprint', () => {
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

  it.skipIf(missingEmberMiner)('preserves a compatible game-side placement and refuses an incompatible footprint', () => {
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


describe.skipIf(missingInkArchive)('C3 material registration paths', () => {
  function pose(f: ReturnType<typeof fixture>, path: string) {
    const manifest = join(f.production, 'asset.json')
    const tiles = readFileSync(join(f.production, 'tiles.png'))
    const { width, height } = PNG.sync.read(tiles)
    const data = { version: 1, motions: { tiles: { frameWidth: width, frameHeight: height, frameCount: 1,
      keyPoses: { file: path, columns: 1, frames: [1] } } } }
    const file = join(f.production, path)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, tiles)
    writeFileSync(manifest, JSON.stringify(data))
  }

  it.each(['tiles.png', 'tiles_n.png', 'TILES_albedo.png'])('rejects %s as a key pose at first registration', path => {
    const f = fixture('ink-archive', 'archive_floor')
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    pose(f, path)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('references/tiles/') })
    expect(f.register().ok).toBe(false)
    expect(existsSync(f.dest)).toBe(false)
    expect(f.record()).toBeUndefined()
  })

  it.each(['walk_n.png', 'walk_albedo.png', 'WALK_N.png', 'e\u0301lan_n.png'])('reserves %s for a motion inferred from a game PNG', path => {
    const f = fixture('ink-archive', 'archive_floor')
    writeFileSync(join(f.dest, 'walk.png'), readFileSync(join(f.dest, 'tiles.png')))
    writeFileSync(join(f.dest, 'élan.png'), readFileSync(join(f.dest, 'tiles.png')))
    pose(f, path)
    const before = f.snapshot()
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('references/') })
    expect(f.register().ok).toBe(false)
    expect(f.snapshot()).toEqual(before)
    expect(f.record()).toBeUndefined()
  })

  it('preserves a distinct motion whose name ends in _n', () => {
    const f = fixture('ink-archive', 'archive_floor')
    const path = 'walk_n.png'
    writeFileSync(join(f.dest, path), readFileSync(join(f.dest, 'tiles.png')))
    pose(f, 'walk_n_albedo.png')
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('references/walk_n/') })
  })

  it('shows how to reclassify an unknown output and leaves the source intact', () => {
    const f = fixture('ink-archive', 'archive_floor')
    const relative = '05-material/guide.png'
    const path = join(f.production, relative)
    const bytes = readFileSync(join(f.production, 'tiles.png'))
    writeFileSync(path, bytes)
    const statusPath = join(f.production, 'status.json')
    const status = JSON.parse(readFileSync(statusPath, 'utf8'))
    status.steps['05-material'].outputs.push({ file: relative, label: 'legacy guide' })
    writeFileSync(statusPath, JSON.stringify(status))
    expect(f.preview()).toMatchObject({ state: 'blocked', guidance: expect.stringContaining('05-material/review/') })
    expect(f.register().ok).toBe(false)
    expect(readFileSync(path)).toEqual(bytes)
  })
})
