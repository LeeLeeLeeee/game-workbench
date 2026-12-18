import { describe, expect, it } from 'vitest'
import { readMapOutput, writeMapOutput, type MapOutput, type MapSettings } from '../../src/shared/maker/map'
import { roomWallSprites, type RoomPlacement } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'
import {
  copyRoomPerimeter, exitFramePick, exitFrameSet, paintRoomWalls, resolveRoomWalls, roomWallFallbacks, surroundRoom, topWallGrid,
  type RoomWallSets
} from '../../src/shared/maker/roomWalls'
import { TOP_WALL_REQUIRED, topWallPieces, type ExitSide } from '../../src/shared/maker/topWalls'
import { TOP_DOOR_SET, TOP_DOOR_STATES, TOP_WALL_SET, TOP_WALL_TILE, topDoorName } from '../fixtures/top-wall'

const tile = TOP_WALL_TILE
const topSet = (frontHeight = 1) => ({
  view: 'top-down' as const, height: tile * frontHeight, lowHeight: tile * frontHeight, masks: {}, fallback: 0, low: {},
  high: Object.fromEntries(Array.from({ length: TOP_WALL_REQUIRED }, (_, index) => [index, roomImage(tile, tile * frontHeight)]))
})
const sets: RoomWallSets = { [TOP_WALL_SET]: topSet() }
const floor = (size: [number, number]): MapOutput => ({
  version: 1, size, tileSize: tile, view: 'top-down', props: [],
  terrains: [{ id: 'floor', name: 'floor', color: '#000000' }, { id: 'void', name: 'void', color: '#111111' }],
  terrain: Array.from({ length: size[1] }, () => Array(size[0]).fill('floor')), missingTilesets: [], junctions: 0,
  preview: { size: [size[0] * tile, size[1] * tile], origin: [0, 0] }
})
const blank = (size: [number, number] = [8, 6]) => writeMapOutput(floor(size), {})

/** `#` a wall cell; anything else open. */
function painted(rows: string[]): RoomPlacement {
  const room = blank([rows[0].length, rows.length])
  const cells = rows.flatMap((row, y) => [...row].flatMap((char, x) => char === '#' ? [[x, y] as [number, number]] : []))
  return resolveRoomWalls(paintRoomWalls(room, cells, TOP_WALL_SET, sets), sets, room)
}
const contract = (room: RoomPlacement) => topWallPieces(topWallGrid(room),
  { [TOP_WALL_SET]: { present: new Set(Array.from({ length: TOP_WALL_REQUIRED }, (_, i) => i)), fallback: 0 } }).pieces

describe('top-down room walls', () => {
  it.each([
    ['a rectangle', ['########', '#......#', '#......#', '########'], []],
    ['an L room', ['#####   ', '#...####', '#......#', '########'], []],
    ['a room with a partition', ['########', '#..#...#', '#..#...#', '########'], [[3, 0], [3, 3]]]
  ])('draws %s with the pieces the contract picks', (_, rows, fallbacks) => {
    const room = painted(rows)
    expect(room.wallPieces).toEqual(contract(room))
    // T junctions have no piece in this set: they are drawn with the straight one and counted (「대신 그린 벽 조각」).
    expect(roomWallFallbacks(room, sets)).toEqual(fallbacks)
  })

  it('surrounds a room with set names only, never :low, and refuses a :low brush', () => {
    const room = blank()
    const surrounded = resolveRoomWalls(surroundRoom(room, TOP_WALL_SET, sets), sets, room)
    const keys = new Set(surrounded.walls.flat().filter((key) => key !== null))
    expect([...keys]).toEqual([TOP_WALL_SET])
    expect(surrounded.wallPieces).toEqual(contract(surrounded))
    expect(paintRoomWalls(room, [[2, 2]], `${TOP_WALL_SET}:low`, sets)).toBe(room)
  })

  it('copies the edge walls to a new room and fills the door gaps', () => {
    const source = resolveRoomWalls({ ...painted(['########', '#......#', '#......#', '########']),
      exits: [{ id: 'door', cell: [3, 0] }] }, sets, painted(['########', '#......#', '#......#', '########']))
    expect(source.walls[0][3]).toBeNull()
    const copied = copyRoomPerimeter(source, blank([10, 6]), sets)
    expect(copied.walls[0].every((key) => key === TOP_WALL_SET)).toBe(true)
    expect(copied.walls.flat().filter((key) => key !== null)).toHaveLength(2 * 10 + 2 * 4)
    expect(copied.exits).toEqual([])
    expect(copied.wallPieces).toEqual(contract(copied))
  })

  it('places a piece with its bottom on the cell bottom, rising above it at front height 2', () => {
    const tall = { [TOP_WALL_SET]: topSet(2) }
    const room = painted(['########', '#......#', '#......#', '########'])
    const [first] = roomWallSprites(room, tall)
    expect(first).toMatchObject({ x: 0, y: -tile, width: tile, height: 2 * tile, sortY: tile / 2 })
  })
})

