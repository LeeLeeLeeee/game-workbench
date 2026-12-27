import rules from './heightRules.json'
import { mapCellAt, type MapOutput, type MapSettings, type MapV3, type QuarterFloor } from './map'
import type { Point } from './projection'
import { heightLevel, type MapStair } from './roomHeight'

type Grid = Pick<MapSettings, 'size' | 'tileSize'>
type HeightGrid = Pick<MapV3, 'size' | 'tileSize' | 'heightStep' | 'heights' | 'stairs' | 'pass'>
const directions: Point[] = [[0, -1], [1, 0], [0, 1], [-1, 0]]
const flatDirections: Point[] = [...directions, [1, 1], [1, -1], [-1, 1], [-1, -1]]
const walkable = (map: Pick<MapV3, 'pass'>, [x, y]: Point) => map.pass[y]?.[x] === '.' || map.pass[y]?.[x] === '!'
const add = ([x, y]: Point, [dx, dy]: Point): Point => [x + dx, y + dy]
const inside = ({ size: [w, h] }: Grid, [x, y]: Point) => x >= 0 && y >= 0 && x < w && y < h

export function projectHeight({ tileSize: t, size: [, rows] }: Grid, [x, y]: Point, h = 0): Point {
  return [(x - y + rows) * t / 2, (x + y) * t / 4 - h]
}

export function unprojectHeight({ tileSize: t, size: [, rows] }: Grid, [x, y]: Point): Point {
  const difference = x * 2 / t - rows
  const sum = y * 4 / t
  return [(sum + difference) / 2, (sum - difference) / 2]
}

export function heightSortY(groundY: number, height: number): number {
  return groundY + height * rules.sortHeightRatio
}

export function heightConnections(map: Pick<HeightGrid, 'heights' | 'stairs'>) {
  const stairs = new Map(map.stairs.map(({ cell, up }) => [cell.join(), up]))
  const stair = (cell: Point) => stairs.get(cell.join())
  const level = (cell: Point) => heightLevel(map, ...cell)
  function edge(a: Point, b: Point): boolean {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    if (Math.abs(dx) + Math.abs(dy) !== 1) return false
    const upA = stair(a), upB = stair(b)
    const ka = level(a), kb = level(b)
    if (!upA && !upB) return ka === kb
    if (upA && upB) return upA === upB && ka === kb && (upA === 'N' ? dy === 0 : dx === 0)
    const axis = (upA ?? upB) === 'N' ? -dy : -dx
    return upA ? axis !== 0 && kb === ka + Number(axis > 0) : axis !== 0 && ka === kb + Number(axis < 0)
  }
  return { level, stair, edge }
}

export function heightGrid(map: HeightGrid) {
  const { level, stair, edge: connected } = heightConnections(map)
  // A hazard cell is ground like '.' (map.gd reads '!' as walk).
  const walk = (cell: Point) => walkable(map, cell)
  function at(ground: Point): number {
    const [u, v] = unprojectHeight(map, ground)
    const cell: Point = [Math.floor(u), Math.floor(v)]
    const up = stair(cell)
    const fraction = up === 'N' ? 1 - (v - cell[1]) : up === 'W' ? 1 - (u - cell[0]) : 0
    return (level(cell) + fraction) * map.heightStep
  }
  const edge = (a: Point, b: Point) => connected(a, b) && walk(a) && walk(b)
  function canMove(from: Point, to: Point): boolean {
    const [ax, ay] = unprojectHeight(map, from)
    const [bx, by] = unprojectHeight(map, to)
    if (![ax, ay, bx, by].every(Number.isFinite)) return false
    const a: Point = [Math.floor(ax), Math.floor(ay)], b: Point = [Math.floor(bx), Math.floor(by)]
    if (!walk(a) || !walk(b)) return false
    const sx = Math.sign(bx - ax), sy = Math.sign(by - ay)
    while (a[0] !== b[0] || a[1] !== b[1]) {
      const tx = a[0] === b[0] ? Infinity : (a[0] + Number(sx > 0) - ax) / (bx - ax)
      const ty = a[1] === b[1] ? Infinity : (a[1] + Number(sy > 0) - ay) / (by - ay)
      const horizontal = add(a, [sx, 0]), vertical = add(a, [0, sy])
      if (Math.abs(tx - ty) < 1e-9) {
        const diagonal = add(a, [sx, sy])
        if (!edge(a, horizontal) || !edge(a, vertical) || !edge(horizontal, diagonal) || !edge(vertical, diagonal)) return false
        a[0] += sx
        a[1] += sy
      } else if (tx < ty) {
        if (!edge(a, horizontal)) return false
        a[0] += sx
      } else {
        if (!edge(a, vertical)) return false
        a[1] += sy
      }
    }
    return true
  }
  function closedEdges(): [Point, Point][] {
    const result: [Point, Point][] = []
    for (let y = 0; y < map.size[1]; y++) for (let x = 0; x < map.size[0]; x++) {
      const a: Point = [x, y]
      if (!walk(a)) continue
      for (const direction of [directions[1], directions[2]]) {
        const b = add(a, direction)
        if (walk(b) && !edge(a, b)) result.push([a, b])
      }
    }
    return result
  }
  const unreachable = (start: Point[]) => unreachableWalkCells(map, start, edge)
  return { stair, level, at, edge, canMove, closedEdges, unreachable }
}

