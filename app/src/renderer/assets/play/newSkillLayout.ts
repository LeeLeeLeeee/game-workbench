import type { Delivery } from '../../../shared/arena'
import { contactPoint, rectangle } from '../../../shared/arenaGeometry'
import { DEFAULT_COMBAT, overlaps, type CombatBox, type CombatView } from '../../../shared/combat'
import type { SkillFile } from '../../../shared/playAssets'
import type { MotionView, SpriteSheet } from '../../../shared/types'
import { boxesAt, facingBack, hurtAt } from '../../skills/skillRange'

type FrameSize = Pick<SpriteSheet, 'frameWidth' | 'frameHeight'>
type TargetFrame = { sheet: FrameSize; hurtboxes?: MotionView['hurtboxes'] }

export function sheetBox(sheet: FrameSize, foot: number): CombatBox {
  return { x: foot - sheet.frameWidth / 2, y: -sheet.frameHeight, width: sheet.frameWidth, height: sheet.frameHeight }
}

function bounds(boxes: CombatBox[]): CombatBox {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y))
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y }
}

/**
 * The same world-pixel coordinates drive sprites, collision outlines and the entire path at every window size.
 * In a top view the boxes are floor footprints at the feet and a target facing back turns its box up and down too (W8-H0).
 */
export function trialLayout(skill: SkillFile, delivery: Delivery, attacker: FrameSize, target: TargetFrame | null, hitFrameMs: number, view: CombatView = 'side') {
  const combat = skill.combat ?? DEFAULT_COMBAT
  const dash = delivery.kind === 'dash' ? combat.dashDistance : 0
  // The engine advances in milliseconds and stops testing contact at the next frame's first tick.
  const hitOffset = dash * Math.min(1, Math.max(0, Math.ceil(hitFrameMs) - 1) / combat.dashMs)
  const attacks = boxesAt(skill, skill.hitFrame).map(({ box }) => ({ ...box, x: box.x + hitOffset }))
  const bodies = hurtAt(target?.hurtboxes, 0, view).map(({ box }) => facingBack(box, 0, view))
  const area = delivery.kind === 'area' ? { x: 45, radius: delivery.radius } : null
  const flight = delivery.kind === 'projectile' ? delivery.speed * delivery.lifetimeMs / 1000 : 0
  const wall = delivery.kind === 'projectile' ? flight / 2 : null
  const right = area ? area.x + area.radius : Math.max(0, ...attacks.map((box) => box.x + box.width))
  const leftBody = bodies.length ? Math.min(...bodies.map((box) => box.x)) : 0
  const outside = right - leftBody + 1
  // Choose a body at this frame that can be hit on the floor, including authored boxes off-centre.
  const pairs = attacks.flatMap((attack) => bodies.filter((b) => attack.y < b.y + b.height && b.y < attack.y + attack.height)
    .map((body) => attack.x + attack.width - Math.min(attack.width, body.width) - body.x))
  const areaBody = area ? bodies.find((b) => b.y < area.radius && b.y + b.height > -area.radius) : null
  const inside = area ? area.x - (areaBody ? areaBody.x + areaBody.width / 2 : 0) : (pairs.length ? Math.max(...pairs) : right)
  const feet = wall === null ? [inside, outside] : [flight * 3 / 4 - leftBody]
  const targets = feet.map((foot) => {
    const boxes = bodies.map((box) => ({ ...box, x: box.x + foot }))
    const hit = area ? boxes.some((box) => contactPoint({ kind: 'circle', x: area.x, y: 0, radius: area.radius },
      rectangle(box, { x: 0, y: 0 }, { x: 1, y: 0 }, 'side'))) : boxes.some((b) => attacks.some((a) => overlaps(a, b)))
    return { foot, boxes, hit }
  })
  const content = [sheetBox(attacker, 0), ...attacks, ...targets.flatMap((t) => t.boxes)]
  if (dash) content.push({ x: 0, y: 0, width: dash, height: 0 })
  if (target) content.push(sheetBox(target.sheet, feet[0]))
  if (area) content.push({ x: area.x - area.radius, y: -3, width: area.radius * 2, height: 3 })
  if (wall !== null) content.push({ x: -delivery.radius, y: -delivery.radius, width: flight + delivery.radius, height: delivery.radius * 2 })
  return { dash, attacks, area, flight, wall, targets, bounds: bounds(content) }
}

export function trialScale(content: CombatBox, width: number, height: number, projectile: boolean): number {
  const fit = Math.min(width / content.width, height / content.height)
  if (fit < 1) return fit
  return projectile ? Math.floor(fit) : Math.min(3, Math.floor(fit))
}
