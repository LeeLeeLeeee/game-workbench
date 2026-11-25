// The stage's play position (outside React state), the placeholder hit sound, and the frame they show.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { frameAt, type Timeline } from './effects'

/** The rAF loop moves `t`; subscribers re-render only when the coarse key (frame, freeze, events) changes. */
export class Playhead {
  t = 0
  /** Attacker frame and its phase (준비/타격·발동/회복) at t, kept by the paint loop. */
  frame = 0
  phase = ''
  playing = false
  last = 0
  private key = ''
  private listeners = new Set<() => void>()
  describe: (t: number) => string = () => ''
  request: () => void = () => undefined
  silence: () => void = () => undefined
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  snapshot = (): string => this.key
  publish(): void {
    const key = `${this.playing ? 1 : 0}|${this.describe(this.t)}`
    if (key === this.key) return
    this.key = key
    for (const listener of this.listeners) listener()
  }
  seek(t: number): void {
    this.silence()
    this.playing = false
    this.t = t
    this.request()
  }
  play(t: number): void {
    this.silence()
    this.t = t
    this.playing = true
    this.last = 0
    this.request()
  }
}

export function usePlayhead(playhead: Playhead): number {
  useSyncExternalStore(playhead.subscribe, playhead.snapshot)
  return playhead.t
}

/** Synthesized placeholder hit sound. The AudioContext opens only from a user action. */
export function useHitSound(): { unlock: () => void; play: (volume: number) => void; problem: string } {
  const context = useRef<AudioContext | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => () => {
    void context.current?.close().catch(() => undefined)
    context.current = null
  }, [])
  const unlock = (): void => {
    try {
      context.current ??= new AudioContext()
      void context.current.resume().catch(() => setProblem('소리를 켜지 못했습니다. 화면 연출은 그대로 볼 수 있습니다.'))
    } catch {
      setProblem('이 환경에서 소리를 낼 수 없습니다. 화면 연출은 그대로 볼 수 있습니다.')
    }
  }
  const play = (volume: number): void => {
    const audio = context.current
    if (!audio || volume <= 0) return
    try {
      const now = audio.currentTime
      const tone = audio.createOscillator()
      const gain = audio.createGain()
      tone.type = 'square'
      tone.frequency.setValueAtTime(240, now)
      tone.frequency.exponentialRampToValueAtTime(70, now + 0.11)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(0.0001 + 0.2 * (volume / 100), now + 0.008)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
      tone.connect(gain).connect(audio.destination)
      tone.start(now)
      tone.stop(now + 0.15)
    } catch {
      setProblem('소리를 재생하지 못했습니다. 화면 연출은 그대로 볼 수 있습니다.')
    }
  }
  return { unlock, play, problem }
}

/** The current attacker frame (for links that open the same frame elsewhere). */
export function useCurrentFrame(playhead: Playhead, tl: Timeline | null): number {
  const t = usePlayhead(playhead)
  return tl ? frameAt(tl, t) : 0
}
