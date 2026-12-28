import type { CharacterMotionNames } from './characterMotions'
import { readJump, type CharacterJump } from './jump'
import { FieldReader, PLAY_ID, isRecord } from './validators'

// Per-character game settings, one file per game. Every value is optional: a missing one plays as before.
// side_fight.gd and top_fight.gd read the same values; the default numbers below are theirs.

export const CHARACTER_SETTINGS_FILE = 'workbench-characters.json'
export const CHARACTER_STATES = ['idle', 'move', 'jump', 'land', 'hit', 'defeat'] as const
export type CharacterState = typeof CHARACTER_STATES[number]
/** Arrows and Space move, R starts again. An app from before W158 skips the two mouse buttons. */
export const SKILL_KEYS = ['Q', 'W', 'E', 'A', 'S', 'D', 'Shift', 'Z', 'X', 'C', 'MouseLeft', 'MouseRight'] as const
export type SkillKey = typeof SKILL_KEYS[number]
export const skillKeyLabel = (key: SkillKey) => key === 'MouseLeft' ? '마우스 왼쪽' : key === 'MouseRight' ? '마우스 오른쪽' : key

/** `to`: the farthest distance in cells at which this skill is used. */
export interface CharacterAttack { skill: string; to: number }
/** What an enemy may leave when it falls. `chance` in percent, each rolled by itself; missing: always. */
export interface CharacterDrop { item: string; chance?: number }
/** A hand on a boss's body. `at`: from the body's feet to the hand's, in px of the body's picture as registered. */
export interface CharacterPart { character: string; at: [number, number]; facing?: 'left' }
export interface CharacterPhase { belowPercent: number; attacks: CharacterAttack[] }
/** hp, speed in px/s, and how near the hero must be to be noticed, in cells. */
export interface FighterValues { hp?: number; speed?: number; sight?: number }
export interface TrailSettings {
  enabled: boolean
  count?: number
  stride?: number
  /** Edges relative to the head or walking body centre, in source pixels. */
  box?: [number, number, number, number]
  walkBox?: [number, number, number, number]
}

export interface PathStyle { enabled: boolean; color: string; width: number }
export interface Footpath extends PathStyle { stitch?: PathStyle; short?: boolean; blocks?: boolean; knots?: boolean; effect?: string; blockSound?: string; rewindSound?: string }

export interface NearMiss { enabled: boolean; cells: number; effect?: string; sound?: string }

export interface CharacterSettings extends FighterValues {
  motions?: Partial<Record<CharacterState, string>>
  /** Missing: the first attack on Z. Present, even empty: only these keys. */
  keys?: Partial<Record<SkillKey, string>>
  auto?: string
  /** Nearest first. Missing: the fight picks as before. Empty: never attacks. */
  attacks?: CharacterAttack[]
  /** A boss's second and third phase. */
  phases?: CharacterPhase[]
  /** The hands that stand and fall with this enemy or boss, the last one in front. */
  parts?: CharacterPart[]
  shadow?: true
  fly?: true
  /** In a side view it takes one health from the hero it touches. Enemies and bosses only. */
  touch?: true
  /** The registered item in its hand when the game starts. Missing: none. One picked up in a game is never written here. */
  weapon?: string
  /** Enemies and bosses only. The same item may be there more than once. */
  drops?: CharacterDrop[]
  /** How the hero jumps in a side view. */
  jump?: CharacterJump
  landEffect?: string
  /** Keep the last attack key for 100ms. */
  earlyAttack?: true
  footpath?: Footpath
  nearMiss?: NearMiss
  trail?: TrailSettings
}

/** What the character screen reads besides the pictures. */
export interface CharacterGame {
  settings: CharacterSettings
  /** Why the settings file cannot be used as it is; nothing is saved over it then. */
  problem: string | null
  /** The game-wide names, for a state the character has no motion of its own for. */
  motionNames: CharacterMotionNames
  /** The game's start scene when this app did not make it: its own code may not read these settings. */
  codeStart: string | null
  /** What Godot plays first, to try the character in; null when the game has none yet. */
  startScene: string | null
}

