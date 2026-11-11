// Side view = the posed 3D skeleton seen straight from +z, in rig2d.py's rig.json shape (architecture §3-5, §3-6). image_gen
// and the agent only see this. Same input → same output: pixels come from roundHalfUp, nothing reads the clock or a random
// source. The pose maths (worldTurns, posedBones) lives here too, so skeleton3d → projection is the only way round.
import type { BodyKind, Bone, BoneGroup, BoneSide, Skeleton } from './skeleton3d'
import { IDENTITY, add, quatFromAxisAngle, quatMul, rotate, round2, roundHalfUp, sub, type Quat, type Vec3 } from './vec3'

export type Point = [number, number]

export interface SideBone {
  name: string
  parent: string | null
  /** The head (joint) pixel. */
  pivot: Point
  /** The tail pixel; drawn by the reference picture and used by IK, not saved. */
  end: Point
  connected: boolean
  side: BoneSide
  group: BoneGroup
  /** Flesh half-thickness, px (the 3D bone's radius). */
  radius: number
  /** The part its pixels join: its partOf, else its own name. */
  part: string
}

/** `end` = the lower bone's tail pixel; bend 1 puts the middle joint on the + angle side (a knee in front), −1 behind. */
export interface IkChain {
  bones: [string, string]
  end: Point
  bend: 1 | -1
}

/** One per part. */
export interface Slot {
  name: string
  bone: string
  /** Part the 05 step cuts for this slot; null = hidden. */
  part: string | null
  /** Bones whose pixels form the part, in stored order: the slot's bone and the bones that join it (partOf). */
  bones: string[]
}

/** The side view without the pose, in the same canvas, feet on the ground line: where 05's stand preview turns the parts to. */
export interface SideRest {
  pivots: Record<string, Point>
  /** IK chain → the lower bone's tail pixel. */
  ends: Record<string, Point>
}

export interface SideSkeleton {
  body: BodyKind
  /** [w, h]. */
  canvas: Point
  groundY: number
  /** Top joint above the ground, px. */
  height: number
  /** Parents first, as stored. */
  bones: SideBone[]
  ik: Record<string, IkChain>
  /** Back to front, one per part. */
  slots: Slot[]
  rest: SideRest
}

/** Each bone's turn in the world: its parent's, then its own (the 3D 화면's rotate handle uses the same turns). */
export function worldTurns(sk: Skeleton): Map<string, Quat> {
  const turns = new Map<string, Quat>()
  for (const b of sk.bones) {
    const own = sk.pose[b.name] ?? IDENTITY
    const parent = b.parent === null ? undefined : turns.get(b.parent)
    turns.set(b.name, parent === undefined ? own : quatMul(parent, own))
  }
  return turns
}

/** Head and tail with the reference pose applied, parents first (side view, stick figure, 3D 자세 mode). */
export function posedBones(sk: Skeleton): Bone[] {
  const turns = worldTurns(sk)
  const world = new Map<string, { turn: Quat; rest: Vec3; head: Vec3 }>()
  return sk.bones.map((b) => {
    const turn = turns.get(b.name) ?? IDENTITY
    const p = b.parent === null ? undefined : world.get(b.parent)
    const head = p === undefined ? b.head : add(p.head, rotate(p.turn, sub(b.head, p.rest)))
    const tail = add(head, rotate(turn, sub(b.tail, b.head)))
    world.set(b.name, { turn, rest: b.head, head })
    return { ...b, head: round2(head), tail: round2(tail) }
  })
}

/**
 * The posed skeleton turned about the upright axis through its top bone's joint (the pelvis), as a skeleton with no pose
 * (8방향 requests): yaw 0 faces right (the side view), −90 faces the viewer, 90 away. Sides follow the new depth from that
 * joint (z > 0.5 near, < −0.5 far, else centre), so the picture darkens what now faces away wherever the skeleton stands
 * (a weapon reaching out on one side does not move the middle).
 */
export function turnedSkeleton(sk: Skeleton, yawDeg: number): Skeleton {
  const q = quatFromAxisAngle([0, 1, 0], yawDeg)
  const posed = posedBones(sk)
  const top = posed.find((b) => b.parent === null) ?? posed[0]
  const centre: Vec3 = [top.head[0], 0, top.head[2]]
  const bones = posed.map((b) => {
    const head = rotate(q, sub(b.head, centre))
    const tail = rotate(q, sub(b.tail, centre))
    const z = (head[2] + tail[2]) / 2
    const side: BoneSide = z > 0.5 ? 'near' : z < -0.5 ? 'far' : 'center'
    return { ...b, head: round2(head), tail: round2(tail), side }
  })
  return { ...sk, bones, pose: {} }
}

/** How far posed bones stand above the ground: their lowest foot joint, or their lowest joint when there are no feet. */
export function groundGap(posed: readonly Bone[]): number {
  const feet = posed.filter((b) => b.group === 'foot')
  return Math.min(...(feet.length > 0 ? feet : posed).flatMap((b) => [b.head[1], b.tail[1]]))
}

