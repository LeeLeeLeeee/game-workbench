import { expect, it } from 'vitest'
import { readMapOutput, writeMapOutput, type MapSettings, type MapV2 } from '../../src/shared/maker/map'
import { readExitFrameFields } from '../../src/shared/maker/prop'
import { quarterBoxAtlas, quarterBoxFrame, quarterBoxWallPieces, quarterViewCell, quarterViewSize, type QuarterTurn } from '../../src/shared/maker/quarterBoxWalls'
import { roomCellFoot, roomPropFoot, roomWallSprites, type RoomPlacement } from '../../src/shared/maker/room'
import { canTurnRoom, turnedRoom, turnRoomPixel, unturnRoomPixel } from '../../src/shared/maker/roomTurn'
import { roomImage } from '../../src/shared/maker/roomGround'
import {
  paintRoomWalls, quarterExitFrameNote, quarterRoomWallPieces, reframeExits, refreshRoomWalls, resolveRoomWalls, roomWallOverrides,
  roomWallStatus, surroundRoom, type RoomWallSet
} from '../../src/shared/maker/roomWalls'
import { BOX_WALL_SET, boxRoomFixture } from '../fixtures/box-wall'
import { cases, wall } from '../fixtures/quarter-box-wall.json'

const T = wall.tileSize, H = wall.highHeight, F = wall.lowHeight, n = wall.variants.count

/** A loaded W96 set whose every picture is 1×1 and tells its row and column apart (red = column, green = row). */
function quarterSet(): RoomWallSet {
  const picture = (col: number, row: number) => {
    const image = roomImage(T, H + T / 2)
    image.data.set([col + 1, row + 1, 0, 255])
    return image
  }
  const variants = Array.from({ length: 2 * n }, (_, row) => Object.fromEntries(wall.pieces.map(({ index }) => [index, picture(index, row)])))
  const shades = Object.fromEntries(wall.shade.pieces.map(({ index }) => [index, roomImage(T, T / 2)]))
  return { box: { variants, shades }, height: H, lowHeight: F, masks: {}, fallback: -1, high: variants[0], low: {} }
}
const sets = { [BOX_WALL_SET]: quarterSet() }

function quarterRoom([w, h]: [number, number]): RoomPlacement {
  const base = writeMapOutput({
    version: 1, size: [w, h], tileSize: T, view: 'quarter', props: [], missingTilesets: [], junctions: 0,
    terrain: Array.from({ length: h }, () => Array.from({ length: w }, () => 'floor')),
    terrains: [{ id: 'floor', name: 'floor', color: '#000000' }], preview: { size: [1, 1], origin: [0, 0] }
  }, {})
  return { ...base, wallSets: [] } as RoomPlacement
}

/** The fixture room drawn through the editor: walls painted, exits placed, then the walls resolved. */
function paintedRoom(rows: readonly string[]) {
  const { size } = boxRoomFixture(rows)
  const empty = quarterRoom(size)
  const at = (x: number, y: number) => rows[y]?.[x] ?? ' '
  const cells = rows.flatMap((row, y) => [...row].flatMap((char, x) => char === '#' ? [[x, y] as [number, number]] : []))
  const exits: MapV2['exits'] = rows.flatMap((row, y) => [...row].flatMap((char, x) =>
    char === 'D' ? [{ id: `exit-${x}-${y}`, cell: [x, y] as [number, number] }] : []))
  const painted = paintRoomWalls(empty, cells, BOX_WALL_SET, sets)
  return { room: resolveRoomWalls({ ...painted, exits }, sets, empty), at }
}

