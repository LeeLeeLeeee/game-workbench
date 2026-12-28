import type { MapProp } from '../../../shared/maker/map'
import { standSurface, type RoomPlacement, type RoomPropImage } from '../../../shared/maker/room'
import type { RoomImage } from '../../../shared/maker/roomGround'

export type StandLine = NonNullable<MapProp['standLine']>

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

/** A redrawn picture can leave the line hanging in the air or past the edge. `slack`: in picture pixels. */
export function lineOff({ width, height, data }: RoomImage, [left, right, top]: StandLine, slack: number) {
  if (right > width || top >= height) return true
  let held = 0
  for (let x = left; x < right; x++) {
    for (let y = Math.max(0, top - slack); y <= Math.min(height - 1, top + slack); y++) {
      if (data[(y * width + x) * 4 + 3] < 128) continue
      held++
      break
    }
  }
  return held * 2 < right - left
}

/** Sets or clears the line, and takes along those who stood on the old surface. */
export function withStandLine(map: RoomPlacement, index: number, art: RoomPropImage, line?: StandLine): RoomPlacement {
  const prop = map.props[index]
  const [left, right, top] = standSurface(map, prop, art)
  const next = { ...prop, standLine: line }
  const [from, to, y] = standSurface(map, next, art)
  return { ...map, props: map.props.map((p, i) => i === index ? next : p),
    actors: map.actors.map(actor => {
      const [x, foot] = actor.at
      return x >= left && x < right && Math.abs(foot - top) <= 1 && x >= from && x < to ? { ...actor, at: [x, Math.floor(y)] } : actor
    }) }
}
