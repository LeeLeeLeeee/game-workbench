import { describe, expect, it } from 'vitest'
import { readMapOutput, writeMapOutput, type MapOutput, type MapSettings } from '../../src/shared/maker/map'
import { roomSprites, roomWallAddonMissing, roomWallSprites, type RoomPlacement, type RoomPropImage } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'
import { resizeRoom } from '../../src/shared/maker/roomResize'
import {
  copyRoomPerimeter, exitFramePick, exitFrameSet, paintRoomWalls, pickClosedFrame, reframeExits, refreshBoxWalls, resolveRoomWalls, roomWallFallbacks,
  surroundRoom, topRoomWallPieces, topWallGrid, type RoomWallSets
} from '../../src/shared/maker/roomWalls'
import { TOP_WALL_REQUIRED, topWallPieces, type ExitSide } from '../../src/shared/maker/topWalls'
import { TOP_DOOR_SET, TOP_DOOR_STATES, TOP_WALL_SET, TOP_WALL_TILE, topDoorName } from '../fixtures/top-wall'
import { BOX_DOOR_ROOM, BOX_DOOR_SET, BOX_WALL_SET, boxDoorName, boxRoomFixture } from '../fixtures/box-wall'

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

const { grid: _grid, ...boxFixture } = boxRoomFixture(BOX_DOOR_ROOM)
const boxRoom = () => writeMapOutput({ ...blank(boxFixture.size), ...boxFixture, exits: [{
  id: 'right', cell: [6, 2], framePosition: 'cell', frame: boxDoorName('side-right', 'closed'), openFrame: boxDoorName('side-right', 'open')
}] }, {})

it('validates shade cells on top-down floors, away from walls and exits', () => {
  const room = boxRoom()
  const shade = room.wallShades![0]
  const settings: MapSettings = { size: room.size, tileSize: tile, view: 'top-down', tilesets: [], props: [], wallSets: [BOX_WALL_SET], description: '' }
  expect(readMapOutput(room, settings)).toMatchObject({ wallShades: room.wallShades })
  for (const wrong of [
    [shade, shade], [{ ...shade, at: [-1, 1] }], [{ ...shade, at: [0, 0] }],
    [{ ...shade, at: [6, 2] }], [{ ...shade, piece: 4 }], [{ ...shade, set: '../stone' }], [{ ...shade, set: 'unknown_wall' }]
  ]) expect(readMapOutput({ ...room, wallShades: wrong }, settings)).toBeNull()
  expect(readMapOutput({ ...room, version: 1 }, settings)).toBeNull()
  expect(readMapOutput({ ...room, view: 'quarter' }, { ...settings, view: 'quarter' })).toBeNull()
})

it('keeps saved shades for unreadable wall sets while recomputing readable sets', () => {
  const room = boxRoom()
  const saved = room.wallShades!
  expect(refreshBoxWalls(room, {})).toBe(room)

  const other = 'other_box'
  room.wallSets.push({ name: other, height: tile, lowHeight: tile })
  room.walls[0][3] = other
  const variants = [topSet().high]
  const shades = Object.fromEntries([0, 1, 2, 3].map((piece) => [piece, roomImage(tile, tile)]))
  const readable = { ...topSet(), box: { variants, shades } }
  expect(refreshBoxWalls(room, { [other]: readable }).wallShades).toEqual(saved)
  const at = saved[0].at
  const wallShades = saved.filter(({ at: [x, y] }) => x !== 3 || y !== 1)
  const open = refreshBoxWalls({ ...room, wallShades }, { [other]: readable })
  expect(open.wallShades).toEqual(wallShades)
  // The top opening now has a wall. Close the remaining gaps before expecting a new indoor shade.
  room.exits.push({ id: 'left', cell: [0, 2] }, { id: 'bottom', cell: [3, 4] })
  const updated = refreshBoxWalls({ ...room, wallShades, exits: [...room.exits, { id: 'new', cell: at }] }, { [other]: readable })
  expect(updated.wallShades?.filter(({ set }) => set === BOX_WALL_SET)).toEqual(wallShades.slice(1))
  expect(updated.wallShades).toContainEqual({ at: [3, 1], set: other, piece: 0 })
  expect(refreshBoxWalls(room, { [BOX_WALL_SET]: { ...readable, box: { variants } } }).wallShades).toBeUndefined()
})

