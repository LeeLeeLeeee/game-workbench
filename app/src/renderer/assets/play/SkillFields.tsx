import { AIXEL_SET_PHASES } from '../../../shared/aixelImport'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { RequestMotion } from '../AssetsTab'
import type { CharacterRow, CharacterView, MotionView, PlayAssetList, EffectEntry } from '../../../shared/types'
import {
  allowedAttach, AT_LABEL, ATTACH_LABEL, defaultAttach, effectLayers, STAGING_SPECS, STYLE_LABEL, WHEN_LABEL,
  type EffectAt, type EffectAttach, type EffectFile, type EffectWhen, type SkillEffect, type SkillFile, type SkillSound
} from '../../../shared/playAssets'
import { Button } from '../../ui'
import { NumberInput } from '../../gym/NumberInput'
import { weaponTip } from '../../../shared/weapon'
import { useFocusTarget, type FocusTarget } from '../../skills/focusTarget'
import { deliveryOf, type Delivery } from '../../../shared/arena'
import { DEFAULT_COMBAT, type CombatSettings, type CombatView } from '../../../shared/combat'
import { withDelivery } from '../../../shared/playAssets'
import { EffectThumb } from './EffectThumb'

// A skill's fields in 스킬 한 장's 모든 값 (Skill-Values.dc.html): one group each, opened in place in the side panel.

/** What the fields' captions said, now in the screen's "?" help. */
export const SKILL_FIELD_HELP: readonly string[] = [
  '발동 전은 준비, 발동 뒤는 회복입니다. 컷마다 동작에 저장한 시간을 씁니다.',
  'Godot에서 맞는지 검사할 때 이 스킬의 피해량, 재사용 시간, 공격 영역을 씁니다.',
  '타격 정지, 번쩍임, 밀림은 피격자에게, 흔들림과 화면 번쩍임은 화면 전체에 걸립니다.',
  '이펙트는 복사하지 않고 연결만 합니다. 붙인 이펙트의 시점, 위치, 크기는 이 스킬에서만 쓰이고 이펙트 자체는 바뀌지 않습니다.',
  '붙인 소리는 게임과 연결한 스킬을 게임에서 쓸 때도 함께 납니다. 새로 가져온 소리가 들리지 않으면 Godot 에디터로 게임을 한 번 열어 가져오기를 마치세요.'
]

const SCALES = [0.5, 1, 1.5, 2, 3]

type Patch = (patch: Partial<SkillFile>) => void

const DELIVERY_OPTIONS = { melee: '직접 때림', dash: '돌진해서 때림', projectile: '날려서 맞힘', area: '바닥에 깔림' }

export function DeliverySelect({ value, onChange }: { value: Delivery['kind'] | ''; onChange: (kind: Delivery['kind']) => void }) {
  return <label className="xp-field"><span className="fx-lbl">공격 방식</span><select className="input" aria-label="스킬 공격 방식" value={value} onChange={(event) => onChange(event.target.value as Delivery['kind'])}>
    <option value="" disabled>공격 방식 고르기</option>
    {Object.entries(DELIVERY_OPTIONS).map(([kind, label]) => <option value={kind} key={kind}>{label}</option>)}
  </select></label>
}

export function SkillDeliveryFields({ combat, onChange }: { combat: CombatSettings; onChange: (combat: CombatSettings) => void }) {
  const delivery = combat.delivery
  const radius = delivery?.kind === 'projectile' || delivery?.kind === 'area'
    ? <label className="xp-field"><span className="fx-lbl">판정 반경 (px)</span>
      <NumberInput value={delivery.radius} min={1} max={120} label="판정 반경 (px)"
        onCommit={(radius) => onChange({ ...combat, delivery: { ...delivery, radius } })} /></label>
    : null
  switch (delivery?.kind) {
    case 'projectile':
      return <>
        <label className="xp-field"><span className="fx-lbl">투사체 속도 (px/s)</span>
          <NumberInput value={delivery.speed} min={10} max={600} label="투사체 속도 (px/s)"
            onCommit={(speed) => onChange({ ...combat, delivery: { ...delivery, speed } })} /></label>
        {radius}
        <label className="fx-check"><input type="checkbox" checked={delivery.pierce}
          onChange={(event) => onChange({ ...combat, delivery: { ...delivery, pierce: event.target.checked } })} />투사체 관통</label>
      </>
    case 'area':
      return <>
        {radius}
        <label className="xp-field"><span className="fx-lbl">범위 유지 시간 (ms)</span>
          <NumberInput value={delivery.lifetimeMs} min={40} max={6000} label="범위 유지 시간 (ms)"
            onCommit={(lifetimeMs) => onChange({ ...combat, delivery: { ...delivery, lifetimeMs } })} /></label>
      </>
    case 'dash':
      return <label className="xp-field"><span className="fx-lbl">돌진 거리 (px)</span>
        <NumberInput value={combat.dashDistance} min={1} max={256} label="돌진 거리 (px)"
          onCommit={(dashDistance) => onChange({ ...combat, dashDistance })} /></label>
    default:
      return null
  }
}

