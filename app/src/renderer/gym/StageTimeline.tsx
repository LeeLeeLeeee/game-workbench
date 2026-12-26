// The default timeline under the stage: phases, frames, contact, hit-stop and every effect and sound lane, scrubbable.
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import { AT_LABEL, ATTACH_LABEL, WHEN_LABEL, type PlayWindow, type SkillEffect, type SoundWindow } from '../../shared/playAssets'
import { moveCue } from '../../shared/skillStage'
import { arrowKeys, drag, StageNumber } from '../assets/character/pointer'
import type { SoundAudio } from '../assets/sound/useSoundAudio'
import { effectWindows, fitValue, formatValue, frameAt, PARAMS, specOf, type EffectProfile, type LabEdit, type ParamSpec, type Slot, type Timeline } from './effects'
import { usePlayhead, type Playhead } from './playback'
import type { StagePlay } from './StageView'

const SOUND_OFFSET = PARAMS.find((spec) => spec.key === 'soundOffset') ?? PARAMS[0]

/** 자유 실험: the ends and marks can be pulled. */
export interface TimelineEdit {
  /** As kept, which a pull starts from. `refs` and `hit` are a skill's own when it plays, and rest here. */
  kept: { profile: EffectProfile; refs: SkillEffect[] | null; hit: boolean }
  /** The other side's values, faint beside this one's. */
  other: { slot: Slot; profile: EffectProfile }
  draft: (next: LabEdit | null) => void; change: (next: LabEdit) => void
  /** An effect was pressed. */
  press: (index: number, node: Element) => void
}
type NumberKey = ParamSpec['key']

