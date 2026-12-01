import { describe, expect, it } from 'vitest'
import { trialLayout } from '../../src/renderer/assets/play/newSkillLayout'
import { hurtList, initialRange } from '../../src/renderer/skills/RangeEditor'
import { DEFAULT_HURTBOX, defaultHurtbox, facingBack, firstContact, hurtAt } from '../../src/renderer/skills/skillRange'
import { deliveryOf } from '../../src/shared/arena'
import { contactPoint, rectangle } from '../../src/shared/arenaGeometry'
import type { CombatBox } from '../../src/shared/combat'
import { TOP_HURTBOX } from '../../src/shared/play/types'
import { attackBoxToFeet, defaultAttackBox, drawnAtBodyHeight, hurtBoxToFeet, newSkill, withDelivery, type SkillFile } from '../../src/shared/playAssets'

// W8-H1: in a top (quarter) view a box is a floor footprint at the feet, not a height on the body. The app's defaults,
// the skill screen's contact line and the first-skill trial follow the game's judgement (W8-H0, G-012, G-014).

/** The game's judgement for a target standing `distance` px straight ahead, facing back (arenaCombat and combat.gd). */
function gameTouches(box: CombatBox, hurt: CombatBox, distance: number): boolean {
  const attack = rectangle(box, { x: 0, y: 0 }, { x: 1, y: 0 }, 'top')
  return contactPoint(attack, rectangle(hurt, { x: distance, y: 0 }, { x: -1, y: 0 }, 'top')) !== null
}
const melee = (box: CombatBox): SkillFile => {
  const skill = newSkill('s', '시험', 'actor', 'attack', 6, 3, 'melee', 'top')
  return { ...skill, hitboxes: [{ id: 'attack', from: 3, to: 3, group: 1, box }] }
}

