import type { CharacterMotionNames } from './characterMotions'
import { CHARACTER_MOTION_DEFAULTS } from './characterMotions'
import { FIGHTER_DEFAULTS, MAX_DROPS, MAX_TRAIL_BOX, MAX_WALK_STRIDE, SKILL_KEYS, TRAIL_BODIES, phaseHp, type CharacterAttack, type CharacterPart, type CharacterSettings, type CharacterState, type FighterTag, type SkillKey, type TrailSettings } from './characterSettings'
import type { CameraView } from './maker/kinds'
import type { MovementTrail } from './snakeTrail'
import type { CharacterView, MotionView, SkillEntry } from './types'
import { findNamedMotion } from './motionUse'
import motionNames from './motionNames.json'
import { withNewBox } from './skillStage'
import { deliveryOf, directReach } from './play/combatPrimitives'
import type { CombatBox, CombatView, Delivery, SkillFile } from './play/types'
import { defaultHitFrame, newSkill } from './playAssets'

// What the character screen shows and saves. The picks below follow character_motion.gd and side_fight.gd.

export type StageMotion = Pick<MotionView, 'name' | 'of' | 'dir' | 'durations' | 'fps' | 'frameIntents' | 'unregistered' | 'grounded'> & { sheet: Pick<MotionView['sheet'], 'frameCount'> }

export const motionMs = (motion: Pick<StageMotion, 'durations' | 'fps' | 'sheet'>): number[] =>
  motion.durations ?? Array.from({ length: motion.sheet.frameCount }, () => Math.round(1000 / (motion.fps || 10)))

export const STATE_LABEL: Record<CharacterState, string> = { idle: '서 있기', move: '걷기', jump: '점프', land: '착지', hit: '맞기', defeat: '쓰러지기' }

export function motionLabels(motions: readonly StageMotion[], settings: CharacterSettings, names: CharacterMotionNames,
  tag: FighterTag, side: boolean, skills: readonly SkillFile[]): Map<string, string[]> {
  const uses = new Map<string, string[]>()
  const add = (name: string, label: string) => uses.set(name, [...(uses.get(name) ?? []), label])
  for (const state of statesFor(tag, side)) {
    const { motion } = statePick(state, motions, settings, names, tag, side)
    if (motion) add(motion.of || motion.name, STATE_LABEL[state])
  }
  for (const skill of skills) add(skill.motion, skill.name)
  return uses
}

export function skillKeys(entries: readonly SkillEntry[], character: string, assigned: CharacterSettings['keys']) {
  const keys = assigned ?? plainKeys(availableSkills(entries, character))
  const result = new Map<string, SkillKey[]>()
  for (const key of SKILL_KEYS) {
    const id = keys[key]
    if (id) result.set(id, [...(result.get(id) ?? []), key])
  }
  return result
}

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

export function availableSkills(entries: readonly SkillEntry[], character: string): SkillFile[] {
  return ownSkills(entries.filter(entry => !entry.unavailableMotion), character)
}

/** How far ahead a skill strikes, in px (side_fight.gd _reach). */
export function skillReach(skill: SkillFile, tile: number, motions: readonly StageMotion[] = []): number {
  const kind = deliveryOf(skill)?.kind
  if (kind === 'projectile' || kind === 'area') return FIGHTER_DEFAULTS.thrownSight * tile
  const motion = motions.find(({ name }) => name === skill.motion)
  const reach = directReach(skill, motion && motionMs(motion))
  return reach > 0 ? reach : tile
}

