import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildProfile } from '../../src/main/aixel/profile'
import { getGameMake, productionSettings, saveGameMake } from '../../src/main/productionFiles'
import { readLibraryView } from '../../src/main/aixel/library'
import { applyAixelImport, importAixelBundle, planAixelImport, recoverAixelImports } from '../../src/main/assets/aixelImport'
import { aixelMaker } from '../../src/main/assets/aixelInstalled'
import { readV2, registrationBackups } from '../../src/main/assets/registrationState'
import { aixelMaterialId } from '../../src/main/assets/aixelTileBundle'
import { registeredAssets } from '../../src/main/assets/scan'
import { roomMaterialChoices, roomResources } from '../../src/main/maker/roomResources'
import { renderRoomGround } from '../../src/shared/maker/roomGround'
import { chooseTilesetVariant } from '../../src/shared/maker/tileset'
import type { AixelImportApply } from '../../src/shared/aixelImport'
import { materialFiles, publishTileBundle, TILE_ASSETS, TILE_LIBRARY, TILE_MATERIALS, tileImage, tileJson, tilesetFiles, tilesetRoom, wallFiles } from '../fixtures/aixel-tiles'
import { quarterBoxWallFiles } from '../fixtures/quarter-box-wall'
import { boxWallSetFiles } from '../fixtures/box-wall'
import { quarterBoxGeometry } from '../../src/shared/maker/quarterBoxWalls'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

let root: string
let game: string
let library: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-aixel-tiles-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(library)
  writeFileSync(join(game, 'project.godot'), '')
  writeFileSync(join(game, '.workbench', 'settings.json'), tileJson({ characterDir: 'assets/characters', palette: null }))
  writeFileSync(join(library, 'library.json'), tileJson({ schemaVersion: 1, libraryId: TILE_LIBRARY, name: '지도 그림' }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function apply(bundle: string, answers: AixelImportApply['answers'] = {}) {
  return applyAixelImport(game, { bundle, planHash: planAixelImport(bundle, game).planHash, answers })
}
const take = { kind: 'file', pick: 'take-bundle' } as const
const keep = { kind: 'file', pick: 'keep-game' } as const
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

it.each([
  { lower: { source: 'empty' }, alpha: 0, empty: true },
  { lower: { source: 'words', description: '공기' }, alpha: 0, empty: true },
  { lower: { source: 'words', description: '빈 곳' }, alpha: 1, empty: false }
])('registers the empty lower contract for $lower with alpha $alpha', ({ lower, alpha, empty }) => {
  const files = tilesetFiles({ layout: 16 })
  const atlas = PNG.sync.read(files['tiles.png'])
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) atlas.data[(y * atlas.width + x) * 4 + 3] = 0
  }
  atlas.data[3] = alpha
  files['tiles.png'] = PNG.sync.write(atlas)
  if (lower.source === 'empty') files['lower.png'] = PNG.sync.write(new PNG({ width: 16, height: 16 }))
  const upper = lower.source === 'empty' ? { source: 'words' as const, description: '빈 곳' } : TILE_MATERIALS.upper
  const bundle = publishTileBundle(library, 'tileset', 1, files, { materials: { upper, lower } })
  const imported = importAixelBundle(bundle, game)
  expect(imported.status).toBe('installed')
  const markerFile = join(game, imported.dir, '.workbench-registration')
  const marker = JSON.parse(readFileSync(markerFile, 'utf8'))
  expect(marker.lowerEmpty).toBe(empty ? true : undefined)
  expect(marker.materials.lower).toEqual(lower)
  delete marker.lowerEmpty
  writeFileSync(markerFile, tileJson(marker))
  const name = basename(imported.dir)
  const map = tilesetRoom(name)
  const { size, view, tileSize } = map
  const { tiles } = roomResources(game, { size, view, tileSize, tilesets: [name], props: [], description: '' }, map, [])
  expect(tiles[name]?.lowerEmpty).toBe(empty ? true : undefined)
  if (empty) {
    expect(roomMaterialChoices(game).tilesets).toMatchObject([{ name, lowerEmpty: true, terrains: [{ id: aixelMaterialId(TILE_LIBRARY, upper) }] }])
  }
})

