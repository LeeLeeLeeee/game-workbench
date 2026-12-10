// Skeleton aggregate = the stored 3D bone tree + its reference pose (architecture §1-4, §3). Every edit is
// (skeleton, …) → Result<Skeleton>: a refusal leaves the skeleton as it was. Edits round coordinates (round2) and
// rotations (roundQuat) and keep the pose in bone order, so the same edits always give the same JSON.
import { groundGap, posedBones, projectSide, worldTurns } from './projection'
import { fail, ok, type Problem, type Result } from './result'
import type { TemplateId } from './templates'
import {
  add,
  length,
  quatConj,
  quatFromAxisAngle,
  quatMul,
  round2,
  roundHalfUp,
  roundQuat,
  sub,
  type Quat,
  type Vec3
} from './vec3'


export type BoneSide = 'near' | 'far' | 'center'
export type BoneGroup = 'head' | 'neck' | 'torso' | 'arm' | 'leg' | 'foot' | 'tail' | 'weapon' | 'other'
export type BodyKind = 'biped' | 'quadruped' | 'custom'
export type BoneEnd = 'head' | 'tail'

export const BONE_SIDES: readonly BoneSide[] = ['near', 'far', 'center']
export const BONE_GROUPS: readonly BoneGroup[] = ['head', 'neck', 'torso', 'arm', 'leg', 'foot', 'tail', 'weapon', 'other']
export const BODY_KINDS: readonly BodyKind[] = ['biped', 'quadruped', 'custom']

export const MAX_BONES = 64
export const BONE_NAME = /^[a-z][a-z0-9_]{0,31}$/
export const MAX_RADIUS = 64

export interface Bone {
  /** Id; ^[a-z][a-z0-9_]*$, 1–32 characters, unique. */
  name: string
  /** null for the one top bone. */
  parent: string | null
  /** The joint the bone turns around, in structure coordinates (before the pose). */
  head: Vec3
  tail: Vec3
  /** The head sits on the parent's tail (an elbow, not a shoulder). */
  connected: boolean
  side: BoneSide
  group: BoneGroup
  /** Flesh half-thickness around the bone, px at target scale; 0 = none. 0–64. */
  radius: number
  /** Another bone whose part this bone's pixels join (a neck joins the head); null = its own part. */
  partOf: string | null
}

/** A bone as files from before radius and partOf hold it; withBoneDefaults fills them. */
export type StoredBone = Omit<Bone, 'radius' | 'partOf'> & Partial<Pick<Bone, 'radius' | 'partOf'>>

/** Bone name → turn around its head, on top of the parent's turn. A bone without one is not turned. */
export type Pose = Record<string, Quat>

export interface Skeleton {
  body: BodyKind
  /** Where it started; shown in lists, never computed with. */
  from: { template: TemplateId; preset: string | null; humanHeight?: number }
  /** Parents first. */
  bones: Bone[]
  pose: Pose
}

export type StoredSkeleton = Omit<Skeleton, 'bones'> & { bones: StoredBone[] }

/** A side-view problem, with what the editor's 확인 tab shows beside the message. */
export interface CheckProblem extends Problem {
  /** The bones it is about; `lead` is the message without their names (the tab shows them as buttons). */
  about?: { lead: string; bones: string[] }
  /** How to fix it, one line. */
  fix?: string
  /** A fix the editor does in one press: 'ground' = 발을 바닥에 붙이기 (groundJoints). */
  action?: 'ground'
}

export interface SkeletonCheck {
  /** Broken invariants: saving is refused. */
  broken: Problem[]
  /** The side view cannot be drawn: 다음 and 요청 저장 are off. */
  notReady: CheckProblem[]
  /** Shown only. */
  warnings: CheckProblem[]
}

/** A problem about some bones: `lead: a, b` as the message. */
const aboutBones = (lead: string, bones: string[], fix: string): CheckProblem => ({
  field: 'side',
  message: `${lead}: ${bones.join(', ')}`,
  about: { lead, bones },
  fix
})

// ───────────────────────── Helpers ─────────────────────────

