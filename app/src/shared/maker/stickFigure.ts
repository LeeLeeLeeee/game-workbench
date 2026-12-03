// Reference picture of a side view at 1×, for the side canvas and skeleton-ref.png (architecture §3-6 step 7): grey flesh
// capsules, dark bone lines, a blue weapon line, red joints on white, so image_gen reads the pose, body thickness and
// weapon and 05 sees the joints.
import type { CameraView } from './kinds'
import { groundGap, posedBones, type Point, type SideSkeleton } from './projection'
import { applyPosePreset, samePose, type Skeleton } from './skeleton3d'
import { isLimblessSkeleton } from './templates'
import { add, length, normalize, scale, sub, type Vec3 } from './vec3'

export const QUARTER_CHARACTER_ELEVATION = 45
const elevation = QUARTER_CHARACTER_ELEVATION * Math.PI / 180
const groundDepth = Math.sin(elevation)
const verticalScale = Math.cos(elevation)
const quarterWeaponDirection = normalize([1, -0.2, 0])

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
  marker?: { text: string; arrow: Point }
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
  const depth = quarter ? groundDepth : 0
  if (quarter) ellipse(base, radius, radius * depth, put('contact'))
  for (let y = 0; y <= height; y++) {
    const t = y / height
    const r = Math.max(0.6, radius * Math.sqrt(1 - ((t - 0.25) / 0.75) ** 2))
    const center: Point = [base[0], base[1] - y * (quarter ? verticalScale : 1)]
    const tone = t < 0.23 ? 'flesh_far' : t > 0.65 ? 'flesh_top' : 'flesh_near'
    ellipse(center, r, Math.max(0.6, r * depth), put(tone))
  }
}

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

/** Aim each weapon toward the camera and floor for this reference, keeping its grip and length. */
function aimQuarterWeapons(posed: ReturnType<typeof posedBones>): ReturnType<typeof posedBones> {
  const offsets = new Map<string, Vec3>()
  return posed.map((bone) => {
    const offset = offsets.get(bone.parent ?? '')
    if (bone.group !== 'weapon' && offset === undefined) return bone
    const head = offset === undefined ? bone.head : add(bone.head, offset)
    const tail = bone.group === 'weapon' ? add(head, scale(quarterWeaponDirection, length(sub(bone.tail, bone.head))))
      : add(bone.tail, sub(head, bone.head))
    offsets.set(bone.name, sub(tail, bone.tail))
    return { ...bone, head, tail }
  })
}

export interface QuarterCharacterGeometry {
  canvas: Point
  bounds: [left: number, top: number, width: number, height: number]
  feet: Point[]
  tileSize: number
}

type QuarterBone = ReturnType<typeof posedBones>[number] & { pivot: Point; end: Point }

function hasAssemblyBodyPose(skeleton: Skeleton): boolean {
  const assembly = applyPosePreset(skeleton, 'assembly')
  if (!assembly.ok) return false
  // Turning the weapon alone leaves the character in the assembly stance.
  const bodyPose = (pose: Skeleton['pose']) => Object.fromEntries(skeleton.bones
    .filter(({ name, group }) => group !== 'weapon' && pose[name] !== undefined)
    .map(({ name }) => [name, pose[name]]))
  return samePose(bodyPose(skeleton.pose), bodyPose(assembly.value.pose))
}