/** A side room's passage as the game walks it: the rows of map.json, and where their first cell's corner is in the picture. */
export interface CharacterRoomGround { pass: string[]; tile: number; at: [number, number] }
/** The saved picture of a room of the game, and where in it a character's feet stand. */
export interface CharacterRoom { flatShadows?: boolean; display?: 'smooth'; image: string; at: [number, number]; ground?: CharacterRoomGround }

const MAX_ATTACKS = 8
const MAX_PHASES = 2
export const MAX_DROPS = 8
const MAX_PARTS = 4
const MAX_PART_AT = 2000
const MAX_CELLS = 99
const HALF_CELLS = `0.5–${MAX_CELLS} 사이에서 0.5씩이어야 합니다`

const halfCells = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0.5 && value <= MAX_CELLS && Number.isInteger(value * 2)
const motionName = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value === value.trim() && value !== '.' && value !== '..' && !/[\\/:\u0000-\u001f]/u.test(value)
const skillId = (value: unknown): value is string => typeof value === 'string' && PLAY_ID.test(value)

export const TRAIL_BODIES = { min: 3, max: 15 } as const
export const MAX_WALK_STRIDE = 256
export const MAX_TRAIL_BOX = 512

function pathStyle(raw: unknown): PathStyle | undefined {
  if (isRecord(raw) && typeof raw.enabled === 'boolean' && typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color)
    && typeof raw.width === 'number' && Number.isInteger(raw.width) && raw.width >= 1 && raw.width <= 12)
    return { enabled: raw.enabled, width: raw.width, color: raw.color }
}

function readNearMiss(raw: unknown): NearMiss | null {
  if (!isRecord(raw) || typeof raw.enabled !== 'boolean' || typeof raw.cells !== 'number' || !(raw.cells >= 0.01 && raw.cells <= 2)) return null
  if (raw.effect !== undefined && !skillId(raw.effect) || raw.sound !== undefined && !skillId(raw.sound)) return null
  const result: NearMiss = { enabled: raw.enabled, cells: raw.cells }
  if (raw.effect) result.effect = raw.effect
  if (raw.sound) result.sound = raw.sound
  return result
}

export function readTrailSettings(raw: unknown): TrailSettings | null {
  if (!isRecord(raw) || typeof raw.enabled !== 'boolean') return null
  const settings: TrailSettings = { enabled: raw.enabled }
  if (raw.count !== undefined) {
    if (typeof raw.count !== 'number' || !Number.isInteger(raw.count) || raw.count < TRAIL_BODIES.min || raw.count > TRAIL_BODIES.max) return null
    settings.count = raw.count
  }
  if (raw.stride !== undefined) {
    if (typeof raw.stride !== 'number' || !Number.isInteger(raw.stride) || raw.stride < 1 || raw.stride > MAX_WALK_STRIDE) return null
    settings.stride = raw.stride
  }
  for (const key of ['box', 'walkBox'] as const) {
    const box = raw[key]
    if (box === undefined) continue
    if (!Array.isArray(box) || box.length !== 4 || !box.every(edge => typeof edge === 'number' && Number.isInteger(edge) && Math.abs(edge) <= MAX_TRAIL_BOX)) return null
    const [left, top, right, bottom] = box
    if (left >= right || top >= bottom) return null
    settings[key] = [left, top, right, bottom]
  }
  return settings
}

function readNames<K extends string>(raw: unknown, keys: readonly K[], valid: (value: unknown) => value is string,
  path: string, problems: string[]): Partial<Record<K, string>> | undefined {
  if (!isRecord(raw)) { problems.push(`${path}: 객체여야 합니다`); return undefined }
  const result: Partial<Record<K, string>> = {}
  for (const key of keys) {
    const value = raw[key]
    if (value === undefined) continue
    if (valid(value)) result[key] = value
    else problems.push(`${path}.${key}: 이름이 올바르지 않습니다`)
  }
  return result
}