/** 애니 N options of the attacker's motion (with its frame intent when known). */
function frameOptions(count: number | null, motion: MotionView | null) {
  return Array.from({ length: count ?? 1 }, (_, index) =>
    <option key={index} value={index}>프레임 {index + 1}{motion?.frameIntents?.[index]?.intent ? ` · ${motion.frameIntents[index].intent}` : ''}</option>)
}

/** 기본: 이름 · 설명 · 캐릭터 · 동작 · 공격 방식. */
export function SkillBasicFields({ draft, set, characters, aView, aMotion, pickMotion, view = 'side', onWay, onRequestMotion, gameNames }: {
  draft: SkillFile; set: Patch; characters: CharacterRow[]; aView: CharacterView | null | undefined; aMotion: MotionView | null
  pickMotion: (character: string, view: CharacterView | null | undefined, motion: string) => void
  onRequestMotion?: RequestMotion
  gameNames?: ReactNode
  /** The game's combat view: a top view's first attack box sits at the feet (W8-H0). */
  view?: CombatView
  /** Changes the way of attacking for the sheet, which keeps the attack boxes a projectile drops (W8-H1 close check P1-2). */
  onWay?: (kind: Delivery['kind']) => void
}) {
  const delivery = deliveryOf(draft)
  const legacyMulti = draft.version === 1 && (delivery?.kind === 'area' || delivery?.kind === 'projectile') && delivery.maxHits > 1
  return <>
    <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="스킬 이름" maxLength={40} value={draft.name} onChange={(event) => set({ name: event.target.value })} /></label>
    <label className="xp-field"><span className="fx-lbl">설명</span><textarea className="input" rows={2} aria-label="스킬 설명" maxLength={300} value={draft.description} onChange={(event) => set({ description: event.target.value })} /></label>
    {gameNames}
    <label className="xp-field"><span className="fx-lbl">캐릭터</span><select className="input" aria-label="스킬 캐릭터" value={draft.character} onChange={(event) => pickMotion(event.target.value, null, draft.motion)}>
      {!characters.some((row) => row.name === draft.character) && <option value={draft.character}>{draft.character} (없음)</option>}
      {characters.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}</select></label>
    <label className="xp-field"><span className="fx-lbl">동작</span><select className="input" aria-label="스킬 동작" value={draft.motion} disabled={!aView} onChange={(event) => pickMotion(draft.character, aView, event.target.value)}>
      {aView && !aMotion && <option value={draft.motion}>{draft.motion} (없음)</option>}
      {aMotion?.of === draft.motion && <option value={draft.motion}>{draft.motion} · {aMotion.sheet.frameCount}컷</option>}
      {aView?.motions.map((m) => <option key={m.name} value={m.name}>{m.name} · {m.sheet.frameCount}컷</option>)}</select></label>
    {aView && !aMotion && draft.motion && onRequestMotion && <Button variant="text" onClick={() => onRequestMotion(aView.name, draft.motion)}>{draft.motion} 동작 만드는 곳 보기</Button>}
    {legacyMulti ? <p className="caption">기존 반복 타격은 v2 편집에서 옮길 수 없습니다.</p> :
      <DeliverySelect value={draft.version === 2 ? delivery?.kind ?? '' : ''} onChange={(kind) => onWay ? onWay(kind) : set(withDelivery(draft, kind, view))} />}
    {draft.version === 2 && draft.combat && <SkillDeliveryFields key={delivery?.kind} combat={draft.combat} onChange={(combat) => set({ combat })} />}
  </>
}

const SET_PHASE_LABELS = { cast: '시전', travel: '날아가는 그림', hit: '맞음', end: '사라지는 그림' }
const SKILL_PICTURES = [
  { key: 'bodyEffect', label: SET_PHASE_LABELS.travel, empty: '없음 · 점으로 표시' },
  { key: 'endEffect', label: SET_PHASE_LABELS.end, empty: '없음' }
] as const

