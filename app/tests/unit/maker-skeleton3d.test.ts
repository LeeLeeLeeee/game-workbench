// The skeleton aggregate: every edit and invariant (architecture §1-4, §3-3 – §3-5, §3-7, §6-1).
import { describe, expect, it } from 'vitest'
import type { Result } from '../../src/shared/maker/result'
import {
  addBone,
  aimBone,
  applyPosePreset,
  applySavedPose,
  attachWeapon,
  bodySliders,
  defaultRadius,
  detachWeapon,
  groundJoints,
  matchingPosePreset,
  matchSegment,
  mirrorBack,
  pairsAgree,
  sameSegment,
  mirrorChain,
  moveJoint,
  posePresetsFor,
  reachTo,
  removeBone,
  removeBranch,
  bonesBelow,
  renameBone,
  resetPose,
  rotateBone,
  scaleGroup,
  scaleHeight,
  setBoneMeta,
  setParent,
  validateSkeleton,
  withBoneDefaults,
  type Bone,
  type Skeleton
} from '../../src/shared/maker/skeleton3d'
import { posedBones, worldTurns } from '../../src/shared/maker/projection'
import { generateSkeleton } from '../../src/shared/maker/templates'
import { add, cross, eulerDegFromQuat, length, normalize, quatFromAxisAngle, quatFromEulerDeg, sub, type Vec3 } from '../../src/shared/maker/vec3'

function value(r: Result<Skeleton>): Skeleton {
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return r.value
}

const messages = (r: Result<Skeleton>): string[] => (r.ok ? [] : r.problems.map((p) => p.message))
const bone = (sk: Skeleton, name: string): Bone => sk.bones.find((b) => b.name === name)!
const posed = (sk: Skeleton, name: string): Bone => posedBones(sk).find((b) => b.name === name)!
const len = (b: Bone): number => length(sub(b.tail, b.head))
/** In the assembly pose: the structure stands a little low so the spread feet touch the ground. */
const human = (): Skeleton => generateSkeleton('human')
/** The human skeleton in its rest pose (no turns, feet on the ground), so structure and posed coordinates are the same. */
const still = (): Skeleton => value(applyPosePreset(human(), 'rest'))
/** The human skeleton after 무기 붙이기. */
const armed = (): Skeleton => value(attachWeapon(human()))
const shifted = (sk: Skeleton, dy: number): Skeleton => ({
  ...sk,
  bones: sk.bones.map((b) => ({ ...b, head: [b.head[0], b.head[1] + dy, b.head[2]], tail: [b.tail[0], b.tail[1] + dy, b.tail[2]] }))
})

describe('moveJoint', () => {
  it('moves the connected child head with a tail, and nothing below it', () => {
    const sk = value(moveJoint(armed(), 'arm_near_up', 'tail', [3, 40, 9], false))
    expect(bone(sk, 'arm_near_up').tail).toEqual([3, 40, 9])
    expect(bone(sk, 'arm_near_lo').head).toEqual([3, 40, 9])
    expect(bone(sk, 'arm_near_lo').tail).toEqual(bone(armed(), 'arm_near_lo').tail)
    expect(bone(sk, 'weapon')).toEqual(bone(armed(), 'weapon'))
    expect(bone(sk, 'arm_far_up')).toEqual(bone(armed(), 'arm_far_up'))
  })

  it('moves the parent tail with a connected head', () => {
    const sk = value(moveJoint(human(), 'arm_near_lo', 'head', [2, 42, 8], false))
    expect(bone(sk, 'arm_near_up').tail).toEqual([2, 42, 8])
    expect(bone(sk, 'arm_near_lo').head).toEqual([2, 42, 8])
  })

  it('moves only the head of a bone that is not connected', () => {
    const sk = value(moveJoint(human(), 'arm_near_up', 'head', [0, 50, 9], false))
    expect(bone(sk, 'arm_near_up').head).toEqual([0, 50, 9])
    expect(bone(sk, 'torso')).toEqual(bone(human(), 'torso'))
  })

  it('moves the mirror joint to [x, y, −z] when symmetric', () => {
    const sk = value(moveJoint(human(), 'arm_near_lo', 'tail', [4, 30, 9.5], true))
    expect(bone(sk, 'arm_near_lo').tail).toEqual([4, 30, 9.5])
    expect(bone(sk, 'arm_far_lo').tail).toEqual([4, 30, -9.5])
    // A center bone has no twin.
    expect(value(moveJoint(human(), 'head', 'tail', [0, 66, 1], true)).bones.filter((b) => b.tail[1] === 66)).toHaveLength(1)
  })

  it('moves the mirror joint as much as this one, z flipped: the same as [x, y, −z] on a mirrored skeleton', () => {
    for (const template of ['human', 'quadruped'] as const) {
      const sk = generateSkeleton(template)
      const near = sk.bones.filter((b) => b.side === 'near')
      for (const b of near) {
        const twin = bone(sk, b.name.replace('near', 'far'))
        for (const end of ['head', 'tail'] as const) {
          const to: Vec3 = add(end === 'head' ? b.head : b.tail, [1.5, -2, 0.75])
          const moved = moveJoint(sk, b.name, end, to, true)
          if (!moved.ok) continue
          bone(moved.value, twin.name)[end].forEach((x, i) => expect(x).toBeCloseTo([to[0], to[1], -to[2]][i], 2))
        }
      }
    }
  })

  it('keeps a spider far leg set back when its near twin moves', () => {
    const spider = generateSkeleton('spider')
    const knee = bone(spider, 'leg1_near_up').tail
    const sk = value(moveJoint(spider, 'leg1_near_up', 'tail', add(knee, [0, 1, 0]), true))
    expect(bone(sk, 'leg1_far_up').tail).toEqual(add(bone(spider, 'leg1_far_up').tail, [0, 1, 0]))
  })

  it('moves the bones below with the joint when branch is on', () => {
    const spider = generateSkeleton('spider')
    const hip = bone(spider, 'hip1_near')
    const sk = value(moveJoint(spider, 'hip1_near', 'head', add(hip.head, [4, 0, 0]), false, true))
    for (const n of ['hip1_near', 'leg1_near_up', 'leg1_near_lo']) {
      expect(bone(sk, n).head).toEqual(add(bone(spider, n).head, [4, 0, 0]))
      expect(bone(sk, n).tail).toEqual(add(bone(spider, n).tail, [4, 0, 0]))
    }
    expect(bone(sk, 'torso')).toEqual(bone(spider, 'torso'))
    // A knee: the upper bone's tail and the lower bone move, the hip stays.
    const knee = value(moveJoint(spider, 'leg1_near_up', 'tail', add(bone(spider, 'leg1_near_up').tail, [0, 2, 0]), true, true))
    expect(bone(knee, 'leg1_near_up').head).toEqual(bone(spider, 'leg1_near_up').head)
    expect(bone(knee, 'leg1_near_lo').tail).toEqual(add(bone(spider, 'leg1_near_lo').tail, [0, 2, 0]))
    expect(bone(knee, 'leg1_far_lo').tail).toEqual(add(bone(spider, 'leg1_far_lo').tail, [0, 2, 0]))
  })

  it('refuses a bone shorter than 1px and keeps coordinates to 2 decimals', () => {
    const head = bone(human(), 'head').head
    expect(messages(moveJoint(human(), 'head', 'tail', [head[0], head[1] + 0.5, head[2]], false))).toEqual(['head 뼈가 너무 짧습니다(1px 이상).'])
    expect(bone(value(moveJoint(human(), 'head', 'tail', [0.123, 64.456, 0], false)), 'head').tail).toEqual([0.12, 64.46, 0])
  })
})

