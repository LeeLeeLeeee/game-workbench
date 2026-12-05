// Read-only part review geometry. Positive angles turn counter-clockwise on the picture.
import { polygonMask } from '../../../../shared/polygonCells'
import { strokeCells } from '../../../../shared/maker/review'
import type { PartMoveChange } from '../../../../shared/contracts/maker'
import type { Point } from '../../../../shared/maker/projection'

export interface ReviewPart { name: string; bone: string; parent: string | null; pivot: Point }
export interface PartRig { canvas: Point; parts: ReviewPart[]; symbols: Record<string, string | null> }
export interface JointCheck { joint: string; part: string; parent: string; pivot: Point; ok: boolean; gap: number; detached: number; severity: 'pass' | 'warning' | 'fail'; poses: { angle: number; gap: number; detached: number }[] }
export interface SuspectCells { part: string; suggestedPart: string; material: string; cells: Point[] }
export interface CrumbCluster { hidden: string; cells: Point[] }
export interface PartChecks { crumbs?: CrumbCluster[]; joints: JointCheck[]; suspects: SuspectCells[]; hasJointCheck: boolean; hasSuspectCheck: boolean; angle: number }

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

/** The cells next to a part (8 neighbours) that are not its own: its outline when it is lit. Masks are row-major, 1 = drawn. */
export function partRing(mask: Uint8Array, w: number, h: number): Uint8Array {
  const ring = new Uint8Array(w * h)
  const drawn = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (drawn(x, y)) continue
    if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => drawn(x + dx, y + dy)))) ring[y * w + x] = 1
  }
  return ring
}

/** Each part's cells under a part drawn after it (masks back to front): the hidden fill the tool painted. */
export function hiddenCells(masks: readonly Uint8Array[]): Uint8Array[] {
  const cover = new Uint8Array(masks[0]?.length ?? 0)
  const out: Uint8Array[] = []
  for (let i = masks.length - 1; i >= 0; i--) {
    out[i] = masks[i].map((drawn, k) => drawn & cover[k])
    masks[i].forEach((drawn, k) => { cover[k] |= drawn })
  }
  return out
}

/**
 * The cells any part draws (hidden fill included), widened by `margin` and kept on the canvas, as [x0, y0, x1, y1) — or
 * null when nothing is drawn. The part pictures fit this box, not the canvas, so empty canvas around a figure does not
 * shrink it (2026-11-23: a 80×60 spider on a 156×80 canvas showed at half its size).
 */
export function drawnBox(masks: readonly Uint8Array[], w: number, h: number, margin: number): [number, number, number, number] | null {
  let [x0, y0, x1, y1] = [w, h, 0, 0]
  for (let k = 0; k < w * h; k++) {
    if (!masks.some((m) => m[k] === 1)) continue
    const x = k % w
    const y = Math.floor(k / w)
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x + 1)
    y1 = Math.max(y1, y + 1)
  }
  if (x1 === 0) return null
  return [Math.max(0, x0 - margin), Math.max(0, y0 - margin), Math.min(w, x1 + margin), Math.min(h, y1 + margin)]
}

/** The front-most part drawn at this cell (index into the masks), or -1. */
export function topLayer(masks: readonly Uint8Array[], cell: number): number {
  for (let i = masks.length - 1; i >= 0; i--) if (masks[i][cell] === 1) return i
  return -1
}

export function lassoCells(path: readonly Point[], w: number, h: number): Point[] {
  const cells = new Map<string, Point>()
  const points = path.map(([x, y]): Point => [Math.max(0, Math.min(w - 1, x)), Math.max(0, Math.min(h - 1, y))])
  const mask = polygonMask(points.map(([x, y]) => ({ x, y })), w, h)
  mask.forEach((set, k) => {
    if (set) cells.set(`${k % w},${Math.floor(k / w)}`, [k % w, Math.floor(k / w)])
  })
  // Keep the traced edge, including clicks and a lasso only one row or column high.
  let previous = points.at(-1)
  for (const p of points) {
    for (const cell of strokeCells(previous ?? p, p)) cells.set(cell.join(','), cell)
    previous = p
  }
  return [...cells.values()]
}

/**
 * 부위 고치기 (끌어서 밀기, 2026-11-18). `owner` is each cell's part before any edit (the front-most layer; null where the
 * picture is empty) and `moves` the cells handed over so far ("x,y" → part). These helpers keep every part's land in one
 * piece with its own cells: a part never gets an island.
 */
const SIDES: readonly Point[] = [[1, 0], [-1, 0], [0, 1], [0, -1]]

function holder(owner: readonly (string | null)[], w: number, h: number, moves: ReadonlyMap<string, string>) {
  return (x: number, y: number): string | null => x < 0 || y < 0 || x >= w || y >= h ? null : moves.get(`${x},${y}`) ?? owner[y * w + x]
}

/** Whether a push over this cell gives it to `target` now: it holds another part's pixel and touches the target's land on a side. */
export function canPush(owner: readonly (string | null)[], w: number, h: number, moves: ReadonlyMap<string, string>, target: string, [x, y]: Point): boolean {
  const held = holder(owner, w, h, moves)
  const now = held(x, y)
  return now !== null && now !== target && SIDES.some(([dx, dy]) => held(x + dx, y + dy) === target)
}

