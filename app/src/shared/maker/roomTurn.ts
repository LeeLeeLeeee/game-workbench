import { placedFootprint } from './propFootprint'
import type { RoomGoal } from './map'
import type { Point } from './projection'
import { quarterViewCell, quarterViewSize, quarterMapCell, type QuarterTurn } from './quarterBoxWalls'
import { roomPropFoot, type RoomPlacement, type RoomPropImage } from './room'
import { exitFrameSet, quarterBoxExitFrames, quarterBoxNames, quarterExitChoice, quarterRoomWallPieces, topWallGrid, type RoomWallSets } from './roomWalls'
import { topWallRoom } from './topWalls'

/**
 * W96 「돌려 보기」: the room editor shows a quarter room turned by 90° steps. The turn is a view setting, never saved.
 * Only rooms whose walls are all W96 box sets turn: older quarter pieces have no rule for another side (export-bundle-spec.md
 * 「돌려 보기와 방 데이터」).
 */
export function canTurnRoom(room: Pick<RoomPlacement, 'view' | 'walls' | 'wallSets'>, sets: RoomWallSets): boolean {
  if (room.view !== 'quarter') return false
  const names = quarterBoxNames(room, sets)
  const keys = room.walls.flat().filter((key): key is string => key !== null)
  return keys.length > 0 && keys.every((key) => names.has(key))
}

/** Clockwise turns after `r` more: (r + by) mod 4. */
export const addTurn = (r: QuarterTurn, by: number): QuarterTurn => (((r + by) % 4 + 4) % 4) as QuarterTurn

/**
 * A point of the quarter board (map pixels) after `r` clockwise turns of the room of `size`. The board keeps its pixel
 * size, as (w + h) does not change. Grid point (a, b) sits at ((a − b + R)·T/2, (a + b)·T/4) for R rows.
 */
export function turnRoomPixel({ size, tileSize }: { size: readonly [number, number]; tileSize: number }, [px, py]: Point, r: QuarterTurn): Point {
  const [w, h] = size
  const a = px / tileSize - h / 2 + 2 * py / tileSize
  const b = 2 * py / tileSize - px / tileSize + h / 2
  const [u, v] = r === 0 ? [a, b] : r === 1 ? [h - b, a] : r === 2 ? [w - a, h - b] : [b, w - a]
  const rows = quarterViewSize(size, r)[1]
  return [(u - v + rows) * tileSize / 2, (u + v) * tileSize / 4]
}

/** From a turned board back to the saved room: `size` is the saved room's. */
export function unturnRoomPixel(room: { size: readonly [number, number]; tileSize: number }, at: Point, r: QuarterTurn): Point {
  return turnRoomPixel({ ...room, size: quarterViewSize(room.size, r) }, at, addTurn(0, -r))
}

const rounded = ([x, y]: Point): Point => [Math.round(x), Math.round(y)]

/** A grid point of a quarter room of `rows` rows, in pixels: ((a − b + rows)·T/2, (a + b)·T/4). */
const gridPixel = (tileSize: number, rows: number, [a, b]: Point): Point => [(a - b + rows) * tileSize / 2, (a + b) * tileSize / 4]

/**
 * Review 2: where a prop dragged on the turned board lands in the saved room. `turnedRoom` stands a prop's foot on the
 * bottom corner of its turned footprint; that corner is the saved footprint's corner (x + cols, y + rows) at r = 0,
 * (x + cols, y) at 1, (x, y) at 2 and (x, y + rows) at 3. `foot` is the shown foot (turned pixels); the result is the
 * saved top-left cell, or null outside the room, and the saved foot with the same offset from the corner.
 */
export function unturnPropFoot(room: RoomPlacement, foot: Point, r: QuarterTurn, [cols, rows]: Point): { cell: Point; foot: Point } | null {
  const [px, py] = unturnRoomPixel(room, foot, r)
  const t = room.tileSize, h = room.size[1]
  const corner = rounded([px / t - h / 2 + 2 * py / t, 2 * py / t - px / t + h / 2])
  const cell: Point = [corner[0] - (r < 2 ? cols : 0), corner[1] - (r === 0 || r === 3 ? rows : 0)]
  if (cell[0] < 0 || cell[1] < 0 || cell[0] + cols > room.size[0] || cell[1] + rows > room.size[1]) return null
  const [tx, ty] = turnRoomPixel(room, gridPixel(t, h, corner), r)
  const [fx, fy] = roomPropFoot(room, cell, [cols, rows])
  return { cell, foot: [fx + foot[0] - tx, fy + foot[1] - ty] }
}

/** A rectangle of cells after each of its corners went through `cell`. */
function turnedArea([x, y, width, height]: RoomGoal['area'], cell: (at: Point) => Point): RoomGoal['area'] {
  const [a, b] = [cell([x, y]), cell([x + width - 1, y + height - 1])]
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]) + 1, Math.abs(a[1] - b[1]) + 1]
}

