import { FieldReader, HEX_COLOR, PLAY_ID, isRecord } from '../validators'
import ramps from './ramps.json'
import samples from './samples.json'

// What a skill leaves on whoever it hits. A status is kept in skill.json (`combat.status`), or under a name in one
// file per game that several skills share; the skill then holds its ID. status.gd reads the same values.

export const STATUSES_FILE = 'workbench-statuses.json'
export const STATUS_KINDS = ['ice', 'fire', 'poison', 'shock'] as const
export type StatusKind = typeof STATUS_KINDS[number]
export const STATUS_MOVES = ['stop', 'slow', 'keep'] as const
export type StatusMove = typeof STATUS_MOVES[number]
export const STATUS_LAYERS = ['ground', 'body', 'attach', 'scatter'] as const
export type StatusLayer = typeof STATUS_LAYERS[number]

/** W231: a status whose picture is an installed layer effect: its layers loop on the body while it is on, and the body takes `colour`. */
export const STATUS_EFFECT_SPOTS = ['middle', 'feet'] as const
export interface StatusEffect { id: string; colour: string; at: typeof STATUS_EFFECT_SPOTS[number] }

export interface SkillStatus {
  kind: StatusKind
  ms: number
  move: StatusMove
  damagePerSecond: number
  /** How much of the body it covers, from the feet up, in %. */
  cover: number
  layers: { ground: StatusStrength; body: { on: boolean }; attach: StatusStrength; scatter: StatusStrength }
  /** An add-on older than STATUS_API 2 passes over it and draws `kind` alone. */
  effect?: StatusEffect
}
export interface StatusStrength { on: boolean; strength: number }
export interface NamedStatus extends SkillStatus { name: string }
export interface StatusesView {
  statuses: Record<string, NamedStatus>
  /** The skills that hold each status's ID. */
  uses: Record<string, { id: string; name: string }[]>
  problem: string | null
}

export const STATUS_LIMITS = {
  ms: { min: 500, max: 6000, step: 100 },
  damagePerSecond: { min: 0, max: 9999, step: 1 },
  strength: { min: 20, max: 200, step: 1 },
  cover: { min: 10, max: 100, step: 1 }
} as const
/** A boss and the hero stand still this long at most, and then only slow down for a while. */
export const STATUS_STOP_LIMIT = { stopMs: 2000, restMs: 4000 } as const
/** The pace of a slowed body, in %. */
export const STATUS_SLOW = 40
/** How long the pieces fly apart after it ends. */
export const STATUS_END_MS = 800

/** Dark to light. */
export const STATUS_RAMPS: Record<StatusKind, readonly string[]> = ramps
/** The five colours of a status made from an effect: [times, plus] of each channel. status_look.gd has the same. */
const SHADES = [[0.25, 0], [0.55, 0], [1, 0], [0.6, 102], [0.25, 191]] as const
export const statusRamp = ({ kind, effect }: Pick<SkillStatus, 'kind' | 'effect'>): readonly string[] => effect ? SHADES.map(([times, plus]) =>
  '#' + [1, 3, 5].map((at) => Math.floor(parseInt(effect.colour.slice(at, at + 2), 16) * times + plus + 0.5).toString(16).padStart(2, '0')).join('')) : STATUS_RAMPS[kind]
export const STATUS_SAMPLES = samples as Record<StatusKind, SkillStatus> // The unit test reads each one with statusProblems.

