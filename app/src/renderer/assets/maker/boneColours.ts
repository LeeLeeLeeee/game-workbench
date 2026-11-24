// Flesh colours of the skeleton editor (2026-11-22): every pane drew the same pale flesh, so which bone was which
// could not be told apart. Screen only: nothing here reaches spec.json or skeleton-ref.png.
import type { Bone } from '../../../shared/maker/skeleton3d'

/** 가지별: a hue per branch off the torso, lighter down the branch; 뼈마다: a hue per bone. */
export type ColourMode = 'branch' | 'bone'

/** Hues in a fixed order, far apart and readable on the midnight stage. */
const HUES = [4, 210, 130, 38, 275, 185, 330, 58, 100, 235, 18, 160]
/** A weapon stays the editor's weapon blue. */
const WEAPON = 0x6aa8ff

function hsl(h: number, s: number, l: number): number {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return (f(0) << 16) | (f(8) << 8) | f(4)
}

/** Mixed towards white by `t` (0–1): a hovered bone. */
export function lighten(colour: number, t: number): number {
  const mix = (shift: number): number => {
    const c = (colour >> shift) & 255
    return Math.round(c + (255 - c) * t)
  }
  return (mix(16) << 16) | (mix(8) << 8) | mix(0)
}

export const cssColour = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`

/** The far twin takes the near one's hue: leg1_far_up and leg1_near_up are one pair. */
const pairKey = (name: string): string => name.replace(/far/g, 'near')

const isTrunk = (b: Pick<Bone, 'parent' | 'group'>): boolean => b.parent === null || b.group === 'torso'

/** Greys for the trunk's fleshy middle bones (the spider's abdomen and torso, the beast's spine and chest), in order. */
const TRUNK_FLESH = [0.56, 0.72, 0.46, 0.64]

/**
 * Colour per bone name. 가지별: the torso (and the root) grey, each fleshy middle bone of it its own grey; each branch hanging from it (a limb, the tail, the head)
 * one hue, a step lighter for each bone further from the torso; a near/far pair one hue, the far one darker.
 * 뼈마다: every bone its own hue, the far side darker.
 */
export function boneColours(bones: readonly Pick<Bone, 'name' | 'parent' | 'side' | 'group' | 'radius'>[], mode: ColourMode): Map<string, number> {
  const byName = new Map(bones.map((b) => [b.name, b]))
  const out = new Map<string, number>()
  const dark = (b: Pick<Bone, 'side'>): number => (b.side === 'far' ? 0.6 : 1)
  if (mode === 'bone') {
    // Past the twelfth bone the hues come round again a step lighter or darker, so no two bones share a colour.
    const laps = [0.58, 0.72, 0.46]
    bones.forEach((b, i) => {
      const lap = laps[Math.floor(i / HUES.length) % laps.length]
      out.set(b.name, b.group === 'weapon' ? WEAPON : hsl(HUES[i % HUES.length], 0.7, lap * dark(b)))
    })
    return out
  }
  const hues = new Map<string, number>()
  let fleshy = 0
  for (const b of bones) {
    if (b.group === 'weapon') {
      out.set(b.name, WEAPON)
      continue
    }
    if (isTrunk(b)) {
      const middle = b.side === 'center' && b.radius > 0 ? TRUNK_FLESH[fleshy++ % TRUNK_FLESH.length] : null
      out.set(b.name, hsl(0, 0, middle ?? (b.side === 'far' ? 0.42 : b.side === 'near' ? 0.74 : 0.6)))
      continue
    }
    // Up to the bone hanging from the torso: the branch root, and how far down the branch this bone is.
    let root = b
    let depth = 0
    for (let up = byName.get(root.parent ?? ''); up !== undefined && !isTrunk(up); up = byName.get(root.parent ?? '')) {
      root = up
      depth++
    }
    const key = pairKey(root.name)
    if (!hues.has(key)) hues.set(key, HUES[hues.size % HUES.length])
    out.set(b.name, hsl(hues.get(key) ?? 0, 0.7, Math.min(0.8, 0.5 + 0.1 * depth) * dark(b)))
  }
  return out
}
