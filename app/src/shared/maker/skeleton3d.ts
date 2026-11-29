// Skeleton aggregate = the stored 3D bone tree + its reference pose (architecture §1-4, §3). Every edit is
// (skeleton, …) → Result<Skeleton>: a refusal leaves the skeleton as it was. Edits round coordinates (round2) and
// rotations (roundQuat) and keep the pose in bone order, so the same edits always give the same JSON.
import { posePresetsFor, RECIPES, type PosePreset, type PoseRecipe, type Turns } from './poseRecipes'
import { groundGap, posedBones, projectSide, worldTurns } from './projection'
import { fail, ok, type Problem, type Result } from './result'
import type { TemplateId } from './templates'
import {
  IDENTITY,
  add,
  cross,
  dot,
  length,
  normalize,
  quatBetween,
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

/** A body tool: measures the skeleton now and scales its bones (scaleHeight / scaleGroup). Not saved. */
export interface BodySlider {
  /** 'height', a bone group, 'front_leg' / 'hind_leg' on a quadruped, 'flesh', or 'leg_flesh' (the legs' flesh). */
  key: string
  label: string
  /** Bones whose length it changes; empty for the height and the flesh (everything). */
  bones: string[]
  /** px: the longest chain of those bones; the height is the top joint, the flesh the thickest radius. */
  value: number
}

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
const missing = (name: string): Problem => ({ field: field(name), message: `없는 뼈입니다: ${name}` })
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

/** Moves one joint: the tail it is and the connected heads on it move together. Descendants stay. */
function movedJoint(bones: readonly Bone[], name: string, end: BoneEnd, to: Vec3): Bone[] {
  const b = bones.find((x) => x.name === name) as Bone
  if (end === 'head' && (!b.connected || b.parent === null)) return bones.map((x) => (x.name === name ? { ...x, head: to } : x))
  // The bone whose tail is this joint.
  const owner = end === 'tail' ? name : b.parent
  return bones.map((x) => {
    if (x.name === owner) return { ...x, tail: to }
    if (x.parent === owner && x.connected) return { ...x, head: to }
    return x
  })
}

/**
 * Moves one joint and every bone below it by `by` (아래 뼈도 같이): a free head takes its bone's whole branch, a tail
 * (or a connected head, its parent's tail) takes the bones hanging under it.
 */
function movedBranch(bones: readonly Bone[], name: string, end: BoneEnd, by: Vec3): Bone[] {
  const b = bones.find((x) => x.name === name) as Bone
  const shift = (x: Bone): Bone => ({ ...x, head: add(x.head, by), tail: add(x.tail, by) })
  if (end === 'head' && (!b.connected || b.parent === null)) {
    const inside = new Set(subtree(bones, name).map((x) => x.name))
    return bones.map((x) => (inside.has(x.name) ? shift(x) : x))
  }
  const owner = end === 'tail' ? name : (b.parent as string)
  const below = new Set(subtree(bones, owner).map((x) => x.name))
  return bones.map((x) => {
    if (x.name === owner) return { ...x, tail: add(x.tail, by) }
    return below.has(x.name) ? shift(x) : x
  })
}

const jointAt = (b: Bone, end: BoneEnd): Vec3 => (end === 'head' ? b.head : b.tail)

/** A limb's root: the free head of a bone hanging from another side's bone (a hip on the body), where twin limbs start. */
function isLimbRoot(bones: readonly Bone[], b: Bone, end: BoneEnd): boolean {
  if (end !== 'head' || b.connected) return false
  const parent = bones.find((x) => x.name === b.parent)
  return parent !== undefined && parent.side !== b.side
}

/**
 * symmetric: the mirror bone's same joint moves as much as this one did, z flipped (dx, dy, −dz) and turned about the
 * up axis as far as its limb is turned from this one (pairTurn). On a skeleton that is exactly mirrored that lands it on
 * [x, y, −z]; a far leg turned back to be seen from the side (거미) keeps its turn and shape. A limb's root goes to the
 * exact mirror (2026-11-22: twin legs start from the same place).
 * branch: the bones below the joint move with it (movedBranch).
 */
export function moveJoint(sk: Skeleton, bone: string, end: BoneEnd, to: Vec3, symmetric: boolean, branch = false): Result<Skeleton> {
  const b = sk.bones.find((x) => x.name === bone)
  if (b === undefined) return fail([missing(bone)])
  const by = sub(to, jointAt(b, end))
  let bones = branch ? movedBranch(sk.bones, bone, end, by) : movedJoint(sk.bones, bone, end, to)
  const twinName = symmetric ? mirrorName(bone) : null
  const twin = sk.bones.find((x) => x.name === twinName)
  if (twin === undefined) return settle(sk, bones, sk.pose)
  // The move mirrored and turned as far as the twin limb is turned, so a turned pair keeps its shape; a root on the mirror.
  const twinBy: Vec3 = isLimbRoot(sk.bones, b, end) ? sub([to[0], to[1], -to[2]], jointAt(twin, end)) : turnedUp([by[0], by[1], -by[2]], pairTurn(sk.bones, bone))
  bones = branch ? movedBranch(bones, twin.name, end, twinBy) : movedJoint(bones, twin.name, end, add(jointAt(twin, end), twinBy))
  return settle(sk, bones, sk.pose)
}

/**
 * 발을 바닥에 붙이기 (2026-11-22): every joint below the ground (as 확인 counts it, posed) is lifted onto it, one at a
 * time and nothing else moved, as one edit. Under a pose a lift turns with the bones above, so it is measured again
 * until every joint is up or the tries run out.
 */
export function groundJoints(sk: Skeleton): Result<Skeleton> {
  let now = sk
  for (let tries = 0; tries < 4 * sk.bones.length; tries++) {
    const low = posedBones(now)
      .flatMap((b) => (['tail', 'head'] as const).map((end) => ({ name: b.name, end, y: jointAt(b, end)[1] })))
      .find((j) => roundHalfUp(j.y) < 0)
    if (low === undefined) return ok(now)
    const b = now.bones.find((x) => x.name === low.name) as Bone
    const at = jointAt(b, low.end)
    const next = moveJoint(now, low.name, low.end, [at[0], at[1] - low.y, at[2]], false)
    if (!next.ok) return next
    now = next.value
  }
  return ok(now)
}

/** A child on the parent's tail, half the parent's length (at least 4px) along it, named bone_<n>, its own part with the default flesh. */
export function addBone(sk: Skeleton, parent: string, name?: string): Result<Skeleton> {
  const p = sk.bones.find((b) => b.name === parent)
  if (p === undefined) return fail([missing(parent)])
  const taken = new Set(sk.bones.map((b) => b.name))
  let n = 1
  while (taken.has(`bone_${n}`)) n++
  const dir = sub(p.tail, p.head)
  const long = Math.max(4, boneLength(p) / 2)
  const tail = add(p.tail, scale(dir, long / length(dir)))
  const radius = defaultRadius(p.group, heightOf(sk), long)
  const child: Bone = { name: name ?? `bone_${n}`, parent, head: p.tail, tail, connected: true, side: p.side, group: p.group, radius, partOf: null }
  return settle(sk, [...sk.bones, child], sk.pose)
}

/** Children move to the removed bone's parent; they stay connected only if their head is on its tail. Bones that joined its part get their own. */
export function removeBone(sk: Skeleton, bone: string): Result<Skeleton> {
  const b = sk.bones.find((x) => x.name === bone)
  if (b === undefined) return fail([missing(bone)])
  const parent = sk.bones.find((x) => x.name === b.parent)
  if (parent === undefined) return fail([{ field: field(bone), message: '맨 위 뼈는 지울 수 없습니다.' }])
  const bones = sk.bones
    .filter((x) => x.name !== bone)
    .map((x) => (x.partOf === bone ? { ...x, partOf: null } : x))
    .map((x) => (x.parent !== bone ? x : { ...x, parent: parent.name, connected: x.connected && samePoint(x.head, parent.tail) }))
  return settle(sk, bones, sk.pose)
}

/** 삭제 (아래 뼈 포함): the bone and every bone under it go (settle drops their turns); bones that joined one of them get their own part. */
export function removeBranch(sk: Skeleton, bone: string): Result<Skeleton> {
  const b = sk.bones.find((x) => x.name === bone)
  if (b === undefined) return fail([missing(bone)])
  if (b.parent === null) return fail([{ field: field(bone), message: '맨 위 뼈는 지울 수 없습니다.' }])
  const gone = new Set(subtree(sk.bones, bone).map((x) => x.name))
  const bones = sk.bones.filter((x) => !gone.has(x.name)).map((x) => (x.partOf !== null && gone.has(x.partOf) ? { ...x, partOf: null } : x))
  return settle(sk, bones, sk.pose)
}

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

/**
 * 같은 마디에도 적용: the bone's 살 두께, the height (y) of its `end` joint, or how far out to the side (z) it is, on every
 * bone of its segment too; one edit. z is set on this side's bones and their twins follow as 대칭 편집 moves them (turned
 * as far as each pair is), so turned pairs keep their shape; an other-side bone without a twin here gets −z.
 */
export function matchSegment(sk: Skeleton, bone: string, what: { radius: true } | { y: BoneEnd } | { z: BoneEnd }): Result<Skeleton> {
  const b = sk.bones.find((x) => x.name === bone)
  if (b === undefined) return fail([missing(bone)])
  let next: Result<Skeleton> = ok(sk)
  const segment = sameSegment(sk.bones, bone)
  for (const name of segment) {
    if (!next.ok) return next
    if ('radius' in what) {
      next = setBoneMeta(next.value, name, { radius: b.radius })
      continue
    }
    const other = next.value.bones.find((x) => x.name === name) as Bone
    if ('y' in what) {
      const at = jointAt(other, what.y)
      next = moveJoint(next.value, name, what.y, [at[0], jointAt(b, what.y)[1], at[2]], false)
      continue
    }
    // This side's bones take the z; their twins follow turned (대칭 편집's move), so a turned pair keeps its shape.
    // An other-side bone with a twin here is left to that twin, and this bone's own twin stays as it is.
    const across = other.side !== b.side && other.side !== 'center' && b.side !== 'center'
    const twinHere = segment.includes(mirrorName(name) ?? '') || mirrorName(name) === bone
    if (across && twinHere) continue
    const at = jointAt(other, what.z)
    const z = jointAt(b, what.z)[2]
    next = moveJoint(next.value, name, what.z, [at[0], at[1], across ? -z : z], !across)
  }
  return next
}

/** How many bones hang under the bone, all the way down. */
export const bonesBelow = (bones: readonly Bone[], bone: string): number => subtree(bones, bone).length - 1

export function renameBone(sk: Skeleton, bone: string, name: string): Result<Skeleton> {
  if (!sk.bones.some((b) => b.name === bone)) return fail([missing(bone)])
  if (name === bone) return ok(sk)
  const to = (n: string): string => (n === bone ? name : n)
  const bones = sk.bones.map((b) => ({
    ...b,
    name: to(b.name),
    parent: b.parent === null ? null : to(b.parent),
    partOf: b.partOf === null ? null : to(b.partOf)
  }))
  const pose = Object.fromEntries(Object.entries(sk.pose).map(([k, q]) => [k === bone ? name : k, q]))
  return settle(sk, bones, pose)
}

export interface BoneMeta {
  group?: BoneGroup
  side?: BoneSide
  connected?: boolean
  radius?: number
  partOf?: string | null
}

/** Turning connected on puts the head on the parent's tail. */
export function setBoneMeta(sk: Skeleton, bone: string, meta: BoneMeta): Result<Skeleton> {
  const b = sk.bones.find((x) => x.name === bone)
  if (b === undefined) return fail([missing(bone)])
  const parent = sk.bones.find((x) => x.name === b.parent)
  const connected = meta.connected ?? b.connected
  if (connected && parent === undefined) return fail([{ field: field(bone), message: '맨 위 뼈는 붙일 부모가 없습니다.' }])
  const head = connected && parent !== undefined ? parent.tail : b.head
  const next: Bone = {
    ...b,
    group: meta.group ?? b.group,
    side: meta.side ?? b.side,
    connected,
    head,
    radius: meta.radius ?? b.radius,
    partOf: meta.partOf === undefined ? b.partOf : meta.partOf
  }
  return settle(sk, sk.bones.map((x) => (x.name === bone ? next : x)), sk.pose)
}

/** The bone (and everything under it) hangs from another bone; its head stays where it is, so it is no longer connected. */
export function setParent(sk: Skeleton, bone: string, parent: string): Result<Skeleton> {
  const b = sk.bones.find((x) => x.name === bone)
  if (b === undefined) return fail([missing(bone)])
  if (!sk.bones.some((x) => x.name === parent)) return fail([missing(parent)])
  if (b.parent === null) return fail([{ field: field(bone), message: '맨 위 뼈는 부모를 바꿀 수 없습니다.' }])
  if (b.parent === parent) return ok(sk)
  const moving = subtree(sk.bones, bone)
  if (moving.some((x) => x.name === parent)) {
    return fail([{ field: field(bone), message: `‘${parent}’은(는) 이 뼈이거나 이 뼈 아래에 있어서 부모가 될 수 없습니다.` }])
  }
  // The subtree moves to just after the new parent, so parents still come first.
  const rest = sk.bones.filter((x) => !moving.includes(x))
  const at = rest.findIndex((x) => x.name === parent) + 1
  const moved = moving.map((x) => (x === b ? { ...x, parent, connected: false } : x))
  return settle(sk, [...rest.slice(0, at), ...moved, ...rest.slice(at)], sk.pose)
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

/** How far a twin root may be off the mirror (px), and a twin bone's length off its pair's, and still count as a pair. */
const ROOT_SLACK = 0.5
const LENGTH_SLACK = 1

/**
 * Whether every pair of limbs is a pair (2026-11-22): the far root on the near one's mirror, and every bone as long as
 * its twin. How far each far leg is turned about its root may differ from pair to pair (거미). A skeleton with no pairs
 * agrees. 대칭 편집 starts off when they do not: it would bend the far ones.
 */
export function pairsAgree(sk: Skeleton): boolean {
  const byName = new Map(sk.bones.map((b) => [b.name, b]))
  return limbPairs(sk).every(({ near, far }) => {
    if (length(sub(far.head, [near.head[0], near.head[1], -near.head[2]])) > ROOT_SLACK) return false
    return chainOf(sk.bones, near).every((b) => {
      const twin = byName.get(mirrorName(b.name) ?? '')
      return twin === undefined || Math.abs(boneLength(twin) - boneLength(b)) <= LENGTH_SLACK
    })
  })
}

/**
 * How far the twin limb is turned about the up axis through its root (radians), from this bone's limb mirrored: the
 * angle between the two feet as seen from above. 0 for a bone outside a pair, or a foot on the root's line.
 */
function pairTurn(bones: readonly Bone[], name: string): number {
  const byName = new Map(bones.map((b) => [b.name, b]))
  let top = byName.get(name)
  if (top === undefined || top.side === 'center') return 0
  for (let p = byName.get(top.parent ?? ''); p !== undefined && p.side === top.side; p = byName.get(p.parent ?? '')) top = p
  const twin = byName.get(mirrorName(top.name) ?? '')
  if (twin === undefined) return 0
  const mine = sub(tipOf(chainOf(bones, top)), top.head)
  const theirs = sub(tipOf(chainOf(bones, twin)), twin.head)
  if (Math.hypot(mine[0], mine[2]) < 1e-6 || Math.hypot(theirs[0], theirs[2]) < 1e-6) return 0
  return Math.atan2(theirs[2], theirs[0]) - Math.atan2(-mine[2], mine[0])
}

/** v turned by `angle` about the up axis (x toward z). */
const turnedUp = (v: Vec3, angle: number): Vec3 => [v[0] * Math.cos(angle) - v[2] * Math.sin(angle), v[1], v[0] * Math.sin(angle) + v[2] * Math.cos(angle)]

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

/**
 * Turns the points about the up axis through `root` so that `tip` moves `dx` along x (as far as it can), staying on
 * its side of the root (z sign; `side` when it is on the root's line). Heights stay: a foot on the ground stays on it.
 */
function turnedAbout(root: Vec3, tip: Vec3, dx: number, side: 1 | -1): (p: Vec3) => Vec3 {
  const x = tip[0] - root[0]
  const z = tip[2] - root[2]
  const reach = Math.hypot(x, z)
  if (reach < 1e-6 || dx === 0) return (p) => p
  const sign = z === 0 ? side : Math.sign(z)
  const angle = sign * Math.acos(Math.min(1, Math.max(-1, (x + dx) / reach))) - Math.atan2(z, x)
  return (p) => {
    const px = p[0] - root[0]
    const pz = p[2] - root[2]
    const r = Math.hypot(px, pz)
    const a = Math.atan2(pz, px) + angle
    return [root[0] + r * Math.cos(a), p[1], root[2] + r * Math.sin(a)]
  }
}

/**
 * 반대쪽으로 복사: a near (or far) bone and everything under it but weapons, copied to the other side, z flipped. A
 * chain bone without near/far in its name gets its side's word first (bone_1 → bone_1_near), so the copy pairs with it.
 * An existing chain of the copy's name is replaced. Twin legs start from the same place (2026-11-22): the copy's root is
 * the exact mirror of the original's, and the limb under it turns about the up axis through the root until its foot is
 * `back` px behind the original's (mirrorBack when left out, shown in the editor before the press), the foot staying on
 * the ground. A connected top sits on the end of its parent's twin instead.
 */
export function mirrorChain(sk: Skeleton, bone: string, back?: number): Result<Skeleton> {
  const found = sk.bones.find((b) => b.name === bone)
  if (found === undefined) return fail([missing(bone)])
  if (found.side === 'center') return fail([{ field: field(bone), message: '가까운 쪽이나 먼 쪽 뼈만 반대쪽으로 복사합니다.' }])
  const from = found.side
  const to: BoneSide = from === 'near' ? 'far' : 'near'

  let base = sk
  let topName = bone
  for (const b of chainOf(sk.bones, found)) {
    if (mirrorName(b.name) !== null) continue
    const renamed = renameBone(base, b.name, `${b.name}_${from}`)
    if (!renamed.ok) return renamed
    base = renamed.value
    if (b.name === bone) topName = `${b.name}_${from}`
  }
  const top = base.bones.find((b) => b.name === topName) as Bone
  const other = (n: string): string => mirrorName(n) as string
  const flip = (v: Vec3): Vec3 => [v[0], v[1], -v[2]]
  const parent = base.bones.find((b) => b.name === top.parent)
  const twinParent = parent?.side === from ? base.bones.find((b) => b.name === mirrorName(parent.name)) : undefined
  const topParent = twinParent?.name ?? top.parent

  const chain = chainOf(base.bones, top)
  const inChain = new Set(chain.map((b) => b.name))
  const old = base.bones.find((b) => b.name === other(topName))
  const placedParent = base.bones.find((b) => b.name === topParent)
  const placed = ((): ((v: Vec3) => Vec3) => {
    if (top.connected && placedParent !== undefined) {
      // On the parent twin's end: set up or down as that end is, fading to nothing at the ground (feet stay on it).
      const by = sub(placedParent.tail, flip(top.head))
      const rootY = top.head[1]
      return (v) => [v[0] + by[0], v[1] + by[1] * (rootY > 0 ? Math.min(1, Math.max(0, v[1] / rootY)) : 1), v[2] + by[2]]
    }
    const px = back ?? mirrorBack(base, topName) ?? 0
    return turnedAbout(flip(top.head), flip(tipOf(chain)), to === 'far' ? -px : px, to === 'far' ? -1 : 1)
  })()
  const copies: Bone[] = chain.map((b) => ({
    ...b,
    name: other(b.name),
    parent: b === top ? topParent : other(b.parent as string),
    head: placed(flip(b.head)),
    tail: placed(flip(b.tail)),
    side: to,
    partOf: b.partOf !== null && inChain.has(b.partOf) ? other(b.partOf) : b.partOf
  }))
  return placedCopies(base, top, chain, copies, old)
}

/** The copies in place of the old chain (else just before the original; at the end when their parent comes later), with mirrored turns. */
function placedCopies(sk: Skeleton, top: Bone, chain: readonly Bone[], copies: readonly Bone[], old: Bone | undefined): Result<Skeleton> {
  const topParent = copies[0].parent
  const gone = new Set(old === undefined ? [] : subtree(sk.bones, old.name).map((b) => b.name))
  const kept = sk.bones.filter((b) => !gone.has(b.name))
  let at = sk.bones.slice(0, sk.bones.indexOf(old ?? top)).filter((b) => !gone.has(b.name)).length
  if (kept.findIndex((b) => b.name === topParent) >= at) at = kept.length
  // A mirror turn: the axis flips its x and y, the angle stays.
  const pose: Pose = Object.fromEntries(Object.entries(sk.pose).filter(([k]) => !gone.has(k)))
  chain.forEach((b, i) => {
    const q = sk.pose[b.name]
    if (q !== undefined) pose[copies[i].name] = [-q[0], -q[1], q[2], q[3]]
  })
  return settle(sk, [...kept.slice(0, at), ...copies, ...kept.slice(at)], pose)
}

// ───────────────────────── Pose edits ─────────────────────────

/** The whole structure up or down so the posed feet (or the lowest joint without feet) stand on the ground. */
function grounded(sk: Skeleton, pose: Pose): Bone[] {
  const up: Vec3 = [0, -groundGap(posedBones({ ...sk, pose })), 0]
  return sk.bones.map((b) => ({ ...b, head: add(b.head, up), tail: add(b.tail, up) }))
}

/** Every pose edit ends here: a dragged ankle or a turned pelvis never leaves the feet under or above the ground. */
const settlePose = (sk: Skeleton, pose: Pose): Result<Skeleton> => settle(sk, grounded(sk, pose), pose)

/** q replaces the bone's turn (around its head, on top of the parent's). */
export function rotateBone(sk: Skeleton, bone: string, q: Quat): Result<Skeleton> {
  if (!sk.bones.some((b) => b.name === bone)) return fail([missing(bone)])
  if (!q.every(Number.isFinite) || Math.hypot(...q) === 0) return fail([{ field: `pose.${bone}`, message: '회전 값이 틀립니다.' }])
  return settlePose(sk, { ...sk.pose, [bone]: q })
}

/** One bone, or every bone (null), back to no turn. */
export function resetPose(sk: Skeleton, bone: string | null): Result<Skeleton> {
  if (bone === null) return settlePose(sk, {})
  if (!sk.bones.some((b) => b.name === bone)) return fail([missing(bone)])
  const { [bone]: _gone, ...pose } = sk.pose
  return settlePose(sk, pose)
}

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
    const grand = byName.get(parent?.parent ?? '')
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

/**
 * A pose counts as a preset while every bone is within this of the preset's turn: a small hand touch keeps the name, and
 * a character saved under an older rule still reads as its preset (the fixture goblin is 20° off today's assembly legs).
 */
const SAME_POSE_DEG = 25

/** The largest angle between two poses' turns of one bone, degrees (a bone missing from one is not turned there). */
function poseGap(a: Pose, b: Pose): number {
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  let worst = 0
  for (const name of names) {
    const p = a[name] ?? IDENTITY
    const q = b[name] ?? IDENTITY
    const cos = Math.min(1, Math.abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3]))
    worst = Math.max(worst, (2 * Math.acos(cos) * 180) / Math.PI)
  }
  return worst
}

