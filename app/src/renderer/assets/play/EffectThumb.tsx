import { useEffect, useMemo, useRef } from 'react'
import { effectLife, effectLayers, type EffectFile, type SheetSpec } from '../../../shared/playAssets'
import { drawEffect, effectImageSources, layerSheetRect } from '../../gym/playDraw'
import { useOwnedBitmaps } from '../../gym/stageAssets'

export function thumbSheetScale({ frameWidth, frameHeight, resolution = 1 }: SheetSpec): number {
  return Math.min(1, 50 / (Math.max(frameWidth, frameHeight) / resolution))
}

/** A still of the effect at about a third of its life, drawn by the same code the Gym uses. */
export function EffectThumb({ effect, sheet, layerImages, size = 116 }: {
  effect: EffectFile; sheet: string | null; layerImages?: Record<string, string>; size?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const effectId = effect.id
  const sources = useMemo(() => new Map(effectImageSources({ id: effectId, sheetImage: sheet, layerImages })), [effectId, sheet, layerImages])
  const bitmaps = useOwnedBitmaps(sources)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const world = 58
    const scale = Math.max(1, Math.floor(size / world))
    const dpr = window.devicePixelRatio || 1
    ctx.canvas.width = world * scale * dpr
    ctx.canvas.height = world * scale * dpr
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#0b0f15'
    ctx.fillRect(0, 0, world, world)
    ctx.fillStyle = '#2b323d'
    ctx.fillRect(0, 46, world, 1)
    const castEnd = 600
    const layered = effectLayers(effect).filter(layer => layer.style === 'sheet').filter(layer => layer.sheet.file !== 'sheet.png' && !layer.hidden)
    const age = layered.length ? Math.min(...layered.map(layer => layer.delayMs)) : effectLife(effect, castEnd) * 0.35
    if (effect.style === 'trail' && !layered.length) {
      for (let k = 3; k >= 1; k--) {
        ctx.fillStyle = `rgba(200,210,255,${0.12 * (4 - k)})`
        ctx.fillRect(14 + (3 - k) * 7, 22, 10, 24)
      }
      ctx.fillStyle = '#d4d4d5'
      ctx.fillRect(36, 22, 10, 24)
      return
    }
    let fit = effect.style === 'sheet' ? thumbSheetScale(effect.sheet) : 1
    const origin = { x: 29, y: effect.style === 'dust' && !layered.length ? 46 : 28 }
    if (layered.length) {
      fit = 1
      for (const layer of layered) {
        const rect = layerSheetRect(layer, 1)
        fit = Math.min(fit, 25 / Math.max(-rect.x, rect.x + rect.width, -rect.y, rect.y + rect.height))
      }
    }
    drawEffect(ctx, effect, age, origin, { seed: 7, scale: fit, flip: false, targetColors: [], sheets: bitmaps, castEnd })
  }, [effect, bitmaps, size])
  return <canvas ref={ref} style={{ width: Math.floor(size / 58) * 58, height: Math.floor(size / 58) * 58, imageRendering: 'pixelated' }} aria-hidden="true" />
}
