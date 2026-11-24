// Pure helpers of the skeleton editor (renderer/assets/maker/helpers.ts): 되돌리기/다시, bone list, what the 3D view
// lets the pointer take.
import { describe, expect, it } from 'vitest'
import {
  HISTORY_LIMIT,
  axisStep,
  fleshSegments,
  followSaved,
  isLimbEnd,
  joinHistory,
  jointHandles,
  nearestPick,
  pushHistory,
  redoHistory,
  startHistory,
  treeRows,
  undoHistory,
  type PickCandidate
} from '../../src/renderer/assets/maker/helpers'
import { posedBones } from '../../src/shared/maker/projection'
import { addBone, attachWeapon } from '../../src/shared/maker/skeleton3d'
import { generateSkeleton } from '../../src/shared/maker/templates'
import { length, sub } from '../../src/shared/maker/vec3'

describe('followSaved (spec.json changed outside the editor)', () => {
  const same = (a: number, b: number): boolean => a === b
  const shown = pushHistory(startHistory(1), 2)

  it('reads an outside change in as one more step after this screen saved what it shows', () => {
    const h = followSaved(shown, 3, false, 2, same)
    expect(h).toEqual({ past: [1, 2], present: 3, future: [] })
    // 되돌리기 goes back to what this screen had saved.
    expect(undoHistory(h!).present).toBe(2)
  })

  it('leaves the history while its own edits are on the way, or when nothing differs', () => {
    expect(followSaved(shown, 3, true, 2, same)).toBeNull()
    expect(followSaved(shown, 2, false, 2, same)).toBeNull()
  })

  it('starts over from what is saved after a refused save (it shows what never went through)', () => {
    expect(followSaved(shown, 1, false, 1, same)).toEqual(startHistory(1))
    expect(followSaved(shown, 3, false, null, same)).toEqual(startHistory(3))
  })
})

describe('history', () => {
  it('joins a step into the last one: one undo goes back past both', () => {
    let h = joinHistory(pushHistory(startHistory(1), 2), 3)
    expect(h).toEqual({ past: [1], present: 3, future: [] })
    h = undoHistory(h)
    expect(h.present).toBe(1)
    // Nothing to join yet: a plain step.
    expect(joinHistory(startHistory(1), 2)).toEqual({ past: [1], present: 2, future: [] })
  })

  it('undoes and redoes in order', () => {
    let h = pushHistory(pushHistory(startHistory(1), 2), 3)
    h = undoHistory(h)
    expect(h.present).toBe(2)
    h = undoHistory(h)
    expect(h).toEqual({ past: [], present: 1, future: [2, 3] })
    h = redoHistory(h)
    expect(h).toEqual({ past: [1], present: 2, future: [3] })
  })

  it('a new state drops what was undone', () => {
    const h = pushHistory(undoHistory(pushHistory(startHistory('a'), 'b')), 'c')
    expect(h).toEqual({ past: ['a'], present: 'c', future: [] })
  })

  it('does nothing past either end', () => {
    const h = startHistory(0)
    expect(undoHistory(h)).toBe(h)
    expect(redoHistory(h)).toBe(h)
  })

  it(`keeps at most ${HISTORY_LIMIT} past states`, () => {
    let h = startHistory(0)
    for (let i = 1; i <= HISTORY_LIMIT + 10; i++) h = pushHistory(h, i)
    expect(h.past).toHaveLength(HISTORY_LIMIT)
    expect(h.past[0]).toBe(10)
  })
})

describe('treeRows', () => {
  it('puts each bone under its parent with its depth', () => {
    const rows = treeRows(generateSkeleton('human').bones)
    const at = (name: string): number => rows.findIndex((r) => r.bone.name === name)
    expect(rows[0]).toMatchObject({ bone: { name: 'root' }, depth: 0 })
    expect(rows.find((r) => r.bone.name === 'arm_near_lo')?.depth).toBe(4)
    expect(at('arm_near_lo')).toBe(at('arm_near_up') + 1)
    expect(rows).toHaveLength(generateSkeleton('human').bones.length)
  })

  it('shows an added bone right under its parent', () => {
    const r = addBone(generateSkeleton('human'), 'neck')
    if (!r.ok) throw new Error(JSON.stringify(r.problems))
    const names = treeRows(r.value.bones).map((x) => x.bone.name)
    expect(names.indexOf('bone_1')).toBeGreaterThan(names.indexOf('neck'))
    expect(names.indexOf('bone_1')).toBeLessThan(names.indexOf('arm_far_up'))
  })
})

