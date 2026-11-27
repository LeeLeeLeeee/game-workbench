// Reference picture of a side view at 1×, for the side canvas and skeleton-ref.png (architecture §3-6 step 7): grey flesh
// capsules, dark bone lines, a blue weapon line, red joints on white, so image_gen reads the pose, body thickness and
// weapon and 05 sees the joints.
import type { CameraView } from './kinds'
import { groundGap, posedBones, type Point, type SideSkeleton } from './projection'
import type { Skeleton } from './skeleton3d'
import { isLimblessSkeleton } from './templates'
import type { Vec3 } from './vec3'

/** flesh_* = a bone's radius (far side darker), bone_* = its line, weapon = a weapon bone's line, joint = its pivot. */
export type RefTone = 'flesh_far' | 'flesh_near' | 'bone_far' | 'bone_near' | 'weapon' | 'joint' | 'flesh_top' | 'ground_fill' | 'ground_edge' | 'contact'

/** Colours of skeleton-ref.png and the side canvas; the 01 prompt explains them. */
export const REF_COLORS: Readonly<Record<RefTone, string>> = {
  flesh_far: '#8c8c8c',
  flesh_near: '#c8c8c8',
  bone_far: '#202020',
  bone_near: '#202020',
  weapon: '#2a6fdb',
  joint: '#d02020',
  flesh_top: '#ececec',
  ground_fill: '#e5f4ef',
  ground_edge: '#5c9f8c',
  contact: '#327362'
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
function capsule(r: number, ends: [Point, Point], groundY: number, put: (x: number, y: number) => void): void {
  const [a, c] = ends
  for (let y = Math.floor(Math.min(a[1], c[1]) - r); y <= Math.min(groundY, Math.ceil(Math.max(a[1], c[1]) + r)); y++) {
    for (let x = Math.floor(Math.min(a[0], c[0]) - r); x <= Math.ceil(Math.max(a[0], c[0]) + r); x++) {
      if (distance(x, y, a, c) <= r + 1e-9) put(x, y)
    }
  }
}

function surface(width: number, height: number) {
  const cells = new Map<number, RefTone>()
  const put = (tone: RefTone) => (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    cells.set(y * width + x, tone)
  }
  const figure = (): ReferenceFigure => ({ width, height, pixels: [...cells.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([key, tone]) => ({ x: key % width, y: Math.floor(key / width), tone })) })
  return { put, figure }
}

/** Far flesh, then near and centre flesh, then the bone lines (far first), then the joints on top. */
export function referencePixels(side: SideSkeleton): ReferenceFigure {
  const { put, figure } = surface(...side.canvas)
  const byName = new Map(side.bones.map((b) => [b.name, b]))
  // The last bone of the head group is a head, not a limb: its flesh stays between neck and crown.
  const headEnds = new Set(
    side.bones.filter((b) => b.group === 'head' && !side.bones.some((c) => c.parent === b.name && c.group === 'head')).map((b) => b.name)
  )
  const farFirst = [...side.bones.filter((b) => b.side === 'far'), ...side.bones.filter((b) => b.side !== 'far')]
  for (const b of farFirst) {
    if (b.radius <= 0) continue
    const ends: [Point, Point] = headEnds.has(b.name) ? inset(b.pivot, b.end, b.radius) : [b.pivot, b.end]
    capsule(b.radius, ends, side.groundY, put(b.side === 'far' ? 'flesh_far' : 'flesh_near'))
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
  return figure()
}

function ellipse([cx, cy]: Point, rx: number, ry: number, put: (x: number, y: number) => void): void {
  for (let y = Math.ceil(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.ceil(cx - rx); x <= cx + rx; x++) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) put(x, y)
    }
  }
}

/** Stacked horizontal cross sections with a flat base. */
function bodyVolume(base: Point, height: number, radius: number, quarter: boolean, put: ReturnType<typeof surface>['put']): void {
  const depth = quarter ? 0.5 : 0
  if (quarter) ellipse(base, radius, radius * depth, put('contact'))
  for (let y = 0; y <= height; y++) {
    const t = y / height
    const r = Math.max(0.6, radius * Math.sqrt(1 - ((t - 0.25) / 0.75) ** 2))
    const center: Point = [base[0], base[1] - y * (quarter ? Math.sqrt(3) / 2 : 1)]
    const tone = t < 0.23 ? 'flesh_far' : t > 0.65 ? 'flesh_top' : 'flesh_near'
    ellipse(center, r, Math.max(0.6, r * depth), put(tone))
  }
}