function readAttacks(raw: unknown, path: string, problems: string[]): CharacterAttack[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_ATTACKS) { problems.push(`${path}: ${MAX_ATTACKS}개 이하 목록이어야 합니다`); return undefined }
  const count = problems.length
  let previous = 0
  const attacks = raw.map((item: unknown, index): CharacterAttack => {
    const r = new FieldReader(item, problems, `${path}[${index}].`)
    const skill = r.str('skill', { pattern: PLAY_ID, label: '스킬 ID여야 합니다' })
    const to = r.source.to
    if (!halfCells(to)) { problems.push(`${path}[${index}].to: ${HALF_CELLS}`); return { skill, to: 0 } }
    if (to <= previous) problems.push(`${path}[${index}].to: 앞 공격보다 멀어야 합니다`)
    previous = to
    return { skill, to }
  })
  return problems.length > count ? undefined : attacks
}

function readPhases(raw: unknown, problems: string[]): CharacterPhase[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_PHASES) { problems.push(`phases: ${MAX_PHASES}개 이하 목록이어야 합니다`); return undefined }
  const count = problems.length
  let previous = 100
  const phases = raw.map((item: unknown, index): CharacterPhase => {
    const path = `phases[${index}].`
    const r = new FieldReader(item, problems, path)
    const belowPercent = r.int('belowPercent', 1, 99)
    if (belowPercent >= previous) problems.push(`${path}belowPercent: 앞 단계보다 작아야 합니다`)
    previous = belowPercent
    return { belowPercent, attacks: readAttacks(r.source.attacks, `${path}attacks`, problems) ?? [] }
  })
  return problems.length > count ? undefined : phases
}

function readDrops(raw: unknown, problems: string[]): CharacterDrop[] | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_DROPS) { problems.push(`drops: 1–${MAX_DROPS}개 목록이어야 합니다`); return undefined }
  const count = problems.length
  const drops = raw.map((item: unknown, index): CharacterDrop => {
    const r = new FieldReader(item, problems, `drops[${index}].`)
    if (!motionName(r.source.item)) { problems.push(`drops[${index}].item: 이름이 올바르지 않습니다`); return { item: '' } }
    return { item: r.source.item, ...(r.source.chance !== undefined && { chance: r.int('chance', 1, 100) }) }
  })
  return problems.length > count ? undefined : drops
}

function readParts(raw: unknown, problems: string[]): CharacterPart[] | undefined {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_PARTS) { problems.push(`parts: 1–${MAX_PARTS}개 목록이어야 합니다`); return undefined }
  const count = problems.length
  const whole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= MAX_PART_AT
  const parts = raw.flatMap((item: unknown, index): CharacterPart[] => {
    const at: unknown[] = isRecord(item) && Array.isArray(item.at) ? item.at : []
    const [x, y] = at
    if (!isRecord(item) || !motionName(item.character) || at.length !== 2 || !whole(x) || !whole(y) || (item.facing !== undefined && item.facing !== 'left')) {
      problems.push(`parts[${index}]: 손의 이름이나 자리가 올바르지 않습니다`)
      return []
    }
    return [{ character: item.character, at: [x, y], ...(item.facing === 'left' && { facing: 'left' as const }) }]
  })
  return problems.length > count ? undefined : parts
}

/** hp, speed and sight of a character or of one placed enemy. A wrong value is reported and left out. */
export function readFighterValues(raw: unknown, problems: string[] = []): FighterValues {
  if (!isRecord(raw)) { problems.push('객체여야 합니다'); return {} }
  const result: FighterValues = {}
  for (const [key, max] of [['hp', 9999], ['speed', 600]] as const) {
    const value = raw[key]
    if (value === undefined) continue
    if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max) result[key] = value
    else problems.push(`${key}: 1–${max} 정수여야 합니다`)
  }
  if (halfCells(raw.sight)) result.sight = raw.sight
  else if (raw.sight !== undefined) problems.push(`sight: ${HALF_CELLS}`)
  return result
}

