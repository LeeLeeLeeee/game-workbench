// Side view and reference picture (architecture §3-6, §6-1).
import { describe, expect, it } from 'vitest'
import { posedBones, projectSide, turnedSkeleton } from '../../src/shared/maker/projection'
import { applyPosePreset, attachWeapon, moveJoint, rotateBone, setBoneMeta, type Skeleton } from '../../src/shared/maker/skeleton3d'
import type { Result } from '../../src/shared/maker/result'
import { REF_COLORS, referencePixels } from '../../src/shared/maker/stickFigure'
import { generateSkeleton } from '../../src/shared/maker/templates'
import { quatFromAxisAngle } from '../../src/shared/maker/vec3'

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

  it('reads the bend from the side view when the knee is bent', () => {
    const r = rotateBone(generateSkeleton('human'), 'leg_near_lo', quatFromAxisAngle([0, 0, 1], 40))
    if (!r.ok) throw new Error('rotate')
    expect(projectSide(r.value).ik.leg_near.bend).toBe(-1)
  })

  it('moves the pivots when the pose turns a bone', () => {
    const r = rotateBone(generateSkeleton('human'), 'arm_near_up', quatFromAxisAngle([0, 0, 1], 90))
    if (!r.ok) throw new Error('rotate')
    const pivot = (side: typeof human) => side.bones.find((b) => b.name === 'arm_near_lo')!.pivot
    expect(pivot(projectSide(r.value))).not.toEqual(pivot(human))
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

  it('draws the far side darker, behind the near side', () => {
    const fig2 = referencePixels(human)
    expect(new Set(fig2.pixels.map((p) => p.tone))).toEqual(new Set(['flesh_far', 'flesh_near', 'bone_far', 'bone_near', 'joint']))
    const farHand = human.bones.find((b) => b.name === 'arm_far_lo')!.end
    expect(fig2.pixels.find((p) => p.x === farHand[0] && p.y === farHand[1])?.tone).toBe('bone_far')
    expect(fig2.pixels.find((p) => p.x === farHand[0] - 1 && p.y === farHand[1])?.tone).toBe('flesh_far')
    expect(REF_COLORS).toEqual({ flesh_far: '#8c8c8c', flesh_near: '#c8c8c8', bone_far: '#202020', bone_near: '#202020', weapon: '#2a6fdb', joint: '#d02020' })
  })

  it('draws a weapon line blue and nothing else, on top of any bone line, and the gap from the hand to a loose weapon in the bone colour', () => {
    const tones = referencePixels(armed).pixels
    const w = armed.bones.find((b) => b.name === 'weapon')!
    // Every blue pixel is on the weapon's line; the hand (its pivot) stays a red joint.
    const offLine = (x: number, y: number, [ax, ay]: [number, number], [bx, by]: [number, number]): number =>
      Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay)
    const blue = tones.filter((p) => p.tone === 'weapon')
    expect(blue.length).toBeGreaterThan(2)
    for (const p of blue) expect(offLine(p.x, p.y, w.pivot, w.end)).toBeLessThan(1)
    expect(tones.find((p) => p.x === w.end[0] && p.y === w.end[1])?.tone).toBe('weapon')
    expect(tones.find((p) => p.x === w.pivot[0] && p.y === w.pivot[1])?.tone).toBe('joint')
    expect(referencePixels(human).pixels.some((p) => p.tone === 'weapon')).toBe(false)
    // A later bone on the same pixels does not hide the weapon: weapons are drawn last.
    const covered = { ...armed, bones: [...armed.bones, { ...w, name: 'cover', group: 'other' as const }] }
    expect(referencePixels(covered).pixels.find((p) => p.x === w.end[0] && p.y === w.end[1])?.tone).toBe('weapon')
    // Off the hand (6px down in the assembly pose): the weapon is blue, the gap from the forearm's end is a bone line.
    let loose = value(setBoneMeta(value(attachWeapon(generateSkeleton('human'))), 'weapon', { connected: false }))
    const head = loose.bones.find((b) => b.name === 'weapon')!.head
    loose = value(moveJoint(loose, 'weapon', 'head', [head[0], head[1] - 6, head[2]], false))
    const side = projectSide(loose)
    const hand = side.bones.find((b) => b.name === 'arm_near_lo')!.end
    const lw = side.bones.find((b) => b.name === 'weapon')!
    const pixels = referencePixels(side).pixels
    const looseBlue = pixels.filter((p) => p.tone === 'weapon')
    expect(looseBlue.length).toBeGreaterThan(2)
    for (const p of looseBlue) expect(offLine(p.x, p.y, lw.pivot, lw.end)).toBeLessThan(1)
    const mid = [Math.round((hand[0] + lw.pivot[0]) / 2), Math.round((hand[1] + lw.pivot[1]) / 2)]
    expect(Math.hypot(lw.pivot[0] - hand[0], lw.pivot[1] - hand[1])).toBeGreaterThan(3)
    expect(pixels.find((p) => p.x === mid[0] && p.y === mid[1])?.tone).toBe('bone_near')
  })

  it('lists each pixel once, sorted', () => {
    const keys = fig.pixels.map((p) => p.y * fig.width + p.x)
    expect(keys).toEqual([...new Set(keys)].sort((a, b) => a - b))
  })
})

describe('turnedSkeleton (8방향)', () => {
  const sk = value(attachWeapon(generateSkeleton('human')))
  const at = (t: Skeleton, name: string) => t.bones.find((b) => b.name === name)!

  it('keeps the posed skeleton at yaw 0 (moved to its middle), with no pose of its own: the same side picture', () => {
    const t = turnedSkeleton(sk, 0)
    expect(t.pose).toEqual({})
    const dx = t.bones[0].head[0] - posedBones(sk)[0].head[0]
    t.bones.forEach((b, i) => expect(b.head[0] - posedBones(sk)[i].head[0]).toBeCloseTo(dx, 1))
    expect(t.bones.map((b) => b.head[1])).toEqual(posedBones(sk).map((b) => b.head[1]))
    expect(referencePixels(projectSide(t))).toEqual(referencePixels(projectSide(sk)))
  })

  it('shades by depth from the middle: moving the whole skeleton does not change a direction picture', () => {
    const four = generateSkeleton('quadruped')
    const moved = { ...four, bones: four.bones.map((b) => ({ ...b, head: [b.head[0] + 100, b.head[1], b.head[2]] as typeof b.head, tail: [b.tail[0] + 100, b.tail[1], b.tail[2]] as typeof b.tail })) }
    expect(referencePixels(projectSide(turnedSkeleton(moved, 90)))).toEqual(referencePixels(projectSide(turnedSkeleton(four, 90))))
  })

  it('faces the viewer at −90: the forward near arm comes near, the far arm goes far, the back view is its mirror', () => {
    const front = turnedSkeleton(sk, -90)
    const back = turnedSkeleton(sk, 90)
    expect([at(front, 'arm_near_lo').side, at(front, 'arm_far_lo').side]).toEqual(['near', 'far'])
    expect([at(back, 'arm_near_lo').side, at(back, 'arm_far_lo').side]).toEqual(['far', 'near'])
    for (const b of front.bones) expect(at(back, b.name).head[0]).toBeCloseTo(-b.head[0], 1)
    // Upright: the feet stay on the ground and the canvas keeps its height.
    expect(projectSide(front).height).toBe(projectSide(sk).height)
    expect(projectSide(front).canvas[1]).toBe(projectSide(sk).canvas[1])
  })
})
