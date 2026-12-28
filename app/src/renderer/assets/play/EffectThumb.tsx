import { useEffect, useMemo, useRef } from 'react'
import { effectLife, effectLayers, type EffectFile, type SheetSpec } from '../../../shared/playAssets'
import { drawEffect, effectImageSources, layerSheetRect } from '../../gym/playDraw'
import { useOwnedBitmaps } from '../../gym/stageAssets'

export function thumbSheetScale({ frameWidth, frameHeight, resolution = 1 }: SheetSpec): number {
  return Math.min(1, 50 / (Math.max(frameWidth, frameHeight) / resolution))
}

/** An effect still or one playback, drawn by the same code the Gym uses. */
export function EffectThumb({ effect, sheet, layerImages, size = 116, animate = false, loop = false, transparent = false }: {
  effect: EffectFile; sheet: string | null; layerImages?: Record<string, string>; size?: number; animate?: boolean; loop?: boolean; transparent?: boolean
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
    const castEnd = 600
    const layers = effectLayers(effect).filter((layer) => !layer.hidden)
    const layered = layers.filter(layer => layer.style === 'sheet').filter(layer => layer.sheet.file !== 'sheet.png')
    const life = effectLife(effect, castEnd)
    const still = layered.length ? Math.min(...layered.map(layer => layer.delayMs)) : life * 0.35
    let fit = effect.style === 'sheet' ? thumbSheetScale(effect.sheet) : 1
    const origin = { x: 29, y: effect.style === 'dust' && !layered.length ? 46 : 28 }
    if (layered.length) {
      fit = 1
      for (const layer of layered) {
        const rect = layerSheetRect(layer, 1)
        fit = Math.min(fit, 25 / Math.max(-rect.x, rect.x + rect.width, -rect.y, rect.y + rect.height))
      }
    }
    const paint = (age: number) => {
      ctx.clearRect(0, 0, world, world)
      if (!transparent) {
        ctx.fillStyle = '#0b0f15'
        ctx.fillRect(0, 0, world, world)
        ctx.fillStyle = '#2b323d'
        ctx.fillRect(0, 46, world, 1)
      }
      if (effect.style === 'trail' && !layered.length) {
        const x = animate ? Math.min(36, 14 + 36 * age / life) : 36
        for (let k = 3; k >= 1; k--) {
          ctx.fillStyle = `rgba(200,210,255,${0.12 * (4 - k)})`
          ctx.fillRect(Math.max(4, x - k * 7 - 1), 22, 10, 24)
        }
        ctx.fillStyle = '#d4d4d5'
        ctx.fillRect(x, 22, 10, 24)
        return
      }
      drawEffect(ctx, effect, age, origin, { seed: 7, scale: fit, flip: false, targetColors: [], sheets: bitmaps, castEnd, thumbnail: true })
    }
    paint(still)
    if (!animate || life <= 0) return
    const start = performance.now()
    const length = Math.min(life, 1500)
    const first = Math.min(...layers.map((layer) => layer.delayMs), life)
    let frame = requestAnimationFrame(function play(now) {
      const elapsed = loop ? (now - start) % (length + 350) : now - start
      if (!loop && elapsed >= length) { paint(still); return }
      paint(elapsed >= length ? still : first + (life - first) * elapsed / length)
      frame = requestAnimationFrame(play)
    })
    return () => cancelAnimationFrame(frame)
  }, [effect, bitmaps, size, animate, loop, transparent])
  return <canvas ref={ref} style={{ width: Math.floor(size / 58) * 58, height: Math.floor(size / 58) * 58, imageRendering: effectLayers(effect).some(layer => layer.style === 'sheet' && layer.sheet.display === 'smooth') ? 'auto' : 'pixelated' }} aria-hidden="true" />
}
