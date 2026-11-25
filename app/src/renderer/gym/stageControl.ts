// Workbench MCP: the same stage and clock, driven by app-control commands (src/renderer/control/appControl.ts).
import { useEffect, type MutableRefObject, type RefObject } from 'react'
import type { CaptureMoment, MotionView, StageState, StageTarget, StageTimeline } from '../../shared/types'
import type { PlayWindow } from '../../shared/playAssets'
import { registerStage, type PlaybackChange } from '../control/appControl'
import { activeEvents, frameAt, frozenAt, resumeFrom } from './effects'
import type { Playhead } from './playback'
import { activeWindows, type Live } from './stagePaint'

export interface StageControlArgs {
  playhead: Playhead
  /** The paint loop's inputs and the latest render facts (read outside React). */
  live: MutableRefObject<Live | null>
  info: MutableRefObject<{ motion: MotionView | null; waiting: string | null; tag: string }>
  phaseRef: MutableRefObject<(frame: number) => string>
  /** Paints now; false while the stage is not ready. */
  paintRef: MutableRefObject<() => boolean>
  canvasRef: RefObject<HTMLCanvasElement | null>
  stageRef: RefObject<HTMLDivElement | null>
  /** Set while app control plays: the hit sound and attached sounds stay silent. */
  silentControl: MutableRefObject<boolean>
  setLoop: (loop: boolean) => void
  setSpeed: (speed: number) => void
}

/** Registers the stage for `control` (null: not registered) while it is shown. */
export function useStageControl(control: StageTarget | null, args: StageControlArgs): void {
  const { playhead, live, info: infoRef, phaseRef, paintRef, canvasRef, stageRef, silentControl, setLoop, setSpeed } = args
  const controlKey = control ? JSON.stringify(control) : ''
  useEffect(() => {
    if (!control) return
    const windowsNow = (): PlayWindow[] => live.current?.windows ?? []
    const stateAt = (t: number): StageState => {
      const current = live.current
      if (!current) throw new Error('무대가 준비되지 않았습니다.')
      const { tl: line, profile: values, scene: sc } = current.input
      const frame = frameAt(line, t)
      const intent = infoRef.current.motion?.frameIntents?.[frame]
      return {
        target: control, showing: infoRef.current.tag, playing: playhead.playing, loop: current.loop, speed: current.speed,
        timeMs: Math.round(t), totalMs: Math.round(line.total), animFrame: frame + 1, frames: line.frames, phase: phaseRef.current(frame), frozen: frozenAt(line, t),
        intent: intent?.intent ?? null, next: intent?.next ?? null,
        events: [...activeEvents(line, values, t), ...activeWindows(windowsNow(), t).map((w) => w.effect.name)], scene: sc
      }
    }
    return registerStage({
      target: control,
      status: () => {
        if (infoRef.current.waiting) return { ready: false, reason: infoRef.current.waiting, hard: true }
        const current = live.current
        if (!current || !canvasRef.current?.width) return { ready: false, reason: '스프라이트를 불러오는 중입니다.', hard: false }
        for (const w of current.windows) {
          if (w.effect.style !== 'sheet') continue
          if (!current.play?.sheets.has(w.effect.id)) return { ready: false, reason: `이펙트 ${w.effect.name}의 시트 그림이 없습니다.`, hard: true }
          if (!current.bitmaps.has(w.effect.id)) return { ready: false, reason: `이펙트 ${w.effect.name}의 시트를 읽는 중입니다.`, hard: false }
        }
        return { ready: true }
      },
      state: () => stateAt(playhead.t),
      timeline: (): StageTimeline => {
        const current = live.current
        if (!current) throw new Error('무대가 준비되지 않았습니다.')
        const line = current.input.tl
        const intents = infoRef.current.motion?.frameIntents
        return {
          contactMs: Math.round(line.hitAt), hitstopMs: line.hitstop, totalMs: Math.round(line.total),
          frames: line.starts.map((start, index) => ({ animFrame: index + 1, startMs: Math.round(start), endMs: Math.round(line.ends[index]), phase: phaseRef.current(index), intent: intents?.[index]?.intent ?? null })),
          effects: current.windows.map((w) => ({ name: w.effect.name, effect: w.effect.id, at: w.ref.at, when: w.ref.when, attach: w.ref.attach, startMs: Math.round(w.t0), endMs: Math.round(w.t1) }))
        }
      },
      timeFor: (at: { timeMs: number | null; animFrame: number | null; moment: CaptureMoment | null }): number | string => {
        const line = live.current?.input.tl
        if (!line) return '무대가 준비되지 않았습니다.'
        const last = line.total - 0.01
        if (at.timeMs !== null) return Math.max(0, Math.min(last, at.timeMs))
        if (at.animFrame !== null) return at.animFrame > line.frames ? `이 동작은 프레임 ${line.frames}까지입니다.` : line.starts[at.animFrame - 1]
        if (at.moment === 'start') return 0
        if (at.moment === 'before-contact') return line.hitFrame > 0 ? line.starts[line.hitFrame - 1] : 0
        if (at.moment === 'contact') return Math.min(last, line.hitAt)
        if (at.moment === 'after-hitstop') return Math.min(last, line.hitAt + line.hitstop + 80)
        if (at.moment === 'end') return last
        return Math.min(last, playhead.t)
      },
      apply: (change: PlaybackChange) => {
        silentControl.current = true
        live.current?.attachedAudio?.stop()
        if (change.loop !== null) setLoop(change.loop)
        if (change.speed !== null) setSpeed(change.speed)
        const total = live.current?.input.tl.total ?? 0
        if (change.action === 'play') playhead.play(resumeFrom(playhead.t, total))
        if (change.action === 'pause') playhead.seek(playhead.t)
      },
      applied: (change: PlaybackChange) => {
        const current = live.current
        return Boolean(current) && (change.loop === null || current?.loop === change.loop) && (change.speed === null || current?.speed === change.speed)
      },
      reveal: () => stageRef.current?.scrollIntoView({ block: 'nearest' }),
      seek: (timeMs: number) => { silentControl.current = true; playhead.seek(timeMs) },
      paint: () => paintRef.current(),
      png: () => canvasRef.current?.toDataURL('image/png').split(',')[1] ?? null
    })
  }, [controlKey, playhead]) // controlKey stands for `control`
}
