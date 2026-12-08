import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { listMapAssets, mapMaterialBlockers } from '../../src/main/maker/mapAssetSources'
import { captureRoomMaterialRevisions, changedRoomMaterials } from '../../src/main/maker/roomMaterialRevisions'
import { listRegisteredRoomMaterials, roomResources } from '../../src/main/maker/roomResources'
import { createMakeStore } from '../../src/main/maker/store'
import type { MapSettings, MapV2 } from '../../src/shared/maker/map'
import { roomDoodleTerrains } from '../../src/shared/maker/roomDoodle'
import { materialFiles, TILE_ASSETS, TILE_LIBRARY, TILE_MATERIALS, tileImage, tileJson, tilesetFiles, wallFiles } from '../fixtures/aixel-tiles'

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

it('loads an installed standalone material and detects changed file hashes for both resource types used in a room', () => {
  const { river, wall } = installRoomTiles()
  install('stone_floor', 'material', '돌바닥', materialFiles(), {})
  const store = createMakeStore(game)
  expect(listRegisteredRoomMaterials(game, store)).toContainEqual({ name: 'stone_floor', displayName: '돌바닥', tileSize: 16 })
  const room = roomResources(game, settings, {
    ...map, terrains: map.terrains.map(terrain => terrain.id === stoneId ? { ...terrain, material: 'stone_floor' } : terrain)
  }, [])
  expect(room.materials.stone_floor).toMatchObject({ width: 16, height: 16 })
  const existing = { ...map, tilesets: room.inferred }
  const materialRevisions = captureRoomMaterialRevisions(game, existing)
  expect(materialRevisions).toEqual(room.materialRevisions)
  expect(changedRoomMaterials(game, { ...existing, materialRevisions })).toEqual([])
  writeFileSync(join(river, 'tiles.png'), tileImage(128, 48, 6))
  writeFileSync(join(wall, 'walls-low.png'), tileImage(96, 16, 6))
  expect(changedRoomMaterials(game, { ...existing, materialRevisions })).toEqual([
    { kind: 'tileset', name: 'river' }, { kind: 'wall', name: 'stone_wall' }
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
