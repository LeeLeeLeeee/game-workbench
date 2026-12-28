import { useMemo } from 'react'
import type { EffectEntry } from '../../../shared/contracts/assets'
import { effectLife } from '../../../shared/playAssets'
import { drawEffect, effectImageSources } from '../../gym/playDraw'
import { useOwnedBitmaps } from '../../gym/stageAssets'

export function useLandingEffect(entry?: EffectEntry) {
  const sources = useMemo(() => new Map(entry ? effectImageSources(entry) : []), [entry])
  const sheets = useOwnedBitmaps(sources)
  const effect = entry?.effect
  const life = effect ? effectLife(effect, 0) : 0
  return (ctx: CanvasRenderingContext2D, age: number, x: number, y: number, scale: number) => {
    if (!effect || age < 0 || age >= life) return
    drawEffect(ctx, effect, age, { x, y }, { seed: 7, scale, flip: false, targetColors: [], sheets, castEnd: 0 })
  }
}
