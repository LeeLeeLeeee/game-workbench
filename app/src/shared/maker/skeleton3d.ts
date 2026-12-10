// Skeleton aggregate = the stored 3D bone tree + its reference pose (architecture §1-4, §3). Every edit is
// (skeleton, …) → Result<Skeleton>: a refusal leaves the skeleton as it was. Edits round coordinates (round2) and
// rotations (roundQuat) and keep the pose in bone order, so the same edits always give the same JSON.
import { posePresetsFor, RECIPES, type PosePreset, type PoseRecipe, type Turns } from './poseRecipes'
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
  scale,
  sub,
  type Quat,
  type Vec3
} from './vec3'

export { POSE_PRESETS, posePresetsFor, type PosePreset, type PosePresetCard } from './poseRecipes'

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

/** `arm_near_lo` ↔ `arm_far_lo`; null when the name has neither word. */
export function mirrorName(name: string): string | null {
  const words = name.split('_')
  if (!words.includes('near') && !words.includes('far')) return null
  return words.map((w) => (w === 'near' ? 'far' : w === 'far' ? 'near' : w)).join('_')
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

// ───────────────────────── Pose ─────────────────────────

/** Lowest posed joint of the foot bones; null without foot bones. */
function lowestFoot(sk: Skeleton): number | null {
  const ys = posedBones(sk)
    .filter((b) => b.group === 'foot')
    .flatMap((b) => [b.head[1], b.tail[1]])
  return ys.length === 0 ? null : Math.min(...ys)
}

/** Feet that stood on the ground before a resize stand on it after: the whole skeleton moves up or down. */
function regrounded(before: Skeleton, bones: Bone[]): Bone[] {
  const was = lowestFoot(before)
  const now = lowestFoot({ ...before, bones })
  if (was === null || now === null || roundHalfUp(was) !== 0) return bones
  const up: Vec3 = [0, was - now, 0]
  return bones.map((b) => ({ ...b, head: add(b.head, up), tail: add(b.tail, up) }))
}

// ───────────────────────── Structure edits ─────────────────────────

/** How many runs of its own group are above the bone: 0 for a leg's upper bone, 1 for the one under it. */
function segmentDepth(byName: ReadonlyMap<string, Bone>, b: Bone): number {
  let depth = 0
  for (let p = byName.get(b.parent ?? ''); p !== undefined && p.group === b.group; p = byName.get(p.parent ?? '')) depth++
  return depth
}

/**
 * 같은 마디: the other bones of the same group at the same place down their limb (every leg's upper bone, on both
 * sides), in stored order. Empty for a bone with no such others.
 */
export function sameSegment(bones: readonly Bone[], bone: string): string[] {
  const byName = new Map(bones.map((b) => [b.name, b]))
  const b = byName.get(bone)
  if (b === undefined) return []
  const depth = segmentDepth(byName, b)
  return bones.filter((x) => x.name !== bone && x.group === b.group && segmentDepth(byName, x) === depth).map((x) => x.name)
}

/** The bone and everything under it but a weapon's branch (a weapon stays in its own hand). */
function chainOf(bones: readonly Bone[], top: Bone): Bone[] {
  const left = new Set<string>()
  return subtree(bones, top.name).filter((b) => {
    if (b === top || (b.group !== 'weapon' && !left.has(b.parent as string))) return true
    left.add(b.name)
    return false
  })
}

/** A limb's foot: the lowest end in its chain (the tip on the ground), the first when several are as low. */
function tipOf(chain: readonly Bone[]): Vec3 {
  return chain.reduce((low, b) => (b.tail[1] < low[1] ? b.tail : low), chain[0].tail)
}

/** Each pair of limb tops (a near bone not under another near bone, and its far twin), with their chains. */
function limbPairs(sk: Skeleton): { near: Bone; far: Bone }[] {
  const byName = new Map(sk.bones.map((b) => [b.name, b]))
  return sk.bones.flatMap((near) => {
    if (near.side !== 'near' || byName.get(near.parent ?? '')?.side === 'near') return []
    const far = byName.get(mirrorName(near.name) ?? '')
    return far === undefined ? [] : [{ near, far }]
  })
}

/** How far (x) the far limb's foot is behind the near one's. */
const tipBack = (bones: readonly Bone[], near: Bone, far: Bone): number => tipOf(chainOf(bones, near))[0] - tipOf(chainOf(bones, far))[0]

/**
 * 반대쪽으로 복사's 뒤로 px to start from: how far (x) the far limb's foot is behind the near one's. The chain it
 * replaces says, else the other pairs (their middle value), else 2.5 times the limb's thickness. null for a top
 * connected to its parent: it sits on the end of its parent's twin.
 */
export function mirrorBack(sk: Skeleton, bone: string): number | null {
  const b = sk.bones.find((x) => x.name === bone)
  if (b === undefined || b.side === 'center') return null
  if (b.connected && b.parent !== null) return null
  const other = sk.bones.find((x) => x.name === (mirrorName(bone) ?? `${bone}_${b.side === 'near' ? 'far' : 'near'}`))
  if (other !== undefined) return px2(b.side === 'near' ? tipBack(sk.bones, b, other) : tipBack(sk.bones, other, b))
  const backs = limbPairs(sk)
    .map(({ near, far }) => tipBack(sk.bones, near, far))
    .sort((x, y) => x - y)
  if (backs.length > 0) return px2(backs[Math.floor(backs.length / 2)])
  return Math.round(5 * Math.max(0, ...chainOf(sk.bones, b).map((x) => x.radius)))
}

// ───────────────────────── Pose edits ─────────────────────────

/** The whole structure up or down so the posed feet (or the lowest joint without feet) stand on the ground. */
function grounded(sk: Skeleton, pose: Pose): Bone[] {
  const up: Vec3 = [0, -groundGap(posedBones({ ...sk, pose })), 0]
  return sk.bones.map((b) => ({ ...b, head: add(b.head, up), tail: add(b.tail, up) }))
}

/** Every pose edit ends here: a dragged ankle or a turned pelvis never leaves the feet under or above the ground. */
const settlePose = (sk: Skeleton, pose: Pose): Result<Skeleton> => settle(sk, grounded(sk, pose), pose)

/**
 * Assembly turns about z (the side-view plane), degrees on top of the parent: [near, far]; a centre limb is not turned.
 * Both forearms bend forward (flexion): a far forearm turned back would bend its elbow like a knee.
 */
const ASSEMBLY = { arm: [35, -30], forearm: [15, 10], leg: [15, -15] } as const
/** The weapon's turn in the world: forward and down, away from the body. */
const WEAPON_DEG = -30
/** How far out the elbow sits in the side view, in body + arm radii: a share, so 키 (which scales both) keeps the angles. */
const ELBOW_ROOM = 1.1

/**
 * An upper arm's [near, far] turn: ASSEMBLY.arm, or wider until its elbow clears the body flesh: ELBOW_ROOM × (the radius
 * of the centre bone it hangs from, through the shoulder, + its own) from the spine; 90° when the arm is too short for that.
 */
function armTurns(byName: ReadonlyMap<string, Bone>, b: Bone): [number, number] {
  let body = byName.get(b.parent ?? '')
  while (body !== undefined && body.side !== 'center') body = byName.get(body.parent ?? '')
  const clear = ELBOW_ROOM * ((body?.radius ?? 0) + b.radius)
  const len = boneLength(b)
  const least = clear >= len ? 90 : Math.ceil((Math.asin(clear / len) * 180) / Math.PI)
  return [Math.max(ASSEMBLY.arm[0], least), Math.min(ASSEMBLY.arm[1], -least)]
}

/** How far out each knee sits in the side view, in leg radii: a gap of about a pixel between the knees at 56px. */
const KNEE_ROOM = 1.25

/** A thigh's [near, far] turn: ASSEMBLY.leg, or wider until its knee is KNEE_ROOM × its radius from the spine. */
function legTurns(b: Bone): [number, number] {
  const clear = KNEE_ROOM * b.radius
  const len = boneLength(b)
  const least = clear >= len ? 90 : Math.ceil((Math.asin(clear / len) * 180) / Math.PI)
  return [Math.max(ASSEMBLY.leg[0], least), Math.min(ASSEMBLY.leg[1], -least)]
}

/** The thigh's knee already stands apart from its twin's in the side view (the spider template's staggered legs): not turned. */
function kneeApart(byName: ReadonlyMap<string, Bone>, b: Bone): boolean {
  const twin = byName.get(mirrorName(b.name) ?? '')
  return twin !== undefined && Math.abs(twin.tail[0] - b.tail[0]) >= KNEE_ROOM * b.radius
}

/** The assembly pose: limbs spread so the side view shows elbows, hands, knees and feet clear of the torso, feet kept flat. */
function assemblyPose(sk: Skeleton): Pose {
  const byName = new Map(sk.bones.map((b) => [b.name, b]))
  const world = new Map<string, number>()
  const pose: Pose = {}
  for (const b of sk.bones) {
    const parent = byName.get(b.parent ?? '')
    const up = parent === undefined ? 0 : (world.get(parent.name) as number)
    const grand = byName.get(parent?.parent ?? '')
    const limb = (deg: readonly [number, number]): number => (b.side === 'near' ? deg[0] : b.side === 'far' ? deg[1] : 0)
    let own = 0
    if (b.group === 'arm' && parent?.group !== 'arm') own = limb(armTurns(byName, b))
    else if (b.group === 'arm' && grand?.group !== 'arm') own = limb(ASSEMBLY.forearm)
    else if (b.group === 'leg' && parent?.group !== 'leg' && !kneeApart(byName, b)) own = limb(legTurns(b))
    else if (b.group === 'foot') own = -up
    else if (b.group === 'weapon' && parent?.group !== 'weapon') own = WEAPON_DEG - up
    world.set(b.name, up + own)
    if (own !== 0) pose[b.name] = quatFromAxisAngle([0, 0, 1], own)
  }
  return pose
}

/**
 * Which segment of its arm or leg a bone is: 0 the upper (upper arm, thigh), 1 the next (forearm, shin), … counted over the
 * same-group bones above it up to the body, so a connector of another group in between does not shift the count.
 */
function limbIndex(byName: ReadonlyMap<string, Bone>, b: Bone): number {
  let n = 0
  for (let p = byName.get(b.parent ?? ''); p !== undefined && p.group !== 'torso'; p = byName.get(p.parent ?? '')) {
    if (p.group === b.group) n++
  }
  return n
}

/** A recipe's turns, found by bone group and segment (limbIndex) like assemblyPose. */
function recipePose(sk: Skeleton, r: PoseRecipe): Pose {
  const byName = new Map(sk.bones.map((b) => [b.name, b]))
  const world = new Map<string, number>()
  const pose: Pose = {}
  for (const b of sk.bones) {
    const parent = byName.get(b.parent ?? '')
    const up = parent === undefined ? 0 : (world.get(parent.name) as number)
    const limb = (deg: Turns | undefined): number => (deg === undefined ? 0 : b.side === 'near' ? deg[0] : b.side === 'far' ? deg[1] : 0)
    const four = sk.body === 'quadruped'
    const front = four && b.group === 'leg' && frontLeg(sk, b)
    const segment = b.group === 'arm' || b.group === 'leg' ? limbIndex(byName, b) : -1
    let own = 0
    if (b.group === 'arm' && segment === 0) own = limb(r.arm)
    else if (b.group === 'arm' && segment === 1) own = limb(r.forearm)
    else if (b.group === 'leg' && segment === 0) own = limb(four ? (front ? r.frontLeg : r.hindLeg) : r.leg)
    else if (b.group === 'leg' && segment === 1) own = limb(four ? (front ? r.frontShin : r.hindShin) : r.shin)
    else if (b.group === 'foot') own = -up
    else if (b.group === 'weapon' && parent?.group !== 'weapon') own = (r.weapon ?? WEAPON_DEG) - up
    else if (b.group === 'torso' && b.side === 'center' && parent !== undefined && parent.parent === null) own = r.torso ?? 0
    else if (b.group === 'neck' && parent?.group !== 'neck') own = r.neck ?? 0
    world.set(b.name, up + own)
    if (own !== 0) pose[b.name] = quatFromAxisAngle([0, 0, 1], own)
  }
  return pose
}

/**
 * Replaces the whole pose with a preset of this body and stands the skeleton back on the ground. Refused when the preset
 * puts a joint under the ground on this skeleton's proportions (long arms in 웅크리기): it could not be sent.
 */
export function applyPosePreset(sk: Skeleton, preset: PosePreset): Result<Skeleton> {
  const card = posePresetsFor(sk.body).find((p) => p.id === preset)
  if (card === undefined) return fail([{ field: 'pose', message: '이 뼈대에는 없는 자세입니다.' }])
  const recipe = preset === 'assembly' || preset === 'rest' ? undefined : RECIPES[preset][sk.body]
  const pose = preset === 'assembly' ? assemblyPose(sk) : recipe === undefined ? {} : recipePose(sk, recipe)
  const r = settlePose(sk, pose)
  if (!r.ok) return r
  const below = posedBones(r.value)
    .filter((b) => roundHalfUp(b.head[1]) < 0 || roundHalfUp(b.tail[1]) < 0)
    .map((b) => b.name)
  if (below.length === 0) return r
  return fail([{ field: 'pose', message: `이 뼈대로는 ‘${card.label}’ 자세에서 땅 아래로 내려가는 관절이 있습니다: ${below.join(', ')}. 팔다리를 줄이거나 다른 자세를 고릅니다.` }])
}

/** Two poses turn the same bones the same way (within 1e-5: an edit rounds to 6 decimals). */
export function samePose(a: Pose, b: Pose): boolean {
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((k) => b[k] !== undefined && a[k].every((v, i) => Math.abs(v - b[k][i]) <= 1e-5))
}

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

// ───────────────────────── Body tools ─────────────────────────

const badFactor = (factor: number): boolean => !Number.isFinite(factor) || factor <= 0
const FACTOR_PROBLEM: Problem = { field: 'factor', message: '0보다 큰 값을 적습니다.' }

/** 키: every coordinate and radius around the origin (the ground under the pelvis). */
export function scaleHeight(sk: Skeleton, factor: number): Result<Skeleton> {
  if (badFactor(factor)) return fail([FACTOR_PROBLEM])
  const bones = sk.bones.map((b) => ({ ...b, head: scale(b.head, factor), tail: scale(b.tail, factor), radius: b.radius * factor }))
  return settle(sk, regrounded(sk, bones), sk.pose)
}

/** A quadruped leg is a front leg when the joint it hangs from is ahead of the middle of the torso joints. */
function frontLeg(sk: Skeleton, b: Bone): boolean {
  const byName = new Map(sk.bones.map((x) => [x.name, x]))
  let top = b
  for (let p = byName.get(top.parent ?? ''); p !== undefined && p.group === 'leg'; p = byName.get(p.parent ?? '')) top = p
  const xs = sk.bones.filter((x) => x.group === 'torso').flatMap((x) => [x.head[0], x.tail[0]])
  const mid = xs.length === 0 ? 0 : (Math.min(...xs) + Math.max(...xs)) / 2
  return top.head[0] > mid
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
