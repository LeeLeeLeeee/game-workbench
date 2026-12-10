// Side view and reference picture (architecture §3-6, §6-1).
import { describe, expect, it } from 'vitest'
import { posedBones, projectSide, turnedSkeleton } from '../../src/shared/maker/projection'
import { applyPosePreset, attachWeapon, type Skeleton } from '../../src/shared/maker/skeleton3d'
import type { Result } from '../../src/shared/maker/result'
import { referencePixels } from '../../src/shared/maker/stickFigure'
import { generateSkeleton } from '../../src/shared/maker/templates'

const value = (r: Result<Skeleton>): Skeleton => {
  if (!r.ok) throw new Error(r.problems[0].message)
  return r.value
}
const human = projectSide(generateSkeleton('human'))
/** After 무기 붙이기. */
const armed = projectSide(value(attachWeapon(generateSkeleton('human'))))

describe('projectSide', () => {
  it('is the same JSON for the same skeleton', () => {
    expect(JSON.stringify(projectSide(generateSkeleton('quadruped')))).toBe(JSON.stringify(projectSide(generateSkeleton('quadruped'))))
  })

  it('gives the human skeleton the old 96 × 84 canvas', () => {
    expect([human.canvas, human.groundY, human.height]).toEqual([[96, 84], 82, 64])
    expect(human.bones.map((b) => [b.name, b.parent])).toEqual(generateSkeleton('human').bones.map((b) => [b.name, b.parent]))
  })

  it('draws far arm, far leg, body, near leg, near arm, weapon, back to front: one slot per part', () => {
    expect(armed.slots.map((s) => s.name)).toEqual([
      'arm_far_lo',
      'arm_far_up',
      'foot_far',
      'leg_far_lo',
      'leg_far_up',
      'torso',
      'head',
      'foot_near',
      'leg_near_lo',
      'leg_near_up',
      'arm_near_up',
      'arm_near_lo',
      'weapon'
    ])
    expect(armed.slots.every((s) => s.bone === s.name && s.part === s.name)).toBe(true)
    expect(human.slots.map((s) => s.name)).toEqual(armed.slots.map((s) => s.name).filter((n) => n !== 'weapon'))
  })

  it('lists the bones that form each part, and the part of each bone', () => {
    const bones = Object.fromEntries(human.slots.map((s) => [s.name, s.bones]))
    expect(bones.torso).toEqual(['root', 'torso', 'shoulder_far', 'shoulder_near', 'hip_far', 'hip_near'])
    expect(bones.head).toEqual(['neck', 'head'])
    expect(bones.arm_near_lo).toEqual(['arm_near_lo'])
    expect(human.bones.filter((b) => b.part !== b.name).map((b) => [b.name, b.part])).toEqual([
      ['root', 'torso'],
      ['neck', 'head'],
      ['shoulder_far', 'torso'],
      ['shoulder_near', 'torso'],
      ['hip_far', 'torso'],
      ['hip_near', 'torso']
    ])
    expect(human.bones.find((b) => b.name === 'torso')?.radius).toBe(6.4)
  })

  it('puts the unposed view in the same canvas: arms hanging, feet on the ground line', () => {
    const { pivots, ends } = human.rest
    expect(Object.keys(pivots)).toEqual(human.bones.map((b) => b.name))
    expect(Object.keys(ends)).toEqual(Object.keys(human.ik))
    expect(pivots.arm_near_lo[0]).toBe(pivots.arm_near_up[0])
    expect(ends.arm_near[0]).toBe(pivots.arm_near_up[0])
    expect(ends.leg_near).toEqual([pivots.leg_near_up[0], human.groundY - 3])
    expect(pivots.head[1]).toBe(human.groundY - 55)
    // Without a pose the rest view is the side view itself.
    const still = applyPosePreset(generateSkeleton('human'), 'rest')
    if (!still.ok) throw new Error('rest')
    const side = projectSide(still.value)
    expect(side.rest.pivots).toEqual(Object.fromEntries(side.bones.map((b) => [b.name, b.pivot])))
  })

  it('finds the IK chains with knees forward and both elbows back', () => {
    const chains = (side: typeof human) => Object.entries(side.ik).map(([name, c]) => [name, ...c.bones, c.bend])
    expect(chains(human)).toEqual([
      ['arm_far', 'arm_far_up', 'arm_far_lo', -1],
      ['arm_near', 'arm_near_up', 'arm_near_lo', -1],
      ['leg_far', 'leg_far_up', 'leg_far_lo', 1],
      ['leg_near', 'leg_near_up', 'leg_near_lo', 1]
    ])
    expect(human.ik.leg_near.end).toEqual(human.bones.find((b) => b.name === 'leg_near_lo')!.end)
    expect(chains(projectSide(generateSkeleton('quadruped')))).toEqual([
      ['fl_far', 'fl_far_up', 'fl_far_lo', -1],
      ['fl_near', 'fl_near_up', 'fl_near_lo', -1],
      ['hl_far', 'hl_far_thigh', 'hl_far_shin', 1],
      ['hl_near', 'hl_near_thigh', 'hl_near_shin', 1]
    ])
  })

})