export function TimelineView({ playhead, tl, profile, cursorRef, play, windows, phase, sound, nav, edit }: {
  playhead: Playhead; tl: Timeline; profile: EffectProfile; cursorRef: RefObject<HTMLDivElement | null>
  play: StagePlay | null; windows: PlayWindow[]; phase: (frame: number) => string
  /** The placeholder hit sound and the skill's attached sounds, as lanes. */
  sound: { on: boolean; windows: SoundWindow[]; attachedAudio?: SoundAudio; attachedOn: boolean }
  /** A press on the track seeks there; a frame button goes to that frame. */
  nav: { onSeek: (t: number) => void; onFrame: (frame: number) => void }
  edit?: TimelineEdit
}) {
  const { on: soundOn, windows: sounds, attachedAudio, attachedOn } = sound
  const { onSeek, onFrame } = nav
  const t = usePlayhead(playhead)
  const current = frameAt(tl, t)
  const body = useRef<HTMLDivElement>(null)
  const scrubbing = useRef(false)
  const w = effectWindows(tl.hitAt, tl.hitstop, profile, tl.contact, tl.knock)
  // The scale rests while an end is pulled, or the bar would run from the pointer.
  const [held, setHeld] = useState<number | null>(null), span = held ?? tl.total
  const pct = (ms: number): string => `${((ms / span) * 100).toFixed(3)}%`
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
    onSeek(Math.max(0, Math.min(tl.total - 0.01, ((clientX - rect.left) / rect.width) * span)))
  }
  const ticks: ReactNode[] = []
  // Labels near the right edge sit left of their tick line, so they stay inside the track.
  for (let ms = 0; ms <= tl.total; ms += 100) ticks.push(<span key={ms} className={`fx-tick${ms % 200 === 0 ? ' lab' : ''}${ms > tl.total * 0.9 ? ' end' : ''}`} style={{ left: pct(ms) }}>{ms % 200 === 0 ? ms : ''}</span>)
  const pull = (event: ReactPointerEvent, make: (dms: number, dy: number) => LabEdit, click?: () => void): void => {
    if (!edit) return
    const perMs = (event.currentTarget.closest('.fx-lane-track')?.clientWidth ?? 1) / span
    let next: LabEdit | null = null
    drag(event, { click, move: (dx, dy) => { if (!next) setHeld(span); next = make(dx / perMs, dy); edit.draft(next) },
      end: (_at, cancelled) => { setHeld(null); edit.draft(null); if (!cancelled && next) edit.change(next) } })
  }
  const kept = edit?.kept.profile ?? profile
  /** The end of a value's bar: sideways it lasts longer, `up` it is stronger. Delete turns it off. */
  const end = (name: string, at: number, keys: { along?: NumberKey; up?: NumberKey }, make: (dms: number, dy: number) => Partial<EffectProfile>, step: (dx: number, dy: number) => Partial<EffectProfile>, off: Partial<EffectProfile>, was: number | null): ReactNode => {
    if (!edit || !tl.contact) return null
    const shown = [keys.up, keys.along].filter((key): key is NumberKey => key !== undefined)
    const other = was !== null && was !== at && edit.other.profile
    return <>{other && <i className="fx-other" title={`${edit.other.slot}의 자리`} style={{ left: pct(was) }} />}
      <span className="fx-pull" data-end={at > span * 0.8 || undefined} style={{ left: pct(at) }}>
        <button type="button" className="fx-end" data-way={keys.up ? keys.along ? 'both' : 'up' : 'along'} title={[keys.along && '옆으로 끌면 시간', keys.up && '위로 끌면 세기', 'Delete로 끄기'].filter(Boolean).join(' · ')}
          aria-label={`${name} ${shown.map((key) => formatValue(specOf(key), profile[key])).join(', ')}`}
          onPointerDown={(event) => pull(event, (dms, dy) => ({ values: make(dms, dy) }))}
          onKeyDown={(event) => {
            if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); edit.change({ values: off }); return }
            arrowKeys((dx, dy) => edit.change({ values: step(dx, dy) }))(event)
          }} />
        <span className="fx-said">{shown.map((key) => <StageNumber key={key} text={formatValue(specOf(key), profile[key])} value={kept[key]} label={`${specOf(key).label} ${specOf(key).unit}`} onValue={(value) => edit.change({ values: { [key]: fitValue(key, value) } })} />)}</span>
      </span></>
  }
  const along = (key: 'hitstop' | 'flash', name: string): ReactNode => end(name, tl.hitAt + profile[key], { along: key }, (dms) => ({ [key]: fitValue(key, kept[key] + dms, 5) }),
    (dx, dy) => ({ [key]: fitValue(key, kept[key] + (dx || -dy) * 5) }), { [key]: 0 }, edit ? tl.hitAt + edit.other.profile[key] : null)
  // Off, it is pulled out from the contact, with the strength it starts with.
  const shakes = kept.shake > 0 && kept.shakeMs > 0, strength = shakes ? kept.shake : 2
  const shakeEnd = end('흔들림', w.shake?.[1] ?? tl.hitAt, { up: 'shake', along: 'shakeMs' }, (dms, dy) => ({ shakeMs: fitValue('shakeMs', (shakes ? kept.shakeMs : 0) + dms, 10), shake: fitValue('shake', strength - dy / 8) }),
    (dx, dy) => ({ shakeMs: fitValue('shakeMs', (shakes ? kept.shakeMs : 0) + dx * 10), shake: fitValue('shake', strength - dy) }), { shake: 0 }, edit && edit.other.profile.shake > 0 ? tl.hitAt + edit.other.profile.shakeMs : null)
  const flashEnd = end('화면 번쩍임', w.screenFlash?.[1] ?? tl.hitAt, { up: 'screenFlash' }, (_dms, dy) => ({ screenFlash: fitValue('screenFlash', kept.screenFlash - dy, 5) }),
    (dx, dy) => ({ screenFlash: fitValue('screenFlash', kept.screenFlash + (dx || -dy) * 5) }), { screenFlash: 0 }, null)
  const soundEnd = end('타격음', w.sound ?? tl.hitAt, { along: 'soundOffset', up: 'volume' }, (dms, dy) => ({ soundOffset: fitValue('soundOffset', kept.soundOffset + dms, 5), volume: fitValue('volume', kept.volume - dy, 5) }),
    (dx, dy) => ({ soundOffset: fitValue('soundOffset', kept.soundOffset + dx * 5), volume: fitValue('volume', kept.volume - dy * 5) }), { volume: 0 }, edit ? Math.max(0, tl.hitAt + edit.other.profile.soundOffset) : null)
  const nearestCut = (time: number): number => tl.starts.reduce((best, start, frame) => Math.abs(start - time) < Math.abs(tl.starts[best] - time) ? frame : best, 0)
  const contactKnob = edit?.kept.hit && <button type="button" className="fx-end fx-contact" data-way="along" style={{ left: pct(tl.hitAt) }} title="끌어서 맞는 컷 옮기기" aria-label={`맞는 컷 ${tl.hitFrame + 1}`}
    onPointerDown={(event) => pull(event, (dms) => ({ hit: nearestCut(tl.hitAt + dms) }))} onKeyDown={arrowKeys((dx, dy) => edit.change({ hit: Math.max(0, Math.min(tl.frames - 1, tl.hitFrame + (dx || -dy))) }))} />
  /** An attached effect: sideways it sticks to a cut or to the hit. */
  const cue = (refs: SkillEffect[], index: number, name: string, at: number, win: PlayWindow | undefined, body: ReactNode): ReactNode => {
    const moved = (time: number): LabEdit => ({ refs: refs.map((ref, i) => i === index ? moveCue(ref, time, tl.durations, tl.contact ? tl.hitBase : null, tl.hitFrame) : ref) })
    const stops = [...new Set([...tl.durations.reduce<number[]>((all, ms) => [...all, all[all.length - 1] + ms], [0]).slice(0, -1), tl.hitBase])].sort((a, b) => a - b)
    const here = stops.reduce((best, stop, i) => Math.abs(stop - at) < Math.abs(stops[best] - at) ? i : best, 0)
    return <button type="button" className="fx-ev fx-band soft fx-band-effect fx-cue" style={win ? { left: pct(win.t0), width: `max(14px, ${pct(win.t1 - win.t0)})` } : { left: 0 }} title="끌어서 시점 옮기기 · 눌러서 고치기 · Delete로 빼기" aria-label={`이펙트 ${index + 1} ${name}`}
      onPointerDown={(event) => { const node = event.currentTarget; if (win) pull(event, (dms) => moved(at + dms), () => edit?.press(index, node)) }}
      onClick={(event) => { if (event.detail === 0 || !win) edit?.press(index, event.currentTarget) }}
      onKeyDown={(event) => {
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); edit?.change({ refs: refs.filter((_, i) => i !== index) }); return }
        arrowKeys((dx, dy) => edit?.change(moved(stops[Math.max(0, Math.min(stops.length - 1, here + (dx || -dy)))])))(event)
      }}><i>{body}</i></button>
  }
  const lanes: [string, ReactNode][] = [
    [play ? '스킬 구간' : '미리보기 단계', phases.map((p) => <span key={p.t0} className={`fx-ev fx-phase ph-${p.phase === '타격' || p.phase === '발동' ? 'hit' : p.phase === '준비' ? 'prep' : 'rec'}`} style={{ left: pct(p.t0), width: pct(p.t1 - p.t0) }}><i>{p.phase}</i></span>)],
    ['프레임', tl.segs.map((seg) => seg.kind === 'frame'
      ? <button key={`f${seg.frame}`} type="button" className={`fx-ev fx-frame${seg.frame === current ? ' cur' : ''}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
        aria-label={`프레임 ${seg.frame + 1}로 이동, ${Math.round(seg.t1 - seg.t0)}ms`} aria-current={seg.frame === current ? 'true' : undefined} onClick={() => onFrame(seg.frame)}>{seg.frame + 1}</button>
      : <span key={seg.kind} className={`fx-ev ${seg.kind === 'freeze' ? 'fx-freeze' : 'fx-hold'}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
        title={seg.kind === 'freeze' ? `타격 정지 ${tl.hitstop}ms (프레임이 늘지 않음)` : '마지막 자세 유지 · 효과 끝까지'}><i>{seg.kind === 'freeze' ? '정지' : '유지'}</i></span>)],
    ['접촉', <><span key="c" className={`fx-mark${tl.contact ? '' : ' miss'}`} style={{ left: pct(tl.hitAt) }}><i>{tl.contact ? '접촉' : '빗나감'}</i></span>{contactKnob}</>],
    ['타격 정지', <>{band(w.hitstop, `${tl.hitstop}ms`, 'hatch')}{along('hitstop', '타격 정지')}</>],
    ['피격 번쩍임', <>{band(w.flash, `${profile.flash}ms`)}{along('flash', '피격 번쩍임')}</>],
    ['밀림', band(w.knock, `${profile.knockback}px`)]
  ]
  if (play) {
    play.skill.effects.forEach((ref, index) => {
      const effect = play.effects.get(ref.effect)
      const win = windows.find((item) => item.index === index)
      const text = `${AT_LABEL[ref.at]}${ref.at === 'frame' ? ` ${ref.frame + 1}` : ''} · ${WHEN_LABEL[ref.when]} · ${ATTACH_LABEL[ref.attach]}`
      const refs = edit?.kept.refs
      lanes.push([effect?.name ?? ref.effect, refs ? cue(refs, index, effect?.name ?? ref.effect, win?.startBase ?? 0, win, !effect ? '없는 이펙트' : win ? text : '빗나가서 안 나옴')
        : !effect ? <span className="fx-lane-empty fx-lane-missing">없는 이펙트 · {ref.effect}</span>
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
  }
  lanes.push(['카메라', <>{band(w.shake, `흔들림 ${profile.shake}px`)}{shakeEnd}</>], ['화면 번쩍임', <>{band(w.screenFlash, `${profile.screenFlash}%`)}{flashEnd}</>],
    ['소리', <>{w.sound === null ? <span className="fx-lane-empty">빗나감 · 없음</span>
      : <span className="fx-sound" style={{ left: pct(w.sound) }}><i>{soundOn ? '합성 임시음' : '소리 꺼짐'} {formatValue(SOUND_OFFSET, profile.soundOffset)}</i></span>}{soundEnd}</>])
  if (!play) {
    lanes.push(['접촉 파편', band(w.particles, `${profile.particles}개`, 'soft')], ['충격파', band(w.ring, `${profile.ringSize}px`, 'soft')],
      ['공격자 잔상', w.trail ? band(w.trail, `${profile.trailCount}개`, 'soft') : <span className="fx-lane-empty">끔</span>], ['바닥 먼지', band(w.dust, `${profile.dustCount}개`, 'soft')])
  }
  return <section className="fx-tl" aria-label="타임라인">
    <div className="fx-tl-head"><h2 className="h-section">타격과 연출 이벤트</h2>
      <span className="caption">폭 = 실제 시간 · 빗금 = 타격 정지 · 점선 = 마지막 자세 유지</span></div>
    <div className="fx-tl-body" ref={body} data-held={held !== null || undefined}
      onPointerDown={(event) => {
        if (event.target instanceof HTMLElement && event.target.closest('button, input')) return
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