export function SkillBundleFields({ draft, set, plays, effects }: {
  draft: SkillFile; set: Patch; plays: PlayAssetList; effects: ReadonlyMap<string, EffectFile>
}) {
  const [selected, select] = useState('')
  const [attached, setAttached] = useState('')
  const sets = plays.effectSets
  if (!sets?.length || draft.version !== 2) return null
  const bundle = sets.find(({ id }) => id === selected)
  const phases = bundle?.phases
  const combat = draft.combat
  const delivery = combat?.delivery
  const projectile = delivery?.kind === 'projectile' ? delivery : null
  const oldFeedbacks = draft.feedbacks ?? []
  const replace = {
    cast: Boolean(phases?.cast && (draft.effects.some(ref => ref.at === 'start') ||
      oldFeedbacks.some(ref => ref.kind === 'effect' && ref.trigger.kind === 'cast'))),
    hit: Boolean(phases?.hit && (draft.effects.some(ref => ref.at === 'hit') ||
      oldFeedbacks.some(ref => ref.kind === 'effect' && ref.trigger.kind === 'hit'))),
    travel: Boolean(phases?.travel && projectile?.bodyEffect),
    end: Boolean(phases?.end && delivery?.endEffect)
  }
  const changed = AIXEL_SET_PHASES.filter(phase => phases?.[phase])
  const overwritten = changed.filter(phase => replace[phase]).map(phase => SET_PHASE_LABELS[phase])
  const remaining = draft.effects.filter(ref => !(phases?.cast && ref.at === 'start') && !(phases?.hit && ref.at === 'hit'))
  const problem = phases?.travel && !projectile ? '공격 방식을 「날려서 맞힘」으로 정하면 붙일 수 있습니다.'
    : phases?.end && !delivery ? '공격 방식을 정하면 붙일 수 있습니다.'
      : changed.some(phase => !effects.has(phases?.[phase] ?? '')) ? '묶음에 이펙트 없음'
      : remaining.length + Number(Boolean(phases?.cast)) + Number(Boolean(phases?.hit)) > 16 ? '스킬에 이펙트를 16개까지 붙일 수 있습니다.' : null

  const attach = (): void => {
    if (!bundle || !phases || problem) return
    const refs = [...remaining]
    for (const phase of ['cast', 'hit'] as const) {
      const id = phases[phase]
      const effect = id ? effects.get(id) : undefined
      if (!effect) continue
      const point = phase === 'cast' ? 'attacker' : 'contact'
      const layers = effectLayers(effect)
      const attach = layers.every(layer => allowedAttach(layer.style).includes(layer.attach ?? point)) ? point : defaultAttach(effect.style)
      refs.push({ effect: effect.id, at: phase === 'cast' ? 'start' : 'hit', when: phase === 'cast' ? 'always' : 'hit',
        frame: draft.hitFrame, attach, scale: 1, flip: true, offsetX: 0, offsetY: 0 })
    }
    const feedbacks = draft.feedbacks?.filter(ref => ref.kind !== 'effect' ||
      !(phases.cast && ref.trigger.kind === 'cast') && !(phases.hit && ref.trigger.kind === 'hit'))
    set({ effects: refs, ...(feedbacks && { feedbacks }),
      ...(combat && delivery && (phases.travel || phases.end) && { combat: { ...combat, delivery: {
        ...delivery, ...(phases.travel && { bodyEffect: phases.travel }), ...(phases.end && { endEffect: phases.end })
      } } }) })
    setAttached(bundle.name)
  }

  return <section className="sk-group-body" aria-label="스킬 그림 묶음">
    <label className="xp-field"><span className="fx-lbl">스킬 그림 묶음</span>
      <select className="input" aria-label="붙일 스킬 그림 묶음" value={selected} onChange={event => { select(event.target.value); setAttached('') }}>
        <option value="">묶음 고르기</option>
        {/* A set with a travel picture needs 「날려서 맞힘」: said in its name before it is picked, not hidden. */}
        {sets.map(({ id, name, phases: own }) => <option key={id} value={id}>{name}{own?.travel && !projectile ? ' · 날려서 맞힘 필요' : ''}</option>)}
      </select>
    </label>
    {changed.length > 0 && <p className="caption">붙이는 칸 · {changed.map(phase => SET_PHASE_LABELS[phase]).join(', ')}</p>}
    {overwritten.length > 0 && !attached && !problem && <p className="caption" role="status">기존 그림을 덮어씁니다 · {overwritten.join(', ')}</p>}
    {problem && <p className="caption" role="status">{problem}</p>}
    {attached && <p className="caption" role="status">{attached} 묶음을 붙였습니다.</p>}
    <Button onClick={attach} disabled={!changed.length || Boolean(problem) || Boolean(attached)}>묶음 붙이기</Button>
  </section>
}

