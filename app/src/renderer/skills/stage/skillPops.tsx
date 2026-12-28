import { useState, type ReactNode } from 'react'
import { damageForGroup } from '../../../shared/arenaCombat'
import { attackBoxes } from '../../../shared/play/combatPrimitives'
import { DEFAULT_COMBAT, type CombatSettings } from '../../../shared/play/types'
import { allowedAttach, ATTACH_LABEL, defaultAttach, effectLayers, effectNeedsContact, sheetLoops, type EffectAttach, type EffectFile, type SkillEffect, type SkillFile, type SkillSound, type SkillStaging } from '../../../shared/playAssets'
import { FEEDBACK_KINDS, FEEDBACK_LABEL, newFeedback, nextPieceId, replacedDefaults, RESULT_LABEL, type FeedbackKind, type FeedbackTrigger, type PreviewResult } from '../../../shared/skillFeedback'
import * as edit from '../../../shared/skillStage'
import type { FrameIntent, MotionView, PlayAssetList } from '../../../shared/types'
import type { WeaponItem } from '../../../shared/types'
import { weaponTip } from '../../../shared/weapon'
import { StageNumber } from '../../assets/character/pointer'
import { useSoundAudio } from '../../assets/sound/useSoundAudio'
import { CONTACT_TRIGGER } from '../SkillTrack'
import { effectSheetKey } from '../../gym/playDraw'
import { suggested } from './EffectCuts'
import { swingEffect, type Fight } from './skillFight'
import { PicturePop } from './PicturePop'
import { PictureSetPop } from './PictureSetPop'
import { editPiece, EventPop, PiecePop, soundOf } from './piecePops'

/** What can be pressed on the timeline. */
export type TimelinePick =
  | { kind: 'box'; id: string } | { kind: 'window'; key: edit.WindowKey } | { kind: 'hit' } | { kind: 'shake' } | { kind: 'cut'; frame: number }
  | { kind: 'effect'; index: number } | { kind: 'sound-ref'; index: number } | { kind: 'piece'; index: number } | { kind: 'event'; index: number }
  | { kind: 'add'; what: 'effect' | 'sound'; at: number | null } | { kind: 'set' } | { kind: 'guide' } | { kind: 'status' }

type Change = (next: (now: SkillFile) => SkillFile) => void
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, Math.round(value)))
export const setStaging = (skill: SkillFile, patch: Partial<SkillStaging>): SkillFile => ({ ...skill, staging: { ...skill.staging, ...patch } })
const without = <T,>(list: readonly T[], index: number): T[] => list.filter((_, at) => at !== index)
const word = (text: ReactNode, run: () => void, on?: boolean, disabled?: boolean): ReactNode => <button type="button" aria-pressed={on} disabled={disabled} onClick={run}>{text}</button>