/** Shape the guide in screen space. Keep the posed skeleton and its ground contacts for the rig. */
function poseQuarterBiped(bones: QuarterBone[], gap: number, assembly: boolean): QuarterBone[] | null {
  const byName = new Map(bones.map((bone) => [bone.name, bone]))
  const chest = bones.find((bone) => bone.group === 'torso' && bone.side === 'center' && bone.radius > 0)
  const head = bones.find((bone) => bone.group === 'head' && bone.radius > 0)
  const nearLeg = bones.filter((bone) => bone.side === 'near' && (bone.group === 'leg' || bone.group === 'foot'))
  const shoulders = bones.filter((bone) => bone.group === 'arm' && byName.get(bone.parent ?? '')?.group === 'torso')
  if (!chest || !head || !nearLeg.length || !shoulders.length) return null

  const chestRadius = chest.radius * 1.6
  const headRadius = head.radius * 1.4
  const toe = Math.max(...nearLeg.flatMap(({ pivot, end }) => [pivot[1], end[1]]))
  const projectedLeg = toe - nearLeg[0].pivot[1]
  const visibleLeg = toe - chest.pivot[1] - chestRadius
  // Shorten the visible leg relative to its own projected span, keeping the floor contacts fixed.
  const drop = Math.max(0, visibleLeg - 0.76 * projectedLeg)
  const hip = Math.max(1, nearLeg[0].head[1] - gap)
  const lower = ([x, y]: Point, height: number): Point => [x, Math.round(y + drop * Math.min(1, Math.max(0, (height - gap) / hip)))]
  const adjusted = bones.map((bone) => ({
    ...bone,
    pivot: lower(bone.pivot, bone.head[1]), end: lower(bone.end, bone.tail[1]),
    radius: bone === head ? headRadius : bone === chest ? chestRadius : bone.radius
  }))
  if (!assembly) return adjusted

  const adjustedByName = new Map(adjusted.map((bone) => [bone.name, bone]))
  const trunk = adjustedByName.get(chest.name)!
  const chestX = (trunk.pivot[0] + trunk.end[0]) / 2
  const gripY = (trunk.pivot[1] + trunk.end[1]) / 2 + chestRadius * 0.55
  const gripX = chestX + chestRadius * 0.23
  const point = (x: number, y: number): Point => [Math.round(x), Math.round(y)]
  const offsets = new Map<string, Point>()
  for (const shoulder of shoulders) {
    const arm = adjustedByName.get(shoulder.name)!
    const near = arm.side === 'near'
    const sign = near ? -1 : 1
    const shoulderX = chestX + sign * Math.max(Math.abs(arm.pivot[0] - chestX), chestRadius * 0.92)
    const shoulderY = trunk.end[1] + chestRadius * (near ? 0.52 : 0.08)
    const elbow = point(shoulderX - sign * chestRadius * 0.25, gripY + chestRadius * (near ? 0.23 : -0.23))
    const hand = point(gripX + chestRadius * (near ? 0.05 : 0.45), gripY + chestRadius * (near ? 0 : 0.2))
    const forearm = bones.find((bone) => bone.group === 'arm' && bone.connected && bone.parent === arm.name)
    arm.pivot = point(shoulderX, shoulderY)
    arm.radius = Math.max(arm.radius, chestRadius * 0.36)
    arm.end = forearm ? elbow : hand
    const last = forearm ? adjustedByName.get(forearm.name)! : arm
    if (forearm) {
      last.pivot = elbow
      last.radius = Math.max(last.radius, chestRadius * 0.3)
      last.end = hand
    }
    const oldEnd = lower((forearm ?? shoulder).end, (forearm ?? shoulder).tail[1])
    offsets.set(last.name, [hand[0] - oldEnd[0], hand[1] - oldEnd[1]])
  }
  for (const bone of adjusted) {
    const offset = offsets.get(bone.parent ?? '')
    if (!offset) continue
    const oldEnd = bone.end
    const length = Math.hypot(oldEnd[0] - bone.pivot[0], oldEnd[1] - bone.pivot[1])
    bone.pivot = [bone.pivot[0] + offset[0], bone.pivot[1] + offset[1]]
    if (bone.group === 'weapon') {
      const reach = Math.max(length, chestRadius * 2.6)
      bone.end = point(bone.pivot[0] + reach, bone.pivot[1] + reach * 0.5)
    } else {
      bone.end = [oldEnd[0] + offset[0], oldEnd[1] + offset[1]]
    }
    offsets.set(bone.name, [bone.end[0] - oldEnd[0], bone.end[1] - oldEnd[1]])
  }
  return adjusted
}