describe('removeBranch', () => {
  it('removes the bone and everything under it in one edit; a bone that joined one of them gets its own part', () => {
    let sk = value(setBoneMeta(value(addBone(human(), 'root', 'tag')), 'tag', { partOf: 'arm_near_up' }))
    expect(bonesBelow(sk.bones, 'shoulder_near')).toBe(2)
    sk = value(removeBranch(sk, 'shoulder_near'))
    expect(sk.bones.filter((b) => b.name.includes('near') && b.group === 'arm')).toEqual([])
    expect(sk.bones.some((b) => b.name === 'shoulder_near')).toBe(false)
    expect(bone(sk, 'tag').partOf).toBeNull()
    expect(messages(removeBranch(human(), 'root'))).toEqual(['맨 위 뼈는 지울 수 없습니다.'])
  })
})

describe('addBone / removeBone', () => {
  it('adds bone_<n> on the parent tail, half the parent long (at least 4px), same group and side, its own part with default flesh', () => {
    const sk = value(addBone(still(), 'head'))
    expect(bone(sk, 'bone_1')).toEqual({
      name: 'bone_1',
      parent: 'head',
      head: [0, 64, 0],
      tail: [0, 68.48, 0],
      connected: true,
      side: 'center',
      group: 'head',
      radius: 2.02,
      partOf: null
    })
    expect(bone(value(addBone(sk, 'neck')), 'bone_2').tail).toEqual([0, 59.04, 0])
    // A neck's default flesh is a share of the height, which bone_1 just raised to 68.48.
    expect(bone(value(addBone(still(), 'neck')), 'bone_1').radius).toBe(2.24)
    expect(messages(addBone(human(), 'head', 'torso'))).toEqual(['같은 이름의 뼈가 있습니다: torso'])
  })

  it('refuses the 65th bone', () => {
    let sk = human()
    while (sk.bones.length < 64) sk = value(addBone(sk, 'root'))
    expect(messages(addBone(sk, 'root'))).toEqual(['뼈는 64개까지입니다.'])
  })

  it('moves children to the grandparent and turns connected off when they no longer touch', () => {
    const sk = value(removeBone(human(), 'arm_near_up'))
    expect(bone(sk, 'arm_near_lo')).toMatchObject({ parent: 'shoulder_near', connected: false, head: bone(human(), 'arm_near_lo').head })
    expect('arm_near_up' in sk.pose).toBe(false)
    expect(validateSkeleton(sk).broken).toEqual([])
  })

  it('gives the bones that joined the removed bone their own part', () => {
    const sk = value(removeBone(human(), 'head'))
    expect(bone(sk, 'neck').partOf).toBeNull()
    expect(bone(sk, 'root').partOf).toBe('torso')
  })

  it('keeps connected when the head sits on the new parent tail', () => {
    let sk = value(addBone(generateSkeleton('empty'), 'root'))
    sk = value(setBoneMeta(sk, 'bone_1', { connected: false }))
    sk = value(moveJoint(sk, 'bone_1', 'head', [0, 10, 0], false))
    sk = value(moveJoint(sk, 'bone_1', 'tail', [0, 16, 0], false))
    sk = value(addBone(sk, 'bone_1'))
    expect(bone(value(removeBone(sk, 'bone_1')), 'bone_2')).toMatchObject({ parent: 'root', connected: true })
  })

  it('refuses the top bone', () => {
    expect(messages(removeBone(human(), 'root'))).toEqual(['맨 위 뼈는 지울 수 없습니다.'])
  })
})

describe('renameBone / setBoneMeta', () => {
  it('renames the children parent, the partOf of the bones that join it and the pose key with it', () => {
    const sk = value(renameBone(human(), 'arm_near_up', 'arm_near_upper'))
    expect(bone(sk, 'arm_near_lo').parent).toBe('arm_near_upper')
    expect(sk.pose.arm_near_upper).toEqual(human().pose.arm_near_up)
    expect(Object.keys(sk.pose)).toEqual([
      'arm_far_up',
      'arm_far_lo',
      'arm_near_upper',
      'arm_near_lo',
      'leg_far_up',
      'foot_far',
      'leg_near_up',
      'foot_near'
    ])
    const body = value(renameBone(human(), 'torso', 'chest'))
    expect(['root', 'shoulder_far', 'shoulder_near', 'hip_far', 'hip_near'].map((n) => bone(body, n).partOf)).toEqual(Array(5).fill('chest'))
  })

  it('refuses a taken name and a bad form', () => {
    expect(messages(renameBone(human(), 'neck', 'torso'))).toContain('같은 이름의 뼈가 있습니다: torso')
    expect(messages(renameBone(human(), 'neck', 'Neck'))).toEqual(['뼈 이름은 영어 소문자로 시작하고 소문자·숫자·밑줄만 씁니다: Neck'])
    expect(renameBone(human(), 'neck', 'n'.repeat(33)).ok).toBe(false)
  })

  it('puts the head on the parent tail when connected turns on', () => {
    const sk = value(setBoneMeta(human(), 'hip_near', { connected: true, group: 'other', side: 'center' }))
    expect(bone(sk, 'hip_near')).toMatchObject({ head: bone(human(), 'root').tail, connected: true, group: 'other', side: 'center' })
    expect(messages(setBoneMeta(human(), 'root', { connected: true }))).toEqual(['맨 위 뼈는 붙일 부모가 없습니다.'])
  })

  it('sets the flesh and the part a bone joins, and refuses a broken part', () => {
    const sk = value(setBoneMeta(human(), 'arm_near_lo', { radius: 3, partOf: 'arm_near_up' }))
    expect(bone(sk, 'arm_near_lo')).toMatchObject({ radius: 3, partOf: 'arm_near_up', group: 'arm' })
    expect(bone(value(setBoneMeta(sk, 'arm_near_lo', { partOf: null })), 'arm_near_lo').partOf).toBeNull()
    expect(messages(setBoneMeta(human(), 'arm_near_lo', { radius: 65 }))).toEqual(['arm_near_lo의 굵기는 0–128px입니다.'])
    expect(messages(setBoneMeta(human(), 'arm_near_lo', { partOf: 'neck' }))).toEqual(['neck은 다른 부위에 붙어 있어서 arm_near_lo이 붙을 수 없습니다.'])
  })
})

describe('setParent', () => {
  it('hangs the bone and its children from the new parent, after it, not connected, head in place', () => {
    const before = human()
    const sk = value(setParent(before, 'arm_near_up', 'neck'))
    expect(bone(sk, 'arm_near_up')).toEqual({ ...bone(before, 'arm_near_up'), parent: 'neck', connected: false })
    const names = sk.bones.map((b) => b.name)
    expect(names.indexOf('arm_near_up')).toBe(names.indexOf('neck') + 1)
    expect(names.indexOf('arm_near_lo')).toBeGreaterThan(names.indexOf('arm_near_up'))
    expect(bone(sk, 'arm_near_lo')).toEqual(bone(before, 'arm_near_lo'))
    expect(validateSkeleton(sk).broken).toEqual([])
  })

  it('refuses a parent inside the bone, and the top bone', () => {
    expect(messages(setParent(human(), 'arm_near_up', 'arm_near_lo'))).toEqual(['‘arm_near_lo’은(는) 이 뼈이거나 이 뼈 아래에 있어서 부모가 될 수 없습니다.'])
    expect(messages(setParent(human(), 'torso', 'torso'))).toEqual(['‘torso’은(는) 이 뼈이거나 이 뼈 아래에 있어서 부모가 될 수 없습니다.'])
    expect(messages(setParent(human(), 'root', 'head'))).toEqual(['맨 위 뼈는 부모를 바꿀 수 없습니다.'])
  })
})

