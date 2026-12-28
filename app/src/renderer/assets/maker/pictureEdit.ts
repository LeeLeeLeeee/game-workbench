import { MAX_RESOLUTION, pictureAt } from '../../../shared/display'
import { MAX_FRONT_PARALLAX, type MapPicture } from '../../../shared/maker/map'
import type { RoomPictureImage, RoomPlacement } from '../../../shared/maker/room'
import type { Point } from '../../../shared/maker/projection'

export type PictureEdge = 'left' | 'right' | 'top' | 'bottom'
type Size = { width: number; height: number }

// A fixed sky covers the camera wherever it moves. Tile it only when viewing the whole room.
export function overviewPicture(picture: MapPicture): MapPicture {
  if (!picture.background || picture.layer !== 'back' || picture.order !== 0 || picture.parallax !== 0 || picture.repeat) return picture
  return { ...picture, repeat: 'x' }
}

/** The smallest part of a picture an edge can leave, in the picture's own pixels. */
const MIN_PART = 8
/** How far past the picture's end its side must go before the picture is carried on, in room pixels. */
const CARRY_ON = 8
/** What a picture nearly as large as the room lines up with, when it is dropped by hand. */
const NEARLY = 0.9

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** A side pulled by `delta` room pixels: inward cuts the picture, outward gives the cut part back and then carries it on. */
export function dragPictureEdge(picture: MapPicture, image: Size, edge: PictureEdge, delta: number): MapPicture {
  const axis = edge === 'left' || edge === 'right' ? 0 : 1
  const start = edge === 'left' || edge === 'top'
  const scale = picture.resolution ?? 1
  const full = axis === 0 ? image.width : image.height
  const part = picture.crop ?? [0, 0, image.width, image.height]
  const from = part[axis], size = part[axis + 2]
  const wanted = (start ? -delta : delta) * scale
  const spare = start ? from : full - from - size
  const carried = axis === 0 && wanted - (picture.prop ? 0 : spare) > CARRY_ON * scale
  // A flowing prop has no part of a file to cut.
  const grown = picture.prop ? 0 : clamp(Math.round(wanted), Math.min(0, MIN_PART - size), spare)
  if (!grown && (!carried || picture.repeat)) return picture
  const { crop: _crop, repeat: _repeat, ...rest } = picture
  const crop: [number, number, number, number] = [...part]
  crop[axis + 2] = size + grown
  const at: Point = [...picture.at]
  if (start) {
    crop[axis] = from - grown
    at[axis] -= Math.round(grown / scale)
  }
  const whole = crop[2] === image.width && crop[3] === image.height
  return { ...rest, at, ...((carried || picture.repeat) && { repeat: 'x' as const }), ...(!whole && { crop }) }
}

/** The corner pulled to `width` room pixels. A picture is never drawn larger than its file. */
export function resizePicture(picture: MapPicture, image: Size, width: number): MapPicture {
  const { resolution: _, ...rest } = picture
  const resolution = Math.round(clamp((picture.crop?.[2] ?? image.width) / Math.max(1, width), 1, MAX_RESOLUTION) * 100) / 100
  if (resolution === (picture.resolution ?? 1)) return picture
  return { ...rest, display: 'smooth', ...(resolution > 1 && { resolution }) }
}

export const pictureSpeedLimit = (layer: MapPicture['layer']): number => layer === 'front' ? MAX_FRONT_PARALLAX : 1

/** How many cells the picture passes while the screen moves one, in steps of 0.05. */
export function pictureSpeed(picture: MapPicture, speed: number): MapPicture {
  const { parallax: _, ...rest } = picture
  const next = Math.round(clamp(speed, picture.background && picture.layer === 'front' ? 1 : 0, pictureSpeedLimit(picture.layer)) * 20) / 20
  return next === 1 ? rest : { ...rest, parallax: next }
}

export function pictureLayer(picture: MapPicture, layer: MapPicture['layer']): MapPicture {
  const target = layer === 'front' ? pictureBrightness(picture, 100) : picture
  return pictureSpeed({ ...target, layer }, picture.parallax ?? 1)
}

export function pictureBrightness(picture: MapPicture, value: number): MapPicture {
  const { brightness: _, ...rest } = picture
  return value === 100 ? rest : { ...rest, brightness: value }
}

export function backgroundBrightness(pictures: MapPicture[], assetId: string, value: number): MapPicture[] {
  return pictures.map(row => row.background?.assetId === assetId && row.layer === 'back' ? pictureBrightness(row, value) : row)
}

/** Where a picture dropped with its middle at `point` goes: lined up with the room when it is about as large. */
export function dropPicture(point: Point, size: Point, room: Point): Point {
  return [0, 1].map((axis) => {
    const at = Math.round(point[axis] - size[axis] / 2)
    const end = room[axis] - size[axis]
    if (size[axis] >= room[axis] * NEARLY) return size[axis] > room[axis] ? Math.round(end / 2) : 0
    const near = room[axis] * (1 - NEARLY)
    if (Math.abs(at) <= near) return 0
    return Math.abs(at - end) <= near ? Math.round(end) : at
  }) as Point
}

export function changeRoomPicture(pictures: MapPicture[], next: MapPicture, single: boolean): MapPicture[] {
  const before = pictures.find(row => row.id === next.id)
  return pictures.map(row => {
    if (row.id === next.id) return next
    if (single || !before?.background || row.background?.assetId !== before.background.assetId) return row
    return { ...row, at: [row.at[0] + next.at[0] - before.at[0], row.at[1] + next.at[1] - before.at[1]] }
  })
}

