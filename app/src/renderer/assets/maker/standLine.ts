import type { MapProp } from '../../../shared/maker/map'
import { placedFootprint } from '../../../shared/maker/propFootprint'
import { roomPropFoot, type RoomPlacement, type RoomPropImage } from '../../../shared/maker/room'
import type { RoomImage } from '../../../shared/maker/roomGround'

export type StandLine = NonNullable<MapProp['standLine']>

export function standSurface(map: RoomPlacement, prop: MapProp, art: RoomPropImage, line = prop.standLine): StandLine {
  const footprint = placedFootprint(prop, art.footprint)
  if (!line) return [prop.x * map.tileSize, (prop.x + footprint[0]) * map.tileSize, prop.y * map.tileSize]
  const [x, y] = roomPropFoot(map, [prop.x, prop.y], footprint)
  const { scale = 1, offset = [0, 0] } = prop
  const project = (u: number) => x + offset[0] + (u - art.anchor[0]) * scale * (prop.facing === 'left' ? -1 : 1)
  const a = project(line[0]), b = project(line[1])
  return [Math.min(a, b), Math.max(a, b), y + offset[1] + (line[2] - art.anchor[1]) * scale]
}

// Ignore narrow tips. Offer the first row supporting a third of the picture, or its widest row.
export function suggestedLine({ width, height, data }: RoomImage): StandLine {
  let best: StandLine = [0, width, 0], widest = 0
  for (let y = 0; y < height; y++) {
    let start = 0
    for (let x = 0; x <= width; x++) {
      if (x < width && data[(y * width + x) * 4 + 3] >= 128) continue
      if (x - start > widest) {
        widest = x - start
        best = [start, x, y]
      }
      start = x + 1
    }
    if (widest >= width / 3) break
  }
  return best
}

export function topGap({ width, height, data }: RoomImage, x: number, top: number, scale: number) {
  for (let y = 0; y < height; y++) {
    if (data[(y * width + x) * 4 + 3] >= 128) return Math.round((y - top) * scale)
  }
  return null
}
