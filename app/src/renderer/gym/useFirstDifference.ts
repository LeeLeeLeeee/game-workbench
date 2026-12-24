import { useEffect, useState } from 'react'
import { ARENA_H, ARENA_W } from '../../shared/arena'
import { fightMoments, firstValueDifference } from '../../shared/fightRecord'
import { arenaShake, drawArena, openArena, sampleArena, type ArenaPicture } from './arenaPicture'

export interface FirstDifference {
  /** Null while it is looked for. */
  found: { time: number | null; pictureOnly: boolean } | null
}
/** Actors are drawn at half size, so at twice the map one sheet pixel is one canvas pixel: nothing is lost. */
const SCALE = 2
const BUDGET_MS = 8

function surface(): CanvasRenderingContext2D | null {
  const canvas = document.createElement('canvas')
  canvas.width = ARENA_W * SCALE; canvas.height = ARENA_H * SCALE
  return canvas.getContext('2d', { willReadFrequently: true })
}

function pixels(ctx: CanvasRenderingContext2D, picture: ArenaPicture, at: number): BigUint64Array {
  const state = sampleArena(picture.replay, at, picture.arena.durationMs)
  openArena(ctx, null, arenaShake(picture, state), SCALE)
  drawArena(ctx, picture, { at, state })
  return new BigUint64Array(ctx.getImageData(0, 0, ARENA_W * SCALE, ARENA_H * SCALE).data.buffer)
}

/**
 * The first moment the two fights differ, by place, hit points or picture. Every moment before the first other number is
 * drawn and compared, a few in each screen frame, so the screen goes on meanwhile. `same`: they have the same values.
 */
export function useFirstDifference(past: ArenaPicture, now: ArenaPicture, same: boolean): FirstDifference {
  const [result, setResult] = useState<FirstDifference & { past: ArenaPicture; now: ArenaPicture } | null>(null)
  useEffect(() => {
    if (same || !past.complete || !now.complete) return
    const byValue = firstValueDifference(past.replay, now.replay)
    const moments = fightMoments(past.replay, now.replay).filter((time) => byValue === null || time < byValue)
    const a = surface(), b = surface()
    const end = (time: number | null, pictureOnly: boolean): void => setResult({ past, now, found: { time, pictureOnly } })
    if (!a || !b) { end(byValue, false); return }
    let next = 0, raf = 0
    const look = (): void => {
      const until = performance.now() + BUDGET_MS
      while (next < moments.length && performance.now() < until) {
        const time = moments[next++], one = pixels(a, past, time), other = pixels(b, now, time)
        if (one.some((value, index) => value !== other[index])) { end(time, byValue === null); return }
      }
      if (next >= moments.length) { end(byValue, false); return }
      raf = requestAnimationFrame(look)
    }
    raf = requestAnimationFrame(look)
    return () => cancelAnimationFrame(raf)
  }, [past, now, same])
  if (same) return { found: { time: null, pictureOnly: false } }
  return { found: result?.past === past && result.now === now ? result.found : null }
}