it.each([16, 47] as const)('rejects an empty label on an opaque lower tile in layout %s', (layout) => {
  const bundle = publishTileBundle(library, 'tileset', 1, tilesetFiles({ layout }), {
    materials: { ...TILE_MATERIALS, lower: { source: 'empty' } }
  })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('모든 컷에서 투명') })
})

it('rejects an opaque lower.png even if the 16-tile atlas lower is empty', () => {
  const files = tilesetFiles({ layout: 16 })
  const atlas = PNG.sync.read(files['tiles.png'])
  PNG.bitblt(new PNG({ width: 16, height: 16 }), atlas, 0, 0, 16, 16, 0, 0)
  files['tiles.png'] = PNG.sync.write(atlas)
  const bundle = publishTileBundle(library, 'tileset', 1, files, {
    materials: { ...TILE_MATERIALS, lower: { source: 'empty' } }
  })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('모든 컷에서 투명') })
})

it('lists and installs v2 material, tileset and wall bundles with game frame metadata and aixel provenance', () => {
  const examples = [
    { kind: 'material', files: materialFiles(), pictures: [['tiles', 48, 16]], detail: '재질 16px · 모두 반복 · 변형 3' },
    { kind: 'tileset', files: tilesetFiles(), pictures: [['tiles', 128, 96], ['lower', 16, 16]],
      detail: '타일셋 47장 · 16px · 탑다운 · 위 돌바닥, 아래 물' },
    { kind: 'wall', files: wallFiles(), pictures: [['walls', 96, 40], ['walls-low', 96, 16]],
      detail: '벽 세트 쿼터뷰 · 높이 2칸 · 조각 6' }
  ] as const
  for (const { kind, files, pictures, detail } of examples) {
    const bundle = publishTileBundle(library, kind, 1, files)
    expect(planAixelImport(bundle, game)).toMatchObject({ status: 'first-install', kind, bundleSummary: { detail } })
    const imported = importAixelBundle(bundle, game)
    expect(imported).toMatchObject({ status: 'installed', dir: expect.stringMatching(/^assets\/characters\/aixel_/) })
    const dir = join(game, imported.dir)
    const { id, name } = TILE_ASSETS[kind]
    for (const [path, bytes] of Object.entries(files)) expect(readFileSync(join(dir, path))).toEqual(bytes)
    expect(read(join(dir, 'asset.json'))).toMatchObject({
      kind, displayName: name, palette: { file: null, colors: ['#5f8a4f', '#2e648a'] },
      motions: Object.fromEntries(pictures.map(([picture, width, height]) => [
        picture, { frameCount: 1, frameWidth: width, frameHeight: height }
      ]))
    })
    expect(read(join(dir, '.workbench-registration'))).toMatchObject({
      kind, source: { type: 'asset-tool', libraryId: TILE_LIBRARY, assetId: id, exportVersion: 1 },
      ...(kind === 'tileset' ? { materials: TILE_MATERIALS } : {})
    })
    expect(planAixelImport(bundle, game).status).toBe('same')
  }
  const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })
  expect(view.state).toBe('ready')
  if (view.state !== 'ready') return
  expect(view.entries).toHaveLength(3)
  for (const { kind, pictures } of examples) {
    expect(view.entries).toEqual(expect.arrayContaining([expect.objectContaining({
      kind, name: TILE_ASSETS[kind].name, thumbnail: expect.objectContaining({ path: expect.stringContaining('/' + pictures[0][0] + '.png') })
    })]))
    expect(registeredAssets(game).assets).toEqual(expect.arrayContaining([expect.objectContaining({ kind, aixelManaged: true })]))
  }
})

