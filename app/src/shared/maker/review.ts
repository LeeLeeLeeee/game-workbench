// Read-only views of the agent's joint fit and rig. Coordinates always refer to the logical base picture.
import type { FixEdits } from './files'
import type { Point, SideSkeleton } from './projection'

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
    handles.push({ key: `${name}.end`, name: name.replace(/^arm_/, 'wrist_').replace(/^leg_/, 'ankle_'), point: p, end: true })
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

export function fixProblem(edits: Extract<FixEdits, { joints: Record<string, Point> } | { cells: Point[] }>, canvas: Point, bones: readonly string[], parts: readonly string[]): string | null {
  const inside = ([x, y]: Point): boolean => x >= 0 && y >= 0 && x < canvas[0] && y < canvas[1]
  if ('joints' in edits) {
    if (Object.keys(edits.joints).some((n) => !bones.includes(n))) return '그림에 있는 관절을 골라 주세요.'
    if (Object.values(edits.joints).some((p) => !inside(p))) return '관절을 그림 안에 놓아 주세요.'
    return null
  }
  if (!parts.includes(edits.part)) return '목록에서 부위를 골라 주세요.'
  if (edits.cells.some((p) => !inside(p))) return '그림 안의 칸을 칠해 주세요.'
  return null
}
