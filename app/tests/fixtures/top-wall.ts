import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import rules from '../../src/shared/maker/topWallRules.json'
import { TOP_WALL_RAISED, TOP_WALL_REQUIRED, TOP_WALL_ROLES, type ExitSide, type TopWallRole } from '../../src/shared/maker/topWalls'
import { fixturePng } from './png'

/**
 * W93 hand-made top-down wall set and door frames (export-bundle-spec.md 「위에서 본 벽 세트」, 「문틀 소품」) for gw and
 * Godot tests before aixel draws one. Files are keyed by their place in a game (`assets/<name>/...`). Plain colour
 * blocks only: top face, front face, a shadow line, the outside edge, and one dot toward the room's floor.
 */
export const TOP_WALL_SET = 'top_stone'
export const TOP_DOOR_SET = 'top_door'
export const TOP_WALL_TILE = 32
export const TOP_DOOR_STATES = ['closed', 'open', 'locked'] as const
export type TopDoorState = typeof TOP_DOOR_STATES[number]
export const topDoorName = (side: ExitSide, state: TopDoorState) => `${TOP_DOOR_SET}_${side}_${state}`

type Rgb = readonly [number, number, number]
const TOP: Rgb = [150, 150, 160], FRONT: Rgb = [95, 85, 110], SHADOW: Rgb = [40, 32, 52], OUTSIDE: Rgb = [20, 16, 28]
const DOT: Rgb = [240, 200, 60], DOOR: Rgb = [140, 90, 50]
/** Every colour the fixture paints, for tests that check no pixel is mixed. */
export const TOP_WALL_COLOURS: readonly Rgb[] = [TOP, FRONT, SHADOW, OUTSIDE, DOT, DOOR]

/**
 * One atlas column: where the floor is and how much outside shows. Roles in `TOP_WALL_RAISED` show a front face and
 * fill the whole slot; the others are one cell at its bottom and clear above.
 */
interface Column { role: TopWallRole; floor: readonly [number, number]; outside: 'edges' | 'corner' }
const COLUMNS: readonly Column[] = [
  { role: 'top', floor: [0, 1], outside: 'edges' },
  { role: 'bottom', floor: [0, -1], outside: 'edges' },
  { role: 'left', floor: [1, 0], outside: 'edges' },
  { role: 'outer-top-left', floor: [1, 1], outside: 'edges' },
  { role: 'outer-bottom-left', floor: [1, -1], outside: 'edges' },
  { role: 'inner-top-left', floor: [1, 1], outside: 'corner' },
  { role: 'inner-bottom-left', floor: [1, -1], outside: 'corner' }
]
const ATLAS: readonly string[] = COLUMNS.map((column) => column.role)
const column = (role: string) => COLUMNS[ATLAS.indexOf(role)]
const DOOR_COLUMN: Record<Exclude<ExitSide, 'side-right'>, string> = { up: 'top', side: 'left', down: 'bottom' }

type Pixels = Buffer
const put = (data: Pixels, width: number, x: number, y: number, rgb: Rgb | null) =>
  data.set(rgb ? [...rgb, 255] : [0, 0, 0, 0], (y * width + x) * 4)

/** Every coordinate is a whole pixel, for any tile size. */
function paint(data: Pixels, left: number, width: number, size: number, height: number, { role, floor: [fx, fy], outside }: Column) {
  const front = TOP_WALL_RAISED.includes(role)
  const frontTop = Math.floor(size * 3 / 8), edge = 3, corner = Math.floor(size / 4), cellTop = front ? 0 : height - size
  for (let y = cellTop; y < height; y++) {
    for (let x = 0; x < size; x++) {
      let rgb: Rgb = front && y >= frontTop ? (y === height - 1 ? SHADOW : FRONT) : TOP
      const awayX = fx === 1 ? x : fx === -1 ? size - 1 - x : size
      const awayY = fy === 1 ? y - cellTop : fy === -1 ? height - 1 - y : height
      if (outside === 'edges' ? awayX < edge || awayY < edge : awayX < corner && awayY < corner) rgb = OUTSIDE
      put(data, width, left + x, y, rgb)
    }
  }
  const dotX = Math.floor(size / 2 + fx * size / 4) - 2, dotY = Math.floor((cellTop + height) / 2 + fy * (height - cellTop) / 4) - 2
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) put(data, width, left + dotX + x, dotY + y, DOT)
}