it('saves quarter floor depth in the profile and installs the original optional tileset style verbatim', () => {
  const store = productionSettings(game)
  expect(saveGameMake(store, 'quarter', 16).ok).toBe(true)
  const settings = join(game, 'art/make/_game.json')
  const original = readFileSync(settings)
  const profile = JSON.stringify(buildProfile(game, 'test').profile)
  expect(saveGameMake(store, 'quarter', 16, null, 5).ok).toBe(true)
  expect(getGameMake(productionSettings(game)).floorThickness).toBe(5)
  expect(buildProfile(game, 'test').profile.floorThickness).toBe(5)
  for (const invalid of [0.5, -1, 65]) expect(saveGameMake(store, 'quarter', 16, null, invalid).ok).toBe(false)
  expect(saveGameMake(store, 'quarter', 16, null, 0).ok).toBe(true)
  expect(readFileSync(settings)).toEqual(original)
  expect(JSON.stringify(buildProfile(game, 'test').profile)).toBe(profile)

  const files = tilesetFiles({ view: 'quarter' })
  const meta = JSON.parse(files['tileset.json'].toString())
  files['tileset.json'] = tileJson({ ...meta, quarterSides: { left: 80, right: 65, drop: 2, color: '#886643' } })
  const bundle = publishTileBundle(library, 'tileset', 1, files)
  const imported = importAixelBundle(bundle, game)
  expect(imported.status).toBe('installed')
  expect(readFileSync(join(game, imported.dir, 'tileset.json'))).toEqual(files['tileset.json'])
  expect(planAixelImport(bundle, game).status).toBe('same')
})

it('rejects out-of-range, incomplete or non-quarter side styles before installation', () => {
  const valid = { left: 80, right: 65, drop: 2 }
  for (const [view, quarterSides] of [
    ['quarter', { ...valid, left: 101 }], ['quarter', { ...valid, right: -1 }],
    ['quarter', { ...valid, drop: 1.5 }], ['quarter', { ...valid, color: '#123' }],
    ['quarter', { left: 80 }], ['top-down', valid]
  ] as const) {
    const files = tilesetFiles({ view })
    files['tileset.json'] = tileJson({ ...JSON.parse(files['tileset.json'].toString()), quarterSides })
    expect(planAixelImport(publishTileBundle(library, 'tileset', 1, files), game).status).toBe('blocked')
  }
  expect(registeredAssets(game).assets).toHaveLength(0)
})

it('warns on the import list when a 16px tileset is for a 32px game', () => {
  mkdirSync(join(game, 'art', 'make'), { recursive: true })
  writeFileSync(join(game, 'art', 'make', '_game.json'), tileJson({ version: 1, tileSize: 32, view: 'top-down' }))
  const bundle = publishTileBundle(library, 'tileset', 1, tilesetFiles())

  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })).toMatchObject({
    state: 'ready',
    entries: [{ status: 'new', formatWarning: expect.stringContaining('묶음 16px, 게임 32px') }]
  })
  expect(importAixelBundle(bundle, game).status).toBe('installed')
})