it('moves the surviving saved shades when resizing with an unreadable wall set', () => {
  const room = boxRoom()
  const { placement } = resizeRoom(room, [5, 5], { mode: 'edge', anchor: [2, 0], terrain: 'floor' }, {}, {})
  expect(placement.wallShades).toEqual(room.wallShades!.filter(({ at: [x] }) => x >= 2)
    .map((shade) => ({ ...shade, at: [shade.at[0] - 2, shade.at[1]] })))
})

it('uses cell variants and draws shades, box walls and floor frames under the y-sorted front walls', () => {
  const room = boxRoom()
  room.wallSets.push({ name: TOP_WALL_SET, height: tile, lowHeight: tile })
  room.walls[3][6] = TOP_WALL_SET
  const variants = [topSet().high, topSet().high, topSet().high]
  const shades = Object.fromEntries([0, 1, 2, 3].map((piece) => [piece, roomImage(tile, tile)]))
  const mixed: RoomWallSets = { ...sets, [BOX_WALL_SET]: { ...topSet(), high: variants[0], box: { variants, shades } } }
  const closed: RoomPropImage = { image: roomImage(tile, tile), footprint: [1, 1], anchor: [tile / 2, tile], exitLayer: 'floor' }
  const open = { ...closed, exitLayer: undefined, image: roomImage(tile, tile) }
  const props = { [room.exits[0].frame!]: closed, [room.exits[0].openFrame!]: open }
  const wallSprites = roomWallSprites(room, mixed)
  const sprites = roomSprites(room, props, {}, { id: 'right', picture: 'openFrame' }, wallSprites)
  expect([...new Set(sprites.map(({ layer }) => layer))]).toEqual([-3, -2, -1, 0])
  expect(sprites.find(({ kind }) => kind === 'exit')).toMatchObject({ layer: -1, x: 6 * tile, y: 2 * tile })
  expect(sprites.find(({ kind }) => kind === 'exit')?.prop.image).toBe(open.image)
  expect(sprites.find(({ x, y, layer }) => x === tile && y === 0 && layer === -2)?.prop.image).toBe(variants[1][room.wallPieces[0][1]])
  expect(roomWallAddonMissing({ TOP_WALL_API: 1, BOX_WALL_API: 0 }, room, mixed, props).map(({ subject }) => subject))
    .toEqual(['상자 벽', '벽 그늘', '바닥 층 문틀'])
  expect(roomWallAddonMissing({ TOP_WALL_API: 0, BOX_WALL_API: 1 }, room, mixed, props).map(({ subject }) => subject))
    .toEqual(['위에서 본 앞면 벽'])
})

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

