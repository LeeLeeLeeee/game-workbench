import { heightGrid, unprojectHeight, walkTree } from '../../../shared/maker/heightGeometry'
import { mapCellAt } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { roomCellFoot, type RoomPlacement } from '../../../shared/maker/room'

export function pathStart(map: RoomPlacement) {
  const hero = map.actors.find(actor => actor.tag === 'player')
  if (hero) return hero.at
  const door = map.exits[0]
  return door && roomCellFoot(map, door.cell)
}

/** Of the ways with the fewest cells, the one with the fewest turns, away from walls. `way`: the direction a cell is entered by. */
function straightWays(map: Pick<RoomPlacement, 'size' | 'pass'>, parent: Int32Array, queue: Point[],
  edge: ((a: Point, b: Point) => boolean) | undefined, diagonal: boolean) {
  const [width] = map.size
  const moves: Point[] = [[0, -1], [1, 0], [0, 1], [-1, 0], ...(diagonal ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] as Point[] : [])]
  const around = [-1, 0, 1].flatMap(y => [-1, 0, 1].map(x => [x, y]))
  const far = new Int32Array(parent.length)
  const cost = new Float64Array(parent.length * moves.length).fill(Infinity)
  const before = new Int8Array(cost.length)
  const from = (i: number, way: number) => i - moves[way][1] * width - moves[way][0]
  for (const [x, y] of queue) {
    const i = y * width + x
    if (parent[i] === i) { cost.fill(0, i * moves.length, (i + 1) * moves.length); continue }
    far[i] = far[parent[i]] + 1
    const wall = Number(around.some(([dx, dy]) => map.pass[y + dy]?.[x + dx] !== '.'))
    for (const [way, [dx, dy]] of moves.entries()) {
      const last: Point = [x - dx, y - dy], p = from(i, way)
      if (map.pass[last[1]]?.[last[0]] !== '.' || far[p] !== far[i] - 1 || parent[p] < 0 || (edge && !edge(last, [x, y]))) continue
      for (let w = 0; w < moves.length; w++) {
        const total = cost[p * moves.length + w] + wall + (w === way || parent[p] === p ? 0 : 2)
        if (total < cost[i * moves.length + way]) { cost[i * moves.length + way] = total; before[i * moves.length + way] = w }
      }
    }
  }
  return {
    end: (i: number) => moves.reduce((best, _, way) => cost[i * moves.length + way] < cost[i * moves.length + best] ? way : best, 0),
    step: (i: number, way: number) => ({ i: from(i, way), way: before[i * moves.length + way] })
  }
}

export function roomPaths(map: RoomPlacement, shadow: number) {
  const at = pathStart(map)
  const start = at && mapCellAt(map, ...at)
  if (!start) return null
  const [width, height] = map.size
  const edge = map.version === 3 ? heightGrid(map).edge : undefined
  // A hazard puts the hero back where it started, so no way leads over one.
  const safe = { size: map.size, pass: map.pass.map(row => row.replaceAll('!', '#')) }
  const { parent, queue } = walkTree(safe, [start], edge, map.view === 'quarter' && !edge)
  const cell = (i: number): Point => [i % width, Math.floor(i / width)]
  const index = ([x, y]: Point) => y * width + x
  const targets = map.exits.map(exit => ({ at: exit.cell, key: exit.opens === 'key', goal: false }))
  if (map.goal) {
    const [x, y, w, h] = map.goal.area
    const first = queue.find(([u, v]) => u >= x && u < x + w && v >= y && v < y + h)
    targets.push({ at: first ?? [x, y], key: false, goal: true })
  }
  const drawn = new Set<number>()
  const lines: Point[][] = []
  const back = straightWays(safe, parent, queue, edge, map.view === 'quarter' && !edge)
  for (const target of targets) {
    let i = index(target.at)
    if (parent[i] < 0) continue
    const line = [target.at]
    for (let way = back.end(i); !drawn.has(i) && parent[i] !== i;) {
      drawn.add(i)
      const last = back.step(i, way)
      i = last.i
      way = last.way
      line.push(cell(i))
    }
    if (line.length > 1) lines.push(line.reverse())
  }

  // A short run between two obstacles is narrow only if it is reachable.
  const narrow = new Set<number>()
  const along = (vertical: boolean) => {
    const length = vertical ? height : width
    for (let row = 0; row < (vertical ? width : height); row++) {
      const point = (n: number): Point => vertical ? [row, n] : [n, row]
      let from = 0
      for (let i = 0; i <= length; i++) {
        const open = i < length && parent[index(point(i))] >= 0
        if (open && (i === from || !edge || edge(point(i - 1), point(i)))) continue
        if ((i - from) * map.tileSize < shadow) {
          for (let j = from; j < i; j++) narrow.add(index(point(j)))
        }
        from = open ? i : i + 1
      }
    }
  }
  if (shadow > map.tileSize) { along(false); along(true) }
  return { start, lines, narrow: Array.from(narrow, cell),
    targets: targets.map(t => ({ ...t, blocked: parent[index(t.at)] < 0 })) }
}

/** Measure along the floor's horizontal axis, stopping at the first wall or impassable step. */
export function escapeWidth(map: RoomPlacement, at: Point) {
  const start = mapCellAt(map, at[0], at[1] - Number(map.view === 'side'))
  if (!start) return null
  const [x, y] = start
  const edge = map.version === 3 ? heightGrid(map).edge : undefined
  const u = map.view === 'quarter' ? unprojectHeight(map, at)[0] : at[0] / map.tileSize
  const side = (dir: number) => {
    let end = x
    while (true) {
      const next: Point = [end + dir, y]
      if (map.view === 'side' && !'#='.includes(map.pass[y + 1]?.[next[0]])) break
      if (map.pass[y][next[0]] !== '.' || (edge && !edge([end, y], next))) break
      end += dir
    }
    return { start, end: [end, y] as Point, dir, cells: Math.abs(end + Number(dir > 0) - u) }
  }
  const left = side(-1), right = side(1)
  return left.cells > right.cells ? left : right
}