/** Use actual posed depth at 45° azimuth and 30° elevation. The floor plane projects a square to a 2:1 diamond. */
export function characterReference(skeleton: Skeleton, side: SideSkeleton, camera: CameraView, tileSize: number): ReferenceFigure {
  const limbless = isLimblessSkeleton(skeleton)
  if (camera !== 'quarter') {
    if (!limbless) return referencePixels(side)
    const { put, figure } = surface(...side.canvas)
    const body = side.bones[0]
    bodyVolume([body.pivot[0], side.groundY], side.height, Math.max(1, body.radius), false, put)
    return figure()
  }
  const posed = posedBones(skeleton)
  const gap = groundGap(posed)
  const project = ([x, y, z]: Vec3): Point => [(x - z) / Math.SQRT2, (x + z) / (2 * Math.SQRT2) - (y - gap) * Math.sqrt(3) / 2]
  const feet = posed.filter((bone) => bone.group === 'foot')
  const contacts = (feet.length ? feet : posed).flatMap((bone) => [bone.head, bone.tail]).filter((point) => point[1] <= gap + 0.5)
  const xs = contacts.map(([x]) => x)
  const zs = contacts.map(([, , z]) => z)
  const spanX = Math.max(...xs) - Math.min(...xs)
  const spanZ = Math.max(...zs) - Math.min(...zs)
  const center = project([(Math.min(...xs) + Math.max(...xs)) / 2, gap, (Math.min(...zs) + Math.max(...zs)) / 2])
  const radius = Math.max(1, posed[0].radius)
  const tile = 2 * Math.ceil(tileSize / 2)
  const required = (limbless ? radius * 2 + 4 : Math.max(spanX, spanZ) + 6) * Math.SQRT2
  const half = Math.ceil(required / tile) * tile / 2
  const rise = half / 2
  const groundCenter: Point = [Math.round(center[0]), Math.round(center[1])]
  const extents = posed.flatMap((bone) => [bone.head, bone.tail].map((point) => ({ point: project(point), radius: bone.radius })))
  const left = Math.floor(Math.min(groundCenter[0] - half, ...extents.map(({ point, radius }) => point[0] - radius))) - 4
  const right = Math.ceil(Math.max(groundCenter[0] + half, ...extents.map(({ point, radius }) => point[0] + radius))) + 4
  const top = Math.floor(Math.min(groundCenter[1] - rise, ...extents.map(({ point, radius }) => point[1] - radius))) - 4
  const bottom = Math.ceil(Math.max(groundCenter[1] + rise, ...extents.map(({ point, radius }) => point[1] + radius))) + 4
  const { put, figure } = surface(right - left + 1, bottom - top + 1)
  const pixel = (point: Vec3): Point => {
    const [x, y] = project(point)
    return [Math.round(x) - left, Math.round(y) - top]
  }
  const [cx, cy] = [groundCenter[0] - left, groundCenter[1] - top]
  // Round the tile count to a whole diamond, then draw integer rows with a common 2:1 slope.
  const groundRise = Math.ceil(rise)
  const groundHalf = groundRise * 2
  const fill = put('ground_fill')
  const edge = put('ground_edge')
  for (let dy = -groundRise; dy <= groundRise; dy++) {
    const dx = groundHalf - 2 * Math.abs(dy)
    for (let x = cx - dx; x <= cx + dx; x++) {
      const putGround = dx - Math.abs(x - cx) < 2 ? edge : fill
      putGround(x, cy + dy)
    }
  }
  if (limbless) {
    bodyVolume([cx, cy], side.height, radius, true, put)
    return figure()
  }
  for (const contact of contacts) ellipse(pixel(contact), 2.6, 1.3, put('contact'))

  const depth = ([x, y, z]: Vec3): number => (x + z) * Math.sqrt(3 / 8) + y / 2
  const farFirst = posed.map((bone) => ({
    ...bone, pivot: pixel(bone.head), end: pixel(bone.tail), depth: (depth(bone.head) + depth(bone.tail)) / 2
  })).sort((a, b) => a.depth - b.depth)
  const byName = new Map(farFirst.map((bone) => [bone.name, bone]))
  for (const bone of farFirst) {
    const parent = bone.parent === null ? undefined : byName.get(bone.parent)
    const head = bone.group === 'head'
    const shoulder = bone.group === 'arm' && parent?.group === 'torso'
    const ends: [Point, Point] = head ? inset(bone.pivot, bone.end, bone.radius) : [bone.pivot, bone.end]
    if (bone.radius > 0) {
      const contactLimit = bone.group === 'foot' ? Math.max(bone.pivot[1], bone.end[1]) : Infinity
      capsule(bone.radius, ends, contactLimit, put(bone.side === 'far' ? 'flesh_far' : 'flesh_near'))
      if (head || shoulder) {
        const [x, y] = ends[head ? 1 : 0]
        ellipse([x, y - bone.radius / 2], bone.radius * 0.8, bone.radius * 0.4, put('flesh_top'))
      }
    }
    const tone = put(bone.group === 'weapon' ? 'weapon' : 'bone_near')
    if (parent !== undefined && !bone.connected) line(parent.end, bone.pivot, put('bone_near'))
    line(bone.pivot, bone.end, tone)
    put('joint')(...bone.pivot)
  }
  return figure()
}
