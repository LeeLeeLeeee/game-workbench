import { describe, expect, it } from 'vitest'
import { boneColours, lighten } from '../../src/renderer/assets/maker/boneColours'
import { generateSkeleton } from '../../src/shared/maker/templates'

const channels = (c: number): number[] => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
const grey = (c: number): boolean => new Set(channels(c)).size === 1
const light = (c: number): number => channels(c).reduce((a, b) => a + b, 0)
/** The hue as the largest channel's index plus the order of the others: enough to tell two hues apart here. */
const hueOf = (c: number): string => channels(c).map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i).join('')

describe('boneColours (뼈대 편집기 살 색, 2026-11-22)', () => {
  const spider = generateSkeleton('spider').bones
  const human = generateSkeleton('human').bones

  it('가지별: the torso grey, a hue per leg pair, the far twin darker and the lower bone lighter', () => {
    const c = boneColours(spider, 'branch')
    expect(spider.every((b) => c.has(b.name))).toBe(true)
    for (const b of spider.filter((x) => x.group === 'torso' || x.parent === null)) expect(grey(c.get(b.name) ?? 0)).toBe(true)
    const pairs = [1, 2, 3, 4].map((n) => c.get(`leg${n}_near_up`) ?? 0)
    expect(new Set(pairs).size).toBe(4)
    for (const n of [1, 2, 3, 4]) {
      const near = c.get(`leg${n}_near_up`) ?? 0
      const far = c.get(`leg${n}_far_up`) ?? 0
      expect(hueOf(far)).toBe(hueOf(near))
      expect(light(far)).toBeLessThan(light(near))
      expect(light(c.get(`leg${n}_near_lo`) ?? 0)).toBeGreaterThan(light(near))
    }
  })

  it('가지별: the fleshy middle of the trunk is told apart (spider abdomen and torso, beast root, spine and chest)', () => {
    const c = boneColours(spider, 'branch')
    expect(grey(c.get('abdomen') ?? 0)).toBe(true)
    expect(light(c.get('abdomen') ?? 0)).not.toBe(light(c.get('torso') ?? 0))
    const beast = generateSkeleton('quadruped').bones
    const b = boneColours(beast, 'branch')
    expect(new Set(['root', 'spine', 'chest'].map((n) => b.get(n))).size).toBe(3)
    // A trunk bone without flesh (the spider's root, a leg root) keeps its side's grey.
    expect(c.get('root')).toBe(0x999999)
  })

  it('뼈마다: no two bones of one side share a colour', () => {
    for (const bones of [spider, human]) {
      const c = boneColours(bones, 'bone')
      expect(new Set(bones.map((b) => c.get(b.name))).size).toBe(bones.length)
    }
  })

  it('a hovered colour is lighter, never past white', () => {
    expect(lighten(0x204060, 0.3)).toBeGreaterThan(0x204060)
    expect(lighten(0xffffff, 0.5)).toBe(0xffffff)
  })
})
