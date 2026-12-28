// The passage of a side room as side_body.gd walks it: "#" stops the body on every side, "=" only holds it from above,
// and "!" puts it back where it started.

/** The rows of map.json, and where their first cell's corner is on the stage, in px. */
export interface SideGround { pass: readonly string[]; left: number; top: number
  /** Lines drawn on props: [left, right exclusive, top] in the room's px. They hold the middle of the feet, from above. */
  lines?: readonly (readonly [number, number, number])[] }

/** The body that collides, in cells. */
const BOX = { width: 0.5, height: 0.9 }
export const sideHalfWidth = (tile: number) => BOX.width * tile / 2
interface Feet { x: number; y: number }

/** The room's sides are walls; above and below it is open air. */
function markAt({ pass }: SideGround, column: number, row: number): string {
  if (column < 0 || column >= pass[0].length) return '#'
  return pass[row]?.[column] ?? '.'
}

function cellsAt(ground: SideGround, tile: number, x: number, fromRow: number, toRow: number, mark: string): boolean {
  const half = sideHalfWidth(tile), last = Math.floor((x + half - 0.0001) / tile)
  for (let column = Math.floor((x - half) / tile); column <= last; column++) {
    for (let row = fromRow; row <= toRow; row++) if (markAt(ground, column, row) === mark) return true
  }
  return false
}

const bodyOn = (ground: SideGround, tile: number, { x, y }: Feet, mark: string): boolean =>
  cellsAt(ground, tile, x, Math.floor((y - BOX.height * tile) / tile), Math.floor((y - 0.0001) / tile), mark)

/** Whether feet going down from `at.y` to `toY` pass the top of a ledge under the body. */
function crossesLedge(ground: SideGround, tile: number, at: Feet, toY: number): boolean {
  const row = Math.ceil(at.y / tile - 0.0001)
  return toY > row * tile && cellsAt(ground, tile, at.x, row, row, '=')
}

/** The top line feet meet going down from `at.y` to `toY`; Infinity without one. As map.gd's stand_top. */
const lineTop = ({ lines = [] }: SideGround, { x, y }: Feet, toY: number): number =>
  Math.min(...lines.filter(([left, right, top]) => x >= left && x < right && y <= top && toY >= top).map(([, , top]) => top))

const inRoom = ({ left, top }: SideGround, { x, y }: Feet): Feet => ({ x: x - left, y: y - top })

export function standsOn(ground: SideGround, tile: number, body: Feet): boolean {
  const at = inRoom(ground, body)
  return bodyOn(ground, tile, { x: at.x, y: at.y + 0.01 }, '#') || crossesLedge(ground, tile, at, at.y + 0.01)
    || lineTop(ground, at, at.y + 0.01) < Infinity
}

/** Below the room or on a hazard. */
export function isLost(ground: SideGround, tile: number, body: Feet): boolean {
  const at = inRoom(ground, body)
  return at.y - BOX.height * tile > ground.pass.length * tile || bodyOn(ground, tile, at, '!')
}

/** Walks the body on, a px at a time; false when a wall stopped it. */
export function moveAcross(ground: SideGround, tile: number, body: Feet, distance: number): boolean {
  for (let left = distance; Math.abs(left) > 0.0001;) {
    const part = Math.max(-1, Math.min(1, left)), at = inRoom(ground, body)
    if (bodyOn(ground, tile, { x: at.x + part, y: at.y }, '#')) return false
    body.x += part
    left -= part
  }
  return true
}

/** Takes the body down (or up), a px at a time: what it met, if anything. */
export function moveDown(ground: SideGround, tile: number, body: Feet, distance: number): 'floor' | 'ceiling' | null {
  for (let left = distance; Math.abs(left) > 0.0001;) {
    const part = Math.max(-1, Math.min(1, left)), at = inRoom(ground, body)
    const next = { x: at.x, y: at.y + part }, blocked = bodyOn(ground, tile, next, '#')
    if (part < 0 && blocked) return 'ceiling'
    const cells = part > 0 && (blocked || crossesLedge(ground, tile, at, next.y)) ? Math.floor(next.y / tile) * tile : Infinity
    const floor = part > 0 ? Math.min(cells, lineTop(ground, at, next.y)) : Infinity
    if (floor < Infinity) {
      body.y = floor + ground.top
      return 'floor'
    }
    body.y += part
    left -= part
  }
  return null
}
