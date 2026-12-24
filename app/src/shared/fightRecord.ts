import type { ArenaScene, ArenaState } from './arena'
import { combatSceneProblems, type CombatScene, type CombatView, type FrameBox } from './combat'
import { motionDurations } from './motionUse'
import { canonical, parseEffect, parseSkill, skillDefinition, type EffectFile, type PlayBundle, type SkillFile } from './playAssets'
import type { NamedStatus } from './status/status'
import type { CharacterView, WeaponItem } from './types'
import { isRecord } from './validators'
import { isMotionHand, type MotionHand } from './weapon'

// 저장한 싸움 (gym/fights/<이름>.json): the recorded input with the values it was played with, to play again against the values now.

/** What a motion gives the fight besides its picture. */
export interface FightMotion { file: string; durations: number[]; loop?: boolean; hand?: MotionHand; hurtboxes?: FrameBox[] }
export interface FightCharacter { name: string; motions: Record<string, FightMotion> }
export interface FightValues {
  view: CombatView
  skill: SkillFile; effects: EffectFile[]
  /** Only the named status the skill uses. */
  statuses: Record<string, NamedStatus>
  item: WeaponItem | null
  attacker: FightCharacter; target: FightCharacter
}
export interface FightHit { time: number; target: string; damage: number }
export type FightScene = CombatScene & { arena: ArenaScene }
export interface FightDraft { name: string; scene: FightScene; values: FightValues; hits: FightHit[] }
export interface FightRecord extends FightDraft {
  version: 1; id: string; savedAt: string
  /** sha256 of each picture as it was, by its path in the game. The pictures are not kept. */
  pictures: Record<string, string>
}
/** `picturesChanged`: a picture is not the one it was recorded with. */
export type SavedFight = FightRecord & { picturesChanged: boolean }
export interface FightList { fights: SavedFight[]; problems: string[] }

const fightCharacter = ({ name, motions }: CharacterView): FightCharacter => ({ name, motions: Object.fromEntries(motions.map((motion) => [motion.name, {
  file: motion.file, durations: motionDurations(motion), ...(motion.loop !== undefined && { loop: motion.loop }),
  ...(motion.hand && { hand: motion.hand }), ...(motion.hurtboxes && { hurtboxes: motion.hurtboxes })
}])) })

export function fightValues({ bundle, named, item, attacker, target, view }: {
  bundle: PlayBundle; named: Readonly<Record<string, NamedStatus>>; item: WeaponItem | null; attacker: CharacterView; target: CharacterView; view: CombatView
}): FightValues {
  const status = bundle.skill.combat?.status
  return { view, skill: bundle.skill, effects: bundle.effects, statuses: typeof status === 'string' && named[status] ? { [status]: named[status] } : {},
    item, attacker: fightCharacter(attacker), target: fightCharacter(target) }
}

/** As its file reads back: a value left at its default is the same as none. */
const asRead = (skill: SkillFile): unknown => { const read = parseSkill(skillDefinition(skill)); return read.ok ? read.value : skill }

/** `effects` come in no fixed order, and one the skill does not use changes nothing. */
export const sameFightValues = (a: FightValues, b: FightValues): boolean => {
  const plain = (values: FightValues): string => canonical({ ...values, skill: asRead(values.skill), effects: [...values.effects].sort((x, y) => x.id.localeCompare(y.id)) })
  return plain(a) === plain(b)
}

/** The character as it was, in the pictures it has now. One that is gone or has another number of cuts now is left out. */
export function pastCharacter(now: CharacterView, was: FightCharacter): CharacterView {
  const motions = now.motions.flatMap((motion) => {
    const saved = Object.hasOwn(was.motions, motion.name) ? was.motions[motion.name] : undefined
    return saved && saved.durations.length === motion.sheet.frameCount ? [{ ...motion, durations: saved.durations, loop: saved.loop, hand: saved.hand, hurtboxes: saved.hurtboxes }] : []
  })
  return { ...now, motions }
}

