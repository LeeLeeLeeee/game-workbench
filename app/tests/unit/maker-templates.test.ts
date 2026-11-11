// Template generators (architecture §3-2, §6-1): fixed outputs, valid skeletons, the reference pose.
import { describe, expect, it } from 'vitest'
import { partNames, posedBones, projectSide, type Point } from '../../src/shared/maker/projection'
import { attachWeapon, validateSkeleton, type Skeleton } from '../../src/shared/maker/skeleton3d'
import { TEMPLATE_CARDS, TEMPLATE_IDS, generateSkeleton } from '../../src/shared/maker/templates'

const byName = (id: (typeof TEMPLATE_IDS)[number], name: string) => generateSkeleton(id).bones.find((b) => b.name === name)!
/** The template with 무기 붙이기 pressed. */
const armed = (id: (typeof TEMPLATE_IDS)[number]): Skeleton => {
  const r = attachWeapon(generateSkeleton(id))
  if (!r.ok) throw new Error(r.problems[0].message)
  return r.value
}

describe('generateSkeleton', () => {
  it('has five cards, 빈 뼈대 last', () => {
    expect(TEMPLATE_CARDS.map((t) => [t.label, t.body])).toEqual([
      ['사람', 'biped'],
      ['소인', 'biped'],
      ['거인', 'biped'],
      ['네발 동물', 'quadruped'],
      ['빈 뼈대', 'custom']
    ])
  })

  it.each(TEMPLATE_IDS)('%s matches the fixed snapshot and comes out the same twice', (id) => {
    expect(JSON.stringify(generateSkeleton(id))).toBe(JSON.stringify(generateSkeleton(id)))
    expect(generateSkeleton(id)).toMatchSnapshot()
  })

  it.each(TEMPLATE_IDS)('%s has no problem at all', (id) => {
    expect(validateSkeleton(generateSkeleton(id))).toEqual({ broken: [], notReady: [], warnings: [] })
  })

  it('names the two-leg bones like rig.json, plus neck, shoulders and hips; no weapon until 무기 붙이기', () => {
    expect(generateSkeleton('human').bones.map((b) => b.name)).toEqual([
      'root',
      'torso',
      'neck',
      'head',
      'shoulder_far',
      'arm_far_up',
      'arm_far_lo',
      'shoulder_near',
      'arm_near_up',
      'arm_near_lo',
      'hip_far',
      'leg_far_up',
      'leg_far_lo',
      'foot_far',
      'hip_near',
      'leg_near_up',
      'leg_near_lo',
      'foot_near'
    ])
  })

  it('joins shoulders and hips to the spine: limbs hang from them, connected, and they are part of the torso', () => {
    for (const id of ['human', 'small', 'giant'] as const) {
      const torso = byName(id, 'torso')
      const root = byName(id, 'root')
      for (const side of ['far', 'near'] as const) {
        const shoulder = byName(id, `shoulder_${side}`)
        const hip = byName(id, `hip_${side}`)
        expect(shoulder).toMatchObject({ parent: 'torso', head: torso.tail, connected: true, group: 'torso', side, radius: 0, partOf: 'torso' })
        expect(hip).toMatchObject({ parent: 'root', head: root.head, connected: false, group: 'torso', side, radius: 0, partOf: 'torso' })
        expect(byName(id, `arm_${side}_up`)).toMatchObject({ parent: shoulder.name, head: shoulder.tail, connected: true })
        expect(byName(id, `leg_${side}_up`)).toMatchObject({ parent: hip.name, head: hip.tail, connected: true })
      }
      expect([byName(id, 'neck').partOf, root.partOf]).toEqual(['head', 'torso'])
    }
    const dog = generateSkeleton('quadruped')
    expect(dog.bones.filter((b) => b.partOf !== null).map((b) => [b.name, b.partOf])).toEqual([
      ['root', 'spine'],
      ['chest', 'spine'],
      ['neck', 'head'],
      ['shoulder_far', 'spine'],
      ['shoulder_near', 'spine'],
      ['hip_far', 'spine'],
      ['hip_near', 'spine']
    ])
  })

  it('cuts a two-leg body into 12 parts, 13 with a weapon', () => {
    for (const id of ['human', 'small', 'giant'] as const) {
      const parts = [
        'head',
        'torso',
        'arm_far_up',
        'arm_far_lo',
        'arm_near_up',
        'arm_near_lo',
        'leg_far_up',
        'leg_far_lo',
        'leg_near_up',
        'leg_near_lo',
        'foot_far',
        'foot_near'
      ]
      expect(partNames(projectSide(generateSkeleton(id))).sort()).toEqual([...parts].sort())
      expect(partNames(projectSide(armed(id))).sort()).toEqual([...parts, 'weapon'].sort())
    }
  })

  it.each(['human', 'small', 'giant'] as const)('%s with a weapon has no problem at all', (id) => {
    expect(validateSkeleton(armed(id))).toEqual({ broken: [], notReady: [], warnings: [] })
  })

  it('gives every bone the default flesh of its group', () => {
    expect(generateSkeleton('human').bones.map((b) => [b.name, b.radius])).toEqual([
      ['root', 0],
      ['torso', 6.4],
      ['neck', 2.24],
      ['head', 4.03],
      ['shoulder_far', 0],
      ['arm_far_up', 1.92],
      ['arm_far_lo', 1.92],
      ['shoulder_near', 0],
      ['arm_near_up', 1.92],
      ['arm_near_lo', 1.92],
      ['hip_far', 0],
      ['leg_far_up', 2.56],
      ['leg_far_lo', 2.56],
      ['foot_far', 1.6],
      ['hip_near', 0],
      ['leg_near_up', 2.56],
      ['leg_near_lo', 2.56],
      ['foot_near', 1.6]
    ])
  })

  it('puts far shoulders and hips at −z, near at +z, posed toes on the ground', () => {
    const toe = (id: (typeof TEMPLATE_IDS)[number], name: string): number => posedBones(generateSkeleton(id)).find((b) => b.name === name)!.tail[1]
    for (const id of ['human', 'small', 'giant'] as const) {
      expect(byName(id, 'arm_far_up').head[2]).toBeLessThan(0)
      expect(byName(id, 'arm_near_up').head[2]).toBeGreaterThan(0)
      expect(byName(id, 'leg_far_up').head[2]).toBeLessThan(0)
      expect(byName(id, 'leg_near_up').head[2]).toBeGreaterThan(0)
      expect(toe(id, 'foot_far')).toBeCloseTo(0, 1)
      expect(toe(id, 'foot_near')).toBeCloseTo(0, 1)
    }
    // The lowest foot stands at 0; with legs spread the others may float a fraction of a pixel.
    expect(toe('quadruped', 'hl_far_foot')).toBeLessThan(0.5)
    expect(byName('empty', 'root')).toMatchObject({ head: [0, 0, 0], tail: [0, 16, 0], group: 'torso', side: 'center' })
  })

  it('starts in a pose where the side view shows both legs and arms apart, feet on the ground line', () => {
    for (const id of ['human', 'small', 'giant'] as const) {
      const side = projectSide(generateSkeleton(id))
      const end = (name: string) => side.bones.find((b) => b.name === name)!.end
      expect(end('leg_near_lo')[0]).toBeGreaterThan(end('leg_far_lo')[0])
      expect(end('arm_near_lo')[0]).toBeGreaterThan(end('arm_far_lo')[0])
      expect([end('foot_near')[1], end('foot_far')[1]]).toEqual([side.groundY, side.groundY])
    }
  })

  it('holds elbows, forearms, hands, knees, shins, feet and an attached weapon clear of the torso flesh in the side view', () => {
    for (const id of ['human', 'small', 'giant'] as const) {
      const side = projectSide(armed(id))
      const at = (name: string) => side.bones.find((b) => b.name === name)!
      // The body flesh as drawn: every fleshy centre torso bone's capsule (the pelvis has none: it ends at the hip).
      const body = side.bones.filter((b) => b.group === 'torso' && b.side === 'center' && b.radius > 0)
      const gap = (p: Point): number =>
        Math.min(
          ...body.map(({ pivot: [ax, ay], end: [bx, by], radius }) => {
            const t = Math.min(1, Math.max(0, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
            return Math.hypot(p[0] - ax - t * (bx - ax), p[1] - ay - t * (by - ay)) - radius
          })
        )
      // Every point along each lower bone (and the elbow and knee) is further from the body than the bone's own flesh.
      const lower = ['arm_near_lo', 'arm_far_lo', 'leg_near_lo', 'leg_far_lo', 'foot_near', 'foot_far', 'weapon']
      for (const name of lower) {
        const { pivot, end } = at(name)
        const r = Math.max(at(name).radius, 0.5)
        for (let k = 0; k <= 10; k++) {
          const p: Point = [pivot[0] + ((end[0] - pivot[0]) * k) / 10, pivot[1] + ((end[1] - pivot[1]) * k) / 10]
          expect(gap(p), `${id} ${name} ${k}/10`).toBeGreaterThan(r)
        }
      }
      expect(at('arm_near_lo').end[0]).toBeGreaterThan(at('torso').end[0])
      expect(at('arm_far_lo').end[0]).toBeLessThan(at('torso').end[0])
      expect(at('weapon').end[0]).toBeGreaterThan(at('weapon').pivot[0])
      expect(at('weapon').end[1]).toBeGreaterThan(at('weapon').pivot[1])
    }
  })

  it('bends every elbow back and every knee forward in the assembly pose (rig2d bend −1 for arms, 1 for legs)', () => {
    for (const id of ['human', 'small', 'giant'] as const) {
      const ik = projectSide(generateSkeleton(id)).ik
      expect(Object.fromEntries(Object.entries(ik).map(([name, c]) => [name, c.bend])), id).toEqual({ arm_far: -1, arm_near: -1, leg_far: 1, leg_near: 1 })
    }
  })
})
