import { useMemo, useRef, useState, type ReactNode } from 'react'
import { deliveryOf, type Delivery } from '../../shared/arena'
import { idleMotion, motionDurations } from '../../shared/motionUse'
import type { CombatBox, CombatScene } from '../../shared/play/types'
import { findSkillMotion, withDelivery, type PlayBundle, type SkillFile } from '../../shared/playAssets'
import { firstDash, leaveDodge, playable, startShot, withNewBox } from '../../shared/skillStage'
import type { CharacterRow, CharacterView, PlayAssetList, WeaponItem } from '../../shared/types'
import type { RequestMotion } from '../assets/AssetsTab'
import { MotionThumb, useCharacterArt } from '../assets/character/characterArt'
import { StageNumber } from '../assets/character/pointer'
import { useSoundAudio } from '../assets/sound/useSoundAudio'
import { initialRange, type RangeState } from '../skills/RangeEditor'
import { SkillStage } from '../skills/stage/SkillStage'
import type { UnderTab } from '../skills/stage/SkillTimeline'
import { useStatuses } from '../skills/useStatuses'
import { useCombatView } from './combatPlayback'
import { LaneEvents } from './LaneEvents'
import { useHitSound, type Playhead } from './playback'
import { ReactionPicks } from './ReactionPicks'
import { useSkillStatus } from './useSkillStatus'

const between = (value: number, low: number, high: number): number => Math.round(Math.max(low, Math.min(high, value)))
/** The old format holds one box, in `hitbox`. */
function asSaved(skill: SkillFile): SkillFile {
  if (skill.version !== 1) return skill
  const { hitboxes: _boxes, ...old } = skill
  return old
}

export function SkillPick({ skill, view, on, onPick }: { skill: SkillFile; view: CharacterView | null; on: boolean; onPick: () => void }) {
  const art = useCharacterArt(view)
  return <button type="button" className="cs-pop-motion" aria-pressed={on} onClick={onPick}><MotionThumb art={art?.all.get(findSkillMotion(view?.motions, skill.motion)?.name ?? '')} width={44} height={44} />{skill.name}</button>
}
export function PlacePicks({ title, none, views, value, onPick }: { title: string; none: string; views: CharacterView[]; value: string | null; onPick: (name: string | null) => void }) {
  return <div className="ss-pop-column" role="group" aria-label={title}><div className="ss-pictures">
    <button type="button" aria-pressed={!value} onClick={() => onPick(null)}><i>{none}</i></button>
    {views.map(({ name, displayName, motions }) => <button key={name} type="button" aria-pressed={value === name} onClick={() => onPick(name)}>
      {motions[0] && <img className="ss-place" style={{ imageRendering: motions[0].sheet.display ? 'auto' : undefined }} src={motions[0].sheet.image} alt="" />}<span>{displayName ?? name}</span></button>)}
  </div></div>
}

