import { expect, it } from 'vitest'
import { writeMapOutput, type MapOutput } from '../../src/shared/maker/map'
import { paintRoomWalls, resolveRoomWalls, roomWallPiece, roomWallStatus, surroundRoom, wallReloadProblem, type RoomWallSets } from '../../src/shared/maker/roomWalls'

const six = { masks: { 68: 0, 17: 1, 20: 2, 65: 3, 64: 4, 1: 5 }, fallback: 3 }
const ten = { ...six, masks: { ...six.masks, 5: 6, 80: 7, 4: 8, 16: 9 } }
const masks = [0, 1, 4, 5, 16, 17, 20, 21, 64, 65, 68, 69, 80, 81, 84, 85]
const wallSets: RoomWallSets = { gray_wall: { ...six, height: 65, lowHeight: 8, high: {}, low: {} } }
const legacy: MapOutput = {
  version: 1, size: [8, 8], tileSize: 32, view: 'quarter', props: [],
  terrains: [{ id: 'floor', name: 'floor', color: '#000000' }],
  terrain: Array.from({ length: 8 }, () => Array(8).fill('floor')), missingTilesets: [], junctions: 0,
  preview: { size: [256, 128], origin: [0, 0] }
}

it.each([
  [six, [3, 5, 0, 3, 1, 1, 2, 3, 4, 3, 0, 3, 3, 3, 3, 3], [0, 5, 21, 69, 80, 81, 84, 85]],
  [ten, [3, 5, 8, 6, 9, 1, 2, 3, 4, 3, 0, 3, 7, 3, 3, 3], [0, 21, 69, 81, 84, 85]]
] as const)('resolves all 16 cardinal wall masks with the documented fallbacks', (set, indices, fallbacks) => {
  const pieces = masks.map((mask) => roomWallPiece(mask, set))
  expect(pieces.map(({ index }) => index)).toEqual(indices)
  expect(masks.filter((_, i) => pieces[i].fallback)).toEqual(fallbacks)
})

it('updates adjacent pieces for framed exits and same-height walls while keeping distant authored pieces', () => {
  const blank = writeMapOutput(legacy, {})
  const high = paintRoomWalls(blank, [[2, 2], [7, 7]], 'gray_wall', wallSets)
  const low = paintRoomWalls(high, [[2, 1]], 'gray_wall:low', wallSets)
  const first = resolveRoomWalls(low, wallSets, blank)
  expect(first.wallPieces[2][2]).toBe(3)
  expect(roomWallStatus(first, wallSets).fallbacks).toHaveLength(3)
  first.wallPieces[7][7] = 0

  const withFrame = resolveRoomWalls({ ...first, exits: [{ id: 'gate', cell: [2, 1], openFrame: 'frame' }] }, wallSets, first)
  expect(withFrame.walls[1][2]).toBeNull()
  expect(withFrame.wallPieces[1][2]).toBe(-1)
  expect(withFrame.wallPieces[2][2]).toBe(5)
  expect(withFrame.wallPieces[7][7]).toBe(0)
  expect(roomWallStatus(withFrame, wallSets).fallbacks).toEqual([])
  const gap = resolveRoomWalls({ ...withFrame, exits: [{ id: 'gate', cell: [2, 1] }] }, wallSets, withFrame)
  expect(gap.wallPieces[2][2]).toBe(3)
  expect(roomWallStatus(gap, wallSets).fallbacks).toHaveLength(1)
})

it('surrounds a fresh room with six pieces without needing a fallback', () => {
  const blank = writeMapOutput(legacy, {})
  const bordered = resolveRoomWalls(surroundRoom(blank, 'gray_wall', wallSets), wallSets, blank)
  expect(bordered.wallPieces[0][0]).toBe(2)
  expect(bordered.wallPieces[7][7]).toBe(3)
  expect(roomWallStatus(bordered, wallSets).fallbacks).toEqual([])
})

it.each(['top-down', 'quarter'] as const)('refuses a smaller %s variant bank without altering the placed wall', (view) => {
  const top = view === 'top-down'
  const set = { ...wallSets.gray_wall, ...(top ? { view: 'top-down' as const } : {}), box: { variants: Array(top ? 2 : 4).fill({}) } }
  const old = { gray_wall: set }
  const room = paintRoomWalls({ ...writeMapOutput(legacy, {}), view }, [[2, 3]], 'gray_wall', old)
  const before = JSON.stringify(room)
  expect(wallReloadProblem(room, old, old)).toBeNull()
  expect(wallReloadProblem(room, old, { gray_wall: { ...set, box: { variants: Array(top ? 1 : 2).fill({}) } } }))
    .toMatch(/gray_wall.*2,3.*변형.*2.*1/)
  expect(wallReloadProblem(room, old, {})).toMatch(/gray_wall.*2,3/)
  expect(JSON.stringify(room)).toBe(before)
})

it('roomedit review 4 rejects swapped quarter masks even when the numbers are present', () => {
  const room = resolveRoomWalls(paintRoomWalls(writeMapOutput(legacy, {}), [[2, 3]], 'gray_wall', wallSets), wallSets, writeMapOutput(legacy, {}))
  const set = { ...wallSets.gray_wall, high: { 3: { width: 1, height: 1, data: new Uint8Array(4) } } }
  expect(wallReloadProblem(room, { gray_wall: set }, { gray_wall: { ...set, masks: { ...set.masks, 68: 1, 17: 0 } } }))
    .toMatch(/gray_wall.*2,3.*조각/)
})