/** 발동: 발동 구간 · 맞는 컷 · 날아가는 그림. */
export function SkillTimingFields({ draft, set, aMotion, frameCount, effects = [] }: {
  draft: SkillFile; set: Patch; aMotion: MotionView | null; frameCount: number | null
  /** E5: 날아가는 그림로 고를 수 있는 이펙트(id·이름). */
  effects?: { id: string; name: string }[]
}) {
  const options = (count: number | null) => frameOptions(count, aMotion)
  const delivery = draft.combat?.delivery
  const setEdge = (key: 'activeStart' | 'activeEnd', value: number): void => {
    set({ [key]: value, hitboxes: draft.hitboxes?.map((entry) => ({
      ...entry, ...(key === 'activeStart' && entry.from === draft.activeStart ? { from: value } : {}),
      ...(key === 'activeEnd' && entry.to === draft.activeEnd ? { to: value } : {})
    })) })
  }
  return <>
    <div className="pa-phases">
      <label className="xp-field"><span className="fx-lbl">발동 시작</span><select className="input" aria-label="발동 시작" value={draft.activeStart} onChange={(event) => setEdge('activeStart', Number(event.target.value))}>{options(frameCount)}</select></label>
      <label className="xp-field"><span className="fx-lbl">맞는 컷</span><select className="input" aria-label="스킬 맞는 컷" value={draft.hitFrame} onChange={(event) => set({ hitFrame: Number(event.target.value) })}>{options(frameCount)}</select></label>
      <label className="xp-field"><span className="fx-lbl">발동 끝</span><select className="input" aria-label="발동 끝" value={draft.activeEnd} onChange={(event) => setEdge('activeEnd', Number(event.target.value))}>{options(frameCount)}</select></label>
    </div>
    {draft.version === 2 && delivery &&
      SKILL_PICTURES.map(({ key, label, empty }) => {
        if (key === 'bodyEffect' && delivery.kind !== 'projectile') return null
        const effect = key === 'bodyEffect' ? (delivery.kind === 'projectile' ? delivery.bodyEffect : undefined) : delivery.endEffect
        return <label className="xp-field" key={key}><span className="fx-lbl">{label}</span>
          <select className="input" aria-label={label} value={effect ?? ''} onChange={(event) =>
            set({ combat: { ...(draft.combat ?? DEFAULT_COMBAT), delivery: { ...delivery, [key]: event.target.value || undefined } } })}>
            <option value="">{empty}</option>
            {effect && !effects.some((item) => item.id === effect) && <option value={effect}>{effect} (없음)</option>}
            {effects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      })}
  </>
}

/** 피해와 재사용: 피해량 · 재사용 시간 · 공격 영역. */
export function SkillDamageFields({ draft, set }: { draft: SkillFile; set: Patch }) {
  const delivery = deliveryOf(draft)
  return <>
    <div className="pa-trio">
      <label className="xp-field"><span className="fx-lbl">피해량</span><NumberInput value={draft.damage} min={0} max={9999} label="피해량" onCommit={(value) => set({ damage: value })} /></label>
      <label className="xp-field"><span className="fx-lbl">재사용 시간 (ms)</span><NumberInput value={draft.cooldownMs} min={0} max={60000} label="재사용 시간 (ms)" onCommit={(value) => set({ cooldownMs: value })} /></label>
    </div>
    {delivery?.kind !== 'area' && delivery?.kind !== 'projectile' && <fieldset className="pa-box"><legend className="fx-lbl">공격 영역 (px · 발밑 가운데 기준)</legend>
      <div className="pa-quad">
        {(['x', 'y', 'width', 'height'] as const).map((key) => <label key={key} className="xp-field"><span className="fx-lbl">{key === 'x' ? 'x' : key === 'y' ? 'y' : key === 'width' ? '폭' : '높이'}</span>
          <NumberInput value={draft.hitbox[key]} min={key === 'width' || key === 'height' ? 1 : -256} max={256} label={`공격 영역 ${key}`} onCommit={(value) => {
            const hitbox = { ...draft.hitbox, [key]: value }
            set({ hitbox, hitboxes: draft.hitboxes?.map((entry, index) => index === 0 ? { ...entry, box: hitbox } : entry) })
          }} /></label>)}
      </div></fieldset>}
  </>
}

/** 이펙트 참조: which effects, when, where; each a placement inside this skill (the effect file is not changed). */
export function SkillEffectFields({ draft, set, plays, effects, aMotion, frameCount, onOpenEffect, focus }: {
  draft: SkillFile; set: Patch; plays: PlayAssetList; effects: ReadonlyMap<string, EffectFile>; aMotion: MotionView | null; frameCount: number | null
  onOpenEffect: (id: string) => void
  /** A timeline lane asked for one of these placements: it opens and takes the focus. */
  focus?: FocusTarget | null
}) {
  return <EffectList refs={draft.effects} onChange={(refs) => set({ effects: refs })} hitFrame={draft.hitFrame}
    plays={plays} effects={effects} aMotion={aMotion} frameCount={frameCount} onOpenEffect={onOpenEffect} focus={focus} />
}

interface EffectListProps {
  refs: SkillEffect[]
  onChange: (refs: SkillEffect[]) => void
  hitFrame: number
  plays: PlayAssetList
  effects: ReadonlyMap<string, EffectFile>
  aMotion: MotionView | null
  frameCount: number | null
  onOpenEffect: (id: string) => void
}

export function EffectListFields(props: EffectListProps) {
  return <EffectList {...props} />
}

function EffectList({ refs, onChange, hitFrame, plays, effects, aMotion, frameCount, onOpenEffect, focus }: EffectListProps & { focus?: FocusTarget | null }) {
  const [picked, setPicked] = useState(0)
  const heads = useRef(new Map<number, HTMLButtonElement>())
  const asked = focus?.field.kind === 'effect' ? focus.field.index : null
  useEffect(() => { if (asked !== null) setPicked(asked) }, [focus?.nonce])
  useFocusTarget(focus, (field) => field.kind === 'effect', () => asked === null ? null : heads.current.get(asked))
  const [adding, setAdding] = useState('')
  const preview = plays.effects.find((entry) => entry.id === adding)
  const setItem = (index: number, patch: Partial<SkillEffect>): void => onChange(refs.map((item, i) => i === index ? { ...item, ...patch } : item))
  const options = (count: number | null) => frameOptions(count, aMotion)
  return <>
        <section className="fx-panel" aria-label="이펙트 참조">
          <div className="fx-panel-head"><h2 className="h-card">이펙트 추가 및 편집</h2></div>
          <div className="pa-effect-picker">
          <div className="pa-row"><select className="input" aria-label="추가할 이펙트" value={adding} onChange={(event) => setAdding(event.target.value)}>
            <option value="">이펙트 고르기</option>{plays.effects.filter((item) => item.effect).map((item) => <option key={item.id} value={item.id}>{item.effect?.name} · {item.effect ? STYLE_LABEL[item.effect.style] : ''}</option>)}</select>
            <Button disabled={!adding || refs.length >= 16} onClick={() => {
              const effect = effects.get(adding)
              if (!effect) return
              const trail = effect.style === 'trail'
              onChange([...refs, { effect: adding, at: trail ? 'start' : 'hit', frame: hitFrame, when: trail ? 'always' : 'hit', attach: defaultAttach(effect.style), offsetX: 0, offsetY: 0, scale: 1, flip: false }])
              setPicked(refs.length)
              setAdding('')
            }}>이펙트 붙이기</Button></div>
          <div className="pa-effect-picker-preview" role="group" aria-label="고른 이펙트 미리 보기" aria-hidden={!preview?.effect || undefined}>
            {preview?.effect && <EffectThumb effect={preview.effect} sheet={preview.sheetImage} layerImages={preview.layerImages} size={58} animate />}
          </div>
          </div>
          <ol className="pa-refs">{refs.map((item, index) => {
            const effect = effects.get(item.effect)
            const picture = plays.effects.find((entry) => entry.id === item.effect)
            const open = picked === index
            return <li key={index} className={`pa-ref${open ? ' open' : ''}`}>
              <button ref={(el) => { if (el) heads.current.set(index, el); else heads.current.delete(index) }} type="button" className="pa-ref-head" aria-expanded={open} onClick={() => setPicked(open ? -1 : index)}>
                <b>{effect?.name ?? `없는 이펙트 ${item.effect}`}</b><span className="caption">{AT_LABEL[item.at]}{item.at === 'frame' ? ` ${item.frame + 1}` : ''} · {WHEN_LABEL[item.when]} · {ATTACH_LABEL[item.attach]}</span></button>
              {item.attach === 'weapon' && <p className="caption">{aMotion?.partRig && weaponTip(aMotion.partRig, aMotion.partRig.frames.length - 1)
                ? `무기 끝 · aixel 동작에서 받음 · ${aMotion.partRig.frames.length}컷`
                : '이 동작에는 무기 끝 자료가 없어 공격자 자리에 붙습니다. aixel에서 무기 부위가 있는 캐릭터를 다시 보내면 무기 끝을 따라갑니다.'}</p>}
              {open && <div className="pa-ref-body">
                {!effect && <p className="caption fx-problem">이펙트 파일 없음</p>}
                <label className="xp-field"><span className="fx-lbl">이펙트</span><select className="input" aria-label={`항목 ${index + 1} 이펙트`} value={item.effect} onChange={(event) => {
                  const next = effects.get(event.target.value)
                  if (next) setItem(index, { effect: next.id, attach: allowedAttach(next.style).includes(item.attach) ? item.attach : defaultAttach(next.style) })
                }}>
                  {!effect && <option value={item.effect}>{item.effect} (없음)</option>}
                  {plays.effects.filter((e) => e.effect).map((e) => <option key={e.id} value={e.id}>{e.effect?.name}</option>)}</select></label>
                <div className="pa-quad">
                  <label className="xp-field"><span className="fx-lbl">시점</span><select className="input" aria-label={`항목 ${index + 1} 시점`} value={item.at} onChange={(event) => setItem(index, { at: event.target.value as EffectAt })}>
                    {(['start', 'frame', 'hit'] as const).map((value) => <option key={value} value={value}>{AT_LABEL[value]}</option>)}</select></label>
                  {item.at === 'frame' && <label className="xp-field"><span className="fx-lbl">프레임</span><select className="input" aria-label={`항목 ${index + 1} 프레임`} value={item.frame} onChange={(event) => setItem(index, { frame: Number(event.target.value) })}>{options(frameCount)}</select></label>}
                  <label className="xp-field"><span className="fx-lbl">나오는 조건</span><select className="input" aria-label={`이펙트 ${index + 1} 나오는 조건`} value={item.when} onChange={(event) => setItem(index, { when: event.target.value as EffectWhen })}>
                    {(['always', 'hit'] as const).map((value) => <option key={value} value={value}>{WHEN_LABEL[value]}</option>)}</select></label>
                </div>
                {effect?.style !== 'trail' && <label className="xp-field"><span className="fx-lbl">붙는 위치</span><select className="input" aria-label={`항목 ${index + 1} 위치`} value={item.attach} onChange={(event) => setItem(index, { attach: event.target.value as EffectAttach })}>
                  {(['attacker', 'target', 'contact', 'ground', 'weapon'] as const).map((value) => <option key={value} value={value} disabled={effect ? !allowedAttach(effect.style).includes(value) : false}>{ATTACH_LABEL[value]}{effect && !allowedAttach(effect.style).includes(value) ? ' (이 종류는 안 됨)' : ''}</option>)}</select></label>}
                {effect && <EffectPosition effect={effect} picture={picture} item={item} onChange={(position) => setItem(index, position)} />}
                <div className="pa-quad">
                  <label className="xp-field"><span className="fx-lbl">위치 옮김 x (px)</span><NumberInput value={item.offsetX} min={-128} max={128} label={`이펙트 ${index + 1} 위치 옮김 x`} onCommit={(value) => setItem(index, { offsetX: value })} /></label>
                  <label className="xp-field"><span className="fx-lbl">위치 옮김 y (px)</span><NumberInput value={item.offsetY} min={-128} max={128} label={`이펙트 ${index + 1} 위치 옮김 y`} onCommit={(value) => setItem(index, { offsetY: value })} /></label>
                  {effect?.style !== 'trail' && <label className="xp-field"><span className="fx-lbl">크기</span><select className="input" aria-label={`항목 ${index + 1} 크기`} value={item.scale} onChange={(event) => setItem(index, { scale: Number(event.target.value) })}>{SCALES.map((value) => <option key={value} value={value}>{value}×</option>)}</select></label>}
                  {effect && effectLayers(effect).some((layer) => layer.style === 'sheet') && <label className="fx-check pa-flip"><input type="checkbox" checked={item.flip} onChange={(event) => setItem(index, { flip: event.target.checked })} />왼쪽을 볼 때 뒤집기</label>}
                </div>
                <div className="pa-row">{effect && <Button variant="text" onClick={() => onOpenEffect(item.effect)}>이펙트 원본 보기</Button>}
                  <Button variant="text" onClick={() => { onChange(refs.filter((_, i) => i !== index)); setPicked(-1) }}>이펙트 빼기</Button></div>
              </div>}
            </li>
          })}</ol>
        </section>
  </>
}

type EffectOffset = Pick<SkillEffect, 'offsetX' | 'offsetY'>

function EffectPosition({ effect, picture, item, onChange }: {
  effect: EffectFile; picture?: EffectEntry; item: SkillEffect; onChange: (position: EffectOffset) => void
}) {
  const [preview, setPreview] = useState<EffectOffset | null>(null)
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; start: EffectOffset } | null>(null)
  const current = preview ?? item
  const bound = (value: number) => Math.round(Math.max(-128, Math.min(128, value)))
  const moved = (event: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current
    const bounds = track.current?.getBoundingClientRect()
    if (!active || active.id !== event.pointerId || !bounds?.width || !bounds.height) return null
    return {
      offsetX: bound(active.start.offsetX + (event.clientX - active.x) * 256 / bounds.width),
      offsetY: bound(active.start.offsetY + (event.clientY - active.y) * 256 / bounds.height)
    }
  }
  return <div>
    <div className="pa-effect-stage">
      <div ref={track} className="pa-effect-track">
        <span className="pa-effect-anchor" aria-hidden="true" />
        <button type="button" className="pa-effect-handle" aria-label="이펙트 위치 미리 보기"
          style={{ left: `${50 + current.offsetX / 2.56}%`, top: `${50 + current.offsetY / 2.56}%` }}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: item }
          }}
          onPointerMove={(event) => {
            const position = moved(event)
            if (position) setPreview(position)
          }}
          onPointerUp={(event) => {
            const position = moved(event)
            if (!position) return
            drag.current = null
            setPreview(null)
            if (position.offsetX !== item.offsetX || position.offsetY !== item.offsetY) onChange(position)
          }}
          onLostPointerCapture={(event) => {
            if (drag.current?.id !== event.pointerId) return
            drag.current = null
            setPreview(null)
          }}
          onKeyDown={(event) => {
            const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
            const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
            if (!dx && !dy) return
            event.preventDefault()
            event.stopPropagation()
            onChange({ offsetX: bound(item.offsetX + dx), offsetY: bound(item.offsetY + dy) })
          }}>
          <EffectThumb effect={effect} sheet={picture?.sheetImage ?? null} layerImages={picture?.layerImages} size={58} transparent />
        </button>
      </div>
    </div>
    <p className="caption">이펙트를 끌거나 방향키로 옮기세요. 십자는 {ATTACH_LABEL[item.attach]}의 기준 위치입니다.</p>
  </div>
}

