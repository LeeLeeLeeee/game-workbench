import { heightGrid, walkTree } from '../../../shared/maker/heightGeometry'
import { mapCellAt, writeMapOutput, type MapProp } from '../../../shared/maker/map'
import { placedFootprint } from '../../../shared/maker/propFootprint'
import type { Point } from '../../../shared/maker/projection'
import { roomFootprints, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { roomHeightProblem } from '../../../shared/maker/roomHeight'
import { blocking, withPropBlocks } from './RoomPropBlocks'

export function pendingFlips(map: RoomPlacement, art: RoomSnapshot['props']): number[] {
  if (map.view !== 'quarter') return []
  return map.props.flatMap((p, index) => {
    const size = art[p.name]?.footprint
    return p.facing === 'left' && !p.blockBy && p.swapFootprint === undefined && size && size[0] !== size[1] ? [index] : []
  })
}

/** Keep the centre on the grid. Odd differences round towards zero in both directions. */
function exchange(prop: MapProp, [w, h]: Point, left: boolean): MapProp {
  const shift = Math.trunc((w - h) / 2) * (left ? 1 : -1)
  const { swapFootprint: _swap, ...rest } = prop
  return { ...rest, x: prop.x + shift, y: prop.y - shift, ...(left && { swapFootprint: true }) }
}

function outside(map: RoomPlacement, prop: MapProp, size: Point) {
  const [w, h] = placedFootprint(prop, size)
  return prop.x < 0 || prop.y < 0 || prop.x + w > map.size[0] || prop.y + h > map.size[1]
}

/** Both individual and group facing controls edit the saved board, even in a rotated view. */
export function faceProps(before: RoomPlacement, next: RoomPlacement, art: RoomSnapshot['props']) {
  if (next.view !== 'quarter' || next.props === before.props) return next
  const props = next.props.slice()
  for (const [i, p] of props.entries()) {
    const old = before.props[i]
    if (!old || old.facing === p.facing) continue
    const size = art[p.name]?.footprint
    if (p.facing !== 'left' && p.swapFootprint !== undefined) {
      const { swapFootprint: _swap, ...right } = p
      props[i] = right
    }
    if (!size || size[0] === size[1] || (p.facing === 'left' ? p.blockBy : !old.swapFootprint)) continue
    props[i] = exchange(p, size, p.facing === 'left')
    if (outside(next, props[i], size)) return null
  }
  return { ...next, props }
}

export function compareFlips(map: RoomPlacement, indexes: number[], room: Pick<RoomSnapshot, 'props' | 'wallSets'>) {
  const sizes = roomFootprints(room.props)
  const selected = new Set(indexes)
  const props = map.props.map((p, i) => selected.has(i) ? exchange(p, sizes[p.name], true) : p)
  const next = { ...map, props }
  const problem = indexes.some(i => outside(map, props[i], sizes[props[i].name])) ? '방 밖으로 나갑니다.'
    : roomHeightProblem(next, sizes, room.wallSets, false)
  const overlaps = new Map<string, Point>()
  if (problem) return { next, problem, warning: '', overlaps, blocked: 0 }

  const occupied = new Map<string, number>()
  const warnings = new Set<string>()
  const mark = (cell: Point, warning: string) => {
    overlaps.set(cell.join(), cell)
    warnings.add(warning)
  }
  const name = (p: MapProp) => room.props[p.name]?.displayName || p.name
  for (const [i, prop] of props.entries()) {
    if (!blocking(map, prop)) continue
    const [w, h] = placedFootprint(prop, sizes[prop.name])
    for (let x = prop.x; x < prop.x + w; x++) for (let y = prop.y; y < prop.y + h; y++) {
      const key = [x, y].join()
      const other = occupied.get(key)
      if (other !== undefined && (selected.has(i) || selected.has(other))) {
        const both = selected.has(i) && selected.has(other)
        const label = both ? [name(props[other]), name(prop)].join(', ') : name(selected.has(i) ? props[other] : prop)
        mark([x, y], `겹치는 소품 · ${label}`)
      }
      if (selected.has(i) && map.walls[y][x]) mark([x, y], '벽과 겹칩니다.')
      if (other === undefined || selected.has(i)) occupied.set(key, i)
    }
  }
  const covered = (cell: Point) => selected.has(occupied.get(cell.join()) ?? -1)
  for (const { cell } of map.exits) if (covered(cell)) mark(cell, '출입구와 겹칩니다.')
  for (const { at } of map.actors) {
    const cell = mapCellAt(map, ...at)
    if (cell && covered(cell)) mark(cell, '인물과 겹칩니다.')
  }
  const before = withPropBlocks(map, room.props)
  const after = withPropBlocks(writeMapOutput(next, sizes), room.props)
  const blocked = after.pass.reduce((count, row, y) => count + [...row].filter((mark, x) => mark === '#' && before.pass[y][x] !== '#').length, 0)
  for (const { at, pickup } of map.items ?? []) {
    const cell = pickup === false ? null : mapCellAt(map, ...at)
    if (cell && before.pass[cell[1]][cell[0]] !== '#' && after.pass[cell[1]][cell[0]] === '#') mark(cell, '아이템과 겹칩니다.')
  }
  // Only a tile that was reachable and remains walkable can be cut off.
  const edge = map.version === 3 ? heightGrid(map).edge : undefined
  const starts = map.actors.filter(a => a.tag === 'player').map(a => ({ cell: mapCellAt(map, ...a.at), label: '주인공 시작점' }))
  for (const { cell } of map.exits) starts.push({ cell, label: '출입구' })
  for (const { cell, label } of starts) {
    if (!cell || !blocked) continue
    const { queue } = walkTree(before, [cell], edge)
    const { parent } = walkTree(after, [cell], edge)
    if (!queue.some(([x, y]) => after.pass[y][x] !== '#' && parent[y * map.size[0] + x] === -1)) continue
    warnings.add(`${label}에서 가던 길이 끊깁니다.`)
    break
  }
  return { next, problem, warning: [...warnings].join(' · '), overlaps, blocked }
}