export const exitHeightRepair = '높이를 맞추거나 계단을 놓으세요.'

export function roomExitHeightBlocks(map: MapOutput) {
  if (map.view !== 'quarter' || map.version !== 3) return []
  const { edge } = heightGrid(map)
  const [width, height] = map.size
  return map.exits.flatMap(({ id, cell }, index) => {
    if (!walkable(map, cell)) return []
    // Keep the arrival order in room_links.gd (_inside): nearer edge first, horizontal on a tie.
    const [x, y] = cell
    const inwardX = x < width / 2 ? 1 : -1
    const inwardY = y < height / 2 ? 1 : -1
    const horizontal: Point[] = [[x + inwardX, y], [x - inwardX, y]]
    const vertical: Point[] = [[x, y + inwardY], [x, y - inwardY]]
    const nearerY = Math.min(y, height - 1 - y) < Math.min(x, width - 1 - x)
    const inner = (nearerY ? [...vertical, ...horizontal] : [...horizontal, ...vertical])
      .find(([u, v]) => map.pass[v]?.[u] === '.')
    if (!inner || edge(cell, inner)) return []
    const message = `출입구 칸 (${cell.join(', ')})과 안쪽 칸 (${inner.join(', ')})의 높이가 이어지지 않습니다. ${exitHeightRepair}`
    return [{ id, index, cell, inner, message }]
  })
}

/** Predecessor by row-major cell index. A source points to itself, an unseen cell to -1. */
export function walkTree(map: Pick<MapV3, 'size' | 'pass'>, start: Point[],
  edge?: (a: Point, b: Point) => boolean, diagonal = !edge) {
  const [width, height] = map.size
  const moves = diagonal ? flatDirections : directions
  const queue = start.filter(cell => walkable(map, cell))
  const parent = new Int32Array(width * height).fill(-1)
  for (const [x, y] of queue) parent[y * width + x] = y * width + x
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i]
    for (const direction of moves) {
      const b = add(a, direction), key = b[1] * width + b[0]
      if (parent[key] !== -1 || !walkable(map, b) || (edge && !edge(a, b))) continue
      parent[key] = a[1] * width + a[0]
      queue.push(b)
    }
  }
  return { parent, queue }
}

export function unreachableWalkCells(map: Pick<MapV3, 'size' | 'pass'>, start: Point[],
  edge?: (a: Point, b: Point) => boolean, diagonal = !edge): Point[] {
  const { parent } = walkTree(map, start, edge, diagonal)
  const result: Point[] = []
  for (let y = 0; y < map.size[1]; y++) for (let x = 0; x < map.size[0]; x++) {
    if (parent[y * map.size[0] + x] === -1 && walkable(map, [x, y])) result.push([x, y])
  }
  return result
}

export type HeightSurface =
  | { kind: 'top'; points: Point[]; height: number; rims: number[] }
  | { kind: 'south' | 'east'; points: Point[]; low: number; high: number; rise: number; from: Point; to: Point; span: [number, number] }
export interface HeightTile { cell: Point; sortY: number; surfaces: HeightSurface[] }