/**
 * A drag's cells, in order, go to `target` when canPush allows it, counting the cells this drag already took: the border
 * moves only where the drag pushes it. A cell given back to its own part drops its move.
 */
export function pushBorder(owner: readonly (string | null)[], w: number, h: number, moves: ReadonlyMap<string, string>, target: string, cells: readonly Point[], keep?: ReadonlyMap<string, string>): Map<string, string> {
  const next = new Map(moves)
  for (const [x, y] of cells) {
    if (!canPush(owner, w, h, next, target, [x, y])) continue
    if (owner[y * w + x] === target) next.delete(`${x},${y}`)
    else next.set(`${x},${y}`, target)
  }
  return dropIslands(owner, w, h, next, keep)
}

/** Alt + drag: the drag's moved cells go back to their own part. */
export function giveBack(owner: readonly (string | null)[], w: number, h: number, moves: ReadonlyMap<string, string>, cells: readonly Point[], keep?: ReadonlyMap<string, string>): Map<string, string> {
  const next = new Map(moves)
  for (const [x, y] of cells) next.delete(`${x},${y}`)
  return dropIslands(owner, w, h, next, keep)
}

/** Moved cells that no longer reach their part's own cells (on sides, through cells the part holds) go back to their own part. */
export function dropIslands(owner: readonly (string | null)[], w: number, h: number, moves: ReadonlyMap<string, string>, keep?: ReadonlyMap<string, string>): Map<string, string> {
  const next = new Map(moves)
  const held = holder(owner, w, h, next)
  for (const part of new Set(moves.values())) {
    const reached = new Uint8Array(w * h)
    const queue: number[] = []
    owner.forEach((p, k) => { if (p === part && held(k % w, Math.floor(k / w)) === part) { reached[k] = 1; queue.push(k) } })
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = [queue[i] % w, Math.floor(queue[i] / w)]
      for (const [dx, dy] of SIDES) {
        const k = (y + dy) * w + x + dx
        if (held(x + dx, y + dy) !== part || reached[k] === 1) continue
        reached[k] = 1
        queue.push(k)
      }
    }
    for (const [key, p] of next) {
      const [x, y] = key.split(',').map(Number)
      if (p === part && keep?.get(key) !== p && reached[y * w + x] !== 1) next.delete(key)
    }
  }
  return next
}

/** Golden-angle hues with three lightness bands distinguish nearby hues in a 24-part legend. */
export function partColour(index: number): string {
  return `hsl(${Math.round((index * 137.508 + 12) % 360)} 78% ${[64, 45, 80][Math.floor(index / 8) % 3]}%)`
}

export function crumbOnTop(crumb: CrumbCluster, [x, y]: Point, owner: readonly (string | null)[], width: number): boolean {
  const top = owner[y * width + x]
  return typeof top === 'string' && top !== crumb.hidden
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
    if (check.id === 'crumbs' && Array.isArray(check.clusters)) for (const c of check.clusters) {
      if (!object(c) || !name(c.hidden) || !names.has(c.hidden) || !Array.isArray(c.cells) || c.cells.length === 0 || !c.cells.every((p) => point(p) && inside(p))) continue
      result.crumbs ??= []
      result.crumbs.push({ hidden: c.hidden, cells: c.cells as Point[] })
    }
    if (check.id === 'misassigned' && Array.isArray(check.suspects)) for (const s of check.suspects) {
      if (!object(s) || !name(s.part) || !names.has(s.part) || !name(s.suggestedPart) || !names.has(s.suggestedPart) || typeof s.material !== 'string' || !Array.isArray(s.cells) || s.cells.length === 0 || !s.cells.every((p) => point(p) && inside(p))) continue
      result.suspects.push({ part: s.part, suggestedPart: s.suggestedPart, material: s.material, cells: s.cells as Point[] })
    }
  }
  return result
}

export function towardsPart(label: string): string {
  const ending = /[가-힣]$/.test(label) ? (label.charCodeAt(label.length - 1) - 0xac00) % 28 : 0
  return `${label}${ending === 0 || ending === 8 ? '로' : '으로'}`
}

export function partMoveSummary(changes: readonly PartMoveChange[], label: (name: string) => string): string[] {
  const moves = new Map<string, Map<string, number>>()
  const cleared = new Map<string, number>()
  const overwritten = new Map<string, number>()
  const add = (counts: Map<string, number>, part: string): void => { counts.set(part, (counts.get(part) ?? 0) + 1) }
  for (const change of changes) {
    if (change.from !== null) {
      const sources = moves.get(change.to) ?? new Map<string, number>()
      add(sources, change.from)
      moves.set(change.to, sources)
    }
    for (const part of change.cleared) add(cleared, part)
    if (change.overwritten) add(overwritten, change.to)
  }
  return [
    ...[...moves].map(([part, sources]) => {
      const total = [...sources.values()].reduce((sum, count) => sum + count, 0)
      const detail = [...sources].map(([source, count]) => `${label(source)}에서 ${count}칸`).join(', ')
      return `${towardsPart(label(part))} 옮김 ${total}칸 (${detail})`
    }),
    ...[...cleared].map(([part, count]) => `${label(part)}의 가려진 칸 ${count}칸 지움`),
    ...[...overwritten].map(([part, count]) => `${label(part)}의 숨은 색 ${count}칸 덮음`)
  ]
}