export function EffectPop({ skill, index, plays, effects, motion, item, change, close, onOpen }: {
  skill: SkillFile; index: number; plays: PlayAssetList; effects: ReadonlyMap<string, EffectFile>; item?: WeaponItem | null; motion: MotionView | null; change: Change; close: () => void; onOpen: (id: string) => void
}) {
  const [picking, setPicking] = useState(false)
  const ref = skill.effects[index], effect = ref && effects.get(ref.effect)
  if (!ref) return null
  const set = (patch: Partial<SkillEffect>): void => change((now) => ({ ...now, effects: now.effects.map((one, at) => at === index ? { ...one, ...patch } : one) }))
  if (picking) return <PicturePop title="이펙트 바꾸기" plays={plays} none={false} value={ref.effect} onPick={(id) => {
    const next = id && effects.get(id)
    if (next) set({ effect: next.id, peak: undefined, attach: allowedAttach(next.style).includes(ref.attach) ? ref.attach : defaultAttach(next.style) })
    setPicking(false)
  }} />
  const onContact = effectNeedsContact(skill, ref)
  const cut = ref.at === 'hit' ? skill.hitFrame : ref.frame
  const toggleContact = () => {
    if (onContact && ref.at === 'hit') return set({ at: 'frame', frame: skill.hitFrame, when: 'always' })
    if (!onContact && cut === skill.hitFrame) return set(edit.atHit(ref))
    set(onContact ? { when: 'always' } : { when: 'hit', delayMs: undefined })
  }
  const tip = motion && weaponTip(motion.partRig, motion.sheet.frameCount - 1, item, motion.hand)
  return <div className="ss-pop-column">
    <div className="ss-pop-row">
      {word('바꾸기', () => setPicking(true))}
      {ref.at !== 'start' && word('맞았을 때만', toggleContact, onContact, ref.at === 'frame' && ref.frame < skill.hitFrame && !onContact)}
      {effect && effectLayers(effect).some(({ style }) => style === 'sheet') && word('왼쪽을 볼 때 뒤집기', () => set({ flip: !ref.flip }), ref.flip)}
      {(ref.offsetX !== 0 || ref.offsetY !== 0) && word('제자리로', () => set({ offsetX: 0, offsetY: 0 }))}
      <StageNumber text={`크기 ${ref.scale}배`} value={ref.scale} label="이펙트 크기" onValue={(scale) => set({ scale: Math.max(0.25, Math.min(4, scale)) })} />
      {(['offsetX', 'offsetY'] as const).map((key) => <StageNumber key={key} text={`${key === 'offsetX' ? '옆으로' : '위아래'} ${ref[key]}px`} value={ref[key]} label={key === 'offsetX' ? '이펙트 옆으로 px' : '이펙트 위아래 px'} onValue={(value) => set({ [key]: clamp(value, -edit.EFFECT_OFFSET, edit.EFFECT_OFFSET) })} />)}
      {effect && word('원본 보기', () => { close(); onOpen(ref.effect) })}
      {word('빼기', () => { close(); change((now) => ({ ...now, effects: without(now.effects, index) })) })}
    </div>
    {(ref.at !== 'start' || !!ref.delayMs) && <span className="cs-pop-text">{onContact && ref.at === 'hit'
      ? '맞거나 막힐 때마다 재생' : `${ref.at === 'start' ? 1 : cut + 1}번 컷에서 시작${onContact ? ' · 맞거나 막혔을 때만' : ''}`}{ref.delayMs ? ` · ${ref.delayMs}ms 늦춤` : ''}</span>}
    {effect?.style !== 'trail' && <div className="ss-pop-row" role="group" aria-label="붙는 곳"><span className="cs-pop-text">붙는 곳</span>
      {(Object.keys(ATTACH_LABEL) as EffectAttach[]).filter((attach) => attach === ref.attach || !effect || allowedAttach(effect.style).includes(attach)).map((attach) =>
        <span key={attach}>{word(ATTACH_LABEL[attach], () => set(attach === 'contact' ? edit.atHit({ ...ref, attach }) : { attach }), attach === ref.attach)}</span>)}
      {ref.attach === 'weapon' && item && tip && <span>{item.displayName ?? item.name}</span>}</div>}
    {ref.attach === 'weapon' && !tip && <span className="cs-pop-text">{item ? (item.displayName ?? item.name) + '의 이 동작에는' : '이 동작에는'} 무기 끝 자료가 없어 공격자 자리에 붙습니다</span>}
    {!effect && <span className="cs-pop-text">이펙트 파일 없음</span>}
  </div>
}

