import JUMP_DEFAULTS from './jumpDefaults.json'
import { isRecord } from './validators'

// The app's half of jump.gd: when a press leaves the floor, how high it goes and how a let-go key cuts it short.
// Tests of both read tests/fixtures/jump-cases.json.

export { JUMP_DEFAULTS }

/** A character's own jump (workbench-characters.json). A missing value plays as before it could be set. */
export interface CharacterJump {
  /** How high, in cells, and how long to the top. */
  cells?: number
  riseMs?: number
  /** Still jumps this long after walking off a ledge. */
  lateMs?: number
  /** A press this long before landing still jumps. */
  earlyMs?: number
  /** The lowest jump, for a key let go at once, in cells. */
  lowCells?: number
}
export const JUMP_LIMITS = {
  cells: { min: 0.5, max: 10, step: 0.25 }, riseMs: { min: 100, max: 1000, step: 10 },
  lateMs: { min: 10, max: 300, step: 10 }, earlyMs: { min: 10, max: 300, step: 10 }, lowCells: { min: 0.5, max: 10, step: 0.25 }
} as const satisfies Record<keyof CharacterJump, { min: number; max: number; step: number }>
const KEYS = ['cells', 'riseMs', 'lateMs', 'earlyMs', 'lowCells'] as const satisfies readonly (keyof CharacterJump)[]

/** What a new character of a side-view game starts with. Its height stays the usual one. */
export const EASY_JUMP: CharacterJump = { lateMs: 100, earlyMs: 100, lowCells: 1.5 }

/** Undefined when nothing usable is set. A wrong value is reported and left out. */
export function readJump(raw: unknown, problems: string[] = []): CharacterJump | undefined {
  if (!isRecord(raw)) { problems.push('jump: 객체여야 합니다'); return undefined }
  const jump: CharacterJump = {}
  for (const key of KEYS) {
    const value = raw[key], { min, max, step } = JUMP_LIMITS[key]
    if (value === undefined) continue
    if (typeof value === 'number' && value >= min && value <= max && Number.isInteger(value / step)) jump[key] = value
    else problems.push(`jump.${key}: ${min}–${max} 사이에서 ${step}씩이어야 합니다`)
  }
  return Object.keys(jump).length ? jump : undefined
}

export interface JumpRule { cells: number; riseMs: number; lateMs: number; earlyMs: number; lowCells: number
  /** Reaches its height at any frame rate. Only for one with a height or a time of its own, so older games jump as they did. */
  exact: boolean }

export const jumpRule = ({ cells, riseMs, lateMs = 0, earlyMs = 0, lowCells = 0 }: CharacterJump = {}): JumpRule =>
  ({ cells: cells ?? JUMP_DEFAULTS.cells, riseMs: riseMs ?? JUMP_DEFAULTS.riseMs, lateMs, earlyMs, lowCells, exact: cells !== undefined || riseMs !== undefined })

const gravityOf = ({ cells, riseMs }: JumpRule, tile: number): number => 2 * cells * tile / (riseMs / 1000) ** 2
/** The speed a jump leaves the floor with, in px/s. */
export const leapOf = (rule: JumpRule, tile: number): number => gravityOf(rule, tile) * (rule.riseMs / 1000)

/** The speed downwards left when the key is let go, `risen` px above where it jumped. */
export function letGo(rule: JumpRule, tile: number, vy: number, risen: number): number {
  if (rule.lowCells === 0 || vy >= 0) return vy
  const more = Math.max(Math.min(rule.lowCells, rule.cells) - risen / tile, JUMP_DEFAULTS.restCells)
  return Math.max(vy, -Math.sqrt(2 * gravityOf(rule, tile) * more * tile))
}

/** One step in the air: the speed downwards after it, and how far down it goes. */
export function fallStep(rule: JumpRule, tile: number, vy: number, ms: number): { vy: number; dy: number } {
  const after = Math.min(vy + gravityOf(rule, tile) * ms / 1000, JUMP_DEFAULTS.fallCells * tile)
  return { vy: after, dy: (rule.exact ? (vy + after) / 2 : after) * ms / 1000 }
}

export interface JumpState {
  /** In the air because it jumped, until it stands again; walking off a ledge is not a jump. */
  jumped: boolean
  /** How long it has been off the floor. */
  airMs: number
  /** How long ago the last press that did not jump was; Infinity without one. */
  askedMs: number
}
/** `late`: this long after a ledge. `early`: this long before landing. A `miss` did not jump. */
export type JumpNews = { kind: 'jump' | 'miss'; how: 'floor' | 'late' | 'early'; ms: number }

/** Frame times add up to a hair more than they should. */
const HAIR_MS = 0.1

/** One step's answer to the key, before the body moves. `pressed`: the key went down in this step. */
export function askJump(state: JumpState, rule: JumpRule, onFloor: boolean, pressed: boolean, ms: number): JumpNews | null {
  state.askedMs = pressed ? 0 : state.askedMs + ms
  state.airMs = onFloor ? 0 : state.airMs + ms
  if (onFloor) state.jumped = false
  const news = answer(state, rule, onFloor, pressed)
  if (news?.kind === 'jump') state.jumped = true
  if (news?.kind === 'jump' || onFloor) state.askedMs = Infinity
  return news
}

function answer({ jumped, airMs, askedMs }: JumpState, rule: JumpRule, onFloor: boolean, pressed: boolean): JumpNews | null {
  if (onFloor && pressed) return { kind: 'jump', how: 'floor', ms: 0 }
  if (onFloor) return askedMs === Infinity ? null : { kind: rule.earlyMs > 0 && askedMs <= rule.earlyMs + HAIR_MS ? 'jump' : 'miss', how: 'early', ms: askedMs }
  if (!pressed || jumped) return null
  return { kind: rule.lateMs > 0 && airMs <= rule.lateMs + HAIR_MS ? 'jump' : 'miss', how: 'late', ms: airMs }
}
