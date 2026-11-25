// The stage's one rAF loop: moves the clock while playing (hit sound, attached sounds, A/B wrap), paints, then stops
// when paused (no idle redraws). The playhead asks for a frame (request); app control paints at once (paintRef).
import { useEffect, type MutableRefObject, type RefObject } from 'react'
import { advance, frameAt, frozenAt, soundDue } from './effects'
import type { Playhead } from './playback'
import { drawLive, type Live } from './stagePaint'

interface LoopArgs {
  playhead: Playhead
  live: MutableRefObject<Live | null>
  callbacks: MutableRefObject<{ onWrap?: () => void; onSound: (volume: number) => void }>
  /** Set while app control plays: no sound. */
  silentControl: MutableRefObject<boolean>
  phaseRef: MutableRefObject<(frame: number) => string>
  paintRef: MutableRefObject<() => boolean>
  canvasRef: RefObject<HTMLCanvasElement | null>
  /** The timeline cursor (`--p`) and the ms readout, updated without a React render. */
  cursorRef: RefObject<HTMLDivElement | null>
  readoutRef: RefObject<HTMLSpanElement | null>
}

export function usePaintLoop({ playhead, live, callbacks, silentControl, phaseRef, paintRef, canvasRef, cursorRef, readoutRef }: LoopArgs): void {
  useEffect(() => {
    let raf = 0
    const tick = (now: number): void => {
      raf = 0
      const current = live.current
      if (current && playhead.playing) {
        const dt = playhead.last ? Math.min(64, now - playhead.last) : 0
        playhead.last = now
        const previous = playhead.t
        const step = advance(previous, dt, current.speed, current.input.tl.total, current.loop)
        if (!silentControl.current && current.soundOn && soundDue(current.sound, previous, step, current.input.tl.total)) callbacks.current.onSound(current.input.profile.volume)
        current.attachedAudio?.step(current.sounds, previous, step, current.input.tl.total, current.speed, current.attachedOn && !silentControl.current && !current.attachedAudio.loading)
        playhead.t = step.t
        if (step.ended) playhead.playing = false
        if (step.wrapped && current.alternate) callbacks.current.onWrap?.()
      }
      if (current) paint(current)
      playhead.publish()
      if (playhead.playing) raf = requestAnimationFrame(tick)
    }
    const paint = (current: Live): void => {
      const ctx = canvasRef.current?.getContext('2d')
      const t = playhead.t
      const { tl } = current.input
      playhead.frame = frameAt(tl, t)
      playhead.phase = phaseRef.current(playhead.frame)
      if (ctx) drawLive(ctx, current, t)
      cursorRef.current?.style.setProperty('--p', String(Math.min(1, t / tl.total)))
      if (readoutRef.current) {
        const frozen = frozenAt(tl, t) ? ` · 정지 ${Math.round(t - tl.hitAt)}/${tl.hitstop}ms` : ''
        readoutRef.current.textContent = `${Math.round(t)}/${Math.round(tl.total)}ms${frozen}`
      }
    }
    playhead.request = () => {
      if (!raf) raf = requestAnimationFrame(tick)
    }
    paintRef.current = () => {
      const current = live.current
      if (!current || !canvasRef.current?.width) return false
      paint(current)
      playhead.publish()
      return true
    }
    playhead.request()
    return () => {
      cancelAnimationFrame(raf)
      playhead.request = () => undefined
      paintRef.current = () => false
    }
  }, [playhead])
}
