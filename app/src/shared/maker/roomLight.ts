// The room stage must match godot/addons/workbench_play/map.gd pixel for pixel (tests/e2e/room-light.spec.ts).
import rules from './roomLightRules.json'
import { isDesignBackground, outsideCells, roomPictureOrder, type MapPicture, type MapTerrain } from './map'
import type { Point } from './projection'
import type { PropLight } from './prop'
import { compositeRoomImage, roomImage, type RoomImage } from './roomGround'
import type { RoomPictureImage } from './room'

type RoomShape = {
  brightOutside?: boolean
  view: string; size: readonly [number, number] | number[]; tileSize: number
  terrain?: readonly (readonly string[])[]; terrains?: readonly MapTerrain[]; heights?: readonly string[]
}

/**
 * The room look this app draws and godot/addons/workbench_play/map.gd's LIGHT_API (room brightness, light props, outside
 * floor, wall silhouettes). A game whose map.gd lacks it would load the map but drop the lights.
 */
export const ROOM_LIGHT_API = 1
export const OUTSIDE_API = 1

/** map.gd darkens on the CPU with GDScript's 64-bit floats and roundi, like Math.round here. */
const OUTSIDE = rules.outsideFloor

// Repeat a mirrored rectangle from the middle of a plain cell. Changing cells
// would splice unrelated parts of the room's baked light at each diamond.
function mirrored(p: number, length: number): number {
  const q = ((p % (2 * length)) + 2 * length) % (2 * length)
  return Math.min(q, 2 * length - 1 - q)
}

/** Sample the same place in a plain floor cell and fade with distance from the room, as in map.gd. */
function drawOutsideGround(image: RoomImage, ground: RoomImage, map: RoomShape, cells: Point[], left: number, top: number): void {
  const [columns, rows] = map.size
  const tile = map.tileSize, twice = 2 * tile
  const [hashX, hashY] = rules.outsideHash
  const fade = map.brightOutside ? rules.brightOutsideFade : rules.outsideFade
  const last = fade.length - 1
  const smooth = ground.display === 'smooth'
  const [ax, ay] = cells[Math.floor(cells.length / 2)]
  const startX = (ax - ay + rows) * tile / 2 - tile / 4
  const startY = (ax + ay) * tile / 4 + Math.floor(tile / 8)
  const center = ((startY + Math.floor(tile / 8)) * ground.width + startX + tile / 4) * 4
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const px = left + x, py = top + y
    const u = 2 * px + 4 * py + 3 - rows * tile, v = 4 * py - 2 * px + 1 + rows * tile
    const cx = Math.floor(u / twice), cy = Math.floor(v / twice)
    const distance = Math.max(-u, u - twice * columns, -v, v - twice * rows)
    if (distance < (smooth ? -9 : 0)) continue
    let sx: number, sy: number
    if (smooth) {
      sx = startX + mirrored(px, tile / 2)
      sy = startY + mirrored(py, tile / 4)
    } else {
      const [qx, qy] = cells[(((cx * hashX) ^ (cy * hashY)) & 0xffff) % cells.length]
      sx = px + (qx - qy - cx + cy) * tile / 2
      sy = py + (qx + qy - cx - cy) * tile / 4
    }
    if (sx < 0 || sy < 0 || sx >= ground.width || sy >= ground.height) continue
    const from = (sy * ground.width + sx) * 4, alpha = ground.data[from + 3]
    if (!alpha) continue
    const step = Math.floor(distance / twice)
    const factor = distance < 0 ? fade[0] : step < last ? fade[step] + (fade[step + 1] - fade[step]) * ((distance - step * twice) / twice) : fade[last]
    const to = (y * image.width + x) * 4
    for (let c = 0; c < 3; c++) {
      const value = smooth ? Math.round((ground.data[from + c] + 3 * ground.data[center + c]) / 4) : ground.data[from + c]
      image.data[to + c] = Math.round(value * factor)
    }
    image.data[to + 3] = alpha
  }
}

