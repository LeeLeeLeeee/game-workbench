import type { CharacterMotionNames } from './characterMotions'
import { CHARACTER_MOTION_DEFAULTS } from './characterMotions'
import { FIGHTER_DEFAULTS, MAX_DROPS, SKILL_KEYS, phaseHp, type CharacterAttack, type CharacterPart, type CharacterSettings, type CharacterState, type FighterTag, type SkillKey } from './characterSettings'
import type { MotionView, SkillEntry } from './types'
import { findNamedMotion } from './motionUse'
import motionNames from './motionNames.json'
import { withNewBox } from './skillStage'
import { deliveryOf } from './play/combatPrimitives'
import type { CombatBox, CombatView, Delivery, SkillFile } from './play/types'
import { defaultHitFrame, newSkill } from './playAssets'

// What the character screen shows and saves. The picks below follow character_motion.gd and side_fight.gd.

export type StageMotion = Pick<MotionView, 'name' | 'of' | 'dir' | 'durations' | 'fps' | 'frameIntents' | 'unregistered' | 'grounded'> & { sheet: Pick<MotionView['sheet'], 'frameCount'> }

export const motionMs = (motion: Pick<StageMotion, 'durations' | 'fps' | 'sheet'>): number[] =>
  motion.durations ?? Array.from({ length: motion.sheet.frameCount }, () => Math.round(1000 / (motion.fps || 10)))

/** The states a character can be given a motion for. Only a hero in a side view jumps. */
export const statesFor = (tag: FighterTag, side: boolean): CharacterState[] =>
  tag === 'player' && side ? ['idle', 'move', 'jump', 'land', 'hit', 'defeat'] : ['idle', 'move', 'hit', 'defeat']

/** `own`: named for this character. `instead`: a motion made for something else stands in. */
export interface StatePick<T> { motion: T | null; own: boolean; instead: boolean }

function finder<T extends StageMotion>(motions: readonly T[]): (name: string | undefined) => T | null {
  const usable = motions.filter((motion) => !motion.unregistered)
  return (name) => name === undefined ? null
    : usable.find((motion) => motion.name === name) ?? usable.find((motion) => motion.of === name && motion.dir) ?? null
}

/** The motion the game shows in a state: the character's own choice, the game-wide name, then the names the code looks for. */
export function statePick<T extends StageMotion>(state: CharacterState, motions: readonly T[], settings: CharacterSettings,
  names: CharacterMotionNames, tag: FighterTag, side: boolean): StatePick<T> {
  const usable = motions.filter((motion) => !motion.unregistered)
  const find = finder(motions)
  const own = find(settings.motions?.[state])
  if (own) return { motion: own, own: true, instead: false }
  const first = (...wanted: string[]): T | null => {
    for (const name of wanted) { const motion = find(name); if (motion) return motion }
    return null
  }
  const pick = (motion: T | null, instead = false): StatePick<T> => ({ motion, own: false, instead: instead && motion !== null })
  const move = names.move === CHARACTER_MOTION_DEFAULTS.move
  switch (state) {
    case 'idle': return pick(findNamedMotion(usable, motionNames.idle) ?? null)
    case 'move': return pick(!side || !move ? first(names.move) : tag === 'player' ? first('뛰기', names.move) : first(names.move, '뛰기'))
    case 'jump': {
      const jump = first('점프')
      return jump ? pick(jump) : pick(find('뛰기') ?? find(settings.motions?.move) ?? find(names.move), true)
    }
    case 'land': return pick(first('착지'))
    case 'hit': return pick(first(names.hit, ...(names.hit === CHARACTER_MOTION_DEFAULTS.hit ? ['맞기'] : [])))
    case 'defeat': return pick(first(names.defeat, ...(names.defeat === CHARACTER_MOTION_DEFAULTS.defeat ? ['die', 'death', '쓰러지기'] : [])))
  }
}

/** The motion a hero of a side view falls off a ledge with, without having jumped; null shows its base picture. */
export function fallMotion<T extends StageMotion>(motions: readonly T[], settings: CharacterSettings, names: CharacterMotionNames): T | null {
  const find = finder(motions), own = settings.motions
  // A jump that tells its cuts in the air can also fall from its highest one.
  const jump = [find(own?.jump), find('점프')].find((motion) => motion?.grounded)
  return find('떨어지기') ?? jump ?? find('뛰기') ?? find(own?.move) ?? find(names.move)
}

