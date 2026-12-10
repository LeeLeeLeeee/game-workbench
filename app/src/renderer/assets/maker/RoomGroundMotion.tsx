import { useLayoutEffect, useRef } from 'react'
import type { GroundMotion } from '../../../shared/maker/groundMotion'
import type { Point } from '../../../shared/maker/projection'
import { propLayerFrame } from '../../../shared/maker/propLayers'
import { roomImage, type RoomImage } from '../../../shared/maker/roomGround'
import { lightRoomImage, mixRoomLight, type RoomLight } from '../../../shared/maker/roomLight'
import type { EffectClock } from '../effects/effectClock'

function canvasFor({ width, height, data }: RoomImage): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  return canvas
}

function roomGroundMask(base: RoomImage, frame: RoomImage): HTMLCanvasElement | null {
  if (base === frame) return null
  const mask = roomImage(base.width, base.height)
  for (let i = 0; i < mask.data.length; i += 4) {
    if (base.data[i] === frame.data[i] && base.data[i + 1] === frame.data[i + 1] &&
        base.data[i + 2] === frame.data[i + 2] && base.data[i + 3] === frame.data[i + 3]) mask.data[i + 3] = 255
  }
  return canvasFor(mask)
}

export function RoomGroundMotion({ image, motion, base, frame, clock, at, zoom, lights, brightness, lighting }: {
  image: RoomImage; motion: GroundMotion; base: RoomImage; frame: RoomImage; clock: EffectClock
  at: Point; zoom: number; lights: readonly RoomLight[]; brightness: number; lighting: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height } = base

  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const [w, h] = motion.block
    const groups = motion.groups.map(({ rows, durations, places }) => {
      let end = 0
      const ends = durations.map((duration) => end += duration)
      const shared = new Map<number, HTMLCanvasElement>()
      const strips = places.map(([x, y, row]) => {
        const near = lighting > 0 ? lights.filter(({ x: px, y: py, radius }) =>
          px + radius >= x && px - radius <= x + w && py + radius >= y && py - radius <= y + h) : []
        const cached = !near.length && shared.get(row)
        if (cached) return cached
        const strip = roomImage(w * durations.length, h)
        for (let k = 0; k < durations.length; k++) {
          let cut = roomImage(w, h)
          for (let j = 0; j < h; j++) {
            const start = (((rows[0] + row) * h + j) * image.width + k * w) * 4
            cut.data.set(image.data.subarray(start, start + w * 4), j * w * 4)
          }
          if (lighting > 0) cut = mixRoomLight(cut, lightRoomImage(cut, x, y, near, brightness), lighting)
          for (let j = 0; j < h; j++) {
            strip.data.set(cut.data.subarray(j * w * 4, (j + 1) * w * 4), (j * strip.width + k * w) * 4)
          }
        }
        const prepared = canvasFor(strip)
        if (!near.length) shared.set(row, prepared)
        return prepared
      })
      return { ends, places, strips, frame: -1 }
    })
    const mask = roomGroundMask(base, frame)
    context.imageSmoothingEnabled = false
    const draw = () => {
      const elapsed = clock.time()
      const cuts = groups.map(({ ends }) => propLayerFrame(ends, elapsed))
      if (groups.every((group, i) => group.frame === cuts[i])) return
      context.clearRect(0, 0, width, height)
      groups.forEach((group, i) => {
        group.frame = cuts[i]
        group.places.forEach(([x, y], j) => {
          context.drawImage(group.strips[j], group.frame * w, 0, w, h, x, y, w, h)
        })
      })
      if (!mask) return
      context.globalCompositeOperation = 'destination-in'
      context.drawImage(mask, 0, 0)
      context.globalCompositeOperation = 'source-over'
    }
    draw()
    return clock.subscribe(draw)
  }, [image, motion, base, frame, clock, width, height, lights, brightness, lighting])

  return <canvas ref={canvas} aria-hidden="true" width={width} height={height} className="room-bitmap room-ground-motion"
    style={{ width: width * zoom, height: height * zoom, left: at[0] * zoom, top: at[1] * zoom }} />
}