function drawOutsideCopies(image: RoomImage, ground: RoomImage, map: RoomShape, left: number, top: number, insideOnly: boolean): void {
  const [columns, rows] = map.size
  const half = map.tileSize / 2, quarter = map.tileSize / 4
  const twice = 2 * map.tileSize
  const includes = insideOnly ? (x: number, y: number) => {
    const px = left + x, py = top + y
    const u = 2 * px + 4 * py + 3 - rows * map.tileSize, v = 4 * py - 2 * px + 1 + rows * map.tileSize
    return u >= 0 && v >= 0 && u < twice * columns && v < twice * rows
  } : undefined
  const factor = map.brightOutside && !insideOnly ? rules.brightOutsideFade[0] : OUTSIDE
  const dark = roomImage(ground.width, ground.height)
  for (let i = 0; i < ground.data.length; i += 4) {
    for (let c = 0; c < 3; c++) dark.data[i + c] = Math.round(ground.data[i + c] * factor)
    dark.data[i + 3] = ground.data[i + 3]
  }
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    if (i === 0 && j === 0) continue
    compositeRoomImage(image, dark, i * columns * half - j * rows * half - left, i * columns * quarter + j * rows * quarter - top, includes)
  }
}

/**
 * Quarter rooms continue their floor, darker, outside the diamond. The outside samples come from the plain `ground`;
 * `stage` is drawn over them. The rectangle is in room pixels, by default the ground's own.
 */
export function roomOutsideFloor(stage: RoomImage, map: RoomShape, ground: RoomImage = stage,
  left = 0, top = 0, width = stage.width, height = stage.height, modern = false, exteriorOpacity = 1, interiorOpacity = 1, combinedGround?: Pick<RoomImage, 'width' | 'height'>): RoomImage {
  if (map.view !== 'quarter') return stage
  const cells = modern ? outsideCells(map) : []
  const image = roomImage(width, height)
  if (cells.length) drawOutsideGround(image, ground, map, cells, left, top)
  if (!cells.length || ground.display !== 'smooth') drawOutsideCopies(image, ground, map, left, top, cells.length > 0)
  if (exteriorOpacity !== 1 || interiorOpacity !== 1) {
    const [columns, rows] = map.size
    const tile = map.tileSize
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const px = left + x, py = top + y
      const u = 2 * px + 4 * py + 3 - rows * tile, v = 4 * py - 2 * px + 1 + rows * tile
      const inside = u >= 0 && v >= 0 && u < 2 * tile * columns && v < 2 * tile * rows
      const alpha = (y * width + x) * 4 + 3
      image.data[alpha] = Math.round(image.data[alpha] * (inside ? interiorOpacity : exteriorOpacity))
    }
  }
  // The legacy combined ground already supplies the copies in its own rectangle.
  if (combinedGround) {
    const start = Math.max(0, -left), end = Math.min(width, combinedGround.width - left)
    for (let y = Math.max(0, -top); start < end && y < Math.min(height, combinedGround.height - top); y++) {
      image.data.fill(0, (y * width + start) * 4, (y * width + end) * 4)
    }
  }
  compositeRoomImage(image, stage, -left, -top)
  return image
}

/**
 * A light in room pixels: where it shines from, its color times its energy, and its radius. flatten squeezes it upright:
 * quarter rooms lie on the floor (rules.lightFlatten), side rooms face the camera (1, a circle), as map.gd's PointLight2D.
 */
export interface RoomLight { x: number; y: number; color: [number, number, number]; radius: number; flatten: number }
type LitSprite = { switchedLight?: boolean; kind: string; x: number; y: number; width: number; prop: { image: RoomImage; light?: PropLight; display?: 'smooth' } }

/** map.gd darkens and lights quarter and side rooms, and top-down rooms that have a backdrop. */
export function roomLit({ view, backdrop }: { view: string; backdrop?: string }): boolean {
  return view === 'quarter' || view === 'side' || !!backdrop
}