it('asks again if affected rooms change and updates without approval if the tileset format stays the same', () => {
  const original = tilesetFiles()
  const bundle = publishTileBundle(library, 'tileset', 1, original)
  const { dir } = importAixelBundle(bundle, game)
  const place = (name: string, title: string, tileSize: number) => {
    const room = join(game, 'assets', 'characters', name)
    mkdirSync(room, { recursive: true })
    writeFileSync(join(room, 'asset.json'), tileJson({ version: 1, kind: 'map', displayName: title, motions: {} }))
    writeFileSync(join(room, 'map.json'), tileJson(tilesetRoom(basename(dir), tileSize)))
  }

  place('riverside', '강가 방', 16)
  const next = tilesetFiles({ view: 'quarter' })
  publishTileBundle(library, 'tileset', 2, next)
  const request = { bundle, planHash: planAixelImport(bundle, game).planHash, answers: {} }
  const prompted = applyAixelImport(game, request)
  expect(prompted).toMatchObject({
    status: 'needs-room-approval',
    rooms: [{ title: '강가 방', differences: ['시점(묶음 쿼터뷰, 방 탑다운)'] }]
  })
  if (prompted.status !== 'needs-room-approval') throw new Error('expected room approval')
  expect(() => importAixelBundle(bundle, game)).toThrow('강가 방')
  expect(readFileSync(join(game, dir, 'tileset.json'))).toEqual(original['tileset.json'])

  place('upper_river', '윗강 방', 32)
  const changed = applyAixelImport(game, { ...request, roomApproval: prompted.roomApproval })
  expect(changed).toMatchObject({
    status: 'needs-room-approval',
    rooms: [
      { title: '강가 방' },
      { title: '윗강 방', differences: ['한 칸 크기(묶음 16px, 방 32px)', '시점(묶음 쿼터뷰, 방 탑다운)'] }
    ]
  })
  if (changed.status !== 'needs-room-approval') throw new Error('expected renewed room approval')
  expect(readFileSync(join(game, dir, 'tileset.json'))).toEqual(original['tileset.json'])
  expect(applyAixelImport(game, { ...request, roomApproval: changed.roomApproval })).toMatchObject({ status: 'updated' })
  expect(readFileSync(join(game, dir, 'tileset.json'))).toEqual(next['tileset.json'])

  const newPicture = tileImage(128, 48, 8)
  publishTileBundle(library, 'tileset', 3, { ...next, 'tiles.png': newPicture })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated', from: 2, to: 3 })
  expect(readFileSync(join(game, dir, 'tiles.png'))).toEqual(newPicture)

  const withVariants = tilesetFiles({ view: 'quarter', variantCount: 2 })
  publishTileBundle(library, 'tileset', 4, withVariants)
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated', from: 3, to: 4 })
  expect(readFileSync(join(game, dir, 'tileset.json'))).toEqual(withVariants['tileset.json'])
})

it('rejects the wrong version, extra hashed files, invalid dimensions, and a mismatched file hash', () => {
  expect(planAixelImport(publishTileBundle(library, 'material', 1, materialFiles(), { version: 1 }), game).status).toBe('blocked')
  const payload = materialFiles()
  expect(planAixelImport(publishTileBundle(library, 'material', 1, { ...payload, 'extra.png': payload['tiles.png'] }), game).status).toBe('blocked')
  expect(planAixelImport(publishTileBundle(library, 'material', 1, { ...payload, 'tiles.png': tileImage(47, 16) }), game))
    .toMatchObject({ status: 'blocked', why: expect.stringContaining('48×16') })
  const bundle = publishTileBundle(library, 'wall', 1, wallFiles())
  writeFileSync(join(bundle, 'walls-low.png'), tileImage(96, 16, 12))
  expect(planAixelImport(bundle, game).status).toBe('blocked')
  expect(registeredAssets(game).assets).toHaveLength(0)
})

it.each([
  ['W95 with legacy shade', () => Object.entries(boxWallSetFiles()).map(([path, bytes]) => [basename(path), bytes] as const), true],
  ['W95 without shade', () => Object.entries(boxWallSetFiles()).map(([path, bytes]) => [basename(path), bytes] as const), false],
  ['W96 with legacy shade', quarterBoxWallFiles, true],
  ['W96 without shade', quarterBoxWallFiles, false]
] as const)('installs %s and keeps its wall files', (_title, wallFiles, legacy) => {
  const files = Object.fromEntries(wallFiles())
  if (!legacy) {
    const wall = JSON.parse(files['wall.json'].toString())
    delete wall.shade
    delete files['shade.png']
    files['wall.json'] = tileJson(wall)
  }
  const result = importAixelBundle(publishTileBundle(library, 'wall', 1, files), game)
  expect(result.status).toBe('installed')
  for (const [file, bytes] of Object.entries(files)) expect(readFileSync(join(game, result.dir, file))).toEqual(bytes)
  expect(existsSync(join(game, result.dir, 'shade.png'))).toBe(legacy)
})