/** One character's settings. A wrong value is reported and left out, as the game does. */
export function readCharacterSettings(raw: unknown, problems: string[] = []): CharacterSettings {
  const result: CharacterSettings = readFighterValues(raw, problems)
  if (!isRecord(raw)) return result
  const motions = raw.motions === undefined ? undefined : readNames(raw.motions, CHARACTER_STATES, motionName, 'motions', problems)
  if (motions) result.motions = motions
  const keys = raw.keys === undefined ? undefined : readNames(raw.keys, SKILL_KEYS, skillId, 'keys', problems)
  if (keys) result.keys = keys
  if (skillId(raw.auto)) result.auto = raw.auto
  else if (raw.auto !== undefined) problems.push('auto: 스킬 ID여야 합니다')
  if (motionName(raw.weapon)) result.weapon = raw.weapon
  else if (raw.weapon !== undefined) problems.push('weapon: 이름이 올바르지 않습니다')
  const drops = raw.drops === undefined ? undefined : readDrops(raw.drops, problems)
  if (drops) result.drops = drops
  const attacks = raw.attacks === undefined ? undefined : readAttacks(raw.attacks, 'attacks', problems)
  if (attacks) result.attacks = attacks
  const phases = raw.phases === undefined ? undefined : readPhases(raw.phases, problems)
  if (phases) result.phases = phases
  const parts = raw.parts === undefined ? undefined : readParts(raw.parts, problems)
  if (parts) result.parts = parts
  const jump = raw.jump === undefined ? undefined : readJump(raw.jump, problems)
  if (jump) result.jump = jump
  if (skillId(raw.landEffect)) result.landEffect = raw.landEffect
  else if (raw.landEffect !== undefined) problems.push('착지 이펙트 ID를 확인하세요')
  const path = raw.footpath
  const style = pathStyle(path), stitch = isRecord(path) && pathStyle(path.stitch)
  if (isRecord(path) && style && (path.stitch === undefined || stitch)
    && !(path.short && path.blocks) && ['effect', 'blockSound', 'rewindSound'].every(key => path[key] === undefined || skillId(path[key]))
    && ['short', 'blocks', 'knots'].every(key => path[key] === undefined || typeof path[key] === 'boolean')) {
    result.footpath = style
    if (stitch) result.footpath.stitch = stitch
    for (const key of ['effect', 'blockSound', 'rewindSound'] as const) if (skillId(path[key])) result.footpath[key] = path[key]
    for (const key of ['short', 'blocks', 'knots'] as const) if (typeof path[key] === 'boolean') result.footpath[key] = path[key]
  } else if (path !== undefined) problems.push('footpath: 색과 굵기(1~12px), 선 설정을 확인하세요')
  const near = readNearMiss(raw.nearMiss)
  if (near) result.nearMiss = near
  else if (raw.nearMiss !== undefined) problems.push('nearMiss: 거리(0.01~2칸), 이펙트와 소리를 확인하세요')
  if (raw.trail !== undefined) {
    const trail = readTrailSettings(raw.trail)
    if (trail) result.trail = trail
    else problems.push('trail: 몸통 수, 보폭과 피격 범위를 확인하세요')
  }
  for (const key of ['shadow', 'fly', 'touch', 'earlyAttack'] as const) {
    if (raw[key] === true) result[key] = true
    else if (raw[key] !== undefined) problems.push(`${key}: 켤 때만 true로 적습니다`)
  }
  return result
}

/** Every character in the file. A missing file (undefined) has none; an unreadable one has none and says why. */
export function readCharacterSettingsFile(raw: unknown, problems: string[] = []): Record<string, CharacterSettings> {
  if (raw === undefined) return {}
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.characters)) {
    problems.push('캐릭터 설정 파일을 읽을 수 없습니다')
    return {}
  }
  return Object.fromEntries(Object.entries(raw.characters).map(([name, value]) => {
    const own: string[] = []
    const settings = readCharacterSettings(value, own)
    problems.push(...own.map((problem) => `${name}.${problem}`))
    return [name, settings]
  }))
}