/** Imported sounds share the effect placements' timing, without copying their definitions. */
export function SkillSoundFields({ draft, set, plays, aMotion, frameCount, onShowSound, focus }: {
  draft: SkillFile; set: Patch; plays: PlayAssetList; aMotion: MotionView | null; frameCount: number | null
  /** 소리 보기: the sound's detail (waveform, 재생) in a panel over the skill. */
  onShowSound: (id: string) => void
  /** A timeline lane asked for one of these sounds: its picker takes the focus. */
  focus?: FocusTarget | null
}) {
  const pickers = useRef(new Map<number, HTMLSelectElement>())
  useFocusTarget(focus, (field) => field.kind === 'sound', () => focus?.field.kind === 'sound' ? pickers.current.get(focus.field.index) : null)
  const [adding, setAdding] = useState('')
  const refs = draft.sounds ?? []
  const sounds = (plays.sounds ?? []).filter((entry) => entry.sound && !entry.problem)
  const change = (index: number, patch: Partial<SkillSound>): void => set({ sounds: refs.map((item, i) => i === index ? { ...item, ...patch } : item) })
  return <section className="fx-panel" aria-label="붙인 소리">
    <h2 className="h-card">붙인 소리 {refs.length}</h2>
    <div className="pa-row"><select className="input" aria-label="추가할 소리" value={adding} onChange={(event) => setAdding(event.target.value)}>
      <option value="">소리 고르기</option>{sounds.map((entry) => <option key={entry.id} value={entry.id}>{entry.sound?.name}</option>)}</select>
      <Button disabled={!adding || refs.length >= 16} onClick={() => {
        set({ sounds: [...refs, { sound: adding, at: 'hit', frame: draft.hitFrame, when: 'hit', volume: 100 }] })
        setAdding('')
      }}>소리 붙이기</Button></div>
    <ol className="pa-refs">{refs.map((item, index) => <li key={index} className="pa-ref open">
      <div className="pa-ref-body">
        <label className="xp-field"><span className="fx-lbl">소리</span><select ref={(el) => { if (el) pickers.current.set(index, el); else pickers.current.delete(index) }} className="input" aria-label={`소리 ${index + 1}`} value={item.sound} onChange={(event) => change(index, { sound: event.target.value })}>
          {!sounds.some((entry) => entry.id === item.sound) && <option value={item.sound}>{item.sound} (없음)</option>}
          {sounds.map((entry) => <option key={entry.id} value={entry.id}>{entry.sound?.name}</option>)}</select></label>
        <div className="pa-quad">
          <label className="xp-field"><span className="fx-lbl">시점</span><select className="input" aria-label={`소리 ${index + 1} 시점`} value={item.at} onChange={(event) => change(index, { at: event.target.value as EffectAt })}>
            {(['start', 'frame', 'hit'] as const).map((at) => <option key={at} value={at}>{AT_LABEL[at]}</option>)}</select></label>
          {item.at === 'frame' && <label className="xp-field"><span className="fx-lbl">프레임</span><select className="input" aria-label={`소리 ${index + 1} 프레임`} value={item.frame} onChange={(event) => change(index, { frame: Number(event.target.value) })}>{frameOptions(frameCount, aMotion)}</select></label>}
          <label className="xp-field"><span className="fx-lbl">나오는 조건</span><select className="input" aria-label={`소리 ${index + 1} 나오는 조건`} value={item.when} onChange={(event) => change(index, { when: event.target.value as EffectWhen })}>
            {(['always', 'hit'] as const).map((when) => <option key={when} value={when}>{WHEN_LABEL[when]}</option>)}</select></label>
          <label className="xp-field"><span className="fx-lbl">음량</span><NumberInput value={item.volume} min={0} max={100} label={`소리 ${index + 1} 음량`} onCommit={(volume) => change(index, { volume })} /></label>
        </div>
        <div className="pa-row">{sounds.some((entry) => entry.id === item.sound) && <Button variant="text" onClick={() => onShowSound(item.sound)}>소리 보기</Button>}
          <Button variant="text" onClick={() => set({ sounds: refs.filter((_, i) => i !== index) })}>소리 빼기</Button></div>
      </div>
    </li>)}</ol>
  </section>
}

