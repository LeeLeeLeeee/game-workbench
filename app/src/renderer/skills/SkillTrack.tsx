import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { DEFAULT_COMBAT } from '../../shared/combat'
import { deliveryOf } from '../../shared/arena'
import { AT_LABEL, ATTACH_LABEL, attackBoxes, WHEN_LABEL, type EffectAttach, type SkillFile } from '../../shared/playAssets'
import {
  DEFAULT_ROLE_LABEL, EVENT_NAME_MAX, eventIdFor, eventWord, FEEDBACK_KINDS, FEEDBACK_LABEL, fires, MOTION_WORDS, newFeedback, nextPieceId, pieceLength, RESULT_LABEL, replacedDefaults,
  triggerText, withEventName, type DefaultRole, type Feedback, type FeedbackFields, type FeedbackKind, type FeedbackTrigger, type MotionEvent, type PreviewResult, type SkillHit
} from '../../shared/skillFeedback'
import { frameAt } from '../gym/effects'
import { NumberInput } from '../gym/NumberInput'
import { usePlayhead } from '../gym/playback'
import { type StageTimelineContext } from '../gym/StageView'
import { PIECE_INDEX, pieceTimes } from './feedbackPlay'
import './track.css'

// S4 끄는 타임라인: 동작 사건 줄과 명중 줄을 나누고, 결과(맞음·막힘·죽임·빗나감)마다 일어나는 연출 조각을 줄로 보인다.
// 조각 띠의 몸통을 끌면 지연이, 오른쪽 끝을 끌면 길이가 바뀐다. 동작 사건 마름모는 프레임 칸에 붙는다.
// 줄 수는 조각·사건을 더하거나 지울 때만 바뀌고, 재생·결과 전환·고르기에서는 바뀌지 않는다.
// 줄은 세 묶음이다: 그림·판정(보기만) · 여기서 고침(동작 사건·연출 조각) · 기본 연출('값 직접 고치기'에서 고침).

type Skill = SkillFile & FeedbackFields
type Pick = { kind: 'piece'; index: number } | { kind: 'event'; index: number } | { kind: 'hit'; group: number } | null
type Drag = { what: 'delay' | 'length' | 'frame'; index: number; x: number; width: number; from: number; value: number; moved: boolean }
/** 동작 사건 고르기 창: 미리 정한 이름(코드 이름) 또는 'custom'(직접 이름). */
type Adding = { frame: number; left: number; top: number; choice: string | null; name: string; code: string | null; showCode: boolean }
/** 기본 연출 줄이 가리키는 오른쪽 값 칸. */
export type DefaultField = { kind: 'staging'; key: 'hitstop' | 'flash' | 'knockback' | 'shake' } | { kind: 'synth' } | { kind: 'effect'; index: number } | { kind: 'sound'; index: number }

export interface TrackOptions {
  effects: { id: string; name: string }[]
  sounds: { id: string; name: string }[]
  /** 이 장면의 피격자 이름(명중 줄 글자). */
  targetName: string
}

const CONTACT_TRIGGER: Record<PreviewResult, FeedbackTrigger> = { hit: { kind: 'hit' }, kill: { kind: 'hit' }, block: { kind: 'block' }, miss: { kind: 'miss' } }
const ATTACH = Object.keys(ATTACH_LABEL) as EffectAttach[]
const PRESETS = Object.keys(MOTION_WORDS)
const EVENT_ID = /^[a-z][a-z0-9_]{0,47}$/
const POP_WIDTH = 320