/** The preset the skeleton stands in exactly (samePose), the first in menu order; null when none. */
export function exactPosePreset(sk: Skeleton): PosePreset | null {
  for (const p of posePresetsFor(sk.body)) {
    const r = applyPosePreset(sk, p.id)
    if (r.ok && samePose(r.value.pose, sk.pose)) return p.id
  }
  return null
}

/** The preset the skeleton stands in: the nearest one with every bone within SAME_POSE_DEG, else null (another pose). */
export function matchingPosePreset(sk: Skeleton): PosePreset | null {
  let best: { id: PosePreset; gap: number } | null = null
  for (const p of posePresetsFor(sk.body)) {
    const r = applyPosePreset(sk, p.id)
    if (!r.ok) continue
    const gap = poseGap(r.value.pose, sk.pose)
    if (gap <= SAME_POSE_DEG && (best === null || gap < best.gap)) best = { id: p.id, gap }
  }
  return best?.id ?? null
}

/** 내 자세: the turns of the bones this skeleton has (by name), the others standing still; the feet go back on the ground. */
export function applySavedPose(sk: Skeleton, body: BodyKind, pose: Pose): Result<Skeleton> {
  if (body !== sk.body) return fail([{ field: 'pose', message: '다른 종류 뼈대의 자세입니다.' }])
  const names = new Set(sk.bones.map((b) => b.name))
  const kept: Pose = Object.fromEntries(Object.entries(pose).filter(([name]) => names.has(name)))
  if (Object.keys(pose).length > 0 && Object.keys(kept).length === 0) return fail([{ field: 'pose', message: '이 뼈대에는 그 자세의 뼈가 없습니다.' }])
  return settlePose(sk, kept)
}