/** How many cells ahead a hit or a dash reaches; a thrown or a ground attack is not kept near by it. */
export function closeReach(skill: SkillFile, tile: number, motions?: readonly StageMotion[]): number | undefined {
  const kind = deliveryOf(skill)?.kind
  return kind === 'projectile' || kind === 'area' ? undefined : skillReach(skill, tile, motions) / tile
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
export function plainDistances(skills: readonly SkillFile[], tag: FighterTag, tile: number, motions?: readonly StageMotion[]): CharacterAttack[] {
  return plainAttacks(skills, tag).map((skill, index, all) => ({ skill: skill.id,
    to: index > 0 ? FIGHTER_DEFAULTS.thrownSight : Math.max(0.5, Math.min(all.length > 1 ? 11.5 : 99, halfCell(skillReach(skill, tile, motions) / tile))) }))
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

export const setFlag = (settings: CharacterSettings, key: 'shadow' | 'fly' | 'touch' | 'earlyAttack', on: boolean): CharacterSettings =>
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

export { TRAIL_BODIES } from './characterSettings'
export type TrailBox = NonNullable<TrailSettings['box']>
/** The narrowest box that can still be taken by each of its corners. */
const LEAST_TRAIL_BOX = 4

/** The one part that is hit: a snake's head, or the body of one that walks on its feet. */
const hitPart = (trail: MovementTrail) => trail.kind === 'walk' ? trail.body : trail.head
export type HitPartName = '머리' | '몸통'
export const hitPartName = ({ kind }: Pick<MovementTrail, 'kind'>): HitPartName => kind === 'walk' ? '몸통' : '머리'
/** What the character screen calls moving so. */
export const trailWay = ({ kind }: Pick<MovementTrail, 'kind'>): string => kind === 'walk' ? '다리로 걷기' : '지나온 길 따라가기'

/** Where it is hit when nobody chose: that whole part, from the middle of it. */
export function headBox(trail: MovementTrail): TrailBox {
  const { width, height } = hitPart(trail)
  return [-Math.floor(width / 2), -Math.floor(height / 2), Math.ceil(width / 2), Math.ceil(height / 2)]
}

/** Centre above the floor in source pixels. As in side_trail.gd, fold both rows of feet down
 * and limit the height to what the shortest-reaching leg can span. */
export function sideRise(trail: MovementTrail): number {
  if (trail.kind === 'snake') return trail.head.height / 2
  const length = [trail.head, trail.tail].reduce((sum, { front, back }) => sum + Math.hypot(front[0] - back[0], front[1] - back[1]), 0)
  const half = trail.body.height / 2
  let desired = 0, limit = Infinity
  for (const { hip, foot } of trail.legs) {
    const y = hip[1] - (half - 0.5)
    const dx = Math.min(Math.abs(foot[0] - hip[0]), 0.65 * length)
    desired = Math.max(desired, y + Math.abs(foot[1] - hip[1]))
    limit = Math.min(limit, y + Math.sqrt((0.95 * length) ** 2 - dx ** 2))
  }
  return Math.max(half, Math.min(desired, limit))
}

/** Where the game hits an enemy that moves by its parts, in every motion: a snake's head or a walker's body, as large as the game draws it.
 * In side rooms the combat engine mirrors the box with the character. */
export function snakeHurtbox({ role, trail, gameScale: scale = 1 }: Pick<CharacterView, 'role' | 'trail' | 'gameScale'>, settings: CharacterSettings, view: CameraView): CombatBox | null {
  if (!trail || !settings.trail?.enabled || (role !== 'enemy' && role !== 'boss')) return null
  const { width, height } = hitPart(trail)
  const [left, top, right, bottom] = settings.trail[boxKey(trail)] ?? [-width / 2, -height / 2, width / 2, height / 2]
  const rise = view === 'side' ? sideRise(trail) : 0
  return { x: left * scale, y: (top - rise) * scale, width: (right - left) * scale, height: (bottom - top) * scale, turn: false }
}

/** The character with that box in place of what every motion says. */
export const withHead = <T extends { motions: CharacterView['motions'] }>(view: T, box: CombatBox): T =>
  ({ ...view, motions: view.motions.map((motion) => ({ ...motion, hurtboxes: [{ id: 'head', from: 0, to: motion.sheet.frameCount - 1, box }] })) })

/** A snake's box and a walker's are kept apart, so that each is still there when the character is changed to the other and back. */
const boxKey = ({ kind }: MovementTrail): 'box' | 'walkBox' => kind === 'walk' ? 'walkBox' : 'box'
/** Where it is hit: as chosen for the way it moves, or that whole part. */
export const hitBox = (settings: CharacterSettings, asset: MovementTrail): TrailBox => settings.trail?.[boxKey(asset)] ?? headBox(asset)
export const setHitBox = (settings: CharacterSettings, asset: MovementTrail, box: TrailBox): CharacterSettings => setTrail(settings, asset, { [boxKey(asset)]: box })

/** A value as the asset has it is left out, and so is a trail that says nothing. A snake has a count and a box, a walker a stride and a walkBox;
 * what was chosen for the other of the two stays as it is. */
export function setTrail(settings: CharacterSettings, asset: MovementTrail, change: Partial<TrailSettings>): CharacterSettings {
  const { enabled, ...said }: TrailSettings = { enabled: false, ...settings.trail, ...change }
  const own = boxKey(asset), kept = { ...said }
  if (asset.kind === 'walk') {
    if (said.stride !== undefined) kept.stride = Math.max(1, Math.min(MAX_WALK_STRIDE, Math.round(said.stride)))
    if (kept.stride === asset.stride) delete kept.stride
  } else {
    if (said.count !== undefined) kept.count = Math.max(TRAIL_BODIES.min, Math.min(TRAIL_BODIES.max, Math.round(said.count)))
    if (kept.count === asset.count) delete kept.count
  }
  if (kept[own]?.join() === headBox(asset).join()) delete kept[own]
  for (const key of ['count', 'stride', 'box', 'walkBox'] as const) if (kept[key] === undefined) delete kept[key]
  return enabled || Object.keys(kept).length ? { ...settings, trail: { enabled, ...kept } } : without(settings, 'trail')
}
/** Whether something was chosen for the way it moves, and the character without that. */
export const trailChosen = ({ trail }: CharacterSettings, asset: MovementTrail): boolean =>
  trail?.[asset.kind === 'walk' ? 'stride' : 'count'] !== undefined || trail?.[boxKey(asset)] !== undefined
export const plainTrail = (settings: CharacterSettings, asset: MovementTrail): CharacterSettings =>
  setTrail(settings, asset, { [asset.kind === 'walk' ? 'stride' : 'count']: undefined, [boxKey(asset)]: undefined })

/** Moves one corner of the box, `across` its left (0) or right (2) edge and `down` its top (1) or bottom (3), never past the other side. */
export function moveTrailCorner(box: TrailBox, across: 0 | 2, down: 1 | 3, dx: number, dy: number): TrailBox {
  const next: TrailBox = [...box]
  const edge = (at: 0 | 1 | 2 | 3, by: number): void => {
    const far = box[(at + 2) % 4], moved = Math.round(box[at] + by)
    next[at] = (at < 2 ? Math.max(-MAX_TRAIL_BOX, Math.min(far - LEAST_TRAIL_BOX, moved)) : Math.min(MAX_TRAIL_BOX, Math.max(far + LEAST_TRAIL_BOX, moved))) || 0
  }
  edge(across, dx)
  edge(down, dy)
  return next
}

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
