import { useState, type ReactNode } from 'react'
import { ATTACH_LABEL, type EffectAttach, type EffectFile, type SkillFile } from '../../../shared/playAssets'
import { EVENT_NAME_MAX, eventWord, FEEDBACK_KINDS, FEEDBACK_LABEL, nextPieceId, triggerText, withEventName, type Feedback, type FeedbackKind, type FeedbackTrigger, type MotionEvent } from '../../../shared/skillFeedback'
import type { MotionView, PlayAssetList } from '../../../shared/types'
import type { WeaponItem } from '../../../shared/types'
import { weaponTip } from '../../../shared/weapon'
import { StageNumber } from '../../assets/character/pointer'
import { EVENT_ID } from '../SkillTrack'
import { PicturePop } from './PicturePop'
import { Words } from './Words'

type Change = (next: (now: SkillFile) => SkillFile) => void
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, Math.round(value)))
const word = (text: ReactNode, run: () => void, on?: boolean, disabled?: boolean): ReactNode => <button type="button" aria-pressed={on} disabled={disabled} onClick={run}>{text}</button>
/** The patch belongs to the piece's own kind: each caller reads the kind first. */
export const editPiece = (skill: SkillFile, index: number, patch: object): SkillFile => ({ ...skill, feedbacks: skill.feedbacks?.map((one, at) => at === index ? { ...one, ...patch } as Feedback : one) })
export const soundOf = (piece: Feedback | undefined): string | undefined => piece?.kind === 'sound' ? piece.sound : undefined

const TRIGGERS = ['cast', 'hit', 'block', 'kill', 'miss'] as const
const LONGEST = { hitstop: 1000, shake: 2000, flash: 2000 }

/** One piece hung on a moment. When it plays and how long are pulled on the timeline; here are its exact numbers and the rest. */
export function PiecePop({ skill, index, change, close, plays, effects, motion, item, sounds, onPick }: {
  skill: SkillFile; index: number; change: Change; close: () => void; plays: PlayAssetList; effects: ReadonlyMap<string, EffectFile>; item?: WeaponItem | null; motion: MotionView | null
  sounds: ReactNode; onPick: (pick: { kind: 'piece'; index: number }) => void
}) {
  const [picking, setPicking] = useState(false)
  const pieces = skill.feedbacks ?? [], events = skill.motionEvents ?? [], piece = pieces[index]
  if (!piece) return null
  const set = (patch: object): void => change((now) => editPiece(now, index, patch))
  if (picking && piece.kind === 'effect') return <PicturePop title="이펙트 바꾸기" plays={plays} none={false} value={piece.effect} onPick={(effect) => { if (effect) set({ effect }); setPicking(false) }} />
  const effect = piece.kind === 'effect' ? effects.get(piece.effect) : undefined
  const tip = motion && weaponTip(motion.partRig, motion.sheet.frameCount - 1, item, motion.hand)
  const sides = <T extends string>(label: string, value: T, options: readonly (readonly [T, string])[]): ReactNode => <span className="ss-pop-row" role="group" aria-label={label}>
    {options.map(([target, text]) => <span key={target}>{word(text, () => set({ target }), value === target)}</span>)}</span>
  const hung = (trigger: FeedbackTrigger): boolean => trigger.kind === piece.trigger.kind && (trigger.kind !== 'motion' || piece.trigger.kind !== 'motion' || trigger.id === piece.trigger.id)
  const onlyHit = piece.kind !== 'effect' && piece.kind !== 'sound' && (piece.delayMs > 0 || piece.trigger.kind === 'motion' || piece.trigger.kind === 'cast' || (piece.kind === 'flash' && piece.target === 'attacker'))
  return <div className="ss-pop-column">
    <div className="ss-pop-row">
      {piece.kind === 'effect' && word('바꾸기', () => setPicking(true))}
      {piece.kind === 'sound' && <StageNumber text={`소리 크기 ${piece.volume}`} value={piece.volume} label="소리 크기" onValue={(volume) => set({ volume: clamp(volume, 0, 100) })} />}
      {piece.kind === 'hitstop' && sides('멈추는 쪽', piece.target, [['both', '둘 다'], ['attacker', '때린 쪽만'], ['target', '맞은 쪽만']])}
      {piece.kind === 'shake' && <StageNumber text={`세기 ${piece.amount}px`} value={piece.amount} label="흔들림 세기 px" onValue={(amount) => set({ amount: clamp(amount, 0, 32) })} />}
      {piece.kind === 'flash' && <>{sides('번쩍이는 쪽', piece.target, [['target', '맞은 쪽'], ['attacker', '때린 쪽']])}
        <input type="color" className="tr-color" aria-label="번쩍임 색" value={piece.color} onChange={(event) => set({ color: event.target.value })} /></>}
      {'ms' in piece && <StageNumber text={`${piece.ms / 1000}초 동안`} value={piece.ms / 1000} label={`${FEEDBACK_LABEL[piece.kind]} 시간 초`} onValue={(value) => set({ ms: clamp(value * 1000, 0, LONGEST[piece.kind]) })} />}
      <StageNumber text={piece.delayMs ? `${piece.delayMs / 1000}초 뒤` : '바로'} value={piece.delayMs / 1000} label="기다리는 시간 초" onValue={(value) => set({ delayMs: clamp(value * 1000, 0, 10000) })} />
      {word('복제', () => { change((now) => ({ ...now, feedbacks: [...now.feedbacks ?? [], { ...piece, id: nextPieceId(now.feedbacks ?? [], piece.kind) }] })); onPick({ kind: 'piece', index: pieces.length }) })}
      {word('빼기', () => { close(); change((now) => ({ ...now, feedbacks: now.feedbacks?.filter((_, at) => at !== index) })) })}
    </div>
    <div className="ss-pop-row" role="group" aria-label="붙는 때"><span className="cs-pop-text">붙는 때</span>
      {TRIGGERS.map((kind) => <span key={kind}>{word(triggerText({ kind }), () => set({ trigger: { kind } }), hung({ kind }))}</span>)}
      {events.map((event) => <span key={event.id}>{word(`◆ ${eventWord(event)}`, () => set({ trigger: { kind: 'motion', id: event.id } }), hung({ kind: 'motion', id: event.id }))}</span>)}</div>
    {piece.kind === 'effect' && <div className="ss-pop-row" role="group" aria-label="붙는 곳"><span className="cs-pop-text">붙는 곳</span>
      {(Object.keys(ATTACH_LABEL) as EffectAttach[]).map((attach) =>
        <span key={attach}>{word(ATTACH_LABEL[attach], () => set({ attach }), attach === piece.attach)}</span>)}</div>}
    {piece.kind === 'effect' && piece.attach === 'weapon' && !tip && <span className="cs-pop-text">{item ? (item.displayName ?? item.name) + '의 이 동작에는' : '이 동작에는'} 무기 끝 자료가 없어 공격자 자리에 붙습니다</span>}
    {piece.kind === 'effect' && !effect && <span className="cs-pop-text">이펙트 파일 없음</span>}
    {piece.kind === 'sound' && sounds}
    {onlyHit && <span className="cs-pop-text">앱에서는 맞는 순간 맞은 쪽 {FEEDBACK_LABEL[piece.kind]}만 보입니다</span>}
  </div>
}

