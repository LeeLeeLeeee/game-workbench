import type { PathStyle } from '../characterSettings'
import { heightConnections, heightGrid, projectHeight, unprojectHeight } from './heightGeometry'
import type { EditableMap } from './map'
import type { Point } from './projection'
import type { RoomImage } from './roomGround'

const shift = ([x, y]: Point, [dx, dy]: Point, i = 1): Point => [x + dx * i, y + dy * i]
type Run = [Point, Point]

/** Match map.gd's _door_span. For the inspector also count the open cells beyond the chosen width. */
export function doorSpans(map: EditableMap, measure?: string) {
  const doors = new Set(map.exits.map(e => e.cell.join()))
  return map.exits.map(({ id, cell, width = 1 }) => {
    const cells = [cell]
    const vertical = map.view !== 'side' && (cell[0] === 0 || cell[0] === map.size[0] - 1)
    const axis: Point = vertical ? [0, 1] : [1, 0]
    let sides = [-1, 1]
    for (let step = 1; sides.length && cells.length < (id === measure ? Infinity : width); step++) {
      sides = sides.filter(sign => {
        const next = shift(cell, axis, step * sign)
        if (doors.has(next.join()) || map.pass[next[1]]?.[next[0]] !== '.') return false
        if (cells.length >= width && id !== measure) return false
        cells.push(next)
        doors.add(next.join())
        return true
      })
    }
    return { id, cells }
  })
}

/** The passage with its closed exits as map.gd blocks them (_exit_cells): a side room can stand on one, and a tall one shuts the cells over it. */
function closedPass(map: EditableMap, openExit?: string): string[] {
  const rows = map.pass.map(row => [...row])
  const spans = doorSpans(map)
  const doors = new Set(spans.flatMap(span => span.cells.map(cell => cell.join())))
  for (const [index, { id, opens, tall }] of map.exits.entries()) {
    if (!opens || id === openExit) continue
    for (const [x, y] of spans[index].cells) {
      if (rows[y]?.[x] === undefined) continue
      rows[y][x] = '#'
      if (map.view === 'side' && tall)
        for (let above = y - 1; above >= 0 && map.pass[above][x] !== '#' && !doors.has([x, above].join()); above--) rows[above][x] = '#'
    }
  }
  return rows.map(row => row.join(''))
}

// Same runs as stitch.gd. Start on safe ground, stop at closed gates, cliffs and open plazas.
export function stitchRuns(map: EditableMap, openExit?: string): Run[] {
  const pass = closedPass(map, openExit)
  const heights = map.version === 3 ? heightGrid({ ...map, pass }) : null
  const center = ([x, y]: Point) => projectHeight(map, [x + 0.5, y + 0.5])
  const standing = ([x, y]: Point) => pass[y]?.[x] === '.' && (map.view !== 'side' || ['#', '='].includes(pass[y + 1]?.[x]))
  // Cells that only touch at a corner are not a way: an actor passes there only when it is lined up to the pixel.
  const open = (a: Point, b: Point) => standing(b) && (heights ? heights.canMove(center(a), center(b))
    : a[0] === b[0] || a[1] === b[1] || standing([a[0], b[1]]) || standing([b[0], a[1]]))
  // Every cell's ways to its eight neighbours, asked many times below. 0: not worked out yet.
  const ways = new Uint8Array(map.size[0] * map.size[1] * 9)
  const connected = (a: Point, b: Point) => {
    const i = (a[1] * map.size[0] + a[0]) * 9 + (b[1] - a[1] + 1) * 3 + b[0] - a[0] + 1
    ways[i] ||= open(a, b) ? 1 : 2
    return ways[i] === 1
  }
  const result: Run[] = []
  const tips = new Map<string, string>()
  // Straight steps a chosen diagonal stands for, by the sum of their two cells.
  const stepped = new Set<string>()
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
      } else if (!diagonal) {
        // A lane that shifts aside has no narrow cell here, but no open floor beside the step either.
        cells.slice(1).forEach((b, i) => {
          const a = cells[i]
          if (!stepped.has(shift(a, b).join()) && ![1, -1].some(s => connected(a, shift(a, side, s)) && connected(b, shift(b, side, s))))
            result.push([a, b])
        })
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
      for (const cell of cells.slice(1)) for (const [x, y] of [[1, 0], [0, 1], [1, 2], [2, 1]])
        stepped.add([2 * cell[0] - x * d[0], 2 * cell[1] - y * d[1]].join())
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
  const heights = map.version === 3 && (map.stairs.length || map.heights.some(row => /[1-9]/.test(row))) ? heightConnections(map) : null
  const cell = (x: number, y: number): Point => {
    const [u, v] = unprojectHeight(map, [x, y])
    return [Math.floor(u), Math.floor(v)]
  }
  // A wide stroke can reach the next cell. Keep it off a disconnected floor, as in ground_ink.gd.
  const crossesCliff = (from: Point, to: Point) => {
    if (!heights || (from[0] === to[0] && from[1] === to[1])) return false
    if (heights.stair(from) || heights.stair(to)) return !heights.edge(from, to)
    return heights.level(from) !== heights.level(to)
  }
  const center = ([x, y]: Point): Point => map.view === 'quarter' ? projectHeight(map, [x + 0.5, y + 0.5])
    : [(x + 0.5) * map.tileSize, (y + 0.5) * map.tileSize]
  for (const [a, b] of runs) {
    const [x, y] = center(a), [u, v] = center(b)
    // Match Godot rounding at the last pixel of a raised run. Leave flat rooms unchanged.
    const length = heights ? Math.sqrt((u - x) ** 2 + (v - y) ** 2) : Math.hypot(u - x, v - y)
    const dx = (u - x) / length, dy = (v - y) / length
    for (let t = 2; t < length; t += 8) {
      const end = Math.min(t + 4, length)
      const left = Math.max(0, Math.floor(x + Math.min(t * dx, end * dx) - half))
      const right = Math.min(ground.width, Math.ceil(x + Math.max(t * dx, end * dx) + half))
      const top = Math.max(0, Math.floor(y + t * dy - half)), bottom = Math.min(ground.height, Math.ceil(y + end * dy + half))
      for (let j = top; j < bottom; j++) for (let i = left; i < right; i++) {
        const px = i + 0.5 - x - offset, py = j + 0.5 - y - offset
        const along = px * dx + py * dy
        if (along < t || along >= end || Math.abs(px * dy - py * dx) >= half) continue
        if (heights && crossesCliff(cell(x + along * dx, y + along * dy), cell(i + 0.5, j + 0.5))) continue
        data.set(color, (j * ground.width + i) * 4)
      }
    }
  }
  return { ...ground, data }
}
