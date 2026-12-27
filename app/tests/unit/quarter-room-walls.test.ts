import { expect, it } from 'vitest'
import { quarterBoxPositions, readMapOutput, writeMapOutput, type MapSettings, type MapV2 } from '../../src/shared/maker/map'
import { readExitFrameFields } from '../../src/shared/maker/prop'
import { quarterBoxAtlas, quarterBoxFrame, quarterBoxWallPieces, quarterViewCell, quarterViewSize, type QuarterTurn } from '../../src/shared/maker/quarterBoxWalls'
import { roomCellFoot, roomPropFoot, roomSprites, roomWallSprites, type RoomPlacement } from '../../src/shared/maker/room'
import { canTurnRoom, turnedGround, turnedRoom, turnRoomPixel, unturnPropFoot, unturnRoomPixel } from '../../src/shared/maker/roomTurn'
import { roomImage } from '../../src/shared/maker/roomGround'
import {
  paintRoomWalls, pickClosedFrame, quarterExitChoice, quarterExitFrameNote, quarterRoomWallPieces, reframeExits, refreshRoomWalls, resolveRoomWalls, roomWallOverrides,
  roomWallStatus, surroundRoom, type RoomWallSet
} from '../../src/shared/maker/roomWalls'
import { BOX_WALL_SET, boxRoomFixture } from '../fixtures/box-wall'
import { cases, positions, wall } from '../fixtures/quarter-box-wall.json'
import { topWallGrid } from '../../src/shared/maker/roomWalls'
import { topWallRoom } from '../../src/shared/maker/topWalls'

const T = wall.tileSize, H = wall.highHeight, F = wall.lowHeight, n = wall.variants.count

