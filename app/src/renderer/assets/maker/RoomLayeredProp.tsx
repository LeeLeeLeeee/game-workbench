import { useLayoutEffect, useMemo, useRef } from 'react'
import { paintedBounds } from '../../../shared/skillStage'
import type { RoomItemImage } from '../../../shared/maker/room'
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
  const width = Math.max(1, Math.round((layer.x + layer.cellWidth / (layer.effect?.resolution ?? 1)) * scaleX) - x)
  const height = Math.max(1, Math.round((layer.y + layer.cellHeight / (layer.effect?.resolution ?? 1)) * scaleY) - y)
  return { x, y, width, height }
}

function layerBounds(geometry: ReturnType<typeof layerGeometry>[], width: number, height: number) {
  const x = Math.min(0, ...geometry.map((layer) => layer.x))
  const y = Math.min(0, ...geometry.map((layer) => layer.y))
  return {
    x, y,
    width: Math.max(width, ...geometry.map((layer) => layer.x + layer.width)) - x,
    height: Math.max(height, ...geometry.map((layer) => layer.y + layer.height)) - y
  }
}

export function roomLayeredPropBounds(layers: RoomPropLayer[], width: number, height: number, source: RoomImage) {
  return layerBounds(layers.map((layer) => layerGeometry(layer, width / source.width, height / source.height)), width, height)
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

// Items have one row of equal-sized cuts. Freeze the visible center when the preview starts.
export function pickupCenter({ x, y, prop }: { x: number; y: number; prop: Pick<RoomItemImage, 'image' | 'layers'> }, elapsed?: number): Point {
  const layer = prop.layers?.[0]
  let image = prop.image
  if (layer && elapsed !== undefined) {
    let end = 0
    const cut = propLayerFrame(layer.durations.map(duration => end += duration), elapsed, layer.once)
    image = layerCut(layer, cut * layer.cellWidth, 0)
  }
  const bounds = paintedBounds(image.data, image, { frameWidth: image.width, frameHeight: image.height, frameCount: 1 })
  return [x + (bounds.x0 + bounds.x1) / 2, y + (bounds.y0 + bounds.y1) / 2]
}

export function RoomLayeredProp({ index, layers, offsetMs = 0, fallback, sourceWidth, sourceHeight, clock, playing, x, y, at, zoom,
  opacity, lights, brightness, lighting, display }: {
  /** The prop to find under the pointer by these pixels; an item is found by its icon. */
  index?: number; offsetMs?: number; layers: RoomPropLayer[]; fallback: RoomImage; sourceWidth: number; sourceHeight: number
  clock: EffectClock; playing: boolean; x: number; y: number; at: Point; zoom: number
  opacity: number; lights: readonly RoomLight[]; brightness: number; lighting: number; display?: 'smooth'
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scaleX = fallback.width / sourceWidth, scaleY = fallback.height / sourceHeight
  const geometry = useMemo(() => layers.map((layer) => {
    let end = 0
    const ends = layer.durations.map((duration) => end += duration)
    return { ...layer, ...layerGeometry(layer, scaleX, scaleY), ends }
  }), [layers, scaleX, scaleY])
  // Keep the same footprint on screen when switching between the baked picture and layers that extend past it.
  const { x: left, y: top, width, height } = layerBounds(geometry, fallback.width, fallback.height)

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
      display || layer.blend === 'normal' && lighting > 0 && (brightness !== 100 || lights.length > 0)
        ? document.createElement('canvas') : null)
    // A placed one-shot stays selectable as a still after its preview ends.
    const start = geometry.some(layer => layer.once && layer.effect) ? clock.time() : 0
    const draw = () => {
      const elapsed = clock.time() - start + offsetMs
      const next = geometry.map(({ ends, once, effect }) => once && effect && elapsed >= effect.cycle
        ? effect.still : propLayerFrame(ends, elapsed, once, effect))
      if (next.every((frame, i) => frame === frames[i])) return
      context.clearRect(0, 0, width, height)
      geometry.forEach((layer, i) => {
        const frame = next[i]
        if (frame < 0) { frames[i] = frame; return }
        const sx = frame % layer.columns * layer.cellWidth
        const sy = Math.floor(frame / layer.columns) * layer.cellHeight
        const dx = layer.x - left, dy = layer.y - top
        const cut = cuts[i]
        context.globalCompositeOperation = layer.blend === 'add' ? 'lighter' : 'source-over'
        if (cut) {
          if (frame !== frames[i]) {
            cut.width = layer.width
            cut.height = layer.height
            const image = scaleRoomSprite(layerCut(layer, sx, sy), cut.width, cut.height, display)
            const lit = layer.blend === 'normal' && lighting > 0 ? lightRoomImage(image, x + layer.x, y + layer.y, lights, brightness) : image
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
  }, [geometry, fallback, playing, opacity, clock, offsetMs, x, y, lights, brightness, lighting, left, top, width, height, display])

  return <canvas ref={canvas} aria-hidden="true" width={width} height={height} className="room-bitmap room-layered-prop" data-room-prop={index}
    style={{ opacity, imageRendering: display ? 'auto' : undefined, width: width * zoom, height: height * zoom, left: (at[0] + left) * zoom, top: (at[1] + top) * zoom }} />
}
