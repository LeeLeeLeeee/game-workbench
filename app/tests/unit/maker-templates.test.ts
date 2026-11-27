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
  it('has seven cards, 빈 뼈대 last', () => {
    expect(TEMPLATE_CARDS.map((t) => [t.label, t.body])).toEqual([
      ['사람', 'biped'],
      ['소인', 'biped'],
      ['거인', 'biped'],
      ['네발 동물', 'quadruped'],
      ['거미', 'custom'],
      ['팔다리 없음', 'custom'],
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

  it('gives the spider eight two-bone legs on the torso: one IK chain each, every tip on the ground line, far tips between near tips', () => {
    const sk = generateSkeleton('spider')
    const side = projectSide(sk)
    const legs = [1, 2, 3, 4].flatMap((i) => ['far', 'near'].map((s) => `leg${i}_${s}`))
    expect(Object.keys(side.ik).sort()).toEqual([...legs].sort())
    for (const name of legs) {
      expect(side.ik[name].bones).toEqual([`${name}_up`, `${name}_lo`])
      expect(side.ik[name].end[1], name).toBe(side.groundY)
      const hip = byName('spider', `${name.replace('leg', 'hip')}`)
      expect(hip).toMatchObject({ parent: 'torso', radius: 0, partOf: 'torso', side: name.endsWith('far') ? 'far' : 'near' })
      expect(byName('spider', `${name}_up`)).toMatchObject({ parent: hip.name, group: 'leg', connected: true })
      for (const part of ['up', 'lo']) expect(byName('spider', `${name}_${part}`).radius).toBeGreaterThanOrEqual(2)
    }
    expect(sk.pose).toEqual({})
    // knees 59–60 over the ground (spider anatomy, 2026-11-22)
    expect(side.height).toBeGreaterThanOrEqual(60)
    expect(byName('spider', 'root').partOf).toBe('torso')
    const near = [1, 2, 3, 4].map((i) => side.ik[`leg${i}_near`].end[0])
    const far = [1, 2, 3, 4].map((i) => side.ik[`leg${i}_far`].end[0])
    // Seen from the side z is gone: a far tip right behind a near one would hide it.
    for (const x of far) expect(Math.min(...near.map((n) => Math.abs(n - x)))).toBeGreaterThanOrEqual(8)
  })

  it('pairs the spider legs by anatomy: one root per pair (z apart), the same lengths, every knee over the body, eight legs apart by the ground', () => {
    const sk = generateSkeleton('spider')
    const bone = (name: string) => sk.bones.find((b) => b.name === name)!
    const len = (name: string): number => Math.hypot(...bone(name).tail.map((v, k) => v - bone(name).head[k]))
    for (const i of [1, 2, 3, 4]) {
      // 2026-11-22: a pair hangs from one place on the torso; a far leg moved back root and all hung off the body
      const [near, far] = [bone(`hip${i}_near`), bone(`hip${i}_far`)]
      expect(far.head, `hip${i}`).toEqual(near.head)
      expect([far.tail[0], far.tail[1]], `hip${i}`).toEqual([near.tail[0], near.tail[1]])
      expect(far.tail[2], `hip${i}`).toBe(-near.tail[2])
      expect(near.tail[2]).toBeGreaterThan(0)
      // the far leg is the near one turned round the root: the same two lengths
      for (const part of ['up', 'lo']) expect(Math.abs(len(`leg${i}_near_${part}`) - len(`leg${i}_far_${part}`)), `leg${i} ${part}`).toBeLessThanOrEqual(1)
      for (const s of ['near', 'far']) expect(bone(`leg${i}_${s}_lo`).tail[1], `leg${i}_${s} tip`).toBe(0)
    }
    const side = projectSide(sk)
    const at = (name: string) => side.bones.find((b) => b.name === name)!
    const joints = (leg: string): [number, number][] => [at(`${leg}_up`).pivot, at(`${leg}_lo`).pivot, side.ik[leg].end]
    // legs 1 and 2 reach forward, 3 and 4 back; every knee stands over the top of the body (a Λ, not a table leg)
    const top = Math.min(...side.bones.filter((b) => b.group === 'torso' && b.radius > 0).map((b) => Math.min(b.pivot[1], b.end[1]) - b.radius))
    for (const i of [1, 2, 3, 4]) {
      for (const s of ['near', 'far']) {
        const [root, knee, tip] = joints(`leg${i}_${s}`)
        expect(i <= 2 ? tip[0] > root[0] : tip[0] < root[0], `leg${i}_${s} reach`).toBe(true)
        expect(knee[1], `leg${i}_${s} knee`).toBeLessThan(top)
      }
    }
    // feet front to back: near 1, far 1, near 2, far 2, …
    const tips = [1, 2, 3, 4].flatMap((i) => [side.ik[`leg${i}_near`].end[0], side.ik[`leg${i}_far`].end[0]])
    expect([...tips].sort((a, b) => b - a)).toEqual(tips)
    // 3–12 cells over the ground every leg stands apart: eight runs of leg flesh on each row
    for (let up = 3; up <= 12; up++) {
      const y = side.groundY - up
      const on = (x: number): boolean => Object.keys(side.ik).some((leg) => {
        const { pivot: [ax, ay], end: [bx, by], radius } = at(`${leg}_lo`)
        const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / Math.max(1, (bx - ax) ** 2 + (by - ay) ** 2)))
        return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) <= radius
      })
      let runs = 0
      for (let x = 0; x < side.canvas[0]; x++) if (on(x) && !on(x - 1)) runs++
      expect(runs, `row ${up} over the ground`).toBe(8)
    }
  })

  it('shows every spider leg in the side view: each at least 52 % of its flesh, the parts in front drawn over it', () => {
    const side = projectSide(generateSkeleton('spider'))
    const [w, h] = side.canvas
    const bones = new Map(side.bones.map((b) => [b.name, b]))
    // Each part's flesh as the reference picture draws it: a capsule round every bone of the part, back to front.
    const inside = (name: string, x: number, y: number): boolean => {
      const { pivot: [ax, ay], end: [bx, by], radius } = bones.get(name)!
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / Math.max(1, (bx - ax) ** 2 + (by - ay) ** 2)))
      return radius > 0 && Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) <= radius
    }
    const owner = new Map<number, string>()
    const flesh = new Map<string, number>()
    for (const slot of side.slots) {
      let n = 0
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!slot.bones.some((b) => inside(b, x, y))) continue
          owner.set(y * w + x, slot.name)
          n++
        }
      }
      flesh.set(slot.name, n)
    }
    const shown = (part: string): number => [...owner.values()].filter((v) => v === part).length
    for (const leg of Object.keys(side.ik)) {
      const parts = [`${leg}_up`, `${leg}_lo`]
      const share = parts.reduce((a, p) => a + shown(p), 0) / parts.reduce((a, p) => a + flesh.get(p)!, 0)
      // 2026-11-22 (spider anatomy): a pair hangs from one root, so the far upper bone starts behind the near one and far 3
      // also passes behind the near lower bone and the abdomen: 52.7 % at best while legs 3 still reach back (55 % before,
      // when far legs were moved back root and all, off the body)
      expect(share, leg).toBeGreaterThanOrEqual(0.52)
    }
  })

  it('cuts the spider into 19 parts: far legs, then the body, then near legs', () => {
    // 2026-11-22: the legs fan out in z, so within a side they are drawn deepest first (drawOrder), not leg by leg
    const legs = (side: 'far' | 'near') => [1, 2, 3, 4].flatMap((i) => [`leg${i}_${side}_lo`, `leg${i}_${side}_up`]).sort()
    const parts = partNames(projectSide(generateSkeleton('spider')))
    expect(parts).toHaveLength(19)
    expect([...parts.slice(0, 8)].sort()).toEqual(legs('far'))
    expect(parts.slice(8, 11)).toEqual(['abdomen', 'torso', 'head'])
    expect([...parts.slice(11)].sort()).toEqual(legs('near'))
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
