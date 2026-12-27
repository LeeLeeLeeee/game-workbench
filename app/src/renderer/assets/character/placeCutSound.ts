import type { MotionSound } from '../../../shared/motionSounds'

export const NEW_VOLUME = 60

/** Dropping on a wave replaces just that wave. A move carries its volume. */
export function placeCutSound(placed: MotionSound[], cut: number, sound: string, target?: MotionSound, from?: MotionSound): MotionSound[] {
  if (placed.some(entry => entry.cut === cut && entry.sound === sound)) return placed
  const next = { cut, sound, volume: from?.volume ?? NEW_VOLUME }
  if (!target && !from) return [...placed, next]
  return placed.flatMap(entry => {
    if (entry === target || (!target && entry === from)) return [next]
    return entry === from ? [] : [entry]
  })
}