/** Strict about what it knows; an entry it does not know is no problem and stays in the file. */
export function statusProblems(value: unknown, path = 'combat.status.'): string[] {
  if (!isRecord(value)) return [`${path.slice(0, -1)}: 객체여야 합니다`]
  const problems: string[] = []
  const r = new FieldReader(value, problems, path)
  r.oneOf('kind', STATUS_KINDS)
  const ms = r.int('ms', STATUS_LIMITS.ms.min, STATUS_LIMITS.ms.max)
  if (ms % STATUS_LIMITS.ms.step) problems.push(`${path}ms: ${STATUS_LIMITS.ms.step}ms 단위여야 합니다`)
  r.oneOf('move', STATUS_MOVES)
  r.int('damagePerSecond', STATUS_LIMITS.damagePerSecond.min, STATUS_LIMITS.damagePerSecond.max)
  r.int('cover', STATUS_LIMITS.cover.min, STATUS_LIMITS.cover.max)
  const layers = isRecord(value.layers) ? value.layers : {}
  for (const layer of STATUS_LAYERS) {
    const l = new FieldReader(layers[layer], problems, `${path}layers.${layer}.`)
    l.bool('on')
    if (layer !== 'body') l.int('strength', STATUS_LIMITS.strength.min, STATUS_LIMITS.strength.max)
  }
  if (value.effect !== undefined) {
    const { id, colour } = isRecord(value.effect) ? value.effect : {}
    if (typeof id !== 'string' || !PLAY_ID.test(id)) problems.push(`${path}effect.id: 이펙트 ID가 올바르지 않습니다`)
    if (typeof colour !== 'string' || !HEX_COLOR.test(colour)) problems.push(`${path}effect.colour: #rrggbb 색이어야 합니다`)
    new FieldReader(value.effect, problems, `${path}effect.`).oneOf('at', STATUS_EFFECT_SPOTS)
  }
  return problems
}

/** `combat.status`: a status of this skill alone, or the ID of a shared one. */
export function statusFieldProblems(value: unknown): string[] {
  if (typeof value !== 'string') return statusProblems(value)
  return PLAY_ID.test(value) ? [] : ['combat.status: 상태 ID가 올바르지 않습니다']
}

export function namedStatusProblems(id: string, value: unknown): string[] {
  const path = `${id}.`
  const problems = PLAY_ID.test(id) ? [] : [`${id}: 상태 ID가 올바르지 않습니다`]
  const name = isRecord(value) && typeof value.name === 'string' ? value.name.trim() : ''
  if (!name || [...name].length > 40) problems.push(`${path}name: 1–40자여야 합니다`)
  return [...problems, ...statusProblems(value, path)]
}

/** The status a skill puts on whom it hits; undefined for none, or when its ID is in no file. */
export function resolveStatus(skill: { combat?: { status?: string | SkillStatus } }, statuses: Readonly<Record<string, NamedStatus>>): SkillStatus | undefined {
  const status = skill.combat?.status
  return typeof status === 'string' ? Object.hasOwn(statuses, status) ? statuses[status] : undefined : status
}

const UNREADABLE = '상태 파일을 읽을 수 없습니다'

/** Every status in the file. A missing file (undefined) has none; a wrong one is reported and left out, as the game does. */
export function readStatusesFile(raw: unknown, problems: string[] = []): Record<string, NamedStatus> {
  if (raw === undefined) return {}
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.statuses)) {
    problems.push(UNREADABLE)
    return {}
  }
  return Object.fromEntries(Object.entries(raw.statuses).flatMap(([id, value]) => {
    const own = namedStatusProblems(id, value)
    problems.push(...own)
    return own.length ? [] : [[id, value as NamedStatus]] // namedStatusProblems just read every field.
  }))
}

/**
 * The file's contents with these statuses replaced, or taken out for null. What this app does not know stays. Undefined
 * when there is no file and nothing to write. Throws rather than replace what it cannot read.
 */
export function withStatuses(raw: unknown, changes: Readonly<Record<string, NamedStatus | null>>): Record<string, unknown> | undefined {
  if (raw !== undefined && (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.statuses))) throw new Error(`${UNREADABLE}. 파일은 그대로 두었습니다.`)
  const problems = Object.entries(changes).flatMap(([id, status]) => status ? namedStatusProblems(id, status) : [])
  if (problems.length) throw new Error(problems.join('\n'))
  if (raw === undefined && !Object.values(changes).some(Boolean)) return undefined
  const file = isRecord(raw) ? raw : { version: 1 }
  const statuses = new Map(isRecord(file.statuses) ? Object.entries(file.statuses) : [])
  for (const [id, status] of Object.entries(changes)) {
    if (status) statuses.set(id, status)
    else statuses.delete(id)
  }
  return { ...file, statuses: Object.fromEntries(statuses) }
}