/** What a hit does to both, besides damage. */
export function HitPop({ skill, change, children }: { skill: SkillFile; change: Change; children?: ReactNode }) {
  const { staging } = skill, combat = skill.combat ?? DEFAULT_COMBAT
  const number = (text: string, value: number, label: string, set: (value: number) => SkillFile): ReactNode => <StageNumber text={text} value={value} label={label} onValue={(next) => change(() => set(next))} />
  const seconds = (label: string, ms: number, most: number, set: (ms: number) => SkillFile): ReactNode => number(`${label} ${ms / 1000}초`, ms / 1000, `${label} 초`, (next) => set(clamp(next * 1000, 0, most)))
  const sides: readonly [CombatSettings['hitstopTarget'], string][] = [['both', '둘 다 멈칫'], ['attacker', '때린 쪽만'], ['target', '맞은 쪽만']]
  return <div className="ss-pop-column">
    <div className="ss-pop-row">
      {seconds('멈칫', staging.hitstop, 200, (hitstop) => setStaging(skill, { hitstop }))}
      {sides.map(([side, text]) => <span key={side}>{word(text, () => change((now) => edit.setCombat(now, { hitstopTarget: side })), combat.hitstopTarget === side)}</span>)}
      {seconds('못 움직임', combat.stunMs, 3000, (stunMs) => edit.setCombat(skill, { stunMs }))}
    </div>
    <div className="ss-pop-row">
      {word('치는 동안 서 있기', () => change((now) => edit.setCombat(now, { stand: now.combat?.stand ? undefined : true })), !!combat.stand)}
      <span title="맞는 그림이 없을 때 멈칫하는 동안만 떱니다">맞은 쪽 떨림</span>
      {([undefined, 1, 2] as const).map((tremor) => <span key={tremor ?? 0}>{word(tremor ? `${tremor}px` : '없음', () => change((now) => edit.setCombat(now, { tremor })), combat.tremor === tremor)}</span>)}
    </div>
    <div className="ss-pop-row">
      {seconds('번쩍임', staging.flash, 240, (flash) => setStaging(skill, { flash }))}
      {number(`세기 ${combat.flashStrength}%`, combat.flashStrength, '번쩍임 세기 %', (value) => edit.setCombat(skill, { flashStrength: clamp(value, 0, 100) }))}
      <input type="color" className="tr-color" aria-label="번쩍임 색" value={combat.flashColor} onChange={(event) => { const flashColor = event.target.value; change((now) => edit.setCombat(now, { flashColor })) }} />
      {number(`화면 번쩍임 ${staging.screenFlash}%`, staging.screenFlash, '화면 번쩍임 %', (value) => setStaging(skill, { screenFlash: clamp(value, 0, 80) }))}
      {staging.shake === 0 && word('화면 흔들기', () => change((now) => setStaging(now, { shake: 2, shakeMs: now.staging.shakeMs || 160 })))}
    </div>
    {children}
  </div>
}

export interface PopContext {
  fight: Fight; sheets: ReadonlyMap<string, ImageBitmap>; seek: (clock: number) => void
  skill: SkillFile; change: Change; close: () => void; result: PreviewResult
  durations: readonly number[]; hitAt: number | null
  plays: PlayAssetList; effects: ReadonlyMap<string, EffectFile>; gameId: string
  onPick: (pick: TimelinePick | null) => void
  /** What each cut does, as written with the motion. */
  notes: readonly FrameIntent[] | undefined
  item?: WeaponItem | null; motion: MotionView | null
  onNewEvent: (frame: number) => void; onGround: (frame: number) => void
  onOpenEffect: (id: string) => void; onOpenSound?: (id: string) => void
}

const WINDOW_SAID: Record<edit.WindowKey, string> = { warn: '맞는 자리를 미리 보입니다', safe: '이 동안 다치지도 밀리지도 않습니다', guard: '이 동안 앞에서 온 공격을 막습니다', trail: '이 동안 지나온 모습이 남습니다' }