/** Lights of the placed light props and the door frames on show, at the same spot map.gd puts its PointLight2D. */
export function roomLights(sprites: readonly LitSprite[], view = 'quarter', lit = true): RoomLight[] {
  const flatten = view === 'quarter' ? rules.lightFlatten : 1
  return sprites.flatMap(({ kind, x, y, width, prop: { image, light }, switchedLight }) => {
    // A top-down room without a backdrop keeps legacy lamps dark unless explicitly switched.
    if (!lit && !switchedLight) return []
    if ((kind !== 'prop' && kind !== 'exit') || !light) return []
    const scale = width / image.width
    const hex = Number.parseInt(light.color.slice(1), 16)
    const color = [hex >> 16, (hex >> 8) & 255, hex & 255].map((value) => value / 255 * rules.lightEnergy) as RoomLight['color']
    return [{ x: x + light.at[0] * scale, y: y + light.at[1] * scale, color, radius: light.radius, flatten }]
  })
}

/**
 * The room's brightness (CanvasModulate) and lights (PointLight2D without normal maps) over one picture drawn at
 * (left, top), as Godot computes it for each screen pixel (docs/asset-light-preview.md):
 * rgb = round(255 · clamp(C · (brightness + Σ color · energy · att))), att = round(255 · clamp(1 − d ÷ (radius − 0.5))) ÷ 255.
 * Quarter-view lights are flattened to ellipses: d = hypot(dx, dy ÷ flatten). Each light only visits the pixels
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
    const y0 = Math.max(0, Math.floor(light.y - reach * light.flatten - top)), y1 = Math.min(height, Math.ceil(light.y + reach * light.flatten - top) + 1)
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
      const distance = Math.hypot(left + px + 0.5 - light.x, (top + py + 0.5 - light.y) / light.flatten)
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

/** A room picture drawn at `at` in room pixels, `resolution` picture pixels to one: `lit` decides which light reaches it. */
export function lightRoomPicture(image: RoomImage, { lit, resolution = 1, brightness: level = 100 }: Pick<MapPicture, 'lit' | 'resolution' | 'brightness'>, at: Point,
  lights: readonly RoomLight[], brightness: number, lighting = 1): RoomImage {
  const base = lightRoomImage(image, 0, 0, [], level)
  if (lit === false || lighting === 0) return base
  const shaded = lightRoomImage(base, 0, 0, lit ? lights.map((light) => ({ ...light, x: (light.x - at[0]) * resolution, y: (light.y - at[1]) * resolution,
    radius: (light.radius - 0.5) * resolution + 0.5 })) : [], brightness)
  return mixRoomLight(base, shaded, lighting)
}

/** Follow the visible outline, including a diamond surrounded by transparent padding. */
export function roomEdgeColor({ width, height, data }: RoomImage): string | undefined {
  const counts = new Map<number, number>()
  const sample = (start: number, step: number, length: number) => {
    for (let i = 0, at = start * 4; i < length; i++, at += step * 4) {
      if (data[at + 3] < 200) continue
      const rgb = data[at] << 16 | data[at + 1] << 8 | data[at + 2]
      counts.set(rgb, (counts.get(rgb) ?? 0) + 1)
      return
    }
  }
  for (let y = 0; y < height; y++) {
    sample(y * width, 1, width)
    sample((y + 1) * width - 1, -1, width)
  }
  for (let x = 0; x < width; x++) {
    sample(x, width, height)
    sample((height - 1) * width + x, -width, height)
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1])
  return most && '#' + most[0].toString(16).padStart(6, '0')
}

/** The room's empty space at (left, top); undefined for a room without its own color. */
export function roomBackdrop({ backdrop, brightness }: { backdrop?: string; brightness?: number }, left: number, top: number, width: number, height: number,
  lights: readonly RoomLight[]): RoomImage | undefined {
  if (!backdrop) return undefined
  const image = roomImage(width, height)
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(backdrop.slice(at, at + 2), 16))
  for (let i = 0; i < image.data.length; i += 4) image.data.set([r, g, b, 255], i)
  return lightRoomImage(image, left, top, lights, brightness)
}

