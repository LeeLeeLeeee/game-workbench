import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import type { CharacterRow, CharacterView, MotionView, WeaponItem } from '../../shared/types'
import type { PlayWindow, SkillEffect } from '../../shared/playAssets'
import { EFFECT_OFFSET } from '../../shared/skillStage'
import { weaponTipPosition } from '../../shared/weapon'
import type { RequestMotion } from '../assets/AssetsTab'
import { Face } from '../assets/character/CharacterScreen'
import { MotionThumb, useCharacterArt } from '../assets/character/characterArt'
import { arrowKeys, drag, StageNumber } from '../assets/character/pointer'
import { fitValue, frameAt, sceneAt, specOf, type ActorPick, type EffectProfile, type LabEdit, type SceneInput } from './effects'
import { usePlayhead, type Playhead } from './playback'
import type { StageOverContext } from './StageView'

type Edit = { draft: (next: LabEdit | null) => void; change: (next: LabEdit) => void }
const COUNTED = [{ key: 'trailCount', on: 'trail' }, { key: 'particles', on: null }, { key: 'ringSize', on: 'ring' }, { key: 'dustCount', on: 'dust' }] as const

/** The effects the lab makes itself: how many there are, and pressed by name, on or off. */
export function LabCounts({ profile, change }: { profile: EffectProfile; change: (next: LabEdit) => void }) {
  return <div className="fx-counts" role="group" aria-label="기본 이펙트">{COUNTED.map(({ key, on }) => {
    const { label, unit, min } = specOf(key), value = profile[key], shown = on ? profile[on] : value > 0
    const turn = (next: boolean): Partial<EffectProfile> => on ? { [on]: next } : { [key]: next ? 10 : 0 }
    const set = (next: number): void => change({ values: next < Math.max(1, min) ? turn(false) : { [key]: fitValue(key, next), ...(on && { [on]: true }) } })
    return <span key={key} className="fx-count" data-on={shown || undefined}>
      <button type="button" aria-pressed={shown} title={shown ? '눌러서 끄기' : '눌러서 켜기'} onClick={() => change({ values: turn(!shown) })}>{label}</button>
      {shown && <><button type="button" aria-label={`${label} 줄이기`} onClick={() => set(value - 1)}>−</button>
        <StageNumber text={`${value}${unit}`} value={value} label={`${label} ${unit}`} onValue={set} />
        <button type="button" aria-label={`${label} 늘리기`} onClick={() => set(value + 1)}>＋</button></>}
    </span>
  })}</div>
}

/** Who stands on the stage is pressed to be changed; the knockback, the ring and the attached effects are pulled. */
export function LabHandles({ stage, playhead, attack, item, names, kept, shown, other, free, edit, onActor, onEffect }: {
  stage: StageOverContext; playhead: Playhead; attack: MotionView | null; item: WeaponItem | null; names: { attacker: string; target: string }
  /** As kept, which a pull starts from; `refs` is null when a skill's own effects play. */
  kept: { profile: EffectProfile; refs: SkillEffect[] | null }; shown: EffectProfile; other: EffectProfile
  /** The lab's own ring plays. */
  free: boolean; edit: Edit
  onActor: (role: 'attacker' | 'target', node: Element) => void; onEffect: (index: number, node: Element) => void
}) {
  const time = usePlayhead(playhead), { input, scale, windows } = stage, { tl, layout, scene } = input
  const now = sceneAt(input, time), px = (x: number, y: number): CSSProperties => ({ left: x * scale, top: y * scale })
  const pull = (event: ReactPointerEvent, make: (dx: number, dy: number) => LabEdit, click?: () => void): void => {
    let next: LabEdit | null = null
    drag(event, { click, move: (dx, dy) => { next = make(dx / scale, dy / scale); edit.draft(next) }, end: (_at, cancelled) => { edit.draft(null); if (!cancelled && next) edit.change(next) } })
  }
  const actor = (role: 'attacker' | 'target', x: number): ReactNode => {
    const { y, width, height } = layout[role], name = role === 'attacker' ? '공격자' : '피격자'
    return <button type="button" className="ss-lane fx-actor-hit" aria-label={`${name} ${names[role]}`} style={{ ...px(x + width * 0.15, y), width: width * 0.7 * scale, height: height * scale }} onClick={(event) => onActor(role, event.currentTarget)}><span>{name} · {names[role]}</span></button>
  }
  const knob = (key: string, name: string, x: number, y: number, value: 'knockback' | 'ringSize', make: (dx: number, dy: number) => number, off: Partial<EffectProfile>): ReactNode => {
    const { unit } = specOf(value), set = (next: number): LabEdit => ({ values: { [value]: fitValue(value, next) } })
    return <div className="fx-knob" style={px(x, y)}>
      <button type="button" className="ss-knob" data-knob={key} aria-label={`${name} ${shown[value]}${unit}`} onPointerDown={(event) => pull(event, (dx, dy) => set(make(dx, dy)))}
        onKeyDown={(event) => {
          if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); edit.change({ values: off }); return }
          arrowKeys((dx, dy) => edit.change(set(kept.profile[value] + (dx || -dy))))(event)
        }} />
      <span className="fx-knob-said">{name} <StageNumber text={`${shown[value]}${unit}`} value={kept.profile[value]} label={`${name} ${unit}`} onValue={(next) => edit.change(set(next))} /></span></div>
  }
  const way = tl.knock.knockDirection === 'toward' ? -1 : 1, foot = layout.target.x + layout.target.width / 2, floor = layout.floor - 3
  const { contact } = layout, hit = scene === 'hit', ring = free && hit && shown.ring
  return <div className="fx-over" style={{ width: layout.width * scale, height: layout.height * scale }} data-playing={playhead.playing || undefined}>
    {actor('attacker', now.attacker.x)}{actor('target', now.target.x)}
    <svg className="fx-lines" viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
      {hit && <line x1={foot} y1={floor} x2={foot + shown.knockback * way} y2={floor} />}
      {ring && <circle cx={contact.x} cy={contact.y} r={shown.ringSize} />}
      {ring && other.ring && other.ringSize !== shown.ringSize && <circle data-other cx={contact.x} cy={contact.y} r={other.ringSize} />}
    </svg>
    {hit && knob('knock', '밀림', foot + shown.knockback * way, floor, 'knockback', (dx) => kept.profile.knockback + dx * way, { knockback: 0 })}
    {ring && knob('ring', '충격파 고리', contact.x, contact.y - shown.ringSize, 'ringSize', (_dx, dy) => kept.profile.ringSize - dy, { ring: false })}
    {kept.refs && windows.map((window) => <EffectSpot key={window.index} window={window} at={anchorOf(window, input, attack, item)} scale={scale} refs={kept.refs ?? []} pull={pull} change={edit.change} onEffect={onEffect} />)}
  </div>
}