const field = (name: string): string => `bones.${name}`
const SAME = 1e-6
const samePoint = (a: Vec3, b: Vec3): boolean => Math.abs(a[0] - b[0]) < SAME && Math.abs(a[1] - b[1]) < SAME && Math.abs(a[2] - b[2]) < SAME
const boneLength = (b: Bone): number => length(sub(b.tail, b.head))
const px2 = (x: number): number => Math.round(x * 100) / 100
const isIdentity = (q: Quat): boolean => q[0] === 0 && q[1] === 0 && q[2] === 0 && q[3] === 1

/** The bone and every bone under it, in stored order. */
function subtree(bones: readonly Bone[], name: string): Bone[] {
  const inside = new Set([name])
  return bones.filter((b) => {
    if (b.name !== name && (b.parent === null || !inside.has(b.parent))) return false
    inside.add(b.name)
    return true
  })
}

/** Top posed joint above the ground, px. */
const heightOf = (sk: Skeleton): number => Math.max(...posedBones(sk).flatMap((b) => [b.head[1], b.tail[1]]))

/** Shares of the height H (the head: of its own length). */
const RADIUS_SHARE: Readonly<Record<BoneGroup, number>> = {
  head: 0.45,
  neck: 0.035,
  torso: 0.1,
  arm: 0.03,
  leg: 0.04,
  foot: 0.025,
  tail: 0.02,
  weapon: 0,
  other: 0.02
}

/** The flesh a bone gets when nothing says otherwise: by group from the skeleton height; a head from its own length. */
export function defaultRadius(group: BoneGroup, height: number, boneLength: number): number {
  return px2(RADIUS_SHARE[group] * (group === 'head' ? boneLength : height))
}

/** Files from before radius and partOf: radius by group from the posed height, partOf null (they keep their parts). */
export function withBoneDefaults(sk: StoredSkeleton): Skeleton {
  const bones = sk.bones.map((b) => ({ ...b, radius: b.radius ?? 0, partOf: b.partOf ?? null }))
  if (sk.bones.every((b) => b.radius !== undefined)) return { ...sk, bones }
  const height = heightOf({ ...sk, bones })
  return { ...sk, bones: bones.map((b, i) => (sk.bones[i].radius !== undefined ? b : { ...b, radius: defaultRadius(b.group, height, boneLength(b)) })) }
}

/** Rounded, keys in a fixed order, pose in bone order without no-turns, then the invariants. */
function settle(sk: Skeleton, bones: readonly Bone[], pose: Pose): Result<Skeleton> {
  const next: Skeleton = {
    body: sk.body,
    from: sk.from,
    bones: bones.map((b) => ({
      name: b.name,
      parent: b.parent,
      head: round2(b.head),
      tail: round2(b.tail),
      connected: b.connected,
      side: b.side,
      group: b.group,
      radius: px2(b.radius),
      partOf: b.partOf
    })),
    pose: Object.fromEntries(
      bones.flatMap((b) => {
        const q = pose[b.name]
        if (q === undefined) return []
        const r = roundQuat(q)
        return isIdentity(r) ? [] : [[b.name, r]]
      })
    )
  }
  const broken = brokenProblems(next)
  return broken.length > 0 ? fail(broken) : ok(next)
}

/** The whole structure up or down so the posed feet (or the lowest joint without feet) stand on the ground. */
function grounded(sk: Skeleton, pose: Pose): Bone[] {
  const up: Vec3 = [0, -groundGap(posedBones({ ...sk, pose })), 0]
  return sk.bones.map((b) => ({ ...b, head: add(b.head, up), tail: add(b.tail, up) }))
}

/** Every pose edit ends here: a dragged ankle or a turned pelvis never leaves the feet under or above the ground. */
const settlePose = (sk: Skeleton, pose: Pose): Result<Skeleton> => settle(sk, grounded(sk, pose), pose)

const WEAPON_DEG = -30

// ───────────────────────── Weapon ─────────────────────────

/** The near arm's last bone: the first near arm bone, in bone order, with no arm bone anywhere under it (a wrist in between too). */
function nearHand(sk: Skeleton): Bone | undefined {
  return sk.bones.find((b) => b.group === 'arm' && b.side === 'near' && !subtree(sk.bones, b.name).some((c) => c !== b && c.group === 'arm'))
}