/** A dash with no hit box only moves the body, so the fight never picks it by itself. */
export const isRoll = (skill: SkillFile): boolean => deliveryOf(skill)?.kind === 'dash' && skill.hitboxes?.length === 0

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** This character's skills, in the order the fight picks from: ones the game names first, then by id. */
export function ownSkills(entries: readonly SkillEntry[], character: string): SkillFile[] {
  return entries.filter(({ skill }) => skill?.version === 2 && skill.character === character && deliveryOf(skill))
    .sort((a, b) => Number(!a.gameNames?.length) - Number(!b.gameNames?.length) || natural.compare(a.id, b.id))
    .flatMap(({ skill }) => skill ? [skill] : [])
}

/** How far ahead a skill strikes, in px (side_fight.gd _reach). */
export function skillReach(skill: SkillFile, tile: number): number {
  const kind = deliveryOf(skill)?.kind
  if (kind === 'projectile' || kind === 'area') return FIGHTER_DEFAULTS.thrownSight * tile
  const far = Math.max(0, ...(skill.hitboxes ?? []).map(({ box }) => box.x + box.width))
  const reach = kind === 'dash' ? far + (skill.combat?.dashDistance ?? 0) : far
  return reach > 0 ? reach : tile
}

/** How many cells ahead a hit or a dash reaches; a thrown or a ground attack is not kept near by it. */
export function closeReach(skill: SkillFile, tile: number): number | undefined {
  const kind = deliveryOf(skill)?.kind
  return kind === 'projectile' || kind === 'area' ? undefined : skillReach(skill, tile) / tile
}

/** What an enemy fights with when no distances are set: its first attack, and for a boss a thrown one besides. */
export function plainAttacks(skills: readonly SkillFile[], tag: FighterTag): SkillFile[] {
  const attacks = skills.filter((skill) => !isRoll(skill))
  const main = attacks[0]
  if (!main) return []
  const thrown = tag === 'boss' ? attacks.find((skill) => skill !== main && deliveryOf(skill)?.kind === 'projectile') : undefined
  return thrown ? [main, thrown] : [main]
}

const halfCell = (cells: number): number => Math.round(cells * 2) / 2

/** The same as distances, to show faintly and to write down before the first change. */
export function plainDistances(skills: readonly SkillFile[], tag: FighterTag, tile: number): CharacterAttack[] {
  return plainAttacks(skills, tag).map((skill, index, all) => ({ skill: skill.id,
    to: index > 0 ? FIGHTER_DEFAULTS.thrownSight : Math.max(0.5, Math.min(all.length > 1 ? 11.5 : 99, halfCell(skillReach(skill, tile) / tile))) }))
}

export const plainKeys = (skills: readonly SkillFile[]): Partial<Record<SkillKey, string>> => {
  const first = plainAttacks(skills, 'player')[0]
  return first ? { Z: first.id } : {}
}

// ── Changes. Each gives the whole settings to save; a value back at what the game uses anyway is left out. ──

const without = <K extends keyof CharacterSettings>(settings: CharacterSettings, key: K): Omit<CharacterSettings, K> => {
  const { [key]: _removed, ...rest } = settings
  return rest
}

export function setMotion(settings: CharacterSettings, state: CharacterState, motion: string | null): CharacterSettings {
  const { [state]: _old, ...others } = settings.motions ?? {}
  const motions = motion === null ? others : { ...others, [state]: motion }
  return Object.keys(motions).length ? { ...settings, motions } : without(settings, 'motions')
}

/** hp, speed or sight; `plain` is what the game uses without it. */
export function setValue(settings: CharacterSettings, key: 'hp' | 'speed' | 'sight', value: number, plain: number): CharacterSettings {
  return value === plain ? without(settings, key) : { ...settings, [key]: value }
}

export const setFlag = (settings: CharacterSettings, key: 'shadow' | 'fly' | 'touch', on: boolean): CharacterSettings =>
  on ? { ...settings, [key]: true } : without(settings, key)

export const setWeapon = (settings: CharacterSettings, weapon: string | null): CharacterSettings =>
  weapon === null ? without(settings, 'weapon') : { ...settings, weapon }

/** What it leaves when it falls. A new one always falls. */
export const addDrop = (settings: CharacterSettings, item: string): CharacterSettings =>
  (settings.drops?.length ?? 0) >= MAX_DROPS ? settings : { ...settings, drops: [...settings.drops ?? [], { item }] }

export function removeDrop(settings: CharacterSettings, index: number): CharacterSettings {
  const drops = (settings.drops ?? []).filter((_, at) => at !== index)
  return drops.length ? { ...settings, drops } : without(settings, 'drops')
}