/** Where an effect hangs when it starts, as the stage paints it. */
function anchorOf({ ref, t0 }: PlayWindow, input: SceneInput, attack: MotionView | null, item: WeaponItem | null): { x: number; y: number } {
  const { layout } = input, at = sceneAt(input, t0), own = { x: at.attacker.x + layout.attacker.width / 2, y: layout.floor }
  if (ref.attach === 'weapon' && attack) return weaponTipPosition(attack.partRig, frameAt(input.tl, t0), { x: at.attacker.x, y: layout.attacker.y, width: attack.sheet.frameWidth, scale: layout.attacker.width / attack.sheet.frameWidth, flip: layout.attacker.flip }, item, attack.hand) ?? own
  if (ref.attach === 'target') return { x: at.target.x + layout.target.width / 2, y: layout.floor }
  if (ref.attach === 'contact') return layout.contact
  return ref.attach === 'ground' ? { x: layout.contact.x, y: layout.floor } : own
}

function EffectSpot({ window: { index, ref, effect }, at, scale, refs, pull, change, onEffect }: {
  window: PlayWindow; at: { x: number; y: number }; scale: number; refs: SkillEffect[]
  pull: (event: ReactPointerEvent, make: (dx: number, dy: number) => LabEdit, click?: () => void) => void
  change: (next: LabEdit) => void; onEffect: (index: number, node: Element) => void
}) {
  const fit = (value: number): number => Math.round(Math.max(-EFFECT_OFFSET, Math.min(EFFECT_OFFSET, value)))
  const moved = (dx: number, dy: number): LabEdit => ({ refs: refs.map((one, i) => i === index ? { ...one, offsetX: fit(one.offsetX + dx), offsetY: fit(one.offsetY + dy) } : one) })
  return <button type="button" className="ss-lane fx-spot" aria-label={`이펙트 ${index + 1} ${effect.name} 자리`} style={{ left: (at.x + ref.offsetX) * scale, top: (at.y + ref.offsetY) * scale }}
    onPointerDown={(event) => { const node = event.currentTarget; pull(event, moved, () => onEffect(index, node)) }} onClick={(event) => { if (event.detail === 0) onEffect(index, event.currentTarget) }}
    onKeyDown={(event) => {
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); change({ refs: refs.filter((_, i) => i !== index) }); return }
      arrowKeys((dx, dy) => change(moved(dx, dy)))(event)
    }}><span>{effect.name} · {ref.offsetX}, {ref.offsetY}</span></button>
}

/** Who stands there and what they do, by their pictures. */
export function ActorPop({ title, rows, pick, view, motion, onPick, onRequestMotion, children }: {
  title: string; rows: CharacterRow[]; pick: ActorPick; view: CharacterView | null; motion: MotionView | null
  onPick: (next: ActorPick) => void; onRequestMotion: RequestMotion; children?: ReactNode
}) {
  const art = useCharacterArt(view), missing = view && pick.motion && !view.motions.some(({ name }) => name === pick.motion)
  return <div className="ss-pop-column">
    <div className="ss-pop-row" role="group" aria-label={`${title} 캐릭터`}>{rows.map((row) => <Face key={row.name} row={row} current={row.name === pick.name} onPick={() => { if (row.name !== pick.name) onPick({ name: row.name, motion: '', facesLeft: false }) }} />)}</div>
    <div className="ss-pop-row" role="group" aria-label={`${title} 동작`}>
      {!view && <span className="cs-pop-text" role="status">불러오는 중…</span>}
      {view?.motions.map(({ name }) => <button key={name} type="button" className="cs-pop-motion" aria-pressed={!missing && name === motion?.name} onClick={() => onPick({ ...pick, motion: name })}><MotionThumb art={art?.all.get(name)} width={34} height={34} />{name}</button>)}
      {view && !view.motions.length && <span className="cs-pop-text">등록한 동작이 없습니다</span>}
    </div>
    {view && missing && <div className="ss-pop-row"><span className="cs-pop-text">{pick.motion} 동작이 없어 {motion?.name ?? '다른 동작'}로 재생합니다</span><button type="button" onClick={() => onRequestMotion(view.name, pick.motion)}>{pick.motion} 동작 만드는 곳 보기</button></div>}
    <div className="ss-pop-row"><button type="button" aria-pressed={pick.facesLeft} onClick={() => onPick({ ...pick, facesLeft: !pick.facesLeft })}>원본 그림이 왼쪽을 봄</button>
      {motion && <span className="cs-pop-text">{motion.sheet.frameWidth}×{motion.sheet.frameHeight}</span>}</div>
    {children}
  </div>
}
