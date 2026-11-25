import { PNG } from 'pngjs'
import type { SpriteSheet } from '../../shared/types'

/** The top-left `width`×`height` of `source`, shrunk (nearest pixel) to at most 64 px. */
export function pngThumbnail(source: PNG, width: number, height: number): SpriteSheet {
  const scale = Math.min(1, 64 / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const thumb = new PNG({ width: w, height: h })
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (Math.floor(y / scale) * source.width + Math.floor(x / scale)) * 4
      source.data.copy(thumb.data, (y * w + x) * 4, from, from + 4)
    }
  }
  return { image: `data:image/png;base64,${PNG.sync.write(thumb).toString('base64')}`, sheetWidth: w, sheetHeight: h, frameWidth: w, frameHeight: h, frameCount: 1 }
}
