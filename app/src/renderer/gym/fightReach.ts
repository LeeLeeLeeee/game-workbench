import { deliveryOf, type ArenaPoint, type ArenaShape, type ArenaState } from '../../shared/arena'
import { forward, place, rectangle } from '../../shared/arenaGeometry'
import type { CombatView } from '../../shared/combat'
import { attackBoxes, type SkillFile } from '../../shared/playAssets'
import * as edit from '../../shared/skillStage'

export interface Reach {
  px: number
  /** Where it ends on the map, and which way it grows. */
  end: ArenaPoint; way: ArenaPoint
  /** What it covers, for a box or a circle. */
  shape: ArenaShape | null
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, Math.round(value)))
const farthest = (skill: SkillFile) => attackBoxes(skill).toSorted((a, b) => b.box.x + b.box.width - a.box.x - a.box.width)[0]

export function facingOf(state: Pick<ArenaState, 'facing' | 'aimX' | 'aimY' | 'x' | 'y'>, view: CombatView): ArenaPoint {
  if (state.facing) return state.facing
  return view === 'side' ? { x: state.aimX < state.x ? -1 : 1, y: 0 } : forward(state.aimX - state.x, state.aimY - state.y)
}

/** How far the skill reaches, from where the attacker stands at this moment; null when it hits nothing. */
export function reachOf(skill: SkillFile, state: ArenaState, view: CombatView): Reach | null {
  const delivery = deliveryOf(skill), facing = facingOf(state, view)
  if (delivery?.kind === 'projectile') {
    const px = delivery.speed * delivery.lifetimeMs / 1000, from = place(state, edit.muzzleOf(skill), facing, view)
    return { px, end: { x: from.x + facing.x * px, y: from.y + facing.y * px }, way: facing, shape: null }
  }
  if (delivery?.kind === 'area') {
    const at = delivery.origin ? place(state, edit.muzzleOf(skill), facing, view) : { x: state.aimX, y: state.aimY }
    return { px: delivery.radius, end: { x: at.x + delivery.radius, y: at.y }, way: { x: 1, y: 0 }, shape: { kind: 'circle', ...at, radius: delivery.radius } }
  }
  const box = farthest(skill)?.box
  if (!box) return null
  return { px: box.x + box.width, end: place(state, { x: box.x + box.width, y: box.y + box.height / 2 }, facing, view), way: facing, shape: rectangle(box, state, facing, view) }
}

export function setReach(skill: SkillFile, px: number): SkillFile {
  const delivery = deliveryOf(skill)
  if (delivery?.kind === 'projectile') return edit.setShotRange(skill, px)
  if (delivery?.kind === 'area') return edit.setDelivery(skill, { radius: clamp(px, 1, 120) })
  const entry = farthest(skill)
  return entry ? edit.setBox(skill, entry.id, { ...entry.box, width: clamp(px - entry.box.x, 4, 256) }) : skill
}