export function heightTileSurfaces(map: HeightGrid & Partial<Pick<MapV3, 'terrain' | 'terrains'>>, floor?: QuarterFloor): HeightTile[] {
  const hidden = new Set(map.terrains?.filter(({ draw }) => draw === false).map(({ id }) => id))
  const step = map.heightStep
  const grid = heightGrid(map)
  const result: HeightTile[] = []
  for (let y = 0; y < map.size[1]; y++) for (let x = 0; x < map.size[0]; x++) {
    const cell: Point = [x, y], level = grid.level(cell), up = grid.stair(cell)
    if (!level && !up) continue
    const surfaces: HeightSurface[] = []
    const p = (u: number, v: number, h: number) => projectHeight(map, [x + u, y + v], h)
    const neighbor = (dx: number, dy: number) => grid.level([x + dx, y + dy]) * step
    const face = (kind: 'south' | 'east', u: number, v: number, start: number, end: number, low: number, high: number) => {
      if (low >= high) return
      const a: Point = kind === 'south' ? [start, v] : [u, start]
      const b: Point = kind === 'south' ? [end, v] : [u, end]
      const from = p(...a, 0), to = p(...b, 0)
      for (let bottom = low; bottom < high;) {
        const top = Math.min((Math.floor(bottom / step) + 1) * step, high)
        surfaces.push({ kind, low: bottom, high: top, rise: high, from, to, span: [start, end],
          points: [p(...a, top), p(...b, top), p(...b, bottom), p(...a, bottom)] })
        bottom = top
      }
    }
    const top = (u0: number, v0: number, u1: number, v1: number, height: number, rims: number[]) => {
      surfaces.push({ kind: 'top', height, rims, points: [p(u0, v0, height), p(u1, v0, height), p(u1, v1, height), p(u0, v1, height)] })
    }
    if (!up) {
      const h = level * step
      const bottom = (dx: number, dy: number) => {
        const low = neighbor(dx, dy)
        if (!floor || !map.terrain || !Object.hasOwn(floor.styles, map.terrain[y][x])) return low
        const id = map.terrain[y + dy]?.[x + dx]
        if (!id || hidden.has(id)) return h - floor.thickness
        const stair = grid.stair([x + dx, y + dy])
        const reaches = (stair === 'N' && dy === 1) || (stair === 'W' && dx === 1)
        return Math.max(h - floor.thickness, low + (reaches ? step : 0))
      }
      face('south', 0, 1, 0, 1, bottom(0, 1), h)
      face('east', 1, 0, 0, 1, bottom(1, 0), h)
      const rims = directions.flatMap(([dx, dy], i) => {
        const next = add(cell, [dx, dy])
        const stair = grid.stair(next)
        const reachesTop = (stair === 'N' && dy === 1) || (stair === 'W' && dx === 1)
        return neighbor(dx, dy) + (reachesTop ? step : 0) < h ? [i] : []
      })
      top(0, 0, 1, 1, h, rims)
    } else {
      const north = up === 'N'
      const side = add(cell, north ? [1, 0] : [0, 1])
      const joined = grid.stair(side) === up && grid.level(side) === level
      const boundary = (i: number) => level * step + Math.floor(i * step / rules.treads + 0.5)
      for (let i = rules.treads; i > 0; i--) {
        const start = 1 - i / rules.treads, end = 1 - (i - 1) / rules.treads
        const high = boundary(i), low = boundary(i - 1)
        if (!joined) face(north ? 'east' : 'south', 1, 1, start, end, grid.level(side) * step, high)
        face(north ? 'south' : 'east', end, end, 0, 1, low, high)
        top(north ? 0 : start, north ? start : 0, north ? 1 : end, north ? end : 1, high, [])
      }
    }
    const bands = new Map<number, HeightSurface[]>()
    for (const surface of surfaces) {
      const band = surface.kind === 'top' ? Math.ceil(surface.height / step) - 1 : Math.max(0, Math.floor(surface.low / step))
      const bandSurfaces = bands.get(band)
      if (bandSurfaces) bandSurfaces.push(surface)
      else bands.set(band, [surface])
    }
    const centerY = p(0.5, 0.5, 0)[1]
    for (const [band, surfaces] of bands) result.push({ cell, sortY: heightSortY(centerY, band * step), surfaces })
  }
  return result.sort((a, b) => a.sortY - b.sortY)
}

export function insideHeightSurface(points: Point[], [x, y]: Point): boolean {
  let positive = false, negative = false
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i], [bx, by] = points[(i + 1) % points.length]
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
    positive ||= cross > 1e-9
    negative ||= cross < -1e-9
    if (positive && negative) return false
  }
  return true
}

export function hitRoomHeight(tiles: HeightTile[], at: Point): { cell: Point; ground: Point } | null {
  for (let i = tiles.length - 1; i >= 0; i--) {
    const { cell, surfaces } = tiles[i]
    for (let j = surfaces.length - 1; j >= 0; j--) {
      const surface = surfaces[j]
      if (!insideHeightSurface(surface.points, at)) continue
      if (surface.kind === 'top') return { cell, ground: [at[0], at[1] + surface.height] }
      const [ax, ay] = surface.from, [bx, by] = surface.to
      return { cell, ground: [at[0], ay + (at[0] - ax) / (bx - ax) * (by - ay)] }
    }
  }
  return null
}