it.each(['top-down', 'quarter'] as const)('keeps the painted %s box wall and its old variant spec together', view => {
  const old = view === 'quarter' ? Object.fromEntries(quarterBoxWallFiles())
    : Object.fromEntries(Object.entries(boxWallSetFiles()).map(([path, bytes]) => [basename(path), bytes]))
  const spec = JSON.parse(old['wall.json'].toString())
  const sheet = PNG.sync.read(old['walls.png'])
  const edited = tileImage(sheet.width, sheet.height, 12)
  const bundle = publishTileBundle(library, 'wall', 1, old)
  const { dir } = importAixelBundle(bundle, game)
  const dest = join(game, dir)
  writeFileSync(join(dest, 'walls.png'), edited)
  const next = {
    ...old,
    'wall.json': tileJson({ ...spec, variants: { ...spec.variants, count: spec.variants.count - 1 } }),
    'walls.png': tileImage(sheet.width, sheet.height * (spec.variants.count - 1) / spec.variants.count, 13)
  }
  publishTileBundle(library, 'wall', 2, next)
  expect(planAixelImport(bundle, game)).toMatchObject({
    status: 'update', choices: [{ id: 'file:walls.png', kind: 'file', related: expect.arrayContaining(['wall.json']) }]
  })
  expect(apply(bundle, { 'file:walls.png': keep })).toMatchObject({ status: 'kept-installed', to: 1 })
  expect(readFileSync(join(dest, 'wall.json'))).toEqual(old['wall.json'])
  expect(readFileSync(join(dest, 'walls.png'))).toEqual(edited)
  expect(apply(bundle, { 'file:walls.png': take })).toMatchObject({ status: 'updated', to: 2 })
  expect(readFileSync(join(dest, 'wall.json'))).toEqual(next['wall.json'])
  expect(readFileSync(join(dest, 'walls.png'))).toEqual(next['walls.png'])
  const backups = () => registrationBackups(readV2(game, aixelMaker(TILE_ASSETS.wall.id), basename(dir))!)
  const archived = backups()
  expect(archived.map(file => file.path).sort()).toEqual(['wall.json', 'walls.png'])
  expect(readFileSync(join(game, archived.find(file => file.path === 'wall.json')!.backup))).toEqual(old['wall.json'])
  expect(readFileSync(join(game, archived.find(file => file.path === 'walls.png')!.backup))).toEqual(edited)
  publishTileBundle(library, 'wall', 3, next)
  expect(apply(bundle)).toMatchObject({ status: 'updated', to: 3 })
  expect(backups()).toEqual(archived)
})

