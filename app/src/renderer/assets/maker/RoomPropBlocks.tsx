import { standSurface } from '../../../shared/maker/room'
import { placedFootprint } from '../../../shared/maker/propFootprint'
import { heightCellRise } from './roomEdits'
import { mapCellKey, mapCellPosition, mapTileHeight, type MapProp } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { roomPropFoot, type RoomPlacement, type RoomPropImage, type RoomSnapshot } from '../../../shared/maker/room'

export const gapHint = '소품 옆 틈은 걸어서 확인'
export const blocking = (map: RoomPlacement, prop: MapProp) =>
  (prop.pass ?? (map.view === 'side' ? 'walk' : 'block')) === 'block'

/** The same ground-plane rectangle and cell cuts as map.gd, before adding a particular actor's feet. */
export function propBlock(map: RoomPlacement, prop: MapProp, art: RoomPropImage) {
  const { x, y, scale = 1, offset = [0, 0] } = prop
  const c = prop.blockBy && art.collision
  const [ax, ay] = art.anchor
  const size = placedFootprint(prop, art.footprint)
  const [fx, fy] = roomPropFoot(map, [x, y], size)
  const box = c && {
    x: fx + offset[0] + (prop.facing === 'left' ? ax - c.x - c.width : c.x - ax) * scale,
    y: fy + offset[1] + (c.y - ay) * scale, width: c.width * scale, height: c.height * scale
  }
  const w = map.tileSize, h = mapTileHeight(map)
  let x0 = x, y0 = y, x1 = x + size[0], y1 = y + size[1]
  if (box) {
    x0 = box.x / w
    y0 = box.y / h
    x1 = (box.x + box.width) / w
    y1 = (box.y + box.height) / h
    if (map.view === 'quarter') {
      const mid = map.size[1] / 2
      // Project both shapes onto the axes of the diamond, then test the two screen axes below.
      ;[x0, y0, x1, y1] = [x0 + y0 - mid, y0 - x1 + mid, x1 + y1 - mid, y1 - x0 + mid]
    }
  }
  const skip = new Set([...map.passEdits.map(mapCellKey), ...map.exits.map(e => e.cell.join())])
  const cells: Point[] = []
  for (let j = Math.max(0, Math.floor(y0)); j < Math.min(map.size[1], y1); j++) {
    for (let i = Math.max(0, Math.floor(x0)); i < Math.min(map.size[0], x1); i++) {
      if (skip.has([i, j].join())) continue
      const [u, v] = mapCellPosition(map, i, j)
      if (box && (u >= box.x + box.width || v >= box.y + box.height || u + w <= box.x || v + h <= box.y)) continue
      cells.push([i, j])
    }
  }
  return { box, cells }
}

/** Only route checks use these rows. The saved ground must stay open around the base of the prop. */
export function withPropBlocks(map: RoomPlacement, art: RoomSnapshot['props']) {
  if (!map.props.some(p => p.blockBy)) return map
  const pass = [...map.pass]
  for (const prop of map.props) {
    if (!prop.blockBy || !art[prop.name]) continue
    for (const [x, y] of propBlock(map, prop, art[prop.name]).cells) {
      pass[y] = pass[y].slice(0, x) + '#' + pass[y].slice(x + 1)
    }
  }
  return { ...map, pass }
}

export function PropBlockGuide({ map, prop, art, zoom }: {
  map: RoomPlacement; prop: MapProp; art: RoomPropImage; zoom: number
}) {
  if (art && map.view === 'side' && prop.pass === 'platform') {
    const [x, end, y] = standSurface(map, prop, art)
    return <span className="stand-guide" data-cell={!prop.standLine} style={{ left: x * zoom, top: y * zoom, width: (end - x) * zoom }} />
  }
  if (!blocking(map, prop)) return null
  const { box, cells } = propBlock(map, prop, art)
  const w = map.tileSize, h = mapTileHeight(map)
  return cells.map(([i, j]) => {
    const [x, y] = mapCellPosition(map, i, j)
    return <span key={i + ',' + j} className="room-prop-block" style={{
      left: x * zoom, top: (y - heightCellRise(map, [i, j])) * zoom, width: w * zoom, height: h * zoom,
      clipPath: map.view === 'quarter' ? 'polygon(50% 0,100% 50%,50% 100%,0 50%)' : undefined
    }}>
      <span style={box ? { left: (box.x - x) * zoom, top: (box.y - y) * zoom, width: box.width * zoom, height: box.height * zoom } : { inset: 0 }} />
    </span>
  })
}
