import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importAixelBundle } from '../../src/main/assets/aixelImport'
import { OUTPUT_CONTRACT_VERSION, REGISTRATION_MARKER } from '../../src/main/assets/registrationOutput'
import { listMapAssets, mapMaterialBlockers } from '../../src/main/maker/mapAssetSources'
import { captureRoomMaterialRevisions, changedRoomMaterials, installedRoomMaterialChanges, usedRoomMaterialRevisions, verifyRoomOutputMaterials } from '../../src/main/maker/roomMaterialRevisions'
import { listRegisteredRoomMaterials, roomMaterialChoices, roomResources } from '../../src/main/maker/roomResources'
import { createMakeStore } from '../../src/main/maker/store'
import { sendToAgent } from '../../src/main/maker/usecases'
import { newSpec } from '../../src/shared/maker/spec'
import { PNG } from 'pngjs'
import { writeMapOutput, type MapSettings, type MapV2 } from '../../src/shared/maker/map'
import { roomDoodleTerrains } from '../../src/shared/maker/roomDoodle'
import { materialFiles, publishTileBundle, TILE_ASSETS, TILE_LIBRARY, TILE_MATERIALS, tileImage, tileJson, tilesetFiles, wallFiles } from '../fixtures/aixel-tiles'

let game: string

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-aixel-room-'))
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '')
  writeFileSync(join(game, '.workbench/settings.json'), tileJson({ characterDir: 'assets/characters' }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

function install(name: string, kind: keyof typeof TILE_ASSETS, title: string, files: Record<string, Buffer>, marker?: Record<string, unknown>) {
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(dir, file), bytes)
  writeFileSync(join(dir, 'asset.json'), tileJson({ version: 1, kind, displayName: title, motions: {} }))
  if (marker) writeFileSync(join(dir, '.workbench-registration'), tileJson({
    version: 1, kind, source: { type: 'asset-tool', libraryId: TILE_LIBRARY, assetId: TILE_ASSETS[kind].id, exportVersion: 1 }, ...marker
  }))
  return dir
}

const settings: MapSettings = {
  size: [8, 8], view: 'quarter', tileSize: 16, tilesets: ['river', 'path', 'native_tiles'], wallSets: ['stone_wall'], props: [], description: ''
}
const stoneId = `aixel:${TILE_LIBRARY}/${TILE_ASSETS.material.id}`
const map: Pick<MapV2, 'terrains' | 'tilesets' | 'props' | 'walls'> = {
  terrains: [{ id: stoneId, name: '돌', color: '#5f8a4f' }, { id: 'words:물', name: '물', color: '#2e648a' },
    { id: 'asset:stone', name: '옛 돌', color: '#884422' }],
  tilesets: [], props: [], walls: [['stone_wall']]
}

function installRoomTiles() {
  const files = tilesetFiles({ view: 'quarter' })
  const river = install('river', 'tileset', '강가', files, { materials: TILE_MATERIALS })
  install('path', 'tileset', '오솔길', files, {
    source: { type: 'asset-tool', libraryId: TILE_LIBRARY, assetId: TILE_ASSETS.wall.id, exportVersion: 1 },
    materials: { ...TILE_MATERIALS, upper: { ...TILE_MATERIALS.upper, name: '돌 포장' } }
  })
  const metadata = JSON.parse(files['tileset.json'].toString('utf8'))
  install('native_tiles', 'tileset', '게임의 타일', {
    ...files, 'tileset.json': tileJson({ ...metadata, materials: { upper: 'asset:stone', lower: 'words:물' } })
  })
  const wall = install('stone_wall', 'wall', '돌담', wallFiles(), {})
  return { river, wall }
}

it('reads installed tiles and walls, joins stable terrain IDs before the material is installed, and keeps legacy IDs', () => {
  installRoomTiles()
  const store = createMakeStore(game)
  const available = listMapAssets(store)
  expect(available.tilesets.map(({ name, displayName }) => ({ name, displayName }))).toEqual(
    expect.arrayContaining([{ name: 'river', displayName: '강가' }, { name: 'path', displayName: '오솔길' }]))
  expect(available.wallSets).toEqual([expect.objectContaining({ name: 'stone_wall', displayName: '돌담', view: 'quarter' })])
  expect(roomDoodleTerrains(['river', 'path'], available.tilesets, []).map(terrain => terrain.id)).toEqual([stoneId, 'words:물'])
  expect(mapMaterialBlockers(store, settings)).toEqual([])
  const room = roomResources(game, settings, map, [])
  expect(room.warnings).toEqual([])
  expect(room.inferred).toEqual([
    { name: 'river', upper: stoneId, lower: 'words:물' }, { name: 'path', upper: stoneId, lower: 'words:물' },
    { name: 'native_tiles', upper: 'asset:stone', lower: 'words:물' }
  ])
  expect(room.tiles.river).toMatchObject({ displayName: '강가', hasProduction: false, lowerImage: { width: 16, height: 8 } })
  expect(room.wallSets.stone_wall).toMatchObject({
    height: 32, lowHeight: 8, displayName: '돌담', high: { 0: { width: 16, height: 40 } }, low: { 0: { width: 16, height: 16 } }
  })
})

it('detects a reimported standalone material alongside tileset and wall changes', () => {
  const { river, wall } = installRoomTiles()
  const library = join(game, 'test-library')
  const bundle = publishTileBundle(library, 'material', 1, materialFiles())
  const name = basename(importAixelBundle(bundle, game).dir)
  const store = createMakeStore(game)
  expect(listRegisteredRoomMaterials(game, store)).toContainEqual({ name, displayName: '돌바닥', tileSize: 16, image: expect.stringMatching(/^data:image\/png/) })
  const withMaterial = {
    ...map, terrains: map.terrains.map(terrain => terrain.id === stoneId ? { ...terrain, material: name } : terrain)
  }
  const room = roomResources(game, settings, withMaterial, [])
  expect(room.materials[name]).toMatchObject({ width: 16, height: 16 })
  const existing = { ...withMaterial, tilesets: room.inferred }
  const materialRevisions = usedRoomMaterialRevisions(existing, room.materialRevisions, room.props)
  expect(materialRevisions).toEqual(captureRoomMaterialRevisions(game, existing))
  const rendered = { ...existing, materialRevisions }
  expect(changedRoomMaterials(game, rendered)).toEqual([])
  expect(verifyRoomOutputMaterials(game, rendered)).toEqual(materialRevisions)

  publishTileBundle(library, 'material', 2, { ...materialFiles(), 'tiles.png': tileImage(48, 16, 6) })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated', from: 1, to: 2 })
  expect(changedRoomMaterials(game, rendered)).toEqual([{ kind: 'material', name }])
  expect(() => verifyRoomOutputMaterials(game, rendered)).toThrow('재료가 다시 바뀌었습니다')

  writeFileSync(join(river, 'tiles.png'), tileImage(128, 48, 6))
  writeFileSync(join(wall, 'walls-low.png'), tileImage(96, 16, 6))
  expect(changedRoomMaterials(game, rendered)).toEqual([
    { kind: 'tileset', name: 'river' }, { kind: 'wall', name: 'stone_wall' }, { kind: 'material', name }
  ])
})

it('flags a reimported material for an installed room whose record predates material hashes', () => {
  const library = join(game, 'test-library')
  const bundle = publishTileBundle(library, 'material', 1, materialFiles())
  const name = basename(importAixelBundle(bundle, game).dir)
  const placement = writeMapOutput({
    ...settings, version: 1, terrain: Array.from({ length: 8 }, () => Array<string>(8).fill(stoneId)),
    terrains: [{ id: stoneId, name: '돌', color: '#5f8a4f', material: name }],
    props: [], missingTilesets: [], junctions: 0, preview: { size: [128, 64], origin: [0, 0] }
  }, {})
  const dir = 'assets/characters/stone_room'
  const maker = join(game, 'art/make/stone_room')
  mkdirSync(join(game, dir), { recursive: true })
  mkdirSync(maker, { recursive: true })
  const link = { sourceId: 'stone-room', registrationId: 'registered' }
  const at = '2020-01-01T00:00:00.000Z'
  writeFileSync(join(game, dir, 'map.json'), tileJson(placement))
  writeFileSync(join(game, dir, REGISTRATION_MARKER), tileJson({ version: 1, ...link }))
  writeFileSync(join(maker, 'registered-v2.json'), tileJson({
    version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, kind: 'map', asset: 'stone_room', dir,
    ...link, at, updatedAt: at, revision: 1, transactionId: 'transaction', files: {}, assetJsonFields: [],
    roomMaterials: { tilesets: {}, wallSets: {} }
  }))
  expect(installedRoomMaterialChanges(game, 'stone_room', settings)).toEqual([])
  publishTileBundle(library, 'material', 2, { ...materialFiles(), 'tiles.png': tileImage(48, 16, 6) })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated', from: 1, to: 2 })
  expect(installedRoomMaterialChanges(game, 'stone_room', settings)).toEqual([
    { kind: 'material', name, displayName: '돌바닥', needsCheck: true }
  ])
})

it('keeps an adopted tileset connected to the terrain IDs saved in an existing room', () => {
  const files = tilesetFiles({ view: 'quarter' })
  const metadata = JSON.parse(files['tileset.json'].toString('utf8'))
  install('native_tiles', 'tileset', '게임의 타일', {
    ...files, 'tileset.json': tileJson({ ...metadata, materials: { upper: 'asset:stone', lower: 'words:물' } })
  }, { materials: TILE_MATERIALS })
  const oldPair = { name: 'native_tiles', upper: 'asset:stone', lower: 'words:물' }
  const room = roomResources(game, settings, { ...map, tilesets: [oldPair] }, [])
  expect(room.inferred).toContainEqual(oldPair)
  expect(listMapAssets(createMakeStore(game)).tilesets.find(tile => tile.name === 'native_tiles'))
    .toMatchObject({ terrains: [expect.objectContaining({ id: stoneId }), expect.objectContaining({ id: 'words:물' })] })
})

it('offers installed aixel tilesets, wall sets and props to a new room, and draws their pure tiles for the concept', () => {
  installRoomTiles()
  const crate = join(game, 'assets/characters/wood_crate')
  mkdirSync(crate, { recursive: true })
  writeFileSync(join(crate, 'asset.json'), tileJson({ version: 1, kind: 'prop', displayName: '나무 상자', motions: {} }))
  writeFileSync(join(crate, 'prop.json'), tileJson({ footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 8, width: 16, height: 8 } }))
  writeFileSync(join(crate, 'wood_crate.png'), PNG.sync.write(new PNG({ width: 16, height: 16 })))
  const choices = roomMaterialChoices(game)
  expect(choices.tilesets.map(({ name, displayName }) => ({ name, displayName }))).toEqual(
    expect.arrayContaining([{ name: 'river', displayName: '강가' }, { name: 'path', displayName: '오솔길' }]))
  expect(choices.wallSets).toEqual([expect.objectContaining({ name: 'stone_wall', displayName: '돌담' })])
  expect(choices.props).toEqual([expect.objectContaining({ name: 'wood_crate', displayName: '나무 상자', view: null })])

  const store = createMakeStore(game)
  const started = newSpec('lake_room', { kind: 'map', map: { ...settings, tilesets: ['river'], wallSets: [], props: ['wood_crate'], description: '강가의 방' } }, '2026-12-11T00:00:00.000Z')
  if (!started.ok) throw new Error('map fixture')
  store.writeSpec('lake_room', { ...started.value, criteria: { ...started.value.criteria, palette: { file: null, colors: ['#205020', '#805030'] } } })
  expect(sendToAgent(store, 'lake_room', '2026-12-11T00:00:00.000Z')).toMatchObject({ ok: true })
  const reference = join(game, 'art/make/lake_room/terrain-ref.png')
  expect(existsSync(reference)).toBe(true)
  // Two terrains (stone and water), one 16×8 pure tile each, written 4× like maker tilesets.
  expect(PNG.sync.read(readFileSync(reference))).toMatchObject({ width: 2 * 16 * 4, height: 8 * 4 })
})
