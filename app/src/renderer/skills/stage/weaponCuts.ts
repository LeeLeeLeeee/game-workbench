import type { ArenaPoint, ArenaShape } from '../../../shared/arena'
import { nearestInBox, place } from '../../../shared/arenaGeometry'
import { deliveryOf } from '../../../shared/play/combatPrimitives'
import { cutStarts } from '../../../shared/skillStage'
import { stateAt, timeOfClock } from './skillFight'
import { weaponAt, type Cast } from './skillPicture'

const distance = (a: ArenaPoint, b: ArenaPoint): number => Math.hypot(a.x - b.x, a.y - b.y)

export function gapToBody(point: ArenaPoint, shapes: ArenaShape[]) {
  const edges = shapes.flatMap(shape => shape.kind === 'rect' ? [nearestInBox(point, shape.corners)] : [])
  const edge = edges.sort((a, b) => distance(point, a) - distance(point, b))[0]
  return edge ? { point, edge, gap: Math.round(distance(point, edge)) } : null
}

export function weaponCuts(cast: Cast) {
  const { skill, fight, durations, view } = cast
  const kind = deliveryOf(skill)?.kind
  if (kind === 'projectile' || kind === 'area') return null
  const hit = fight.events.find(({ kind }) => kind === 'hit' || kind === 'block')
  const starts = cutStarts(durations)
  let previous: ArenaPoint | null = null
  const cuts = durations.map((_, frame) => {
    const time = timeOfClock(fight, starts[frame]), state = stateAt(fight.states, time)
    const tip = weaponAt(cast, state, frame, state.facing ?? { x: 1, y: 0 })
    const travel = tip && previous ? Math.round(distance(previous, tip)) : 0
    previous = tip
    if (!tip) return null
    // Compare against the standing body, before knockback or a reaction changes it.
    const shapes = stateAt(fight.states, Math.min(time, hit?.time ?? time)).hurtShapes ?? []
    const ground = skill.anchors?.ground?.findLast(key => key.frame <= frame)
    const point = view === 'side' ? tip : ground && place(state, ground, state.facing!, view)
    return { frame, travel, body: point ? gapToBody(point, shapes) : null }
  })
  if (!cuts.some(Boolean)) return null
  const current = cuts[skill.hitFrame]?.body
  const warn = current && current.gap > 8 ? current : null
  const best = cuts.flatMap(cut => cut?.body && warn && cut.body.gap < warn.gap ? [cut] : []).sort((a, b) => b.travel - a.travel)[0]
  return { cuts, warn, suggest: warn && best ? best.frame : null }
}
export type WeaponCuts = ReturnType<typeof weaponCuts>
