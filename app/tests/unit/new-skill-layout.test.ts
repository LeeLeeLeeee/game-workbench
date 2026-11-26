import { describe, expect, it } from 'vitest'
import { deliveryOf, type Delivery } from '../../src/shared/arena'
import { newSkill } from '../../src/shared/playAssets'
import { trialLayout, trialScale } from '../../src/renderer/assets/play/newSkillLayout'

const frame = { frameWidth: 80, frameHeight: 64 }

function scene(kind: Delivery['kind']) {
  const skill = newSkill('new', '시험', 'actor', 'attack', 8, 4, kind)
  const delivery = deliveryOf(skill)!
  return { skill, delivery, layout: trialLayout(skill, delivery, frame, null) }
}

describe('first skill trial layout', () => {
  it.each(['melee', 'dash'] as const)('%s attack and body boxes use the drawn feet', (kind) => {
    const { layout, skill } = scene(kind)
    const distance = kind === 'dash' ? skill.combat!.dashDistance : 0
    expect(layout.attacks).toEqual([{ ...skill.hitbox, x: skill.hitbox.x + distance }])
    expect(layout.targets.map((target) => target.hit)).toEqual([true, false])
  })

  it('mirrors an authored body around its foot and places the outside body one pixel beyond the attack', () => {
    const { skill, delivery } = scene('melee')
    const body = { x: -30, y: -20, width: 9, height: 12 }
    const layout = trialLayout(skill, delivery, frame, { sheet: frame, hurtboxes: [{ id: 'body', from: 0, to: 0, box: body }] })
    const [inside, outside] = layout.targets
    expect(inside.boxes[0].x - inside.foot).toBe(-body.x - body.width)
    expect(inside.hit).toBe(true)
    expect(outside.boxes[0].x).toBe(skill.hitbox.x + skill.hitbox.width + 1)
    expect(outside.hit).toBe(false)
  })

  it('places the wall midway along the full flight and the target behind it', () => {
    const { layout, delivery } = scene('projectile')
    expect(layout.flight).toBe(delivery.speed * delivery.lifetimeMs / 1000)
    expect(layout.wall).toBe(layout.flight / 2)
    expect(layout.targets).toHaveLength(1)
    expect(layout.targets[0].boxes[0].x).toBeGreaterThan(layout.wall!)
    expect(layout.attacks).toEqual([])
  })

  it('places bodies on opposite sides of the circular area boundary', () => {
    const { layout, delivery } = scene('area')
    expect(layout.area?.radius).toBe(delivery.radius)
    expect(layout.targets.map((target) => target.hit)).toEqual([true, false])
    expect(layout.attacks).toEqual([])
  })

  it('fits flight at the largest integer scale and uses fractional scale below 1×', () => {
    const content = { x: 0, y: 0, width: 180, height: 80 }
    expect(trialScale(content, 1000, 500, true)).toBe(5)
    expect(trialScale(content, 1000, 500, false)).toBe(3)
    expect(trialScale(content, 90, 500, true)).toBe(0.5)
  })
})