/** 한 번 맞히기 on the skill stage. What is changed here stays here: it goes into an experiment, never into the skill's file. */
export function OnceStage({ gameId, skill, bundle, plays, sheets, assets, rows, item, target, targetName, onTarget, scene, onScene, onSkill, onPickSkill, undo, show, playhead, onReactionsSaved, onRequestMotion, godot, onOpenEffect }: {
  gameId: string; skill: SkillFile; bundle: PlayBundle; plays: PlayAssetList; sheets: ReadonlyMap<string, string>
  assets: Record<string, CharacterView>; rows: readonly CharacterRow[]; item: WeaponItem | null
  target: CharacterView | null; targetName: string; onTarget: (name: string) => void
  scene: CombatScene; onScene: (patch: Partial<CombatScene>) => void
  onSkill: (skill: SkillFile) => void; onPickSkill: (id: string) => void
  undo: { can: boolean; run: () => void; canRedo: boolean; redo: () => void }
  show: { ranges: boolean; effects: boolean }; playhead: Playhead
  onReactionsSaved: (name: string, reactions: CombatScene['reactions']) => void; onRequestMotion: RequestMotion
  godot: UnderTab; onOpenEffect: (id: string) => void
}) {
  const view = useCombatView(gameId), statuses = useStatuses(gameId, ''), status = useSkillStatus(gameId, skill, statuses.named)
  const [soundOn, setSoundOn] = useState(false), hitSound = useHitSound()
  const attached = useSoundAudio(gameId, useMemo(() => [...(skill.sounds ?? []).map((ref) => ref.sound), ...(skill.feedbacks ?? []).flatMap((piece) => piece.kind === 'sound' ? [piece.sound] : [])], [skill.sounds, skill.feedbacks]))
  const [range, setRange] = useState<RangeState>(() => initialRange(skill))
  const effects = useMemo(() => new Map([...plays.effects.flatMap(({ id, effect }) => effect ? [[id, effect] as const] : []), ...bundle.effects.map((effect) => [effect.id, effect] as const)]), [plays, bundle.effects])
  const undecided = !deliveryOf(skill), shown = playable(skill), attacker = assets[skill.character] ?? null
  const attack = findSkillMotion(attacker?.motions, skill.motion) ?? null, prop = assets[scene.prop ?? ''] ?? null, all = Object.values(assets)
  const change = (next: SkillFile): void => onSkill(asSaved(next))
  const choseDash = useRef(deliveryOf(skill)?.kind === 'dash' && (skill.version === 1 || !!skill.hitboxes?.length))
  const setWay = (choice: Delivery['kind'] | 'dodge', box?: CombatBox, shotAt?: { x: number; y: number }): void => {
    const kind = choice === 'dodge' ? 'dash' : choice
    const fresh = skill.version === 2
    let next = withDelivery(choice === 'dodge' ? skill : leaveDodge(skill), kind, view)
    if (shotAt && fresh) next = startShot(next, shotAt, view)
    if (box && fresh && (kind === 'melee' || kind === 'dash') && !skill.hitboxes?.length) next = withNewBox(next, box)
    if (choice === 'dodge' || (choice === 'dash' && (!choseDash.current || !next.hitboxes?.length))) {
      next = firstDash(next, attack ? motionDurations(attack) : [], choice, box)
      if (choice === 'dash') choseDash.current = true
    }
    onSkill(next)
  }
  const { staging } = shown
  const soundPicks: ReactNode = <>
    <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(event) => { if (event.target.checked) { hitSound.unlock(); attached.unlock() } else attached.stop(); setSoundOn(event.target.checked) }} />타격음</label>
    <span className="ss-pop-row"><StageNumber text={`타격음 크기 ${staging.volume}%`} value={staging.volume} label="합성 타격음 크기 %" onValue={(volume) => change({ ...skill, staging: { ...staging, volume: between(volume, 0, 100) } })} />
      <StageNumber text={`맞고 ${staging.soundOffset / 1000}초 뒤`} value={staging.soundOffset / 1000} label="합성 타격음 시점 초" onValue={(at) => change({ ...skill, staging: { ...staging, soundOffset: between(at * 1000, -60, 120) } })} /></span>
    {hitSound.problem && <span className="cs-pop-text" role="alert">{hitSound.problem}</span>}
  </>
  const reactions = shown.combat?.reaction ?? 'light'
  return <SkillStage gameId={gameId} skill={shown} locked={undecided ? '공격 방식 미정' : null} old={undecided ? { text: '공격 방식을 고르면 고칠 수 있습니다', undecided: true, move: null } : null}
    onChange={change} undo={undo} onWay={setWay} onMotion={() => undefined}
    attacker={attacker} target={target} item={item} rows={rows.filter(({ name }) => (assets[name]?.kind ?? 'character') === 'character' && assets[name])} view={view}
    plays={plays} effects={effects} sheets={sheets} result="hit" onResult={() => undefined} gap={scene.targetX - scene.attackerX} onGap={() => undefined}
    onTarget={onTarget} facesLeft={false} onFacesLeft={() => undefined}
    range={{ target: { character: targetName, title: target?.displayName ?? targetName, motion: idleMotion(target?.motions ?? []) ?? null }, state: range, set: setRange, onSaved: () => undefined }}
    playhead={playhead} sound={{ synth: soundOn, play: hitSound.play, volume: staging.volume, attached, attachedOn: soundOn, controls: soundPicks }}
    tabs={[{ id: 'events', label: '사건', body: (_fight, go) => <LaneEvents skill={shown} scene={scene} view={view} attack={attack} target={target} prop={prop} item={item} status={status} playhead={playhead} go={go} /> }, godot]}
    onOpenEffect={onOpenEffect} waiting={attack ? null : '등록 동작 없음'}
    statuses={{ named: statuses.named, uses: statuses.uses, problem: statuses.problem, loaded: statuses.loaded }} onStatus={() => undefined}
    lane={{ scene, map: assets[scene.map ?? ''] ?? null, prop, change: onScene, show,
      choices: {
        skill: (close) => <div className="ss-pop-row" role="group" aria-label="스킬">{plays.skills.flatMap((row) => row.skill ? [<SkillPick key={row.id} skill={row.skill} view={assets[row.skill.character] ?? null} on={row.id === skill.id} onPick={() => { close(); onPickSkill(row.id) }} />] : [])}</div>,
        map: (close) => <PlacePicks title="등록 맵" none="기본 통로" views={all.filter(({ kind }) => kind === 'map')} value={scene.map} onPick={(map) => { close(); onScene({ map }) }} />,
        prop: (close) => <PlacePicks title="충돌 소품" none="없음" views={all.filter(({ kind }) => kind === 'prop')} value={scene.prop} onPick={(name) => { close(); onScene({ prop: name }) }} />
      },
      reactions: <ReactionPicks key={targetName} gameId={gameId} target={target} reactions={scene.reactions} reaction={reactions} onChange={(next) => onScene({ reactions: next })} onSaved={onReactionsSaved} onRequestMotion={onRequestMotion} /> }} />
}
