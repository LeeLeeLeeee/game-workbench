import type { BoneOp, Decision } from './files'
import type { Point, SideBone, SideSkeleton } from './projection'

export function jointEndName(name: string): string {
  return name.replace(/^arm_/, 'wrist_').replace(/^leg_/, 'ankle_')
    .replace(/^fl_/, 'fl_ankle_').replace(/^hl_/, 'hl_ankle_')
}

type AddJoint = Extract<BoneOp, { op: 'add' }>
const inside = ([x, y]: Point, [w, h]: Point): boolean => x >= 0 && y >= 0 && x < w && y < h

/** Joints added or removed on the 관절 stage so far, in the order they were asked (decisions.json is the record). */
export function jointBoneOps(decisions: readonly Decision[]): BoneOp[] {
  return decisions.flatMap((d) => (d.kind === 'fix' && d.step === '05-joints' && d.edits !== undefined && 'joints' in d.edits ? d.edits.bones ?? [] : []))
}

/** The side view after `ops`, in order; the first one that does not fit gives its reason instead. */
export function applyBoneOps(sk: SideSkeleton, ops: readonly BoneOp[]): SideSkeleton | string {
  let next = sk
  for (const op of ops) {
    const after = op.op === 'add' ? addSideBone(next, op) : op.op === 'join' ? joinSidePart(next, op.name, op.into) : removeSideBone(next, op.name)
    if (typeof after === 'string') return after
    next = after
  }
  return next
}

/** A new bone under `parent`, its own part drawn just in front of the parent's; its rest pivot keeps the parent's offset. */
function addSideBone(sk: SideSkeleton, op: AddJoint): SideSkeleton | string {
  const parent = sk.bones.find((b) => b.name === op.parent)
  if (parent === undefined) return '새 관절을 붙일 관절이 그림에 없습니다.'
  if (sk.bones.some((b) => b.name === op.name) || sk.slots.some((s) => s.name === op.name || s.part === op.name)) return `‘${op.name}’ 관절이 이미 있습니다.`
  if (!inside(op.pivot, sk.canvas) || !inside(op.end, sk.canvas)) return '관절을 그림 안에 놓아 주세요.'
  const bone: SideBone = {
    name: op.name, parent: parent.name, pivot: op.pivot, end: op.end, connected: false,
    side: parent.side, group: parent.group, radius: Math.max(1, Math.round(parent.radius / 2)), part: op.name
  }
  const slot = { name: op.name, bone: op.name, part: op.name, bones: [op.name] }
  const at = sk.slots.findIndex((s) => s.bones.includes(parent.name))
  const slots = at < 0 ? [...sk.slots, slot] : [...sk.slots.slice(0, at + 1), slot, ...sk.slots.slice(at + 1)]
  const base = sk.rest.pivots[parent.name] ?? parent.pivot
  const restPivot: Point = [base[0] + op.pivot[0] - parent.pivot[0], base[1] + op.pivot[1] - parent.pivot[1]]
  return { ...sk, bones: [...sk.bones, bone], slots, rest: { ...sk.rest, pivots: { ...sk.rest.pivots, [op.name]: restPivot } } }
}

/** Its children move to its parent, an IK chain through it ends, and its part goes when no other bone forms it. */
function removeSideBone(sk: SideSkeleton, name: string): SideSkeleton | string {
  const bone = sk.bones.find((b) => b.name === name)
  if (bone === undefined) return `‘${name}’ 관절이 그림에 없습니다.`
  if (bone.parent === null) return '맨 위 관절은 지울 수 없습니다.'
  const bones = sk.bones.filter((b) => b.name !== name).map((b) => (b.parent === name ? { ...b, parent: bone.parent, connected: false } : b))
  const ik = Object.fromEntries(Object.entries(sk.ik).filter(([, c]) => !c.bones.includes(name)))
  const slots = sk.slots.flatMap((s) => {
    const left = s.bones.filter((n) => n !== name)
    return left.length === 0 ? [] : [{ ...s, bone: s.bone === name ? left[0] : s.bone, bones: left }]
  })
  const rest = {
    pivots: Object.fromEntries(Object.entries(sk.rest.pivots).filter(([n]) => n !== name)),
    ends: Object.fromEntries(Object.entries(sk.rest.ends).filter(([n]) => n in ik))
  }
  return { ...sk, bones, ik, slots, rest }
}

/**
 * 조각 합치기 (2026-11-18): the whole part bone `name` is in joins part `into`, a part next to it (it holds the parent of one
 * of its bones or a child); every bone of the part keeps its joint. `into` null gives the bone its own part again, drawn just
 * in front of the part it leaves. Only how 06 cuts the pixels changes.
 */
function joinSidePart(sk: SideSkeleton, name: string, into: string | null): SideSkeleton | string {
  const bone = sk.bones.find((b) => b.name === name)
  if (bone === undefined) return `‘${name}’ 관절이 그림에 없습니다.`
  const from = sk.slots.findIndex((s) => s.bones.includes(name))
  if (from < 0) return `‘${name}’ 관절의 조각이 없습니다.`
  const leaving = sk.slots[from]
  if (into === null) {
    if (leaving.bone === name) return `‘${name}’ 관절은 이미 따로인 조각입니다.`
    const own = { name, bone: name, part: name, bones: [name] }
    const slots = sk.slots.flatMap((s, i) => i !== from ? [s] : [{ ...s, bones: s.bones.filter((n) => n !== name) }, own])
    return { ...sk, slots, bones: sk.bones.map((b) => (b.name === name ? { ...b, part: name } : b)) }
  }
  const target = sk.slots.findIndex((s) => s.part === into)
  if (target < 0 || target === from) return `‘${into}’ 조각에 합칠 수 없습니다.`
  const near = sk.bones.some((b) => (leaving.bones.includes(b.name) && b.parent !== null && sk.slots[target].bones.includes(b.parent))
    || (sk.slots[target].bones.includes(b.name) && b.parent !== null && leaving.bones.includes(b.parent)))
  if (!near) return '붙어 있는 조각끼리만 합칠 수 있습니다.'
  const slots = sk.slots.flatMap((s, i) => i === from ? [] : i === target ? [{ ...s, bones: [...s.bones, ...leaving.bones] }] : [s])
  return { ...sk, slots, bones: sk.bones.map((b) => (leaving.bones.includes(b.name) ? { ...b, part: into } : b)) }
}

/** The part 조각 합치기 would join bone `name`'s part into: the nearest ancestor's part that is not its own; null at the top. */
