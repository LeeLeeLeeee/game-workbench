// The room stage must match godot/addons/workbench_play/map.gd pixel for pixel (tests/e2e/room-light.spec.ts).
import rules from './roomLightRules.json'
import type { PropLight } from './prop'
import { compositeRoomImage, roomImage, type RoomImage } from './roomGround'

type RoomShape = { view: string; size: readonly [number, number] | number[]; tileSize: number }

/**
 * The room look this app draws and godot/addons/workbench_play/map.gd's LIGHT_API (room brightness, light props, outside
 * floor, wall silhouettes). A game whose map.gd lacks it would load the map but drop the lights.
 */
export const ROOM_LIGHT_API = 1

/** map.gd darkens on the CPU with GDScript's 64-bit floats and roundi, like Math.round here. */
const OUTSIDE = rules.outsideFloor

/**
 * Quarter rooms continue their floor, darker, outside the diamond so the front low walls stand on ground.
 * `stage` is the ground as the stage shows it (with shadows); the copies come from the plain `ground`, as in Godot.
 * The result covers the rectangle (left, top, width, height) of room pixels, by default the ground's own.
 */
export function roomOutsideFloor(stage: RoomImage, map: RoomShape, ground: RoomImage = stage,
  left = 0, top = 0, width = stage.width, height = stage.height): RoomImage {
  if (map.view !== 'quarter') return stage
  const [columns, rows] = map.size
  const half = map.tileSize / 2, quarter = map.tileSize / 4
  const dark = roomImage(ground.width, ground.height)
  for (let i = 0; i < ground.data.length; i += 4) {
    for (let c = 0; c < 3; c++) dark.data[i + c] = Math.round(ground.data[i + c] * OUTSIDE)
    dark.data[i + 3] = ground.data[i + 3]
  }
  const image = roomImage(width, height)
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    if (i === 0 && j === 0) continue
    compositeRoomImage(image, dark, i * columns * half - j * rows * half - left, i * columns * quarter + j * rows * quarter - top)
  }
  compositeRoomImage(image, stage, -left, -top)
  return image
}

/** A light in room pixels: where it shines from, its color times its energy, and its radius. */
export interface RoomLight { x: number; y: number; color: [number, number, number]; radius: number }
type LitSprite = { kind: string; x: number; y: number; width: number; prop: { image: RoomImage; light?: PropLight } }

/** Lights of the placed light props and the door frames on show, at the same spot map.gd puts its PointLight2D. */
export function roomLights(sprites: readonly LitSprite[]): RoomLight[] {
  return sprites.flatMap(({ kind, x, y, width, prop: { image, light } }) => {
    if ((kind !== 'prop' && kind !== 'exit') || !light) return []
    const scale = width / image.width
    const hex = Number.parseInt(light.color.slice(1), 16)
    const color = [hex >> 16, (hex >> 8) & 255, hex & 255].map((value) => value / 255 * rules.lightEnergy) as RoomLight['color']
    return [{ x: x + light.at[0] * scale, y: y + light.at[1] * scale, color, radius: light.radius }]
  })
}

/**
 * The room's brightness (CanvasModulate) and lights (PointLight2D without normal maps) over one picture drawn at
 * (left, top), as Godot computes it for each screen pixel (docs/asset-light-preview.md):
 * rgb = round(255 · clamp(C · (brightness + Σ color · energy · att))), att = round(255 · clamp(1 − d ÷ (radius − 0.5))) ÷ 255.
 * Lights are flattened to quarter-view ellipses: d = hypot(dx, dy ÷ lightFlatten). Each light only visits the pixels
 * inside its ellipse's box, so a large room with a few lights stays cheap.
 */
export function lightRoomImage(image: RoomImage, left: number, top: number, lights: readonly RoomLight[], brightness = 100): RoomImage {
  if (brightness === 100 && lights.length === 0) return image
  const { width, height, data } = image
  const ambient = brightness / 100
  const sum = lights.length ? new Float64Array(width * height * 3).fill(ambient) : undefined
  if (sum) for (const light of lights) {
    const reach = light.radius - 0.5
    const x0 = Math.max(0, Math.floor(light.x - reach - left)), x1 = Math.min(width, Math.ceil(light.x + reach - left) + 1)
    const y0 = Math.max(0, Math.floor(light.y - reach * rules.lightFlatten - top)), y1 = Math.min(height, Math.ceil(light.y + reach * rules.lightFlatten - top) + 1)
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
      const distance = Math.hypot(left + px + 0.5 - light.x, (top + py + 0.5 - light.y) / rules.lightFlatten)
      const att = Math.round(Math.min(1, Math.max(0, 1 - distance / reach)) * 255) / 255
      if (att === 0) continue
      const s = (py * width + px) * 3
      for (let c = 0; c < 3; c++) sum[s + c] += light.color[c] * att
    }
  }
  const out = roomImage(width, height)
  for (let p = 0; p < width * height; p++) {
    const i = p * 4
    if (data[i + 3] === 0) continue
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(255 * Math.min(1, Math.max(0, data[i + c] / 255 * (sum?.[p * 3 + c] ?? ambient))))
    out.data[i + 3] = data[i + 3]
  }
  return out
}

/** A sprite drawn `width` × `height` on the stage, scaled with nearest pixels like roomPreview, then lit per screen pixel. */
export function lightRoomSprite(image: RoomImage, x: number, y: number, width: number, height: number, lights: readonly RoomLight[], brightness = 100): RoomImage {
  if (image.width === width && image.height === height) return lightRoomImage(image, x, y, lights, brightness)
  const scaled = roomImage(width, height)
  for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) {
    const i = (Math.floor((dy + 0.5) * image.height / height) * image.width + Math.floor((dx + 0.5) * image.width / width)) * 4
    scaled.data.set(image.data.subarray(i, i + 4), (dy * width + dx) * 4)
  }
  return lightRoomImage(scaled, x, y, lights, brightness)
}

type PreviewSprite = LitSprite & { height: number; prop: { image: RoomImage; light?: PropLight } }

/**
 * The saved room picture with the outside floor and the lights, in the stage's order (and map.py render_preview's):
 * outside floor under the shaded ground, every layer lit on its own, sprites over it in their order.
 */
export function roomLitPreview(shaded: RoomImage, ground: RoomImage, map: RoomShape & { brightness?: number },
  sprites: readonly PreviewSprite[]): { image: RoomImage; geometry: { size: [number, number]; origin: [number, number] } } {
  const left = Math.min(0, ...sprites.map((p) => p.x)), top = Math.min(0, ...sprites.map((p) => p.y))
  const width = Math.max(shaded.width, ...sprites.map((p) => p.x + p.width)) - left
  const height = Math.max(shaded.height, ...sprites.map((p) => p.y + p.height)) - top
  const quarter = map.view === 'quarter'
  const lights = quarter ? roomLights(sprites) : []
  const brightness = quarter ? map.brightness ?? 100 : 100
  let image = roomImage(width, height)
  if (quarter) image = lightRoomImage(roomOutsideFloor(shaded, map, ground, left, top, width, height), left, top, lights, brightness)
  else compositeRoomImage(image, shaded, -left, -top)
  for (const sprite of sprites) {
    compositeRoomImage(image, lightRoomSprite(sprite.prop.image, sprite.x, sprite.y, sprite.width, sprite.height, lights, brightness), sprite.x - left, sprite.y - top)
  }
  return { image, geometry: { size: [width, height], origin: [-left || 0, -top || 0] } }
}
