import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { captureRoomMaterialRevisions, changedRoomMaterials } from '../../src/main/maker/roomMaterialRevisions'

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
