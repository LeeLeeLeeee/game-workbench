// Under the stage: the transport (play, step, speed, loop) and what the shown frame does.
import type { RefObject } from 'react'
import type { MotionView } from '../../shared/types'
import type { PlayWindow } from '../../shared/playAssets'
import { Button, Icon } from '../ui'
import { activeEvents, frameAt, frozenAt, type EffectProfile, type Timeline } from './effects'
import { usePlayhead, type Playhead } from './playback'
import { activeWindows } from './stagePaint'

export function Transport({ stageId, playhead, tl, readoutRef, speed, loop, loopDisabled, onSpeed, onLoop, onToggle, onRestart, onStep }: {
  /** The stage these controls play (StageView's keys: Space on its play button is that stage's only). */
  stageId?: string
  playhead: Playhead; tl: Timeline; readoutRef: RefObject<HTMLSpanElement | null>; speed: number; loop: boolean; loopDisabled?: boolean
  onSpeed: (value: number) => void; onLoop: (value: boolean) => void; onToggle: () => void; onRestart: () => void; onStep: (direction: number) => void
}) {
  const t = usePlayhead(playhead)
  const frame = frameAt(tl, t)
  const playing = playhead.playing
  const name = playing ? '일시정지' : t <= 0 || t >= tl.total - 0.5 ? '재생' : '이어서 재생'
  return <div className="fx-transport" data-stage={stageId}>
    <Button variant="icon" aria-label="처음으로" icon={<Icon name="rewind" />} onClick={onRestart} />
    <Button variant="icon" aria-label="이전 프레임" icon={<Icon name="chevronLeft" />} onClick={() => onStep(-1)} />
    <Button variant="icon" className="fx-play" aria-label={name} icon={<Icon name={playing ? 'pause' : 'play'} />} onClick={onToggle} />
    <Button variant="icon" aria-label="다음 프레임" icon={<Icon name="chevronRight" />} onClick={() => onStep(1)} />
    <span className="fx-readout"><b>프레임 {frame + 1}</b><span className="secondary">/{tl.frames}</span><span ref={readoutRef} className="secondary" /></span>
    <span className="fx-grow" />
    <div className="fx-seg" role="group" aria-label="속도">
      {[0.25, 0.5, 1].map((value) => <Button key={value} variant="segment" pressed={speed === value} onClick={() => onSpeed(value)}>{value}×</Button>)}
    </div>
    <label className="fx-check"><input type="checkbox" checked={loop} disabled={loopDisabled} onChange={(event) => onLoop(event.target.checked)} />반복</label>
    {loopDisabled && <span className="caption">쓰러짐 보기 중에는 반복하지 않음</span>}
  </div>
}

export function IntentPanel({ playhead, tl, profile, motion, windows, phase, skill }: {
  playhead: Playhead; tl: Timeline; profile: EffectProfile; motion: MotionView | null; windows: PlayWindow[]; phase: (frame: number) => string; skill: boolean
}) {
  const t = usePlayhead(playhead)
  const frame = frameAt(tl, t)
  const frozen = frozenAt(tl, t)
  const intent = motion?.frameIntents?.[frame]
  const events = [...activeEvents(tl, profile, t), ...activeWindows(windows, t).map((w) => w.effect.name)]
  return <section className="fx-intent" aria-label="선택한 프레임">
    <div className="fx-int-cell"><span className="fx-lbl">어떤 단계</span><b className="fx-int-phase">{phase(frame)}</b>
      <span className="caption">프레임 {frame + 1} / {tl.frames} · {skill ? '스킬의 준비·발동·회복' : `맞는 프레임 ${tl.hitFrame + 1} 기준 미리보기`}</span></div>
    <div className="fx-int-cell"><span className="fx-lbl">지금 일어나는 일</span>
      <b>{frozen ? '타격 정지 중: ' : ''}{intent?.intent ?? '적어 둔 것 없음'}</b>
      <span className="caption" aria-live="polite">{events.length ? events.join(' · ') : '연출 없음'}</span></div>
    <div className="fx-int-cell"><span className="fx-lbl">다음 변화</span><span>{intent?.next ?? '적어 둔 것 없음'}</span></div>
  </section>
}

/**
 * The three cells of IntentPanel as words under the play line (Skill-Sheet.dc.html, U3 review): the first line is the
 * phase, what happens now and the 연출 playing; the second the next change, so a long first line never pushes it out.
 * A line too long for its place ends in "…"; it takes the keyboard focus and is named by its whole words.
 */
export function IntentLine({ playhead, tl, profile, motion, windows, phase }: {
  playhead: Playhead; tl: Timeline; profile: EffectProfile; motion: MotionView | null; windows: PlayWindow[]; phase: (frame: number) => string
}) {
  const t = usePlayhead(playhead)
  const frame = frameAt(tl, t)
  const intent = motion?.frameIntents?.[frame]
  const events = [...activeEvents(tl, profile, t), ...activeWindows(windows, t).map((w) => w.effect.name)]
  const now = [phase(frame), frozenAt(tl, t) ? '타격 정지 중' : '', intent?.intent ?? '', `연출 ${events.length ? events.join(', ') : '없음'}`].filter(Boolean).join(' · ')
  const next = `다음 변화 ${intent?.next ?? '적어 둔 것 없음'}`
  return <div className="fx-intent-line" role="group" aria-label="선택한 프레임">
    <p tabIndex={0} aria-label={now} aria-live="polite" title={now}>{now}</p>
    <p tabIndex={0} aria-label={next} title={next}>{next}</p>
  </div>
}