/** Blend the cached lighting with the original pixels. The two images have identical alpha. */
export function mixRoomLight(image: RoomImage, lit: RoomImage, opacity: number): RoomImage {
  if (image === lit || opacity === 0) return image
  if (opacity === 1) return lit
  const data = image.data.slice()
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] + (lit.data[i + c] - data[i + c]) * opacity)
  }
  return { ...image, data }
}

export function roomSpriteSample(pixel: number, source: number, drawn: number): number {
  return Math.floor((pixel + 0.5) * source / drawn)
}

/** Scale to the sprite's game size before applying per-pixel lighting. */
export function scaleRoomSprite(image: RoomImage, width: number, height: number, display?: 'smooth'): RoomImage {
  if (image.width === width && image.height === height) return image
  if (display === 'smooth') return previewPicture(image, image.width / width, { x: 0, y: 0, width, height }, false, image.height / height)
  const scaled = roomImage(width, height)
  for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) {
    const i = (roomSpriteSample(dy, image.height, height) * image.width + roomSpriteSample(dx, image.width, width)) * 4
    scaled.data.set(image.data.subarray(i, i + 4), (dy * width + dx) * 4)
  }
  return scaled
}

export function lightRoomSprite(image: RoomImage, x: number, y: number, width: number, height: number, lights: readonly RoomLight[], brightness = 100, display?: 'smooth'): RoomImage {
  return lightRoomImage(scaleRoomSprite(image, width, height, display), x, y, lights, brightness)
}

type PreviewSprite = LitSprite & { height: number; prop: { image: RoomImage; light?: PropLight } }

/** The part of a room picture's file that is drawn. */
export function cropRoomPicture(image: RoomImage, crop: MapPicture['crop']): RoomImage {
  if (!crop) return image
  const [left, top, width, height] = crop
  const cut = roomImage(width, height)
  for (let y = 0; y < height; y++) {
    const start = ((top + y) * image.width + left) * 4
    cut.data.set(image.data.subarray(start, start + width * 4), y * width * 4)
  }
  return cut
}

/** Average the covered source pixels in premultiplied RGBA, including the fractional outer edge. */
export function previewPicture(source: RoomImage, resolution: number, box: { x: number; y: number; width: number; height: number }, repeat = false, resolutionY = resolution): RoomImage {
  const image = roomImage(box.width, box.height)
  // When enlarging a prop, a one-pixel box centred on the sample gives bilinear interpolation.
  const w = Math.max(1, resolution), h = Math.max(1, resolutionY)
  for (let y = 0; y < box.height; y++) {
    const ty = (box.y + y) * resolutionY
    const top = resolutionY >= 1 ? ty : Math.max(0, Math.min(source.height - 1, ty + (resolutionY - 1) / 2))
    const bottom = Math.min(source.height, top + h)
    for (let x = 0; x < box.width; x++) {
      const tx = (box.x + x) * resolution
      const left = resolution >= 1 ? tx : Math.max(0, Math.min(source.width - 1, tx + (resolution - 1) / 2))
      const right = repeat ? left + w : Math.min(source.width, left + w)
      let alpha = 0, red = 0, green = 0, blue = 0
      for (let sy = Math.floor(top); sy < bottom; sy++) {
        const coverY = Math.min(bottom, sy + 1) - Math.max(top, sy)
        for (let sx = Math.floor(left); sx < right; sx++) {
          const index = (sy * source.width + (repeat ? (sx % source.width + source.width) % source.width : sx)) * 4
          const weight = source.data[index + 3] * coverY * (Math.min(right, sx + 1) - Math.max(left, sx))
          alpha += weight
          red += source.data[index] * weight
          green += source.data[index + 1] * weight
          blue += source.data[index + 2] * weight
        }
      }
      if (!alpha) continue
      const index = (y * box.width + x) * 4
      image.data[index] = Math.round(red / alpha)
      image.data[index + 1] = Math.round(green / alpha)
      image.data[index + 2] = Math.round(blue / alpha)
      image.data[index + 3] = Math.round(alpha / (w * h))
    }
  }
  return image
}