/** Keep the anchor, display scale and crop. The new file gets its own id so undo can still draw the original. */
export function replaceSingleBackground(pictures: MapPicture[], id: string, next: MapPicture, size: Size, choose = false): MapPicture[] {
  const old = pictures.find(row => row.id === id)
  const source = next.singleBackground
  const prior = old?.singleBackground
  const valid = prior ? source && source.libraryId === prior.libraryId && source.assetId === prior.assetId &&
    source.exportVersion > prior.exportVersion : choose
  if (!old || !source || !valid) {
    throw new Error('선택한 배경의 새 판을 확인할 수 없습니다. 방 그림을 다시 여세요.')
  }
  const [x, y, w, h] = old.crop ?? [0, 0, 0, 0]
  if (x + w > size.width || y + h > size.height) throw new Error('잘라 쓰는 부분이 새 판보다 큽니다. 먼저 그림의 가장자리를 조절하세요.')
  return pictures.map(row => row.id === id ? { ...row, id: next.id, file: next.file, singleBackground: { ...source, slot: prior?.slot ?? id } } : row)
}

export function placeBackground(pictures: MapPicture[], incoming: MapPicture[], heights: Record<string, number>): MapPicture[] {
  const assetId = incoming[0].background!.assetId
  const others = pictures.filter(row => row.background?.assetId !== assetId)
  const limit = Math.min(3, ...others.filter(row => row.layer === 'back').map(row => row.order))
  const previous = new Map(pictures.filter(row => row.background?.assetId === assetId).map(row => [row.background!.layer, row]))
  const layers = incoming.map(row => {
    const old = previous.get(row.background!.layer)
    const placed = { ...row, order: Math.min(limit, row.order) }
    if (!old) return placed
    const delta = row === incoming[0] ? heights[old.id] - heights[row.id] : 0
    const kept = placed.layer === 'back' ? pictureBrightness(placed, old.brightness ?? 100) : placed
    return pictureSpeed({ ...kept, at: [old.at[0], old.at[1] + delta] }, old.parallax ?? 1)
  })
  return [...layers, ...others]
}

export function roomFitsScreen({ size, tileSize }: Pick<RoomPlacement, 'size' | 'tileSize'>, screen: Point) {
  return size[0] <= Math.ceil(screen[0] / tileSize) && size[1] <= Math.ceil(screen[1] / tileSize)
}

export function bottomCamera(room: number, screen: number) {
  return Math.round(room >= screen ? room - screen : (room - screen) / 2)
}

/** Compare painted rows with the body above each ledge while that body is in view. */
export function backgroundWarnings(room: RoomPlacement, sources: Record<string, RoomPictureImage>, screen: Point, body: number) {
  const hidden: NonNullable<MapPicture['background']>[] = []
  const covered: { id: string; feet: Point[]; lower: number | null }[] = []
  const tile = room.tileSize
  const maxY = bottomCamera(room.size[1] * tile, screen[1])
  const maxX = bottomCamera(room.size[0] * tile, screen[0])
  for (const row of room.pictures ?? []) {
    if (!row.background || row.repeat && row.layer !== 'front') continue
    const image = sources[row.id]?.image
    if (!image) continue
    const [sx, sy, width, height] = row.crop ?? [0, 0, image.width, image.height]
    const speed = row.parallax ?? 1
    const scale = row.resolution ?? 1
    const origin = { x: row.at[0], y: row.at[1] }
    const start = Math.min(0, maxX) * speed - origin.x
    const stop = maxX * speed + screen[0] - origin.x
    const painted = (y: number, x: number) => image.data[((y + sy) * image.width + x + sx) * 4 + 3]
    function hits(y: number, from: number, to: number) {
      const first = Math.floor(from * scale)
      const last = Math.ceil(to * scale)
      const left = row.repeat ? first : Math.max(first, 0)
      const right = row.repeat ? Math.min(last, first + width) : Math.min(last, width)
      for (let i = left; i < right; i++) {
        if (painted(y, row.repeat ? (i % width + width) % width : i)) return true
      }
      return false
    }
    if (!row.repeat && !Array.from({ length: height }, (_, y) => y).some(y => hits(y, start, stop))) {
      hidden.push(row.background)
      continue
    }
    if (row.layer !== 'front') continue
    const feet: Point[] = []
    // For each visible body, project its swept rectangle back into the source PNG.
    function overlaps(offset: number) {
      let lower = 0
      for (let y = 1; y < room.pass.length; y++) {
        const foot = y * tile
        const low = Math.max(Math.min(0, maxY), foot - screen[1])
        const high = Math.min(maxY, foot - body)
        if (low > high) continue
        const top = pictureAt(origin, { x: 0, y: high }, row).y + offset
        const bottom = pictureAt(origin, { x: 0, y: low }, row).y + offset
        const first = Math.max(0, Math.floor((foot - body - bottom) * scale))
        const last = Math.min(height, Math.ceil((foot - top) * scale))
        if (first >= last) continue
        for (let x = 0; x < room.pass[y].length; x++) {
          if (!'#='.includes(room.pass[y][x]) || room.pass[y - 1][x] !== '.') continue
          const left = x * tile
          const a = Math.max(Math.min(0, maxX), left + tile - screen[0])
          const b = Math.min(maxX, left)
          if (a > b) continue
          const from = left - pictureAt(origin, { x: a, y: 0 }, row).x
          const to = left + tile - pictureAt(origin, { x: b, y: 0 }, row).x
          for (let line = first; line < last; line++) {
            if (!hits(line, from, to)) continue
            if (offset) return 1
            feet.push([left, foot])
            lower = Math.max(lower, Math.ceil(foot - top - line / scale))
            break
          }
        }
      }
      return lower
    }
    const lower = overlaps(0)
    if (lower) covered.push({ id: row.id, feet, lower: overlaps(lower) ? null : lower })
  }
  return { hidden, covered }
}
