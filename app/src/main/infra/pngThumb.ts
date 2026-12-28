import { PNG } from 'pngjs'
import type { SpriteSheet } from '../../shared/types'
import { previewPicture } from '../../shared/maker/roomLight'

/** The top-left frame, shrunk to at most 64 px. Keep nearest sampling for pixel art. */
export function pngThumbnail(source: PNG, width: number, height: number, smooth = false): SpriteSheet {
  const scale = Math.min(1, 64 / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const thumb = new PNG({ width: w, height: h })
  if (smooth) {
    thumb.data.set(previewPicture(source, width / w, { x: 0, y: 0, width: w, height: h }, false, height / h).data)
  } else for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (Math.floor(y / scale) * source.width + Math.floor(x / scale)) * 4
      source.data.copy(thumb.data, (y * w + x) * 4, from, from + 4)
    }
  }
  // These thumbnails only travel to the renderer. Avoid testing every PNG filter after downsampling.
  const png = PNG.sync.write(thumb, smooth ? { deflateLevel: 1, filterType: 0 } : undefined)
  return { ...(smooth && { display: 'smooth' as const }), image: `data:image/png;base64,${png.toString('base64')}`,
    sheetWidth: w, sheetHeight: h, frameWidth: w, frameHeight: h, frameCount: 1 }
}