export function heightStrokeCells(map: HeightGrid, tiles: HeightTile[], from: Point, to: Point): Point[] {
  const delta: Point = [to[0] - from[0], to[1] - from[1]]
  const cuts = new Set([0, 1])
  const cross = ([x, y]: Point, [u, v]: Point) => x * v - y * u
  const groundFrom = unprojectHeight(map, from)
  const groundTo = unprojectHeight(map, to)
  for (const axis of [0, 1] as const) {
    const start = groundFrom[axis], end = groundTo[axis]
    for (let line = Math.max(0, Math.floor(Math.min(start, end)) + 1);
      line <= map.size[axis] && line < Math.max(start, end); line++) {
      cuts.add((line - start) / (end - start))
    }
  }
  const [minX, maxX] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])]
  const [minY, maxY] = [Math.min(from[1], to[1]), Math.max(from[1], to[1])]
  const candidates: HeightTile[] = []
  for (const tile of tiles) {
    const surfaces = tile.surfaces.filter(({ points }) => !(
      points.every(([x]) => x < minX) || points.every(([x]) => x > maxX) ||
      points.every(([, y]) => y < minY) || points.every(([, y]) => y > maxY)
    ))
    if (!surfaces.length) continue
    candidates.push({ ...tile, surfaces })
    for (const { points } of surfaces) for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i], [u, v] = points[(i + 1) % points.length]
      const edge: Point = [u - x, v - y]
      const divisor = cross(delta, edge)
      if (divisor === 0) continue
      const offset: Point = [x - from[0], y - from[1]]
      const t = cross(offset, edge) / divisor
      const alongEdge = cross(offset, delta) / divisor
      if (t > 0 && t < 1 && alongEdge >= 0 && alongEdge <= 1) cuts.add(t)
    }
  }
  // The topmost surface can change only at a projected tile or face boundary.
  const stairs = new Set(map.stairs.map(({ cell }) => cell.join()))
  const cells = new Map<string, Point>()
  const sample = (t: number) => {
    const at: Point = [from[0] + t * delta[0], from[1] + t * delta[1]]
    const raised = hitRoomHeight(candidates, at)
    const ground = unprojectHeight(map, at)
    const cell: Point = raised?.cell ?? [Math.floor(ground[0]), Math.floor(ground[1])]
    if (inside(map, cell) && (raised || (!heightLevel(map, ...cell) && !stairs.has(cell.join())))) cells.set(cell.join(), cell)
  }
  const edges = [...cuts].sort((a, b) => a - b)
  for (let i = 1; i < edges.length; i++) {
    if (edges[i] - edges[i - 1] > 1e-9) sample((edges[i - 1] + edges[i]) / 2)
  }
  sample(1)
  return [...cells.values()]
}

export function stairChoices(map: HeightGrid, [x, y]: Point): MapStair['up'][] {
  const grid = heightGrid(map)
  const level = grid.level([x, y])
  if (level >= rules.maxLevel) return []
  return (rules.stairDirections as MapStair['up'][]).filter((up) => {
    const above: Point = up === 'N' ? [x, y - 1] : [x - 1, y]
    const below: Point = up === 'N' ? [x, y + 1] : [x + 1, y]
    return inside(map, above) && inside(map, below) && !grid.stair(above) && !grid.stair(below) &&
      grid.level(above) === level + 1 && grid.level(below) === level
  })
}

/** The cells nobody can reach from the hero's start, or from the exits without one. Null in a side room. */
export function roomCellReach(map: Pick<MapV3, 'size' | 'pass' | 'actors' | 'exits' | 'tileSize' | 'view'>, passage: ReturnType<typeof heightGrid> | null) {
  if (map.view === 'side') return null
  const players = map.actors.filter(({ tag }) => tag === 'player')
  const starts = players.flatMap(({ at }) => {
    const cell = mapCellAt(map, ...at)
    return cell ? [cell] : []
  })
  const sources = players.length ? starts : map.exits.map(({ cell }) => cell)
  const cells = sources.length ? unreachableWalkCells(map, sources, passage?.edge, map.view === 'quarter' && !passage) : []
  return { cells, sources, start: players.length ? '주인공 시작' : '출입구' }
}