describe('referencePixels', () => {
  const still = applyPosePreset(generateSkeleton('human'), 'rest')
  if (!still.ok) throw new Error('rest')
  const side = projectSide(still.value)
  const fig = referencePixels(side)
  const at = (x: number, y: number) => fig.pixels.find((p) => p.x === x && p.y === y)
  const bone = (name: string) => side.bones.find((b) => b.name === name)!

  it('is the canvas size and marks the joints on top', () => {
    expect([fig.width, fig.height]).toEqual(side.canvas)
    expect(at(...bone('head').pivot)?.tone).toBe('joint')
    expect(at(...bone('arm_near_lo').pivot)?.tone).toBe('joint')
  })

  it('draws bone lines over the flesh, the flesh as wide as the radius', () => {
    const [x, y] = bone('torso').pivot
    expect(at(x, y - 4)?.tone).toBe('bone_near')
    // torso radius 6.4: 6 pixels to either side are flesh, the 7th is not.
    expect([at(x - 6, y - 4)?.tone, at(x + 6, y - 4)?.tone, at(x + 7, y - 4)]).toEqual(['flesh_near', 'flesh_near', undefined])
  })

  it('keeps the head flesh between the neck and the crown', () => {
    const head = bone('head')
    expect(head.end).toEqual([head.end[0], side.groundY - 64])
    expect(at(head.end[0], head.end[1])).toBeDefined()
    expect(at(head.end[0], head.end[1] - 1)).toBeUndefined()
    expect(at(head.end[0] + 4, head.end[1] + 4)?.tone).toBe('flesh_near')
  })

  it('draws the legs down to the ground line and nothing below it', () => {
    expect(fig.pixels.some((p) => p.y === side.groundY)).toBe(true)
    expect(fig.pixels.every((p) => p.y <= side.groundY)).toBe(true)
  })

  it('lists each pixel once, sorted', () => {
    const keys = fig.pixels.map((p) => p.y * fig.width + p.x)
    expect(keys).toEqual([...new Set(keys)].sort((a, b) => a - b))
  })
})


it('turns the quarter front to the upper right while preserving the posed limb lengths', () => {
  const skeleton = generateSkeleton('human')
  const before = posedBones(skeleton)
  const after = turnedSkeleton(skeleton, 90)
  const toe = after.bones.find(bone => bone.name === 'foot_near')!
  const dx = toe.tail[0] - toe.head[0]
  const dz = toe.tail[2] - toe.head[2]
  expect((dx - dz) / Math.SQRT2).toBeGreaterThan(0)
  expect((dx + dz) / Math.SQRT2).toBeLessThan(0)
  after.bones.forEach((bone, index) => {
    const length = ({ head, tail }: Skeleton['bones'][number]) => Math.hypot(...tail.map((value, axis) => value - head[axis]))
    expect(Math.abs(length(bone) - length(before[index]))).toBeLessThan(0.02)
  })
})
