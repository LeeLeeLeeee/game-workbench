import { MAX_RESOLUTION } from '../../../shared/display'
import { MAX_FRONT_PARALLAX, type MapPicture } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'

export type PictureEdge = 'left' | 'right' | 'top' | 'bottom'
type Size = { width: number; height: number }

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
  const next = Math.round(clamp(speed, 0, pictureSpeedLimit(picture.layer)) * 20) / 20
  return next === 1 ? rest : { ...rest, parallax: next }
}

export function pictureLayer(picture: MapPicture, layer: MapPicture['layer']): MapPicture {
  return pictureSpeed({ ...picture, layer }, picture.parallax ?? 1)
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