const doorProps = (states: readonly string[] = TOP_DOOR_STATES, sides: readonly ExitSide[] = ['up', 'side', 'down']) => Object.fromEntries(
  sides.flatMap((side) => states.map((state) => [topDoorName(side, state as 'closed'), { exitSide: side, exitState: state as 'closed', exitSet: TOP_DOOR_SET }])))

describe('exitFramePick', () => {
  const ring = ['########', '#......#', '#......#', '#......#', '########']
  const withExit = (cell: [number, number]) => {
    const room = painted(ring)
    return resolveRoomWalls({ ...room, exits: [{ id: 'door', cell }] }, sets, room)
  }

  it.each([
    [[3, 0], 'up', false], [[3, 4], 'down', false], [[0, 2], 'side', false], [[7, 2], 'side', true]
  ] as const)('picks the set\'s frames for a door at %j (%s, flipped %s)', (cell, side, flip) => {
    expect(exitFramePick(withExit([...cell]), [...cell], doorProps(), TOP_DOOR_SET)).toEqual({
      frame: topDoorName(side, 'closed'), openFrame: topDoorName(side, 'open'), lockedFrame: topDoorName(side, 'locked'),
      ...(flip ? { frameFlip: true } : {})
    })
  })

  it('uses the closed frame when locked is missing and leaves open out when it is missing', () => {
    expect(exitFramePick(withExit([3, 0]), [3, 0], doorProps(['closed']), TOP_DOOR_SET))
      .toEqual({ frame: topDoorName('up', 'closed'), lockedFrame: topDoorName('up', 'closed') })
  })

  it('leaves the choice to the person without a closed frame for the side, or for a corner door', () => {
    expect(exitFramePick(withExit([3, 0]), [3, 0], doorProps(TOP_DOOR_STATES, ['side', 'down']), TOP_DOOR_SET)).toBeNull()
    expect(exitFramePick(withExit([0, 0]), [0, 0], doorProps(), TOP_DOOR_SET)).toBeNull()
  })

  it('picks the same function in a quarter room', () => {
    const quarter = { ...withExit([3, 0]), view: 'quarter' as const }
    expect(exitFramePick(quarter, [3, 0], doorProps(), TOP_DOOR_SET)).toMatchObject({ frame: topDoorName('up', 'closed') })
  })

  it('finds the set from a chosen frame, else the room\'s only set; an older frame has none', () => {
    const props = { ...doorProps(), old_door: {} }
    expect(exitFrameSet(props, topDoorName('up', 'open'))).toBe(TOP_DOOR_SET)
    expect(exitFrameSet(props)).toBe(TOP_DOOR_SET)
    expect(exitFrameSet(props, 'old_door')).toBeUndefined()
    expect(exitFrameSet({ ...props, other: { exitSide: 'up', exitState: 'closed', exitSet: 'other_set' } })).toBeUndefined()
  })
})

it('reads a top-down map with set names and frameFlip, and refuses :low keys and other flip values', () => {
  const room = painted(['########', '#......#', '#......#', '########'])
  const settings: MapSettings = { size: [8, 4], tileSize: tile, view: 'top-down', tilesets: [], wallSets: [TOP_WALL_SET], props: [], description: '' }
  const output = { ...room, version: 2, exits: [{ id: 'door', cell: [3, 0], frame: topDoorName('side', 'closed'), frameFlip: true }] }
  output.walls = output.walls.map((row, y) => row.map((key, x) => x === 3 && y === 0 ? null : key))
  expect(readMapOutput(output, settings)).not.toBeNull()
  expect(readMapOutput({ ...output, exits: [{ id: 'door', cell: [3, 0], frameFlip: false }] }, settings)).toBeNull()
  expect(readMapOutput({ ...output, walls: output.walls.map((row) => row.map((key) => key && `${key}:low`)) }, settings)).toBeNull()
})
