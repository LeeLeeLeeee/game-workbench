import { useEffect, useState, useSyncExternalStore } from 'react'

/**
 * The effects' clock (impl-plan F1 "시간"): it runs while the stage plays and stops with it, so pausing stops the picture
 * and the effects together. Only what reads it (the stage pictures, the 읽는 줄) draws again as it runs.
 */
export class EffectClock {
  private ms = 0
  private bright: number | null = null
  private running = false
  private last = 0
  private frame = 0
  private readonly listeners = new Set<() => void>()

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly time = (): number => this.ms
  /** Pixels brighter than the picked glow's threshold, as the preview counted them now; null when none is counted. */
  readonly brightPixels = (): number | null => this.bright

  private emit(): void { for (const listener of this.listeners) listener() }

  set(ms: number): void {
    if (ms === this.ms) return
    this.ms = ms
    this.last = performance.now()
    this.emit()
  }

  setBright(count: number | null): void {
    if (count === this.bright) return
    this.bright = count
    this.emit()
  }

  play(on: boolean): void {
    if (on === this.running) return
    this.running = on
    cancelAnimationFrame(this.frame)
    if (!on) return
    this.last = performance.now()
    const tick = (now: number): void => {
      if (!this.running) return
      this.ms += Math.max(0, now - this.last)
      this.last = now
      this.emit()
      this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }
}

export function useEffectClock(): EffectClock {
  const [clock] = useState(() => new EffectClock())
  useEffect(() => () => clock.play(false), [clock])
  return clock
}

export const useClockTime = (clock: EffectClock): number => useSyncExternalStore(clock.subscribe, clock.time)
export const useBrightPixels = (clock: EffectClock): number | null => useSyncExternalStore(clock.subscribe, clock.brightPixels)