export function fightHits(replay: readonly ArenaState[]): FightHit[] {
  const end = replay.at(-1)
  return (end?.eventsV2 ?? end?.events ?? []).flatMap(({ kind, time, target, damage }) =>
    target !== undefined && damage !== undefined && kind !== 'kill' ? [{ time, target, damage }] : [])
}
export const totalDamage = (hits: readonly FightHit[]): number => hits.reduce((sum, { damage }) => sum + damage, 0)

/** Every moment either replay has a state for, in order. Between two of them neither picture changes. */
export const fightMoments = (a: readonly ArenaState[], b: readonly ArenaState[]): number[] =>
  [...new Set([...a, ...b].map(({ time }) => time))].sort((x, y) => x - y)

/** The first moment where someone stands elsewhere, has other hit points or was hit for another amount. */
export function firstValueDifference(a: readonly ArenaState[], b: readonly ArenaState[]): number | null {
  let i = 0, j = 0
  const facts = (state: ArenaState): string => JSON.stringify([state.x, state.y, ...state.targets.map(({ x, y, hp, hits }) => [x, y, hp, hits])])
  for (const time of fightMoments(a, b)) {
    while (i + 1 < a.length && a[i + 1].time <= time) i++
    while (j + 1 < b.length && b[j + 1].time <= time) j++
    if (facts(a[i]) !== facts(b[j])) return time
  }
  return null
}

function isFightCharacter(value: unknown): value is FightCharacter {
  return isRecord(value) && typeof value.name === 'string' && isRecord(value.motions) && Object.values(value.motions).every((motion) =>
    isRecord(motion) && typeof motion.file === 'string' && Array.isArray(motion.durations) && motion.durations.length > 0 &&
    motion.durations.every((ms) => typeof ms === 'number' && ms > 0) && (motion.hand === undefined || isMotionHand(motion.hand, motion.durations.length)) &&
    (motion.hurtboxes === undefined || Array.isArray(motion.hurtboxes)))
}
const isHit = (value: unknown): value is FightHit =>
  isRecord(value) && typeof value.time === 'number' && typeof value.target === 'string' && typeof value.damage === 'number'

/** A fight as it came from the screen or a file; throws with the reason it cannot be used. */
export function parseFightDraft(value: unknown): FightDraft {
  if (!isRecord(value) || typeof value.name !== 'string' || !value.name.trim() || !isRecord(value.values)) throw new Error('싸움 기록의 형식이 아닙니다.')
  const { scene, values, hits } = value
  const problem = combatSceneProblems(scene)[0]
  if (problem) throw new Error(problem)
  if (!isRecord(scene) || !scene.arena) throw new Error('맵 전투 장면이 없습니다.')
  const skill = parseSkill(values.skill)
  if (!skill.ok) throw new Error(`스킬: ${skill.problems[0]}`)
  if (!Array.isArray(values.effects)) throw new Error('이펙트 값이 없습니다.')
  const effects = values.effects.map((entry) => {
    const effect = parseEffect(entry)
    if (!effect.ok) throw new Error(`이펙트: ${effect.problems[0]}`)
    return effect.value
  })
  if (values.view !== 'side' && values.view !== 'top') throw new Error('보는 방향이 없습니다.')
  if (!isRecord(values.statuses) || !(values.item === null || isRecord(values.item))) throw new Error('상태나 무기 값이 올바르지 않습니다.')
  if (!isFightCharacter(values.attacker) || !isFightCharacter(values.target)) throw new Error('캐릭터의 컷 시간, 무기 자리, 맞는 상자가 올바르지 않습니다.')
  if (!Array.isArray(hits) || !hits.every(isHit)) throw new Error('맞은 기록이 올바르지 않습니다.')
  // The scene was checked above; statuses and the weapon are read back as this app wrote them.
  return { name: value.name.trim(), scene: scene as unknown as FightScene, hits, values: { view: values.view, skill: skill.value, effects,
    statuses: values.statuses as FightValues['statuses'], item: values.item as WeaponItem | null, attacker: values.attacker, target: values.target } }
}
