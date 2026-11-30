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
 */
export function roomOutsideFloor(stage: RoomImage, map: RoomShape, ground: RoomImage = stage): RoomImage {
  if (map.view !== 'quarter') return stage
  const [columns, rows] = map.size
  const half = map.tileSize / 2, quarter = map.tileSize / 4
  const dark = roomImage(ground.width, ground.height)
  for (let i = 0; i < ground.data.length; i += 4) {
    for (let c = 0; c < 3; c++) dark.data[i + c] = Math.round(ground.data[i + c] * OUTSIDE)
    dark.data[i + 3] = ground.data[i + 3]
  }
  const image = roomImage(ground.width, ground.height)
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    if (i === 0 && j === 0) continue
    compositeRoomImage(image, dark, i * columns * half - j * rows * half, i * columns * quarter + j * rows * quarter)
  }
  compositeRoomImage(image, stage, 0, 0)
  return image
}

/** A light in room pixels: where it shines from, its color times its energy, and its radius. */
export interface RoomLight { x: number; y: number; color: [number, number, number]; radius: number }
type LitSprite = { kind: string; x: number; y: number; width: number; prop: { image: RoomImage; light?: PropLight } }

/** Lights of the placed light props (not door frames), at the same spot map.gd puts its PointLight2D. */
export function roomLights(sprites: readonly LitSprite[]): RoomLight[] {
  return sprites.flatMap(({ kind, x, y, width, prop: { image, light } }) => {
    if (kind !== 'prop' || !light) return []
    const scale = width / image.width
    const hex = Number.parseInt(light.color.slice(1), 16)
    const color = [hex >> 16, (hex >> 8) & 255, hex & 255].map((value) => value / 255 * rules.lightEnergy) as RoomLight['color']
    return [{ x: x + light.at[0] * scale, y: y + light.at[1] * scale, color, radius: light.radius }]
  })
}

/**
 * The room's brightness (CanvasModulate) and lights (PointLight2D without normal maps) over one picture drawn at
 * (left, top) and `scale` times its size, as Godot computes it (docs/asset-light-preview.md):
 * rgb = round(255 · clamp(C · (brightness + Σ color · energy · att))), att = round(255 · clamp(1 − d ÷ (radius − 0.5))) ÷ 255.
 * Lights are flattened to quarter-view ellipses: d = hypot(dx, dy ÷ lightFlatten).
 */
export function lightRoomImage(image: RoomImage, left: number, top: number, lights: readonly RoomLight[], brightness = 100, scale = 1): RoomImage {
  if (brightness === 100 && lights.length === 0) return image
  const out = roomImage(image.width, image.height)
  const ambient = brightness / 100
  for (let py = 0; py < image.height; py++) for (let px = 0; px < image.width; px++) {
    const i = (py * image.width + px) * 4
    if (image.data[i + 3] === 0) continue
    const sum = [ambient, ambient, ambient]
    const wx = left + (px + 0.5) * scale, wy = top + (py + 0.5) * scale
    for (const light of lights) {
      const distance = Math.hypot(wx - light.x, (wy - light.y) / rules.lightFlatten)
      const att = Math.round(Math.min(1, Math.max(0, 1 - distance / (light.radius - 0.5))) * 255) / 255
      for (let c = 0; c < 3; c++) sum[c] += light.color[c] * att
    }
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(255 * Math.min(1, Math.max(0, image.data[i + c] / 255 * sum[c])))
    out.data[i + 3] = image.data[i + 3]
  }
  return out
}