describe('mirrorChain', () => {
  it('copies the near arm over the far one: names, z, side, mirrored turn, same place', () => {
    const before = armed()
    const sk = value(mirrorChain(before, 'arm_near_up'))
    expect(sk.bones.map((b) => b.name).slice(4, 10)).toEqual(['shoulder_far', 'arm_far_up', 'arm_far_lo', 'shoulder_near', 'arm_near_up', 'arm_near_lo'])
    const near = bone(before, 'arm_near_lo')
    const flip = (v: Vec3): Vec3 => [v[0], v[1], -v[2]]
    expect(bone(sk, 'arm_far_lo')).toEqual({ ...near, name: 'arm_far_lo', parent: 'arm_far_up', head: flip(near.head), tail: flip(near.tail), side: 'far' })
    expect(near.head).toEqual([0, 40.66, 8])
    expect(bone(sk, 'arm_far_up').parent).toBe('shoulder_far')
    // The weapon stays in the near hand.
    expect(sk.bones.filter((b) => b.group === 'weapon').map((b) => b.name)).toEqual(['weapon'])
    const [x, y, z, w] = before.pose.arm_near_up
    // + 0 turns −0 into 0, as the stored pose has it.
    expect(sk.pose.arm_far_up).toEqual([-x + 0, -y + 0, z, w])
  })

  it('uses the mirror parent under a near parent; a name without near/far gets _near first, so the two pair', () => {
    const sk = value(mirrorChain(value(addBone(human(), 'arm_near_lo', 'claw')), 'claw'))
    expect(sk.bones.some((b) => b.name === 'claw')).toBe(false)
    expect(bone(sk, 'claw_near')).toMatchObject({ parent: 'arm_near_lo', side: 'near' })
    expect(bone(sk, 'claw_far')).toMatchObject({ parent: 'arm_far_lo', side: 'far' })
  })

  it('keeps the part a copied bone joins: in the chain its mirror, outside it the same bone', () => {
    let sk = value(setBoneMeta(human(), 'arm_near_lo', { partOf: 'arm_near_up' }))
    sk = value(mirrorChain(sk, 'shoulder_near'))
    expect(['shoulder_far', 'arm_far_lo'].map((n) => bone(sk, n).partOf)).toEqual(['torso', 'arm_far_up'])
  })

  it('copies a far bone to the near side too, and refuses a centre bone', () => {
    const before = human()
    const sk = value(mirrorChain(value(removeBranch(before, 'arm_near_up')), 'arm_far_up'))
    expect(bone(sk, 'arm_near_lo')).toEqual(bone(before, 'arm_near_lo'))
    expect(messages(mirrorChain(human(), 'torso'))).toEqual(['가까운 쪽이나 먼 쪽 뼈만 반대쪽으로 복사합니다.'])
  })

  it('starts the copy from the mirror of the root and turns the leg until its foot is `back` px behind, on the ground', () => {
    const spider = generateSkeleton('spider')
    const nearRoot = bone(spider, 'hip1_near').head
    const nearFoot = bone(spider, 'leg1_near_lo').tail
    /** How far each far foot is behind its near one now (the template turns each far leg its own way). */
    const footBack = (i: number): number => bone(spider, `leg${i}_near_lo`).tail[0] - bone(spider, `leg${i}_far_lo`).tail[0]
    // 뒤로 starts at how far the far foot it replaces is behind now.
    expect(mirrorBack(spider, 'hip1_near')).toBe(footBack(1))
    for (const [sk, back] of [
      [spider, footBack(1)],
      [value(removeBranch(spider, 'hip1_far')), 12]
    ] as [Skeleton, number][]) {
      const copied = value(mirrorChain(sk, 'hip1_near', back))
      // Twin legs start from the same place: the root (x, y) is the near one's, z mirrored.
      expect(bone(copied, 'hip1_far').head).toEqual([nearRoot[0], nearRoot[1], -nearRoot[2] + 0])
      const foot = bone(copied, 'leg1_far_lo').tail
      expect(foot[0]).toBeCloseTo(nearFoot[0] - back, 1)
      expect(foot[1]).toBe(0)
      // Turned, not stretched: each bone keeps its length.
      for (const [a, b] of [
        ['hip1_near', 'hip1_far'],
        ['leg1_near_up', 'leg1_far_up'],
        ['leg1_near_lo', 'leg1_far_lo']
      ]) {
        expect(len(bone(copied, b))).toBeCloseTo(len(bone(spider, a)), 1)
      }
    }
    // Without the far leg the other pairs say; a far leg copied to the near side turns forward.
    const others = [footBack(2), footBack(3), footBack(4)].sort((a, b) => a - b)
    expect(mirrorBack(value(removeBranch(spider, 'hip1_far')), 'hip1_near')).toBe(others[1])
    const front = value(mirrorChain(value(removeBranch(spider, 'hip3_near')), 'hip3_far', 12))
    expect(bone(front, 'leg3_near_lo').tail[0]).toBeCloseTo(bone(spider, 'leg3_far_lo').tail[0] + 12, 1)
    // A top on its parent's end follows the parent's twin.
    expect(mirrorBack(spider, 'leg1_near_up')).toBeNull()
  })

  it('moves a turned twin as its own leg: the move mirrored and turned as far as the pair is', () => {
    const spider = generateSkeleton('spider')
    // Measured from the root the pair turns about (the hips' shared head).
    const nearRoot = bone(spider, 'hip1_near').head
    const farRoot = bone(spider, 'hip1_far').head
    const d: Vec3 = [1, 2, 3]
    const sk = value(moveJoint(spider, 'leg1_near_up', 'tail', add(bone(spider, 'leg1_near_up').tail, d), true))
    const farD = sub(bone(sk, 'leg1_far_up').tail, bone(spider, 'leg1_far_up').tail)
    expect(length(farD)).toBeCloseTo(length(d), 1)
    expect(farD[1]).toBeCloseTo(d[1], 1)
    // The same move along each leg: toward its foot and out to its side by as much.
    const along = (root: Vec3, foot: Vec3, v: Vec3): number => {
      const h = [foot[0] - root[0], foot[2] - root[2]]
      return (v[0] * h[0] + v[2] * h[1]) / Math.hypot(h[0], h[1])
    }
    const nearFoot = bone(spider, 'leg1_near_lo').tail
    const farFoot = bone(spider, 'leg1_far_lo').tail
    expect(along(farRoot, farFoot, farD)).toBeCloseTo(along(nearRoot, nearFoot, d), 1)
  })

  it('keeps a limb root on the mirror under 대칭 편집', () => {
    const spider = generateSkeleton('spider')
    const root = bone(spider, 'hip2_near').head
    const sk = value(moveJoint(spider, 'hip2_near', 'head', add(root, [1, 1, 0]), true))
    expect(bone(sk, 'hip2_far').head).toEqual([root[0] + 1, root[1] + 1, -root[2] + 0])
  })

  it('starts 뒤로 at 2.5 times the limb thickness when no pair says', () => {
    let sk = value(addBone(human(), 'torso', 'fin'))
    sk = value(setBoneMeta(sk, 'fin', { side: 'near', radius: 2 }))
    sk = value(removeBranch(value(removeBranch(value(removeBranch(value(removeBranch(sk, 'shoulder_near')), 'shoulder_far')), 'hip_near')), 'hip_far'))
    sk = value(setBoneMeta(sk, 'fin', { connected: false }))
    expect(mirrorBack(sk, 'fin')).toBe(10)
  })
})

