// Read-only part review geometry. Positive angles turn counter-clockwise on the picture.
import type { Point } from './projection'

export interface ReviewPart { name: string; bone: string; parent: string | null; pivot: Point }
export interface PartRig { canvas: Point; parts: ReviewPart[]; symbols: Record<string, string | null> }
export interface JointCheck { joint: string; part: string; parent: string; pivot: Point; ok: boolean; gap: number; detached: number; severity: 'pass' | 'warning' | 'fail'; poses: { angle: number; gap: number; detached: number }[] }
export interface SuspectCells { part: string; suggestedPart: string; material: string; cells: Point[] }
export interface PartChecks { joints: JointCheck[]; suspects: SuspectCells[]; hasJointCheck: boolean; hasSuspectCheck: boolean; angle: number }

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const point = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
const name = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]+$/.test(v)

/** Slots are the draw order; never sort by bone or part name. Hidden and repeated attachments are omitted. */
export function partOrder(slots: readonly { part: string | null }[]): string[] {
  return [...new Set(slots.flatMap((s) => s.part === null ? [] : [s.part]))]
}

export function readPartRig(v: unknown, canvas: Point): PartRig | null {
  if (!object(v) || !Array.isArray(v.slots) || !Array.isArray(v.bones)) return null
  const bones = new Map<string, { parent: string | null; pivot: Point }>()
  for (const b of v.bones) {
    if (!object(b) || !name(b.name) || !(b.parent === null || name(b.parent)) || !point(b.pivot)) return null
    bones.set(b.name, { parent: b.parent, pivot: b.pivot })
  }
  const slots: { part: string; bone: string; bones: string[] }[] = []
  for (const s of v.slots) {
    if (!object(s)) return null
    if (s.part === null) continue
    if (!name(s.part) || !name(s.bone) || !bones.has(s.bone)) return null
    slots.push({ part: s.part, bone: s.bone, bones: Array.isArray(s.bones) && s.bones.every(name) ? s.bones : [s.bone] })
  }
  const owners = new Map(slots.flatMap((s) => s.bones.map((b) => [b, s.part] as const)))
  const parts = partOrder(slots).map((n): ReviewPart => {
    const slot = slots.find((s) => s.part === n)!
    const b = bones.get(slot.bone)!
    let parent = b.parent
    const visited = new Set([slot.bone])
    while (parent !== null && !visited.has(parent) && (owners.get(parent) === n || !owners.has(parent))) {
      visited.add(parent)
      parent = bones.get(parent)?.parent ?? null
    }
    return { name: n, bone: slot.bone, pivot: b.pivot, parent: parent === null || visited.has(parent) ? null : owners.get(parent) ?? null }
  })
  const size = point(v.canvas) ? v.canvas : canvas
  if (size.some((n) => !Number.isInteger(n) || n <= 0 || n > 4096)) return null
  const symbols = object(v.symbols) ? Object.fromEntries(Object.entries(v.symbols).filter((e): e is [string, string | null] => e[1] === null || (typeof e[1] === 'string' && /^#[0-9a-f]{6}$/i.test(e[1])))) : {}
  return parts.length === 0 ? null : { canvas: size, parts, symbols }
}

export function rotatePoint(p: Point, pivot: Point, degrees: number): Point {
  const r = degrees * Math.PI / 180
  const x = p[0] - pivot[0], y = p[1] - pivot[1]
  return [pivot[0] + x * Math.cos(r) + y * Math.sin(r), pivot[1] - x * Math.sin(r) + y * Math.cos(r)]
}

/** Child pivots follow the parent's transform, including when slots are not in parent order. */
export function partTransforms(parts: readonly ReviewPart[], degrees: number): Map<string, { pivot: Point; degrees: number }> {
  const out = new Map<string, { pivot: Point; degrees: number }>()
  const solve = (part: ReviewPart, visiting: Set<string>): { pivot: Point; degrees: number } => {
    const cached = out.get(part.name)
    if (cached) return cached
    const parent = parts.find((p) => p.name === part.parent)
    if (parent === undefined || visiting.has(part.name)) {
      const rest = { pivot: part.pivot, degrees: 0 }
      out.set(part.name, rest)
      return rest
    }
    const pose = solve(parent, new Set([...visiting, part.name]))
    const rotated = rotatePoint(part.pivot, parent.pivot, pose.degrees)
    const result = { pivot: [rotated[0] + pose.pivot[0] - parent.pivot[0], rotated[1] + pose.pivot[1] - parent.pivot[1]] as Point, degrees: pose.degrees + degrees }
    out.set(part.name, result)
    return result
  }
  for (const part of parts) solve(part, new Set())
  return out
}

/** SVG uses corner coordinates and clockwise-positive angles; rig pivots are pixel centres. */
export function partTransformAttr(rest: Point, pose: { pivot: Point; degrees: number }): string {
  return `translate(${pose.pivot[0] + 0.5} ${pose.pivot[1] + 0.5}) rotate(${-pose.degrees}) translate(${-rest[0] - 0.5} ${-rest[1] - 0.5})`
}

/** Golden-angle hues with three lightness bands distinguish nearby hues in a 24-part legend. */
export function partColour(index: number): string {
  return `hsl(${Math.round((index * 137.508 + 12) % 360)} 78% ${[64, 45, 80][Math.floor(index / 8) % 3]}%)`
}

export function readPartChecks(v: unknown, rig: PartRig): PartChecks {
  const result: PartChecks = { joints: [], suspects: [], hasJointCheck: false, hasSuspectCheck: false, angle: 15 }
  if (!Array.isArray(v)) return result
  const names = new Set(rig.parts.map((p) => p.name))
  const inside = (p: Point): boolean => p.every(Number.isInteger) && p[0] >= 0 && p[1] >= 0 && p[0] < rig.canvas[0] && p[1] < rig.canvas[1]
  for (const check of v) {
    if (!object(check)) continue
    if (check.id === 'joints' && typeof check.angle === 'number' && Number.isFinite(check.angle) && check.angle > 0 && check.angle <= 180) result.angle = check.angle
    if (check.id === 'joints' && Array.isArray(check.joints)) result.hasJointCheck = true
    if (check.id === 'misassigned' && Array.isArray(check.suspects)) result.hasSuspectCheck = true
    if (check.id === 'joints' && Array.isArray(check.joints)) for (const j of check.joints) {
      if (!object(j) || !name(j.joint) || !name(j.part) || !names.has(j.part) || !name(j.parent) || !names.has(j.parent) || !point(j.pivot) || typeof j.ok !== 'boolean' || typeof j.gap !== 'number' || !Number.isFinite(j.gap) || j.gap < 0 || typeof j.detached !== 'number' || !Number.isFinite(j.detached) || j.detached < 0) continue
      result.joints.push({ joint: j.joint, part: j.part, parent: j.parent, pivot: j.pivot, ok: j.ok, gap: j.gap, detached: j.detached,
        severity: j.severity === 'warning' || j.severity === 'fail' || j.severity === 'pass' ? j.severity : j.ok ? 'pass' : 'fail',
        poses: Array.isArray(j.poses) ? j.poses.flatMap((p: unknown) => object(p) && typeof p.angle === 'number' && Number.isFinite(p.angle) && typeof p.gap === 'number' && Number.isFinite(p.gap) && p.gap >= 0 && typeof p.detached === 'number' && Number.isFinite(p.detached) && p.detached >= 0 ? [{ angle: p.angle, gap: p.gap, detached: p.detached }] : []) : [] })
    }
    if (check.id === 'misassigned' && Array.isArray(check.suspects)) for (const s of check.suspects) {
      if (!object(s) || !name(s.part) || !names.has(s.part) || !name(s.suggestedPart) || !names.has(s.suggestedPart) || typeof s.material !== 'string' || !Array.isArray(s.cells) || s.cells.length === 0 || !s.cells.every((p) => point(p) && inside(p))) continue
      result.suspects.push({ part: s.part, suggestedPart: s.suggestedPart, material: s.material, cells: s.cells as Point[] })
    }
  }
  return result
}