const ceil4 = (x: number): number => Math.ceil(x / 4 - 1e-9) * 4

/** Far side first; then legs, feet, tails and far bones before the rest at the same depth, children first among them. */
function drawOrder(posed: Bone[]): Bone[] {
  const key = (b: Bone, i: number): [number, number, number] => {
    const behind = b.side === 'far' || b.group === 'leg' || b.group === 'foot' || b.group === 'tail'
    return [roundHalfUp((b.head[2] + b.tail[2]) / 2), behind ? 0 : 1, behind ? -i : i]
  }
  const keyed = posed.map((b, i) => ({ b, k: key(b, i) }))
  keyed.sort((p, q) => p.k[0] - q.k[0] || p.k[1] - q.k[1] || p.k[2] - q.k[2])
  return keyed.map((e) => e.b)
}

/** Which side of the line upper head → lower tail the middle joint is on, in the side view (y up). */
function bendOf(upper: Bone, lower: Bone): 1 | -1 {
  const d = [lower.tail[0] - upper.head[0], lower.tail[1] - upper.head[1]]
  const v = [lower.head[0] - upper.head[0], lower.head[1] - upper.head[1]]
  const cross = d[0] * v[1] - d[1] * v[0]
  const len = Math.hypot(d[0], d[1])
  // Straight (the middle joint less than half a pixel off the line): an elbow bends back, a knee forward.
  if (len === 0 || Math.abs(cross) / len < 0.5) return upper.group === 'arm' ? -1 : 1
  return cross > 0 ? 1 : -1
}

/** `leg_far_up` + `leg_far_lo` → `leg_far`; the upper bone's name when they share nothing or the name is taken. */
function chainName(upper: string, lower: string, taken: Record<string, IkChain>): string {
  let n = 0
  while (n < upper.length && upper[n] === lower[n]) n++
  const name = upper.slice(0, n).replace(/_+$/, '')
  return name === '' || name in taken ? upper : name
}

/** A run of connected arm (or leg) bones: its first two bones are one chain. */
function ikChains(posed: Bone[], px: (v: Vec3) => Point): Record<string, IkChain> {
  const byName = new Map(posed.map((b) => [b.name, b]))
  const ik: Record<string, IkChain> = {}
  for (const b of posed) {
    if (b.group !== 'arm' && b.group !== 'leg') continue
    if (b.connected && byName.get(b.parent ?? '')?.group === b.group) continue
    const lower = posed.find((c) => c.parent === b.name && c.connected && c.group === b.group)
    if (lower === undefined) continue
    ik[chainName(b.name, lower.name, ik)] = { bones: [b.name, lower.name], end: px(lower.tail), bend: bendOf(b, lower) }
  }
  return ik
}

export function projectSide(sk: Skeleton): SideSkeleton {
  const posed = posedBones(sk)
  const joints = posed.flatMap((b) => [b.head, b.tail])
  const xs = joints.map((j) => j[0])
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const height = Math.max(1, Math.ceil(Math.max(...joints.map((j) => j[1])) - 1e-9))
  // Room above for a weapon, hair or a round head.
  const margin = roundHalfUp(height * 0.25)
  const canvas: Point = [Math.max(16, ceil4(Math.max(maxX - minX + 2 * margin, height * 1.5))), Math.max(16, ceil4(height + margin + 2))]
  const groundY = canvas[1] - 2
  const cx = roundHalfUp(canvas[0] / 2 - (minX + maxX) / 2)
  const px = (v: Vec3): Point => [roundHalfUp(v[0] + cx), groundY - roundHalfUp(v[1])]
  const ik = ikChains(posed, px)
  const unposed = posedBones({ ...sk, pose: {} })
  const gap = groundGap(unposed)
  const restPx = (v: Vec3): Point => px([v[0], v[1] - gap, v[2]])
  const restTail = new Map(unposed.map((b) => [b.name, b.tail]))
  return {
    body: sk.body,
    canvas,
    groundY,
    height,
    bones: posed.map((b) => ({
      name: b.name,
      parent: b.parent,
      pivot: px(b.head),
      end: px(b.tail),
      connected: b.connected,
      side: b.side,
      group: b.group,
      radius: b.radius,
      part: b.partOf ?? b.name
    })),
    ik,
    // A bone that joins another bone's part has no slot of its own.
    slots: drawOrder(posed.filter((b) => b.partOf === null)).map((b) => ({
      name: b.name,
      bone: b.name,
      part: b.name,
      bones: posed.filter((x) => x.name === b.name || x.partOf === b.name).map((x) => x.name)
    })),
    rest: {
      pivots: Object.fromEntries(unposed.map((b) => [b.name, restPx(b.head)])),
      ends: Object.fromEntries(Object.entries(ik).map(([name, c]) => [name, restPx(restTail.get(c.bones[1]) as Vec3)]))
    }
  }
}

/** Part names the 05 step cuts, back to front. */
export function partNames(side: SideSkeleton): string[] {
  return side.slots.flatMap((s) => (s.part === null ? [] : [s.part]))
}
