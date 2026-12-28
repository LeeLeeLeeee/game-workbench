import { effectLayers, materialLife, sheetFrameAt, type EffectLasts, type EffectEventKind, type EffectFile, type EffectLayer, type EffectPalettes, type SheetSpec } from '../../shared/playAssets'
import type { EffectEntry } from '../../shared/types'
import { sprite, spriteSize, type ActorSprite } from './effectsDraw'
import { dataUrlToBlob, smoothSheet } from '../assets/sprite'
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
  sheet?: ImageBitmap | null
  sheets?: ReadonlyMap<string, ImageBitmap>
  thumbnail?: boolean
  projectileBody?: boolean
  palettes?: EffectPalettes
  pass?: 'behind' | 'front'
  /** Events in this cast since invocation, including any event that invoked the effect. */
  events?: readonly EffectDrawEvent[]
  /** Last moment in this invocation's window at which a looping sheet may play. */
  untilEnd?: number
  /** For authored cast-length sheets, separately from the legacy effect window. */
  castEnd?: number
  /** Resolve the layer's attach point at the requested time, using the last known point if it disappeared. */
  layerOrigin?: (layer: EffectLayer, event: EffectDrawEvent | null, time: number) => EffectPoint | null
  /** Weapon-attached layers follow their point even when authored as world layers. */
  layerFollows?: (layer: EffectLayer) => boolean
  /** Transform the raw layer offset into a world displacement. Defaults to facingX, or the sign implied by flip. */
  layerOffset?: (layer: EffectLayer, event: EffectDrawEvent | null, time: number) => EffectPoint
  /** Attacker pose at time relative to invocation, in world pixels from the scaled frame's top left. */
  trailAt?: (time: number) => { actor: ActorSprite; frame: number; x: number; y: number; flip: boolean; scale?: number } | null
}

export function effectSheetKey(id: string, file = 'sheet.png'): string {
  return file === 'sheet.png' ? `e:${id}` : `e:${id}:${file}`
}

export function effectImageSources({ id, sheetImage, layerImages }: Pick<EffectEntry, 'id' | 'sheetImage' | 'layerImages'>): [string, string][] {
  const sources: [string, string][] = sheetImage ? [[effectSheetKey(id), sheetImage]] : []
  for (const [file, src] of Object.entries(layerImages ?? {})) sources.push([effectSheetKey(id, file), src])
  return sources
}

/** Farthest sheet edges from its attach point, including authored offset and size curves. */
export function layerSheetRect(layer: EffectLayer & { sheet: SheetSpec }, scale: number) {
  const { sheet, curves, offsetX: x, offsetY: y } = layer
  const largest = Math.max(1, ...(curves?.size?.map(key => key.value) ?? []))
  return displayRect({ width: sheet.frameWidth, height: sheet.frameHeight, anchor: sheet.anchor, resolution: sheet.resolution },
    { x, y }, scale * layer.scale * largest)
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
      const body = o.projectileBody && layer.style === 'sheet' && layer.sheet.file !== 'sheet.png'
      const lasts = body ? 'cast' : layer.lasts
      const end = lasts === 'cast' ? o.castEnd ?? o.untilEnd : o.untilEnd
      const life = materialLife({ ...layer, lasts }, (end ?? 0) - start)
      const ambientLoop = lasts === undefined && layer.style === 'sheet' && layer.sheet.loop && end === undefined
      if (since < 0 || (since >= life && !ambientLoop)) continue
      const sample = layer.follow === 'anchor' || o.layerFollows?.(layer) ? age : start
      const point = o.layerOrigin ? o.layerOrigin(layer, event, sample) : origin
      if (!point) continue
      const offset = o.layerOffset?.(layer, event, sample) ?? { x: layer.offsetX * (o.facingX ?? (o.flip ? -1 : 1)), y: layer.offsetY }
      const at = { x: point.x + offset.x, y: point.y + offset.y }
      const style = layerPaint(layer, since, life, { target: o.targetColors, ...o.palettes })
      const scale = o.scale * style.scale
      const { alpha, color } = style
      const flip = o.layerFlip?.(event) ?? o.flip
      if (!Number.isFinite(scale) || scale <= 0 || alpha === 0) continue
      const bitmap = layer.style === 'sheet' ? o.sheets?.get(effectSheetKey(effect.id, layer.sheet.file)) ??
        (layer.sheet.file === 'sheet.png' ? o.sheet : undefined) : undefined
      const additive = layer.blend === 'add'
      if (additive) {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
      }
      try {
        drawMaterial(ctx, layer, since, at, { ...o, scale, flip, seed: effect.seed ?? o.seed }, bitmap, lasts, start, color, alpha, offset)
      } finally {
        if (additive) ctx.restore()
      }
    }
  }
}

function drawMaterial(ctx: CanvasRenderingContext2D, effect: EffectLayer, age: number, origin: EffectPoint, o: EffectDrawOptions,
  bitmap: ImageBitmap | null | undefined, lasts: EffectLasts | undefined, start: number, color: string | undefined, alpha: number | undefined, offset: EffectPoint): void {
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
      const size = spriteSize(pose.actor)
      ctx.translate(x + size.width * actorScale / 2, y + size.height * actorScale)
      ctx.scale(o.scale * actorScale, o.scale * actorScale)
      sprite(ctx, pose.actor, pose.frame, -size.width / 2, -size.height, pose.flip, color ? 1 : p.tintAmount / 100,
        alpha ?? (p.alpha / 100) * (1 - (j - 1) / p.count), `${tint >> 16},${(tint >> 8) & 255},${tint & 255}`)
      ctx.restore()
    }
  } else if (effect.style === 'sheet') {
    if (!bitmap) return
    const { sheet } = effect
    const frame = sheetFrameAt(sheet, age, lasts)
    const { frameWidth: width, frameHeight: height, anchor, resolution } = sheet
    const dst = displayRect({ width, height, anchor, resolution }, origin, o.scale, o.flip)
    ctx.save()
    if (alpha !== undefined) ctx.globalAlpha *= alpha
    if (sheet.display === 'smooth' && !o.thumbnail) {
      drawSmooth(ctx, bitmap, { x: frame * width, y: 0, width, height }, dst, o.flip)
      ctx.restore()
      return
    }
    smoothSheet(ctx, sheet)
    const { x, y, width: w, height: h } = dst
    if (o.flip) {
      ctx.translate(Math.round(x + w), Math.round(y))
      ctx.scale(-1, 1)
    } else ctx.translate(Math.round(x), Math.round(y))
    ctx.drawImage(bitmap, frame * width, 0, width, height, 0, 0, w, h)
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