interface QuarterUpperFace {
  center: Point
  radius: number
  crown: boolean
  shoulder: boolean
}

function quarterUpperFaces(bones: QuarterBone[], biped: boolean, shapedBiped: boolean): Map<string, QuarterUpperFace> {
  const byName = new Map(bones.map((bone) => [bone.name, bone]))
  const faces = new Map<string, QuarterUpperFace>()
  const crownRadius = shapedBiped ? bones.find(({ group, radius }) => group === 'head' && radius > 0)?.radius : undefined
  const shoulderLimit = (crownRadius ?? Infinity) * 0.78
  for (const { name, group, radius, pivot, end, parent: parentName } of bones) {
    if (radius <= 0) continue
    const parent = byName.get(parentName ?? '')
    const shoulder = (group === 'arm' || (!biped && group === 'leg')) && parent?.group === 'torso'
    const crown = group === 'head'
    const back = !biped && group === 'torso'
    if (!crown && !shoulder && !back) continue
    const [x, y] = crown ? inset(pivot, end, radius)[1]
      : back ? [(pivot[0] + end[0]) / 2, (pivot[1] + end[1]) / 2] : pivot
    // A template's zero-radius shoulder connector runs from the chest to the arm.
    const chest = shoulder && parent.radius === 0 ? byName.get(parent.parent ?? '') : parent
    const shoulderRadius = (chest?.radius ?? 0) * 0.65
    const capRadius = biped && shoulder
      ? Math.min(shoulderLimit, Math.max(radius, shapedBiped ? Math.min(shoulderRadius, radius * 1.75) : shoulderRadius))
      : radius
    const center: Point = biped && shoulder && chest
      ? [x + Math.sign(x - chest.end[0]) * capRadius * 0.4, y]
      : [x, y - capRadius * 0.43]
    faces.set(name, { center, radius: capRadius, crown, shoulder })
  }
  return faces
}