/**
 * 무기 붙이기: a `weapon` bone on the near hand, 0.1 × the height forward (at least 4px) and 2px out, pointing WEAPON_DEG in the world
 * whatever the arm's pose. It goes right after the hand's bones, where the biped templates used to put it.
 */
export function attachWeapon(sk: Skeleton): Result<Skeleton> {
  const problem = (message: string): Result<Skeleton> => fail([{ field: 'bones.weapon', message }])
  if (sk.bones.some((b) => b.group === 'weapon')) return problem('무기가 이미 있습니다.')
  const hand = nearHand(sk)
  if (hand === undefined) return problem('무기를 쥘 가까운 쪽 팔이 없습니다.')
  if (sk.bones.some((b) => b.name === 'weapon')) return problem('weapon이라는 이름의 뼈가 이미 있습니다.')
  if (sk.bones.length >= MAX_BONES) return problem(`뼈는 ${MAX_BONES}개까지입니다.`)
  // The structure's own height (top joint − lowest joint, no pose): the height the template numbers were made from.
  const ys = sk.bones.flatMap((b) => [b.head[1], b.tail[1]])
  const height = Math.max(...ys) - Math.min(...ys)
  const weapon: Bone = {
    name: 'weapon',
    parent: hand.name,
    head: hand.tail,
    // A flat custom skeleton (no height) still gets a weapon the side view can see.
    tail: add(hand.tail, [Math.max(4, 0.1 * height), 0, 2]),
    connected: true,
    side: 'near',
    group: 'weapon',
    radius: 0,
    partOf: null
  }
  const at = sk.bones.indexOf(subtree(sk.bones, hand.name).at(-1) as Bone) + 1
  const own = quatMul(quatConj(worldTurns(sk).get(hand.name) as Quat), quatFromAxisAngle([0, 0, 1], WEAPON_DEG))
  return settlePose({ ...sk, bones: [...sk.bones.slice(0, at), weapon, ...sk.bones.slice(at)] }, { ...sk.pose, weapon: own })
}

/** 무기 떼기: every weapon bone with everything under it; bones that joined their parts get their own. */
export function detachWeapon(sk: Skeleton): Result<Skeleton> {
  const weapons = sk.bones.filter((b) => b.group === 'weapon')
  if (weapons.length === 0) return fail([{ field: 'bones.weapon', message: '무기가 없습니다.' }])
  const gone = new Set(weapons.flatMap((w) => subtree(sk.bones, w.name).map((b) => b.name)))
  const bones = sk.bones.filter((b) => !gone.has(b.name)).map((b) => (b.partOf !== null && gone.has(b.partOf) ? { ...b, partOf: null } : b))
  const pose: Pose = Object.fromEntries(Object.entries(sk.pose).filter(([k]) => !gone.has(k)))
  return settlePose({ ...sk, bones }, pose)
}

// ───────────────────────── Checks ─────────────────────────