/** The pose after turning a bone in the world by r around its head, on top of its turn now; its children follow. */
function turnedBy(sk: Skeleton, bone: Bone, r: Quat): Pose {
  const turns = worldTurns(sk)
  const parent = bone.parent === null ? IDENTITY : (turns.get(bone.parent) as Quat)
  return { ...sk.pose, [bone.name]: quatMul(quatConj(parent), quatMul(r, turns.get(bone.name) as Quat)) }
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

const posedBone = (sk: Skeleton, name: string): Bone | undefined => posedBones(sk).find((b) => b.name === name)

/** Turns the bone (FK, length kept) so its tail points at target. */
export function aimBone(sk: Skeleton, bone: string, target: Vec3): Result<Skeleton> {
  const b = posedBone(sk, bone)
  if (b === undefined) return fail([missing(bone)])
  if (length(sub(target, b.head)) < SAME) return fail([{ field: `pose.${bone}`, message: '뼈의 시작 관절과 같은 곳으로는 돌릴 수 없습니다.' }])
  return settlePose(sk, turnedBy(sk, b, quatBetween(sub(b.tail, b.head), sub(target, b.head))))
}

/**
 * Two-bone IK: turns the parent and lowerBone so lowerBone's tail reaches target (as far as the two lengths allow), the
 * middle joint on the side it bends to now. A straight chain bends like rig2d's default: an elbow back, a knee forward.
 */
export function reachTo(sk: Skeleton, lowerBone: string, target: Vec3): Result<Skeleton> {
  const lo = posedBone(sk, lowerBone)
  if (lo === undefined) return fail([missing(lowerBone)])
  const up = lo.parent === null ? undefined : posedBone(sk, lo.parent)
  const problem = (message: string): Result<Skeleton> => fail([{ field: `pose.${lowerBone}`, message }])
  if (up === undefined) return problem('맨 위 뼈는 두 뼈 사슬의 아래 뼈가 될 수 없습니다.')
  const reach = sub(target, up.head)
  const upper = sub(lo.head, up.head)
  const l1 = length(upper)
  const l2 = length(sub(lo.tail, lo.head))
  if (length(reach) < SAME || l1 < SAME) return problem('사슬이 시작하는 관절과 같은 곳으로는 뻗을 수 없습니다.')
  const u = normalize(reach)
  // The bend plane's normal, made square to the reach; −z puts the middle joint in front (+x) of a chain hanging down.
  // posedBones rounds to 0.01 px, so a straight chain is one whose middle joint is under half a pixel off head → end
  // (projection's bendOf): it bends the default way, never the way rounding happens to lean.
  const lower = sub(lo.tail, lo.head)
  const bend = cross(upper, lower)
  const straight = length(bend) <= Math.max(1e-6, 0.5 * length(add(upper, lower)))
  const n0 = straight ? ([0, 0, lo.group === 'arm' ? 1 : -1] as Vec3) : normalize(bend)
  // Reaching along the normal itself: any plane through the reach will do (z, else x is square to it).
  const flat = [sub(n0, scale(u, dot(n0, u))), cross(u, [0, 0, 1]), cross(u, [1, 0, 0])].find((v) => length(v) > 1e-6) as Vec3
  const n = normalize(flat)
  const d = Math.min(l1 + l2, Math.max(Math.abs(l1 - l2), length(reach)))
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
  const middle = add(up.head, add(scale(u, a), scale(cross(u, n), Math.sqrt(Math.max(0, l1 * l1 - a * a)))))
  const first: Skeleton = { ...sk, pose: turnedBy(sk, up, quatBetween(upper, sub(middle, up.head))) }
  const moved = posedBone(first, lowerBone) as Bone
  return settlePose(sk, turnedBy(first, moved, quatBetween(sub(moved.tail, moved.head), sub(target, moved.head))))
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

/** Where on the bone a point sits: 0 = head, 1 = tail. */
function along(b: Bone, p: Vec3): number {
  const d = sub(b.tail, b.head)
  return Math.min(1, Math.max(0, dot(sub(p, b.head), d) / dot(d, d)))
}

/** The bone's tail moves along it; connected descendants move with the tail, others by where they hang on the bone. */
function stretched(bones: readonly Bone[], name: string, k: number): Bone[] {
  const b = bones.find((x) => x.name === name) as Bone
  const delta = scale(sub(b.tail, b.head), k - 1)
  const moved = new Map<string, Vec3>()
  return bones.map((x) => {
    if (x.name === name) return { ...x, tail: add(x.tail, delta) }
    if (x.parent === null) return x
    const by = x.parent === name ? scale(delta, x.connected ? 1 : along(b, x.head)) : moved.get(x.parent)
    if (by === undefined) return x
    moved.set(x.name, by)
    return { ...x, head: add(x.head, by), tail: add(x.tail, by) }
  })
}

/**
 * 체형: only the lengths of the slider's bones, parents first; feet back on the ground. 살 scales every radius instead,
 * and 머리 크기 its radii with the length, so the head stays round.
 */
export function scaleGroup(sk: Skeleton, key: string, factor: number): Result<Skeleton> {
  const slider = bodySliders(sk).find((s) => s.key === key && s.key !== 'height')
  if (slider === undefined) return fail([{ field: 'key', message: `모르는 체형 값입니다: ${key}` }])
  if (badFactor(factor)) return fail([FACTOR_PROBLEM])
  if (key === 'flesh') return settle(sk, sk.bones.map((b) => ({ ...b, radius: b.radius * factor })), sk.pose)
  if (key === 'leg_flesh') return settle(sk, sk.bones.map((b) => (slider.bones.includes(b.name) ? { ...b, radius: b.radius * factor } : b)), sk.pose)
  let bones: Bone[] = sk.bones
  for (const name of slider.bones) bones = stretched(bones, name, factor)
  if (key === 'head') bones = bones.map((b) => (slider.bones.includes(b.name) ? { ...b, radius: b.radius * factor } : b))
  return settle(sk, regrounded(sk, bones), sk.pose)
}

const SLIDER_LABELS: Record<string, string> = {
  head: '머리 크기',
  neck: '목',
  torso: '몸통',
  arm: '팔',
  leg: '다리',
  front_leg: '앞다리',
  hind_leg: '뒷다리',
  foot: '발',
  tail: '꼬리',
  weapon: '무기',
  other: '기타',
  flesh: '몸 굵기',
  leg_flesh: '다리 굵기'
}

/** A shoulder or hip: a torso bone off the centre line. It is a width, so no length slider stretches it. */
const isGirdle = (b: Bone): boolean => b.group === 'torso' && b.side !== 'center'

/** Longest run of parent → child inside the set. */
function chainLength(bones: readonly Bone[]): number {
  const names = new Set(bones.map((b) => b.name))
  const below = new Map<string, number>()
  for (const b of [...bones].reverse()) {
    const kids = bones.filter((c) => c.parent === b.name && names.has(c.name)).map((c) => below.get(c.name) ?? 0)
    below.set(b.name, boneLength(b) + Math.max(0, ...kids))
  }
  return Math.max(0, ...below.values())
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

/** 키 first, then a slider per bone group that has bones (a quadruped's legs split into front and hind), 살 last when there is flesh. */
export function bodySliders(sk: Skeleton): BodySlider[] {
  const sliders: BodySlider[] = [{ key: 'height', label: '키', bones: [], value: px2(heightOf(sk)) }]
  const slider = (key: string, bones: Bone[]): void => {
    if (bones.length === 0) return
    const label = key === 'torso' && sk.body === 'quadruped' ? '몸길이' : SLIDER_LABELS[key]
    sliders.push({ key, label, bones: bones.map((b) => b.name), value: px2(chainLength(bones)) })
  }
  for (const group of BONE_GROUPS) {
    const bones = sk.bones.filter((b) => b.group === group && !isGirdle(b))
    if (group !== 'leg' || sk.body !== 'quadruped') {
      slider(group, bones)
      continue
    }
    slider('front_leg', bones.filter((b) => frontLeg(sk, b)))
    slider('hind_leg', bones.filter((b) => !frontLeg(sk, b)))
  }
  const flesh = Math.max(...sk.bones.map((b) => b.radius))
  if (flesh > 0) sliders.push({ key: 'flesh', label: SLIDER_LABELS.flesh, bones: [], value: px2(flesh) })
  // 다리만 굵게 (2026-11-22): 살 changes the whole body, 다리 only the legs' length.
  const legs = sk.bones.filter((b) => b.group === 'leg' && b.radius > 0)
  if (legs.length > 0) sliders.push({ key: 'leg_flesh', label: SLIDER_LABELS.leg_flesh, bones: legs.map((b) => b.name), value: px2(Math.max(...legs.map((b) => b.radius))) })
  return sliders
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
