import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DEFAULT_COMBAT } from '../../shared/combat'
import { deliveryOf } from '../../shared/arena'
import { damageForGroup, itemDamage } from '../../shared/arenaCombat'
import type { WeaponItem } from '../../shared/types'
import { AT_LABEL, ATTACH_LABEL, attackBoxes, WHEN_LABEL, type SkillFile } from '../../shared/playAssets'
import {
  DEFAULT_ROLE_LABEL, EVENT_NAME_MAX, eventIdFor, eventWord, FEEDBACK_KINDS, FEEDBACK_LABEL, fires, MOTION_WORDS, newFeedback, nextPieceId, pieceLength, RESULT_LABEL, replacedDefaults,
  triggerText, withEventName, type DefaultRole, type Feedback, type FeedbackFields, type FeedbackKind, type FeedbackTrigger, type MotionEvent, type PreviewResult, type SkillHit
} from '../../shared/skillFeedback'
import { isSkillGuidePath, skillPathRange, type SkillPathLink } from '../../shared/paths'
import { frameAt } from '../gym/effects'
import { NumberInput } from '../gym/NumberInput'
import { Button, Icon } from '../ui'
import { FeedbackEditor } from './feedbackEditors'
import { usePlayhead } from '../gym/playback'
import { type StageTimelineContext } from '../gym/StageView'
import { PIECE_INDEX, pieceTimes } from './feedbackPlay'
import './track.css'

// S4 끄는 타임라인: 동작 사건 줄과 명중 줄을 나누고, 결과(맞음·막힘·죽임·빗나감)마다 일어나는 연출 조각을 줄로 보인다.
// 조각 띠의 몸통을 끌면 지연이, 오른쪽 끝을 끌면 길이가 바뀐다. 동작 사건 마름모는 프레임 칸에 붙는다.
// 줄 수는 조각·사건을 더하거나 지울 때만 바뀌고, 재생·결과 전환·고르기에서는 바뀌지 않는다.
// 줄은 세 묶음이다: 그림·판정(보기만) · 여기서 고침(동작 사건·연출 조각) · 기본 연출('값 직접 고치기'에서 고침).

type Skill = SkillFile & FeedbackFields
export type Pick = { kind: 'piece'; index: number } | { kind: 'event'; index: number } | { kind: 'hit'; group: number } | null
type Drag = { what: 'delay' | 'length' | 'frame'; index: number; x: number; width: number; from: number; value: number; moved: boolean }
/** 동작 사건 고르기 창: 미리 정한 이름(코드 이름) 또는 'custom'(직접 이름). */
export type Adding = { frame: number; anchor: Element; choice: string | null; name: string; code: string | null; showCode: boolean }
/** 기본 연출 줄이 가리키는 오른쪽 값 칸. */
/** The timeline's captions, now in the skill screen's "?" help. */
export const TRACK_HELP: readonly string[] = [
  '타임라인 · 폭 = 실제 시간 · 빗금 = 타격 정지',
  "동작 사건 더하기(프레임 칸 오른쪽 누름) → 동작 사건 눌러 연출 붙이기",
  '띠 몸통 끌기 = 지연 · 끝 손잡이 끌기 = 길이',
  "기본 연출 줄을 누르면 「값」 탭의 그 칸으로 · 같은 사건에 같은 종류 조각은 기본값을 대신함",
  '막힘이나 죽임 연출을 더해도 HP는 명중에서 한 번만 줄어듦',
  "명중을 누르면 공격별 피해"
]

export type DefaultField = { kind: 'staging'; key: 'hitstop' | 'flash' | 'knockback' | 'shake' } | { kind: 'synth' } | { kind: 'effect'; index: number } | { kind: 'sound'; index: number }

export interface TrackOptions {
  effects: { id: string; name: string }[]
  sounds: { id: string; name: string }[]
  /** 이 장면의 피격자 이름(명중 줄 글자). */
  targetName: string
  item?: WeaponItem | null
}

export const CONTACT_TRIGGER: Record<PreviewResult, FeedbackTrigger> = { hit: { kind: 'hit' }, kill: { kind: 'hit' }, block: { kind: 'block' }, miss: { kind: 'miss' } }
const PRESETS = Object.keys(MOTION_WORDS)
export const EVENT_ID = /^[a-z][a-z0-9_]{0,47}$/
const POP_WIDTH = 320

