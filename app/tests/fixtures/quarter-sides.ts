import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { MapSettings, MapV2, MapV3 } from '../../src/shared/maker/map'
import { renderRoomGround, roomImage, type RoomImage, type RoomTiles } from '../../src/shared/maker/roomGround'
import type { QuarterSides } from '../../src/shared/maker/tileset'

const dir = join(__dirname, 'quarter-sides')
export const input: Pick<MapSettings, 'tileSize' | 'size' | 'view' | 'floorThickness'> & Pick<MapV2, 'terrain' | 'terrains'> &
  { quarterSides: QuarterSides } = JSON.parse(readFileSync(join(dir, 'input.json'), 'utf8'))

export function picture(name: string): RoomImage {
  const { width, height, data } = PNG.sync.read(readFileSync(join(dir, name + '.png')))
  return { width, height, data: new Uint8Array(data) }
}

export function curvedQuarterTiles(set: RoomTiles): RoomTiles {
  const atlas = picture('curved-tiles')
  const tile = (left: number) => {
    const image = roomImage(atlas.width / 2, atlas.height)
    for (let y = 0; y < image.height; y++) {
      const start = (y * atlas.width + left) * 4
      image.data.set(atlas.data.subarray(start, start + image.width * 4), y * image.width * 4)
    }
    return image
  }
  // The two pieces bordering the back of the void have a notch and a bulge.
  return { ...set, tiles: { ...set.tiles, 241: tile(0), 199: tile(atlas.width / 2) } }
}

export function quarterRoom(thickness = input.floorThickness, color?: string) {
  const { size, tileSize, view, terrain, terrains, quarterSides } = input
  const settings: MapSettings = { size, tileSize, view, floorThickness: thickness, tilesets: ['rock'], props: [], description: '' }
  const rock = picture('tile')
  const set: RoomTiles = { layout: 47, upper: 'rock', lower: 'void', quarterSides: color ? { ...quarterSides, color } : quarterSides,
    tiles: Object.fromEntries(Array.from({ length: 256 }, (_, i) => [i, rock])), lowerImage: roomImage(8, 4) }
  const map: MapV2 = {
    version: 2, size, tileSize, view, terrain, terrains, props: [], preview: { size: [24, 12], origin: [0, 0] },
    missingTilesets: [], junctions: 0, tilesets: [{ name: 'rock', upper: 'rock', lower: 'void' }],
    wallSets: [{ name: 'stone', height: 4, lowHeight: 4 }],
    walls: [[null, null, null], [null, null, null], [null, null, 'stone']],
    wallPieces: [[-1, -1, -1], [-1, -1, -1], [-1, -1, 0]],
    exits: [], actors: [], feet: {}, passEdits: [], pass: ['...', '.#.', '..#'], seed: 1,
    ground: { file: 'map-ground.png', size: [24, 12] }
  }
  const raised: MapV3 = { ...map, version: 3, heightStep: 4, heightFaces: 'stone', heights: ['210', '000', '000'], stairs: [] }
  const bake = (room: MapV2 | MapV3) => {
    const { image } = renderRoomGround(settings, room, [set])
    room.ground = { file: 'map-ground.png', size: [image.width, image.height], floor: image.floor }
    return image
  }
  const wall = roomImage(8, 8)
  for (const [x, end] of [6, 7, 7, 8, 8, 7, 7, 6].entries()) {
    for (let y = 0; y < end; y++) wall.data.set([200, x * 10, y * 10, 255], (y * 8 + x) * 4)
  }
  const walls = { stone: { height: 4, lowHeight: 4, masks: { 65: 0 }, fallback: 0, high: { 0: wall }, low: { 0: wall } } }
  return { settings, set, map, raised, flat: bake(map), ground: bake(raised), walls, wall }
}