export function SkillTrack({ context, skill, result, editable, lockedReason, options, onChange, onEditDefault }: {
  context: StageTimelineContext
  skill: Skill
  result: PreviewResult
  /** false: 에이전트 제안·옛 형식처럼 고칠 수 없는 값을 보는 중. */
  editable: boolean
  lockedReason: string
  options: TrackOptions
  onChange: (patch: Partial<Skill>) => void
  /** 기본 연출 줄을 누르면 오른쪽 '값 직접 고치기'(또는 '모든 값')의 그 칸으로. 없으면(할 일 화면) 줄은 누를 수 없다. */
  onEditDefault?: (field: DefaultField) => void
}) {
  const { playhead, tl, profile, cursorRef, windows, sounds, phase, onSeek, onFrame } = context
  const t = usePlayhead(playhead)
  const current = frameAt(tl, t)
  const body = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLElement>(null)
  const scrubbing = useRef(false)
  const [pick, setPick] = useState<Pick>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [adding, setAdding] = useState<Adding | null>(null)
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
  const usersOf = (id: string): number => pieces.filter((item) => item.trigger.kind === 'motion' && item.trigger.id === id).length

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

  const knock = skill.combat ?? DEFAULT_COMBAT
  const addPiece = (kind: FeedbackKind, trigger: FeedbackTrigger): void => {
    const piece = newFeedback(kind, nextPieceId(pieces, kind), trigger, { effect: options.effects[0]?.id, sound: options.sounds[0]?.id,
      hitstop: skill.staging.hitstop, shake: skill.staging.shake, shakeMs: skill.staging.shakeMs, flash: skill.staging.flash, flashColor: knock.flashColor })
    setPieces([...pieces, piece])
    setPick({ kind: 'piece', index: pieces.length })
  }
  const unavailable = (kind: FeedbackKind): string | null => kind === 'effect' && !options.effects.length ? '이펙트가 없음' : kind === 'sound' && !options.sounds.length ? '소리가 없음' : null

  // ── 줄 ──
  type Lane = { name: string; title?: string; content: ReactNode; frames?: boolean; jump?: DefaultField }
  type Row = Lane | { head: string; hint: string; tools?: ReactNode }
  const rows: Row[] = []
  const lane = (item: Lane): void => { rows.push(item) }
  const grip = (on: boolean): ReactNode => on ? <span className="tr-grip" aria-hidden="true">⠿</span> : null

  // 1. 그림·판정: 다른 곳에서 정한 것을 보이기만 한다.
  rows.push({ head: '그림·판정', hint: "보기만 · 구간·프레임·공격 범위는 '공격 범위'에서 고침 · 명중을 누르면 공격별 피해" })
  const phases: { name: string; t0: number; t1: number }[] = []
  for (const seg of tl.segs) {
    const name = seg.kind === 'hold' ? '회복' : phase(seg.frame)
    const last = phases[phases.length - 1]
    if (last && last.name === name) last.t1 = seg.t1
    else phases.push({ name, t0: seg.t0, t1: seg.t1 })
  }
  lane({ name: '스킬 구간', content: phases.map((p) => <span key={p.t0} className={`fx-ev fx-phase ph-${p.name === '발동' ? 'hit' : p.name === '준비' ? 'prep' : 'rec'}`} style={{ left: pct(p.t0), width: pct(p.t1 - p.t0) }}><i>{p.name}</i></span>) })
  lane({ name: '프레임', frames: true, content: tl.segs.map((seg) => seg.kind === 'frame'
    ? <button key={`f${seg.frame}`} type="button" data-frame={seg.frame} className={`fx-ev fx-frame${seg.frame === current ? ' cur' : ''}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
      aria-label={`프레임 ${seg.frame + 1}로 이동, ${Math.round(seg.t1 - seg.t0)}ms${editable ? ' · 오른쪽 누름: 동작 사건 더하기' : ''}`} aria-current={seg.frame === current ? 'true' : undefined}
      onClick={() => onFrame(seg.frame)} onContextMenu={(event) => { event.preventDefault(); if (editable) openAdd(seg.frame) }}>{seg.frame + 1}</button>
    : <span key={seg.kind} className={`fx-ev ${seg.kind === 'freeze' ? 'fx-freeze' : 'fx-hold'}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
      title={seg.kind === 'freeze' ? `타격 정지 ${tl.hitstop}ms (프레임이 늘지 않음)` : '마지막 자세 유지: 효과가 끝날 때까지'}><i>{seg.kind === 'freeze' ? '정지' : '유지'}</i></span>) })

  // 명중: 공격 번호마다. 앱 미리 보기는 맞는 프레임 시작에 맞힘을 그린다.
  const delivery = deliveryOf(skill)
  const groups = [...new Set(attackBoxes(skill).map((box) => box.group))].sort((a, b) => a - b)
  const damageOf = (group: number): number => hits.find((hit) => hit.group === group)?.damage ?? skill.damage
  const verb = result === 'block' ? '막음' : result === 'kill' ? '죽음' : '맞음'
  lane({ name: '명중', title: '명중 시각은 앱 미리보기 · 실제 명중은 Godot·맵 검사에서', content: !contact ? none('명중 없음') : delivery?.kind === 'projectile' || delivery?.kind === 'area' || !groups.length
    ? <button type="button" className="fx-mark tr-mark" style={{ left: pct(tl.hitAt) }} aria-pressed={pick?.kind === 'hit' && pick.group === 1} onClick={() => setPick({ kind: 'hit', group: 1 })}>
      <i>{options.targetName} {verb} · 공격 물체 · 피해 {damageOf(1)}</i></button>
    : groups.map((group) => {
      const first = Math.max(skill.activeStart, Math.min(...attackBoxes(skill).filter((box) => box.group === group).map((box) => box.from)))
      const at = first === skill.hitFrame ? tl.hitAt : real(startOf(first))
      return <button key={group} type="button" className="fx-mark tr-mark" style={{ left: pct(at) }} aria-pressed={pick?.kind === 'hit' && pick.group === group} onClick={() => setPick({ kind: 'hit', group })}>
        <i>{options.targetName} {verb} · 공격 {group} · 피해 {damageOf(group)}{groups.length > 1 ? ` · ${first + 1}번부터` : ''}</i></button>
    }) })

  // 2. 여기서 고침: 동작 사건과 연출 조각.
  rows.push({ head: '여기서 고침', hint: editable ? '⠿ 끌어서 옮김 · 누르면 위 칸에서 값' : lockedReason, tools: <>
    <button type="button" className="btn btn-ghost tr-add-event" disabled={!editable} onClick={() => openAdd(current)}>+ 동작 사건 ({current + 1}번)</button>
    <select className="input tr-add" aria-label="조각 더하기" value="" disabled={!editable} onChange={(event) => { if (event.target.value) addPiece(event.target.value as FeedbackKind, CONTACT_TRIGGER[result]) }}>
      <option value="">+ 조각 더하기</option>
      {FEEDBACK_KINDS.map((kind) => <option key={kind} value={kind} disabled={unavailable(kind) !== null}>{FEEDBACK_LABEL[kind]}{unavailable(kind) ? ` · ${unavailable(kind)}` : ''}</option>)}
    </select></> })
  // 동작 사건: 결과와 상관없이 일어남. 연출이 붙어야 게임에서 쓰인다.
  lane({ name: '동작 사건', content: events.length ? events.map((item, index) => {
    const frame = dragging('frame', index) ?? item.frame
    const users = usersOf(item.id)
    const use = users ? `붙은 연출 ${users}개` : '연출 없음 · 연출을 붙여야 게임에서 쓰입니다'
    return <button key={item.id} type="button" className={`fx-mark tr-mark${editable ? ' tr-drag' : ''}`} style={{ left: pct(real(startOf(frame))) }} aria-pressed={pick?.kind === 'event' && pick.index === index}
      aria-label={`동작 사건 ${eventWord(item)} · ${frame + 1}번 그림 · ${use}${editable ? ' · 끌어서 프레임 옮기기' : ''}`}
      onPointerDown={(event) => beginDrag(event, 'frame', index, item.frame)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={() => setDrag(null)}
      onClick={() => setPick({ kind: 'event', index })}><i>{grip(editable)}{eventWord(item)} · {frame + 1}번 · {use}</i></button>
  }) : none(editable ? '없음 · 프레임 칸을 오른쪽 누르거나 + 동작 사건' : '없음') })

  // 연출 조각.
  if (!pieces.length) lane({ name: '연출 조각', content: none(editable ? '없음 · + 조각 더하기, 또는 동작 사건을 눌러 연출 붙이기' : '없음') })
  pieces.forEach((piece, index) => {
    const at = times[index]?.base ?? null
    const delay = dragging('delay', index) ?? piece.delayMs
    const length = dragging('length', index) ?? pieceLength(piece)
    const selected = pick?.kind === 'piece' && pick.index === index
    const name = `${FEEDBACK_LABEL[piece.kind]} · ${triggerText(piece.trigger, events)}`
    if (at === null) { lane({ name, title: `${name} (${piece.id})`, content: notHere }); return }
    const t0 = real(at - piece.delayMs + delay)
    const win = piece.kind === 'effect' ? windows.find((item) => item.index === PIECE_INDEX + index) : null
    const t1 = length !== null ? t0 + length : win ? t0 + (win.t1 - win.t0) : t0
    const over = t1 > tl.total ? ` · 동작 끝 뒤 ${Math.round(t1 - tl.total)}ms` : ''
    const label = piece.kind === 'effect' ? `${options.effects.find((item) => item.id === piece.effect)?.name ?? `${piece.effect} (없음)`}${win ? '' : ' · 그리지 못함'}`
      : piece.kind === 'sound' ? `${options.sounds.find((item) => item.id === piece.sound)?.name ?? piece.sound} · 크기 ${piece.volume}`
        : piece.kind === 'shake' ? `${piece.amount}px ${piece.ms}ms` : piece.kind === 'flash' ? `${piece.target === 'target' ? '피격자' : '공격자'} ${piece.ms}ms` : `${piece.ms}ms`
    const handlers = { onPointerMove: moveDrag, onPointerUp: endDrag, onPointerCancel: () => setDrag(null) }
    const dragClass = editable ? ' tr-drag' : ''
    const band = piece.kind === 'sound' || t1 - t0 < 1
      ? <button type="button" className={`fx-sound tr-piece${dragClass}`} style={{ left: pct(t0) }} aria-pressed={selected} aria-label={`${name} · 지연 ${delay}ms${editable ? ' · 끌거나 ←→로 지연 바꾸기' : ''}`}
        onPointerDown={(event) => beginDrag(event, 'delay', index, piece.delayMs)} {...handlers} onKeyDown={(event) => nudge(event, index)} onClick={() => setPick({ kind: 'piece', index })}><i>{grip(editable)}{label}{delay ? ` · 지연 ${delay}ms` : ''}{over}</i></button>
      : <button type="button" className={`fx-ev fx-band tr-piece${dragClass}${piece.kind === 'hitstop' ? ' hatch' : piece.kind === 'effect' ? ' soft' : ''}`} style={{ left: pct(t0), width: pct(Math.min(t1, tl.total) - t0) }} aria-pressed={selected}
        aria-label={`${name} · 지연 ${delay}ms${length !== null ? ` · 길이 ${length}ms` : ''}${editable ? ' · 끌거나 ←→로 지연 바꾸기' : ''}`}
        onPointerDown={(event) => beginDrag(event, 'delay', index, piece.delayMs)} {...handlers} onKeyDown={(event) => nudge(event, index)} onClick={() => setPick({ kind: 'piece', index })}>
        <i>{grip(editable)}{label}{delay ? ` · 지연 ${delay}ms` : ''}{over}</i>
        {length !== null && editable && <span className="tr-handle" aria-hidden="true" title="끌어서 길이 바꾸기" onPointerDown={(event) => beginDrag(event, 'length', index, pieceLength(piece) ?? 0)} {...handlers} />}
      </button>
    lane({ name, title: `${name} (${piece.id})`, content: band })
  })

  // 3. 기본 연출(숫자): 조각이 대신하면 글자로. 값은 오른쪽 '값 직접 고치기'에서 고친다.
  rows.push({ head: '기본 연출', hint: onEditDefault ? "'값 직접 고치기'에서 고침 · 줄을 누르면 그 칸으로" : "'값 직접 고치기'에서 고침" })
  const role = (key: DefaultRole, band: ReactNode): ReactNode => !contact ? notHere : replaced.has(key) ? none('조각이 대신함') : band
  const stopEnd = tl.hitAt + tl.hitstop
  lane({ name: `${DEFAULT_ROLE_LABEL.hitstop} · 기본`, jump: { kind: 'staging', key: 'hitstop' }, content: role('hitstop', tl.hitstop > 0 ? <span className="fx-ev fx-band hatch" style={{ left: pct(tl.hitAt), width: pct(tl.hitstop) }}><i>{tl.hitstop}ms</i></span> : none('0ms')) })
  lane({ name: `${DEFAULT_ROLE_LABEL.flash} · 기본`, jump: { kind: 'staging', key: 'flash' }, content: role('flash', profile.flash > 0 ? <span className="fx-ev fx-band" style={{ left: pct(tl.hitAt), width: pct(profile.flash) }}><i>{profile.flash}ms</i></span> : none('0ms')) })
  lane({ name: '밀림 · 기본', jump: { kind: 'staging', key: 'knockback' }, content: !contact ? notHere : profile.knockback > 0 ? <span className="fx-ev fx-band soft" style={{ left: pct(stopEnd), width: pct(knock.knockMs) }}><i>{profile.knockback}px</i></span> : none('0px') })
  lane({ name: `${DEFAULT_ROLE_LABEL.shake} · 기본`, jump: { kind: 'staging', key: 'shake' }, content: role('shake', profile.shake > 0 ? <span className="fx-ev fx-band soft" style={{ left: pct(tl.hitAt), width: pct(profile.shakeMs) }}><i>{profile.shake}px</i></span> : none('끔')) })
  lane({ name: `${DEFAULT_ROLE_LABEL.sound} · 기본`, jump: { kind: 'synth' }, content: role('sound', <span className="fx-sound" style={{ left: pct(Math.max(0, tl.hitAt + profile.soundOffset)) }}><i>합성 임시음</i></span>) })
  // 옛 연결(스킬 이펙트·소리 참조)은 그대로 보인다.
  skill.effects.forEach((ref, index) => {
    const win = windows.find((item) => item.index === index)
    const legacy = ref.at === 'hit' && ref.when === 'always' ? ` · ${skill.hitFrame + 1}번 그림 시작 · 실제 명중 아님` : ''
    const text = `${AT_LABEL[ref.at]}${ref.at === 'frame' ? ` ${ref.frame + 1}` : ''} · ${WHEN_LABEL[ref.when]} · ${ATTACH_LABEL[ref.attach]}${legacy}`
    lane({ name: `이펙트 · ${win?.effect.name ?? ref.effect}`, jump: { kind: 'effect', index }, content: win ? <span className="fx-ev fx-band soft" style={{ left: pct(win.t0), width: pct(win.t1 - win.t0) }} title={text}><i>{text}</i></span> : none('빗나가서 안 나옴') })
  })
  ;(skill.sounds ?? []).forEach((ref, index) => {
    const win = sounds.find((item) => item.index === index)
    lane({ name: `붙인 소리 · ${ref.sound}`, jump: { kind: 'sound', index }, content: win ? <span className="fx-sound" style={{ left: pct(win.t0) }}><i>{WHEN_LABEL[ref.when]} · 크기 {ref.volume}</i></span> : none('빗나가서 안 나옴') })
  })

  const ticks: ReactNode[] = []
  for (let ms = 0; ms <= tl.total; ms += 100) ticks.push(<span key={ms} className={`fx-tick${ms % 200 === 0 ? ' lab' : ''}${ms > tl.total * 0.9 ? ' end' : ''}`} style={{ left: pct(ms) }}>{ms % 200 === 0 ? ms : ''}</span>)

  // ── 더하기 ──
  /** 동작 사건 고르기 창을 그 프레임 칸 아래에 연다. 고르고 '더하기'를 눌러야 저장한다. */
  function openAdd(frame: number): void {
    if (!editable) return
    const box = root.current?.getBoundingClientRect()
    const cell = root.current?.querySelector(`[data-frame="${frame}"]`)?.getBoundingClientRect()
    const left = box && cell ? Math.max(0, Math.min(cell.left - box.left, box.width - POP_WIDTH)) : 0
    const top = box && cell ? cell.bottom - box.top + 4 : 0
    setAdding({ frame, left, top, choice: null, name: '', code: null, showCode: false })
  }
  const taken = events.map((item) => item.id)
  const addingCode = adding?.choice === 'custom' ? adding.code ?? eventIdFor(adding.name, taken) : adding?.choice ?? ''
  const addBlocked = !adding ? '' : adding.choice === null ? '이름을 고르면 켜집니다'
    : adding.choice === 'custom' && !adding.name.trim() ? '보이는 이름을 적으면 켜집니다'
      : !EVENT_ID.test(addingCode) ? '코드 이름은 영문 소문자로 시작하고 a-z·0-9·_만 씁니다'
        : taken.includes(addingCode) ? `코드 이름 ${addingCode}이(가) 이미 있습니다` : ''
  const confirmAdd = (): void => {
    if (!adding || addBlocked) return
    const base: MotionEvent = { id: addingCode, frame: adding.frame }
    setEvents([...events, adding.choice === 'custom' ? withEventName(base, adding.name) : base])
    setPick({ kind: 'event', index: events.length })
    setAdding(null)
  }

  const readout = drag?.moved
    ? drag.what === 'frame' ? `동작 사건 · ${drag.value + 1}번 그림` : drag.what === 'delay' ? `지연 ${drag.value}ms` : `길이 ${drag.value}ms`
    : editable ? '몸통을 끌면 지연 · 끝 손잡이는 길이' : lockedReason

  return <section className="fx-tl tr" aria-label="타임라인" ref={root}>
    <div className="fx-tl-head">
      <h2 className="h-section">타격과 연출</h2>
      <span className="caption">폭은 실제 시간 비례 · 빗금은 타격 정지 · 줄 이름 뒤는 붙는 사건</span>
      <span className="tr-grow" />
      <span className="caption tr-readout" role="status">{readout}</span>
    </div>
    <Detail skill={skill} pick={pick} editable={editable} lockedReason={lockedReason} options={options} result={result} unavailable={unavailable}
      setPiece={setPiece} setPieces={setPieces} setEvents={setEvents} onChange={onChange} onPick={setPick} damageOf={damageOf} addPiece={addPiece} />
    <div className="fx-tl-body tr-body" ref={body}
      onPointerDown={(event) => {
        if (!(event.target instanceof HTMLElement) || event.target.closest('button') || !event.target.closest('.fx-lane-track')) return
        scrubbing.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        seek(event.clientX)
      }}
      onPointerMove={(event) => { if (scrubbing.current) seek(event.clientX) }}
      onPointerUp={() => { scrubbing.current = false }} onPointerCancel={() => { scrubbing.current = false }}>
      {rows.map((row, index) => 'head' in row
        ? <div key={`g${index}`} className="tr-group"><b>{row.head}</b><span className="caption tr-group-hint">{row.hint}</span>{row.tools && <span className="tr-group-tools">{row.tools}</span>}</div>
        : <div key={`${index}-${row.name}`} className={`fx-lane${row.frames ? ' fx-lane-frames' : ''}`}>
          {row.jump && onEditDefault
            ? <button type="button" className="fx-lane-lbl tr-jump-lbl" title={`${row.name} · 누르면 오른쪽 값 칸으로`} onClick={() => onEditDefault(row.jump!)}>{row.name}</button>
            : <span className="fx-lane-lbl" title={row.title ?? row.name}>{row.name}</span>}
          <div className="fx-lane-track">{row.jump && onEditDefault
            ? <button type="button" className="tr-jump" aria-label={`${row.name} 값 고치기 · 오른쪽 값 칸으로 이동`} onClick={() => onEditDefault(row.jump!)}>{row.content}</button>
            : row.content}</div></div>)}
      <div className="fx-lane fx-lane-ruler"><span className="fx-lane-lbl">ms</span><div className="fx-lane-track">{ticks}</div></div>
      <div className="fx-tl-cursor" ref={cursorRef} aria-hidden="true" />
    </div>
    {!pieces.length && <p className="caption tr-note">기본 연출(숫자)만 있습니다. 같은 사건에 같은 종류 조각을 더하면 그 기본값을 대신합니다. 막힘·죽임 연출을 더해도 HP는 명중에서 한 번만 줄어듭니다.</p>}
    {adding && <AddEvent adding={adding} setAdding={setAdding} taken={taken} frames={tl.durations.length} code={addingCode} blocked={addBlocked} onAdd={confirmAdd} />}
  </section>

  function seek(clientX: number): void {
    const track = body.current?.querySelector('.fx-lane-track')
    if (!track) return
    const rect = track.getBoundingClientRect()
    onSeek(Math.max(0, Math.min(tl.total - 0.01, ((clientX - rect.left) / rect.width) * tl.total)))
  }
}

/** 고른 것의 값 칸. 높이가 고정된 자리라 고르기를 바꿔도 아래가 움직이지 않는다. */
function Detail({ skill, pick, editable, lockedReason, options, result, unavailable, setPiece, setPieces, setEvents, onChange, onPick, damageOf, addPiece }: {
  skill: Skill; pick: Pick; editable: boolean; lockedReason: string; options: TrackOptions; result: PreviewResult; unavailable: (kind: FeedbackKind) => string | null
  setPiece: (index: number, patch: Partial<Feedback>) => void; setPieces: (next: Feedback[]) => void; setEvents: (next: MotionEvent[]) => void
  onChange: (patch: Partial<Skill>) => void; onPick: (pick: Pick) => void; damageOf: (group: number) => number
  addPiece: (kind: FeedbackKind, trigger: FeedbackTrigger) => void
}) {
  const [showCode, setShowCode] = useState(false)
  const events = skill.motionEvents ?? []
  const pieces = skill.feedbacks ?? []
  const piece = pick?.kind === 'piece' ? pieces[pick.index] : undefined
  const event = pick?.kind === 'event' ? events[pick.index] : undefined
  const off = !editable
  const field = (label: string, control: ReactNode): ReactNode => <label className="tr-field"><span className="caption">{label}</span>{control}</label>

  let body: ReactNode = <p className="caption">'여기서 고침' 줄의 띠·마름모를 누르면 이 칸에서 값을 고칩니다. 지금 결과: {RESULT_LABEL[result]}</p>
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
        {events.map((item) => <option key={item.id} value={`motion:${item.id}`}>동작 사건 · {eventWord(item)}</option>)}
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
    const setEvent = (next: MotionEvent): void => setEvents(events.map((item, i) => i === index ? next : item))
    body = <>
      <b className="tr-detail-name">동작 사건 · {eventWord(event)}</b>
      <span className="caption">{users ? `붙은 연출 ${users}개` : '연출 없음 · 연출을 붙여야 게임에서 쓰입니다'}</span>
      {field('보이는 이름', <NameInput value={eventWord(event)} disabled={off} onCommit={(name) => setEvent(withEventName(event, name))} />)}
      {field('그림', <NumberInput value={event.frame + 1} min={1} max={64} label="동작 사건 그림 번호" disabled={off} onCommit={(frame) => setEvent({ ...event, frame: frame - 1 })} />)}
      {field('기준점', <select className="input" value={event.anchor ?? ''} disabled={off} onChange={(e) => {
        const { anchor: _old, ...rest } = event
        setEvent(e.target.value ? { ...rest, anchor: e.target.value } : rest)
      }}><option value="">발밑</option>{anchors.map((name) => <option key={name} value={name}>{name === 'ground' ? '바닥점 (ground)' : name}</option>)}</select>)}
      <span className="tr-grow" />
      <button type="button" className="btn btn-text" disabled={off || users > 0} title={users ? '연출이 붙어 있어 지울 수 없습니다' : undefined}
        onClick={() => { setEvents(events.filter((_, i) => i !== index)); onPick(null) }}>지우기</button>
      <div className="tr-attach" role="group" aria-label="이 순간에 연출 붙이기">
        <span className="caption">이 순간에 연출 붙이기</span>
        {FEEDBACK_KINDS.map((kind) => <button key={kind} type="button" className="btn btn-ghost tr-attach-btn" disabled={off || unavailable(kind) !== null}
          title={unavailable(kind) ?? undefined} onClick={() => addPiece(kind, { kind: 'motion', id: event.id })}>+ {FEEDBACK_LABEL[kind]}</button>)}
      </div>
      <div className="tr-code">
        <span className="caption">코드 이름 <code>{event.id}</code></span>
        <button type="button" className="btn btn-text" aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>{showCode ? '코드 이름 접기' : '코드 이름 고치기'}</button>
        {showCode && (users > 0
          ? <span className="caption">연출 {users}개가 이 이름에 붙어 있어 바꿀 수 없습니다. 연출의 사건을 먼저 바꾸세요.</span>
          : <input className="input tr-code-input" defaultValue={event.id} key={event.id} disabled={off} aria-label="동작 사건 코드 이름" title="영문 소문자로 시작, a-z·0-9·_ · 겹치거나 맞지 않으면 그대로 둡니다"
            onBlur={(e) => { const id = e.target.value.trim(); if (id !== event.id && EVENT_ID.test(id) && !events.some((item, i) => i !== index && item.id === id)) setEvent(withEventName({ ...event, id }, eventWord(event))); else e.target.value = event.id }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />)}
      </div>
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

/** 보이는 이름: 칸을 떠나거나 Enter일 때 저장한다(한 글자마다 저장하지 않음). */
function NameInput({ value, disabled, onCommit }: { value: string; disabled: boolean; onCommit: (name: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  const commit = (): void => { if (text !== null && text.trim() && text.trim() !== value) onCommit(text); setText(null) }
  return <input className="input tr-name-input" value={text ?? value} maxLength={EVENT_NAME_MAX} disabled={disabled} aria-label="동작 사건 보이는 이름"
    onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur() }} />
}

/** 동작 사건 더하기 창. 그 프레임 칸 아래에 떠서 아래 줄을 밀지 않는다. 그만두기·Esc면 아무것도 저장하지 않는다. */
function AddEvent({ adding, setAdding, taken, frames, code, blocked, onAdd }: {
  adding: Adding; setAdding: (next: Adding | null) => void; taken: readonly string[]; frames: number; code: string; blocked: string; onAdd: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector<HTMLElement>('[role="radio"]:not(:disabled)')?.focus() }, [])
  // Esc는 포커스가 창 밖에 있어도 그만둔다. 바깥을 누르면 그만두기와 같지만, 창 안 칸에 입력 중이면 닫지 않는다.
  useEffect(() => {
    const close = (e: globalThis.KeyboardEvent): void => { if (e.key === 'Escape') setAdding(null) }
    const outside = (e: globalThis.PointerEvent): void => {
      const inside = box.current
      if (!inside || (e.target instanceof Node && inside.contains(e.target))) return
      if (document.activeElement instanceof HTMLInputElement && inside.contains(document.activeElement)) return
      setAdding(null)
    }
    window.addEventListener('keydown', close)
    window.addEventListener('pointerdown', outside, true)
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('pointerdown', outside, true) }
  }, [setAdding])
  const set = (patch: Partial<Adding>): void => setAdding({ ...adding, ...patch })
  const choose = (choice: string): void => set({ choice, code: null, showCode: false })
  return <div ref={box} className="tr-pop" role="dialog" aria-label="동작 사건 더하기" style={{ left: adding.left, top: adding.top, width: POP_WIDTH }}>
    <b className="tr-detail-name">동작 사건 더하기</b>
    <p className="caption tr-pop-note">이 그림에 들어갈 때 시전마다 한 번 일어납니다. 더한 뒤 연출을 붙여야 게임에서 쓰입니다.</p>
    <div className="tr-pop-choices" role="radiogroup" aria-label="사건 이름">
      {PRESETS.map((id) => <button key={id} type="button" role="radio" className="btn btn-ghost tr-choice" aria-checked={adding.choice === id} disabled={taken.includes(id)}
        onClick={() => choose(id)}>{MOTION_WORDS[id]}{taken.includes(id) ? ' · 이미 있음' : ''}</button>)}
      <button type="button" role="radio" className="btn btn-ghost tr-choice" aria-checked={adding.choice === 'custom'} onClick={() => choose('custom')}>직접 이름</button>
    </div>
    {adding.choice === 'custom' && <div className="tr-pop-custom">
      <input className="input" value={adding.name} maxLength={EVENT_NAME_MAX} placeholder="예: 꼬리 휘두름" aria-label="보이는 이름"
        onChange={(e) => set({ name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) onAdd() }} />
      <span className="caption">코드 이름 <code>{code || '—'}</code></span>
      <button type="button" className="btn btn-text" aria-expanded={adding.showCode} onClick={() => set({ showCode: !adding.showCode, code: null })}>{adding.showCode ? '자동으로' : '고치기'}</button>
      {adding.showCode && <input className="input tr-code-input" value={adding.code ?? code} aria-label="코드 이름" title="영문 소문자로 시작, a-z·0-9·_"
        onChange={(e) => set({ code: e.target.value.trim() })} />}
    </div>}
    <label className="tr-field"><span className="caption">그림</span>
      <NumberInput value={adding.frame + 1} min={1} max={frames} label="더할 동작 사건 그림 번호" onCommit={(frame) => set({ frame: frame - 1 })} /><span className="caption">번 / {frames}</span></label>
    <div className="tr-pop-actions">
      <span className="caption tr-pop-why" role="status">{blocked}</span>
      <button type="button" className="btn btn-text" onClick={() => setAdding(null)}>그만두기</button>
      <button type="button" className="btn btn-ghost" disabled={blocked !== ''} onClick={onAdd}>더하기</button>
    </div>
  </div>
}
