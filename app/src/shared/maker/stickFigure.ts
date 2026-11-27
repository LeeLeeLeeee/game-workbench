// Reference picture of a side view at 1×, for the side canvas and skeleton-ref.png (architecture §3-6 step 7): grey flesh
// capsules, dark bone lines, a blue weapon line, red joints on white, so image_gen reads the pose, body thickness and
// weapon and 05 sees the joints.
import type { CameraView } from './kinds'
import { groundGap, posedBones, type Point, type SideSkeleton } from './projection'
import type { Skeleton } from './skeleton3d'
import { isLimblessSkeleton } from './templates'
import type { Vec3 } from './vec3'

/** flesh_* = a bone's radius (far side darker), bone_* = its line, weapon = a weapon bone's line, joint = its pivot. */
export type RefTone = 'flesh_far' | 'flesh_near' | 'bone_far' | 'bone_near' | 'weapon' | 'joint' | 'flesh_top' | 'flesh_side' | 'flesh_limb' | 'flesh_edge' | 'ground_fill' | 'ground_edge' | 'contact'

/** Colours of skeleton-ref.png and the side canvas; the 01 prompt explains them. */
export const REF_COLORS: Readonly<Record<RefTone, string>> = {
  flesh_far: '#8c8c8c',
  flesh_near: '#c8c8c8',
  bone_far: '#202020',
  bone_near: '#202020',
  weapon: '#2a6fdb',
  joint: '#d02020',
  flesh_top: '#ececec',
  flesh_side: '#9c9c9c',
  flesh_limb: '#dddddd',
  flesh_edge: '#767676',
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
  return quarterCharacterReference(skeleton, side, tileSize).figure
}

export interface QuarterCharacterGeometry {
  canvas: Point
  bounds: [left: number, top: number, width: number, height: number]
  feet: Point[]
  tileSize: number
}

/** The reference, scale and contact coordinates share the same logical pixel canvas. */
export function quarterCharacterReference(skeleton: Skeleton, side: SideSkeleton, tileSize: number) {
  const limbless = isLimblessSkeleton(skeleton, true)
  const posed = posedBones(skeleton)
  const gap = groundGap(posed)
  const project = ([x, y, z]: Vec3): Point => [(x - z) / Math.SQRT2, (x + z) / (2 * Math.SQRT2) - (y - gap) * Math.sqrt(3) / 2]
  const parents = new Set(posed.filter((bone) => bone.group === 'leg' || bone.group === 'foot').map((bone) => bone.parent))
  const feet = posed.filter((bone) => bone.group === 'foot' || (bone.group === 'leg' && !parents.has(bone.name)))
  const groundedFeet = feet.map((bone) => bone.tail[1] <= bone.head[1] ? bone.tail : bone.head).filter((point) => point[1] <= gap + 0.5)
  const contacts = (groundedFeet.length ? feet : posed).flatMap((bone) => [bone.head, bone.tail])
    .filter((point) => point[1] <= gap + 0.5)
  const xs = contacts.map(([x]) => x)
  const zs = contacts.map(([, , z]) => z)
  const spanX = Math.max(...xs) - Math.min(...xs)
  const spanZ = Math.max(...zs) - Math.min(...zs)
  const center = project([(Math.min(...xs) + Math.max(...xs)) / 2, gap, (Math.min(...zs) + Math.max(...zs)) / 2])
  const radius = limbless ? posed.reduce((largest, bone) => Math.max(largest, bone.radius), 1) : 1
  const required = (limbless ? radius * 2 + 4 : Math.max(spanX, spanZ) + 6) * Math.SQRT2
  const count = Math.ceil(required / tileSize)
  const half = count * tileSize / 2
  const rise = half / 2
  const groundCenter: Point = [Math.round(center[0]), Math.round(center[1])]
  const extents = posed.flatMap((bone) => [bone.head, bone.tail].map((point) => ({ point: project(point), radius: bone.radius })))
  const left = Math.floor(Math.min(groundCenter[0] - half, ...extents.map(({ point, radius }) => point[0] - radius))) - 4
  const right = Math.ceil(Math.max(groundCenter[0] + half, ...extents.map(({ point, radius }) => point[0] + radius))) + 4
  const volumeTop = limbless ? groundCenter[1] - side.height * Math.sqrt(3) / 2 - radius / 2 : Infinity
  const top = Math.floor(Math.min(volumeTop, groundCenter[1] - rise, ...extents.map(({ point, radius }) => point[1] - radius))) - 4
  const bottom = Math.ceil(Math.max(groundCenter[1] + rise, ...extents.map(({ point, radius }) => point[1] + radius))) + 4
  const { put, figure } = surface(right - left + 1, bottom - top + 1)
  const pixel = (point: Vec3): Point => {
    const [x, y] = project(point)
    return [Math.round(x) - left, Math.round(y) - top]
  }
  const [cx, cy] = [groundCenter[0] - left, groundCenter[1] - top]
  const vertex = (i: number, j: number): Point => [
    Math.round(cx + (i - j) * tileSize / 2),
    Math.round(cy + (i + j - count) * tileSize / 4)
  ]
  const fill = put('ground_fill')
  const edge = put('ground_edge')
  for (let y = vertex(0, 0)[1]; y <= vertex(count, count)[1]; y++) {
    const limit = y <= cy ? cy - vertex(0, 0)[1] : vertex(count, count)[1] - cy
    const dx = limit === 0 ? half : Math.round(half * (1 - Math.abs(y - cy) / limit))
    for (let x = Math.ceil(cx - dx); x <= cx + dx; x++) fill(x, y)
  }
  for (let i = 0; i <= count; i++) {
    line(vertex(i, 0), vertex(i, count), edge)
    line(vertex(0, i), vertex(count, i), edge)
  }
  if (limbless) {
    bodyVolume([cx, cy], side.height, radius, true, put)
  } else {
    for (const contact of contacts) ellipse(pixel(contact), 2.6, 1.3, put('contact'))
    drawQuarterBody(posed, pixel, right - left + 1, skeleton.body === 'biped', put)
  }
  const reference = figure()
  const body = reference.pixels.filter(({ tone }) => tone !== 'contact' && tone !== 'ground_fill' && tone !== 'ground_edge')
  let bodyLeft = reference.width
  let bodyRight = 0
  for (const { x } of body) {
    bodyLeft = Math.min(bodyLeft, x)
    bodyRight = Math.max(bodyRight, x)
  }
  const bodyTop = body[0].y
  const geometry: QuarterCharacterGeometry = {
    canvas: [reference.width, reference.height],
    bounds: [bodyLeft, bodyTop, bodyRight - bodyLeft + 1, body[body.length - 1].y - bodyTop + 1],
    feet: limbless ? [] : groundedFeet.map(pixel),
    tileSize
  }
  return { figure: reference, geometry }
}

