import { DEFAULT_COMBAT, type SkillFile } from './play/types'
import { STATUS_LIMITS, STATUS_MOVES, STATUS_SAMPLES, type NamedStatus, type SkillStatus, type StatusEffect, type StatusKind, type StatusLayer } from './status/status'

// What the skill stage does to the status a hit leaves. A named one is shared by the skills that hold its id, so
// a change gives the skill and the named ones that change with it, saved and undone together.

export type NamedStatuses = Record<string, NamedStatus>
/** `statuses` holds only what changes; null takes that one away. */
export interface StatusChange { skill: SkillFile; statuses: Record<string, NamedStatus | null> }

const within = (value: number, { min, max }: { min: number; max: number }, step = 1): number => Math.max(min, Math.min(max, Math.round(value / step) * step))

const hold = (skill: SkillFile, status: string | SkillStatus | undefined): SkillFile => {
  const { status: _old, ...rest } = skill.combat ?? { ...DEFAULT_COMBAT }
  return { ...skill, combat: status === undefined ? rest : { ...rest, status } }
}
const plain = ({ name: _name, ...status }: NamedStatus): SkillStatus => status

/** A copy of a sample, so changing it leaves the sample as it is. */
export const putSample = (skill: SkillFile, kind: StatusKind): StatusChange => ({ skill: hold(skill, structuredClone(STATUS_SAMPLES[kind])), statuses: {} })
/** A new status made from an effect: no pieces of the four kinds, only the effect and the colour of the body. */
export const putEffect = (skill: SkillFile, id: string): StatusChange => {
  const { layers, ...rules } = structuredClone(STATUS_SAMPLES.poison), off = { on: false, strength: 100 }
  return { skill: hold(skill, { ...rules, cover: 100, layers: { ...layers, ground: off, attach: off, scatter: off }, effect: { id, colour: '#9b6cff', at: 'middle' } }), statuses: {} }
}
export const setEffect = (status: SkillStatus, change: Partial<StatusEffect>): SkillStatus => status.effect ? { ...status, effect: { ...status.effect, ...change } } : status
export const putNamed = (skill: SkillFile, id: string): StatusChange => ({ skill: hold(skill, id), statuses: {} })
export const dropStatus = (skill: SkillFile): StatusChange => ({ skill: hold(skill, undefined), statuses: {} })

/** Changes the status this skill leaves; a named one changes for every skill that holds it. */
export function editStatus(skill: SkillFile, named: NamedStatuses, edit: (now: SkillStatus) => SkillStatus): StatusChange {
  const own = skill.combat?.status
  if (own === undefined) return { skill, statuses: {} }
  if (typeof own !== 'string') return { skill: hold(skill, edit(own)), statuses: {} }
  const shared = named[own]
  return shared ? { skill, statuses: { [own]: { ...edit(plain(shared)), name: shared.name } } } : { skill, statuses: {} }
}

/** Names the skill's own status for other skills to use, or renames the named one it holds. */
export function nameStatus(skill: SkillFile, named: NamedStatuses, text: string): StatusChange {
  const own = skill.combat?.status, name = text.trim().slice(0, 40)
  if (own === undefined || !name) return { skill, statuses: {} }
  if (typeof own === 'string') return named[own] ? { skill, statuses: { [own]: { ...named[own], name } } } : { skill, statuses: {} }
  let n = 1
  while (named[`status-${n}`]) n++
  return { skill: hold(skill, `status-${n}`), statuses: { [`status-${n}`]: { ...own, name } } }
}
/** This skill keeps the same values as its own; the named one stays for the others. */
export function unshareStatus(skill: SkillFile, named: NamedStatuses): StatusChange {
  const own = skill.combat?.status
  return { skill: typeof own === 'string' && named[own] ? hold(skill, structuredClone(plain(named[own]))) : skill, statuses: {} }
}

export const setMs = (status: SkillStatus, ms: number): SkillStatus => ({ ...status, ms: within(ms, STATUS_LIMITS.ms, 100) })
export const setDot = (status: SkillStatus, damage: number): SkillStatus => ({ ...status, damagePerSecond: within(damage, STATUS_LIMITS.damagePerSecond) })
export const setCover = (status: SkillStatus, cover: number): SkillStatus => ({ ...status, cover: within(cover, STATUS_LIMITS.cover) })
/** How strong it is stays while it is off. */
export const toggleLayer = (status: SkillStatus, layer: StatusLayer): SkillStatus => ({ ...status, layers: { ...status.layers, [layer]: { ...status.layers[layer], on: !status.layers[layer].on } } })
export const setStrength = (status: SkillStatus, layer: Exclude<StatusLayer, 'body'>, strength: number): SkillStatus =>
  ({ ...status, layers: { ...status.layers, [layer]: { on: true, strength: within(strength, STATUS_LIMITS.strength) } } })
export const nextMove = (status: SkillStatus): SkillStatus => ({ ...status, move: STATUS_MOVES[(STATUS_MOVES.indexOf(status.move) + 1) % STATUS_MOVES.length] })

export const STATUS_WORDS: Record<StatusKind, { name: string; on: string }> = {
  ice: { name: '얼음', on: '얼음' }, fire: { name: '불', on: '불탐' }, poison: { name: '독', on: '중독' }, shock: { name: '감전', on: '감전' } }
export const statusWord = ({ kind, effect }: SkillStatus): string => effect ? '이펙트 상태' : STATUS_WORDS[kind].on
export const MOVE_WORDS: Record<SkillStatus['move'], string> = { stop: '멈춤', slow: '느려짐', keep: '그대로' }

// ── The timeline's folded end ──

/** The axis goes on past where the cast ends, much closer together: a status lasts far longer than a swing. */
export interface Fold { clock: number; x: number; /** px for each ms past the fold. */ scale: number }
export const FOLD_WIDTH = 120
export const foldX = (fold: Fold | null, clock: number, plainX: (clock: number) => number): number => fold && clock > fold.clock ? fold.x + (clock - fold.clock) * fold.scale : plainX(clock)
export const foldClock = (fold: Fold | null, x: number, plainClock: (x: number) => number): number => fold && x > fold.x ? fold.clock + (x - fold.x) / fold.scale : plainClock(x)