it.each(['removed shade', 'damaged spec'] as const)('archives a box wall with %s and installs the next bundle', issue => {
  const old = Object.fromEntries(quarterBoxWallFiles())
  const bundle = publishTileBundle(library, 'wall', 1, old)
  const { dir } = importAixelBundle(bundle, game)
  const dest = join(game, dir)
  const spec = JSON.parse(old['wall.json'].toString())
  const sheet = PNG.sync.read(old['walls.png'])
  const nextHeight = sheet.height * (spec.variants.count - 1) / spec.variants.count
  const damaged = issue === 'damaged spec'
  const edited = tileImage(sheet.width, damaged ? nextHeight : sheet.height, 12)
  const originalSpec = damaged ? tileJson({ ...spec, columns: 0 }) : old['wall.json']
  writeFileSync(join(dest, 'wall.json'), originalSpec)
  writeFileSync(join(dest, 'walls.png'), edited)
  const { 'shade.png': shade, ...core } = old
  const next = {
    ...core,
    'wall.json': tileJson({ ...spec, shade: undefined, variants: { ...spec.variants, count: spec.variants.count - 1 } }),
    'walls.png': tileImage(sheet.width, nextHeight, 13)
  }
  publishTileBundle(library, 'wall', 2, next)
  expect(planAixelImport(bundle, game)).toMatchObject({
    status: 'update', choices: [{ id: 'file:walls.png', wallSet: true, related: ['wall.json', 'shade.png'],
      ...(damaged && { keepGameDisabledReason: expect.any(String) }) }]
  })
  expect(apply(bundle, { 'file:walls.png': take })).toMatchObject({ status: 'updated', to: 2 })
  expect(existsSync(join(dest, 'shade.png'))).toBe(false)
  publishTileBundle(library, 'wall', 3, next)
  expect(apply(bundle)).toMatchObject({ status: 'updated', to: 3 })
  const backups = registrationBackups(readV2(game, aixelMaker(TILE_ASSETS.wall.id), basename(dir))!)
  expect(Object.fromEntries(backups.map(file => [file.path, readFileSync(join(game, file.backup))]))).toEqual({
    'wall.json': originalSpec, 'walls.png': edited, 'shade.png': shade
  })
})

it.each([true, false])('blocks a change of quarter wall format before overwriting an installed set (v1 first: %s)', legacyFirst => {
  const legacy = wallFiles()
  const box = Object.fromEntries(quarterBoxWallFiles())
  box['wall.json'] = tileJson({ ...JSON.parse(box['wall.json'].toString()), tileSize: 16, ...quarterBoxGeometry(16) })
  box['walls.png'] = tileImage(192, 256, 0)
  box['shade.png'] = tileImage(64, 8, 0)
  const installed = legacyFirst ? legacy : box
  const { dir } = importAixelBundle(publishTileBundle(library, 'wall', 1, installed), game)
  const next = publishTileBundle(library, 'wall', 2, legacyFirst ? box : legacy)
  expect(planAixelImport(next, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('기존 벽 세트와 형식') })
  for (const [file, bytes] of Object.entries(installed)) expect(readFileSync(join(game, dir, file))).toEqual(bytes)
})

it('finds a hand-edited wall picture without the install journal', () => {
  const first = publishTileBundle(library, 'wall', 1, wallFiles())
  const dir = join(game, importAixelBundle(first, game).dir)
  const edited = tileImage(96, 16, 88)
  writeFileSync(join(dir, 'walls-low.png'), edited)
  const next = publishTileBundle(library, 'wall', 2, { ...wallFiles(), 'walls-low.png': tileImage(96, 16, 99) })
  const compared = () => ({ ...planAixelImport(next, game), planHash: null, comparison: null })
  const withJournal = compared()
  expect(withJournal.choices).not.toEqual([])
  rmSync(join(game, '.workbench/registration'), { recursive: true })
  expect(compared()).toEqual(withJournal)
  expect(() => importAixelBundle(next, game)).toThrow('가져오기 화면에서')
  expect(readFileSync(join(dir, 'walls-low.png'))).toEqual(edited)
})

