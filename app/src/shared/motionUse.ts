import type { CharacterDirections, DirectionId, DirectionSet, CharacterView, MotionView } from './contracts/assets'
import { CHARACTER_MOTION_DEFAULTS, type CharacterMotionNames } from './characterMotions'
import motionNames from './motionNames.json'
import { towards } from './particle'

/**
 * What a character motion is for in the game (대기, 걷기, 공격). aixel names a motion as the person typed it (「걷기」),
 * older bundles and hand-made folders use the English names; both count. The Godot add-on keeps the same list
 * (`workbench_play.gd` IDLE_NAMES).
 */
export type MotionUse = 'idle' | 'walk' | 'attack'
export type MotionNameKind = MotionUse | 'shoot' | 'hurt' | 'die'
export type MotionNameRules = Record<MotionNameKind, readonly string[]>
export type MotionNameRulesResult = { rules: MotionNameRules } | { error: string }

export const MOTION_USES: readonly MotionUse[] = ['idle', 'walk', 'attack']
export const MOTION_USE_LABEL: Record<MotionUse, string> = { idle: '대기', walk: '걷기', attack: '공격' }
export const MOTION_NAME_LABEL: Record<MotionNameKind, string> = { ...MOTION_USE_LABEL, shoot: '쏘기', hurt: '맞기', die: '쓰러지기' }
export const normalizeMotionName = (name: string): string => name.normalize('NFC').trim().toLowerCase()

function matches(name: string | null | undefined, names: readonly string[]): boolean {
  return !!name && names.includes(normalizeMotionName(name))
}

/** The use of a motion name, or null when the name says none. */
export function motionUse(name: string | null | undefined, rules: MotionNameRules): MotionUse | null {
  return MOTION_USES.find((use) => matches(name, rules[use]) || (use === 'attack' && matches(name, rules.shoot))) ?? null
}

type NamedMotion = { name: string; of?: string | null; unregistered?: boolean; dir?: DirectionId }

/** A motion's own name takes precedence over the base name recorded in `of`. */
export function findNamedMotion<T extends NamedMotion>(motions: readonly T[], names: readonly string[]): T | undefined {
  return motions.find(({ name }) => matches(name, names)) ?? motions.find(({ of }) => matches(of, names))
}

/** The registered motion a hit or a death plays. The names count in the list's order, so `hurt` and `die` stay first. */
export function reactionMotion(motions: readonly { name: string }[], kind: 'hurt' | 'die'): string | null {
  for (const wanted of motionNames[kind]) {
    const found = motions.find(({ name }) => normalizeMotionName(name) === wanted)
    if (found) return found.name
  }
  return null
}

export function findMotionFor<T extends NamedMotion>(motions: readonly T[], use: MotionUse, rules: MotionNameRules = motionNames): T | undefined {
  if (use === 'idle') return findNamedMotion(motions.filter(m => !m.unregistered), rules.idle)
  return (use === 'attack' ? findNamedMotion(motions, rules.shoot) : undefined) ?? findNamedMotion(motions, rules[use])
}

const BASIS = '기준그림'
const DIRECTIONS = {
  'top-down': ['s', 'e', 'n', 'w'],
  quarter: ['se', 'ne', 'sw', 'nw']
} as const

const MIRROR: Partial<Record<DirectionId, DirectionId>> = { e: 'w', w: 'e', se: 'sw', sw: 'se', ne: 'nw', nw: 'ne' }

export function directionSector(dx: number, dy: number, set: DirectionSet) {
  const quarter = set === 'quarter'
  const sector = Math.atan2(dy, dx) / (Math.PI / 2) - (quarter ? 0.5 : 0)
  const order = quarter ? ['se', 'sw', 'nw', 'ne'] as const : ['e', 's', 'w', 'n'] as const
  return order[(4 + Math.sign(sector) * Math.round(Math.abs(sector))) % 4]
}

/** Pick only the drawing. Timing and hit boxes always come from the skill's original motion. */
export function fightMotion(character: CharacterView | null, motion: MotionView, view: 'side' | 'top', facing: { x: number; y: number }, idle: boolean) {
  const { x, y } = facing
  if (view === 'side' || !character?.directions || (!x && !y)) return { motion, flip: x < 0 }
  const direction = directionSector(x, y, character.directions.set)
  return directionChoice(character.motions.filter(m => !m.unregistered && m.hasVisibleFrames), motion, character.directions, direction, idle, x < 0)
}

