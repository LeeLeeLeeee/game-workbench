import { useEffect, useRef, useState } from 'react'
import { effectLife, type EffectFile, type SheetSpec } from '../../../shared/playAssets'
import { decodeImage, drawEffect } from '../../gym/playDraw'

export function thumbSheetScale({ frameWidth, frameHeight, resolution = 1 }: SheetSpec): number {
  return Math.min(1, 50 / (Math.max(frameWidth, frameHeight) / resolution))
}

/** A still of the effect at about a third of its life, drawn by the same code the Gym uses. */
export function EffectThumb({ effect, sheet, size = 116 }: { effect: EffectFile; sheet: string | null; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  useEffect(() => {
    if (!sheet) { setBitmap(null); return }
    let alive = true
    void decodeImage(sheet).then((next) => { if (alive) setBitmap(next) })
    return () => { alive = false }
  }, [sheet])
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
    const age = effectLife(effect, 600) * 0.35
    if (effect.style === 'trail') {
      for (let k = 3; k >= 1; k--) {
        ctx.fillStyle = `rgba(200,210,255,${0.12 * (4 - k)})`
        ctx.fillRect(14 + (3 - k) * 7, 22, 10, 24)
      }
      ctx.fillStyle = '#d4d4d5'
      ctx.fillRect(36, 22, 10, 24)
      return
    }
    const fit = effect.style === 'sheet' ? thumbSheetScale(effect.sheet) : 1
    drawEffect(ctx, effect, age, { x: 29, y: effect.style === 'dust' ? 46 : 28 }, { seed: 7, scale: fit, flip: false, targetColors: [], sheet: bitmap })
  }, [effect, bitmap, size])
  return <canvas ref={ref} style={{ width: Math.floor(size / 58) * 58, height: Math.floor(size / 58) * 58, imageRendering: 'pixelated' }} aria-hidden="true" />
}