/**
 * The saved room picture at camera (0, 0), with the same layer order as the stage and map.py.
 * Include the extra rim of a quarter design, without changing the floor or camera bounds.
 */
export function roomLitPreview(shaded: RoomImage, ground: RoomImage, map: RoomShape & { brightness?: number; backdrop?: string; pictures?: MapPicture[] },
  sprites: readonly PreviewSprite[], sources?: Readonly<Record<string, RoomPictureImage>>, modernOutside = false): {
    image: RoomImage; geometry: { size: [number, number]; origin: [number, number] }
  } {
  const quarter = map.view === 'quarter'
  const design = quarter && map.pictures?.find(p => isDesignBackground(p.id) && p.layer === 'back' &&
    !p.crop && !p.repeat && (p.resolution ?? 1) === 1)
  const rim = design && sources?.[design.id]?.image
  const [x, y] = rim && design ? design.at : [0, 0]
  const left = Math.min(0, Math.max(-map.tileSize, x), ...sprites.map((p) => p.x))
  const top = Math.min(0, Math.max(-map.tileSize, y), ...sprites.map((p) => p.y))
  const right = rim ? Math.min(shaded.width + map.tileSize, x + rim.width) : 0
  const bottom = rim ? Math.min(shaded.height + map.tileSize, y + rim.height) : 0
  const width = Math.max(shaded.width, right, ...sprites.map((p) => p.x + p.width)) - left
  const height = Math.max(shaded.height, bottom, ...sprites.map((p) => p.y + p.height)) - top
  const lit = roomLit(map)
  const lights = roomLights(sprites, map.view, lit)
  const brightness = lit ? map.brightness ?? 100 : 100
  const pictures = roomPictureOrder(map.pictures ?? [])
  const back = pictures.some(({ layer, id }) => layer === 'back' && sources && Object.hasOwn(sources, id))
  let image = roomImage(width, height)
  function drawPictures(layer: MapPicture['layer']) {
    for (const { id, layer: pictureLayer, at: [x, y], resolution = 1, lit: pictureLit, brightness: level, repeat, crop } of pictures) {
      if (layer !== pictureLayer || !sources || !Object.hasOwn(sources, id)) continue
      const source = cropRoomPicture(sources[id].image, crop)
      if (resolution === 1 && !repeat) {
        compositeRoomImage(image, lightRoomPicture(source, { lit: pictureLit, brightness: level }, [x, y], lights, brightness), x - left, y - top)
        continue
      }
      const dx = repeat ? left : Math.max(left, x), dy = Math.max(top, y)
      const w = (repeat ? left + width : Math.min(left + width, x + Math.ceil(source.width / resolution))) - dx
      const h = Math.min(top + height, y + Math.ceil(source.height / resolution)) - dy
      if (w <= 0 || h <= 0) continue
      const scaled = previewPicture(source, resolution, { x: dx - x, y: dy - y, width: w, height: h }, !!repeat)
      compositeRoomImage(image, lightRoomPicture(scaled, { lit: pictureLit, brightness: level }, [dx, dy], lights, brightness), dx - left, dy - top)
    }
  }
  if (quarter) image = lightRoomImage(roomOutsideFloor(back ? roomImage(1, 1) : shaded, map, ground, left, top, width, height, modernOutside), left, top, lights, brightness)
  const backdrop = roomBackdrop(map, left, top, width, height, lights)
  if (backdrop) {
    compositeRoomImage(backdrop, image, 0, 0)
    image = backdrop
  }
  drawPictures('back')
  if (back || !quarter) compositeRoomImage(image, lightRoomImage(shaded, 0, 0, lights, brightness), -left, -top)
  for (const sprite of sprites) {
    compositeRoomImage(image, lightRoomSprite(sprite.prop.image, sprite.x, sprite.y, sprite.width, sprite.height, lights, brightness, sprite.prop.display), sprite.x - left, sprite.y - top)
  }
  drawPictures('front')
  return { image, geometry: { size: [width, height], origin: [-left || 0, -top || 0] } }
}