describe('jointHandles', () => {
  const armed = attachWeapon(generateSkeleton('small'))
  if (!armed.ok) throw new Error('attachWeapon')
  /** 소인 after 무기 붙이기. */
  const small = armed.value

  it('구조: every joint once, each moved by a drag', () => {
    const handles = jointHandles(small.bones, 'build')
    const keys = handles.map((h) => `${h.bone}:${h.end}`)
    expect(new Set(keys).size).toBe(keys.length)
    expect(handles.every((h) => h.drag === 'move')).toBe(true)
    // The hand is the weapon's head (connected), the toe is the foot's own end.
    expect(keys).not.toContain('arm_near_lo:tail')
    expect(keys).toContain('weapon:head')
    expect(keys).toContain('foot_near:tail')
    // A shoulder's end is the arm's head.
    expect(keys).toContain('arm_near_up:head')
    expect(keys).not.toContain('shoulder_near:tail')
  })

  it('자세: bone ends turn the bone, a hand or an ankle reaches, shoulders and hips are not taken', () => {
    const posed = posedBones(small)
    const handles = jointHandles(posed, 'pose')
    const of = (bone: string, end: 'head' | 'tail') => handles.find((h) => h.bone === bone && h.end === end)
    expect(of('arm_near_lo', 'tail')?.drag).toBe('reach')
    expect(of('leg_far_lo', 'tail')?.drag).toBe('reach')
    expect(of('arm_near_up', 'tail')?.drag).toBe('aim')
    expect(of('foot_near', 'tail')?.drag).toBe('aim')
    expect(of('weapon', 'tail')?.drag).toBe('aim')
    expect(of('root', 'head')?.drag).toBeNull()
    // The pelvis end sits in the middle of the body: turning it by a drag would tip the whole figure over.
    expect(of('root', 'tail')?.drag).toBeNull()
    expect(of('torso', 'tail')?.drag).toBe('aim')
    expect(of('arm_near_up', 'head')?.drag).toBeNull()
    expect(handles.some((h) => h.bone.startsWith('shoulder_') || h.bone.startsWith('hip_'))).toBe(false)
    // The posed end, not the stored one.
    expect(of('arm_near_lo', 'tail')?.at).toEqual(posed.find((b) => b.name === 'arm_near_lo')?.tail)
  })

  it('finds the two-bone chains of a quadruped', () => {
    const bones = generateSkeleton('quadruped').bones
    const end = (name: string): boolean => isLimbEnd(bones, bones.find((b) => b.name === name)!)
    expect(end('fl_near_lo')).toBe(true)
    expect(end('hl_near_shin')).toBe(true)
    expect(end('hl_near_meta')).toBe(false)
    expect(end('hl_near_thigh')).toBe(false)
    expect(end('tail_2')).toBe(false)
  })
})

describe('nearestPick', () => {
  const at = (item: string, distance: number, extra: Partial<PickCandidate<string>> = {}): PickCandidate<string> => ({
    item,
    distance,
    depth: 0,
    picked: false,
    draggable: true,
    ...extra
  })

  it('takes the nearest joint within reach', () => {
    expect(nearestPick([at('a', 9), at('b', 4)], 14)).toBe('b')
    expect(nearestPick([at('a', 15)], 14)).toBeNull()
  })

  it('on one spot: the picked joint, then a draggable one, then the one in front', () => {
    expect(nearestPick([at('a', 3), at('b', 4, { picked: true })], 14)).toBe('b')
    expect(nearestPick([at('a', 3, { draggable: false }), at('b', 4)], 14)).toBe('b')
    expect(nearestPick([at('a', 3, { depth: 0.5 }), at('b', 3, { depth: -0.5 })], 14)).toBe('b')
    expect(nearestPick([at('a', 3), at('b', 8, { picked: true })], 14)).toBe('a')
  })
})

describe('axisStep', () => {
  it('steps along the world axis nearest the screen direction', () => {
    expect(axisStep([0.82, -0.1, -0.57])).toEqual([1, 0, 0])
    expect(axisStep([0.1, -0.9, 0.3])).toEqual([0, -1, 0])
    expect(axisStep([0, 0, -1])).toEqual([0, 0, -1])
  })
})

describe('fleshSegments', () => {
  it('a capsule per fleshy bone; the head pulled in so it ends at the crown', () => {
    const armed = attachWeapon(generateSkeleton('human'))
    if (!armed.ok) throw new Error('attachWeapon')
    const bones = armed.value.bones
    const segments = fleshSegments(bones)
    const names = segments.map((s) => s.bone.name)
    expect(names).not.toContain('weapon')
    expect(names).not.toContain('shoulder_near')
    const torso = segments.find((s) => s.bone.name === 'torso')!
    expect([torso.from, torso.to]).toEqual([torso.bone.head, torso.bone.tail])
    const head = segments.find((s) => s.bone.name === 'head')!
    const crown = length(sub(head.bone.tail, head.to))
    expect(crown).toBeCloseTo(Math.min(head.bone.radius, length(sub(head.bone.tail, head.bone.head)) / 2), 6)
  })
})