describe('attachWeapon / detachWeapon', () => {
  /** The weapon's turn in the world, degrees about z. */
  const worldDeg = (sk: Skeleton): number => {
    const [x, y, z, w] = worldTurns(sk).get('weapon')!
    expect([x, y]).toEqual([0, 0])
    return (2 * Math.atan2(z, w) * 180) / Math.PI
  }
  const lowestFoot = (sk: Skeleton): number => Math.min(...posedBones(sk).filter((b) => b.group === 'foot').flatMap((b) => [b.head[1], b.tail[1]]))

  it('puts a weapon on the near hand: 0.1 × the height forward and 2px out, right after the hand, no flesh, its own part', () => {
    const sk = value(attachWeapon(still()))
    const hand = bone(sk, 'arm_near_lo')
    expect(bone(sk, 'weapon')).toEqual({
      name: 'weapon',
      parent: 'arm_near_lo',
      head: hand.tail,
      tail: add(hand.tail, [6.4, 0, 2]),
      connected: true,
      side: 'near',
      group: 'weapon',
      radius: 0,
      partOf: null
    })
    expect(len(bone(sk, 'weapon'))).toBeCloseTo(6.71, 2)
    expect(sk.bones.map((b) => b.name).slice(9, 12)).toEqual(['arm_near_lo', 'weapon', 'hip_far'])
    expect(sk.bones.filter((b) => b.name !== 'weapon')).toEqual(still().bones)
  })

  it('gives a template in the assembly pose the weapon the template used to have', () => {
    const sk = armed()
    expect(bone(sk, 'weapon')).toMatchObject({ head: [0, 31.06, 8], tail: [6.4, 31.06, 10] })
    const [x, y, z, w] = sk.pose.weapon
    expect([x, y]).toEqual([0, 0])
    expect(z).toBeCloseTo(-0.782608, 5)
    expect(w).toBeCloseTo(0.622515, 5)
    expect(sk.bones.filter((b) => b.name !== 'weapon')).toEqual(human().bones)
    const { weapon: _w, ...rest } = sk.pose
    expect(rest).toEqual(human().pose)
    for (const id of ['small', 'giant'] as const) {
      const big = value(attachWeapon(generateSkeleton(id)))
      expect(bone(big, 'weapon').tail[0] - bone(big, 'weapon').head[0]).toBeCloseTo(id === 'small' ? 4.8 : 9.6, 6)
      expect(big.pose.weapon[2]).toBeCloseTo(-0.71325, 5)
    }
  })

  it('points the weapon −30° in the world whatever the arm does, the feet staying on the ground', () => {
    const bent = value(rotateBone(still(), 'arm_near_up', quatFromAxisAngle([0, 0, 1], 70)))
    for (const sk of [armed(), value(attachWeapon(still())), value(attachWeapon(bent))]) {
      expect(worldDeg(sk)).toBeCloseTo(-30, 3)
      expect(lowestFoot(sk)).toBeCloseTo(0, 1)
      expect(validateSkeleton(sk)).toEqual({ broken: [], notReady: [], warnings: [] })
    }
    expect(lowestFoot(value(attachWeapon(still())))).toBe(0)
    const w = posed(armed(), 'weapon')
    expect(w.tail[0]).toBeGreaterThan(w.head[0])
    expect(w.tail[1]).toBeLessThan(w.head[1])
  })

  it('points it −30° under an arm turned about all three axes too', () => {
    let twisted = value(rotateBone(still(), 'arm_near_up', quatFromEulerDeg([20, 35, 50])))
    twisted = value(rotateBone(twisted, 'arm_near_lo', quatFromEulerDeg([-15, 25, 10])))
    const sk = value(attachWeapon(twisted))
    const [x, y, z, w] = worldTurns(sk).get('weapon')!
    expect(Math.abs(x) + Math.abs(y)).toBeLessThan(1e-5)
    expect((2 * Math.atan2(z, w) * 180) / Math.PI).toBeCloseTo(-30, 3)
    expect(lowestFoot(sk)).toBeCloseTo(0, 1)
    expect(posed(sk, 'weapon').head).toEqual(posed(sk, 'arm_near_lo').tail)
  })

  it('finds the hand through a wrist bone, and gives a short skeleton a weapon of at least 4px', () => {
    let wristed = value(addBone(still(), 'arm_near_lo', 'wrist'))
    wristed = value(setBoneMeta(wristed, 'wrist', { group: 'other' }))
    wristed = value(addBone(wristed, 'wrist', 'hand'))
    wristed = value(setBoneMeta(wristed, 'hand', { group: 'arm' }))
    expect(bone(value(attachWeapon(wristed)), 'weapon').parent).toBe('hand')
    const short = value(attachWeapon(value(scaleHeight(still(), 0.5))))
    expect(bone(short, 'weapon').tail[0] - bone(short, 'weapon').head[0]).toBe(4)
  })

  it('refuses a second weapon, a body without a near arm, a taken name and a full skeleton', () => {
    expect(messages(attachWeapon(armed()))).toEqual(['무기가 이미 있습니다.'])
    expect(messages(attachWeapon(generateSkeleton('quadruped')))).toEqual(['무기를 쥘 가까운 쪽 팔이 없습니다.'])
    expect(messages(attachWeapon(generateSkeleton('empty')))).toEqual(['무기를 쥘 가까운 쪽 팔이 없습니다.'])
    expect(messages(attachWeapon(value(addBone(human(), 'head', 'weapon'))))).toEqual(['weapon이라는 이름의 뼈가 이미 있습니다.'])
    let full = human()
    while (full.bones.length < 64) full = value(addBone(full, 'head'))
    expect(messages(attachWeapon(full))).toEqual(['뼈는 64개까지입니다.'])
  })

  it('takes the weapon off with the bones under it, their pose and the parts that joined them', () => {
    let sk = value(addBone(armed(), 'weapon', 'blade'))
    sk = value(rotateBone(sk, 'blade', quatFromAxisAngle([0, 0, 1], 20)))
    sk = value(setBoneMeta(sk, 'blade', { partOf: 'weapon' }))
    sk = value(setBoneMeta(sk, 'arm_near_lo', { partOf: 'weapon' }))
    const off = value(detachWeapon(sk))
    expect(off.bones.some((b) => b.name === 'weapon' || b.name === 'blade')).toBe(false)
    expect(Object.keys(off.pose)).not.toContain('weapon')
    expect(Object.keys(off.pose)).not.toContain('blade')
    expect(bone(off, 'arm_near_lo').partOf).toBeNull()
    expect(messages(detachWeapon(human()))).toEqual(['무기가 없습니다.'])
  })

  it('gives back the same skeleton after attach then detach', () => {
    expect(value(detachWeapon(armed()))).toEqual(human())
    expect(value(detachWeapon(value(attachWeapon(still()))))).toEqual(still())
  })
})

describe('rotateBone / resetPose', () => {
  it('turns around the head, keeps the length, and the children turn along', () => {
    const sk = value(rotateBone(still(), 'arm_near_up', quatFromAxisAngle([0, 0, 1], 90)))
    const up = posed(sk, 'arm_near_up')
    expect(up.head).toEqual([0, 52.48, 8])
    expect(up.tail).toEqual([10.88, 52.48, 8])
    expect(len(up)).toBeCloseTo(len(bone(sk, 'arm_near_up')), 6)
    expect(posed(sk, 'arm_near_lo').tail).toEqual([20.48, 52.48, 8])
  })

  it('adds a child turn on top of the parent turn', () => {
    let sk = value(rotateBone(still(), 'arm_near_up', quatFromAxisAngle([0, 0, 1], 90)))
    sk = value(rotateBone(sk, 'arm_near_lo', quatFromAxisAngle([0, 0, 1], 90)))
    expect(posed(sk, 'arm_near_lo').tail).toEqual([10.88, 62.08, 8])
  })

  it('resets one bone or all, and drops a no-turn', () => {
    expect(Object.keys(value(resetPose(human(), 'foot_far')).pose)).not.toContain('foot_far')
    expect(value(resetPose(human(), null)).pose).toEqual({})
    expect(value(rotateBone(still(), 'head', [0, 0, 0, 2])).pose).toEqual({})
    expect(messages(rotateBone(still(), 'head', [0, 0, 0, 0]))).toEqual(['회전 값이 틀립니다.'])
  })
})