const SETTING_KEYS = ['motions', 'hp', 'speed', 'sight', 'keys', 'auto', 'attacks', 'phases', 'parts', 'shadow', 'fly', 'touch', 'earlyAttack', 'weapon', 'drops', 'jump', 'landEffect', 'trail', 'nearMiss', 'footpath'] as const satisfies readonly (keyof CharacterSettings)[]

/**
 * The file's contents with one character's settings replaced: a value missing from `settings` is removed, and names this
 * app does not know stay. Undefined when there is no file and nothing to write. Throws rather than replace what it cannot read.
 */
export function withCharacterSettings(raw: unknown, character: string, settings: CharacterSettings): Record<string, unknown> | undefined {
  const problems: string[] = []
  readCharacterSettingsFile(raw, problems)
  readCharacterSettings(settings, problems)
  if (problems.length) throw new Error(problems.join('\n'))
  const file = isRecord(raw) ? raw : { version: 1 }
  const characters = new Map(isRecord(file.characters) ? Object.entries(file.characters) : [])
  const saved = characters.get(character)
  const entry: Record<string, unknown> = isRecord(saved) ? { ...saved } : {}
  for (const key of SETTING_KEYS) {
    if (settings[key] === undefined || key === 'jump' && !Object.keys(settings.jump ?? {}).length) delete entry[key]
    else entry[key] = settings[key]
  }
  if (Object.keys(entry).length) characters.set(character, entry)
  else characters.delete(character)
  if (raw === undefined && !characters.size) return undefined
  return { ...file, characters: Object.fromEntries(characters) }
}

// @default applies to the game. An item with null opts out, a missing item inherits.
export type PickupEffects = Record<string, string | null>

export type FighterTag = 'player' | 'enemy' | 'boss'
export const FIGHTER_DEFAULTS = {
  hp: { player: 5, enemy: 3, boss: 10 }, speed: { player: 80, enemy: 40, boss: 40 },
  patrolSpeed: 24, sight: 5, thrownSight: 12
} as const

export interface FighterStats { hp: number; speed: number; patrolSpeed: number; sight: number; thrownSight: number }

/** What a placed character plays with: the room's own value, then the character's, then the numbers used so far. */
export function fighterStats(tag: FighterTag, character: CharacterSettings = {}, override: FighterValues = {}): FighterStats {
  const own = tag === 'player' ? {} : override
  const speed = own.speed ?? character.speed
  const reaches = [character.attacks, ...(character.phases ?? []).map((phase) => phase.attacks)].flatMap((attacks) => attacks ?? []).map(({ to }) => to)
  const sight = own.sight ?? character.sight ?? (character.attacks ? Math.max(FIGHTER_DEFAULTS.sight, ...reaches) : undefined)
  return {
    hp: own.hp ?? character.hp ?? FIGHTER_DEFAULTS.hp[tag],
    speed: speed ?? FIGHTER_DEFAULTS.speed[tag],
    // 24 and 40 have this ratio.
    patrolSpeed: speed === undefined ? FIGHTER_DEFAULTS.patrolSpeed : speed * 0.6,
    sight: sight ?? FIGHTER_DEFAULTS.sight,
    thrownSight: sight ?? FIGHTER_DEFAULTS.thrownSight
  }
}

/** The health left at which a phase begins. A percent, so a room that changes only the health keeps the phases. */
export const phaseHp = (maxHp: number, belowPercent: number): number => Math.max(1, Math.floor((maxHp * belowPercent + 50) / 100))

/** The attacks at this much health left. Undefined: none are set, so the fight picks as before. */
export function attacksAt(character: CharacterSettings, hp: number, maxHp: number): CharacterAttack[] | undefined {
  return (character.phases ?? []).findLast((phase) => hp <= phaseHp(maxHp, phase.belowPercent))?.attacks ?? character.attacks
}

/** The attack to use at this distance in cells. Undefined: too far, so walk up. */
export const attackAt = (attacks: readonly CharacterAttack[], distance: number): CharacterAttack | undefined =>
  attacks.find(({ to }) => distance <= to)
