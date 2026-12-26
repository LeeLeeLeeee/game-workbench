import { COMBAT_FLOOR, type CombatBox, type CombatScene } from '../../shared/play/types'
import type { CharacterView } from '../../shared/types'

export function propCollider(scene: CombatScene, view: CharacterView | null): CombatBox | null {
  if (view?.presentation?.kind !== 'prop') return null
  const p = view.presentation.data
  return { ...p.collision, x: scene.propX - p.anchor[0] + p.collision.x, y: COMBAT_FLOOR - p.anchor[1] + p.collision.y }
}
