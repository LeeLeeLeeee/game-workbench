// Where the target stands on the preview stage: where the hit frame's attack boxes meet its body (맞음), or a set gap (S5).
import type { ArenaPoint } from '../../shared/arena'
import type { FrameBox } from '../../shared/combat'
import { attackBoxes, type SkillFile } from '../../shared/playAssets'
import type { RadiusCircle } from '../skills/skillSweep'
import type { StageLayout } from './effects'

const DEFAULT_SIDE_HURT = { x: -12, y: -30, width: 24, height: 30 }
/**
 * 맞음 장면이 "안 닿았는데 맞음"으로 읽히지 않게: 맞는 프레임의 공격 상자와 피격자 몸 상자가 실제로 겹치는 자리에 피격자를 세운다.
 * The attacker faces right (+x forward); the target faces back, so its boxes mirror. Heights that never meet are said in words.
 */
export function placeTarget(lay: StageLayout, skill: SkillFile, hitFrame: number, hurtboxes: FrameBox[] | undefined): { layout: StageLayout; apart: string | null } {
  const boxes = hitFrame >= skill.activeStart && hitFrame <= skill.activeEnd ? attackBoxes(skill).filter((b) => hitFrame >= b.from && hitFrame <= b.to).map((b) => b.box) : []
  const hurt = hurtboxes ? hurtboxes.filter((b) => b.from <= 0 && 0 <= b.to).map((b) => b.box) : [DEFAULT_SIDE_HURT]
  if (!boxes.length) return { layout: lay, apart: '맞는 프레임에 공격 상자가 없어 상자가 겹치지 않음' }
  if (!hurt.length) return { layout: lay, apart: '피격자 몸 상자가 없어 상자가 겹치지 않음' }
  const foot = lay.attacker.path.hit.hit + lay.attacker.width / 2
  let best: { tFoot: number; a: typeof boxes[number]; h: typeof hurt[number] } | null = null
  for (const a of boxes) for (const h of hurt) {
    if (!(a.y < h.y + h.height && h.y < a.y + a.height)) continue
    const depth = Math.max(1, Math.min(4, a.width, h.width))
    const tFoot = foot + a.x + a.width - depth + h.x + h.width
    if (!best || tFoot > best.tFoot) best = { tFoot, a, h }
  }
  if (!best) return { layout: lay, apart: '공격 상자와 몸 상자의 높이가 겹치지 않음 · 맞음은 맞는 프레임 기준으로 그림' }
  const x = Math.round(best.tFoot - lay.target.width / 2)
  const dx = x - lay.target.x
  const aL = foot + best.a.x, aR = aL + best.a.width
  const hL = x + lay.target.width / 2 - best.h.x - best.h.width, hR = hL + best.h.width
  const top = Math.max(best.a.y, best.h.y), bottom = Math.min(best.a.y + best.a.height, best.h.y + best.h.height)
  return { apart: null, layout: { ...lay, width: Math.max(lay.width, x + lay.target.width + 52), target: { ...lay.target, x, front: lay.target.front + dx },
    contact: { x: Math.round((Math.max(aL, hL) + Math.min(aR, hR)) / 2), y: Math.round(lay.floor + (top + bottom) / 2) } } }
}
/** 거리를 정해 둔 미리보기(S5): 맞음·빗나감 모두 공격자는 같은 자리로 다가가고, 닿는지는 거리가 정한다. */
export function atGap(lay: StageLayout, gap: number): StageLayout {
  const foot = lay.attacker.path.hit.hit + lay.attacker.width / 2
  const x = Math.round(foot + gap - lay.target.width / 2)
  return { ...lay, width: Math.max(lay.width, x + lay.target.width + 52),
    attacker: { ...lay.attacker, path: { ...lay.attacker.path, miss: lay.attacker.path.hit } },
    target: { ...lay.target, x, front: lay.target.front + x - lay.target.x } }
}

/** Keep the shown circle fully on the stage, including the space below the feet. */
export function placeRadius(base: StageLayout, distance: number, circle: RadiusCircle | null, contact: ArenaPoint | null) {
  const lay = atGap(base, distance)
  if (!circle) return { layout: lay, circle: null }
  const path = lay.attacker.path.hit
  const foot = path.hit + lay.attacker.width / 2
  const x = foot + circle.x
  const y = lay.floor + circle.y
  const dx = Math.max(0, Math.ceil(circle.radius + 8 - x))
  const dy = Math.max(0, Math.ceil(circle.radius + 8 - y))
  const shifted = { start: path.start + dx, hit: path.hit + dx }
  return {
    circle: { ...circle, x: x + dx, y: y + dy },
    layout: {
      ...lay,
      width: Math.max(lay.width, Math.ceil(x + circle.radius + 8)) + dx,
      height: Math.max(lay.height, Math.ceil(y + circle.radius + 8)) + dy,
      floor: lay.floor + dy,
      attacker: { ...lay.attacker, y: lay.attacker.y + dy, path: { hit: shifted, miss: shifted } },
      target: { ...lay.target, x: lay.target.x + dx, front: lay.target.front + dx, y: lay.target.y + dy },
      contact: contact ? { x: foot + contact.x + dx, y: lay.floor + contact.y + dy } : { x: x + dx, y: y + dy }
    }
  }
}