describe('applyPosePreset', () => {
  const zDeg = (sk: Skeleton, name: string): number => {
    const q = sk.pose[name] ?? [0, 0, 0, 1]
    expect([q[0], q[1]]).toEqual([0, 0])
    return Math.round((2 * Math.atan2(q[2], q[3]) * 180) / Math.PI)
  }

  it('turns the limbs about z: near arm forward, far arm back, legs apart, feet flat, weapon forward and down', () => {
    const sk = value(applyPosePreset(value(attachWeapon(still())), 'assembly'))
    const turns = ['arm_near_up', 'arm_near_lo', 'arm_far_up', 'arm_far_lo', 'leg_near_up', 'leg_far_up', 'foot_near', 'foot_far', 'weapon']
    // Upper arms: the elbow 1.1 × (torso flesh 6.4 + arm 1.92) out on a 10.88 bone → asin(0.841) → 58°. Both forearms
    // bend forward; the weapon is −30° in the world (−30 − 58 − 15).
    expect(turns.map((n) => zDeg(sk, n))).toEqual([58, 15, -58, 10, 15, -15, -15, 15, -103])
    expect(Object.keys(sk.pose)).toEqual(['arm_far_up', 'arm_far_lo', 'arm_near_up', 'arm_near_lo', 'weapon', 'leg_far_up', 'foot_far', 'leg_near_up', 'foot_near'])
    // The feet stay flat: their toes are on the ground, level with the heel's height above it.
    for (const foot of ['foot_near', 'foot_far']) expect(posed(sk, foot).tail[1]).toBeCloseTo(0, 1)
    const w = posed(sk, 'weapon')
    expect(w.tail[0]).toBeGreaterThan(w.head[0])
    expect(w.tail[1]).toBeLessThan(w.head[1])
  })

  it('is what a template starts in, and rest takes every turn off with the feet on the ground', () => {
    expect(value(applyPosePreset(human(), 'assembly'))).toEqual(human())
    const rest = still()
    expect(rest.pose).toEqual({})
    expect(Math.min(...posedBones(rest).filter((b) => b.group === 'foot').flatMap((b) => [b.head[1], b.tail[1]]))).toBe(0)
    expect(bone(rest, 'head').tail).toEqual([0, 64, 0])
    expect(value(applyPosePreset(rest, 'assembly'))).toEqual(human())
  })

  it('spreads the upper arms by the flesh: the same after 키, no less than 35° and 30°, 90° when the arm is too short', () => {
    const arms = (sk: Skeleton): number[] => {
      const spread = value(applyPosePreset(sk, 'assembly'))
      return [zDeg(spread, 'arm_near_up'), zDeg(spread, 'arm_far_up')]
    }
    expect(arms(value(scaleHeight(still(), 1.5)))).toEqual([58, -58])
    expect(arms(value(scaleGroup(still(), 'flesh', 0.1)))).toEqual([35, -30])
    expect(arms(value(scaleGroup(still(), 'flesh', 2)))).toEqual([90, -90])
  })

  it('grounds a skeleton without feet on its lowest joint', () => {
    const blob = value(moveJoint(generateSkeleton('empty'), 'root', 'head', [0, 4, 0], false))
    expect(bone(value(applyPosePreset(blob, 'rest')), 'root')).toMatchObject({ head: [0, 0, 0], tail: [0, 12, 0] })
  })
})

describe('pose presets (자세 모음)', () => {
  const ground = (sk: Skeleton): number => Math.min(...posedBones(sk).filter((b) => b.group === 'foot').flatMap((b) => [b.head[1], b.tail[1]]))
  const top = (sk: Skeleton): number => Math.max(...posedBones(sk).flatMap((b) => [b.head[1], b.tail[1]]))

  it('lists the presets of each body: six on two feet, four on four, assembly and rest on a custom one', () => {
    expect(posePresetsFor('biped').map((p) => p.label)).toEqual(['조립 자세', '서 있기', '걷기', '달리기', '공격', '웅크리기'])
    expect(posePresetsFor('quadruped').map((p) => p.id)).toEqual(['assembly', 'rest', 'walk', 'run'])
    expect(posePresetsFor('custom').map((p) => p.id)).toEqual(['assembly', 'rest'])
    expect(messages(applyPosePreset(generateSkeleton('quadruped'), 'attack'))).toEqual(['이 뼈대에는 없는 자세입니다.'])
  })

  it('puts every template, armed too, in each of its presets: valid, ready to send, feet on the ground, and named again', () => {
    const skeletons = [...(['human', 'small', 'giant', 'quadruped', 'empty'] as const).map(generateSkeleton), armed()]
    for (const sk of skeletons) {
      for (const p of posePresetsFor(sk.body)) {
        const posed = value(applyPosePreset(sk, p.id))
        expect(validateSkeleton(posed), `${sk.from.template} ${p.id}`).toMatchObject({ broken: [], notReady: [] })
        if (sk.body !== 'custom') expect(ground(posed)).toBeCloseTo(0, 1)
        // assembly and rest are the same no-turn pose on a lone root: the first one names it.
        expect(matchingPosePreset(posed)).toBe(sk.body === 'custom' ? 'assembly' : p.id)
      }
    }
  })

  it('steps the near foot ahead to walk, leans forward to run, raises the near hand and weapon to attack, sits low to crouch', () => {
    const walk = value(applyPosePreset(armed(), 'walk'))
    expect(posed(walk, 'foot_near').head[0]).toBeGreaterThan(posed(walk, 'foot_far').head[0])
    expect(posed(walk, 'arm_near_lo').tail[0]).toBeLessThan(posed(walk, 'arm_far_lo').tail[0])
    const run = value(applyPosePreset(armed(), 'run'))
    expect(posed(run, 'head').head[0]).toBeGreaterThan(posed(run, 'root').head[0] + 2)
    const attack = value(applyPosePreset(armed(), 'attack'))
    expect(posed(attack, 'arm_near_lo').tail[1]).toBeGreaterThan(posed(attack, 'head').head[1])
    expect(posed(attack, 'weapon').tail[1]).toBeGreaterThan(posed(attack, 'weapon').head[1])
    const crouch = value(applyPosePreset(armed(), 'crouch'))
    expect(top(crouch)).toBeLessThan(top(value(applyPosePreset(armed(), 'rest'))) * 0.85)
  })

  it('refuses a preset that puts a joint under the ground on these proportions, saying which', () => {
    const longArms = value(scaleGroup(value(applyPosePreset(generateSkeleton('giant'), 'rest')), 'arm', 2))
    expect(validateSkeleton(longArms)).toMatchObject({ broken: [], notReady: [] })
    const [message] = messages(applyPosePreset(longArms, 'crouch'))
    expect(message).toMatch(/^이 뼈대로는 ‘웅크리기’ 자세에서 땅 아래로 내려가는 관절이 있습니다: .*arm_.*\. 팔다리를 줄이거나 다른 자세를 고릅니다\.$/)
  })

  it('finds the forearm across a connector bone of another group', () => {
    let joined = value(addBone(still(), 'arm_near_up', 'elbow'))
    joined = value(setBoneMeta(joined, 'elbow', { group: 'other' }))
    joined = value(setParent(joined, 'arm_near_lo', 'elbow'))
    const run = value(applyPosePreset(joined, 'run'))
    const deg = (name: string): number => eulerDegFromQuat(run.pose[name])[2]
    expect([Math.round(deg('arm_near_up')), Math.round(deg('arm_near_lo'))]).toEqual([-50, 80])
    expect(run.pose.elbow).toBeUndefined()
  })

  it('keeps the name through a small hand touch (within 25° a bone), not a big one', () => {
    expect(matchingPosePreset(human())).toBe('assembly')
    // rotateBone sets the bone's own turn: the head has none in the assembly pose.
    expect(matchingPosePreset(value(rotateBone(human(), 'head', quatFromAxisAngle([0, 0, 1], 10))))).toBe('assembly')
    expect(matchingPosePreset(value(rotateBone(human(), 'head', quatFromAxisAngle([0, 0, 1], 60))))).toBeNull()
  })
})

