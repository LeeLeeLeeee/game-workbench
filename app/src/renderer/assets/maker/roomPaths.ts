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

export function roomPaths(map: RoomPlacement, shadow: number) {
  const at = pathStart(map)
  const start = at && mapCellAt(map, ...at)
  if (!start) return null
  const [width, height] = map.size
  const edge = map.version === 3 ? heightGrid(map).edge : undefined
  const { parent, queue } = walkTree(map, [start], edge, map.view === 'quarter' && !edge)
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
  for (const target of targets) {
    let i = index(target.at)
    if (parent[i] < 0) continue
    const line = [target.at]
    while (!drawn.has(i) && parent[i] !== i) {
      drawn.add(i)
      i = parent[i]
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