it('offers one wall picture choice when only the low wall was edited and preserves the old editor file', () => {
  const old = wallFiles()
  const bundle = publishTileBundle(library, 'wall', 1, old)
  const { dir } = importAixelBundle(bundle, game)
  const dest = join(game, dir)
  const edited = tileImage(96, 16, 10)
  writeFileSync(join(dest, 'walls-low.png'), edited)
  writeFileSync(join(dest, 'walls.aseprite'), 'game editor original')
  publishTileBundle(library, 'wall', 2, old)
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ notes: ['예전 편집본은 남기고 쓰지 않습니다.'],
    choices: [{ id: 'file:walls.png', kind: 'file', related: ['walls-low.png'] }],
    files: expect.arrayContaining([expect.objectContaining({ path: 'walls-low.png', state: 'game-changed' })]) })
  expect(apply(bundle).status).toBe('needs-choices')
  expect(apply(bundle, { 'file:walls.png': keep }).status).toBe('updated')
  expect(readFileSync(join(dest, 'walls-low.png'))).toEqual(edited)
  expect(readFileSync(join(dest, 'walls.png'))).toEqual(old['walls.png'])

  const next = wallFiles(20)
  publishTileBundle(library, 'wall', 3, next)
  const olderPlan = planAixelImport(bundle, game)
  writeFileSync(join(dest, 'walls-low.png'), tileImage(96, 16, 11))
  expect(applyAixelImport(game, { bundle, planHash: olderPlan.planHash, answers: { 'file:walls.png': take } }).status).toBe('stale')
  expect(apply(bundle, { 'file:walls.png': take }).status).toBe('updated')
  expect(readFileSync(join(dest, 'walls-low.png'))).toEqual(next['walls-low.png'])
  expect(readFileSync(join(dest, 'walls.png'))).toEqual(next['walls.png'])
  expect(readFileSync(join(dest, 'walls.aseprite'), 'utf8')).toBe('game editor original')
})

it('validates selected variants together with their metadata before writing and removes the strip by choice', () => {
  const old = tilesetFiles({ variantCount: 2 })
  const bundle = publishTileBundle(library, 'tileset', 1, old)
  const { dir } = importAixelBundle(bundle, game)
  const dest = join(game, dir)
  const edited = tileImage(32, 16, 10)
  writeFileSync(join(dest, 'variants.png'), edited)
  publishTileBundle(library, 'tileset', 2, tilesetFiles({ variantCount: 3 }))
  expect(apply(bundle, { 'file:variants.png': keep })).toMatchObject({
    status: 'failed', why: expect.stringContaining('게임에서 지킨 파일은 variants.png, 새로 받을 파일은 tileset.json')
  })
  expect(readFileSync(join(dest, 'tileset.json'))).toEqual(old['tileset.json'])
  expect(readFileSync(join(dest, 'variants.png'))).toEqual(edited)

  publishTileBundle(library, 'tileset', 3, tilesetFiles())
  expect(planAixelImport(bundle, game).choices.map(choice => choice.id).sort()).toEqual(['file:tileset.json', 'file:variants.png'])
  expect(apply(bundle, { 'file:tileset.json': take, 'file:variants.png': take }).status).toBe('updated')
  expect(existsSync(join(dest, 'variants.png'))).toBe(false)
  expect(read(join(dest, 'asset.json'))).not.toHaveProperty('motions.variants')
})