export function setChance(settings: CharacterSettings, index: number, chance: number): CharacterSettings {
  const kept = Math.max(1, Math.min(100, Math.round(chance)))
  return { ...settings, drops: settings.drops?.map((drop, at) => at !== index ? drop : { item: drop.item, ...(kept < 100 && { chance: kept }) }) }
}
export const MAX_HANDS = 4
const setParts = (settings: CharacterSettings, parts: CharacterPart[]): CharacterSettings =>
  parts.length ? { ...settings, parts } : without(settings, 'parts')
const partAt = (x: number, y: number): [number, number] => [x, y].map((value) => Math.max(-2000, Math.min(2000, Math.round(value))) || 0) as [number, number]

/** The hands on an enemy's or boss's body. x and y are from the body's feet, in px of its picture as registered. */
export const addHand = (settings: CharacterSettings, character: string, x: number, y: number): CharacterSettings =>
  (settings.parts?.length ?? 0) >= MAX_HANDS ? settings : setParts(settings, [...settings.parts ?? [], { character, at: partAt(x, y) }])
export const moveHand = (settings: CharacterSettings, index: number, x: number, y: number): CharacterSettings =>
  setParts(settings, (settings.parts ?? []).map((part, i) => i === index ? { ...part, at: partAt(x, y) } : part))
export const flipHand = (settings: CharacterSettings, index: number): CharacterSettings =>
  setParts(settings, (settings.parts ?? []).map(({ facing, ...part }, i) => (i === index) === (facing === undefined) ? { ...part, facing: 'left' } : part))
export const removeHands = (settings: CharacterSettings, gone: (part: CharacterPart, index: number) => boolean): CharacterSettings =>
  setParts(settings, (settings.parts ?? []).filter((part, index) => !gone(part, index)))

type Keys = Partial<Record<SkillKey, string>>
const keyOf = (keys: Keys, skill: string): SkillKey | undefined => SKILL_KEYS.find((key) => keys[key] === skill)

/** `plain`: the keys used until now, written along so the attack in use stays. The key's old skill moves to the skill's old key. */
export function putOnKey(settings: CharacterSettings, plain: Keys, key: SkillKey, skill: string): CharacterSettings {
  const keys: Keys = { ...(settings.keys ?? plain) }
  const from = keyOf(keys, skill), old = keys[key]
  if (from) delete keys[from]
  if (from && old && from !== key) keys[from] = old
  keys[key] = skill
  return { ...(settings.auto === skill ? without(settings, 'auto') : settings), keys }
}

export function takeOff(settings: CharacterSettings, plain: Keys, skill: string): CharacterSettings {
  if (settings.auto === skill) return without(settings, 'auto')
  const keys: Keys = { ...(settings.keys ?? plain) }
  const from = keyOf(keys, skill)
  if (!from) return settings
  delete keys[from]
  return { ...settings, keys }
}

export function setAuto(settings: CharacterSettings, plain: Keys, skill: string): CharacterSettings {
  const keys = settings.keys ?? plain
  return { ...(keyOf(keys, skill) ? takeOff(without(settings, 'auto'), plain, skill) : settings), auto: skill }
}

/** Distances of phase 0 (the start) or a later phase. */
export const distancesOf = (settings: CharacterSettings, phase: number, plain: CharacterAttack[]): CharacterAttack[] =>
  (phase === 0 ? settings.attacks : settings.phases?.[phase - 1]?.attacks) ?? (phase === 0 ? plain : [])

export function setDistances(settings: CharacterSettings, phase: number, attacks: CharacterAttack[]): CharacterSettings {
  if (phase === 0) return { ...settings, attacks }
  return { ...settings, phases: (settings.phases ?? []).map((entry, index) => index === phase - 1 ? { ...entry, attacks } : entry) }
}

export const MAX_DISTANCES = 8

/** Puts a skill on the band at `index`, or on a new band past the last one ending at `to`. A band never ends past `reach`,
 * rounded down so that the skill strikes everywhere in it, but always past the band before. */
export function putAtDistance(attacks: readonly CharacterAttack[], index: number, skill: string, to: number, reach = 99): CharacterAttack[] {
  const end = (far: number): number => Math.min(99, Math.max((attacks[index - 1]?.to ?? 0) + 0.5, Math.min(far, Math.floor(reach * 2) / 2)))
  if (index < attacks.length) return attacks.map((attack, at) => at === index && attack.skill !== skill ? { skill, to: end(attack.to) } : attack)
  if (attacks.length >= MAX_DISTANCES) return [...attacks]
  return [...attacks, { skill, to: end(halfCell(to)) }]
}

