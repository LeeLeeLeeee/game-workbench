import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { DEFAULT_COMBAT } from '../../shared/combat'
import { deliveryOf } from '../../shared/arena'
import { AT_LABEL, ATTACH_LABEL, attackBoxes, WHEN_LABEL, type EffectAttach, type SkillFile } from '../../shared/playAssets'
import {
  DEFAULT_ROLE_LABEL, FEEDBACK_KINDS, FEEDBACK_LABEL, fires, motionWord, newFeedback, nextPieceId, pieceLength, RESULT_LABEL, replacedDefaults,
  triggerText, type DefaultRole, type Feedback, type FeedbackFields, type FeedbackKind, type FeedbackTrigger, type MotionEvent, type PreviewResult, type SkillHit
} from '../../shared/skillFeedback'
import { frameAt } from '../gym/effects'
import { NumberInput, usePlayhead, type StageTimelineContext } from '../gym/StageView'
import { PIECE_INDEX, pieceTimes } from './feedbackPlay'
import './track.css'

// S4 끄는 타임라인: 동작 사건 줄과 명중 줄을 나누고, 결과(맞음·막힘·죽임·빗나감)마다 일어나는 연출 조각을 줄로 보인다.
// 조각 띠의 몸통을 끌면 지연이, 오른쪽 끝을 끌면 길이가 바뀐다. 동작 사건 마름모는 프레임 칸에 붙는다.
// 줄 수는 조각·사건을 더하거나 지울 때만 바뀌고, 재생·결과 전환·고르기에서는 바뀌지 않는다.

type Skill = SkillFile & FeedbackFields
type Pick = { kind: 'piece'; index: number } | { kind: 'event'; index: number } | { kind: 'hit'; group: number } | null
type Drag = { what: 'delay' | 'length' | 'frame'; index: number; x: number; width: number; from: number; value: number; moved: boolean }

export interface TrackOptions {
  effects: { id: string; name: string }[]
  sounds: { id: string; name: string }[]
  /** 이 장면의 피격자 이름(명중 줄 글자). */
  targetName: string
}

const CONTACT_TRIGGER: Record<PreviewResult, FeedbackTrigger> = { hit: { kind: 'hit' }, kill: { kind: 'hit' }, block: { kind: 'block' }, miss: { kind: 'miss' } }
const ATTACH = Object.keys(ATTACH_LABEL) as EffectAttach[]