describe('choosing a frame set for a new exit', () => {
  const box = { ...topSet(), box: { variants: [topSet().high] } }
  const wallSets = { ...sets, [BOX_WALL_SET]: box }
  const right = boxDoorName('side-right', 'closed')
  const floorFrame = { exitSide: 'side-right', exitState: 'closed', exitSet: BOX_DOOR_SET, exitLayer: 'floor' } as const
  const props = { ...doorProps(), [right]: floorFrame }
  const walled = () => surroundRoom(blank([7, 5]), BOX_WALL_SET, wallSets)
  const exit = { id: 'new', cell: [6, 2] as [number, number] }
  const addExit = (room: RoomPlacement, available = props) => {
    const next = resolveRoomWalls({ ...room, exits: [...room.exits, exit] }, wallSets, room)
    return reframeExits(next, room, available, wallSets).exits.at(-1)
  }

  it('uses the local wall layer, or leaves the choice open when two sets fit it', () => {
    const room = walled()
    expect(addExit(room)).toMatchObject({ frame: right, lockedFrame: right })
    expect(addExit(room, { ...props, other: { ...floorFrame, exitSet: 'other' } })).toBe(exit)

    room.walls[1][6] = TOP_WALL_SET
    room.walls[3][6] = TOP_WALL_SET
    expect(addExit(room)).toMatchObject({ frame: topDoorName('side', 'closed'), frameFlip: true })
    room.walls[1][6] = BOX_WALL_SET
    expect(addExit(room)).toBe(exit)
  })

  it('uses the room’s set first when it has the needed side', () => {
    const room = walled()
    room.exits = [{ id: 'up', cell: [3, 0], frame: topDoorName('up', 'closed') }]
    expect(addExit(room)).toMatchObject({ frame: topDoorName('side', 'closed'), frameFlip: true })
    expect(addExit(room, { ...doorProps(TOP_DOOR_STATES, ['up']), [right]: floorFrame })).toMatchObject({ frame: right })
  })
})

