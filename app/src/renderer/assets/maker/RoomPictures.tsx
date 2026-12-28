import { useLayoutEffect, useMemo, useRef } from 'react'
import { displayRect, pictureAt } from '../../../shared/display'
import type { MapPicture } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPictureImage } from '../../../shared/maker/room'
import { propLayerFrame, type RoomPropLayer } from '../../../shared/maker/propLayers'
import { roomImage, type RoomImage } from '../../../shared/maker/roomGround'
import { cropRoomPicture, lightRoomPicture, previewPicture, type RoomLight } from '../../../shared/maker/roomLight'
import { drawSmooth } from '../../gym/drawSmooth'
import type { EffectClock } from '../effects/effectClock'

// Downsample before CSS scaling. A canvas drawn at source size can skip thin details in Chrome.
export function useRoomCanvas(image: RoomImage, smooth: boolean, cssWidth: number, cssHeight: number) {
  const ref = useRef<HTMLCanvasElement>(null)
  const dpr = globalThis.devicePixelRatio || 1
  const width = smooth ? Math.max(1, Math.min(image.width, Math.round(cssWidth * dpr))) : image.width
  const height = smooth ? Math.max(1, Math.min(image.height, Math.round(cssHeight * dpr))) : image.height
  useLayoutEffect(() => {
    const picture = width === image.width && height === image.height ? image
      : previewPicture(image, image.width / width, { x: 0, y: 0, width, height }, false, image.height / height)
    ref.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(picture.data), width, height), 0, 0)
  }, [image, width, height])
  return { ref, width, height }
}

export function RoomBitmap({ image, at, zoom, opacity = 1, size = [image.width, image.height], joined, display }: {
  image: RoomImage; at: Point; zoom: number; opacity?: number; size?: Point; joined?: boolean | Point; display?: 'smooth'
}) {
  const bitmap = useRoomCanvas(image, display === 'smooth' && !joined, size[0] * zoom, size[1] * zoom)
  // Scale touching diamonds from one origin. A subpixel offset resolves nearest-pixel
  // ties consistently when two neighbouring canvases sample the same boundary.
  const bias = 1 / 256
  const scale = Array.isArray(joined) ? joined.join(',') : zoom
  const style = joined && !Number.isInteger(zoom)
    ? { left: 0, top: 0, transformOrigin: 'top left',
        transform: `translate(${bias}px, ${bias}px) scale(${scale}) translate(${at[0]}px, ${at[1]}px)` }
    : { width: size[0] * zoom, height: size[1] * zoom, left: at[0] * zoom, top: at[1] * zoom }
  return <canvas {...bitmap} aria-hidden="true" className="room-bitmap"
    style={{ ...style, opacity, imageRendering: display ? 'auto' : undefined }} />
}

export function roomPictureRect(picture: MapPicture, image: RoomPictureImage['image'], camera: Point) {
  const { x, y } = pictureAt({ x: picture.at[0], y: picture.at[1] }, { x: camera[0], y: camera[1] }, picture)
  const [, , width, height] = picture.crop ?? [0, 0, image.width, image.height]
  return displayRect({ width, height, anchor: { x: 0, y: 0 }, resolution: picture.resolution }, { x: x - camera[0], y: y - camera[1] })
}

type StripLook = {
  picture: MapPicture; camera: Point; lights: readonly RoomLight[]; brightness: number; lighting: number; opacity: number; zoom: number
  /** The left and right end of what the stage shows, where a repeating picture is carried on to. */
  span: Point
}

const still = [Infinity]

function pictureCanvas(image: RoomImage): OffscreenCanvas {
  const canvas = new OffscreenCanvas(image.width, image.height)
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  return canvas
}

/** The picture with `edge` pixels of its neighbors on both sides. */
function withNeighbors(image: RoomImage, edge: number): RoomImage {
  const wide = roomImage(image.width + 2 * edge, image.height)
  for (let y = 0; y < wide.height; y++) for (let x = 0; x < wide.width; x++) {
    const from = (y * image.width + ((x - edge) % image.width + image.width) % image.width) * 4
    wide.data.set(image.data.subarray(from, from + 4), (y * wide.width + x) * 4)
  }
  return wide
}