export function SkillTrack({ context, skill, result, editable, lockedReason, options, onChange }: {
  context: StageTimelineContext
  skill: Skill
  result: PreviewResult
  /** false: 에이전트 제안·옛 형식처럼 고칠 수 없는 값을 보는 중. */
  editable: boolean
  lockedReason: string
  options: TrackOptions
  onChange: (patch: Partial<Skill>) => void
}) {
  const { playhead, tl, profile, cursorRef, windows, sounds, phase, onSeek, onFrame } = context
  const t = usePlayhead(playhead)
  const current = frameAt(tl, t)
  const body = useRef<HTMLDivElement>(null)
  const scrubbing = useRef(false)
  const [pick, setPick] = useState<Pick>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const events = skill.motionEvents ?? []
  const pieces = skill.feedbacks ?? []
  const hits = skill.hits ?? []
  const contact = result !== 'miss'
  const pct = (ms: number): string => `${((Math.max(0, ms) / tl.total) * 100).toFixed(3)}%`
  const startOf = (frame: number): number => tl.durations.slice(0, Math.max(0, Math.min(frame, tl.durations.length))).reduce((a, b) => a + b, 0)
  /** 동작 시각(정지 제외) → 타임라인 시각. 맞는 순간 뒤는 정지만큼 밀린다. */
  const real = (base: number): number => base > tl.hitBase ? base + tl.hitstop : base
  const none = (text: string): ReactNode => <span className="fx-lane-empty">{text}</span>
  const notHere = none(`${RESULT_LABEL[result]}에선 일어나지 않음`)
  const replaced = replacedDefaults(pieces.filter((piece) => piece.trigger.kind !== 'motion' && fires(piece.trigger, result)), result)
  const times = pieceTimes(skill, tl.durations, result)

  const setPieces = (next: Feedback[]): void => onChange({ feedbacks: next })
  const setPiece = (index: number, patch: Partial<Feedback>): void => setPieces(pieces.map((piece, i) => i === index ? { ...piece, ...patch } as Feedback : piece))
  const setEvents = (next: MotionEvent[]): void => onChange({ motionEvents: next })

  // ── 끌기 ──
  const beginDrag = (event: PointerEvent<HTMLElement>, what: Drag['what'], index: number, from: number): void => {
    event.stopPropagation()
    if (!editable) return
    const track = event.currentTarget.closest('.fx-lane-track')
    if (!track) return
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ what, index, x: event.clientX, width: track.getBoundingClientRect().width, from, value: from, moved: false })
  }
  const moveDrag = (event: PointerEvent<HTMLElement>): void => {
    if (!drag) return
    const ms = (event.clientX - drag.x) / drag.width * tl.total
    if (drag.what === 'frame') {
      const at = Math.max(0, Math.min(tl.total - 0.01, tl.starts[drag.from] + ms))
      setDrag({ ...drag, value: Math.min(tl.durations.length - 1, frameAt(tl, at)), moved: true })
    } else setDrag({ ...drag, value: Math.max(drag.what === 'length' ? 1 : 0, Math.round(drag.from + ms)), moved: true })
  }
  const endDrag = (): void => {
    if (!drag) return
    setDrag(null)
    if (!drag.moved || drag.value === drag.from) return
    if (drag.what === 'frame') setEvents(events.map((item, i) => i === drag.index ? { ...item, frame: drag.value } : item))
    else if (drag.what === 'delay') setPiece(drag.index, { delayMs: Math.min(10000, drag.value) })
    else setPiece(drag.index, { ms: Math.min(pieces[drag.index]?.kind === 'hitstop' ? 1000 : 2000, drag.value) } as Partial<Feedback>)
  }
  const dragging = (what: Drag['what'], index: number): number | null => drag && drag.what === what && drag.index === index ? drag.value : null
  /** 고른 띠는 ←→로 10ms(Shift 1ms) 옮긴다. */
  const nudge = (event: KeyboardEvent, index: number): void => {
    if (!editable || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    const step = (event.shiftKey ? 1 : 10) * (event.key === 'ArrowLeft' ? -1 : 1)
    setPiece(index, { delayMs: Math.max(0, Math.min(10000, pieces[index].delayMs + step)) })
  }

  // ── 줄 ──
  const phases: { name: string; t0: number; t1: number }[] = []
  for (const seg of tl.segs) {
    const name = seg.kind === 'hold' ? '회복' : phase(seg.frame)
    const last = phases[phases.length - 1]
    if (last && last.name === name) last.t1 = seg.t1
    else phases.push({ name, t0: seg.t0, t1: seg.t1 })
  }
  const lanes: { name: string; title?: string; content: ReactNode; frames?: boolean }[] = []
  lanes.push({ name: '스킬 구간', content: phases.map((p) => <span key={p.t0} className={`fx-ev fx-phase ph-${p.name === '발동' ? 'hit' : p.name === '준비' ? 'prep' : 'rec'}`} style={{ left: pct(p.t0), width: pct(p.t1 - p.t0) }}><i>{p.name}</i></span>) })
  lanes.push({ name: '프레임', frames: true, content: tl.segs.map((seg) => seg.kind === 'frame'
    ? <button key={`f${seg.frame}`} type="button" className={`fx-ev fx-frame${seg.frame === current ? ' cur' : ''}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
      aria-label={`프레임 ${seg.frame + 1}로 이동, ${Math.round(seg.t1 - seg.t0)}ms${editable ? ' · 오른쪽 누름: 동작 사건 더하기' : ''}`} aria-current={seg.frame === current ? 'true' : undefined}
      onClick={() => onFrame(seg.frame)} onContextMenu={(event) => { event.preventDefault(); if (editable) addEvent(seg.frame) }}>{seg.frame + 1}</button>
    : <span key={seg.kind} className={`fx-ev ${seg.kind === 'freeze' ? 'fx-freeze' : 'fx-hold'}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
      title={seg.kind === 'freeze' ? `타격 정지 ${tl.hitstop}ms (프레임이 늘지 않음)` : '마지막 자세 유지: 효과가 끝날 때까지'}><i>{seg.kind === 'freeze' ? '정지' : '유지'}</i></span>) })

  // 동작 사건: 결과와 상관없이 일어남.
  lanes.push({ name: '동작 사건', content: events.length ? events.map((item, index) => {
    const frame = dragging('frame', index) ?? item.frame
    return <button key={item.id} type="button" className="fx-mark tr-mark" style={{ left: pct(real(startOf(frame))) }} aria-pressed={pick?.kind === 'event' && pick.index === index}
      aria-label={`동작 사건 ${motionWord(item.id)} · ${frame + 1}번 그림${editable ? ' · 끌어서 프레임 옮기기' : ''}`}
      onPointerDown={(event) => beginDrag(event, 'frame', index, item.frame)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={() => setDrag(null)}
      onClick={() => setPick({ kind: 'event', index })}><i>{motionWord(item.id)} ({item.id}) · {frame + 1}번</i></button>
  }) : none(editable ? '없음 · 프레임 칸을 오른쪽 눌러 더하기' : '없음') })

  // 명중: 공격 번호마다. 앱 미리 보기는 맞는 프레임 시작에 맞힘을 그린다.
  const delivery = deliveryOf(skill)
  const groups = [...new Set(attackBoxes(skill).map((box) => box.group))].sort((a, b) => a - b)
  const damageOf = (group: number): number => hits.find((hit) => hit.group === group)?.damage ?? skill.damage
  const verb = result === 'block' ? '막음' : result === 'kill' ? '죽음' : '맞음'
  lanes.push({ name: '명중', title: '명중 시각은 앱 미리보기 · 실제 명중은 Godot·맵 검사에서', content: !contact ? none('명중 없음') : delivery?.kind === 'projectile' || delivery?.kind === 'area' || !groups.length
    ? <button type="button" className="fx-mark tr-mark" style={{ left: pct(tl.hitAt) }} aria-pressed={pick?.kind === 'hit' && pick.group === 1} onClick={() => setPick({ kind: 'hit', group: 1 })}>
      <i>{options.targetName} {verb} · 공격 물체 · 피해 {damageOf(1)}</i></button>
    : groups.map((group) => {
      const first = Math.max(skill.activeStart, Math.min(...attackBoxes(skill).filter((box) => box.group === group).map((box) => box.from)))
      const at = first === skill.hitFrame ? tl.hitAt : real(startOf(first))
      return <button key={group} type="button" className="fx-mark tr-mark" style={{ left: pct(at) }} aria-pressed={pick?.kind === 'hit' && pick.group === group} onClick={() => setPick({ kind: 'hit', group })}>
        <i>{options.targetName} {verb} · 공격 {group} · 피해 {damageOf(group)}{groups.length > 1 ? ` · ${first + 1}번부터` : ''}</i></button>
    }) })

  // 기본 연출(숫자): 조각이 대신하면 글자로.
  const role = (key: DefaultRole, band: ReactNode): ReactNode => !contact ? notHere : replaced.has(key) ? none('조각이 대신함') : band
  const stopEnd = tl.hitAt + tl.hitstop
  const knock = skill.combat ?? DEFAULT_COMBAT
  lanes.push({ name: `${DEFAULT_ROLE_LABEL.hitstop} · 기본`, content: role('hitstop', tl.hitstop > 0 ? <span className="fx-ev fx-band hatch" style={{ left: pct(tl.hitAt), width: pct(tl.hitstop) }}><i>{tl.hitstop}ms</i></span> : none('0ms')) })
  lanes.push({ name: `${DEFAULT_ROLE_LABEL.flash} · 기본`, content: role('flash', profile.flash > 0 ? <span className="fx-ev fx-band" style={{ left: pct(tl.hitAt), width: pct(profile.flash) }}><i>{profile.flash}ms</i></span> : none('0ms')) })
  lanes.push({ name: '밀림 · 기본', content: !contact ? notHere : profile.knockback > 0 ? <span className="fx-ev fx-band soft" style={{ left: pct(stopEnd), width: pct(knock.knockMs) }}><i>{profile.knockback}px</i></span> : none('0px') })
  lanes.push({ name: `${DEFAULT_ROLE_LABEL.shake} · 기본`, content: role('shake', profile.shake > 0 ? <span className="fx-ev fx-band soft" style={{ left: pct(tl.hitAt), width: pct(profile.shakeMs) }}><i>{profile.shake}px</i></span> : none('끔')) })
  lanes.push({ name: `${DEFAULT_ROLE_LABEL.sound} · 기본`, content: role('sound', <span className="fx-sound" style={{ left: pct(Math.max(0, tl.hitAt + profile.soundOffset)) }}><i>합성 임시음</i></span>) })

  // 옛 연결(스킬 이펙트·소리 참조)은 그대로 보인다.
  skill.effects.forEach((ref, index) => {
    const win = windows.find((item) => item.index === index)
    const legacy = ref.at === 'hit' && ref.when === 'always' ? ` · ${skill.hitFrame + 1}번 그림 시작 · 실제 명중 아님` : ''
    const text = `${AT_LABEL[ref.at]}${ref.at === 'frame' ? ` ${ref.frame + 1}` : ''} · ${WHEN_LABEL[ref.when]} · ${ATTACH_LABEL[ref.attach]}${legacy}`
    lanes.push({ name: `이펙트 · ${win?.effect.name ?? ref.effect}`, content: win ? <span className="fx-ev fx-band soft" style={{ left: pct(win.t0), width: pct(win.t1 - win.t0) }} title={text}><i>{text}</i></span> : none('빗나가서 안 나옴') })
  })
  ;(skill.sounds ?? []).forEach((ref, index) => {
    const win = sounds.find((item) => item.index === index)
    lanes.push({ name: `붙인 소리 · ${ref.sound}`, content: win ? <span className="fx-sound" style={{ left: pct(win.t0) }}><i>{WHEN_LABEL[ref.when]} · 크기 {ref.volume}</i></span> : none('빗나가서 안 나옴') })
  })

  // 연출 조각.
  pieces.forEach((piece, index) => {
    const at = times[index]?.base ?? null
    const delay = dragging('delay', index) ?? piece.delayMs
    const length = dragging('length', index) ?? pieceLength(piece)
    const selected = pick?.kind === 'piece' && pick.index === index
    const name = `${FEEDBACK_LABEL[piece.kind]} · ${triggerText(piece.trigger)}`
    if (at === null) { lanes.push({ name, title: `${name} (${piece.id})`, content: notHere }); return }
    const t0 = real(at - piece.delayMs + delay)
    const win = piece.kind === 'effect' ? windows.find((item) => item.index === PIECE_INDEX + index) : null
    const t1 = length !== null ? t0 + length : win ? t0 + (win.t1 - win.t0) : t0
    const over = t1 > tl.total ? ` · 동작 끝 뒤 ${Math.round(t1 - tl.total)}ms` : ''
    const label = piece.kind === 'effect' ? `${options.effects.find((item) => item.id === piece.effect)?.name ?? `${piece.effect} (없음)`}${win ? '' : ' · 그리지 못함'}`
      : piece.kind === 'sound' ? `${options.sounds.find((item) => item.id === piece.sound)?.name ?? piece.sound} · 크기 ${piece.volume}`
        : piece.kind === 'shake' ? `${piece.amount}px ${piece.ms}ms` : piece.kind === 'flash' ? `${piece.target === 'target' ? '피격자' : '공격자'} ${piece.ms}ms` : `${piece.ms}ms`
    const handlers = { onPointerMove: moveDrag, onPointerUp: endDrag, onPointerCancel: () => setDrag(null) }
    const band = piece.kind === 'sound' || t1 - t0 < 1
      ? <button type="button" className="fx-sound tr-piece" style={{ left: pct(t0) }} aria-pressed={selected} aria-label={`${name} · 지연 ${delay}ms${editable ? ' · 끌거나 ←→로 지연 바꾸기' : ''}`}
        onPointerDown={(event) => beginDrag(event, 'delay', index, piece.delayMs)} {...handlers} onKeyDown={(event) => nudge(event, index)} onClick={() => setPick({ kind: 'piece', index })}><i>{label}{delay ? ` · 지연 ${delay}ms` : ''}{over}</i></button>
      : <button type="button" className={`fx-ev fx-band tr-piece${piece.kind === 'hitstop' ? ' hatch' : piece.kind === 'effect' ? ' soft' : ''}`} style={{ left: pct(t0), width: pct(Math.min(t1, tl.total) - t0) }} aria-pressed={selected}
        aria-label={`${name} · 지연 ${delay}ms${length !== null ? ` · 길이 ${length}ms` : ''}${editable ? ' · 끌거나 ←→로 지연 바꾸기' : ''}`}
        onPointerDown={(event) => beginDrag(event, 'delay', index, piece.delayMs)} {...handlers} onKeyDown={(event) => nudge(event, index)} onClick={() => setPick({ kind: 'piece', index })}>
        <i>{label}{delay ? ` · 지연 ${delay}ms` : ''}{over}</i>
        {length !== null && editable && <span className="tr-handle" aria-hidden="true" onPointerDown={(event) => beginDrag(event, 'length', index, pieceLength(piece) ?? 0)} {...handlers} />}
      </button>
    lanes.push({ name, title: `${name} (${piece.id})`, content: band })
  })

  const ticks: ReactNode[] = []
  for (let ms = 0; ms <= tl.total; ms += 100) ticks.push(<span key={ms} className={`fx-tick${ms % 200 === 0 ? ' lab' : ''}${ms > tl.total * 0.9 ? ' end' : ''}`} style={{ left: pct(ms) }}>{ms % 200 === 0 ? ms : ''}</span>)

  // ── 더하기 ──
  function addEvent(frame: number): void {
    const id = events.some((item) => item.id === 'foot_down') ? (() => { for (let n = 2; ; n++) if (!events.some((item) => item.id === `event_${n}`)) return `event_${n}` })() : 'foot_down'
    setEvents([...events, { id, frame }])
    setPick({ kind: 'event', index: events.length })
  }
  const addPiece = (kind: FeedbackKind): void => {
    const piece = newFeedback(kind, nextPieceId(pieces, kind), CONTACT_TRIGGER[result], { effect: options.effects[0]?.id, sound: options.sounds[0]?.id,
      hitstop: skill.staging.hitstop, shake: skill.staging.shake, shakeMs: skill.staging.shakeMs, flash: skill.staging.flash, flashColor: knock.flashColor })
    setPieces([...pieces, piece])
    setPick({ kind: 'piece', index: pieces.length })
  }
  const unavailable = (kind: FeedbackKind): string | null => kind === 'effect' && !options.effects.length ? '이펙트가 없음' : kind === 'sound' && !options.sounds.length ? '소리가 없음' : null

  const readout = drag?.moved
    ? drag.what === 'frame' ? `동작 사건 · ${drag.value + 1}번 그림` : drag.what === 'delay' ? `지연 ${drag.value}ms` : `길이 ${drag.value}ms`
    : editable ? '띠 몸통을 끌면 지연, 오른쪽 끝을 끌면 길이' : lockedReason

  return <section className="fx-tl tr" aria-label="타임라인">
    <div className="fx-tl-head">
      <h2 className="h-section">타격과 연출</h2>
      <span className="caption">폭은 실제 시간 비례 · 빗금은 타격 정지 · 줄 이름 뒤는 붙는 사건</span>
      <span className="tr-grow" />
      <span className="caption tr-readout" role="status">{readout}</span>
      <select className="input tr-add" aria-label="조각 더하기" value="" disabled={!editable} onChange={(event) => { if (event.target.value) addPiece(event.target.value as FeedbackKind) }}>
        <option value="">+ 조각 더하기</option>
        {FEEDBACK_KINDS.map((kind) => <option key={kind} value={kind} disabled={unavailable(kind) !== null}>{FEEDBACK_LABEL[kind]}{unavailable(kind) ? ` · ${unavailable(kind)}` : ''}</option>)}
      </select>
      <button type="button" className="btn btn-ghost tr-add-event" disabled={!editable} onClick={() => addEvent(current)}>+ 동작 사건 ({current + 1}번)</button>
    </div>
    {!pieces.length && <p className="caption tr-note">기본 연출(숫자)만 있습니다. 같은 사건에 같은 종류 조각을 더하면 그 기본값을 대신합니다. 막힘·죽임 연출을 더해도 HP는 명중에서 한 번만 줄어듭니다.</p>}
    <div className="fx-tl-body tr-body" ref={body}
      onPointerDown={(event) => {
        if (!(event.target instanceof HTMLElement) || event.target.closest('button') || !event.target.closest('.fx-lane-track')) return
        scrubbing.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        seek(event.clientX)
      }}
      onPointerMove={(event) => { if (scrubbing.current) seek(event.clientX) }}
      onPointerUp={() => { scrubbing.current = false }} onPointerCancel={() => { scrubbing.current = false }}>
      {lanes.map((lane, index) => <div key={`${index}-${lane.name}`} className={`fx-lane${lane.frames ? ' fx-lane-frames' : ''}`}>
        <span className="fx-lane-lbl" title={lane.title ?? lane.name}>{lane.name}</span><div className="fx-lane-track">{lane.content}</div></div>)}
      <div className="fx-lane fx-lane-ruler"><span className="fx-lane-lbl">ms</span><div className="fx-lane-track">{ticks}</div></div>
      <div className="fx-tl-cursor" ref={cursorRef} aria-hidden="true" />
    </div>
    <Detail skill={skill} pick={pick} editable={editable} lockedReason={lockedReason} options={options} result={result}
      setPiece={setPiece} setPieces={setPieces} setEvents={setEvents} onChange={onChange} onPick={setPick} damageOf={damageOf} />
  </section>

  function seek(clientX: number): void {
    const track = body.current?.querySelector('.fx-lane-track')
    if (!track) return
    const rect = track.getBoundingClientRect()
    onSeek(Math.max(0, Math.min(tl.total - 0.01, ((clientX - rect.left) / rect.width) * tl.total)))
  }
}

/** 고른 것의 값 칸. 높이가 고정된 자리라 고르기를 바꿔도 아래가 움직이지 않는다. */
function Detail({ skill, pick, editable, lockedReason, options, result, setPiece, setPieces, setEvents, onChange, onPick, damageOf }: {
  skill: Skill; pick: Pick; editable: boolean; lockedReason: string; options: TrackOptions; result: PreviewResult
  setPiece: (index: number, patch: Partial<Feedback>) => void; setPieces: (next: Feedback[]) => void; setEvents: (next: MotionEvent[]) => void
  onChange: (patch: Partial<Skill>) => void; onPick: (pick: Pick) => void; damageOf: (group: number) => number
}) {
  const events = skill.motionEvents ?? []
  const pieces = skill.feedbacks ?? []
  const piece = pick?.kind === 'piece' ? pieces[pick.index] : undefined
  const event = pick?.kind === 'event' ? events[pick.index] : undefined
  const off = !editable
  const field = (label: string, control: ReactNode): ReactNode => <label className="tr-field"><span className="caption">{label}</span>{control}</label>

  let body: ReactNode = <p className="caption">띠·마름모를 누르면 여기서 값을 고칩니다. 지금 결과: {RESULT_LABEL[result]}</p>
  if (piece && pick?.kind === 'piece') {
    const index = pick.index
    const triggerValue = piece.trigger.kind === 'motion' ? `motion:${piece.trigger.id}` : piece.trigger.kind
    body = <>
      <b className="tr-detail-name">{FEEDBACK_LABEL[piece.kind]} <span className="caption">{piece.id}</span></b>
      {field('붙는 사건', <select className="input" value={triggerValue} disabled={off} onChange={(e) => {
        const v = e.target.value
        setPiece(index, { trigger: v.startsWith('motion:') ? { kind: 'motion', id: v.slice(7) } : { kind: v as Exclude<FeedbackTrigger['kind'], 'motion'> } as FeedbackTrigger })
      }}>
        {(['cast', 'hit', 'block', 'kill', 'miss'] as const).map((kind) => <option key={kind} value={kind}>{triggerText({ kind })}</option>)}
        {events.map((item) => <option key={item.id} value={`motion:${item.id}`}>동작 사건 · {motionWord(item.id)}</option>)}
      </select>)}
      {field('지연 ms', <NumberInput value={piece.delayMs} min={0} max={10000} label="지연 ms" disabled={off} onCommit={(delayMs) => setPiece(index, { delayMs })} />)}
      {piece.kind === 'effect' && <>
        {field('이펙트', <select className="input" value={piece.effect} disabled={off} onChange={(e) => setPiece(index, { effect: e.target.value })}>
          {!options.effects.some((item) => item.id === piece.effect) && <option value={piece.effect}>{piece.effect} (없음)</option>}
          {options.effects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>)}
        {field('붙는 곳', <select className="input" value={piece.attach} disabled={off} onChange={(e) => setPiece(index, { attach: e.target.value as EffectAttach })}>
          {ATTACH.map((attach) => <option key={attach} value={attach}>{ATTACH_LABEL[attach]}</option>)}</select>)}
      </>}
      {piece.kind === 'sound' && <>
        {field('소리', <select className="input" value={piece.sound} disabled={off} onChange={(e) => setPiece(index, { sound: e.target.value })}>
          {!options.sounds.some((item) => item.id === piece.sound) && <option value={piece.sound}>{piece.sound} (없음)</option>}
          {options.sounds.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>)}
        {field('크기', <NumberInput value={piece.volume} min={0} max={100} label="소리 크기" disabled={off} onCommit={(volume) => setPiece(index, { volume })} />)}
      </>}
      {piece.kind === 'hitstop' && <>
        {field('멈추는 쪽', <select className="input" value={piece.target} disabled={off} onChange={(e) => setPiece(index, { target: e.target.value as 'both' })}>
          <option value="both">둘 다</option><option value="attacker">공격자</option><option value="target">피격자</option></select>)}
        {field('길이 ms', <NumberInput value={piece.ms} min={0} max={1000} label="타격 정지 길이 ms" disabled={off} onCommit={(ms) => setPiece(index, { ms })} />)}
      </>}
      {piece.kind === 'shake' && <>
        {field('크기 px', <NumberInput value={piece.amount} min={0} max={32} label="흔들림 크기 px" disabled={off} onCommit={(amount) => setPiece(index, { amount })} />)}
        {field('길이 ms', <NumberInput value={piece.ms} min={0} max={2000} label="흔들림 길이 ms" disabled={off} onCommit={(ms) => setPiece(index, { ms })} />)}
      </>}
      {piece.kind === 'flash' && <>
        {field('번쩍이는 쪽', <select className="input" value={piece.target} disabled={off} onChange={(e) => setPiece(index, { target: e.target.value as 'target' })}>
          <option value="target">피격자</option><option value="attacker">공격자</option></select>)}
        {field('색', <input type="color" className="tr-color" value={piece.color} disabled={off} aria-label="번쩍임 색" onChange={(e) => setPiece(index, { color: e.target.value })} />)}
        {field('길이 ms', <NumberInput value={piece.ms} min={0} max={2000} label="번쩍임 길이 ms" disabled={off} onCommit={(ms) => setPiece(index, { ms })} />)}
      </>}
      <span className="tr-grow" />
      <button type="button" className="btn btn-text" disabled={off} onClick={() => { const copy = { ...piece, id: nextPieceId(pieces, piece.kind) }; setPieces([...pieces, copy]); onPick({ kind: 'piece', index: pieces.length }) }}>복제</button>
      <button type="button" className="btn btn-text" disabled={off} onClick={() => { setPieces(pieces.filter((_, i) => i !== index)); onPick(null) }}>지우기</button>
      {(piece.kind === 'hitstop' || piece.kind === 'shake' || piece.kind === 'flash') && (piece.delayMs > 0 || piece.trigger.kind === 'motion' || piece.trigger.kind === 'cast' || (piece.kind === 'flash' && piece.target === 'attacker'))
        && <p className="caption tr-detail-note">앱 미리보기는 맞는 순간의 피격자 쪽 {FEEDBACK_LABEL[piece.kind]}만 그립니다. 이 조각의 시점·대상은 파일에 저장되고 게임 연결(G5)에서 씁니다.</p>}
    </>
  } else if (event && pick?.kind === 'event') {
    const index = pick.index
    const users = pieces.filter((item) => item.trigger.kind === 'motion' && item.trigger.id === event.id).length
    const anchors = Object.keys(skill.anchors ?? {})
    body = <>
      <b className="tr-detail-name">동작 사건 <span className="caption">{motionWord(event.id)}</span></b>
      {field('코드 이름', <input className="input" value={event.id} disabled={off || users > 0} aria-label="동작 사건 코드 이름" title={users ? '조각이 붙어 있어 이름을 바꿀 수 없습니다' : undefined}
        onChange={(e) => { const id = e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 48); if (/^[a-z]/.test(id) && !events.some((item, i) => i !== index && item.id === id)) setEvents(events.map((item, i) => i === index ? { ...item, id } : item)) }} />)}
      {field('그림', <NumberInput value={event.frame + 1} min={1} max={64} label="동작 사건 그림 번호" disabled={off} onCommit={(frame) => setEvents(events.map((item, i) => i === index ? { ...item, frame: frame - 1 } : item))} />)}
      {field('기준점', <select className="input" value={event.anchor ?? ''} disabled={off} onChange={(e) => setEvents(events.map((item, i) => {
        if (i !== index) return item
        const { anchor: _old, ...rest } = item
        return e.target.value ? { ...rest, anchor: e.target.value } : rest
      }))}><option value="">발밑</option>{anchors.map((name) => <option key={name} value={name}>{name === 'ground' ? '바닥점 (ground)' : name}</option>)}</select>)}
      <span className="tr-grow" />
      <button type="button" className="btn btn-text" disabled={off || users > 0} onClick={() => { setEvents(events.filter((_, i) => i !== index)); onPick(null) }}>지우기</button>
      {users > 0 && <p className="caption tr-detail-note">조각 {users}개가 이 사건에 붙어 있어 이름을 바꾸거나 지울 수 없습니다. 조각의 사건을 먼저 바꾸세요.</p>}
    </>
  } else if (pick?.kind === 'hit') {
    const group = pick.group
    const hits = skill.hits ?? []
    const own = hits.find((hit) => hit.group === group)
    const setDamage = (damage: number | null): void => {
      const rest = hits.filter((hit) => hit.group !== group)
      const next: SkillHit | null = damage === null ? (own && (own.fromAgeMs !== undefined) ? { group, fromAgeMs: own.fromAgeMs, toAgeMs: own.toAgeMs } : null) : { ...own, group, damage }
      const list = [...rest, ...(next ? [next] : [])].sort((a, b) => a.group - b.group)
      onChange({ hits: list.length ? list : undefined })
    }
    body = <>
      <b className="tr-detail-name">공격 {group}</b>
      {field('피해', <NumberInput value={damageOf(group)} min={0} max={9999} label={`공격 ${group} 피해`} disabled={off} onCommit={(damage) => setDamage(damage === skill.damage ? null : damage)} />)}
      <span className="caption">{own?.damage !== undefined ? `이 공격만의 피해 · 스킬 피해는 ${skill.damage}` : `스킬 피해 ${skill.damage}를 씀`}</span>
      <span className="tr-grow" />
      {own?.damage !== undefined && <button type="button" className="btn btn-text" disabled={off} onClick={() => setDamage(null)}>스킬 피해로 되돌리기</button>}
    </>
  }
  return <div className="tr-detail" aria-label="고른 것의 값">{!editable && pick && <p className="caption tr-detail-note">{lockedReason}</p>}{body}</div>
}
