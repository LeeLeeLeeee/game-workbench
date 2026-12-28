// What the stage outlines on a registered asset, and which pixels that is.
import type { MotionView, PixelPos } from '../../../shared/types'
import { findPixels } from '../sprite'

export const NONE: PixelPos[] = []

/**
 * What the stage outlines: every off-palette pixel (팔레트 check), semi-transparent pixels (투명 배경 check),
 * the normal map's issue pixels (노멀맵 check), or one color.
 */
export type Highlight = { kind: 'off' } | { kind: 'semi' } | { kind: 'normal' } | { kind: 'color'; hex: string } | null

export function highlightPixels(highlight: Highlight, motion: MotionView, bitmap: ImageBitmap | null, palette: string[] = []): PixelPos[] {
  if (!highlight) return NONE
  // Like analyzeSheet, exclude partial frames from off-palette checks.
  const wholeWidth = motion.sheet.sheetWidth - motion.sheet.sheetWidth % motion.sheet.frameWidth
  if (highlight.kind === 'off') {
    if (motion.offPixels.length || !bitmap || !motion.offPalette.length) return motion.offPixels
    if (motion.colorStats) {
      const baseline = new Set(palette.map(hex => parseInt(hex.slice(1), 16)))
      return findPixels(bitmap, motion.sheet, (r, g, b, a) => a === 255 && !baseline.has((r << 16) | (g << 8) | b), wholeWidth)
    }
    const colors = new Set(motion.offPalette.map(c => parseInt(c.hex.slice(1), 16)))
    return findPixels(bitmap, motion.sheet, (r, g, b, a) => a === 255 && colors.has((r << 16) | (g << 8) | b), wholeWidth)
  }
  if (highlight.kind === 'normal') return motion.normalIssuePixels
  const off = highlight.kind === 'color' ? motion.offPalette.find((c) => c.hex === highlight.hex) : undefined
  if (off?.positions.length) return off.positions
  if (!bitmap) return NONE
  if (highlight.kind === 'semi') return findPixels(bitmap, motion.sheet, (_r, _g, _b, a) => a > 0 && a < 255)
  const n = parseInt(highlight.hex.slice(1), 16)
  const [R, G, B] = [n >> 16, (n >> 8) & 255, n & 255]
  return findPixels(bitmap, motion.sheet, (r, g, b, a) => a === 255 && r === R && g === G && b === B, off ? wholeWidth : undefined)
}

export function highlightName(highlight: Highlight): string {
  if (!highlight) return ''
  if (highlight.kind === 'off') return '팔레트 밖 색'
  if (highlight.kind === 'semi') return '반투명'
  if (highlight.kind === 'normal') return '노멀맵'
  return `색 ${highlight.hex}`
}
