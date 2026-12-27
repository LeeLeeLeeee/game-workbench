import type { PathStyle } from '../characterSettings'
import { heightGrid, projectHeight } from './heightGeometry'
import type { EditableMap } from './map'
import type { Point } from './projection'
import type { RoomImage } from './roomGround'

const shift = ([x, y]: Point, [dx, dy]: Point, i = 1): Point => [x + dx * i, y + dy * i]
type Run = [Point, Point]

// Same runs as stitch.gd. Start on safe ground, stop at closed gates, cliffs and open plazas.
export function stitchRuns(map: EditableMap, openExit?: string): Run[] {
  const closed = new Set(map.exits.filter(e => e.opens && e.id !== openExit).map(e => e.cell.join()))
  const heights = map.version === 3 ? heightGrid(map) : null
  const center = ([x, y]: Point) => projectHeight(map, [x + 0.5, y + 0.5])
  const standing = ([x, y]: Point) => map.pass[y]?.[x] === '.' && (!closed.size || !closed.has([x, y].join()))
    && (map.view !== 'side' || ['#', '='].includes(map.pass[y + 1]?.[x]))
  const connected = (a: Point, b: Point) => standing(b) && (!heights || heights.canMove(center(a), center(b)))
  const result: Run[] = []
  const tips = new Map<string, string>()
  const directions: Point[] = map.view === 'side' ? [[1, 0]] : [[1, 1], [-1, 1], [1, 0], [0, 1]]
  for (const d of directions) {
    const diagonal = d[0] !== 0 && d[1] !== 0
    const side: Point = [-d[1], d[0]]
    const step = (a: Point, sign = 1) => {
      if (!connected(a, shift(a, d, sign))) return false
      for (const i of [0, 1, -1, 2]) {
        const p = shift(a, d, sign * i)
        if (!standing(p) || !connected(p, shift(p, side)) || !connected(p, shift(p, side, -1))) return true
      }
      return false
    }
    const candidates: { cells: Point[]; score: number }[] = []
    for (let y = 0; y < map.size[1]; y++) for (let x = 0; x < map.size[0]; x++) {
      const start: Point = [x, y]
      if (!standing(start) || step(start, -1) || !step(start)) continue
      const cells = [start]
      let at = start, score = 0, inside = false
      for (;;) {
        const more = step(at)
        if (!connected(at, shift(at, side)) && !connected(at, shift(at, side, -1))) {
          score++
          inside ||= at !== start && more
        }
        if (!more) break
        at = shift(at, d)
        cells.push(at)
      }
      if (!diagonal && score) {
        const a = tips.get(start.join()) === cells[1].join() ? cells[1] : start
        const b = tips.get(at.join()) === cells[cells.length - 2].join() ? cells[cells.length - 2] : at
        if (a !== b) result.push([a, b])
      }
      if (!diagonal || !inside) continue
      // Prefer turning at a corner or a fork over joining a straight lane halfway along it.
      for (const p of [start, at]) {
        const across = Number(connected(p, shift(p, [1, 0]))) + Number(connected(p, shift(p, [-1, 0])))
        const down = Number(connected(p, shift(p, [0, 1]))) + Number(connected(p, shift(p, [0, -1])))
        if (across === 1 || down === 1) score += 4 - across - down
      }
      candidates.push({ cells, score })
    }
    // Pick one centre line in a staircase that admits two parallel diagonals.
    const used = new Set<string>()
    for (const { cells } of candidates.sort((a, b) => b.score - a.score)) {
      if (cells.slice(1, -1).some(([x, y]) => used.has([x - 1, y].join()) || used.has([x + 1, y].join()))) continue
      result.push([cells[0], cells[cells.length - 1]])
      for (const tip of [cells[0], cells[cells.length - 1]]) {
        const sign = tip === cells[0] ? 1 : -1
        tips.set(shift(tip, [d[0], 0], sign).join(), tip.join())
        tips.set(shift(tip, [0, d[1]], sign).join(), tip.join())
      }
      for (const cell of cells) used.add(cell.join())
    }
  }
  return result
}

// Paint a copy before stair treads sample the ground. Never bake a player's guide into the room.
export function stitchGround(ground: RoomImage, map: EditableMap, style?: PathStyle, openExit?: string): RoomImage {
  if (!style?.enabled) return ground
  const runs = stitchRuns(map, openExit)
  if (!runs.length) return ground
  const data = new Uint8Array(ground.data)
  const rgb = Number.parseInt(style.color.slice(1), 16)
  const color = [rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255]
  const half = style.width / 2, offset = style.width % 2 / 2
  const center = ([x, y]: Point): Point => map.view === 'quarter' ? projectHeight(map, [x + 0.5, y + 0.5])
    : [(x + 0.5) * map.tileSize, (y + 0.5) * map.tileSize]
  for (const [a, b] of runs) {
    const [x, y] = center(a), [u, v] = center(b)
    const length = Math.hypot(u - x, v - y), dx = (u - x) / length, dy = (v - y) / length
    for (let t = 2; t < length; t += 8) {
      const end = Math.min(t + 4, length)
      const left = Math.max(0, Math.floor(x + Math.min(t * dx, end * dx) - half))
      const right = Math.min(ground.width, Math.ceil(x + Math.max(t * dx, end * dx) + half))
      const top = Math.max(0, Math.floor(y + t * dy - half)), bottom = Math.min(ground.height, Math.ceil(y + end * dy + half))
      for (let j = top; j < bottom; j++) for (let i = left; i < right; i++) {
        const px = i + 0.5 - x - offset, py = j + 0.5 - y - offset
        const along = px * dx + py * dy
        if (along >= t && along < end && Math.abs(px * dy - py * dx) < half) data.set(color, (j * ground.width + i) * 4)
      }
    }
  }
  return { ...ground, data }
}
