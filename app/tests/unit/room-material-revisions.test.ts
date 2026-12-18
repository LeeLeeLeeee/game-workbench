import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { OUTPUT_CONTRACT_VERSION, REGISTRATION_MARKER } from '../../src/main/assets/registrationOutput'
import { captureRoomMaterialRevisions, changedRoomMaterials, installedRoomMaterialChanges } from '../../src/main/maker/roomMaterialRevisions'
import { writeMapOutput, type MapSettings } from '../../src/shared/maker/map'

const map = {
  tilesets: [{ name: 'floor_tiles', upper: 'grass', lower: 'dirt' }],
  walls: [[null, 'perimeter:low', 'perimeter']]
}
let game: string
function write(path: string, data: string) {
  const file = join(game, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
}
function registered(name: string, file: string, data: string) {
  write(join('assets/characters', name, file), data)
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-room-revisions-'))
  registered('floor_tiles', 'tileset.json', '{"layout":47}')
  registered('floor_tiles', 'tiles.png', 'atlas')
  registered('floor_tiles', 'lower.png', 'lower tile')
  registered('perimeter', 'wall.json', '{}')
  registered('perimeter', 'walls.png', 'high')
  registered('perimeter', 'walls-low.png', 'low')
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('reports only used registered materials whose bytes changed since the room was put in the game', () => {
  const baseline = captureRoomMaterialRevisions(game, map)
  expect(baseline).toEqual({
    tilesets: { floor_tiles: expect.stringMatching(/^[0-9a-f]{64}$/) },
    wallSets: { perimeter: expect.stringMatching(/^[0-9a-f]{64}$/) }
  })
  const installed = { ...map, materialRevisions: baseline }
  write('art/make/floor_tiles/tiles.png', 'unfinished material')
  registered('unused_wall', 'walls.png', 'another wall')
  registered('floor_tiles', 'tiles.png', 'atlas')
  expect(changedRoomMaterials(game, installed)).toEqual([])
  registered('floor_tiles', 'lower.png', 'new lower tile')
  rmSync(join(game, 'assets/characters/perimeter/walls-low.png'))
  expect(changedRoomMaterials(game, installed)).toEqual([
    { kind: 'tileset', name: 'floor_tiles' },
    { kind: 'wall', name: 'perimeter' }
  ])
  expect(changedRoomMaterials(game, { ...map, materialRevisions: captureRoomMaterialRevisions(game, map) })).toEqual([])
})

it('tracks a replaced quarter-room light referenced only by a locked door picture', () => {
  const room = { ...map, view: 'quarter' as const, exits: [{ id: 'gate', cell: [2, 1] as [number, number],
    opens: 'key' as const, lockedFrame: 'locked_gate' }] }
  registered('locked_gate', 'prop.json', '{"light":{"color":"#eecc00","radius":32,"at":[0,0]}}')
  const baseline = captureRoomMaterialRevisions(game, room)
  expect(baseline.propLights).toEqual({ locked_gate: expect.stringMatching(/^[0-9a-f]{64}$/) })
  registered('locked_gate', 'prop.json', '{"light":{"color":"#eeaa00","radius":32,"at":[0,0]}}')
  expect(changedRoomMaterials(game, { ...room, materialRevisions: baseline })).toEqual([{ kind: 'prop', name: 'locked_gate' }])
  const replacement = captureRoomMaterialRevisions(game, room)
  expect(replacement.propLights?.locked_gate).not.toBe(baseline.propLights?.locked_gate)
  expect(changedRoomMaterials(game, { ...room, materialRevisions: replacement })).toEqual([])
})

it('handles a preexisting room and detects a material added after publication', () => {
  rmSync(join(game, 'assets/characters/floor_tiles'), { recursive: true })
  const baseline = captureRoomMaterialRevisions(game, map)
  expect(baseline.tilesets).toEqual({ floor_tiles: null })
  expect(changedRoomMaterials(game, map)).toEqual([])
  expect(changedRoomMaterials(game, { ...map, materialRevisions: { tilesets: { floor_tiles: '../bad' } } })).toEqual([])
  registered('floor_tiles', 'tileset.json', '{"layout":16}')
  registered('floor_tiles', 'tiles.png', 'registered atlas')
  expect(changedRoomMaterials(game, { ...map, materialRevisions: baseline })).toEqual([{ kind: 'tileset', name: 'floor_tiles' }])
})

it('detects changed variant pixels and weights for an installed floor', () => {
  const metadata = (weights: number[]) => JSON.stringify({
    layout: 47, variants: { file: 'variants.png', upper: 1, lower: 0, weights: { upper: weights, lower: [1] } }
  })
  registered('floor_tiles', 'tileset.json', metadata([1, 1]))
  registered('floor_tiles', 'variants.png', 'first variant')
  const before = { ...map, materialRevisions: captureRoomMaterialRevisions(game, map) }
  expect(before.materialRevisions.tilesets.floor_tiles).toEqual(expect.stringMatching(/^[0-9a-f]{64}$/))
  registered('floor_tiles', 'variants.png', 'repainted variant')
  expect(changedRoomMaterials(game, before)).toEqual([{ kind: 'tileset', name: 'floor_tiles' }])
  const repainted = { ...map, materialRevisions: captureRoomMaterialRevisions(game, map) }
  registered('floor_tiles', 'tileset.json', metadata([1, 0]))
  expect(changedRoomMaterials(game, repainted)).toEqual([{ kind: 'tileset', name: 'floor_tiles' }])
  rmSync(join(game, 'assets/characters/floor_tiles/variants.png'))
  expect(captureRoomMaterialRevisions(game, map).tilesets.floor_tiles).toBeNull()
})

it('uses completed registration dates for older rooms without a material baseline', () => {
  const initial = '2026-11-20T00:00:00.000Z'
  const installed = '2026-11-21T00:00:00.000Z'
  const updated = '2026-11-22T00:00:00.000Z'
  const migrated = '2026-11-23T00:00:00.000Z'
  const settings: MapSettings = { view: 'quarter', size: [8, 8], tileSize: 32, tilesets: ['floor_tiles'], props: [], description: '' }
  const placement = writeMapOutput({
    ...settings, version: 1, terrain: Array.from({ length: 8 }, () => Array<string>(8).fill('grass')),
    terrains: [{ id: 'grass', name: 'Grass', color: '#008000' }, { id: 'dirt', name: 'Dirt', color: '#634511' }],
    props: [], missingTilesets: [], junctions: 0, preview: { size: [256, 128], origin: [0, 0] }
  }, {})
  const withWalls = {
    ...placement, walls: placement.walls.map((row) => [...row]), tilesets: map.tilesets,
    wallSets: [{ name: 'perimeter', height: 16, lowHeight: 8 }]
  }
  withWalls.walls[0][0] = 'perimeter'
  withWalls.walls[0][1] = 'perimeter:low'
  const legacy = (name: string, at?: string, updatedAt?: string) => {
    write(`art/make/${name}/registered.json`, JSON.stringify({ version: 1, asset: name, dir: `assets/characters/${name}`, at, updatedAt }))
  }
  const record = (name: string, kind: 'map' | 'wall' | 'tileset', at: string, updatedAt: string, revision: number) => {
    const marker = { sourceId: name.replaceAll('_', '-'), registrationId: 'registered' }
    registered(name, REGISTRATION_MARKER, JSON.stringify({ version: 1, ...marker }))
    write(`art/make/${name}/registered-v2.json`, JSON.stringify({
      version: 2, outputContractVersion: OUTPUT_CONTRACT_VERSION, asset: name, kind, dir: `assets/characters/${name}`,
      ...marker, at, updatedAt, revision, transactionId: 'transaction', files: {}, assetJsonFields: []
    }))
  }
  const notices = (name: string) => installedRoomMaterialChanges(game, name, settings)

  for (const name of ['walled_room', 'other_room']) {
    legacy(name, installed)
    record(name, 'map', installed, migrated, 1)
    registered(name, 'map.json', JSON.stringify(withWalls))
  }
  legacy('plain_room', installed)
  registered('plain_room', 'map.json', JSON.stringify(placement))
  legacy('unknown_room')
  registered('unknown_room', 'map.json', JSON.stringify(withWalls))
  legacy('floor_tiles', initial)
  record('floor_tiles', 'tileset', initial, migrated, 1)
  record('perimeter', 'wall', initial, initial, 1)
  expect(notices('walled_room')).toEqual([])

  record('floor_tiles', 'tileset', initial, updated, 2)
  record('perimeter', 'wall', initial, updated, 2)
  const expected = [
    { kind: 'tileset', name: 'floor_tiles', needsCheck: true },
    { kind: 'wall', name: 'perimeter', needsCheck: true }
  ]
  expect(notices('walled_room')).toEqual(expected)
  expect(notices('other_room')).toEqual(expected)
  expect(notices('plain_room')).toEqual([])
  expect(notices('unknown_room')).toEqual([])

  record('walled_room', 'map', installed, migrated, 2)
  expect(notices('walled_room')).toEqual([])
  expect(notices('other_room')).toEqual(expected)
})
