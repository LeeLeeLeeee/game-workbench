// Reference picture of a side view at 1×, for the side canvas and skeleton-ref.png (architecture §3-6 step 7): grey flesh
// capsules, dark bone lines, a blue weapon line, red joints on white, so image_gen reads the pose, body thickness and
// weapon and 05 sees the joints.
import type { Point, SideBone, SideSkeleton } from './projection'

/** flesh_* = a bone's radius (far side darker), bone_* = its line, weapon = a weapon bone's line, joint = its pivot. */
export type RefTone = 'flesh_far' | 'flesh_near' | 'bone_far' | 'bone_near' | 'weapon' | 'joint'

/** Colours of skeleton-ref.png and the side canvas; the 01 prompt explains them. */
export const REF_COLORS: Readonly<Record<RefTone, string>> = {
  flesh_far: '#8c8c8c',
  flesh_near: '#c8c8c8',
  bone_far: '#202020',
  bone_near: '#202020',
  weapon: '#2a6fdb',
  joint: '#d02020'
}
export const REF_BACKGROUND = '#ffffff'

export interface RefPixel {
  x: number
  y: number
  tone: RefTone
}

export interface ReferenceFigure {
  width: number
  height: number
  /** Sorted by y, then x; one entry per pixel. */
  pixels: RefPixel[]
}

/** Bresenham line, both ends included. */
function line([x0, y0]: Point, [x1, y1]: Point, put: (x: number, y: number) => void): void {
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  let x = x0
  let y = y0
  for (;;) {
    put(x, y)
    if (x === x1 && y === y1) return
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x += sx
    }
    if (e2 <= dx) {
      err += dx
      y += sy
    }
  }
}

/** Distance from the pixel centre (x, y) to the segment a–b. */
function distance(x: number, y: number, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2))
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}

/** a–b pulled in by r at both ends (to its middle when shorter than 2r), so a round head ends at the crown, not above it. */
function inset([ax, ay]: Point, [bx, by]: Point, r: number): [Point, Point] {
  const len = Math.hypot(bx - ax, by - ay)
  const k = len === 0 ? 0.5 : Math.min(0.5, r / len)
  return [
    [ax + (bx - ax) * k, ay + (by - ay) * k],
    [bx - (bx - ax) * k, by - (by - ay) * k]
  ]
}

/** Every pixel within the bone's radius of its segment, above the ground line. */
function capsule(b: SideBone, ends: [Point, Point], groundY: number, put: (x: number, y: number) => void): void {
  const r = b.radius
  const [a, c] = ends
  for (let y = Math.floor(Math.min(a[1], c[1]) - r); y <= Math.min(groundY, Math.ceil(Math.max(a[1], c[1]) + r)); y++) {
    for (let x = Math.floor(Math.min(a[0], c[0]) - r); x <= Math.ceil(Math.max(a[0], c[0]) + r); x++) {
      if (distance(x, y, a, c) <= r + 1e-9) put(x, y)
    }
  }
}

/** Far flesh, then near and centre flesh, then the bone lines (far first), then the joints on top. */
export function referencePixels(side: SideSkeleton): ReferenceFigure {
  const [width, height] = side.canvas
  const cells = new Map<number, RefTone>()
  const put = (tone: RefTone) => (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    cells.set(y * width + x, tone)
  }
  const byName = new Map(side.bones.map((b) => [b.name, b]))
  // The last bone of the head group is a head, not a limb: its flesh stays between neck and crown.
  const headEnds = new Set(
    side.bones.filter((b) => b.group === 'head' && !side.bones.some((c) => c.parent === b.name && c.group === 'head')).map((b) => b.name)
  )
  const farFirst = [...side.bones.filter((b) => b.side === 'far'), ...side.bones.filter((b) => b.side !== 'far')]
  for (const b of farFirst) {
    if (b.radius <= 0) continue
    const ends: [Point, Point] = headEnds.has(b.name) ? inset(b.pivot, b.end, b.radius) : [b.pivot, b.end]
    capsule(b, ends, side.groundY, put(b.side === 'far' ? 'flesh_far' : 'flesh_near'))
  }
  // Weapons last, so no bone line hides the blue the 01 prompt talks about.
  const weaponsLast = [...farFirst.filter((b) => b.group !== 'weapon'), ...farFirst.filter((b) => b.group === 'weapon')]
  for (const b of weaponsLast) {
    const tone = b.side === 'far' ? 'bone_far' : 'bone_near'
    // A bone that hangs off its parent (not connected) also gets a line from where the parent ends, in the bone colour:
    // only the weapon's own segment is blue.
    const parent = b.parent === null ? undefined : byName.get(b.parent)
    if (parent !== undefined && !b.connected) line(parent.end, b.pivot, put(tone))
    line(b.pivot, b.end, put(b.group === 'weapon' ? 'weapon' : tone))
  }
  for (const b of side.bones) put('joint')(b.pivot[0], b.pivot[1])
  const pixels = [...cells.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([key, tone]) => ({ x: key % width, y: Math.floor(key / width), tone }))
  return { width, height, pixels }
}
