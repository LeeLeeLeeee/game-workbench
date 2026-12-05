// Read-only views of the agent's joint fit and rig. Coordinates always refer to the logical base picture.
import type { BoneOp, Decision, FixEdits } from './files'
import type { Point, SideBone, SideSkeleton } from './projection'

export interface JointFit {
  pivots: Record<string, Point>
  ends: Record<string, Point>
  tips: Record<string, Point>
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const point = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
const points = (v: unknown): v is Record<string, Point> => object(v) && Object.values(v).every(point)
const wholePoints = (v: Record<string, Point>): Record<string, Point> => Object.fromEntries(Object.entries(v).map(([n, p]) => [n, p.map(Math.trunc) as Point]))
const samePoint = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1]

export function readJointFit(v: unknown): JointFit | null {
  if (!object(v)) return null
  const { pivots = {}, ends = {}, tips = {} } = v
  if (!points(pivots) || !points(ends) || !points(tips)) return null
  return { pivots: wholePoints(pivots), ends: wholePoints(ends), tips: wholePoints(tips) }
}

export function readRigParts(v: unknown): string[] | null {
  if (!object(v) || !Array.isArray(v.slots)) return null
  const names: string[] = []
  for (const slot of v.slots) {
    if (!object(slot) || (slot.part !== null && (typeof slot.part !== 'string' || slot.part.length === 0))) return null
    if (typeof slot.part === 'string' && !names.includes(slot.part)) names.push(slot.part)
  }
  return names.length > 0 ? names : null
}

export function jointKeys(sk: SideSkeleton): string[] {
  return [...sk.bones.map((b) => b.name), ...Object.keys(sk.ik).map((n) => `${n}.end`),
    ...sk.bones.filter((b) => !sk.bones.some((c) => c.parent === b.name) && !Object.values(sk.ik).some((c) => c.bones[1] === b.name)).map((b) => `${b.name}.tip`)]
}

/** Coincident girdles and IK ends describe the same joint, including in old pivot-only fixes. */
function jointLinks(sk: SideSkeleton): [string, string][] {
  const links: [string, string][] = []
  for (const b of sk.bones) {
    const kids = sk.bones.filter((c) => c.parent === b.name)
    if (kids.length === 1 && samePoint(b.pivot, kids[0].pivot)) links.push([b.name, kids[0].name])
    for (const [name, chain] of Object.entries(sk.ik)) {
      if (b.parent === chain.bones[1] && samePoint(b.pivot, chain.end)) links.push([b.name, `${name}.end`])
    }
  }
  return links
}

export function applyJointMoves(sk: SideSkeleton, fit: JointFit, moves: Record<string, Point>): JointFit {
  const next = { pivots: { ...fit.pivots }, ends: { ...fit.ends }, tips: { ...fit.tips } }
  const links = jointLinks(sk)
  for (const [name, p] of Object.entries(moves)) {
    const linked = new Set([name])
    for (const key of linked) for (const [a, b] of links) {
      if (key === a) linked.add(b)
      if (key === b) linked.add(a)
    }
    for (const key of linked) {
      if (key.endsWith('.end')) next.ends[key.slice(0, -4)] = p
      else if (key.endsWith('.tip')) next.tips[key.slice(0, -4)] = p
      else next.pivots[key] = p
    }
  }
  return next
}

/** Same zero-length girdle following rule as split.py's fitted(). */
export function fittedPivots(sk: SideSkeleton, fit: JointFit, moves: Record<string, Point> = {}): Record<string, Point> {
  const pivots = applyJointMoves(sk, fit, moves).pivots
  for (const b of [...sk.bones].reverse()) {
    const kids = sk.bones.filter((c) => c.parent === b.name)
    if (pivots[b.name] !== undefined || kids.length !== 1) continue
    const child = kids[0]
    if (child.pivot[0] === b.pivot[0] && child.pivot[1] === b.pivot[1] && pivots[child.name] !== undefined) pivots[b.name] = pivots[child.name]
  }
  return Object.fromEntries(sk.bones.map((b) => [b.name, pivots[b.name] ?? b.pivot]))
}

export function jointEndName(name: string): string {
  return name.replace(/^arm_/, 'wrist_').replace(/^leg_/, 'ankle_')
    .replace(/^fl_/, 'fl_ankle_').replace(/^hl_/, 'hl_ankle_')
}

