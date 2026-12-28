import { ARENA_H, ARENA_W, DEFAULT_DELIVERY, type ArenaArea, type AttackBox, type CombatBox, type Delivery, type SkillFile, type SkillShots } from './types'
import { frameStart } from '../skillFeedback'

export function boxActive(entry: AttackBox, frame: number, clock: number, durations: readonly number[]): boolean {
  return frame >= entry.from && frame <= entry.to && (entry.hitMs === undefined || clock < frameStart(durations, entry.from) + entry.hitMs)
}

export function boxEnd(entry: AttackBox, starts: readonly number[]): number {
  const end = starts[entry.to + 1] ?? starts[starts.length - 1]
  return entry.hitMs === undefined ? end : Math.min(end, starts[entry.from] + entry.hitMs)
}

/** How far ahead a strike or a dash hits. With a box time set, a dash counts only what it covers by then. */
export function directReach(skill: SkillFile, cuts?: readonly number[]): number {
  const entries = attackBoxes(skill), dash = deliveryOf(skill)?.kind === 'dash' ? skill.combat : undefined
  if (!dash || !cuts || entries.every(({ hitMs }) => hitMs === undefined)) return Math.max(0, ...entries.map(({ box }) => box.x + box.width)) + (dash?.dashDistance ?? 0)
  const starts = Array.from({ length: cuts.length + 1 }, (_, frame) => frameStart(cuts, frame))
  return Math.max(0, ...entries.map((entry) => entry.box.x + entry.box.width +
    dash.dashDistance * Math.min(1, Math.max(0, boxEnd(entry, starts) - 1 - starts[skill.activeStart]) / dash.dashMs)))
}

export function attackBoxes(skill: SkillFile): AttackBox[] {
  return skill.version === 1 ? [{ id: 'legacy', from: skill.activeStart, to: skill.activeEnd, group: 1, box: skill.hitbox }] : skill.hitboxes ?? []
}

export function frameAt(time: number, durations: number[]): number {
  let edge = 0
  for (let i = 0; i < durations.length; i++) { edge += durations[i]; if (time < edge) return i }
  return Math.max(0, durations.length - 1)
}

export function deliveryOf(skill: SkillFile): Delivery | null {
  const delivery = skill.combat?.delivery
  if (!delivery) return null
  const kind = skill.version === 1 && delivery.kind === 'melee' && (skill.combat?.dashDistance ?? 0) > 0 ? 'dash' : delivery.kind
  return { ...DEFAULT_DELIVERY, ...delivery, kind }
}

const sum = (ns: number[]): number => ns.reduce((a, b) => a + b, 0)

/** How long the attacker stands on its first frame before the motion begins (a warning that starts below 0). */
export const castLead = (skill: SkillFile): number => Math.max(0, -(skill.combat?.warn?.fromMs ?? 0))

/** The shots of one cast; anything but a projectile makes one. */
export function shotsOf(skill: SkillFile): Required<SkillShots> {
  const shots = deliveryOf(skill)?.kind === 'projectile' ? skill.combat?.shots : undefined
  return { count: shots?.count ?? 1, spreadDeg: shots?.spreadDeg ?? 0, gapMs: shots?.gapMs ?? 0 }
}

/** From the first frame to the end of the motion, or to the last shot when that leaves later. Recovery follows. */
export function castLength(skill: SkillFile, durations: number[]): number {
  const { count, gapMs } = shotsOf(skill)
  return Math.max(sum(durations), sum(durations.slice(0, skill.activeStart)) + (count - 1) * gapMs)
}

/** How far shot `index` turns from where the cast aims, in degrees. A full circle keeps the first and last apart. */
export const shotAngle = (index: number, { count, spreadDeg }: Required<SkillShots>): number =>
  count < 2 ? 0 : spreadDeg === 360 ? index * 360 / count - 180 : (index / (count - 1) - 0.5) * spreadDeg

const DEFAULT_AREA: ArenaArea = { width: ARENA_W, top: 0 }
export const blocked = (x: number, y: number, radius: number, boxes: CombatBox[], area: ArenaArea = DEFAULT_AREA): boolean => x < radius || y < area.top + radius || x > area.width - radius || y > (area.bottom ?? ARENA_H) - radius || boxes.some((b) => x + radius > b.x && x - radius < b.x + b.width && y + radius > b.y && y - radius < b.y + b.height)
/** Substeps prevent fast movement crossing a thin terrain wall. Sliding is resolved per axis. */
export function moveArena(p: { x: number; y: number }, dx: number, dy: number, radius: number, boxes: CombatBox[], area: ArenaArea = DEFAULT_AREA): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2))
  for (let i = 0; i < steps; i++) {
    if (!blocked(p.x + dx / steps, p.y, radius, boxes, area)) p.x += dx / steps
    if (!blocked(p.x, p.y + dy / steps, radius, boxes, area)) p.y += dy / steps
  }
}