/** `top_stone` with the 12 required pieces from 7 columns (right-hand ones flipped) and no T or cross piece. */
export function topWallSetFiles(frontHeight = 1, size = TOP_WALL_TILE): Record<string, Buffer> {
  const height = size * frontHeight
  const mirrors: Record<string, string> = rules.mirrors
  const pieces = TOP_WALL_ROLES.slice(0, TOP_WALL_REQUIRED).map((role, index) => {
    const source = mirrors[role] ?? role
    return { index, role, atlas: [ATLAS.indexOf(source), 0], flipX: source !== role }
  })
  const width = ATLAS.length * size
  const json = { version: 2, view: 'top-down', tileSize: size, frontHeight, file: 'walls.png', columns: ATLAS.length, pieces, fallback: 0 }
  const png = fixturePng(width, height, (data) => COLUMNS.forEach((piece, i) => paint(data, i * size, width, size, height, piece)))
  const dir = `assets/${TOP_WALL_SET}`
  return { [`${dir}/wall.json`]: Buffer.from(JSON.stringify(json, null, 2) + '\n'), [`${dir}/walls.png`]: png }
}

/**
 * One door frame prop per side and state: the side's wall piece with a door. Open cuts the door out so the floor shows;
 * locked adds a dark lock. The anchor is the cell's bottom centre (exit `framePosition: "cell"`).
 */
export function topDoorFiles(frontHeight = 1, size = TOP_WALL_TILE): Record<string, Buffer> {
  const height = size * frontHeight
  const files: Record<string, Buffer> = {}
  for (const side of ['up', 'side', 'down'] as const) {
    for (const state of TOP_DOOR_STATES) {
      const name = topDoorName(side, state)
      const wall = column(DOOR_COLUMN[side])
      const front = TOP_WALL_RAISED.includes(wall.role), quarter = Math.floor(size / 4), middleX = Math.floor(size / 2)
      const top = front ? Math.floor(size * 3 / 8) : height - size + quarter, bottom = height - (front ? 1 : quarter)
      files[`assets/${name}/${name}.png`] = fixturePng(size, height, (data) => {
        paint(data, 0, size, size, height, wall)
        for (let y = top; y < bottom; y++) for (let x = quarter; x < size - quarter; x++) put(data, size, x, y, state === 'open' ? null : DOOR)
        if (state !== 'locked') return
        const middle = Math.floor((top + bottom) / 2)
        for (let y = middle - 3; y < middle + 3; y++) for (let x = middleX - 3; x < middleX + 3; x++) put(data, size, x, y, SHADOW)
      })
      const prop = {
        footprint: [1, 1], tileSize: size, anchor: [middleX, height], collision: { x: 0, y: height - size, width: size, height: size },
        exitFrame: true, exitSide: side, exitState: state, exitSet: TOP_DOOR_SET
      }
      files[`assets/${name}/prop.json`] = Buffer.from(JSON.stringify(prop, null, 2) + '\n')
    }
  }
  return files
}

export const topWallFixture = (frontHeight = 1, size = TOP_WALL_TILE) => ({ ...topWallSetFiles(frontHeight, size), ...topDoorFiles(frontHeight, size) })

/** Writes the fixture into a game (or temporary Godot project) folder. */
export function writeTopWallFixture(game: string, frontHeight = 1) {
  for (const [path, bytes] of Object.entries(topWallFixture(frontHeight))) {
    mkdirSync(dirname(join(game, path)), { recursive: true })
    writeFileSync(join(game, path), bytes)
  }
}