describe('applySavedPose (내 자세)', () => {
  it('turns the bones it names on another skeleton of the same body, the others standing still, the feet on the ground', () => {
    const run = value(applyPosePreset(armed(), 'run'))
    const small = value(applySavedPose(generateSkeleton('small'), 'biped', run.pose))
    const { weapon: _w, ...noWeapon } = run.pose
    expect(Object.keys(small.pose).sort()).toEqual(Object.keys(noWeapon).sort())
    expect(Math.min(...posedBones(small).filter((b) => b.group === 'foot').flatMap((b) => [b.head[1], b.tail[1]]))).toBeCloseTo(0, 1)
    expect(value(applySavedPose(human(), 'biped', {})).pose).toEqual({})
  })

  it('refuses another body, and a pose with none of its bones', () => {
    expect(messages(applySavedPose(generateSkeleton('quadruped'), 'biped', human().pose))).toEqual(['다른 종류 뼈대의 자세입니다.'])
    expect(messages(applySavedPose(human(), 'biped', { tail_1: quatFromAxisAngle([0, 0, 1], 10) }))).toEqual(['이 뼈대에는 그 자세의 뼈가 없습니다.'])
  })
})

describe('aimBone / reachTo', () => {
  const dir = (b: Bone): Vec3 => normalize(sub(b.tail, b.head))
  const near = (a: Vec3, b: Vec3, digits = 2): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits))

  it('aims a bone at a point, keeping its length, the children turning along', () => {
    const before = still()
    const sk = value(aimBone(before, 'arm_near_up', [10, 52.48, 8]))
    const up = posed(sk, 'arm_near_up')
    near(dir(up), [1, 0, 0])
    expect(len(up)).toBeCloseTo(len(bone(before, 'arm_near_up')), 1)
    near(posed(sk, 'arm_near_lo').tail, [20.48, 52.48, 8], 1)
    expect(messages(aimBone(before, 'arm_near_up', posed(before, 'arm_near_up').head))).toEqual(['뼈의 시작 관절과 같은 곳으로는 돌릴 수 없습니다.'])
    expect(messages(aimBone(before, 'wing', [0, 0, 0]))).toEqual(['없는 뼈입니다: wing'])
  })

  it('reaches a point with two bones, the knee staying in front', () => {
    const sk = value(reachTo(still(), 'leg_near_lo', [6, 4, 5]))
    near(posed(sk, 'leg_near_lo').tail, [6, 4, 5], 1)
    const hip = posed(sk, 'leg_near_up').head
    const knee = posed(sk, 'leg_near_lo').head
    // Knee forward: the middle joint lies on the −z side of hip → ankle, as rig2d's bend 1.
    expect(cross(sub(knee, hip), sub([6, 4, 5], knee))[2]).toBeLessThan(0)
    expect(len(posed(sk, 'leg_near_up'))).toBeCloseTo(len(bone(still(), 'leg_near_up')), 1)
  })

  it('keeps the bend it has, and bends a straight arm back', () => {
    const bent = value(reachTo(human(), 'arm_near_lo', [8, 36, 8]))
    near(posed(bent, 'arm_near_lo').tail, [8, 36, 8], 1)
    const arm = (sk: Skeleton): number => {
      const [s, e] = [posed(sk, 'arm_near_up').head, posed(sk, 'arm_near_lo').head]
      return cross(sub(e, s), sub(posed(sk, 'arm_near_lo').tail, e))[2]
    }
    // + = the elbow behind shoulder → hand, as the assembly pose bends it.
    expect(arm(bent)).toBeGreaterThan(0)
    const forward = value(rotateBone(still(), 'arm_near_lo', quatFromAxisAngle([0, 0, 1], -30)))
    expect(arm(value(reachTo(forward, 'arm_near_lo', [6, 36, 8])))).toBeLessThan(0)
    expect(arm(value(reachTo(still(), 'arm_near_lo', [6, 36, 8])))).toBeGreaterThan(0)
  })

  it('stretches straight towards a point out of reach, and refuses the top bone', () => {
    const sk = value(reachTo(still(), 'arm_near_lo', [60, 52.48, 8]))
    near(dir(posed(sk, 'arm_near_up')), [1, 0, 0])
    near(dir(posed(sk, 'arm_near_lo')), [1, 0, 0])
    expect(messages(reachTo(still(), 'root', [0, 0, 0]))).toEqual(['맨 위 뼈는 두 뼈 사슬의 아래 뼈가 될 수 없습니다.'])
  })

  it('bends a limb straightened by rounding the default way: elbow back, knee forward', () => {
    const elbow = (sk: Skeleton, chain: 'arm' | 'leg'): number => {
      const [s, e, t] = [posed(sk, `${chain}_near_up`).head, posed(sk, `${chain}_near_lo`).head, posed(sk, `${chain}_near_lo`).tail]
      return cross(sub(e, s), sub(t, e))[2]
    }
    for (const deg of [0, 30, 60, 100, 150, 200, 250, 300]) {
      const a = (deg * Math.PI) / 180
      const shoulder = posed(still(), 'arm_near_up').head
      const hip = posed(still(), 'leg_near_up').head
      const dir: Vec3 = [Math.sin(a), -Math.cos(a), 0]
      // Out of reach first (the limb ends straight), then back in: the side must not follow the rounding noise.
      const armOut = value(reachTo(still(), 'arm_near_lo', [shoulder[0] + 40 * dir[0], shoulder[1] + 40 * dir[1], shoulder[2]]))
      const armIn = value(reachTo(armOut, 'arm_near_lo', [shoulder[0] + 12 * dir[0], shoulder[1] + 12 * dir[1], shoulder[2]]))
      expect(elbow(armIn, 'arm'), `arm ${deg}°`).toBeGreaterThan(0)
      const legOut = value(reachTo(still(), 'leg_near_lo', [hip[0] + 60 * dir[0], hip[1] + 60 * dir[1], hip[2]]))
      const legIn = value(reachTo(legOut, 'leg_near_lo', [hip[0] + 20 * dir[0], hip[1] + 20 * dir[1], hip[2]]))
      expect(elbow(legIn, 'leg'), `leg ${deg}°`).toBeLessThan(0)
      // A straight arm aimed somewhere is still straight.
      const aimed = value(aimBone(still(), 'arm_near_up', [shoulder[0] + 10 * dir[0], shoulder[1] + 10 * dir[1], shoulder[2]]))
      const target = posed(aimed, 'arm_near_up').tail
      expect(elbow(value(reachTo(aimed, 'arm_near_lo', add(target, [3 * dir[0], 3 * dir[1], 0]))), 'arm'), `aimed ${deg}°`).toBeGreaterThan(0)
    }
  })

  it('keeps the feet on the ground after every pose edit', () => {
    const lowest = (sk: Skeleton): number => Math.min(...posedBones(sk).filter((b) => b.group === 'foot').flatMap((b) => [b.head[1], b.tail[1]]))
    const ankle = posed(human(), 'leg_near_lo').tail
    // An ankle dragged 2px back and down lifts the body instead of sinking the foot.
    const dragged = value(reachTo(human(), 'leg_near_lo', [ankle[0] - 2, ankle[1] - 2, ankle[2]]))
    expect(lowest(dragged)).toBeCloseTo(0, 1)
    expect(validateSkeleton(dragged).notReady).toEqual([])
    // A turned pelvis tips the whole figure; it still stands.
    const tipped = value(rotateBone(human(), 'root', quatFromAxisAngle([0, 0, 1], 20)))
    expect(lowest(tipped)).toBeCloseTo(0, 1)
    expect(validateSkeleton(tipped).notReady).toEqual([])
    // An arm turn moves nothing else.
    expect(value(rotateBone(human(), 'arm_near_up', quatFromAxisAngle([0, 0, 1], 10))).bones).toEqual(human().bones)
  })

  it('reaches straight towards the viewer from a hanging arm (the bend plane cannot be the side view)', () => {
    const sk = value(reachTo(still(), 'arm_near_lo', [0, 52.48, 23]))
    near(posed(sk, 'arm_near_lo').tail, [0, 52.48, 23], 1)
  })
})

