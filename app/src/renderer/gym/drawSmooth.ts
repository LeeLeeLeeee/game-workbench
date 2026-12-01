import type { DisplayRect } from '../../shared/display'

let buffer: OffscreenCanvas | undefined

/** Sample at the game pixel grid, then composite with nearest-neighbor scaling. */
export function drawSmooth(
  ctx: CanvasRenderingContext2D, image: CanvasImageSource, src: DisplayRect, dst: DisplayRect, flip = false
): void {
  const { a, d, e, f } = ctx.getTransform()
  const x = dst.x + e / a
  const y = dst.y + f / d
  const left = Math.floor(Math.max(0, x))
  const top = Math.floor(Math.max(0, y))
  const width = Math.ceil(Math.min(ctx.canvas.width / a, x + dst.width)) - left
  const height = Math.ceil(Math.min(ctx.canvas.height / d, y + dst.height)) - top
  if (width <= 0 || height <= 0) return

  if (!buffer || buffer.width < width || buffer.height < height) {
    buffer = new OffscreenCanvas(Math.max(width, buffer?.width ?? 0), Math.max(height, buffer?.height ?? 0))
  }
  const game = buffer.getContext('2d')
  if (!game) return
  game.clearRect(0, 0, width, height)
  game.imageSmoothingEnabled = true
  game.imageSmoothingQuality = 'high'
  game.save()
  game.translate(x - left + (flip ? dst.width : 0), y - top)
  if (flip) game.scale(-1, 1)
  game.drawImage(image, src.x, src.y, src.width, src.height, 0, 0, dst.width, dst.height)
  game.restore()

  ctx.save()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(buffer, 0, 0, width, height, left - e / a, top - f / d, width, height)
  ctx.restore()
}
