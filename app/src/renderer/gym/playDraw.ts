import { effectLayers, materialLife, sheetFrameAt, type EffectBody, type EffectEventKind, type EffectFile, type EffectLayer, type EffectPalettes } from '../../shared/playAssets'
import { sprite, type ActorSprite } from './effectsDraw'
import { dataUrlToBlob } from '../assets/sprite'
import { displayRect } from '../../shared/display'
import { drawSmooth } from './drawSmooth'

import { layerPaint, paintMaterial, pixelOpacity, type EffectPoint } from '../../shared/effectPixels'
export interface EffectDrawEvent {
  /** Stable ID within a cast and time in ms relative to the effect invocation. */
  id: number | string
  kind: EffectEventKind | 'motion'
  motionId?: string
  time: number
}

export interface EffectDrawOptions {
  seed: number
  scale: number
  flip: boolean
  facingX?: number
  layerFlip?: (event: EffectDrawEvent | null) => boolean
  /** The hit character's vivid colours, for sparks with colorSource `target`. */
  targetColors: readonly string[]
  sheet: ImageBitmap | null
  palettes?: EffectPalettes
  pass?: 'behind' | 'front'
  /** Events in this cast since invocation, including any event that invoked the effect. */
  events?: readonly EffectDrawEvent[]
  /** Last moment in this invocation's window at which a looping sheet may play. */
  untilEnd?: number
  /** Resolve the layer's attach point at the requested time, using the last known point if it disappeared. */
  layerOrigin?: (layer: EffectLayer, event: EffectDrawEvent | null, time: number) => EffectPoint | null
  /** Transform the raw layer offset into a world displacement. Defaults to facingX, or the sign implied by flip. */
  layerOffset?: (layer: EffectLayer, event: EffectDrawEvent | null, time: number) => EffectPoint
  /** Attacker pose at time relative to invocation, in world pixels from the scaled frame's top left. */
  trailAt?: (time: number) => { actor: ActorSprite; frame: number; x: number; y: number; flip: boolean; scale?: number } | null
}

const rgba = (hex: string, alpha: number): string => {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${pixelOpacity(alpha).toFixed(3)})`
}

/** Draw one invocation in world pixels. Call both passes around the actors when the scene has actors. */
export function drawEffect(ctx: CanvasRenderingContext2D, effect: EffectFile, age: number, origin: EffectPoint, o: EffectDrawOptions): void {
  if (age < 0) return
  const layers = effectLayers(effect).filter(layer => !layer.hidden).sort((a, b) => a.order - b.order)
  for (const layer of layers) {
    const behind = layer.order < 0 || (effect.version === 1 && layer.style === 'trail')
    if ((o.pass === 'behind' && !behind) || (o.pass === 'front' && behind)) continue
    const trigger = layer.trigger
    const starts = trigger === 'inherit' || o.events === undefined
      ? [null]
      : o.events.filter((event) => event.kind === trigger.kind && event.time >= 0 &&
        (trigger.kind !== 'motion' || event.motionId === trigger.id))
    const seen = new Set<EffectDrawEvent['id']>()
    for (const event of starts) {
      if (event && seen.has(event.id)) continue
      if (event) seen.add(event.id)
      const start = (event?.time ?? 0) + layer.delayMs
      const since = age - start
      const life = materialLife(layer, Math.max(0, (o.untilEnd ?? 0) - start))
      if (since < 0 || (since >= life && (layer.style !== 'sheet' || !layer.sheet.loop || o.untilEnd !== undefined))) continue
      const sample = layer.follow === 'anchor' ? age : start
      const point = o.layerOrigin ? o.layerOrigin(layer, event, sample) : origin
      if (!point) continue
      const offset = o.layerOffset?.(layer, event, sample) ?? { x: layer.offsetX * (o.facingX ?? (o.flip ? -1 : 1)), y: layer.offsetY }
      const at = { x: point.x + offset.x, y: point.y + offset.y }
      const style = layerPaint(layer, since, life, { target: o.targetColors, ...o.palettes })
      const scale = o.scale * style.scale
      const { alpha, color } = style
      const flip = o.layerFlip?.(event) ?? o.flip
      if (Number.isFinite(scale) && scale > 0 && alpha !== 0) drawMaterial(ctx, layer, since, at, { ...o, scale, flip, seed: effect.seed ?? o.seed }, start, color, alpha, offset)
    }
  }
}

function drawMaterial(ctx: CanvasRenderingContext2D, effect: EffectBody, age: number, origin: EffectPoint, o: EffectDrawOptions,
  start: number, color: string | undefined, alpha: number | undefined, offset: EffectPoint): void {
  if (effect.style === 'trail' && o.trailAt) {
    const p = effect.params
    const tint = Number.parseInt((color ?? p.tint).slice(1), 16)
    for (let j = p.count; j > 0; j--) {
      const time = age - j * p.gapMs
      if (time < 0) continue
      const pose = o.trailAt(start + time)
      if (!pose) continue
      ctx.save()
      const x = pose.x + offset.x
      const y = pose.y + offset.y
      const actorScale = pose.scale ?? 1
      ctx.translate(x + pose.actor.frameWidth * actorScale / 2, y + pose.actor.frameHeight * actorScale)
      ctx.scale(o.scale * actorScale, o.scale * actorScale)
      sprite(ctx, pose.actor, pose.frame, -pose.actor.frameWidth / 2, -pose.actor.frameHeight, pose.flip, color ? 1 : p.tintAmount / 100,
        alpha ?? (p.alpha / 100) * (1 - (j - 1) / p.count), `${tint >> 16},${(tint >> 8) & 255},${tint & 255}`)
      ctx.restore()
    }
  } else if (effect.style === 'sheet' && o.sheet) {
    const { sheet } = effect
    const total = sheet.durations.reduce((sum, ms) => sum + ms, 0)
    if (!sheet.loop && age >= total) return
    const frame = sheetFrameAt(sheet, age)
    const { frameWidth: width, frameHeight: height, anchor, resolution } = sheet
    const dst = displayRect({ width, height, anchor, resolution }, origin, o.scale, o.flip)
    ctx.save()
    if (alpha !== undefined) ctx.globalAlpha *= alpha
    if (sheet.display === 'smooth') {
      drawSmooth(ctx, o.sheet, { x: frame * width, y: 0, width, height }, dst, o.flip)
      ctx.restore()
      return
    }
    const { x, y, width: w, height: h } = dst
    if (o.flip) {
      ctx.translate(Math.round(x + w), Math.round(y))
      ctx.scale(-1, 1)
    } else ctx.translate(Math.round(x), Math.round(y))
    ctx.drawImage(o.sheet, frame * width, 0, width, height, 0, 0, w, h)
    ctx.restore()
  } else {
    paintMaterial(effect, age, origin, o.scale, o.seed, o.flip, o.targetColors, color, alpha, (x, y, width, height, ink, opacity) => {
      ctx.fillStyle = rgba(ink, opacity)
      ctx.fillRect(x, y, width, height)
    })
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
