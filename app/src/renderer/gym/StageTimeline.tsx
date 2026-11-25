// The default timeline under the stage: phases, frames, contact, hit-stop and every effect and sound lane, scrubbable.
import { useRef, type ReactNode, type RefObject } from 'react'
import { AT_LABEL, ATTACH_LABEL, WHEN_LABEL, type PlayWindow, type SoundWindow } from '../../shared/playAssets'
import type { SoundAudio } from '../assets/sound/useSoundAudio'
import { effectWindows, formatValue, frameAt, PARAMS, type EffectProfile, type Timeline } from './effects'
import { usePlayhead, type Playhead } from './playback'
import type { StagePlay } from './StageView'

const SOUND_OFFSET = PARAMS.find((spec) => spec.key === 'soundOffset') ?? PARAMS[0]

export function TimelineView({ playhead, tl, profile, cursorRef, play, windows, phase, sound, nav }: {
  playhead: Playhead; tl: Timeline; profile: EffectProfile; cursorRef: RefObject<HTMLDivElement | null>
  play: StagePlay | null; windows: PlayWindow[]; phase: (frame: number) => string
  /** The placeholder hit sound and the skill's attached sounds, as lanes. */
  sound: { on: boolean; windows: SoundWindow[]; attachedAudio?: SoundAudio; attachedOn: boolean }
  /** A press on the track seeks there; a frame button goes to that frame. */
  nav: { onSeek: (t: number) => void; onFrame: (frame: number) => void }
}) {
  const { on: soundOn, windows: sounds, attachedAudio, attachedOn } = sound
  const { onSeek, onFrame } = nav
  const t = usePlayhead(playhead)
  const current = frameAt(tl, t)
  const body = useRef<HTMLDivElement>(null)
  const scrubbing = useRef(false)
  const w = effectWindows(tl.hitAt, tl.hitstop, profile, tl.contact, tl.knock)
  const pct = (ms: number): string => `${((ms / tl.total) * 100).toFixed(3)}%`
  const off = tl.contact ? '끔' : '빗나감 · 없음'
  const band = (win: [number, number] | null, text: string, cls = ''): ReactNode => win
    ? <span className={`fx-ev fx-band ${cls}`} style={{ left: pct(win[0]), width: pct(win[1] - win[0]) }}><i>{text}</i></span>
    : <span className="fx-lane-empty">{off}</span>
  const phases: { phase: string; t0: number; t1: number }[] = []
  for (const seg of tl.segs) {
    const name = seg.kind === 'hold' ? '회복' : phase(seg.frame)
    const last = phases[phases.length - 1]
    if (last && last.phase === name) last.t1 = seg.t1
    else phases.push({ phase: name, t0: seg.t0, t1: seg.t1 })
  }
  const seekAt = (clientX: number): void => {
    const track = body.current?.querySelector('.fx-lane-track')
    if (!track) return
    const rect = track.getBoundingClientRect()
    onSeek(Math.max(0, Math.min(tl.total - 0.01, ((clientX - rect.left) / rect.width) * tl.total)))
  }
  const ticks: ReactNode[] = []
  // Labels near the right edge sit left of their tick line, so they stay inside the track.
  for (let ms = 0; ms <= tl.total; ms += 100) ticks.push(<span key={ms} className={`fx-tick${ms % 200 === 0 ? ' lab' : ''}${ms > tl.total * 0.9 ? ' end' : ''}`} style={{ left: pct(ms) }}>{ms % 200 === 0 ? ms : ''}</span>)
  const lanes: [string, ReactNode][] = [
    [play ? '스킬 구간' : '미리보기 단계', phases.map((p) => <span key={p.t0} className={`fx-ev fx-phase ph-${p.phase === '타격' || p.phase === '발동' ? 'hit' : p.phase === '준비' ? 'prep' : 'rec'}`} style={{ left: pct(p.t0), width: pct(p.t1 - p.t0) }}><i>{p.phase}</i></span>)],
    ['프레임', tl.segs.map((seg) => seg.kind === 'frame'
      ? <button key={`f${seg.frame}`} type="button" className={`fx-ev fx-frame${seg.frame === current ? ' cur' : ''}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
        aria-label={`프레임 ${seg.frame + 1}로 이동, ${Math.round(seg.t1 - seg.t0)}ms`} aria-current={seg.frame === current ? 'true' : undefined} onClick={() => onFrame(seg.frame)}>{seg.frame + 1}</button>
      : <span key={seg.kind} className={`fx-ev ${seg.kind === 'freeze' ? 'fx-freeze' : 'fx-hold'}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
        title={seg.kind === 'freeze' ? `타격 정지 ${tl.hitstop}ms (프레임이 늘지 않음)` : '마지막 자세 유지: 효과가 끝날 때까지'}><i>{seg.kind === 'freeze' ? '정지' : '유지'}</i></span>)],
    ['접촉', <span key="c" className={`fx-mark${tl.contact ? '' : ' miss'}`} style={{ left: pct(tl.hitAt) }}><i>{tl.contact ? '접촉' : '빗나감'}</i></span>],
    ['타격 정지', band(w.hitstop, `${tl.hitstop}ms`, 'hatch')],
    ['피격 번쩍임', band(w.flash, `${profile.flash}ms`)],
    ['밀림', band(w.knock, `${profile.knockback}px`)]
  ]
  if (play) {
    play.skill.effects.forEach((ref, index) => {
      const effect = play.effects.get(ref.effect)
      const win = windows.find((item) => item.index === index)
      const text = `${AT_LABEL[ref.at]}${ref.at === 'frame' ? ` ${ref.frame + 1}` : ''} · ${WHEN_LABEL[ref.when]} · ${ATTACH_LABEL[ref.attach]}`
      lanes.push([effect?.name ?? ref.effect, !effect ? <span className="fx-lane-empty fx-lane-missing">없는 이펙트 · {ref.effect}</span>
        : win ? <span className="fx-ev fx-band soft fx-band-effect" style={{ left: pct(win.t0), width: pct(win.t1 - win.t0) }} title={text}><i>{text}</i></span>
          : <span className="fx-lane-empty">빗나가서 안 나옴</span>])
    })
    ;(play.skill.sounds ?? []).forEach((ref, index) => {
      const win = sounds.find((item) => item.index === index)
      const item = attachedAudio?.items.get(ref.sound)
      const text = `${item?.detail?.sound?.name ?? ref.sound} · ${AT_LABEL[ref.at]}${ref.at === 'frame' ? ` ${ref.frame + 1}` : ''} · ${WHEN_LABEL[ref.when]} · 크기 ${ref.volume}${attachedOn ? '' : ' · 꺼짐'}`
      lanes.push(['붙인 소리', item?.problem ? <span className="fx-lane-empty fx-lane-missing">{item.problem}</span>
        : win ? <span className="fx-sound" style={{ left: pct(win.t0) }} title={text}><i>{text}</i></span> : <span className="fx-lane-empty">빗나가서 안 나옴</span>])
    })
  } else {
    lanes.push(['접촉 파편', band(w.particles, `${profile.particles}개`, 'soft')], ['충격파', band(w.ring, `${profile.ringSize}px`, 'soft')],
      ['공격자 잔상', w.trail ? band(w.trail, `${profile.trailCount}개`, 'soft') : <span className="fx-lane-empty">끔</span>], ['바닥 먼지', band(w.dust, `${profile.dustCount}개`, 'soft')])
  }
  lanes.push(['카메라', band(w.shake, `흔들림 ${profile.shake}px`)], ['화면 번쩍임', band(w.screenFlash, `${profile.screenFlash}%`)],
    ['소리', w.sound === null ? <span className="fx-lane-empty">빗나감 · 없음</span>
      : <span className="fx-sound" style={{ left: pct(w.sound) }}><i>{soundOn ? '합성 임시음' : '소리 꺼짐'} {formatValue(SOUND_OFFSET, profile.soundOffset)}</i></span>])
  return <section className="fx-tl" aria-label="타임라인">
    <div className="fx-tl-head"><h2 className="h-section">타격과 연출 이벤트</h2>
      <span className="caption">폭은 실제 시간 비례. 빗금은 타격 정지(시간이 멈춤), 점선은 효과가 끝날 때까지 마지막 자세 유지.</span></div>
    <div className="fx-tl-body" ref={body}
      onPointerDown={(event) => {
        if (event.target instanceof HTMLElement && event.target.closest('button')) return
        if (!(event.target instanceof HTMLElement) || !event.target.closest('.fx-lane-track')) return
        scrubbing.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        seekAt(event.clientX)
      }}
      onPointerMove={(event) => { if (scrubbing.current) seekAt(event.clientX) }}
      onPointerUp={() => { scrubbing.current = false }}
      onPointerCancel={() => { scrubbing.current = false }}>
      {lanes.map(([name, content], index) => <div key={`${index}-${name}`} className={`fx-lane${name === '프레임' ? ' fx-lane-frames' : ''}`}><span className="fx-lane-lbl" title={name}>{name}</span><div className="fx-lane-track">{content}</div></div>)}
      <div className="fx-lane fx-lane-ruler"><span className="fx-lane-lbl">ms</span><div className="fx-lane-track">{ticks}</div></div>
      <div className="fx-tl-cursor" ref={cursorRef} aria-hidden="true" />
    </div>
  </section>
}