describe('W93 review', () => {
  const props = doorProps()
  /** The editor's `resolveWalls`: walls, then the frames of exits whose wall side changed, then pieces again. */
  const after = (before: RoomPlacement, next: RoomPlacement) => {
    const resolved = resolveRoomWalls(next, sets, before)
    const framed = reframeExits(resolved, before, props, sets)
    return framed === resolved ? resolved : resolveRoomWalls(framed, sets, before)
  }
  const place = (room: RoomPlacement, cell: [number, number]) => after(room, { ...room, exits: [{ id: 'door', cell }] })
  const frames = (room: RoomPlacement) => {
    const { frame, openFrame, lockedFrame, frameFlip } = room.exits[0]
    return { frame, openFrame, lockedFrame, frameFlip }
  }
  const sideFrames = (side: ExitSide, flip = false) => ({ frame: topDoorName(side, 'closed'), openFrame: topDoorName(side, 'open'),
    lockedFrame: topDoorName(side, 'locked'), frameFlip: flip || undefined })

  it('1: picks the door frames again when the walls around a door turn it', () => {
    const vertical = place(painted(['########', '#..#...#', '#..#...#', '#..#...#', '########']), [3, 2])
    expect(frames(vertical)).toEqual(sideFrames('side'))
    const erased = after(vertical, paintRoomWalls(vertical, [[3, 1], [3, 3]], null, sets))
    const horizontal = after(erased, paintRoomWalls(erased, [[1, 2], [2, 2], [4, 2], [5, 2], [6, 2]], TOP_WALL_SET, sets))
    expect(frames(horizontal)).toEqual(sideFrames('up'))
  })

  it.each(['top-down', 'quarter'] as const)('2: keeps the person\'s frames on the same wall and picks again around a corner in %s', (view) => {
    const ring = { ...painted(['########', '#......#', '#......#', '#......#', '########']), view }
    const placed = place(ring, [3, 0])
    const chosen = { ...placed, exits: [{ ...placed.exits[0], openFrame: topDoorName('down', 'open') }] }
    const moved = after(chosen, { ...chosen, exits: [{ ...chosen.exits[0], cell: [5, 0] }] })
    expect(frames(moved)).toEqual({ ...sideFrames('up'), openFrame: topDoorName('down', 'open') })
    const turned = after(moved, { ...moved, exits: [{ ...moved.exits[0], cell: [7, 2] }] })
    expect(frames(turned)).toEqual(sideFrames(view === 'quarter' ? 'down' : 'side', true))
    const left = after(turned, { ...turned, exits: [{ ...turned.exits[0], cell: [0, 2] }] })
    expect(frames(left)).toEqual(sideFrames(view === 'quarter' ? 'up' : 'side', view === 'quarter'))
    // Painting a wall elsewhere is no reason to pick again.
    const painted2 = after(chosen, paintRoomWalls(chosen, [[2, 2]], TOP_WALL_SET, sets))
    expect(frames(painted2)).toEqual(frames(chosen))
  })

  it('3: a closed frame of another set brings its own frames and leaves no picture of the old set', () => {
    const room = place(painted(['########', '#......#', '#......#', '#......#', '########']), [3, 0])
    const other = { ...props, other_up_closed: { exitSide: 'up' as const, exitState: 'closed' as const, exitSet: 'other' } }
    const picked = pickClosedFrame(room, { ...room.exits[0], frame: 'other_up_closed' }, other)
    expect(picked).toMatchObject({ frame: 'other_up_closed', lockedFrame: 'other_up_closed' })
    expect(picked.openFrame).toBeUndefined()
  })

  it('4: at a corner the person\'s mirroring stays and the chosen side brings its other frames', () => {
    const room = place(painted(['########', '#......#', '#......#', '#......#', '########']), [0, 0])
    expect(frames(room)).toEqual({})
    const picked = pickClosedFrame(room, { ...room.exits[0], frame: topDoorName('side', 'closed'), frameFlip: true }, props)
    expect(picked).toMatchObject({ ...sideFrames('side', true) })
    // The wall asks for this frame unmirrored: the wall decides.
    const top = place(painted(['########', '#......#', '#......#', '#......#', '########']), [3, 0])
    expect(pickClosedFrame(top, { ...top.exits[0], frame: topDoorName('up', 'closed'), frameFlip: true }, props).frameFlip).toBeUndefined()
  })

  it('W95: a side-right frame picked for a right wall is drawn as it is, and the side frame there stays mirrored', () => {
    const right = Object.fromEntries(TOP_DOOR_STATES.map((state) =>
      [`${TOP_DOOR_SET}_side_right_${state}`, { exitSide: 'side-right' as const, exitState: state, exitSet: TOP_DOOR_SET }]))
    const all = { ...props, ...right }
    const room = place(painted(['########', '#......#', '#......#', '#......#', '########']), [7, 2])
    expect(frames(room)).toEqual(sideFrames('side', true))
    const picked = pickClosedFrame(room, { ...room.exits[0], frame: `${TOP_DOOR_SET}_side_right_closed` }, all)
    expect(picked).toMatchObject({ frame: `${TOP_DOOR_SET}_side_right_closed`, openFrame: `${TOP_DOOR_SET}_side_right_open`,
      lockedFrame: `${TOP_DOOR_SET}_side_right_locked` })
    expect(picked.frameFlip).toBeUndefined()
    const back = pickClosedFrame(room, { ...picked, frame: topDoorName('side', 'closed') }, all)
    expect(back).toMatchObject(sideFrames('side', true))
    // On a left wall a side-right frame is not one the wall asks for: the person's mirroring stays.
    const left = place(painted(['########', '#......#', '#......#', '#......#', '########']), [0, 2])
    expect(pickClosedFrame(left, { ...left.exits[0], frame: `${TOP_DOOR_SET}_side_right_closed`, frameFlip: true }, all).frameFlip).toBe(true)
  })

  it('5: a hidden cell of a set that is not loaded is −1; its other cells keep their saved piece', () => {
    const room = painted(['########', '########', '#......#', '#......#', '########'])
    const gone = { ...room, walls: room.walls.map((row, y) => row.map((key, x) => (y === 0 && x === 3) || (y === 3 && x === 0) ? 'gone' : key)),
      wallPieces: room.wallPieces.map((row, y) => row.map((piece, x) => y === 0 && x === 3 ? 0 : y === 3 && x === 0 ? 2 : piece)) }
    const { pieces } = topRoomWallPieces(gone, sets)
    expect(pieces[0][3]).toBe(-1)
    expect(pieces[3][0]).toBe(2)
  })
})