export function SkillTrack({ context, skill, result, pieceResult, editable, lockedReason, options, pathGuide, onChange, onEditDefault, detailHost = null, onDetail }: {
  context: StageTimelineContext
  skill: Skill
  result: PreviewResult
  pieceResult: PreviewResult
  /** false: 에이전트 제안·옛 형식처럼 고칠 수 없는 값을 보는 중. */
  editable: boolean
  lockedReason: string
  options: TrackOptions
  pathGuide?: SkillPathLink
  onChange: (patch: Partial<Skill>) => void
  /** 기본 연출 줄을 누르면 오른쪽 '값 직접 고치기'(또는 '모든 값')의 그 칸으로. 없으면(할 일 화면) 줄은 누를 수 없다. */
  onEditDefault?: (field: DefaultField) => void
  /**
   * 스킬 한 장 (U3 fix): the picked thing's values go to the side panel's 값 tab, so picking never changes the
   * timeline's height or covers its lanes. Without a host they stay above the lanes (할 일).
   */
  detailHost?: HTMLElement | null
  /** A thing was picked: show where its values are. */
  onDetail?: () => void
}) {
  const { playhead, tl, profile, cursorRef, windows, sounds, phase, onSeek, onFrame } = context
  const t = usePlayhead(playhead)
  const current = frameAt(tl, t)
  const body = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLElement>(null)
  const scrubbing = useRef(false)
  const [pick, setPick] = useState<Pick>(null)
  /** A pick by the person: its values are shown, each time, the same thing picked again included (re-review P2). */
  const choose = (next: Pick): void => { setPick(next); onDetail?.() }
  const [drag, setDrag] = useState<Drag | null>(null)
  const [adding, setAdding] = useState<Adding | null>(null)
  const events = skill.motionEvents ?? []
  const pieces = skill.feedbacks ?? []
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
    choose({ kind: 'piece', index: pieces.length })
  }
  const unavailable = (kind: FeedbackKind): string | null => kind === 'effect' && !options.effects.length ? '이펙트 없음' : kind === 'sound' && !options.sounds.length ? '소리 없음' : null

  // ── 줄 ──
  /** `tools` sit at the lane's right end, outside its track (the track scrubs). */
  /** `kind` follows the name and never shrinks, so a long name gives way and both stay readable (W96 clip). */
  type Lane = { name: string; kind?: string; title?: string; content: ReactNode; frames?: boolean; jump?: DefaultField; tools?: ReactNode }
  const rows: Lane[] = []
  const laneText = (row: Lane): string => row.kind ? `${row.name} · ${row.kind}` : row.name
  const laneName = (row: Lane): ReactNode => row.kind
    ? <><span className="fx-lane-name">{row.name}</span><span className="fx-lane-kind">{` · ${row.kind}`}</span></> : row.name
  const lane = (item: Lane): void => { rows.push(item) }
  const grip = (on: boolean): ReactNode => on ? <span className="tr-grip" aria-hidden="true">⠿</span> : null

  // 1. 그림·판정: 다른 곳에서 정한 것을 보이기만 한다.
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
      onClick={() => onFrame(seg.frame)} onContextMenu={(event) => { event.preventDefault(); openAdd(seg.frame, event.currentTarget) }}>{seg.frame + 1}</button>
    : <span key={seg.kind} className={`fx-ev ${seg.kind === 'freeze' ? 'fx-freeze' : 'fx-hold'}`} style={{ left: pct(seg.t0), width: pct(seg.t1 - seg.t0) }}
      title={seg.kind === 'freeze' ? `타격 정지 ${tl.hitstop}ms (프레임이 늘지 않음)` : '마지막 자세 유지 · 효과 끝까지'}><i>{seg.kind === 'freeze' ? '정지' : '유지'}</i></span>) })

  if (pathGuide && pathGuide.startFrame < tl.frames && isSkillGuidePath(pathGuide.path)) {
    const start = startOf(pathGuide.startFrame)
    const { end, clipped } = skillPathRange(pathGuide.path, start, tl.motionEnd - tl.hitstop)
    lane({ name: '미리 보기 참고선', title: pathGuide.path.meaning,
      content: <span className="fx-ev fx-band tr-path-band" style={{ left: pct(real(start)), width: pct(real(end) - real(start)) }}>
        <i>{pathGuide.path.name} · {pathGuide.path.revision}판</i></span>,
      tools: clipped > 0 ? <span className="caption tr-path-clipped">동작 끝에서 {clipped}ms 잘림</span> : undefined })
  }

  // 명중: 공격 번호마다. 앱 미리 보기는 맞는 프레임 시작에 맞힘을 그린다.
  const delivery = deliveryOf(skill)
  const groups = [...new Set(attackBoxes(skill).map((box) => box.group))].sort((a, b) => a - b)
  const damageOf = (group: number): number => damageForGroup(skill, group)
  const hitDamage = (group: number): string => {
    const base = damageOf(group)
    if (!options.item) return `피해 ${base}`
    const modifier = options.item.combat?.damage
    const { multiply = 1, add = 0 } = modifier ?? {}
    const formula = `${base} × ${multiply} ${add < 0 ? '−' : '+'} ${Math.abs(add)}`
    return `피해 ${itemDamage(base, modifier)} · ${base === skill.damage ? '스킬' : '이 공격'} ${formula}`
  }
  const verb = result === 'block' ? '막음' : result === 'kill' ? '죽음' : '맞음'
  lane({ name: '명중', title: '앱 미리보기 명중 시각', content: !contact ? none('명중 없음') : delivery?.kind === 'projectile' || delivery?.kind === 'area' || !groups.length
    ? <button type="button" className="fx-mark tr-mark" style={{ left: pct(tl.hitAt) }} title={hitDamage(1)} aria-pressed={pick?.kind === 'hit' && pick.group === 1} onClick={() => choose({ kind: 'hit', group: 1 })}>
      <i>{options.targetName} {verb} · 공격 물체 · {hitDamage(1)}</i></button>
    : groups.map((group) => {
      const first = Math.max(skill.activeStart, Math.min(...attackBoxes(skill).filter((box) => box.group === group).map((box) => box.from)))
      const at = first === skill.hitFrame ? tl.hitAt : real(startOf(first))
      return <button key={group} type="button" className="fx-mark tr-mark" style={{ left: pct(at) }} title={hitDamage(group)} aria-pressed={pick?.kind === 'hit' && pick.group === group} onClick={() => choose({ kind: 'hit', group })}>
        <i>{options.targetName} {verb} · 공격 {group} · {hitDamage(group)}{groups.length > 1 ? ` · ${first + 1}번부터` : ''}</i></button>
    }) })

  // 2. 여기서 고침: 동작 사건과 연출 조각. 더하는 버튼은 그 줄 오른쪽 끝에 (Skill-Sheet.dc.html).
  const addEvent = editable ? <Button variant="ghost" className="tr-add-event" onClick={(event) => openAdd(current, event.currentTarget)}>+ 동작 사건 ({current + 1}번)</Button>
    : <span className="caption tr-locked" role="note">{lockedReason}</span>
  const addPieceTool = editable && <select className="input tr-add" aria-label="조각 더하기" value="" onChange={(event) => { if (event.target.value) addPiece(event.target.value as FeedbackKind, CONTACT_TRIGGER[pieceResult]) }}>
    <option value="">+ 조각 더하기</option>
    {FEEDBACK_KINDS.map((kind) => <option key={kind} value={kind} disabled={unavailable(kind) !== null}>{FEEDBACK_LABEL[kind]}{unavailable(kind) ? ` · ${unavailable(kind)}` : ''}</option>)}
  </select>
  // 동작 사건: 결과와 상관없이 일어남. 연출이 붙어야 게임에서 쓰인다.
  lane({ name: '동작 사건', content: events.length ? events.map((item, index) => {
    const frame = dragging('frame', index) ?? item.frame
    const users = usersOf(item.id)
    const use = users ? `붙은 연출 ${users}개` : '연출 없음 · 게임에서 안 쓰임'
    return <button key={item.id} type="button" className={`fx-mark tr-mark${editable ? ' tr-drag' : ''}`} style={{ left: pct(real(startOf(frame))) }} aria-pressed={pick?.kind === 'event' && pick.index === index}
      aria-label={`동작 사건 ${eventWord(item)} · ${frame + 1}번 그림 · ${use}${editable ? ' · 끌어서 프레임 옮기기' : ''}`}
      onPointerDown={(event) => beginDrag(event, 'frame', index, item.frame)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={() => setDrag(null)}
      onClick={() => choose({ kind: 'event', index })}><i>{grip(editable)}{eventWord(item)} · {frame + 1}번 · {use}</i></button>
  }) : none('없음'), tools: addEvent })

  // 연출 조각.
  lane({ name: '연출 조각', content: none(pieces.length ? `${pieces.length}개 · 아래 줄` : '없음'), tools: addPieceTool })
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
        onPointerDown={(event) => beginDrag(event, 'delay', index, piece.delayMs)} {...handlers} onKeyDown={(event) => nudge(event, index)} onClick={() => choose({ kind: 'piece', index })}><i>{grip(editable)}{label}{delay ? ` · 지연 ${delay}ms` : ''}{over}</i></button>
      : <button type="button" className={`fx-ev fx-band tr-piece${dragClass}${piece.kind === 'hitstop' ? ' hatch' : piece.kind === 'effect' ? ' soft' : ''}`} style={{ left: pct(t0), width: pct(Math.min(t1, tl.total) - t0) }} aria-pressed={selected}
        aria-label={`${name} · 지연 ${delay}ms${length !== null ? ` · 길이 ${length}ms` : ''}${editable ? ' · 끌거나 ←→로 지연 바꾸기' : ''}`}
        onPointerDown={(event) => beginDrag(event, 'delay', index, piece.delayMs)} {...handlers} onKeyDown={(event) => nudge(event, index)} onClick={() => choose({ kind: 'piece', index })}>
        <i>{grip(editable)}{label}{delay ? ` · 지연 ${delay}ms` : ''}{over}</i>
        {length !== null && editable && <span className="tr-handle" aria-hidden="true" title="끌어서 길이 바꾸기" onPointerDown={(event) => beginDrag(event, 'length', index, pieceLength(piece) ?? 0)} {...handlers} />}
      </button>
    lane({ name, title: `${name} (${piece.id})`, content: band })
  })

  // 3. 기본 연출(숫자): 조각이 대신하면 글자로. 값은 오른쪽 '값 직접 고치기'에서 고친다.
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
    lane({ name: win?.effect.name ?? ref.effect, kind: '이펙트', jump: { kind: 'effect', index }, content: win ? <span className="fx-ev fx-band soft" style={{ left: pct(win.t0), width: pct(win.t1 - win.t0) }} title={text}><i>{text}</i></span> : none('빗나가서 안 나옴') })
  })
  ;(skill.sounds ?? []).forEach((ref, index) => {
    const win = sounds.find((item) => item.index === index)
    lane({ name: `붙인 소리 · ${ref.sound}`, jump: { kind: 'sound', index }, content: win ? <span className="fx-sound" style={{ left: pct(win.t0) }}><i>{WHEN_LABEL[ref.when]} · 크기 {ref.volume}</i></span> : none('빗나가서 안 나옴') })
  })

  const ticks: ReactNode[] = []
  for (let ms = 0; ms <= tl.total; ms += 100) ticks.push(<span key={ms} className={`fx-tick${ms % 200 === 0 ? ' lab' : ''}${ms > tl.total * 0.9 ? ' end' : ''}`} style={{ left: pct(ms) }}>{ms % 200 === 0 ? ms : ''}</span>)

  // ── 더하기 ──
  function openAdd(frame: number, trigger: Element): void {
    if (!editable) return
    const frameCell = root.current?.querySelector(`[data-frame="${frame}"]`)
    const clip = frameCell?.closest('.sk-under-body')?.getBoundingClientRect()
    const frameY = frameCell?.getBoundingClientRect().top
    const anchor = frameCell && (!clip || (frameY !== undefined && frameY >= clip.top && frameY < clip.bottom)) ? frameCell : trigger
    setAdding({ frame, anchor, choice: null, name: '', code: null, showCode: false })
  }
  const taken = events.map((item) => item.id)
  const detail = pick && <div className="tr-detail-box">
    <Detail skill={skill} pick={pick} editable={editable} lockedReason={lockedReason} options={options} result={result} unavailable={unavailable}
      setPiece={setPiece} setPieces={setPieces} setEvents={setEvents} onChange={onChange} onPick={setPick} damageOf={damageOf} addPiece={addPiece} />
    <Button variant="icon" className="tr-detail-close" aria-label="값 칸 닫기" icon={<Icon name="close" size={14} />} onClick={() => setPick(null)} />
  </div>
  const addingCode = adding?.choice === 'custom' ? adding.code ?? eventIdFor(adding.name, taken) : adding?.choice ?? ''
  const addBlocked = !adding ? '' : adding.choice === null ? '이름 고르기 전'
    : adding.choice === 'custom' && !adding.name.trim() ? '보이는 이름 적기 전'
      : !EVENT_ID.test(addingCode) ? '코드 이름은 영문 소문자로 시작 · a-z·0-9·_'
        : taken.includes(addingCode) ? `코드 이름 ${addingCode} 이미 있음` : ''
  const confirmAdd = (): void => {
    if (!adding || addBlocked) return
    const base: MotionEvent = { id: addingCode, frame: adding.frame }
    setEvents([...events, adding.choice === 'custom' ? withEventName(base, adding.name) : base])
    choose({ kind: 'event', index: events.length })
    setAdding(null)
  }

  const readout = drag?.moved
    ? drag.what === 'frame' ? `동작 사건 · ${drag.value + 1}번 그림` : drag.what === 'delay' ? `지연 ${drag.value}ms` : `길이 ${drag.value}ms`
    : editable ? '몸통을 끌면 지연 · 끝 손잡이는 길이' : lockedReason

  return <section className="fx-tl tr" aria-label="타임라인" ref={root}>
    {/* What a drag does, only while it moves: over the timeline, so its height never changes. */}
    <span className="caption tr-readout" role="status">{drag?.moved ? readout : ''}</span>
    {detailHost ? detail && createPortal(detail, detailHost) : detail}
    <div className="fx-tl-body tr-body" ref={body}
      onPointerDown={(event) => {
        if (!(event.target instanceof HTMLElement) || event.target.closest('button') || !event.target.closest('.fx-lane-track')) return
        scrubbing.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        seek(event.clientX)
      }}
      onPointerMove={(event) => { if (scrubbing.current) seek(event.clientX) }}
      onPointerUp={() => { scrubbing.current = false }} onPointerCancel={() => { scrubbing.current = false }}>
      {rows.map((row, index) => <div key={`${index}-${row.name}`} className={`fx-lane${row.frames ? ' fx-lane-frames' : ''}`}>
          {row.jump && onEditDefault
            ? <button type="button" className="fx-lane-lbl tr-jump-lbl" title={`${laneText(row)} 값 고치기`} onClick={() => onEditDefault(row.jump!)}>{laneName(row)}</button>
            : <span className="fx-lane-lbl" title={row.title ?? laneText(row)}>{laneName(row)}</span>}
          <div className="fx-lane-track">{row.jump && onEditDefault
            ? <button type="button" className="tr-jump" aria-label={`${laneText(row)} 값 고치기`} onClick={() => onEditDefault(row.jump!)}>{row.content}</button>
            : row.content}</div>{row.tools && <span className="tr-lane-tools">{row.tools}</span>}</div>)}
      <div className="fx-lane fx-lane-ruler"><span className="fx-lane-lbl">ms</span><div className="fx-lane-track">{ticks}</div></div>
      <div className="fx-tl-cursor" ref={cursorRef} aria-hidden="true" />
    </div>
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
export function Detail({ skill, pick, editable, lockedReason, options, result, unavailable, setPiece, setPieces, setEvents, onChange, onPick, damageOf, addPiece }: {
  skill: Skill; pick: Pick; editable: boolean; lockedReason: string; options: TrackOptions; result: PreviewResult; unavailable: (kind: FeedbackKind) => string | null
  setPiece: (index: number, patch: Partial<Feedback>) => void; setPieces: (next: Feedback[]) => void; setEvents: (next: MotionEvent[]) => void
  onChange: (patch: Partial<Skill>) => void; onPick: (pick: Pick) => void; damageOf: (group: number) => number
  addPiece: (kind: FeedbackKind, trigger: FeedbackTrigger) => void
}) {
  const [showCode, setShowCode] = useState(false)
  const [codeNote, setCodeNote] = useState('')
  const events = skill.motionEvents ?? []
  const pieces = skill.feedbacks ?? []
  const piece = pick?.kind === 'piece' ? pieces[pick.index] : undefined
  const event = pick?.kind === 'event' ? events[pick.index] : undefined
  const off = !editable
  const field = (label: string, control: ReactNode): ReactNode => <label className="tr-field"><span className="caption">{label}</span>{control}</label>

  let body: ReactNode = null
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
      <FeedbackEditor piece={piece} off={off} options={options} set={(patch) => setPiece(index, patch as Partial<Feedback>)} field={field} />
      <span className="tr-grow" />
      <Button variant="text" disabled={off} onClick={() => { const copy = { ...piece, id: nextPieceId(pieces, piece.kind) }; setPieces([...pieces, copy]); onPick({ kind: 'piece', index: pieces.length }) }}>복제</Button>
      <Button variant="text" disabled={off} onClick={() => { setPieces(pieces.filter((_, i) => i !== index)); onPick(null) }}>지우기</Button>
      {(piece.kind === 'hitstop' || piece.kind === 'shake' || piece.kind === 'flash') && (piece.delayMs > 0 || piece.trigger.kind === 'motion' || piece.trigger.kind === 'cast' || (piece.kind === 'flash' && piece.target === 'attacker'))
        && <p className="caption tr-detail-note">앱 미리보기는 맞는 순간 피격자 쪽 {FEEDBACK_LABEL[piece.kind]}만 그림</p>}
    </>
  } else if (event && pick?.kind === 'event') {
    const index = pick.index
    const users = pieces.filter((item) => item.trigger.kind === 'motion' && item.trigger.id === event.id).length
    const anchors = Object.keys(skill.anchors ?? {})
    const setEvent = (next: MotionEvent): void => setEvents(events.map((item, i) => i === index ? next : item))
    body = <>
      <b className="tr-detail-name">동작 사건 · {eventWord(event)}</b>
      <span className="caption">{users ? `붙은 연출 ${users}개` : '연출 없음 · 게임에서 안 쓰임'}</span>
      {field('보이는 이름', <NameInput value={eventWord(event)} disabled={off} onCommit={(name) => setEvent(withEventName(event, name))} />)}
      {field('그림', <NumberInput value={event.frame + 1} min={1} max={64} label="동작 사건 그림 번호" disabled={off} onCommit={(frame) => setEvent({ ...event, frame: frame - 1 })} />)}
      {field('기준점', <select className="input" value={event.anchor ?? ''} disabled={off} onChange={(e) => {
        const { anchor: _old, ...rest } = event
        setEvent(e.target.value ? { ...rest, anchor: e.target.value } : rest)
      }}><option value="">발밑</option>{anchors.map((name) => <option key={name} value={name}>{name === 'ground' ? '바닥점 (ground)' : name}</option>)}</select>)}
      <span className="tr-grow" />
      <Button variant="text" disabled={off || users > 0} title={users ? '붙은 연출 있음' : undefined}
        onClick={() => { setEvents(events.filter((_, i) => i !== index)); onPick(null) }}>지우기</Button>
      <div className="tr-attach" role="group" aria-label="이 순간에 연출 붙이기">
        <span className="caption">이 순간에 연출 붙이기</span>
        {FEEDBACK_KINDS.map((kind) => <Button key={kind} variant="ghost" className="tr-attach-btn" disabled={off || unavailable(kind) !== null}
          title={unavailable(kind) ?? undefined} onClick={() => addPiece(kind, { kind: 'motion', id: event.id })}>+ {FEEDBACK_LABEL[kind]}</Button>)}
      </div>
      <div className="tr-code">
        <span className="caption">코드 이름 <code>{event.id}</code></span>
        <Button variant="text" aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>{showCode ? '코드 이름 접기' : '코드 이름 고치기'}</Button>
        {showCode && (users > 0
          ? <span className="caption">붙은 연출 {users}개 · 연출의 사건을 먼저 바꾸기</span>
          : <input className="input tr-code-input" defaultValue={event.id} key={event.id} disabled={off} aria-label="동작 사건 코드 이름" title="영문 소문자로 시작 · a-z·0-9·_"
            onBlur={(e) => {
              const id = e.target.value.trim()
              const taken = events.some((item, i) => i !== index && item.id === id)
              setCodeNote(id === event.id ? '' : !EVENT_ID.test(id) ? `${id || '빈 이름'} · 형식 안 맞음 · 그대로 둠` : taken ? `${id} 이미 있음 · 그대로 둠` : '')
              if (id !== event.id && EVENT_ID.test(id) && !taken) setEvent(withEventName({ ...event, id }, eventWord(event))); else e.target.value = event.id
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />)}
        {showCode && codeNote && <span className="caption" role="status">{codeNote}</span>}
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
      {own?.damage !== undefined && <Button variant="text" disabled={off} onClick={() => setDamage(null)}>스킬 피해로 되돌리기</Button>}
    </>
  }
  if (body === null && !(pick && !editable)) return null
  return <div className="tr-detail" aria-label="고른 것의 값">{!editable && pick && <p className="caption tr-detail-note">{lockedReason}</p>}{body}</div>
}

/** 보이는 이름: 칸을 떠나거나 Enter일 때 저장한다(한 글자마다 저장하지 않음). */
function NameInput({ value, disabled, onCommit }: { value: string; disabled: boolean; onCommit: (name: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  const commit = (): void => { if (text !== null && text.trim() && text.trim() !== value) onCommit(text); setText(null) }
  return <input className="input tr-name-input" value={text ?? value} maxLength={EVENT_NAME_MAX} disabled={disabled} aria-label="동작 사건 보이는 이름"
    onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur() }} />
}

/** 동작 사건 더하기 창. 칸 아래에 공간이 모자라면 위로 연다. */
export function AddEvent({ adding, setAdding, taken, frames, code, blocked, onAdd }: {
  adding: Adding; setAdding: (next: Adding | null) => void; taken: readonly string[]; frames: number; code: string; blocked: string; onAdd: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const popup = box.current
    if (!popup) return
    const place = (): void => {
      const anchor = adding.anchor.getBoundingClientRect()
      const { width, height } = popup.getBoundingClientRect()
      const margin = 8
      const below = anchor.bottom + 4
      const top = below + height <= window.innerHeight - margin ? below : anchor.top - height - 4
      popup.style.left = `${Math.max(margin, Math.min(anchor.left, window.innerWidth - margin - width))}px`
      popup.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - margin - height))}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(popup)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [adding.anchor])
  useEffect(() => { box.current?.querySelector<HTMLElement>('[role="radio"]:not(:disabled)')?.focus({ preventScroll: true }) }, [])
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
  return createPortal(<div ref={box} className="tr-pop" role="dialog" aria-label="동작 사건 더하기" style={{ width: POP_WIDTH }}>
    <b className="tr-detail-name">동작 사건 더하기</b>
    <div className="tr-pop-body">
      <div className="tr-pop-choices" role="radiogroup" aria-label="사건 이름">
        {PRESETS.map((id) => <Button key={id} role="radio" variant="ghost" className="tr-choice" aria-checked={adding.choice === id} disabled={taken.includes(id)}
          onClick={() => choose(id)}>{MOTION_WORDS[id]}{taken.includes(id) ? ' · 이미 있음' : <Picked on={adding.choice === id} />}</Button>)}
        <Button role="radio" variant="ghost" className="tr-choice" aria-checked={adding.choice === 'custom'} onClick={() => choose('custom')}>직접 이름<Picked on={adding.choice === 'custom'} /></Button>
      </div>
      {/* W77 review: the custom row keeps its place while hidden, so 더하기 and 그만두기 do not move when a choice changes. */}
      <div className="tr-pop-custom" style={{ visibility: adding.choice === 'custom' ? 'visible' : 'hidden' }} inert={adding.choice !== 'custom'}>
        <input className="input" value={adding.name} maxLength={EVENT_NAME_MAX} aria-label="보이는 이름"
          onChange={(e) => set({ name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) onAdd() }} />
        <span className="caption">코드 이름 <code>{code || '—'}</code></span>
        <Button variant="text" aria-expanded={adding.showCode} onClick={() => set({ showCode: !adding.showCode, code: null })}>{adding.showCode ? '자동으로' : '고치기'}</Button>
        {adding.showCode && <input className="input tr-code-input" value={adding.code ?? code} aria-label="코드 이름" title="영문 소문자로 시작 · a-z·0-9·_"
          onChange={(e) => set({ code: e.target.value.trim() })} />}
      </div>
      <label className="tr-field"><span className="caption">그림</span>
        <NumberInput value={adding.frame + 1} min={1} max={frames} label="더할 동작 사건 그림 번호" onCommit={(frame) => set({ frame: frame - 1 })} /><span className="caption">번 / {frames}</span></label>
    </div>
    <div className="tr-pop-actions">
      <span className="caption tr-pop-why" role="status">{blocked}</span>
      <Button variant="text" onClick={() => setAdding(null)}>그만두기</Button>
      <Button variant="ghost" disabled={blocked !== ''} onClick={onAdd}>더하기</Button>
    </div>
  </div>, document.body)
}

/** A chosen name says so in words; the slot keeps its width when not chosen (W77 review: no shift, no color-only state). */
function Picked({ on }: { on: boolean }) {
  return <span style={{ visibility: on ? 'visible' : 'hidden' }}> · 고름</span>
}