/** A loaded W96 set whose every picture is 1×1 and tells its row and column apart (red = column, green = row). */
function quarterSet(): RoomWallSet {
  const picture = (col: number, row: number) => {
    const image = roomImage(T, H + T / 2)
    image.data.set([col + 1, row + 1, 0, 255])
    return image
  }
  const variants = Array.from({ length: 2 * n }, (_, row) => Object.fromEntries(wall.pieces.map(({ index }) => [index, picture(index, row)])))
  return { box: { variants }, height: H, lowHeight: F, masks: {}, fallback: -1, high: variants[0], low: {} }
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
    const expected = quarterBoxWallPieces(grid, { [BOX_WALL_SET]: { shape: 'box' } }, 0)
    expect(room.wallSets).toEqual([{ name: BOX_WALL_SET, shape: 'box', height: H, lowHeight: F }])
    expect(room.wallPieces).toEqual(expected.pieces)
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

it('draws the whole room from the bank of its front wall height', () => {
  const { room } = paintedRoom(cases[0].rows)
  for (const lowFrontWalls of [false, true]) {
    const sprites = roomWallSprites({ ...room, lowFrontWalls }, sets)
    const walls = sprites.filter((sprite) => sprite.layer === 0)
    expect(sprites.filter((sprite) => sprite.layer === -3)).toHaveLength(0)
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

it('turns a W96 room with its walls, door frames and placements, and only such a room', () => {
  const frames = Object.fromEntries((['up', 'side-right', 'down', 'side'] as const).flatMap((side) => (['high', 'low'] as const)
    .map((height) => [`${side}-${height}`, { exitSet: 'oak', exitSide: side, exitState: 'closed' as const, exitWallHeight: height, footprint: [1, 1] as [number, number] }])))
  const crate = { footprint: [2, 1] as [number, number] }
  const { room: closed } = paintedRoom(cases[0].rows)
  const room = { ...reframeExits(closed, { ...closed, exits: [] }, frames, sets), lowFrontWalls: true,
    props: [{ name: 'crate', x: 3, y: 2 }], actors: [{ asset: 'hero', at: roomCellFoot(closed, [4, 5]), scale: 1, tag: 'player', order: 0 }], rest: roomCellFoot(closed, [4, 5]) }
  expect(canTurnRoom(room, sets)).toBe(true)
  expect(canTurnRoom({ ...room, walls: room.walls.map((row, y) => y ? row : [ 'old:low', ...row.slice(1)]) }, sets)).toBe(false)
  expect(turnedRoom(room, 0, sets, frames)).toBe(room)
  const { grid } = boxRoomFixture(cases[0].rows)
  for (const r of [1, 2, 3] as const) {
    const view = turnedRoom(room, r, sets, { ...frames, crate })
    const expected = quarterBoxWallPieces(grid, { [BOX_WALL_SET]: { shape: 'box' } }, r)
    expect(view.size).toEqual(expected.size)
    expect(view.rest).toEqual(view.actors[0].at)
    expect(view.wallPieces).toEqual(expected.pieces)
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

const doors = Object.fromEntries((['up', 'side-right', 'down', 'side'] as const).flatMap((side) => (['high', 'low'] as const)
  .flatMap((height) => (['closed', 'open', 'locked'] as const).map((state) =>
    [`${side}-${height}-${state}`, { exitSet: 'oak', exitSide: side, exitState: state, exitWallHeight: height, footprint: [1, 1] as [number, number] }]))))

it('review 2: a prop dragged on the turned board lands on the saved cells its foot shows', () => {
  const room = { ...quarterRoom([8, 10]), props: [] }
  for (const footprint of [[1, 1], [2, 1], [1, 2], [3, 2]] as [number, number][]) {
    for (const r of [1, 2, 3] as const) for (let y = 0; y + footprint[1] <= 10; y++) for (let x = 0; x + footprint[0] <= 8; x++) {
      const offset: [number, number] = [3, -2]
      const view = turnedRoom({ ...room, props: [{ name: 'box', x, y, offset }] }, r, sets, { box: { footprint } })
      const [prop] = view.props
      const [fx, fy] = roomPropFoot(view, [prop.x, prop.y], footprint)
      const hit = unturnPropFoot(room, [fx + prop.offset![0], fy + prop.offset![1]], r, footprint)!
      expect(hit.cell).toEqual([x, y])
      const saved = roomPropFoot(room, [x, y], footprint)
      expect(hit.foot.map((n, i) => Math.round(n - saved[i]))).toEqual(offset)
    }
  }
  // The review's case: 8×10 turned once, a 1×1 prop dropped on the corner the board shows for [4, 3].
  const view = turnedRoom({ ...room, props: [{ name: 'box', x: 4, y: 3 }] }, 1, sets, { box: { footprint: [1, 1] } })
  const [prop] = view.props
  const [fx, fy] = roomPropFoot(view, [prop.x, prop.y], [1, 1])
  expect(unturnPropFoot(room, [fx + (prop.offset?.[0] ?? 0), fy + (prop.offset?.[1] ?? 0)], 1, [1, 1])?.cell).toEqual([4, 3])
  expect(unturnPropFoot(room, [-500, -500], 1, [1, 1])).toBeNull()
})

it('review 5: a W96 frame never keeps a flip, an old frame does', () => {
  const { room: closed } = paintedRoom(cases[0].rows)
  const placed = reframeExits(closed, { ...closed, exits: [] }, doors, sets)
  const bottom = placed.exits.find(({ cell }) => cell[1] === 8)!
  expect(pickClosedFrame(placed, { ...bottom, frameFlip: true }, doors).frameFlip).toBeUndefined()
  const old = { ...doors, 'down-old': { exitSet: 'oak', exitSide: 'down' as const, exitState: 'closed' as const, footprint: [1, 1] as [number, number] } }
  // An old frame flips on the east wall (export-bundle-spec.md: 「서·동은 좌우로 뒤집습니다」).
  const east = placed.exits.find(({ cell }) => cell[0] === 14)!
  expect(pickClosedFrame(placed, { ...east, frame: 'down-old', frameFlip: true }, old).frameFlip).toBe(true)
  expect(pickClosedFrame(placed, { ...east, frameFlip: true }, doors).frameFlip).toBeUndefined()
})

it('review 6: a W96 frame shares the wall top-left of the common table, whatever its anchor', () => {
  for (const { tileSize, rows, u, v, expected } of positions) {
    const room = { ...quarterRoom([rows, rows]), tileSize, exits: [{ id: 'a', cell: [u, v] as [number, number], frame: 'door' }] }
    expect(quarterBoxPositions(room, u, v)).toEqual(expected)
    for (const anchor of [[tileSize / 2, tileSize * 7 / 4], [tileSize / 2, tileSize * 7 / 4 + 0.5], [Math.floor(tileSize / 2), Math.ceil(tileSize * 7 / 4)]] as [number, number][]) {
      const door = { image: roomImage(tileSize, tileSize * 2), footprint: [1, 1] as [number, number], anchor, exitFrame: true, exitSet: 'oak',
        exitSide: 'up' as const, exitState: 'closed' as const, exitWallHeight: 'high' as const }
      const [frame] = roomSprites(room, { door })
      expect([frame.x, frame.y]).toEqual(expected.frame)
    }
  }
})

it('review 8: a turned room drawn with its turned ground is the same room', () => {
  const { room } = paintedRoom(cases[1].rows)
  for (const r of [1, 2, 3] as const) {
    const ground = turnedGround(room, r, sets)
    const moved = { ...room, props: [{ name: 'box', x: 2, y: 2 }] }
    expect(turnedRoom(moved, r, sets, { box: { footprint: [1, 1] } }, ground)).toEqual(turnedRoom(moved, r, sets, { box: { footprint: [1, 1] } }))
  }
})

it('review 9: a W96 door says every note that applies, with or without a fitting frame', () => {
  const lowOnly = Object.fromEntries(Object.entries(doors).filter(([name]) => name.includes('-low-')))
  let found = 0
  for (const { rows } of cases) {
    const { room: painted } = paintedRoom(rows)
    const room = { ...painted, lowFrontWalls: true }
    const at = topWallRoom(topWallGrid(room))
    room.walls.forEach((row, y) => row.forEach((key, x) => {
      const box = key && quarterExitChoice(room, at, [x, y], new Set([BOX_WALL_SET]))
      if (!box || !box.mixed) return
      found++
      // A mixed corner takes a high frame; with only low ones the door says both.
      const note = quarterExitFrameNote(room, { id: 'm', cell: [x, y], frame: 'down-low-closed' }, lowOnly, sets)
      expect(note).toContain('맞는 문틀 없음 · 직접 고르기')
      expect(note).toContain('높이 이음 없는 문')
    }))
  }
  expect(found).toBeGreaterThan(0)
  const { room } = paintedRoom(cases[0].rows)
  const plain = { plain: { exitSide: 'down' as const } }
  expect(quarterExitFrameNote(room, { id: 'k', cell: [7, 8], frame: 'plain', opens: 'key' }, plain, sets)).toBe('잠김 그림 없음')
})

it('review 10: the wall status line counts W96 walls that meet a wall of another set', () => {
  const { room } = paintedRoom(cases[0].rows)
  expect(roomWallStatus(room, sets).mixed).toEqual([])
  const walls = room.walls.map((row, y) => row.map((key, x) => x === 3 && y === 0 ? 'old' : key))
  expect(roomWallStatus({ ...room, walls }, sets).mixed).toEqual([[2, 0], [4, 0]])
  const low = room.walls.map((row, y) => row.map((key, x) => x === 3 && y === 0 ? `${BOX_WALL_SET}:low` : key))
  expect(roomWallStatus({ ...room, walls: low }, sets).mixed).toEqual([[2, 0], [4, 0]])
})

it('sorts against all four blocked edges and corners without moving the picture', () => {
  type Pair = [number, number]
  const hero = { image: roomImage(32, 48), anchor: [16, 48] as Pair, file: 'hero.png', visibleBounds: null }
  for (const footprint of [[1, 1], [2, 2], [3, 1], [1, 3]] as Pair[]) {
    const [w, h] = footprint
    const room = quarterRoom([8, 8])
    room.props = [{ x: 2, y: 2, name: 'well', offset: [1, 3], order: 1 }]
    for (let y = 2; y < 2 + h; y++) room.pass[y] = '..' + '#'.repeat(w) + '.'.repeat(6 - w)
    const props = { well: { ...hero, footprint } }
    const [x, y] = roomPropFoot(room, [2, 2], footprint)
    const project = (u: number, v: number): Pair => [(8 + u - v) * T / 2, (4 + u + v) * T / 4]
    const check = (u: number, v: number, front: boolean) => {
      const at = project(u, v)
      room.actors = [{ asset: 'hero', at, order: 0, scale: 1, tag: '' }]
      const list = roomSprites(room, props, { hero })
      expect(list[0].kind, [w, h, u, v].join(',')).toBe(front ? 'prop' : 'actor')
      expect(list.find(s => s.kind === 'prop')?.at).toEqual([x + 1, y + 3])
    }
    check(0, 0, false)
    check(0, h, true)
    check(w, 0, true)
    check(w, h, true)
    for (const t of [0.01, 0.1, 0.5, 0.9, 0.99]) {
      check(t * w, 0, false)
      check(0, t * h, false)
      check(t * w, h, true)
      check(w, t * h, true)
    }
    const effect = { asset: 'spark', repeat: true, when: 'always' as const }
    room.effects = [{ ...effect, at: project(w, h), front: false, order: 2 }, { ...effect, at: project(0, 0), front: true, order: 3 }]
    expect(roomSprites(room, props, { hero }, undefined, [], {}, { spark: hero }).map(s => s.kind))
      .toEqual(['effect', 'effect', 'prop', 'actor'])
  }
})

it('keeps a 3×1 in front of the rear wall and walkable neighbour while two feet cross in screen Y', () => {
  type Pair = [number, number]
  const room = quarterRoom([8, 8])
  const pic = { image: roomImage(64, 48), anchor: [32, 48] as Pair, file: 'a.png', visibleBounds: null }
  const props = { long: { ...pic, footprint: [3, 1] as Pair }, short: { ...pic, footprint: [1, 1] as Pair } }
  room.props = [{ name: 'long', x: 2, y: 3 }, { name: 'short', x: 3, y: 2, pass: 'walk' }]
  room.pass[3] = '..###...'
  room.walls[2][4] = BOX_WALL_SET
  room.wallPieces[2][4] = 0
  const walls = roomWallSprites(room, sets)
  const draw = () => roomSprites(room, props, { hero: pic }, undefined, walls)
  const still = draw()
  expect(still.map(s => s.index)).toEqual([1, 20, 0])
  const project = (u: number, v: number): Pair => [(8 + u - v) * T / 2, (u + v) * T / 4]
  room.actors = [[2.2, 4.05], [4.5, 2.95]].map(([u, v], i) => ({ asset: 'hero', at: project(u, v), order: 5 + i, scale: 1, tag: '' }))
  const list = draw()
  expect(list.filter(s => s.kind !== 'actor')).toEqual(still)
  expect(list.filter(s => s.kind === 'actor' || s.order === 0).map(s => s.kind + s.index)).toEqual(['actor1', 'prop0', 'actor0'])
  // Both feet need the same correction. Placement order must not break their Y order.
  room.actors[1] = { ...room.actors[1], at: project(2.5, 4.25), order: 4 }
  expect(draw().filter(s => s.kind === 'actor').map(s => s.index)).toEqual([0, 1])
  Object.assign(room, { version: 3, heightStep: 16, heights: Array(8).fill('11111111'), heightFaces: 'cliff', stairs: [], wallShades: [] })
  room.props = [{ name: 'short', x: 2, y: 2 }]
  props.short.footprint = [2, 2]
  room.actors = [room.actors[0]]
  expect(roomSprites(room, props, { hero: pic }).map(s => s.kind)).toEqual(['prop', 'actor'])
})

it('keeps the nearer of two neighbours in front without crossing a prop', () => {
  const room = quarterRoom([12, 12])
  const pic = { image: roomImage(76, 48), anchor: [38, 48] as [number, number], file: 'a.png', visibleBounds: null }
  const props = { long: { ...pic, footprint: [3, 1] as [number, number] } }
  room.props = [{ name: 'long', x: 5, y: 5 }]
  const draw = (back: [number, number], front: [number, number]) => {
    room.actors = [front, back].map((at, order) => ({ asset: 'hero', at, order, scale: 1, tag: '' }))
    return roomSprites(room, props, { hero: pic }).map(s => s.kind + s.index)
  }
  // The left foot is beyond the tip. Its neighbour is pushed past the prop.
  for (let x = 108; x <= 175; x++) expect(draw([176, 89], [x, 108.5])).toEqual(['prop0', 'actor1', 'actor0'])
  // Exactly on the continuation of the rear edge, beside the right tip.
  expect(draw([187.04, 94.48], [243.04, 102.48])).toEqual(['prop0', 'actor1', 'actor0'])
  // The front person is still behind the prop. Move the other one back instead.
  expect(draw([200, 95], [236, 101])).toEqual(['actor1', 'actor0', 'prop0'])
  // On opposite outer edges the object has priority.
  expect(draw([176, 90], [236, 101])).toEqual(['actor0', 'prop0', 'actor1'])
})
