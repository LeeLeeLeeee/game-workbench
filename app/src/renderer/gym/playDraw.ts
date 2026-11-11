import { dustAt, ringAt, sheetFrameAt, sparksAt, type EffectFile } from '../../shared/playAssets'
import { ring } from './effectsDraw'
import { dataUrlToBlob } from '../assets/sprite'

export interface EffectDrawOptions {
  seed: number
  scale: number
  flip: boolean
  /** The hit character's vivid colours, for sparks with colorSource `target`. */
  targetColors: string[]
  sheet: ImageBitmap | null
}

const rgba = (hex: string, alpha: number): string => {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

/**
 * One effect at `age` ms around `origin` (world pixels, current transform). Trails are drawn by the caller, which owns
 * the attacker drawing. Shapes come from the shared seeded functions, so the same seed and age draw the same pixels.
 */
export function drawEffect(ctx: CanvasRenderingContext2D, effect: EffectFile, age: number, origin: { x: number; y: number }, o: EffectDrawOptions): void {
  if (age < 0) return
  if (effect.style === 'ring') {
    const shape = ringAt(effect.params, age, o.scale)
    if (!shape) return
    ctx.fillStyle = rgba(effect.params.color, shape.alpha)
    for (let k = 0; k < effect.params.thickness; k++) ring(ctx, origin.x, origin.y, Math.max(0, shape.r - k), effect.params.squash / 100)
  } else if (effect.style === 'dust') {
    for (const puff of dustAt(effect.params, age, o.seed, o.scale, o.flip)) {
      ctx.fillStyle = rgba(effect.params.color, puff.alpha)
      const r = Math.max(1, Math.round(puff.r))
      ctx.fillRect(Math.round(origin.x + puff.x - r), Math.round(origin.y + puff.y - r), r * 2, r * 2)
    }
  } else if (effect.style === 'sparks') {
    const colors = effect.params.colorSource === 'target' && o.targetColors.length ? o.targetColors : effect.params.colors
    for (const p of sparksAt(effect.params, age, o.seed, o.scale, o.flip)) {
      ctx.fillStyle = rgba(colors[Math.min(colors.length - 1, Math.floor(p.tone * colors.length))], p.alpha)
      const x = Math.round(origin.x + p.x)
      const y = Math.round(origin.y + p.y)
      if (effect.params.shape === 'star' && p.size > 1) {
        const arm = p.size - 1
        ctx.fillRect(x - arm, y, arm * 2 + 1, 1)
        ctx.fillRect(x, y - arm, 1, arm * 2 + 1)
      } else ctx.fillRect(x, y, p.size, p.size)
    }
  } else if (effect.style === 'sheet' && o.sheet) {
    const { sheet } = effect
    const total = sheet.durations.reduce((sum, ms) => sum + ms, 0)
    if (!sheet.loop && age >= total) return
    const frame = sheetFrameAt(sheet, age)
    const w = sheet.frameWidth * o.scale
    const h = sheet.frameHeight * o.scale
    const x = origin.x - (o.flip ? sheet.frameWidth - sheet.anchor.x : sheet.anchor.x) * o.scale
    const y = origin.y - sheet.anchor.y * o.scale
    ctx.save()
    if (o.flip) {
      ctx.translate(Math.round(x + w), Math.round(y))
      ctx.scale(-1, 1)
    } else ctx.translate(Math.round(x), Math.round(y))
    ctx.drawImage(o.sheet, frame * sheet.frameWidth, 0, sheet.frameWidth, sheet.frameHeight, 0, 0, w, h)
    ctx.restore()
  }
}

/** Decodes data URLs to bitmaps (sheet effects); `null` while decoding or when it fails. */
export async function decodeImage(src: string): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(dataUrlToBlob(src), { colorSpaceConversion: 'none' })
  } catch {
    return null
  }
}
