import type { Point } from './projection'
import rules from './shadowRules.json'

export interface ShadowStamp {
  width: number
  height: number
  offset: Point
  rgba: Uint8ClampedArray
}

/** A hard pixel edge and translucent fill keep the shadow in the room's pixel grid. */
export function shadowStamp(tileWidth: number, footprint: Point, palette: readonly string[]): ShadowStamp | null {
  let darkest: number[] | undefined
  let lowest = Infinity
  for (const color of palette) {
    if (!/^#[\da-f]{6}$/i.test(color)) continue
    const rgb = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16))
    const luma = rgb.reduce((sum, channel, i) => sum + channel * rules.luma[i], 0)
    if (luma >= lowest) continue
    darkest = rgb
    lowest = luma
  }
  if (!darkest) return null

  const span = (footprint[0] + footprint[1]) * tileWidth / 2
  const width = Math.max(1, Math.round(span * rules.widthRatio))
  const height = Math.max(1, Math.round(span / 2 * rules.heightRatio))
  const rgba = new Uint8ClampedArray(width * height * 4)
  const fill = [...darkest, rules.alpha]
  const radiusSquared = (width * height) ** 2
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (2 * x + 1 - width) * height
      const dy = (2 * y + 1 - height) * width
      if (dx * dx + dy * dy <= radiusSquared) rgba.set(fill, (y * width + x) * 4)
    }
  }
  return { width, height, offset: [-Math.floor(width / 2), -Math.floor(height / 2)], rgba }
}