/** The parts of a turned room that do not follow its placements: grids and wall pieces. */
export type TurnedGround = Pick<RoomPlacement, 'size' | 'walls' | 'wallPieces' | 'terrain' | 'pass' | 'passEdits'>

export function turnedGround(room: RoomPlacement, r: QuarterTurn, sets: RoomWallSets): TurnedGround {
  const size = quarterViewSize(room.size, r)
  const [w, h] = size
  const turnGrid = <T>(grid: readonly (readonly T[])[]): T[][] => Array.from({ length: h }, (_, v) => Array.from({ length: w }, (_, u) => {
    const [x, y] = quarterMapCell([u, v], room.size, r)
    return grid[y][x]
  }))
  const { pieces } = quarterRoomWallPieces(room, sets, r)
  return {
    size, walls: turnGrid(room.walls), wallPieces: pieces, terrain: turnGrid(room.terrain),
    pass: turnGrid(room.pass.map((row) => [...row])).map((row) => row.join('')),
    passEdits: room.passEdits.map((edit) => {
      const [x, y] = quarterViewCell([edit.x, edit.y], room.size, r)
      return { ...edit, x, y }
    })
  }
}

/**
 * The room as the editor draws it after `r` turns: every grid turned, wall pieces chosen again on the turned grid
 * (`quarterRoomWallPieces`), door frames of W96 walls picked for the side they now face, and placements moved with
 * their feet. Pictures keep their own facing; a prop's offset is kept and its foot follows its footprint's bottom
 * corner. Board pictures (`pictures`) have no turned form and are left out. Pass a room without heights.
 */
export function turnedRoom(room: RoomPlacement, r: QuarterTurn, sets: RoomWallSets,
  props: Readonly<Record<string, Pick<RoomPropImage, 'footprint' | 'exitSide' | 'exitState' | 'exitSet' | 'exitWallHeight'>>>,
  ground: TurnedGround = turnedGround(room, r, sets)): RoomPlacement {
  if (r === 0 || room.view !== 'quarter') return room
  const { size } = ground
  const h = size[1]
  const cell = (at: Point): Point => quarterViewCell(at, room.size, r)
  const { pictures: _pictures, ...rest } = room
  const view: RoomPlacement = {
    ...rest, ...ground,
    ...(room.terrainDetailEdits && { terrainDetailEdits: {
      hidden: room.terrainDetailEdits.hidden?.map(entry => ({ ...entry, at: cell(entry.at) })),
      pinned: room.terrainDetailEdits.pinned?.map(entry => ({ ...entry, at: cell(entry.at) }))
    } }),
    exits: room.exits.map((exit) => ({ ...exit, cell: cell(exit.cell) })),
    actors: room.actors.map((actor) => ({ ...actor, at: rounded(turnRoomPixel(room, actor.at, r)) })),
    ...(room.rest && { rest: rounded(turnRoomPixel(room, room.rest, r)) }),
    ...(room.items && { items: room.items.map((item) => ({ ...item, at: rounded(turnRoomPixel(room, item.at, r)) })) }),
    ...(room.effects && { effects: room.effects.map((effect) => ({ ...effect, at: rounded(turnRoomPixel(room, effect.at, r)) })) }),
    ...(room.goal && { goal: { ...room.goal, area: turnedArea(room.goal.area, cell) } }),
    props: room.props.map((prop) => {
      const original = Object.hasOwn(props, prop.name) ? props[prop.name].footprint : undefined
      const [cols, rows] = placedFootprint(prop, original)
      const shown = prop.swapFootprint && r % 2 ? { ...prop, swapFootprint: undefined } : prop
      const corners = [cell([prop.x, prop.y]), cell([prop.x + cols - 1, prop.y + rows - 1])]
      const [x, y]: Point = [Math.min(corners[0][0], corners[1][0]), Math.min(corners[0][1], corners[1][1])]
      // The footprint's bottom corner on the turned board, where the picture stands.
      const [a, b] = [Math.max(...corners.map(([u]) => u)) + 1, Math.max(...corners.map(([, v]) => v)) + 1]
      const [tx, ty] = gridPixel(room.tileSize, h, [a, b])
      const [px, py] = roomPropFoot({ ...room, size }, [x, y], placedFootprint(shown, original))
      const [ox, oy] = prop.offset ?? [0, 0]
      const offset: Point = [Math.round(tx - px + ox), Math.round(ty - py + oy)]
      return { ...shown, x, y, ...(offset[0] || offset[1] || prop.offset ? { offset } : {}) }
    })
  }
  const names = quarterBoxNames(room, sets)
  const at = topWallRoom(topWallGrid(view))
  return {
    ...view, exits: view.exits.map((exit) => {
      const box = quarterExitChoice(view, at, exit.cell, names)
      const set = box && exitFrameSet(props, exit.frame)
      const frames = set ? quarterBoxExitFrames(props, set, box.choice) : null
      if (!frames) return exit
      const { frame: _frame, openFrame: _open, lockedFrame: _locked, frameFlip: _flip, ...kept } = exit
      return { ...kept, ...frames }
    })
  }
}