describe('withBoneDefaults', () => {
  it('gives old bones the default flesh by group and their own part', () => {
    const old = value(attachWeapon(still()))
    const stored = { ...old, bones: old.bones.map(({ radius: _r, partOf: _p, ...b }) => b) }
    const sk = withBoneDefaults(stored)
    expect(sk.bones.every((b) => b.partOf === null)).toBe(true)
    expect(['torso', 'neck', 'head', 'arm_near_up', 'leg_near_up', 'foot_near', 'weapon', 'shoulder_near'].map((n) => bone(sk, n).radius)).toEqual([
      6.4, 2.24, 4.03, 1.92, 2.56, 1.6, 0, 6.4
    ])
    expect(defaultRadius('tail', 50, 9)).toBe(1)
    expect(withBoneDefaults(old)).toEqual(old)
  })
})

describe('scaleHeight', () => {
  it('scales around the origin and the feet stay on the ground, the flesh too', () => {
    const sk = value(scaleHeight(still(), 1.5))
    expect(bone(sk, 'root').head).toEqual([0, 45.12, 0])
    expect(bone(sk, 'foot_near').tail).toEqual([9.6, 0, 7.5])
    expect(bone(sk, 'head').tail).toEqual([0, 96, 0])
    expect(bone(sk, 'torso').radius).toBe(9.6)
  })

  it('keeps posed feet on the ground too', () => {
    const sk = value(scaleHeight(generateSkeleton('giant'), 2))
    expect(validateSkeleton(sk).notReady.map((p) => p.message)).toEqual(['옆에서 본 그림이 너무 큽니다(가로·세로 256px까지).'])
    expect(Math.min(...posedBones(sk).map((b) => b.tail[1]))).toBeLessThan(0.5)
  })

  it('refuses a factor that is not above 0', () => {
    expect(messages(scaleHeight(human(), 0))).toEqual(['0보다 큰 값을 적습니다.'])
  })
})

describe('groundJoints (발을 바닥에 붙이기)', () => {
  it('lifts every joint below the ground onto it, nothing else, in one edit, and says so in 확인', () => {
    let sk = generateSkeleton('spider')
    for (const [i, dy] of [[1, -1], [2, -4], [3, -10], [4, -6]] as const) {
      const tip = bone(sk, `leg${i}_near_lo`).tail
      sk = value(moveJoint(sk, `leg${i}_near_lo`, 'tail', [tip[0], tip[1] + dy, tip[2]], false))
    }
    const problem = validateSkeleton(sk).notReady.find((p) => p.action === 'ground')
    expect(problem?.about?.bones).toEqual(['leg1_near_lo', 'leg2_near_lo', 'leg3_near_lo', 'leg4_near_lo'])
    const fixed = value(groundJoints(sk))
    expect(validateSkeleton(fixed).notReady).toEqual([])
    for (const i of [1, 2, 3, 4]) {
      const before = bone(sk, `leg${i}_near_lo`).tail
      expect(bone(fixed, `leg${i}_near_lo`).tail).toEqual([before[0], 0, before[2]])
      expect(bone(fixed, `leg${i}_far_lo`)).toEqual(bone(sk, `leg${i}_far_lo`))
    }
    // Nothing below: the same skeleton back.
    expect(value(groundJoints(fixed))).toEqual(fixed)
  })
})

describe('pairsAgree', () => {
  it('takes twins with their roots on the mirror and bones as long, however each far leg is turned', () => {
    for (const t of ['human', 'quadruped', 'spider'] as const) expect(pairsAgree(generateSkeleton(t))).toBe(true)
    const spider = generateSkeleton('spider')
    const hip = bone(spider, 'hip2_far').head
    expect(pairsAgree(value(moveJoint(spider, 'hip2_far', 'head', [hip[0] + 6, hip[1], hip[2]], false)))).toBe(false)
    const foot = bone(spider, 'leg3_far_lo').tail
    expect(pairsAgree(value(moveJoint(spider, 'leg3_far_lo', 'tail', [foot[0] - 8, foot[1], foot[2]], false)))).toBe(false)
  })
})

describe('sameSegment / matchSegment (같은 마디)', () => {
  const spider = generateSkeleton('spider')
  it('finds every leg bone at the same place down its leg, on both sides', () => {
    expect(sameSegment(spider.bones, 'leg1_near_up')).toEqual(['leg1_far_up', 'leg2_far_up', 'leg3_far_up', 'leg4_far_up', 'leg2_near_up', 'leg3_near_up', 'leg4_near_up'])
    expect(sameSegment(spider.bones, 'leg1_near_lo')).toHaveLength(7)
    expect(sameSegment(spider.bones, 'head')).toEqual([])
  })

  it('gives them the bone flesh, or its joint height, in one edit', () => {
    let sk = value(setBoneMeta(spider, 'leg1_near_up', { radius: 3 }))
    sk = value(matchSegment(sk, 'leg1_near_up', { radius: true }))
    expect(sk.bones.filter((b) => b.name.endsWith('_up')).map((b) => b.radius)).toEqual(Array(8).fill(3))
    const wide = value(moveJoint(spider, 'leg1_near_up', 'tail', add(bone(spider, 'leg1_near_up').tail, [0, 0, 12]), false))
    const z = bone(wide, 'leg1_near_up').tail[2]
    const out = value(matchSegment(wide, 'leg1_near_up', { z: 'tail' }))
    expect(['leg2_near_up', 'leg3_near_up', 'leg4_near_up'].map((n) => bone(out, n).tail[2])).toEqual([z, z, z])
    // Each far knee moves as its near twin did, turned with its leg (not set to −z), and leg 1's own twin stays.
    const moved = (n: string): number => length(sub(bone(out, n).tail, bone(wide, n).tail))
    expect(moved('leg2_far_up')).toBeCloseTo(moved('leg2_near_up'), 1)
    expect(bone(out, 'leg1_far_up')).toEqual(bone(wide, 'leg1_far_up'))
    const knee = bone(spider, 'leg1_near_up').tail
    sk = value(matchSegment(spider, 'leg1_near_up', { y: 'tail' }))
    for (const n of sameSegment(spider.bones, 'leg1_near_up')) {
      expect(bone(sk, n).tail[1]).toBe(knee[1])
      expect(bone(sk, n).tail[0]).toBe(bone(spider, n).tail[0])
    }
  })
})

