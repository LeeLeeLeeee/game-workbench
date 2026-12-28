import { ARENA_H, ARENA_W, DEFAULT_ARENA, createArena, deliveryOf } from '../../shared/arena'
import { activeHurtboxes, arenaRules } from '../../shared/arenaCombat'
import { DEFAULT_COMBAT, DEFAULT_SCENE, type CombatScene, type CombatView } from '../../shared/combat'
import { boxEnd } from '../../shared/play/combatPrimitives'
import { findSkillMotion, attackBoxes, type SkillFile } from '../../shared/playAssets'
import type { CharacterView } from '../../shared/types'

export function mapPreviewScene(skill: SkillFile, map: string | null, attacker: CharacterView | null, target: CharacterView | null, view: CombatView): { scene: CombatScene; rangeCheck: boolean } {
  const arena = structuredClone(DEFAULT_ARENA)
  const scene = { ...DEFAULT_SCENE, map, arena }
  const kind = deliveryOf(skill)?.kind
  if (kind !== 'melee' && kind !== 'dash') return { scene, rangeCheck: false }
  const motion = findSkillMotion(attacker?.motions, skill.motion)
  if (!motion) return { scene, rangeCheck: false }
  const durations = motion.durations ?? Array.from({ length: motion.sheet.frameCount }, () => Math.round(1000 / (motion.fps || 10)))
  const times = durations.reduce((ends, duration) => [...ends, ends.at(-1)! + duration], [0])
  const combat = skill.combat ?? DEFAULT_COMBAT
  const rules = arenaRules(view, scene, target)
  const victim = createArena(arena).targets[0]
  const { x, y } = arena.attacker
  const start = times[skill.activeStart] ?? 0
  const positions = attackBoxes(skill).flatMap((entry) => {
    const { box, from, to } = entry
    const end = boxEnd(entry, times)
    const result: { left: number; right: number; top: number; bottom: number }[] = []
    for (let frame = Math.max(from, skill.activeStart); frame <= Math.min(to, skill.activeEnd, durations.length - 1); frame++) {
      if (times[frame] >= end) break
      for (const at of new Set([times[frame], Math.min(times[frame + 1], end) - 1])) {
        const dash = kind === 'dash' ? combat.dashDistance * Math.min(1, (at - start) / combat.dashMs) : 0
        const origin = Math.min(ARENA_W - 6, x + dash)
        const localY = skill.version === 1 && view === 'top' ? -box.height / 2 : box.y
        // Victims face left, so their hurtbox's local right edge is its world left edge, but for one that does not turn.
        for (const { box: body } of activeHurtboxes({ ...victim, clock: at }, rules)) {
          const ahead = view === 'top' && body.turn === false ? -body.x - body.width : body.x
          result.push({ left: origin + box.x + ahead, right: origin + box.x + box.width + ahead + body.width,
            top: y + localY - body.y - body.height, bottom: y + localY + box.height - body.y })
        }
      }
    }
    return result
  })
  const candidates = positions.flatMap(({ left, right, top, bottom }) => {
    const insideLeft = Math.max(x + 9, left + 1)
    const insideRight = Math.min(ARENA_W - 8, right - 1)
    const insideTop = Math.max(8, top + 1)
    const insideBottom = Math.min(ARENA_H - 8, bottom - 1)
    if (insideLeft > insideRight || insideTop > insideBottom) return []
    return [{ x: Math.round((insideLeft + insideRight) / 2), y: Math.max(insideTop, Math.min(insideBottom, y)), right }]
  })
  const inside = candidates.sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y) || b.right - a.right)[0]
  if (!inside) return { scene, rangeCheck: false }
  const edge = positions.reduce((right, p) => Math.max(right, p.right), x)
  const lower = positions.reduce((bottom, p) => Math.max(bottom, p.bottom), inside.y)
  const upper = positions.reduce((top, p) => Math.min(top, p.top), inside.y)
  arena.targets[0] = { ...arena.targets[0], x: inside.x, y: inside.y }
  arena.targets[1] = { ...arena.targets[1], x: Math.min(ARENA_W - 8, Math.ceil(edge + 4)), y: inside.y }
  arena.targets[2] = { ...arena.targets[2], x: inside.x,
    y: lower + 14 <= ARENA_H - 8 ? Math.min(ARENA_H - 8, Math.max(inside.y + 35, lower + 14)) : Math.max(8, Math.min(inside.y - 35, upper - 14)) }
  return { scene, rangeCheck: true }
}
