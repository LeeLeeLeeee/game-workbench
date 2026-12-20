import type { Point } from './projection'
import type { RoomPlacement, RoomSnapshot, roomSprites } from './room'
import type { RoomImage } from './roomGround'
import rules from './shadowRules.json'

export interface ShadowStamp {
  width: number
  height: number
  offset: Point
  mask: Uint8Array
}

export function shadowStamp(tileWidth: number, footprint: Point): ShadowStamp {
  const span = (footprint[0] + footprint[1]) * tileWidth / 2
  const width = Math.max(1, Math.round(span * rules.widthRatio))
  const height = Math.max(1, Math.round(span / 2 * rules.heightRatio))
  const mask = new Uint8Array(width * height)
  const radiusSquared = (width * height) ** 2
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (2 * x + 1 - width) * height
      const dy = (2 * y + 1 - height) * width
      if (dx * dx + dy * dy <= radiusSquared) mask[y * width + x] = 1
    }
  }
  return { width, height, offset: [-Math.floor(width / 2), -Math.floor(height / 2)], mask }
}

const light = (rgb: readonly number[]): number => rules.luma.reduce((sum, weight, i) => sum + rgb[i] * weight, 0)

/** Use the closest darker palette color to the target shade. Overlaps read the same original pixels. */
export function shadeGround(ground: RoomImage, tileWidth: number, palette: readonly string[],
  placements: readonly { at: Point; footprint: Point }[]): RoomImage {
  const colors = palette.filter((hex) => /^#[\da-f]{6}$/i.test(hex)).map((hex) => {
    const rgb = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16))
    return { rgb, light: light(rgb) }
  })
  if (!colors.length || !placements.length) return ground
  const darkest = colors.reduce((a, b) => a.light <= b.light ? a : b).rgb
  const mapped = new Map<number, readonly number[]>()
  const stamps = new Map<string, ShadowStamp>()
  const shaded = { ...ground, data: ground.data.slice() }
  for (const { at, footprint } of placements) {
    const key = footprint.join(',')
    const stamp = stamps.get(key) ?? shadowStamp(tileWidth, footprint)
    stamps.set(key, stamp)
    const left = Math.round(at[0]) + stamp.offset[0], top = Math.round(at[1]) + stamp.offset[1]
    for (let y = Math.max(0, -top); y < Math.min(stamp.height, ground.height - top); y++) {
      for (let x = Math.max(0, -left); x < Math.min(stamp.width, ground.width - left); x++) {
        if (!stamp.mask[y * stamp.width + x]) continue
        const i = ((top + y) * ground.width + left + x) * 4
        if (ground.data[i + 3] !== 255) continue
        const rgbKey = (ground.data[i] << 16) | (ground.data[i + 1] << 8) | ground.data[i + 2]
        let shade = mapped.get(rgbKey)
        if (!shade) {
          const rgb = [ground.data[i], ground.data[i + 1], ground.data[i + 2]]
          const level = light(rgb)
          const aim = rgb.map((channel, c) => channel * (255 - rules.strength) + darkest[c] * rules.strength)
          let nearest = Infinity
          shade = rgb
          for (const color of colors) {
            if (color.light >= level) continue
            const distance = color.rgb.reduce((sum, channel, c) => sum + (channel * 255 - aim[c]) ** 2, 0)
            if (distance >= nearest) continue
            nearest = distance
            shade = color.rgb
          }
          mapped.set(rgbKey, shade)
        }
        shaded.data.set(shade, i)
      }
    }
  }
  return shaded
}

/** Apply shadows at the same pixel anchors used to paint the placed sprites. */
export function shadeRoomGround(ground: RoomImage, map: RoomPlacement, props: RoomSnapshot['props'],
  sprites: ReturnType<typeof roomSprites>): RoomImage {
  if (map.view !== 'quarter' || !map.shadowPalette?.length) return ground
  const placements = sprites.flatMap(placement => {
    const { kind, index, at } = placement
    if (kind === 'exit' || kind === 'wall' || kind === 'height' || ('bakedShadow' in placement && placement.bakedShadow)) return []
    const footprint: Point = kind === 'prop' ? props[map.props[index].name].footprint : [1, 1]
    return [{ at, footprint }]
  })
  return shadeGround(ground, map.tileSize, map.shadowPalette, placements)
}