describe('top-view attack and hurt boxes', () => {
  it('gives a new skill a box at the feet in a top view and keeps the side default', () => {
    expect(defaultAttackBox('top')).toEqual({ x: 8, y: -14, width: 24, height: 28 })
    expect(defaultAttackBox()).toEqual({ x: 8, y: -40, width: 24, height: 28 })
    expect(newSkill('s', '시험', 'actor', 'attack', 6, 3, 'melee', 'top').hitboxes?.[0].box).toEqual({ x: 8, y: -14, width: 24, height: 28 })
    expect(newSkill('s', '시험', 'actor', 'attack', 6, 3, 'melee').hitboxes?.[0].box).toEqual({ x: 8, y: -40, width: 24, height: 28 })
    // The old default hit nothing straight ahead in the game (G-012); the new one does, up to 39.5px.
    expect([0, 20, 39].some((d) => gameTouches(defaultAttackBox(), TOP_HURTBOX, d))).toBe(false)
    expect([20, 39].every((d) => gameTouches(defaultAttackBox('top'), TOP_HURTBOX, d))).toBe(true)
  })

  it('keeps an old (v1) box’s top-view meaning when it moves to the new format, and its side meaning from the side', () => {
    const v1 = { ...newSkill('s', '시험', 'actor', 'attack', 6, 3), hitbox: { x: 6, y: -36, width: 30, height: 20 } }
    // The game read a v1 box centred on the aim line in a top view.
    expect(withDelivery(v1, 'melee', 'top').hitboxes?.[0].box).toEqual({ x: 6, y: -10, width: 30, height: 20 })
    expect(withDelivery(v1, 'melee', 'side').hitboxes?.[0].box).toEqual({ x: 6, y: -36, width: 30, height: 20 })
  })

  it('gives a boxless skill the floor default in a top view, or the box it had before', () => {
    const projectile = withDelivery(newSkill('s', '시험', 'actor', 'attack', 6, 3, 'melee', 'top'), 'projectile', 'top')
    expect(projectile.hitboxes).toEqual([])
    // Read from disk a boxless v2 skill carries the side default as its single-box preview.
    expect(withDelivery({ ...projectile, hitbox: defaultAttackBox() }, 'melee', 'top').hitboxes?.[0].box).toEqual(defaultAttackBox('top'))
    expect(withDelivery({ ...projectile, hitbox: { x: 0, y: -14, width: 40, height: 28 } }, 'melee', 'top').hitboxes?.[0].box).toEqual({ x: 0, y: -14, width: 40, height: 28 })
  })

  it('finds boxes drawn at body height and puts them on the floor', () => {
    expect(drawnAtBodyHeight({ x: 8, y: -40, width: 24, height: 28 })).toBe(true)
    expect(drawnAtBodyHeight({ x: -12, y: -30, width: 24, height: 30 })).toBe(true)
    expect(drawnAtBodyHeight({ x: 0, y: -14, width: 40, height: 28 })).toBe(false)
    expect(attackBoxToFeet({ x: 8, y: -40, width: 24, height: 28 })).toEqual({ x: 8, y: -14, width: 24, height: 28 })
    // The hurt box saved from the side picture (G-014) becomes the game's own feet default.
    expect(hurtBoxToFeet({ x: -12, y: -31, width: 24, height: 30 })).toEqual(TOP_HURTBOX)
    // With that box the boss's slam reached 53px to one side; at the feet it stops at 35.5px (W8-H0).
    const slam = { x: 0, y: -25, width: 65, height: 50 }
    const side = (hurt: CombatBox, lateral: number): boolean => {
      const target = { x: 40, y: lateral }, len = Math.hypot(40, lateral)
      return contactPoint(rectangle(slam, { x: 0, y: 0 }, { x: 1, y: 0 }, 'top'), rectangle(hurt, target, { x: -40 / len, y: -lateral / len }, 'top')) !== null
    }
    expect(side({ x: -12, y: -31, width: 24, height: 30 }, -50)).toBe(true)
    expect(side(hurtBoxToFeet({ x: -12, y: -31, width: 24, height: 30 }), -50)).toBe(false)
  })

  it('uses the feet default for a target with no hurt box, from the editor to the trial', () => {
    expect(defaultHurtbox('top')).toEqual(TOP_HURTBOX)
    expect(defaultHurtbox()).toEqual(DEFAULT_HURTBOX)
    expect(hurtAt(undefined, 0, 'top')).toEqual([{ box: TOP_HURTBOX, fallback: true }])
    const target = { character: 'bat', title: '박쥐', motion: null }
    expect(hurtList(target, initialRange(melee(defaultAttackBox('top'))), 'top').boxes[0].box).toEqual(TOP_HURTBOX)
  })

  it('turns a facing-back target’s box round both ways from above, only front to back from the side', () => {
    const box = { x: -5, y: -3, width: 10, height: 12 }
    expect(facingBack(box, 30)).toEqual({ x: 25, y: -3, width: 10, height: 12 })
    expect(facingBack(box, 30, 'top')).toEqual({ x: 25, y: -9, width: 10, height: 12 })
  })

  it('says the same as the game, straight ahead, in the skill screen’s contact line', () => {
    const boxes = [{ x: 0, y: -14, width: 40, height: 28 }, { x: 4, y: 2, width: 30, height: 10 }, { x: 8, y: -40, width: 24, height: 28 }, { x: 6, y: -6, width: 12, height: 4 }]
    const hurts = [TOP_HURTBOX, { x: -5, y: -3, width: 10, height: 12 }, { x: -12, y: -31, width: 24, height: 30 }, { x: -2, y: 1, width: 6, height: 9 }]
    let hits = 0, misses = 0
    for (const box of boxes) for (const hurt of hurts) for (let d = -20; d <= 80; d += 0.5) {
      const game = gameTouches(box, hurt, d)
      expect(firstContact(melee(box), d, [hurt], undefined, 'top') !== null, `${JSON.stringify(box)} ${JSON.stringify(hurt)} ${d}`).toBe(game)
      if (game) hits++; else misses++
    }
    expect(hits).toBeGreaterThan(100)
    expect(misses).toBeGreaterThan(100)
  })

  it('stands the first-skill trial’s targets in and out of reach with the feet boxes', () => {
    const skill = newSkill('new', '시험', 'actor', 'attack', 8, 4, 'melee', 'top')
    const layout = trialLayout(skill, deliveryOf(skill)!, { frameWidth: 80, frameHeight: 64 }, null, 200, 'top')
    expect(layout.attacks).toEqual([{ x: 8, y: -14, width: 24, height: 28 }])
    expect(layout.targets.map((target) => target.hit)).toEqual([true, false])
    // The side trial would have stood the body box at body height, where the game never touches it.
    for (const target of layout.targets) expect(gameTouches(layout.attacks[0], TOP_HURTBOX, target.foot)).toBe(target.hit)
  })
})