/** One picture, or one layer of a flowing one, with its copies side by side. `offset` and `step` are in the picture's pixels. */
function PictureStrip({ picture, frames, ends, offset, step, add, camera, span, lights, brightness, lighting, opacity, zoom, clock, playing }: StripLook & {
  frames: RoomImage[]; ends: readonly number[]; offset: Point; step: number; add: boolean; clock: EffectClock; playing: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { lit: receives, brightness: level, resolution = 1, repeat } = picture
  const smooth = picture.display === 'smooth'
  const corner = pictureAt({ x: picture.at[0], y: picture.at[1] }, { x: camera[0], y: camera[1] }, picture)
  const x = corner.x - camera[0] + offset[0] / resolution, y = corner.y - camera[1] + offset[1] / resolution
  const width = frames[0].width / resolution, height = frames[0].height / resolution, apart = step / resolution
  const first = repeat ? Math.floor((span[0] - x - width) / apart) + 1 : 0
  const copies = repeat ? Math.max(0, Math.ceil((span[1] - x) / apart) - first) : 1
  const left = repeat ? span[0] : Math.floor(x), top = Math.floor(y)
  const columns = repeat ? span[1] - span[0] : Math.ceil(x - left + width), rows = Math.ceil(y - top + height)
  // A shrunk copy ends inside a pixel, so that pixel needs the next copy's edge too.
  const edge = repeat && smooth && frames[0].width === step ? 2 * Math.ceil(resolution) : 0
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    let shown = -1
    const draw = () => {
      const frame = playing ? propLayerFrame(ends, clock.time()) : 0
      if (frame === shown) return
      shown = frame
      const image = edge ? withNeighbors(frames[frame], edge) : frames[frame]
      const look = (at: Point, near: readonly RoomLight[]) => pictureCanvas(
        lightRoomPicture(image, { lit: add ? false : receives, resolution, brightness: level }, at, near, brightness, lighting))
      let plain: OffscreenCanvas | undefined
      ctx.clearRect(0, 0, columns, rows)
      for (let copy = first; copy < first + copies; copy++) {
        const at = x + copy * apart
        const roomX = at + camera[0]
        const near = receives && !add ? lights.filter((light) => light.x + light.radius > roomX && light.x - light.radius < roomX + width) : []
        const source = near.length ? look([roomX - edge / resolution, y + camera[1]], near) : plain ??= look([0, 0], [])
        if (!smooth) {
          ctx.drawImage(source, at - left, y - top)
          continue
        }
        ctx.save()
        if (edge) {
          const from = Math.floor(at - left)
          ctx.beginPath()
          ctx.rect(from, 0, Math.floor(at + apart - left) - from, rows)
          ctx.clip()
        }
        drawSmooth(ctx, source, { x: 0, y: 0, width: image.width, height: image.height },
          { x: at - left - edge / resolution, y: y - top, width: image.width / resolution, height })
        ctx.restore()
      }
    }
    draw()
    if (playing && ends.length > 1) return clock.subscribe(draw)
  }, [frames, ends, add, receives, level, resolution, smooth, camera, lights, brightness, lighting, clock, playing, x, y, width, height, apart, edge, first, copies, left, top, columns, rows])
  return <canvas ref={canvas} aria-hidden="true" width={columns} height={rows} className="room-bitmap" data-picture={picture.id}
    style={{ opacity, left: left * zoom, top: top * zoom, width: columns * zoom, height: rows * zoom, ...(add && { mixBlendMode: 'plus-lighter' as const }) }} />
}

/** `flow`: the prop whose flowing layers the picture shows, when they can be read. */
export function RoomPictureBitmap({ source, flow, clock, playing, ...look }: StripLook & {
  source: RoomPictureImage; flow?: { image: RoomImage; layers?: RoomPropLayer[] }; clock: EffectClock; playing: boolean
}) {
  const { crop } = look.picture
  const strips = useMemo(() => {
    if (!flow?.layers) {
      const image = cropRoomPicture(source.image, crop)
      return [{ frames: [image], ends: still, offset: [0, 0] as Point, step: image.width, add: false }]
    }
    return flow.layers.map(({ sheet, cellWidth, cellHeight, columns, durations, x, y, blend }) => {
      let end = 0
      return {
        frames: durations.map((_, frame) => cropRoomPicture(sheet,
          [frame % columns * cellWidth, Math.floor(frame / columns) * cellHeight, cellWidth, cellHeight])),
        ends: durations.map((duration) => end += duration), offset: [x, y] as Point, step: flow.image.width, add: blend === 'add'
      }
    })
  }, [source.image, crop, flow])
  return strips.map((strip, index) => <PictureStrip key={index} {...look} {...strip} clock={clock} playing={playing} />)
}