for (const { name, rows, picks } of cases) {
  it(`draws ${name} in the editor as the common table says, in every turn`, () => {
    const { room } = paintedRoom(rows)
    const { grid } = boxRoomFixture(rows)
    const expected = quarterBoxWallPieces(grid, { [BOX_WALL_SET]: { shape: 'box', shade: true } }, 0)
    expect(room.wallSets).toEqual([{ name: BOX_WALL_SET, shape: 'box', height: H, lowHeight: F }])
    expect(room.wallPieces).toEqual(expected.pieces)
    expect(room.wallShades ?? []).toEqual(expected.shades)
    expect(readMapOutput(room, { size: room.size, tileSize: T, view: 'quarter', tilesets: [], props: [], description: '' } as MapSettings)).not.toBeNull()
    for (const pick of picks) {
      const r = pick.r as QuarterTurn
      const view = quarterRoomWallPieces(room, sets, r)
      expect(view.unfit).toEqual(pick.unfit)
      expect(view.unclosed).toEqual(pick.unclosed)
      expect(roomWallStatus(room, sets, r)).toMatchObject({ unfit: pick.unfit, unclosed: pick.unclosed, fallbacks: [] })
    }
    // A pass that rebuilds the set heights keeps every piece and no manual choice.
    expect(refreshRoomWalls(room, sets)).toMatchObject({ wallPieces: room.wallPieces, wallPieceOverrides: [] })
    expect(roomWallOverrides(room, sets)).toEqual([])
  })
}

it('surrounds a room with one high set on all four sides and refuses the low brush of a W96 set', () => {
  const room = surroundRoom(quarterRoom([5, 4]), BOX_WALL_SET, sets)
  expect(room.walls.flat().filter(Boolean).every((key) => key === BOX_WALL_SET)).toBe(true)
  expect(room.walls.flat().filter(Boolean)).toHaveLength(14)
  expect(paintRoomWalls(room, [[2, 2]], `${BOX_WALL_SET}:low`, sets)).toBe(room)
})

it('draws the whole room from the bank of its front wall height, with shades under it', () => {
  const { room } = paintedRoom(cases[0].rows)
  for (const lowFrontWalls of [false, true]) {
    const sprites = roomWallSprites({ ...room, lowFrontWalls }, sets)
    const walls = sprites.filter((sprite) => sprite.layer === 0)
    expect(sprites.filter((sprite) => sprite.layer === -3)).toHaveLength(room.wallShades!.length)
    for (const sprite of walls) {
      const [x, y] = [sprite.index % room.size[0], Math.floor(sprite.index / room.size[0])]
      const [col, row] = quarterBoxAtlas(room.wallPieces[y][x], [x, y], n, lowFrontWalls)
      expect([...sprite.prop.image.data.subarray(0, 2)]).toEqual([col + 1, row + 1])
    }
  }
})

it('reads exitWallHeight only as high or low on a door frame without a floor layer', () => {
  const door = { exitFrame: true, exitSide: 'up', exitState: 'closed', exitSet: 'oak' }
  expect(readExitFrameFields({ ...door, exitWallHeight: 'low' })).toEqual({ exitSide: 'up', exitState: 'closed', exitSet: 'oak', exitWallHeight: 'low' })
  expect(readExitFrameFields(door)).toEqual({ exitSide: 'up', exitState: 'closed', exitSet: 'oak' })
  expect(readExitFrameFields({ ...door, exitWallHeight: 'mid' })).toBeNull()
  expect(readExitFrameFields({ ...door, exitWallHeight: 'high', exitLayer: 'floor' })).toBeNull()
})

it('frames a W96 door by its side and the room height, and keeps the frame when no picture fits', () => {
  const frames = Object.fromEntries((['up', 'side-right', 'down', 'side'] as const).flatMap((side) => (['high', 'low'] as const)
    .flatMap((height) => (['closed', 'open', 'locked'] as const).map((state) =>
      [`${side}-${height}-${state}`, { exitSet: 'oak', exitSide: side, exitState: state, exitWallHeight: height }]))))
  const { room: closed } = paintedRoom(cases[0].rows)
  const placed = reframeExits(closed, { ...closed, exits: [] }, frames, sets)
  const byCell = (room: RoomPlacement) => Object.fromEntries(room.exits.map(({ cell, frame }) => [cell.join(), frame]))
  // rect: doors at the top (N), left (W), right (E) and bottom (S).
  expect(byCell(placed)).toEqual({ '7,0': 'up-high-closed', '0,4': 'side-high-closed', '14,4': 'side-right-high-closed', '7,8': 'down-high-closed' })
  expect(placed.exits[0]).toMatchObject({ openFrame: 'up-high-open', lockedFrame: 'up-high-locked' })
  const low = reframeExits({ ...placed, lowFrontWalls: true }, placed, frames, sets)
  expect(byCell(low)).toEqual({ '7,0': 'up-high-closed', '0,4': 'side-high-closed', '14,4': 'side-right-low-closed', '7,8': 'down-low-closed' })
  expect(reframeExits(placed, low, frames, sets)).toEqual(placed)
  const highOnly = Object.fromEntries(Object.entries(frames).filter(([name]) => name.includes('-high-')))
  const kept = reframeExits({ ...placed, lowFrontWalls: true }, placed, highOnly, sets)
  expect(kept.exits).toEqual(placed.exits)
  const east = kept.exits.find(({ cell }) => cell[0] === 14)!
  expect(quarterExitFrameNote(kept, east, highOnly, sets)).toBe('맞는 문틀 없음 · 직접 고르기')
  const locked = { ...low.exits.find(({ cell }) => cell[1] === 8)!, opens: 'key' as const }
  const noLocked = Object.fromEntries(Object.entries(frames).filter(([name]) => !name.endsWith('locked')))
  expect(quarterExitFrameNote(low, { ...locked, lockedFrame: locked.frame }, noLocked, sets)).toBe('잠김 그림 없음')
})