/** The invariants (architecture §1-4, §3-7 broken rows). */
function brokenProblems(sk: Skeleton): Problem[] {
  const problems: Problem[] = []
  if (sk.bones.length > MAX_BONES) problems.push({ field: 'bones', message: `뼈는 ${MAX_BONES}개까지입니다.` })
  const seen = new Map<string, Bone>()
  for (const b of sk.bones) {
    if (!BONE_NAME.test(b.name)) {
      problems.push({ field: field(b.name), message: `뼈 이름은 영어 소문자로 시작하고 소문자·숫자·밑줄만 씁니다: ${b.name}` })
    }
    if (seen.has(b.name)) problems.push({ field: field(b.name), message: `같은 이름의 뼈가 있습니다: ${b.name}` })
    const parent = b.parent === null ? undefined : seen.get(b.parent)
    if (b.parent !== null && parent === undefined) {
      problems.push({ field: field(b.name), message: `${b.name}의 부모 ${b.parent}가 없거나 뒤에 있습니다.` })
    }
    if (!(boneLength(b) >= 1 - 1e-9)) problems.push({ field: field(b.name), message: `${b.name} 뼈가 너무 짧습니다(1px 이상).` })
    if (b.connected && (parent === undefined || !samePoint(b.head, parent.tail))) {
      problems.push({ field: field(b.name), message: `${b.name}은 부모 끝에 붙어 있어야 합니다.` })
    }
    if (!(b.radius >= 0 && b.radius <= MAX_RADIUS)) problems.push({ field: field(b.name), message: `${b.name}의 굵기는 0–${MAX_RADIUS * 2}px입니다.` })
    seen.set(b.name, b)
  }
  for (const b of sk.bones) {
    if (b.partOf === null) continue
    const target = sk.bones.find((x) => x.name === b.partOf)
    if (b.partOf === b.name) problems.push({ field: field(b.name), message: `${b.name}은 자기 부위에 붙을 수 없습니다.` })
    else if (target === undefined) problems.push({ field: field(b.name), message: `${b.name}이 붙을 뼈 ${b.partOf}가 없습니다.` })
    else if (target.partOf !== null) {
      problems.push({ field: field(b.name), message: `${b.partOf}은 다른 부위에 붙어 있어서 ${b.name}이 붙을 수 없습니다.` })
    }
  }
  if (sk.bones.filter((b) => b.parent === null).length !== 1) {
    problems.push({ field: 'bones', message: '맨 위 뼈(부모 없는 뼈)는 하나여야 합니다.' })
  }
  for (const [name, q] of Object.entries(sk.pose)) {
    if (!seen.has(name) || !(Math.abs(Math.hypot(...q) - 1) <= 1e-5)) problems.push({ field: `pose.${name}`, message: `기준 자세가 틀립니다: ${name}` })
  }
  return problems
}

/** Invariants (broken), then the side view (notReady, warnings). The side view is only checked on a whole skeleton. */
export function validateSkeleton(sk: Skeleton): SkeletonCheck {
  const broken = brokenProblems(sk)
  if (broken.length > 0) return { broken, notReady: [], warnings: [] }
  const notReady: CheckProblem[] = []
  const warnings: CheckProblem[] = []
  const side = projectSide(sk)
  if (side.canvas[0] > 256 || side.canvas[1] > 256) {
    notReady.push({ field: 'side', message: '옆에서 본 그림이 너무 큽니다(가로·세로 256px까지).', fix: '체형 탭에서 키를 줄이거나, 멀리 뻗은 뼈를 몸 쪽으로 옮깁니다.' })
  }
  // A bone seen end-on has no pixels of its own to cut; one that joins another part (a shoulder) is fine.
  const dots = side.bones.filter((b) => b.part === b.name && b.pivot[0] === b.end[0] && b.pivot[1] === b.end[1]).map((b) => b.name)
  if (dots.length > 0) {
    notReady.push(aboutBones('옆에서 보면 점으로만 보여 그릴 수 없는 뼈가 있습니다', dots, '뼈 끝을 앞뒤나 위아래로 옮겨 길이를 주거나, ‘선택한 뼈’의 ‘부위’에서 붙어 있는 뼈의 부위에 포함시킵니다.'))
  }
  const posed = posedBones(sk)
  const height = (v: Vec3): number => roundHalfUp(v[1])
  const below = posed.filter((b) => height(b.head) < 0 || height(b.tail) < 0).map((b) => b.name)
  if (below.length > 0) {
    notReady.push({ ...aboutBones('땅 아래로 내려간 관절이 있습니다', below, '그 관절의 높이(y)를 0 이상으로 올리거나, ‘발을 바닥에 붙이기’를 누릅니다.'), action: 'ground' })
  }
  const feet = posed.filter((b) => b.group === 'foot')
  const grounded = (feet.length > 0 ? feet : posed).some((b) => height(b.head) === 0 || height(b.tail) === 0)
  if (grounded) return { broken, notReady, warnings }
  const toGround = '발 관절 하나의 높이(y)를 0으로 맞춥니다.'
  if (sk.body !== 'custom' && feet.length > 0) notReady.push({ field: 'side', message: '땅에 닿은 발이 없습니다.', fix: toGround })
  else warnings.push({ field: 'side', message: '땅에 닿은 발이 없습니다. 이대로도 시작할 수 있습니다.', fix: toGround })
  return { broken, notReady, warnings }
}