function drawQuarterBody(
  posed: ReturnType<typeof posedBones>, pixel: (point: Vec3) => Point, width: number, biped: boolean, put: ReturnType<typeof surface>['put']
): void {
  const depth = ([x, y, z]: Vec3): number => (x + z) * Math.sqrt(3 / 8) + y / 2
  const farFirst = posed.map((bone) => ({
    ...bone, pivot: pixel(bone.head), end: pixel(bone.tail), depth: (depth(bone.head) + depth(bone.tail)) / 2
  })).sort((a, b) => a.depth - b.depth)
  const byName = new Map(farFirst.map((bone) => [bone.name, bone]))
  const owners = new Map<number, (typeof farFirst)[number]>()
  const key = (x: number, y: number) => y * width + x
  const foreground = (bone: (typeof farFirst)[number]): boolean =>
    bone.side === 'near' && (bone.group === 'arm' || bone.group === 'leg' || bone.group === 'foot')
  // Keep the near limbs on the front of the trunk, even when the end of a lowered limb is farther back.
  const drawOrder = [...farFirst.filter((bone) => !foreground(bone)), ...farFirst.filter(foreground)]
  for (const bone of drawOrder) {
    if (bone.radius <= 0) continue
    const head = bone.group === 'head'
    const ends: [Point, Point] = head ? inset(bone.pivot, bone.end, bone.radius) : [bone.pivot, bone.end]
    const contactLimit = bone.group === 'foot' ? Math.max(bone.pivot[1], bone.end[1]) : Infinity
    const chest = biped && bone.group === 'torso' && bone.side === 'center'
    const tone = chest ? chestFaces(bone.end, bone.pivot, bone.radius, put)
      : put(bone.side === 'far' ? 'flesh_far' : foreground(bone) ? 'flesh_limb' : 'flesh_near')
    capsule(bone.radius, ends, contactLimit, (x, y) => {
      owners.set(key(x, y), bone)
      tone(x, y)
    })
  }
  const contour = put('flesh_edge')
  for (const [cell, bone] of owners) {
    if (!foreground(bone) && bone.group !== 'head') continue
    const boundary = [-1, 1, -width, width].some((offset) => {
      const neighbor = owners.get(cell + offset)
      return neighbor !== undefined && (neighbor.group !== bone.group || neighbor.side !== bone.side)
    })
    if (boundary) contour(cell % width, Math.floor(cell / width))
  }
  for (const bone of drawOrder) {
    const head = bone.group === 'head'
    const shoulder = bone.group === 'arm' && foreground(bone) && byName.get(bone.parent ?? '')?.group === 'torso'
    if (bone.radius <= 0 || (!head && !shoulder)) continue
    const [x, y] = head ? inset(bone.pivot, bone.end, bone.radius)[1] : bone.pivot
    const highlight = put('flesh_top')
    ellipse([x, y - bone.radius / 2], bone.radius * 0.8, bone.radius * 0.4, (hx, hy) => {
      if (owners.get(key(hx, hy)) === bone) highlight(hx, hy)
    })
  }
  for (const bone of drawOrder) {
    if (bone.group === 'weapon') {
      line(bone.pivot, bone.end, put('weapon'))
      continue
    }
    const mark = put('bone_near')
    const end = bone.group === 'head' && bone.radius > 0
      ? inset(bone.pivot, bone.end, bone.radius)[1].map(Math.round) as Point
      : bone.end
    line(bone.pivot, end, (x, y) => {
      const visible = owners.get(key(x, y))
      if ((visible === undefined && bone.radius === 0) || (visible?.group === bone.group && visible.side === bone.side)) mark(x, y)
    })
  }
  const joint = put('joint')
  for (const bone of drawOrder) {
    if (bone.radius <= 0) continue
    if (foreground(bone) || owners.get(key(...bone.pivot)) === bone) joint(...bone.pivot)
  }
}

function chestFaces([endX, endY]: Point, [pivotX, pivotY]: Point, radius: number, put: ReturnType<typeof surface>['put']) {
  const front = put('flesh_near')
  const side = put('flesh_side')
  const top = put('flesh_top')
  return (x: number, y: number) => {
    // Fit the shoulder plane inside the torso outline and follow the spine as it leans.
    const across = x - endX
    if (Math.abs(y - endY - across / 4) <= radius / 3 - Math.abs(across) / 4) {
      top(x, y)
      return
    }
    const along = Math.max(0, Math.min(1, (y - endY) / (pivotY - endY || 1)))
    const seam = endX + (pivotX - endX) * along + radius * 0.15
    const face = x < seam ? side : front
    face(x, y)
  }
}