export function jointHandles(sk: SideSkeleton, fit: JointFit): { key: string; name: string; point: Point; end: boolean }[] {
  const pivots = fittedPivots(sk, fit)
  const handles = sk.bones.flatMap((b) => {
    const kids = sk.bones.filter((c) => c.parent === b.name)
    if (kids.length === 1 && samePoint(b.pivot, kids[0].pivot) && samePoint(pivots[b.name], pivots[kids[0].name])) return []
    return [{ key: b.name, name: b.name, point: pivots[b.name], end: false }]
  })
  for (const [name, chain] of Object.entries(sk.ik)) {
    const p = fit.ends[name] ?? chain.end
    if (sk.bones.some((b) => b.parent === chain.bones[1] && samePoint(b.pivot, chain.end) && samePoint(pivots[b.name], p))) continue
    handles.push({ key: `${name}.end`, name: jointEndName(name), point: p, end: true })
  }
  for (const b of sk.bones) {
    if (!jointKeys(sk).includes(`${b.name}.tip`)) continue
    handles.push({ key: `${b.name}.tip`, name: b.name, point: fit.tips[b.name] ?? b.end, end: true })
  }
  return handles
}

export function jointLines(sk: SideSkeleton, fit: JointFit, pivots: Record<string, Point>): { name: string; from: Point; to: Point }[] {
  return sk.bones.map((b) => {
    const child = sk.bones.find((c) => c.parent === b.name)
    const chain = Object.entries(sk.ik).find(([, c]) => c.bones[1] === b.name)
    const to = chain === undefined ? undefined : fit.ends[chain[0]] ?? chain[1].end
    return { name: b.name, from: pivots[b.name], to: to ?? (child === undefined ? fit.tips[b.name] ?? b.end : pivots[child.name]) }
  })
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
export function joinTarget(sk: SideSkeleton, name: string): string | null {
  const part = sk.slots.find((s) => s.bones.includes(name))?.part ?? null
  let parent = sk.bones.find((b) => b.name === name)?.parent ?? null
  const seen = new Set([name])
  while (parent !== null && !seen.has(parent)) {
    seen.add(parent)
    const above = sk.slots.find((s) => s.bones.includes(parent ?? ''))?.part ?? null
    if (above !== null && above !== part) return above
    parent = sk.bones.find((b) => b.name === parent)?.parent ?? null
  }
  return null
}

/** The bone a selected handle stands for in 조각 합치기 (a wrist/ankle is picked by its limb bone instead). */
export function handleBone(sk: SideSkeleton, key: string): string | null {
  if (key.endsWith('.end')) return null
  const bone = sk.bones.find((b) => b.name === key.replace(/\.tip$/, ''))
  return bone === undefined ? null : bone.name
}

/** A free name for a joint under `parent`: the next number of a numbered chain (tail_3 → tail_4), else <parent>_1, _2 …. */
export function newJointName(sk: SideSkeleton, parent: string): string {
  const taken = new Set([...sk.bones.map((b) => b.name), ...sk.slots.flatMap((s) => [s.name, s.part ?? ''])])
  const numbered = /^(.*)_(\d+)$/.exec(parent)
  const stem = (numbered ? numbered[1] : parent).slice(0, 26)
  let n = numbered ? Number(numbered[2]) + 1 : 1
  while (taken.has(`${stem}_${n}`)) n++
  return `${stem}_${n}`
}

/** Where a joint added at `from` points: away from `back`, 4–8 px, inside the picture (straight up when there is no way). */
export function addedJointEnd(from: Point, back: Point, canvas: Point): Point {
  const dx = from[0] - back[0]
  const dy = from[1] - back[1]
  const length = Math.hypot(dx, dy)
  const step = Math.max(4, Math.min(8, length / 2))
  const [ux, uy] = length === 0 ? [0, -1] : [dx / length, dy / length]
  return pixelPoint(from[0] + ux * step, from[1] + uy * step, canvas)
}

/**
 * 관절 추가 from the selected handle: a new bone under that handle's bone. From a tip or a wrist/ankle it continues past
 * that point; from a joint it starts halfway along the bone, so it never sits on its parent's joint. `at`/`tip` are on the
 * picture (the fit); the op keeps the same offsets from the parent in the skeleton's own coordinates, so the rest pose turns
 * the parent as before.
 */
export function addedJoint(sk: SideSkeleton, fit: JointFit, key: string): { op: AddJoint; at: Point; tip: Point } | null {
  const handle = jointHandles(sk, fit).find((h) => h.key === key)
  const chain = key.endsWith('.end') ? sk.ik[key.slice(0, -4)] : undefined
  const parent = sk.bones.find((b) => b.name === (chain ? chain.bones[1] : key.replace(/\.tip$/, '')))
  if (handle === undefined || parent === undefined) return null
  const pivots = fittedPivots(sk, fit)
  const pivot = pivots[parent.name]
  let at = handle.point
  if (!handle.end) {
    const to = jointLines(sk, fit, pivots).find((l) => l.name === parent.name)?.to ?? pivot
    const middle = pixelPoint((pivot[0] + to[0]) / 2, (pivot[1] + to[1]) / 2, sk.canvas)
    at = samePoint(middle, pivot) ? addedJointEnd(pivot, pivots[parent.parent ?? ''] ?? pivot, sk.canvas) : middle
  }
  const tip = addedJointEnd(at, pivot, sk.canvas)
  const start = pixelPoint(parent.pivot[0] + at[0] - pivot[0], parent.pivot[1] + at[1] - pivot[1], sk.canvas)
  const end = pixelPoint(start[0] + tip[0] - at[0], start[1] + tip[1] - at[1], sk.canvas)
  return { op: { op: 'add', name: newJointName(sk, parent.name), parent: parent.name, pivot: start, end }, at, tip }
}

/** The bone 관절 지우기 removes for the selected handle; none for a wrist or ankle (an IK end) or the top joint. */
export function removableBone(sk: SideSkeleton, key: string): string | null {
  if (key.endsWith('.end')) return null
  const bone = sk.bones.find((b) => b.name === key.replace(/\.tip$/, ''))
  return bone === undefined || bone.parent === null ? null : bone.name
}

export const pixelPoint = (x: number, y: number, canvas: Point): Point => [
  Math.max(0, Math.min(canvas[0] - 1, Math.round(x))),
  Math.max(0, Math.min(canvas[1] - 1, Math.round(y)))
]

export function stageScale(w: number, h: number, area: Point = [640, 340]): number {
  const fit = Math.min(Math.min(340, area[1]) / h, Math.min(640, area[0]) / w)
  return fit < 1 ? fit : Math.min(8, Math.floor(fit))
}

export function pixelAt(x: number, y: number, rect: { left: number; top: number; width: number; height: number }, canvas: Point): Point {
  return pixelPoint((x - rect.left) * canvas[0] / rect.width - 0.5, (y - rect.top) * canvas[1] / rect.height - 0.5, canvas)
}

/** Every crossed cell is kept even when pointer events skip pixels during a fast stroke. */
export function strokeCells(from: Point, to: Point): Point[] {
  const n = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]))
  if (n === 0) return [to]
  return Array.from({ length: n + 1 }, (_, i) => [Math.round(from[0] + (to[0] - from[0]) * i / n), Math.round(from[1] + (to[1] - from[1]) * i / n)])
}

export function fixProblem(edits: Extract<FixEdits, { joints: Record<string, Point> } | { cells: Point[] } | { moves: unknown[] }>, canvas: Point, bones: readonly string[], parts: readonly string[]): string | null {
  const inside = ([x, y]: Point): boolean => x >= 0 && y >= 0 && x < canvas[0] && y < canvas[1]
  if ('joints' in edits) {
    if (Object.keys(edits.joints).some((n) => !bones.includes(n))) return '그림에 있는 관절을 골라 주세요.'
    if (Object.values(edits.joints).some((p) => !inside(p))) return '관절을 그림 안에 놓아 주세요.'
    return null
  }
  const moves = 'moves' in edits ? edits.moves : [edits]
  if (moves.some((m) => !parts.includes(m.part))) return '목록에서 부위를 골라 주세요.'
  if (moves.some((m) => m.cells.some((p) => !inside(p)))) return '그림 안의 칸을 칠해 주세요.'
  return null
}