export function directionChoice<T extends NamedMotion>(
  motions: readonly T[], motion: T, directions: CharacterDirections, direction: DirectionId, idle: boolean,
  fallbackFlip = direction === 'w' || direction === 'sw' || direction === 'nw'
): { motion: T; source: DirectionId; flip: boolean } {
  // The basis can have both sides drawn even when this motion has only one.
  const sources = new Set([direction, MIRROR[direction], directions.flip[direction]])
  const base = motions.find(candidate => candidate.name === motion.name)
  // A mirrored idle motion comes before a still picture: the still has no hand for a held item.
  for (const still of idle ? [false, true] : [false]) {
    for (const source of sources) {
      if (!source) continue
      const variant = motions.find(candidate => candidate.dir === source && candidate.of === motion.name)
      const match = still ? motions.find(candidate => candidate.name === `${BASIS}-${source}`)
        : (source === directions.base ? base : undefined) ?? variant
      if (match) return { motion: match, source, flip: source !== direction }
    }
  }
  return { motion, source: directions.base, flip: fallbackFlip }
}

export function idleMotion<T extends NamedMotion>(motions: readonly T[], directions?: CharacterDirections, direction?: DirectionId): T | undefined {
  const registered = motions.filter(m => !m.unregistered)
  const idle = findMotionFor(registered, 'idle') ?? registered.find(({ name }) => name === BASIS) ?? registered[0]
  return idle && directions && direction ? directionChoice(registered, idle, directions, direction, true).motion : idle
}

export function gameConnection(
  motions: readonly NamedMotion[], directions?: CharacterDirections, names: CharacterMotionNames = CHARACTER_MOTION_DEFAULTS,
  side = false
): string {
  const registered = motions.filter(motion => !motion.unregistered)
  return MOTION_USES.map(use => {
    const label = use === 'walk' ? '이동' : MOTION_USE_LABEL[use]
    // Without a named one the attack is whichever motion its skills use.
    const none = use === 'attack' ? '공격은 스킬에서 정함' : `${label} 없음(기준 그림)`
    const dash = use === 'walk' && side && names.move === CHARACTER_MOTION_DEFAULTS.move &&
      registered.some(motion => motion.name === '뛰기' || (motion.of === '뛰기' && motion.dir))
    const name = use === 'idle' ? idleMotion(registered)?.name : dash ? '뛰기' : names[use === 'walk' ? 'move' : 'attack']
    if (!name) return none
    const base = registered.find(motion => motion.name === name)
    const fallback = base ?? registered.find(motion => motion.of === name && motion.dir)
    if (!fallback) return none
    if (!directions || side) return `${label} ${fallback.name}`
    const direct: DirectionId[] = base ? [directions.base] : []
    const substitutions: string[] = []
    for (const direction of DIRECTIONS[directions.set]) {
      if (direction === directions.base && base) continue
      const choice: { motion: NamedMotion; source: DirectionId; flip: boolean } = directionChoice(registered, { name }, directions, direction, use === 'idle')
      const topic = direction === 'n' ? 'n은' : direction + '는'
      if (choice.motion.name === `${BASIS}-${choice.source}`) {
        substitutions.push(`${topic} ${choice.motion.name}${choice.flip ? ' 뒤집기' : ''}`)
      } else if (choice.motion.name === name && !base) {
        substitutions.push(`${topic} ${choice.flip ? `${fallback.name} 뒤집기` : `${towards(fallback.name)} 대신`}`)
      } else if (choice.source === direction) direct.push(direction)
      else substitutions.push(`${topic} ${choice.flip ? `${choice.source} 뒤집기` : `${towards(choice.source)} 대신`}`)
    }
    return [[label, name, ...direct].join(' '), ...substitutions].join(' · ')
  }).join(' · ')
}

/** 「대기 있음, 걷기 없음, 공격 있음」 for the asset screen's 「게임이 쓰는 동작」 line. */
export function combatMotionLine(motions: readonly NamedMotion[], rules: MotionNameRules): string {
  return MOTION_USES.map((use) => `${MOTION_USE_LABEL[use]} ${findMotionFor(motions, use, rules) ? '있음' : '없음'}`).join(', ')
}

/** The motion's own per-frame times (asset.json durations), else its FPS. */
export function motionDurations({ durations, fps, sheet: { frameCount } }: { durations?: number[]; fps: number; sheet: { frameCount: number } }): number[] {
  if (durations && durations.length === frameCount && durations.every((ms) => Number.isFinite(ms) && ms > 0)) return durations
  return Array.from({ length: Math.max(1, frameCount) }, () => Math.round(1000 / Math.max(1, fps)))
}