/** A moment of the motion. Its cut is pulled on the timeline. */
export function EventPop({ skill, index, change, close, unavailable, addPiece }: {
  skill: SkillFile; index: number; change: Change; close: () => void; unavailable: (kind: FeedbackKind) => string | null; addPiece: (kind: FeedbackKind, trigger: FeedbackTrigger) => void
}) {
  const [codeNote, setCodeNote] = useState('')
  const events = skill.motionEvents ?? [], event = events[index]
  if (!event) return null
  const users = (skill.feedbacks ?? []).filter(({ trigger }) => trigger.kind === 'motion' && trigger.id === event.id).length
  const set = (next: (event: MotionEvent) => MotionEvent): void => change((now) => ({ ...now, motionEvents: now.motionEvents?.map((one, at) => at === index ? next(one) : one) }))
  const anchorTo = (anchor?: string): void => set(({ anchor: _old, ...rest }) => anchor ? { ...rest, anchor } : rest)
  const recode = (id: string): void => {
    const taken = events.some((one, at) => at !== index && one.id === id)
    setCodeNote(!EVENT_ID.test(id) ? `${id} · 영문 소문자로 시작하는 a-z·0-9·_ 이름이어야 합니다` : taken ? `${id} 이미 있음` : '')
    if (EVENT_ID.test(id) && !taken) set((one) => withEventName({ ...one, id }, eventWord(one)))
  }
  const anchors = Object.keys(skill.anchors ?? {})
  return <div className="ss-pop-column">
    <div className="ss-pop-row"><Words key={`name:${eventWord(event)}`} value={eventWord(event)} label="동작 사건 이름" most={EVENT_NAME_MAX} className="ss-desc" locked={false} onValue={(name) => set((one) => withEventName(one, name))} />
      {word(users ? `붙은 연출 ${users}개를 빼야 지울 수 있음` : '빼기', () => { close(); change((now) => ({ ...now, motionEvents: now.motionEvents?.filter((_, at) => at !== index) })) }, undefined, users > 0)}</div>
    <div className="ss-pop-row" role="group" aria-label="이 순간에 연출 붙이기"><span className="cs-pop-text">이 순간에 붙이기</span>
      {FEEDBACK_KINDS.map((kind) => <span key={kind}>{word(FEEDBACK_LABEL[kind], () => addPiece(kind, { kind: 'motion', id: event.id }), undefined, unavailable(kind) !== null)}</span>)}</div>
    {anchors.length > 0 && <div className="ss-pop-row" role="group" aria-label="일어나는 곳"><span className="cs-pop-text">일어나는 곳</span>
      {word('발밑', () => anchorTo(), !event.anchor)}{anchors.map((name) => <span key={name}>{word(name === 'ground' ? '바닥점' : name, () => anchorTo(name), event.anchor === name)}</span>)}</div>}
    <div className="ss-pop-row"><span className="cs-pop-text">게임 코드에서 부르는 이름</span><Words key={`code:${event.id}`} value={event.id} label="동작 사건 코드 이름" most={48} className="ss-desc" locked={users > 0} onValue={recode} />
      {codeNote && <span className="cs-pop-text" role="status">{codeNote}</span>}</div>
  </div>
}
