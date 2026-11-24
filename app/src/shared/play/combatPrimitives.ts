import { ARENA_H, ARENA_W, DEFAULT_DELIVERY, type AttackBox, type CombatBox, type Delivery, type SkillFile } from './types'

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

export const blocked = (x: number, y: number, radius: number, boxes: CombatBox[]): boolean => x < radius || y < radius || x > ARENA_W - radius || y > ARENA_H - radius || boxes.some((b) => x + radius > b.x && x - radius < b.x + b.width && y + radius > b.y && y - radius < b.y + b.height)
/** Substeps prevent fast movement crossing a thin terrain wall. Sliding is resolved per axis. */
export function moveArena(p: { x: number; y: number }, dx: number, dy: number, radius: number, boxes: CombatBox[]): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2))
  for (let i = 0; i < steps; i++) {
    if (!blocked(p.x + dx / steps, p.y, radius, boxes)) p.x += dx / steps
    if (!blocked(p.x, p.y + dy / steps, radius, boxes)) p.y += dy / steps
  }
}