export function TimelinePop({ what, context }: { what: TimelinePick; context: PopContext }) {
  const { skill, change, close, result, durations, hitAt, plays, effects, onPick, notes } = context
  const pieces = skill.feedbacks ?? []
  const sounds = (plays.sounds ?? []).filter(({ sound, problem }) => sound && !problem)
  const drop = (run: (now: SkillFile) => SkillFile): ReactNode => word('빼기', () => { close(); change(run) })
  const unavailable = (kind: FeedbackKind): string | null => kind === 'effect' && !effects.size ? '이펙트 없음' : kind === 'sound' && !sounds.length ? '소리 없음' : null
  const addPiece = (kind: FeedbackKind, trigger: FeedbackTrigger): void => {
    const { hitstop, shake, shakeMs, flash } = skill.staging
    const made = newFeedback(kind, nextPieceId(pieces, kind), trigger, { effect: [...effects.keys()][0], sound: sounds[0]?.id, hitstop, shake, shakeMs, flash, flashColor: (skill.combat ?? DEFAULT_COMBAT).flashColor })
    change((now) => ({ ...now, feedbacks: [...now.feedbacks ?? [], made] }))
    onPick({ kind: 'piece', index: pieces.length })
  }
  switch (what.kind) {
    case 'window': return <><span className="cs-pop-text">{WINDOW_SAID[what.key]}</span>{drop((now) => edit.setWindow(now, what.key, null))}</>
    case 'shake': return <><StageNumber text={`세기 ${skill.staging.shake}px`} value={skill.staging.shake} label="흔들림 세기 px" onValue={(shake) => change((now) => setStaging(now, { shake: clamp(shake, 0, 12) }))} />
      <StageNumber text={`${skill.staging.shakeMs / 1000}초`} value={skill.staging.shakeMs / 1000} label="흔들리는 시간 초" onValue={(value) => change((now) => setStaging(now, { shakeMs: clamp(value * 1000, 0, 400) }))} />
      {drop((now) => setStaging(now, { shake: 0 }))}</>
    case 'cut': return <>
      {notes?.[what.frame] && <span className="cs-pop-text">{notes[what.frame].intent}{notes[what.frame].next && ` · 다음: ${notes[what.frame].next}`}</span>}
      {what.frame >= skill.activeStart && what.frame <= skill.activeEnd && word('대표 컷으로', () => { close(); change((now) => ({ ...now, ...edit.hitFramePatch(now, what.frame) })) }, skill.hitFrame === what.frame)}
      {word('동작 사건 더하기', () => { close(); context.onNewEvent(what.frame) })}
      {word('바닥점', () => { close(); context.onGround(what.frame) })}</>
    case 'hit': {
      const groups = [...new Set(attackBoxes(skill).map(({ group }) => group))], replaced = [...replacedDefaults(pieces, result)]
      return <HitPop skill={skill} change={change}>
        {groups.length > 1 && <div className="ss-pop-row">{groups.map((group, index) => <StageNumber key={group} text={`${index + 1}번째 공격 피해 ${damageForGroup(skill, group)}`} value={damageForGroup(skill, group)} label={`${index + 1}번째 공격 피해`} onValue={(damage) => change((now) => edit.setDamage(now, group, damage))} />)}</div>}
        {replaced.length > 0 && <span className="cs-pop-text">{replaced.map((role) => role === 'sound' ? '소리' : FEEDBACK_LABEL[role]).join(', ')}은 아래에 붙인 것이 대신합니다</span>}
        <div className="ss-pop-row"><span className="cs-pop-text">{RESULT_LABEL[result]}에 더 붙이기</span>
          {FEEDBACK_KINDS.map((kind) => <span key={kind}>{word(FEEDBACK_LABEL[kind], () => addPiece(kind, CONTACT_TRIGGER[result]), undefined, unavailable(kind) !== null)}</span>)}</div>
      </HitPop>
    }
    case 'add': {
      if (what.what === 'effect') return <AddEffect key={what.at} context={context} at={what.at} />
      return <SoundList gameId={context.gameId} sounds={sounds} onPick={(sound) => {
        close()
        const made: SkillSound = { sound, at: 'hit', frame: skill.hitFrame, when: 'hit', volume: 100 }
        change((now) => (now.sounds?.length ?? 0) >= 16 ? now : ({ ...now, sounds: [...now.sounds ?? [], what.at === null ? made : edit.moveCue(made, what.at, durations, hitAt, now.hitFrame)] }))
      }} />
    }
    case 'sound-ref': {
      const ref = skill.sounds?.[what.index]
      if (!ref) return null
      const set = (patch: Partial<SkillSound>): void => change((now) => ({ ...now, sounds: now.sounds?.map((one, at) => at === what.index ? { ...one, ...patch } : one) }))
      return <div className="ss-pop-column"><div className="ss-pop-row">
        {ref.at !== 'start' && word('맞았을 때만', () => set({ when: ref.when === 'hit' ? 'always' : 'hit' }), ref.when === 'hit')}
        <StageNumber text={`소리 크기 ${ref.volume}`} value={ref.volume} label="소리 크기" onValue={(volume) => set({ volume: clamp(volume, 0, 100) })} />
        {context.onOpenSound && sounds.some(({ id }) => id === ref.sound) && word('소리 보기', () => { close(); context.onOpenSound?.(ref.sound) })}
        {drop((now) => ({ ...now, sounds: without(now.sounds ?? [], what.index) }))}</div>
        <SoundList gameId={context.gameId} sounds={sounds} value={ref.sound} onPick={(sound) => set({ sound })} /></div>
    }
    case 'piece': return <PiecePop skill={skill} index={what.index} change={change} close={close} plays={plays} effects={effects} motion={context.motion} item={context.item}
      sounds={<SoundList gameId={context.gameId} sounds={sounds} value={soundOf(pieces[what.index])} onPick={(sound) => change((now) => editPiece(now, what.index, { sound }))} />} onPick={onPick} />
    case 'event': return <EventPop skill={skill} index={what.index} change={change} close={close} unavailable={unavailable} addPiece={addPiece} />
    case 'set': return <PictureSetPop skill={skill} plays={plays} effects={effects} onPut={(next) => { close(); change(() => next) }} />
    default: return null
  }
}

