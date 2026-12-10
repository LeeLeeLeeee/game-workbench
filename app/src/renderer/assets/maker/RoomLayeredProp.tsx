import { useLayoutEffect, useMemo, useRef } from 'react'
import { propLayerFrame, type RoomPropLayer } from '../../../shared/maker/propLayers'
import type { Point } from '../../../shared/maker/projection'
import { roomImage, type RoomImage } from '../../../shared/maker/roomGround'
import { lightRoomImage, mixRoomLight, scaleRoomSprite, type RoomLight } from '../../../shared/maker/roomLight'
import type { EffectClock } from '../effects/effectClock'

const atlases = new WeakMap<RoomImage, HTMLCanvasElement>()

function imageData(image: RoomImage) {
  return new ImageData(new Uint8ClampedArray(image.data), image.width, image.height)
}

function atlas(image: RoomImage): HTMLCanvasElement {
  const cached = atlases.get(image)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d')?.putImageData(imageData(image), 0, 0)
  atlases.set(image, canvas)
  return canvas
}

function layerGeometry(layer: RoomPropLayer, scaleX: number, scaleY: number) {
  const x = Math.round(layer.x * scaleX), y = Math.round(layer.y * scaleY)
  const width = Math.max(1, Math.round((layer.x + layer.cellWidth) * scaleX) - x)
  const height = Math.max(1, Math.round((layer.y + layer.cellHeight) * scaleY) - y)
  let end = 0
  const ends = layer.durations.map((duration) => end += duration)
  return { ...layer, x, y, width, height, ends }
}

function layerCut(layer: RoomPropLayer, left: number, top: number): RoomImage {
  const { cellWidth, cellHeight, sheet } = layer
  const cut = roomImage(cellWidth, cellHeight)
  for (let y = 0; y < cellHeight; y++) {
    const start = ((top + y) * sheet.width + left) * 4
    cut.data.set(sheet.data.subarray(start, start + cellWidth * 4), y * cellWidth * 4)
  }
  return cut
}

export function RoomLayeredProp({ layers, fallback, sourceWidth, sourceHeight, clock, playing, x, y, at, zoom,
  opacity, lights, brightness, lighting }: {
  layers: RoomPropLayer[]; fallback: RoomImage; sourceWidth: number; sourceHeight: number
  clock: EffectClock; playing: boolean; x: number; y: number; at: Point; zoom: number
  opacity: number; lights: readonly RoomLight[]; brightness: number; lighting: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scaleX = fallback.width / sourceWidth, scaleY = fallback.height / sourceHeight
  const geometry = useMemo(() => layers.map((layer) => layerGeometry(layer, scaleX, scaleY)), [layers, scaleX, scaleY])
  // Keep the same footprint on screen when switching between the baked picture and layers that extend past it.
  const left = Math.min(0, ...geometry.map((layer) => layer.x))
  const top = Math.min(0, ...geometry.map((layer) => layer.y))
  const width = Math.max(fallback.width, ...geometry.map((layer) => layer.x + layer.width)) - left
  const height = Math.max(fallback.height, ...geometry.map((layer) => layer.y + layer.height)) - top

  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)
    if (!opacity) return
    if (!playing) {
      context.putImageData(imageData(fallback), -left, -top)
      return
    }
    context.imageSmoothingEnabled = false
    const frames = geometry.map(() => -1)
    const cuts = geometry.map((layer) =>
      layer.blend === 'normal' && lighting > 0 && (brightness !== 100 || lights.length > 0)
        ? document.createElement('canvas') : null)
    const draw = () => {
      const elapsed = clock.time()
      const next = geometry.map(({ ends }) => propLayerFrame(ends, elapsed))
      if (next.every((frame, i) => frame === frames[i])) return
      context.clearRect(0, 0, width, height)
      geometry.forEach((layer, i) => {
        const frame = next[i]
        const sx = frame % layer.columns * layer.cellWidth
        const sy = Math.floor(frame / layer.columns) * layer.cellHeight
        const dx = layer.x - left, dy = layer.y - top
        const cut = cuts[i]
        context.globalCompositeOperation = layer.blend === 'add' ? 'lighter' : 'source-over'
        if (cut) {
          if (frame !== frames[i]) {
            cut.width = layer.width
            cut.height = layer.height
            const image = scaleRoomSprite(layerCut(layer, sx, sy), cut.width, cut.height)
            const lit = lightRoomImage(image, x + layer.x, y + layer.y, lights, brightness)
            cut.getContext('2d')?.putImageData(imageData(mixRoomLight(image, lit, lighting)), 0, 0)
          }
          context.drawImage(cut, dx, dy)
        } else {
          context.drawImage(atlas(layer.sheet), sx, sy, layer.cellWidth, layer.cellHeight, dx, dy, layer.width, layer.height)
        }
        frames[i] = frame
      })
    }
    draw()
    if (geometry.some(({ ends }) => ends.length > 1)) return clock.subscribe(draw)
  }, [geometry, fallback, playing, opacity, clock, x, y, lights, brightness, lighting, left, top, width, height])

  return <canvas ref={canvas} aria-hidden="true" width={width} height={height} className="room-bitmap room-layered-prop"
    style={{ opacity, width: width * zoom, height: height * zoom, left: (at[0] + left) * zoom, top: (at[1] + top) * zoom }} />
}
