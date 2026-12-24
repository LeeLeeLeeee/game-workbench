import { useEffect, useState } from 'react'
import { ARENA_H, ARENA_W } from '../../shared/arena'
import { compareScale, type Bounds, type FightExtent } from './fightCamera'
import { fightMoments, firstValueDifference } from '../../shared/fightRecord'
import { arenaShake, drawArena, sampleArena, type ArenaPicture } from './arenaPicture'

export interface FirstDifference {
  /** Null while it is looked for. */
  found: { time: number | null; pictureOnly: boolean } | null
}
const BUDGET_MS = 8

/** Everything the stage can show: the map, and the figures that stand past its edge. */
function whole({ main, rest }: FightExtent): Bounds {
  const boxes = [main, ...rest.values()]
  return { left: Math.floor(Math.min(0, ...boxes.map(({ left }) => left))), top: Math.floor(Math.min(0, ...boxes.map(({ top }) => top))),
    right: Math.ceil(Math.max(ARENA_W, ...boxes.map(({ right }) => right))), bottom: Math.ceil(Math.max(ARENA_H, ...boxes.map(({ bottom }) => bottom))) }
}

function surface({ left, top, right, bottom }: Bounds, scale: number): CanvasRenderingContext2D | null {
  const canvas = document.createElement('canvas')
  canvas.width = (right - left) * scale; canvas.height = (bottom - top) * scale
  return canvas.getContext('2d', { willReadFrequently: true })
}

function pixels(ctx: CanvasRenderingContext2D, picture: ArenaPicture, at: number, { left, top }: Bounds, scale: number): BigUint64Array {
  const state = sampleArena(picture.replay, at, picture.arena.durationMs), shake = arenaShake(picture, state), { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#121b24'; ctx.fillRect(0, 0, width, height)
  ctx.setTransform(scale, 0, 0, scale, (shake.x - left) * scale, (shake.y - top) * scale); ctx.imageSmoothingEnabled = false
  drawArena(ctx, picture, { at, state, game: true })
  return new BigUint64Array(ctx.getImageData(0, 0, width, height).data.buffer)
}

/**
 * The first moment the two fights differ, by place, hit points or picture. Every moment before the first other number is
 * drawn and compared, a few in each screen frame, so the screen goes on meanwhile. `same`: they have the same values.
 */
export function useFirstDifference(past: ArenaPicture, now: ArenaPicture, extent: FightExtent, same: boolean): FirstDifference {
  const [result, setResult] = useState<FirstDifference & { past: ArenaPicture; now: ArenaPicture } | null>(null)
  useEffect(() => {
    if (same || !past.complete || !now.complete) return
    const byValue = firstValueDifference(past.replay, now.replay)
    const moments = fightMoments(past.replay, now.replay).filter((time) => byValue === null || time < byValue)
    const box = whole(extent), scale = compareScale([past, now].flatMap((one) => [one.scale.attacker, one.scale.target])), a = surface(box, scale), b = surface(box, scale)
    const end = (time: number | null, pictureOnly: boolean): void => setResult({ past, now, found: { time, pictureOnly } })
    if (!a || !b) { end(byValue, false); return }
    let next = 0, raf = 0
    const look = (): void => {
      const until = performance.now() + BUDGET_MS
      while (next < moments.length && performance.now() < until) {
        const time = moments[next++], one = pixels(a, past, time, box, scale), other = pixels(b, now, time, box, scale)
        if (one.some((value, index) => value !== other[index])) { end(time, byValue === null); return }
      }
      if (next >= moments.length) { end(byValue, false); return }
      raf = requestAnimationFrame(look)
    }
    raf = requestAnimationFrame(look)
    return () => cancelAnimationFrame(raf)
  }, [past, now, extent, same])
  if (same) return { found: { time: null, pictureOnly: false } }
  return { found: result?.past === past && result.now === now ? result.found : null }
}