function AddEffect({ context, at }: { context: PopContext; at: number | null }) {
  const { skill, effects, plays, durations, hitAt, close, change, seek, sheets, fight } = context
  const [picked, pick] = useState<string>()
  const effect = picked && effects.get(picked)
  const add = (ref: SkillEffect) => {
    close()
    change(now => now.effects.length >= 16 ? now : { ...now, effects: [...now.effects, ref] })
    seek(hitAt ?? edit.cutStarts(durations)[skill.hitFrame])
  }
  if (!effect) return <PicturePop title="붙일 이펙트" plays={plays} none={false} onPick={pick} />
  const hit: SkillEffect = { effect: effect.id, at: 'hit', frame: skill.hitFrame, when: 'hit', attach: defaultAttach(effect.style), offsetX: 0, offsetY: 0, scale: 1, flip: false }
  const start: SkillEffect = { ...hit, at: 'start', when: 'always' }
  const trail = effect.style === 'trail'
  const swing = () => {
    const layers = effectLayers(effect).filter(one => !one.hidden)
    const layer = layers[0]
    const sheet = layers.length === 1 && layer.style === 'sheet' && !sheetLoops(layer.sheet, layer.lasts) ? layer.sheet : null
    const image = sheet && sheets.get(effectSheetKey(effect.id, sheet.file))
    add(swingEffect(skill, effect, fight, durations.length, sheet && image ? suggested(image, sheet) : null))
  }
  return <div className="ss-pop-column">
    <span className="cs-pop-text">{effect.name} · 언제 보일까요?</span>
    <div className="ss-pop-row">
      {attackBoxes(skill).length > 0 && word('휘두를 때', swing)}
      {word('맞았을 때', () => add(hit))}
      {at !== null && word('놓은 시점', () => add(edit.moveEffect(trail ? start : hit, at, durations, hitAt, skill.hitFrame)))}
      {trail && word('동작 시작', () => add(start))}
      {word('다시 고르기', () => pick(undefined))}
    </div>
  </div>
}

/** The list reads its own sounds while it is open: the stage only has the ones the skill already plays. */
function SoundList({ gameId, sounds, value, onPick }: { gameId: string; sounds: NonNullable<PlayAssetList['sounds']>; value?: string; onPick: (id: string) => void }) {
  const audio = useSoundAudio(gameId, sounds.map(({ id }) => id))
  if (!sounds.length) return <span className="cs-pop-text">게임에 소리가 없습니다. 「에셋」의 소리에서 가져오세요</span>
  return <div className="ss-sounds" role="group" aria-label="소리 고르기">{sounds.map(({ id, sound }) => <span key={id}><button type="button" aria-label="들어 보기" disabled={!audio.items.get(id)?.buffer} onClick={() => { audio.stop(); audio.unlock(); audio.play(id, 100, 1, false) }}>▶</button><button type="button" aria-pressed={id === value} onClick={() => onPick(id)}>{sound?.name}</button></span>)}</div>
}