describe('scaleGroup and bodySliders', () => {
  it('다리 살 thickens the legs only', () => {
    const sk = value(scaleGroup(human(), 'leg_flesh', 2))
    expect(bone(sk, 'leg_near_up').radius).toBe(bone(human(), 'leg_near_up').radius * 2)
    expect(bone(sk, 'torso').radius).toBe(bone(human(), 'torso').radius)
  })

  it('lists 키, one slider per group that has bones (shoulders and hips are widths, not in 몸통), and 살', () => {
    expect(bodySliders(human()).map((s) => [s.key, s.label, s.value])).toEqual([
      ['height', '키', 63.06],
      ['head', '머리 크기', 8.96],
      ['neck', '목', 2.56],
      ['torso', '몸통', 22.4],
      ['arm', '팔', 20.48],
      ['leg', '다리', 27.52],
      ['foot', '발', 6.89],
      ['flesh', '몸 굵기', 6.4],
      ['leg_flesh', '다리 굵기', 2.56]
    ])
    expect(bodySliders(human()).find((s) => s.key === 'torso')?.bones).toEqual(['root', 'torso'])
    expect(bodySliders(armed()).find((s) => s.key === 'weapon')).toEqual({ key: 'weapon', label: '무기', bones: ['weapon'], value: 6.71 })
  })

  it('살 scales every radius; 머리 크기 scales the head radius with its length', () => {
    const fat = value(scaleGroup(still(), 'flesh', 1.5))
    expect(fat.bones.map((b) => b.radius)).toEqual(still().bones.map((b) => Math.round(b.radius * 150) / 100))
    expect(fat.bones.map((b) => b.head)).toEqual(still().bones.map((b) => b.head))
    const big = value(scaleGroup(still(), 'head', 2))
    expect([bone(big, 'head').radius, bone(big, 'neck').radius]).toEqual([8.06, 2.24])
  })

  it('changes only that group, connected children follow, an arm follows the torso end', () => {
    const before = still()
    const sk = value(scaleGroup(before, 'torso', 1.5))
    expect(len(bone(sk, 'torso'))).toBeCloseTo(len(bone(before, 'torso')) * 1.5, 1)
    expect(len(bone(sk, 'neck'))).toBeCloseTo(len(bone(before, 'neck')), 6)
    expect(bone(sk, 'arm_near_up').head[1]).toBe(bone(sk, 'torso').tail[1])
    expect(bone(sk, 'leg_near_up')).toEqual(bone(before, 'leg_near_up'))
    const arms = value(scaleGroup(value(attachWeapon(before)), 'arm', 2))
    expect(bone(arms, 'weapon').head).toEqual(bone(arms, 'arm_near_lo').tail)
    expect(len(bone(arms, 'arm_near_lo'))).toBeCloseTo(19.2, 6)
  })

  it('stands the body on the ground again after the legs change', () => {
    const sk = value(scaleGroup(still(), 'leg', 0.5))
    expect(bone(sk, 'root').head[1]).toBe(16.32)
    expect(bone(sk, 'foot_near').tail[1]).toBe(0)
    expect(bone(sk, 'head').tail[1]).toBe(50.24)
  })

  it('scales an added bone with its group', () => {
    const sk = value(addBone(human(), 'head'))
    expect(bodySliders(sk).find((s) => s.key === 'head')?.bones).toEqual(['head', 'bone_1'])
    expect(len(bone(value(scaleGroup(sk, 'head', 2)), 'bone_1'))).toBeCloseTo(8.96, 6)
  })

  it('splits quadruped legs into front and hind by where they hang', () => {
    const sliders = bodySliders(generateSkeleton('quadruped'))
    expect(sliders.map((s) => s.label)).toEqual(['키', '머리 크기', '목', '몸길이', '앞다리', '뒷다리', '발', '꼬리', '몸 굵기', '다리 굵기'])
    expect(sliders.find((s) => s.key === 'front_leg')?.bones).toEqual(['fl_far_up', 'fl_far_lo', 'fl_near_up', 'fl_near_lo'])
    expect(sliders.find((s) => s.key === 'hind_leg')?.bones).toEqual([
      'hl_far_thigh',
      'hl_far_shin',
      'hl_far_meta',
      'hl_near_thigh',
      'hl_near_shin',
      'hl_near_meta'
    ])
    expect(messages(scaleGroup(human(), 'wings', 2))).toEqual(['모르는 체형 값입니다: wings'])
  })
})

describe('validateSkeleton', () => {
  const broken = (sk: Skeleton): string[] => validateSkeleton(sk).broken.map((p) => p.message)
  const withBones = (bones: Bone[]): Skeleton => ({ ...human(), bones })

  it('names each broken invariant', () => {
    const bones = human().bones
    expect(broken(withBones(bones.map((b) => (b.name === 'neck' ? { ...b, name: '1neck' } : b))))).toContain(
      '뼈 이름은 영어 소문자로 시작하고 소문자·숫자·밑줄만 씁니다: 1neck'
    )
    expect(broken(withBones([...bones, { ...bones[1] }]))).toContain('같은 이름의 뼈가 있습니다: torso')
    expect(broken(withBones(bones.map((b) => (b.name === 'torso' ? { ...b, parent: null, connected: false } : b))))).toEqual([
      '맨 위 뼈(부모 없는 뼈)는 하나여야 합니다.'
    ])
    expect(broken(withBones([bones[0], bones[2], bones[1], ...bones.slice(3)]))).toContain('neck의 부모 torso가 없거나 뒤에 있습니다.')
    expect(broken(withBones(armed().bones.map((b) => (b.name === 'weapon' ? { ...b, tail: b.head } : b))))).toEqual(['weapon 뼈가 너무 짧습니다(1px 이상).'])
    const many = Array.from({ length: 64 }, (_, i): Bone => ({ ...bones[3], name: `b${i}`, parent: 'head', connected: false }))
    expect(broken(withBones([...bones, ...many]))).toEqual(['뼈는 64개까지입니다.'])
    expect(broken(withBones(bones.map((b) => (b.name === 'hip_near' ? { ...b, connected: true } : b))))).toEqual([
      'hip_near은 부모 끝에 붙어 있어야 합니다.'
    ])
    expect(broken({ ...human(), pose: { wing: [0, 0, 0, 1], head: [0, 0, 0, 2] } })).toEqual(['기준 자세가 틀립니다: wing', '기준 자세가 틀립니다: head'])
    expect(broken({ ...human(), pose: { head: [Number.NaN, 0, 0, 1] } })).toEqual(['기준 자세가 틀립니다: head'])
    const meta = (name: string, patch: Partial<Bone>): Bone[] => bones.map((b) => (b.name === name ? { ...b, ...patch } : b))
    expect(broken(withBones(meta('neck', { radius: -1 })))).toEqual(['neck의 굵기는 0–128px입니다.'])
    expect(broken(withBones(meta('neck', { radius: Number.NaN })))).toEqual(['neck의 굵기는 0–128px입니다.'])
    expect(broken(withBones(meta('neck', { partOf: 'neck' })))).toEqual(['neck은 자기 부위에 붙을 수 없습니다.'])
    expect(broken(withBones(meta('neck', { partOf: 'wing' })))).toEqual(['neck이 붙을 뼈 wing가 없습니다.'])
    expect(broken(withBones(meta('arm_near_lo', { partOf: 'root' })))).toEqual(['root은 다른 부위에 붙어 있어서 arm_near_lo이 붙을 수 없습니다.'])
  })

  it('stops sending when a bone of its own part is a dot in the side view', () => {
    const endOn = value(rotateBone(still(), 'arm_near_lo', quatFromAxisAngle([1, 0, 0], 90)))
    expect(validateSkeleton(endOn).notReady.map((p) => p.message)).toEqual(['옆에서 보면 점으로만 보여 그릴 수 없는 뼈가 있습니다: arm_near_lo'])
    expect(validateSkeleton(endOn).notReady[0].about).toEqual({ lead: '옆에서 보면 점으로만 보여 그릴 수 없는 뼈가 있습니다', bones: ['arm_near_lo'] })
    // Shoulders and hips are dots too, but they join the torso.
    expect(validateSkeleton(still()).notReady).toEqual([])
  })

  it('stops sending when the side view cannot be drawn', () => {
    const notReady = (sk: Skeleton): string[] => validateSkeleton(sk).notReady.map((p) => p.message)
    expect(notReady(value(scaleHeight(still(), 4)))).toEqual(['옆에서 본 그림이 너무 큽니다(가로·세로 256px까지).'])
    const toe = bone(still(), 'foot_near').tail
    const under: Vec3 = [toe[0], -3, toe[2]]
    expect(notReady(value(moveJoint(still(), 'foot_near', 'tail', under, false)))).toEqual(['땅 아래로 내려간 관절이 있습니다: foot_near'])
    expect(notReady(shifted(human(), 5))).toEqual(['땅에 닿은 발이 없습니다.'])
  })

  it('only warns about the ground for a free skeleton or one without feet', () => {
    const free = shifted({ ...human(), body: 'custom' }, 5)
    expect(validateSkeleton(free)).toEqual({
      broken: [],
      notReady: [],
      warnings: [{ field: 'side', message: '땅에 닿은 발이 없습니다. 이대로도 시작할 수 있습니다.', fix: '발 관절 하나의 높이(y)를 0으로 맞춥니다.' }]
    })
    const noFeet = value(removeBone(value(removeBone(shifted(human(), 5), 'foot_far')), 'foot_near'))
    expect(validateSkeleton(noFeet).warnings.map((p) => p.message)).toEqual(['땅에 닿은 발이 없습니다. 이대로도 시작할 수 있습니다.'])
  })
})
