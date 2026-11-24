import { describe, expect, it } from 'vitest'
import { ON_END, limbRadius, placeBone, pointOnBone } from '../../src/renderer/assets/maker/placeBone'
import { generateSkeleton } from '../../src/shared/maker/templates'
import { length, sub, type Vec3 } from '../../src/shared/maker/vec3'

describe('placeBone (뼈 추가 놓기, 2026-11-22)', () => {
  const sk = generateSkeleton('human')
  const parent = sk.bones.find((b) => b.group === 'arm' && b.side === 'near') ?? sk.bones[1]

  it('starts on the parent end connected, and takes the parent side and group', () => {
    const tail: Vec3 = [parent.tail[0] + 6, parent.tail[1] - 2, parent.tail[2]]
    const r = placeBone(sk, parent.name, parent.tail, tail)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const made = r.value.skeleton.bones.find((b) => b.name === r.value.name)
    expect(made).toMatchObject({ parent: parent.name, connected: true, side: parent.side, group: parent.group, head: parent.tail, tail })
    expect(r.value.skeleton.bones).toHaveLength(sk.bones.length + 1)
  })

  it('starts part way along the parent unconnected, the parent unchanged', () => {
    const head = pointOnBone(parent.head, parent.tail, 0.5)
    expect(length(sub(head, parent.tail))).toBeGreaterThan(ON_END)
    const tail: Vec3 = [head[0] + 5, head[1] + 5, head[2]]
    const r = placeBone(sk, parent.name, head, tail)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const made = r.value.skeleton.bones.find((b) => b.name === r.value.name)
    expect(made?.connected).toBe(false)
    expect(made?.head.map((v) => Math.round(v * 100) / 100)).toEqual(head.map((v) => Math.round(v * 100) / 100))
    expect(r.value.skeleton.bones.find((b) => b.name === parent.name)).toEqual(sk.bones.find((b) => b.name === parent.name))
  })

  it('refuses an end on the start, and an unknown parent', () => {
    expect(placeBone(sk, parent.name, parent.tail, parent.tail).ok).toBe(false)
    expect(placeBone(sk, 'nope', parent.tail, [0, 0, 0]).ok).toBe(false)
  })

  it('takes the flesh it is given; a new limb starts as thick as the legs, 2px without legs', () => {
    const tail: Vec3 = [parent.tail[0] + 6, parent.tail[1] - 2, parent.tail[2]]
    const r = placeBone(sk, parent.name, parent.tail, tail, 3)
    expect(r.ok && r.value.skeleton.bones.find((b) => b.name === r.value.name)?.radius).toBe(3)
    const spider = generateSkeleton('spider')
    expect(limbRadius(spider.bones)).toBe(2)
    expect(limbRadius(spider.bones.filter((b) => b.group !== 'leg'))).toBe(2)
  })
})