/** 연출: 타격 정지 · 번쩍임 · 밀림 · 흔들림 … as sliders with exact numbers. */
export function SkillStagingFields({ draft, set, focus }: { draft: SkillFile; set: Patch; focus?: FocusTarget | null }) {
  const inputs = useRef(new Map<string, HTMLInputElement>())
  useFocusTarget(focus, (field) => field.kind === 'staging', () => focus?.field.kind === 'staging' ? inputs.current.get(focus.field.key) : null)
  return <>
        <section className="fx-panel" aria-label="스킬 연출">
          <h2 className="h-card">연출</h2>
          {STAGING_SPECS.filter((spec) => spec.key !== 'volume' && spec.key !== 'soundOffset').map((spec) => <div key={spec.key} className="fx-prm">
            <label className="fx-prm-lbl" htmlFor={`sk-${spec.key}`}>{spec.label}</label>
            <input id={`sk-${spec.key}`} type="range" min={spec.min} max={spec.max} step={spec.step} value={draft.staging[spec.key]} onChange={(event) => set({ staging: { ...draft.staging, [spec.key]: Number(event.target.value) } })} />
            <span className="fx-prm-val"><NumberInput inputRef={(el) => { if (el) inputs.current.set(spec.key, el); else inputs.current.delete(spec.key) }} value={draft.staging[spec.key]} min={spec.min} max={spec.max} label={`${spec.label} 값 (${spec.unit})`} onCommit={(value) => set({ staging: { ...draft.staging, [spec.key]: value } })} /><span className="fx-unit">{spec.unit}</span></span>
          </div>)}
        </section>
  </>
}