it('W154 E6: installs a fifth floor variant and draws it in a room, and still refuses a sixth', () => {
  const material = publishTileBundle(library, 'material', 1, materialFiles(5))
  const floor = importAixelBundle(material, game)
  expect(floor.status).toBe('installed')
  expect(PNG.sync.read(readFileSync(join(game, floor.dir, 'tiles.png'))).width).toBe(16 * 5)
  publishTileBundle(library, 'material', 2, materialFiles(6))
  expect(planAixelImport(material, game).status).toBe('blocked')

  const files = tilesetFiles({ variantCount: 6 })
  const bundle = publishTileBundle(library, 'tileset', 1, files)
  const imported = importAixelBundle(bundle, game)
  expect(imported.status).toBe('installed')
  const name = basename(imported.dir)
  const base = tilesetRoom(name)
  const upper = aixelMaterialId(TILE_LIBRARY, TILE_MATERIALS.upper), water = aixelMaterialId(TILE_LIBRARY, TILE_MATERIALS.lower)
  const map = { ...base, seed: 1, terrains: [upper, water].map((id, i) => ({ ...base.terrains[i], id })),
    tilesets: [{ name, upper, lower: water }], terrain: base.terrain.map((row) => row.map(() => water)) }
  const settings = { size: map.size, view: map.view, tileSize: map.tileSize, tilesets: [name], props: [], description: '' }
  const { tiles } = roomResources(game, settings, map, [])
  const lower = tiles[name].variants!.lower
  expect(lower.images).toHaveLength(5)
  const fifth = map.terrain.flatMap((row, y) => row.map((_, x) => [x, y])).filter(([x, y]) => chooseTilesetVariant(1, x, y, lower.weights) === 5)
  expect(fifth.length).toBeGreaterThan(0)
  const room = renderRoomGround(settings, map, [{ ...tiles[name], name }]).image
  const [x, y] = fifth[0]
  for (let row = 0; row < 16; row++) {
    const at = ((y * 16 + row) * room.width + x * 16) * 4
    expect(Buffer.from(room.data.slice(at, at + 64))).toEqual(Buffer.from(lower.images[4].data.slice(row * 64, row * 64 + 64)))
  }
  const variants = JSON.parse(files['tileset.json'].toString('utf8')).variants
  const python = execFileSync('python3', ['-c', 'import json,sys,tileset_geometry as t; print(t.valid_variants(json.loads(sys.argv[1])))', JSON.stringify(variants)], {
    env: { ...process.env, PYTHONPATH: resolve('../tools/map') }, encoding: 'utf8', timeout: 30_000 })
  expect(python.trim()).toBe('True')

  publishTileBundle(library, 'tileset', 2, tilesetFiles({ variantCount: 7 }))
  expect(planAixelImport(bundle, game).status).toBe('blocked')
})

it('updates the recorded material identity when only the bundle material reference changes', () => {
  const files = tilesetFiles()
  const bundle = publishTileBundle(library, 'tileset', 1, files)
  const { dir } = importAixelBundle(bundle, game)
  const materials = { ...TILE_MATERIALS, upper: { source: 'words', description: '풀' } }
  publishTileBundle(library, 'tileset', 2, files, { materials })
  expect(apply(bundle).status).toBe('updated')
  expect(read(join(game, dir, '.workbench-registration'))).toMatchObject({ materials })
})

it.each([['after-publish', 'restored'], ['after-commit', 'complete']] as const)('recovers a wall installation interrupted at %s', (checkpoint, state) => {
  const bundle = publishTileBundle(library, 'wall', 1, wallFiles())
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === checkpoint) throw new Error('interrupted')
  })).toThrow('interrupted')
  expect(recoverAixelImports(game)).toEqual([{ assetId: TILE_ASSETS.wall.id, state }])
  expect(planAixelImport(bundle, game).status).toBe(state === 'complete' ? 'same' : 'first-install')
  expect(recoverAixelImports(game)).toEqual([])
})

// W99 g3 B14: the list says before installing whether a wall set can draw the height sides, and one level's height.
it('W99 g3: the import list says per wall set whether it can be the height side faces', () => {
  publishTileBundle(library, 'wall', 1, wallFiles())
  const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })
  expect(view).toMatchObject({ state: 'ready', entries: [{ kind: 'wall', heightFaces: '높이 옆면 가능 · 한 단 8px' }] })
})

// W99 g3 review 3: the list line and the import judge a wall set with one reader, so 「가능」 is never refused on import.
it('W99 g3 review: a wall set the import refuses is never listed as usable for the height sides', () => {
  const files = wallFiles()
  const json = JSON.parse(files['wall.json'].toString('utf8')) as { low: { height: number } }
  files['wall.json'] = tileJson({ ...json, low: { ...json.low, height: 4 } })
  files['walls-low.png'] = tileImage(96, 12, 0)
  const bundle = publishTileBundle(library, 'wall', 1, files)
  const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })
  expect(view).toMatchObject({ state: 'ready', entries: [{ kind: 'wall', heightFaces: '높이 옆면 못 씀 · wall.json 규격 아님' }] })
  expect(() => importAixelBundle(bundle, game)).toThrow('wall.json의 조각 구성과 벽 높이를 확인하세요.')
})