/** The reference, scale and contact coordinates share the same logical pixel canvas. */
export function quarterCharacterReference(skeleton: Skeleton, side: SideSkeleton, tileSize: number, facing: 'se' | 'ne' = 'se') {
  const limbless = isLimblessSkeleton(skeleton, true)
  const biped = skeleton.body === 'biped'
  const posed = posedBones(skeleton)
  const bodyBones = posed.filter((bone) => bone.group !== 'weapon')
  const grounding = bodyBones.length > 0 ? bodyBones : posed
  const gap = groundGap(grounding)
  const project = ([x, y, z]: Vec3): Point => [(x - z) / Math.SQRT2, (x + z) / Math.SQRT2 * groundDepth - (y - gap) * verticalScale]
  const parents = new Set(grounding.filter((bone) => bone.group === 'leg' || bone.group === 'foot').map((bone) => bone.parent))
  const feet = grounding.filter((bone) => bone.group === 'foot' || (bone.group === 'leg' && !parents.has(bone.name)))
  const groundedFeet = feet.map((bone) => bone.tail[1] <= bone.head[1] ? bone.tail : bone.head).filter((point) => point[1] <= gap + 0.5)
  const contacts = (groundedFeet.length ? feet : grounding).flatMap((bone) => [bone.head, bone.tail])
    .filter((point) => point[1] <= gap + 0.5)
  const xs = contacts.map(([x]) => x)
  const zs = contacts.map(([, , z]) => z)
  const spanX = Math.max(...xs) - Math.min(...xs)
  const spanZ = Math.max(...zs) - Math.min(...zs)
  const center = project([(Math.min(...xs) + Math.max(...xs)) / 2, gap, (Math.min(...zs) + Math.max(...zs)) / 2])
  const groundCenter: Point = [Math.round(center[0]), Math.round(center[1])]
  const contactReach = Math.max(...contacts.map((contact) => {
    const [x, y] = project(contact)
    return Math.abs(x - groundCenter[0]) + 2 * Math.abs(y - groundCenter[1])
  }))
  const radius = limbless ? posed.reduce((largest, bone) => Math.max(largest, bone.radius), 1) : 1
  // The floor guide keeps the game's 2:1 tiles. Size it to contain the steeper projection of the contacts.
  const required = limbless ? 2 * radius * Math.hypot(1, 2 * groundDepth) + 4
    : Math.max((Math.max(spanX, spanZ) + 6) * Math.SQRT2, 2 * (contactReach + 3))
  const count = Math.ceil(required / tileSize)
  const half = count * tileSize / 2
  const rise = half / 2
  const referenceBones = facing === 'se' ? aimQuarterWeapons(posed) : posed.map(bone => {
    const [x, , z] = scale(add(bone.head, bone.tail), 0.5)
    const depth = (x + z) / Math.SQRT2
    return { ...bone, side: depth > 0.5 ? 'near' as const : depth < -0.5 ? 'far' as const : 'center' as const }
  })
  const projectedPixel = (point: Vec3): Point => {
    const [x, y] = project(point)
    return [Math.round(x), Math.round(y)]
  }
  const projected = referenceBones.map((bone) => ({ ...bone, pivot: projectedPixel(bone.head), end: projectedPixel(bone.tail) }))
  const shapedBiped = biped && facing === 'se' ? poseQuarterBiped(projected, gap, hasAssemblyBodyPose(skeleton)) : null
  const projectedBones = shapedBiped ?? projected
  const faces = limbless || facing === 'ne' ? new Map<string, QuarterUpperFace>() : quarterUpperFaces(projectedBones, biped, shapedBiped !== null)
  const extents = shapedBiped
    ? shapedBiped.flatMap(({ pivot, end, radius }) => [{ point: pivot, radius }, { point: end, radius }])
    : referenceBones.flatMap((bone) => [bone.head, bone.tail].map((point) => ({ point: project(point), radius: bone.radius })))
  for (const { center: [x, y], radius, crown, shoulder } of faces.values()) {
    if (!crown && !shoulder) continue
    extents.push({ point: [Math.ceil(x - radius), Math.ceil(y - radius * groundDepth)], radius: 0 },
      { point: [Math.floor(x + radius), Math.floor(y + radius * groundDepth)], radius: 0 })
  }
  const left = Math.floor(Math.min(groundCenter[0] - half, ...extents.map(({ point, radius }) => point[0] - radius))) - 4
  const right = Math.ceil(Math.max(groundCenter[0] + half, ...extents.map(({ point, radius }) => point[0] + radius))) + 4
  const volumeTop = limbless ? groundCenter[1] - side.height * verticalScale - radius * groundDepth : Infinity
  const top = Math.floor(Math.min(volumeTop, groundCenter[1] - rise, ...extents.map(({ point, radius }) => point[1] - radius))) - 4
  const bottom = Math.ceil(Math.max(groundCenter[1] + rise, ...extents.map(({ point, radius }) => point[1] + radius))) + 4
  const { put, figure } = surface(right - left + 1, bottom - top + 1)
  const local = ([x, y]: Point): Point => [x - left, y - top]
  const pixel = (point: Vec3): Point => local(projectedPixel(point))
  const [cx, cy] = [groundCenter[0] - left, groundCenter[1] - top]
  const vertex = (i: number, j: number): Point => [
    Math.round(cx + (i - j) * tileSize / 2),
    Math.round(cy + (i + j - count) * tileSize / 4)
  ]
  const fill = put('ground_fill')
  const edge = put('ground_edge')
  const floorWidths = new Map<number, number>()
  for (let y = vertex(0, 0)[1]; y <= vertex(count, count)[1]; y++) {
    const limit = y <= cy ? cy - vertex(0, 0)[1] : vertex(count, count)[1] - cy
    const dx = limit === 0 ? half : Math.round(half * (1 - Math.abs(y - cy) / limit))
    floorWidths.set(y, dx)
    for (let x = Math.ceil(cx - dx); x <= cx + dx; x++) fill(x, y)
  }
  if (!limbless) {
    const feetPixels = contacts.map(pixel)
    const rx = Math.max(...feetPixels.map(([x]) => Math.abs(x - cx))) + 4
    const ry = Math.max(...feetPixels.map(([, y]) => Math.abs(y - cy))) + 3
    ellipse([cx, cy], rx, ry, (x, y) => {
      if (Math.abs(x - cx) <= (floorWidths.get(y) ?? -1)) edge(x, y)
    })
    ellipse([cx, cy], rx - 1, ry - 1, (x, y) => {
      if (Math.abs(x - cx) <= (floorWidths.get(y) ?? -1)) fill(x, y)
    })
  }
  for (let i = 0; i <= count; i++) {
    line(vertex(i, 0), vertex(i, count), edge)
    line(vertex(0, i), vertex(count, i), edge)
  }
  if (limbless) {
    bodyVolume([cx, cy], side.height, radius, true, put)
  } else {
    for (const contact of contacts) ellipse(pixel(contact), 2.6, 2.6 * groundDepth, put('contact'))
    drawQuarterBody(projectedBones, faces, local, right - left + 1, biped, shapedBiped !== null, put, facing)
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
  bones: QuarterBone[], faces: Map<string, QuarterUpperFace>, local: (point: Point) => Point,
  width: number, biped: boolean, shapedBiped: boolean, put: ReturnType<typeof surface>['put'], facing: 'se' | 'ne'
): void {
  const depth = ([x, y, z]: Vec3): number => (x + z) / Math.SQRT2 * verticalScale + y * groundDepth
  const farFirst = bones.map((bone) => ({
    ...bone, pivot: local(bone.pivot), end: local(bone.end), depth: (depth(bone.head) + depth(bone.tail)) / 2
  })).sort((a, b) => a.depth - b.depth)
  const owners = new Map<number, (typeof farFirst)[number]>()
  const key = (x: number, y: number) => y * width + x
  const foreground = (bone: (typeof farFirst)[number]): boolean =>
    bone.side === 'near' && (bone.group === 'arm' || bone.group === 'leg' || bone.group === 'foot')
  // Keep the near limbs on the front of the trunk, even when the end of a lowered limb is farther back.
  const drawOrder = facing === 'ne' ? farFirst : [...farFirst.filter((bone) => !foreground(bone)), ...farFirst.filter(foreground)]
  if (shapedBiped) {
    // Chest occludes the top of the thighs. Both arms sit in front of the chest and below the head.
    const layer = { leg: 0, foot: 0, torso: 1, neck: 1, arm: 2, head: 3, tail: 0, weapon: 2, other: 1 }
    drawOrder.sort((a, b) => layer[a.group] - layer[b.group])
  }
  for (const bone of drawOrder) {
    if (bone.radius <= 0) continue
    const head = bone.group === 'head'
    const ends: [Point, Point] = head ? inset(bone.pivot, bone.end, bone.radius) : [bone.pivot, bone.end]
    const contactLimit = bone.group === 'foot' ? Math.max(bone.pivot[1], bone.end[1]) : Infinity
    const chest = facing === 'se' && biped && bone.group === 'torso' && bone.side === 'center'
    const tone = chest || head ? chestFaces(bone.end, bone.pivot, bone.radius, put)
      : put(bone.side === 'far' ? 'flesh_far' : foreground(bone) ? 'flesh_limb' : 'flesh_near')
    capsule(bone.radius, ends, contactLimit, (x, y) => {
      // A broad chest starts at the sloped shoulder plane. A round cap would bulge behind the head.
      if (shapedBiped && chest && y < bone.end[1] + (x - bone.end[0]) / 4 - bone.radius / 3) return
      owners.set(key(x, y), bone)
      tone(x, y)
    })
  }
  const contour = put('flesh_edge')
  for (const [cell, bone] of owners) {
    if (!foreground(bone) && bone.group !== 'head') continue
    const boundary = [-1, 1, -width, width].some((offset) => {
      const neighbor = owners.get(cell + offset)
      return neighbor === undefined ? bone.group === 'head' : neighbor.group !== bone.group || neighbor.side !== bone.side
    })
    if (boundary) contour(cell % width, Math.floor(cell / width))
  }
  const highlight = put('flesh_top')
  const crownLight = put('flesh_limb')
  const crownMid = put('flesh_near')
  const crownShade = put('flesh_side')
  const upperSurfaces = new Set<number>()
  for (const bone of drawOrder) {
    const face = faces.get(bone.name)
    if (face === undefined) continue
    const { center, radius: capRadius, crown, shoulder } = face
    const cap = local(center)
    const capDepth = capRadius * groundDepth
    ellipse(cap, capRadius, capDepth, (hx, hy) => {
      const cell = key(hx, hy)
      const owner = owners.get(cell)
      if (owner !== bone && !((crown || shoulder) && owner === undefined) && !(shoulder && owner?.group === 'torso')) return
      contour(hx, hy)
      owners.set(cell, bone)
      if (!crown || !biped) return
      const x = (hx - cap[0]) / capRadius
      const y = (hy - cap[1]) / capDepth
      if (x * x + y * y > 0.82 && y < 0.25) return
      // Offset the light across the dome and curve a strand toward the front.
      const lightDistance = (x + 0.28) ** 2 + (y + 0.32) ** 2
      const strand = Math.abs(x - 0.12 - 0.65 * y * y) < 0.075 && y > -0.56 && y < 0.7
      const shade = lightDistance > 0.98 ? crownShade
        : lightDistance > 0.61 || strand ? crownMid
        : lightDistance > 0.24 ? crownLight : highlight
      shade(hx, hy)
    })
    ellipse(cap, capRadius * 0.88, capDepth * 0.82, (hx, hy) => {
      const cell = key(hx, hy)
      if (owners.get(cell) !== bone) return
      upperSurfaces.add(cell)
      if (!crown || !biped) highlight(hx, hy)
    })
  }
  for (const bone of drawOrder) {
    if (bone.group === 'weapon') continue
    const shoulderConnector = shapedBiped && bone.radius === 0 && bone.group === 'torso' &&
      drawOrder.some((child) => child.group === 'arm' && child.parent === bone.name)
    const mark = put('bone_near')
    const end = bone.group === 'head' && bone.radius > 0
      ? inset(bone.pivot, bone.end, bone.radius)[1].map(Math.round) as Point
      : bone.end
    line(bone.pivot, end, (x, y) => {
      const cell = key(x, y)
      if (upperSurfaces.has(cell)) return
      const visible = owners.get(cell)
      if ((visible === undefined && bone.radius === 0 && !shoulderConnector) ||
          (visible?.group === bone.group && visible.side === bone.side)) mark(x, y)
    })
  }
  const weapon = put('weapon')
  const drawWeapons = (): void => {
    for (const bone of drawOrder) {
      if (bone.group === 'weapon') line(bone.pivot, bone.end, weapon)
    }
  }
  if (!shapedBiped) drawWeapons()
  const joint = put('joint')
  const armParents = new Set(bones.filter((bone) => bone.group === 'arm' && bone.connected).map((bone) => bone.parent))
  for (const bone of drawOrder) {
    if (bone.radius <= 0) continue
    if (foreground(bone) || owners.get(key(...bone.pivot)) === bone) joint(...bone.pivot)
    if (shapedBiped && bone.group === 'arm' && !armParents.has(bone.name)) joint(...bone.end)
  }
  if (shapedBiped) drawWeapons()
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