/** Moves the far edge of one band, never past its neighbours. */
export function moveDistance(attacks: readonly CharacterAttack[], index: number, to: number): CharacterAttack[] {
  const low = (attacks[index - 1]?.to ?? 0) + 0.5, high = (attacks[index + 1]?.to ?? 99.5) - 0.5
  return attacks.map((attack, at) => at === index ? { ...attack, to: Math.max(low, Math.min(high, halfCell(to))) } : attack)
}

/** The percent that begins a phase at this much health, or null when no whole percent does. */
export function percentAt(maxHp: number, hp: number): number | null {
  const near = Math.round(hp * 100 / maxHp)
  return [near, near - 1, near + 1].find((percent) => percent >= 1 && percent <= 99 && phaseHp(maxHp, percent) === hp) ?? null
}

/** Moves (or with index = length, adds) the health where a phase begins. Unchanged when it does not fit between its neighbours. */
export function setPhase(settings: CharacterSettings, index: number, maxHp: number, hp: number, plain: CharacterAttack[]): CharacterSettings {
  const phases = settings.phases ?? []
  const percent = percentAt(maxHp, hp) ?? Math.max(1, Math.min(99, Math.round(hp * 100 / maxHp)))
  const above = phases[index - 1]?.belowPercent ?? 100, below = phases[index + 1]?.belowPercent ?? 0
  if (percent >= above || percent <= below || index > phases.length || index > 1) return settings
  const next = { belowPercent: percent, attacks: phases[index]?.attacks ?? distancesOf(settings, index, plain) }
  return { ...settings, phases: index < phases.length ? phases.map((phase, at) => at === index ? next : phase) : [...phases, next] }
}

export function removePhase(settings: CharacterSettings, index: number): CharacterSettings {
  const phases = (settings.phases ?? []).filter((_, at) => at !== index)
  return phases.length ? { ...settings, phases } : without(settings, 'phases')
}

// ── A skill made by putting a motion somewhere ──

const DODGE = /구르|회피|피하|대시|대쉬|백스텝|roll|dodge|dash/iu
const RUSH = /돌진|rush|charge/iu
const STRIKE = /베|찌르|공격|치기|차기|slash|stab|attack|strike/iu
const THROW = /쏘|쏜|활|총|던지|발사|shoot|shot|throw/iu
const ROLL_DISTANCE = 64

/** A motion's name says how it attacks; the skill screen changes it. */
export function motionWay(name: string): Delivery['kind'] | 'roll' {
  const text = name.normalize('NFC')
  if (DODGE.test(text)) return STRIKE.test(text) ? 'dash' : 'roll'
  if (RUSH.test(text)) return 'dash'
  return THROW.test(text) ? 'projectile' : 'melee'
}

/** A second skill from one motion gets a number, so the two can be told apart. */
export function freeSkillName(name: string, others: readonly { name: string }[]): string {
  const taken = new Set(others.map((skill) => skill.name))
  let free = name
  for (let number = 2; taken.has(free); number++) free = `${[...name].slice(0, 36).join('')} ${number}`
  return free
}

/** The skill a motion becomes. A dash is safe while it moves; 구르기 and 회피 hit nothing. `box`: what a close attack hits, as large as the body. */
export function skillFromMotion(character: string, motion: StageMotion, view: CombatView, box?: CombatBox): SkillFile {
  const way = motionWay(motion.name)
  const count = motion.sheet.frameCount
  const made = newSkill('new', [...motion.name].slice(0, 40).join(''), character, motion.name, count, way === 'roll' ? 0 : defaultHitFrame(count, motion.frameIntents),
    way === 'roll' ? 'dash' : way, view)
  const skill = box ? withNewBox(made, box) : made
  if (!skill.combat || way !== 'roll' && way !== 'dash') return skill
  const durations = motionMs(motion)
  if (way === 'dash') {
    const fromMs = durations.slice(0, skill.activeStart).reduce((sum, ms) => sum + ms, 0)
    return { ...skill, combat: { ...skill.combat, safe: { fromMs, toMs: fromMs + skill.combat.dashMs } } }
  }
  const dashMs = Math.max(20, Math.min(2000, durations.reduce((sum, ms) => sum + ms, 0)))
  return { ...skill, activeEnd: count - 1, hitboxes: [], combat: { ...skill.combat, dashDistance: ROLL_DISTANCE, dashMs, recoveryMs: 0, safe: { fromMs: 0, toMs: dashMs } } }
}