it('turns board points with their cells and back again', () => {
  const room = { view: 'quarter' as const, size: [5, 3] as [number, number], tileSize: 32 }
  for (const r of [0, 1, 2, 3] as const) {
    const view = { ...room, size: quarterViewSize(room.size, r) }
    for (const cell of [[0, 0], [4, 2], [2, 1]] as [number, number][]) {
      expect(turnRoomPixel(room, roomCellFoot(room, cell), r)).toEqual(roomCellFoot(view, quarterViewCell(cell, room.size, r)))
    }
    expect(unturnRoomPixel(room, turnRoomPixel(room, [37, 21], r), r).map((n) => Math.round(n * 1e6) / 1e6)).toEqual([37, 21])
  }
})

it('turns a W96 room with its walls, shades, door frames and placements, and only such a room', () => {
  const frames = Object.fromEntries((['up', 'side-right', 'down', 'side'] as const).flatMap((side) => (['high', 'low'] as const)
    .map((height) => [`${side}-${height}`, { exitSet: 'oak', exitSide: side, exitState: 'closed' as const, exitWallHeight: height, footprint: [1, 1] as [number, number] }])))
  const crate = { footprint: [2, 1] as [number, number] }
  const { room: closed } = paintedRoom(cases[0].rows)
  const room = { ...reframeExits(closed, { ...closed, exits: [] }, frames, sets), lowFrontWalls: true,
    props: [{ name: 'crate', x: 3, y: 2 }], actors: [{ asset: 'hero', at: roomCellFoot(closed, [4, 5]), scale: 1, tag: 'player', order: 0 }] }
  expect(canTurnRoom(room, sets)).toBe(true)
  expect(canTurnRoom({ ...room, walls: room.walls.map((row, y) => y ? row : [ 'old:low', ...row.slice(1)]) }, sets)).toBe(false)
  expect(turnedRoom(room, 0, sets, frames)).toBe(room)
  const { grid } = boxRoomFixture(cases[0].rows)
  for (const r of [1, 2, 3] as const) {
    const view = turnedRoom(room, r, sets, { ...frames, crate })
    const expected = quarterBoxWallPieces(grid, { [BOX_WALL_SET]: { shape: 'box', shade: true } }, r)
    expect(view.size).toEqual(expected.size)
    expect(view.wallPieces).toEqual(expected.pieces)
    expect(view.wallShades).toEqual(expected.shades)
    expect(view.actors[0].at).toEqual(roomCellFoot(view, quarterViewCell([4, 5], room.size, r)))
    const top = view.exits.find(({ id }) => id === 'exit-7-0')!
    const want = quarterBoxFrame('top', r, true)
    expect(top.frame).toBe(`${want.side}-${want.height}`)
    // The crate stands on the bottom corner of its two cells, wherever they are now.
    const [a, b] = [quarterViewCell([3, 2], room.size, r), quarterViewCell([4, 2], room.size, r)]
    const [u, v] = [Math.max(a[0], b[0]) + 1, Math.max(a[1], b[1]) + 1]
    const prop = view.props[0]
    const foot = roomPropFoot(view, [prop.x, prop.y], crate.footprint)
    expect([foot[0] + (prop.offset?.[0] ?? 0), foot[1] + (prop.offset?.[1] ?? 0)]).toEqual([(u - v + view.size[1]) * T / 2, (u + v) * T / 4])
  }
})
