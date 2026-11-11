// 3D 화면 (architecture §3-8): the only file that imports three. It owns no skeleton: it draws the one it gets and
// reports drags as domain requests (onMoveJoint / onAim / onRotate), then onCommit when the pointer lets go.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  AmbientLight,
  ArrowHelper,
  CapsuleGeometry,
  CylinderGeometry,
  DirectionalLight,
  GridHelper,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  OrthographicCamera,
  Plane,
  Raycaster,
  Scene,
  SphereGeometry,
  Spherical,
  Vector2,
  Vector3,
  WebGLRenderer
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { posedBones, worldTurns } from '../../../shared/maker/projection'
import type { BoneEnd, BoneSide, Skeleton } from '../../../shared/maker/skeleton3d'
import { IDENTITY, add, quatConj, quatMul, scale, type Quat, type Vec3 } from '../../../shared/maker/vec3'
import { Button, Icon } from '../../ui'
import { axisStep, fleshSegments, jointHandles, nearestPick, type EditMode, type JointHandle, type JointRef } from './helpers'

export type { EditMode, JointRef } from './helpers'

/** A 2D preview beside the 3D screen: one side, looked at straight on, editing nothing. */
export type PreviewView = 'front' | 'side' | 'back'

interface ViewportProps {
  /** Left out = the 3D screen (starts at 3/4, edits, turns). */
  preview?: PreviewView
  /** A preview's note after its name (옆 · image_gen). */
  caption?: string
  /** 살 보기 and 정밀 축, shared by the 3D screen and the previews. */
  flesh: boolean
  axes: boolean
  skeleton: Skeleton
  mode: EditMode
  selected: JointRef
  readOnly: boolean
  /** An edit is being dragged somewhere (any pane, a slider): no pane refits until it is let go. */
  drafting: boolean
  onSelect: (bone: string, end: BoneEnd) => void
  /** 구조, while dragging a joint (or on an arrow key), on every whole-pixel step. */
  onMoveJoint: (bone: string, end: BoneEnd, to: Vec3) => void
  /** 자세, while dragging a bone's end: the bone turns to point at `to`; reach = a hand or ankle takes its two-bone limb along. */
  onAim: (bone: string, to: Vec3, reach: boolean) => void
  /** 자세 with 정밀 축, on every whole-degree step: the bone's own turn (on top of its parent's). */
  onRotate: (bone: string, q: Quat) => void
  onCommit: () => void
}

type ViewId = 'side' | 'front' | 'back' | 'top' | 'tq' | 'free'

/** Where the camera looks from; the top view leans a hair towards +z so +x stays right and the near side down. */
const VIEWS: { id: ViewId; label: string; from: Vec3 | null }[] = [
  { id: 'side', label: '옆', from: [0, 0, 1] },
  { id: 'front', label: '앞', from: [1, 0, 0] },
  { id: 'back', label: '뒤', from: [-1, 0, 0] },
  { id: 'top', label: '위', from: [0, 1, 0.001] },
  { id: 'tq', label: '3/4', from: [0.57, 0.34, 0.82] },
  { id: 'free', label: '자유', from: null }
]
/** The 3D screen's view buttons (뒤 is only a preview). */
const VIEW_BUTTONS: ViewId[] = ['side', 'front', 'top', 'tq', 'free']

/** styles.css tokens: midnight stage; pearl near, fog center, ash far, light blue weapons, white for the picked bone (pale blue for a weapon). */
const STAGE = 0x0b0f15
const SIDE_COLOURS: Record<BoneSide, number> = { near: 0xd4d4d5, center: 0xa3a3a3, far: 0x737373 }
const WEAPON = 0x6aa8ff
const PICKED = 0xffffff
const WEAPON_PICKED = 0xcfe3ff
/** A weapon stays blue when picked (the note says so); everything else turns white. */
const tint = (weapon: boolean, lit: boolean, side: BoneSide): number => (weapon ? (lit ? WEAPON_PICKED : WEAPON) : lit ? PICKED : SIDE_COLOURS[side])
/** Flesh: see-through, so the bones inside stay visible; the picked bone's a little stronger. */
const FLESH_OPACITY = 0.22
const FLESH_PICKED_OPACITY = 0.34
/** Sizes in target pixels. */
const BONE_R = 0.45
const JOINT_R = 1.1
const PICKED_R = 1.6
const DISTANCE = 1000
/** Screen px: how near the pointer must be to take a joint or a bone, and how far it moves before a press is a drag. */
const JOINT_REACH = 14
const BONE_REACH = 7
const DRAG_START = 3

const DEG = Math.PI / 180
const UP = new Vector3(0, 1, 0)

/** 자유 보기 돌리기: [aria-label, icon, yaw°, pitch°]. */
const NUDGES = [
  ['왼쪽으로 돌리기', 'chevronLeft', -15, 0],
  ['오른쪽으로 돌리기', 'chevronRight', 15, 0],
  ['위에서 보기 쪽으로', 'chevronUp', 0, 15],
  ['아래에서 보기 쪽으로', 'chevronDown', 0, -15]
] as const

/** Arrow key → [right, up] in screen steps. */
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

/** What the viewport shows besides the skeleton: the view, the flesh, the axis handle. */
interface Looks {
  view: ViewId
  flesh: boolean
  axes: boolean
}

interface Stage {
  draw: () => void
  look: (view: ViewId) => void
  /** Turns the camera around the target: yaw and pitch in degrees (side view = 0, 0; 3/4 ≈ −35, 20). */
  turn: (yaw: number, pitch: number) => void
  /** Arrow keys: the picked joint (구조) or the picked bone's end (자세) one pixel along the screen axes. */
  nudge: (right: number, up: number) => void
  dispose: () => void
}

type Hit = { handle: JointHandle } | { bone: string }

interface Grab {
  hit: Hit
  from: Vector2
  /** Set once the pointer moved far enough: the plane through the joint facing the camera, and where the drag started on it. */
  plane: Plane | null
  start: Vector3 | null
}

/** Distance from p to the segment a–b (screen px). */
function segmentDistance(p: Vector2, a: Vector2, b: Vector2): number {
  const d = b.clone().sub(a)
  const len2 = d.lengthSq()
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / len2))
  return p.distanceTo(a.clone().addScaledVector(d, t))
}

function createStage(
  host: HTMLDivElement,
  props: { current: ViewportProps },
  looks: { current: Looks },
  onAngles: (yaw: number, pitch: number) => void,
  onFree: () => void
): Stage {
  const renderer = new WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(window.devicePixelRatio || 1)
  renderer.setClearColor(STAGE)
  host.append(renderer.domElement)
  const dom = renderer.domElement

  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, DISTANCE * 2)
  // Flesh is lit from the viewer's upper left, so its roundness reads in the 3/4 view.
  const sun = new DirectionalLight(0xffffff, 1.6)
  sun.position.set(-0.5, 1, 1)
  camera.add(sun)
  // Ground at y = 0, a line every 8px over the biggest canvas.
  const grid = new GridHelper(256, 32, 0x2b313a, 0x1a1f27)
  const ahead = new ArrowHelper(new Vector3(1, 0, 0), new Vector3(0, 0, 0), 24, 0x525252, 4, 3)
  const figure = new Object3D()
  const handle = new Object3D()
  scene.add(new AmbientLight(0xffffff, 1.2), camera, grid, ahead, figure, handle)

  // A preview only looks: its controls get no element, so they take no pointer or touch (the page scrolls over it).
  const still = props.current.preview !== undefined
  const orbit = new OrbitControls(camera, still ? null : dom)
  orbit.enabled = !still
  const transform = new TransformControls(camera, still ? null : dom)
  transform.setTranslationSnap(1)
  transform.setRotationSnap(Math.PI / 180)
  transform.setSpace('world')
  transform.setSize(0.8)
  scene.add(transform.getHelper())

  const boneGeometry = new CylinderGeometry(1, 1, 1, 10)
  const jointGeometry = new SphereGeometry(1, 16, 12)
  let fleshGeometries: CapsuleGeometry[] = []
  const materials = new Map<number, MeshBasicMaterial>()
  const material = (colour: number): MeshBasicMaterial => {
    const known = materials.get(colour)
    if (known !== undefined) return known
    const made = new MeshBasicMaterial({ color: colour })
    materials.set(colour, made)
    return made
  }
  const fleshMaterials = new Map<string, MeshLambertMaterial>()
  const fleshMaterial = (side: BoneSide, picked: boolean): MeshLambertMaterial => {
    const key = `${side}-${picked}`
    const known = fleshMaterials.get(key)
    if (known !== undefined) return known
    const made = new MeshLambertMaterial({
      color: SIDE_COLOURS[side],
      transparent: true,
      opacity: picked ? FLESH_PICKED_OPACITY : FLESH_OPACITY,
      depthWrite: false
    })
    fleshMaterials.set(key, made)
    return made
  }

  let handles: JointHandle[] = []
  /** The joint or bone under the pointer: `bone:end` or a bone name. */
  let hovered: string | null = null
  let grab: Grab | null = null
  let lastKey = ''

  const render = (): void => {
    renderer.render(scene, camera)
    const s = new Spherical().setFromVector3(camera.position.clone().sub(orbit.target))
    onAngles(Math.round(-s.theta / DEG) || 0, Math.round(90 - s.phi / DEG) || 0)
  }
  let center = new Vector3()
  let radius = 0

  const frame = (): void => {
    const aspect = host.clientWidth / Math.max(1, host.clientHeight)
    const half = radius * 1.15
    camera.left = -half * Math.max(1, aspect)
    camera.right = half * Math.max(1, aspect)
    camera.top = half * Math.max(1, 1 / aspect)
    camera.bottom = -half * Math.max(1, 1 / aspect)
    camera.updateProjectionMatrix()
  }

  const shownBones = () => {
    const p = props.current
    return p.mode === 'pose' ? posedBones(p.skeleton) : p.skeleton.bones
  }

  /** Middle of the bones with their flesh, and the ball around them. */
  const measure = (): { mid: Vector3; size: number } => {
    const bones = shownBones()
    const lo = [0, 1, 2].map((i) => Math.min(...bones.flatMap((b) => [b.head[i] - b.radius, b.tail[i] - b.radius])))
    const hi = [0, 1, 2].map((i) => Math.max(...bones.flatMap((b) => [b.head[i] + b.radius, b.tail[i] + b.radius])))
    const mid = new Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)
    const far = bones.flatMap((b) => [b.head, b.tail].map((v) => mid.distanceTo(new Vector3(...v)) + b.radius))
    return { mid, size: Math.max(16, ...far) }
  }

  /** A preset view from its direction at zoom 1; 자유 keeps the direction and zoom it was turned to, around the new middle. */
  const look = (view: ViewId): void => {
    const turned = camera.position.clone().sub(orbit.target).normalize()
    const { mid, size } = measure()
    center = mid
    radius = size
    orbit.target.copy(center)
    const from = VIEWS.find((v) => v.id === view)?.from ?? null
    camera.position.copy(center).addScaledVector(from === null ? turned : new Vector3(...from).normalize(), DISTANCE)
    if (from !== null) camera.zoom = 1
    camera.lookAt(center)
    frame()
    orbit.update()
    render()
  }

  /** The joint a drag or an arrow key moves for the pick: the picked joint (구조), the picked bone's end (자세). */
  const pickedHandle = (): JointHandle | undefined => {
    const p = props.current
    const end = p.mode === 'pose' ? 'tail' : p.selected.end
    const b = shownBones().find((x) => x.name === p.selected.bone)
    if (b === undefined) return undefined
    const at = b[end]
    // A tail a connected child's head stands for is that head.
    const same = (h: JointHandle): boolean => h.drag !== null && h.at.every((v, i) => Math.abs(v - at[i]) < 0.01)
    return handles.find((h) => h.bone === b.name && h.end === end) ?? handles.find(same)
  }

  /** 정밀 축: the handle on the picked joint (구조) or the picked bone's head turned like the bone (자세). Not while dragging. */
  const placeHandle = (): void => {
    if (transform.dragging) return
    const p = props.current
    const b = shownBones().find((x) => x.name === p.selected.bone)
    if (p.readOnly || still || b === undefined || !looks.current.axes) {
      transform.detach()
      return
    }
    if (p.mode === 'build') {
      handle.position.set(...(p.selected.end === 'head' ? b.head : b.tail))
      handle.quaternion.identity()
      transform.setMode('translate')
    } else {
      handle.position.set(...b.head)
      handle.quaternion.set(...(worldTurns(p.skeleton).get(b.name) ?? IDENTITY))
      transform.setMode('rotate')
    }
    transform.attach(handle)
  }

  const draw = (): void => {
    const p = props.current
    const bones = shownBones()
    handles = jointHandles(bones, p.mode)
    figure.clear()
    for (const g of fleshGeometries) g.dispose()
    fleshGeometries = []
    const mine = pickedHandle()

    if (looks.current.flesh) {
      for (const { bone: b, from, to } of fleshSegments(bones)) {
        const start = new Vector3(...from)
        const dir = new Vector3(...to).sub(start)
        const geometry = new CapsuleGeometry(b.radius, dir.length(), 4, 16)
        fleshGeometries.push(geometry)
        const mesh = new Mesh(geometry, fleshMaterial(b.side, b.name === p.selected.bone))
        mesh.position.copy(start).addScaledVector(dir, 0.5)
        if (dir.lengthSq() > 0) mesh.quaternion.setFromUnitVectors(UP, dir.normalize())
        figure.add(mesh)
      }
    }
    // A weapon bone and its tail are blue; the hand it hangs on (its head) keeps the arm's colour.
    const weapons = new Set(bones.filter((b) => b.group === 'weapon').map((b) => b.name))
    for (const b of bones) {
      const picked = b.name === p.selected.bone
      const from = new Vector3(...b.head)
      const dir = new Vector3(...b.tail).sub(from)
      const mesh = new Mesh(boneGeometry, material(tint(weapons.has(b.name), picked || hovered === b.name, b.side)))
      mesh.position.copy(from).addScaledVector(dir, 0.5)
      mesh.quaternion.setFromUnitVectors(UP, dir.clone().normalize())
      mesh.scale.set(picked ? BONE_R * 1.6 : BONE_R, dir.length(), picked ? BONE_R * 1.6 : BONE_R)
      figure.add(mesh)
    }
    for (const h of handles) {
      const picked = h === mine
      const over = hovered === `${h.bone}:${h.end}`
      const mesh = new Mesh(jointGeometry, material(tint(h.end === 'tail' && weapons.has(h.bone), picked, h.side)))
      mesh.position.set(...h.at)
      // A joint that only picks is smaller; the one under the pointer grows.
      mesh.scale.setScalar((picked ? PICKED_R : JOINT_R) * (h.drag === null ? 0.7 : 1) * (over ? 1.5 : 1))
      figure.add(mesh)
    }
    placeHandle()
    // Refit when the skeleton grew, shrank or moved a lot (키), not on every small edit or while dragging in any pane.
    const { mid, size } = measure()
    const off = radius === 0 || size / radius > 1.1 || size / radius < 0.9 || mid.distanceTo(center) > radius * 0.15
    const dragging = transform.dragging || (grab !== null && grab.plane !== null) || props.current.drafting
    if (off && !dragging) {
      look(looks.current.view)
      return
    }
    render()
  }

  transform.addEventListener('objectChange', () => {
    const p = props.current
    if (transform.mode === 'translate') {
      const to: Vec3 = [handle.position.x, handle.position.y, handle.position.z]
      const key = to.join()
      if (key === lastKey) return
      lastKey = key
      p.onMoveJoint(p.selected.bone, p.selected.end, to)
      return
    }
    const b = p.skeleton.bones.find((x) => x.name === p.selected.bone)
    if (b === undefined) return
    const parent = b.parent === null ? IDENTITY : (worldTurns(p.skeleton).get(b.parent) ?? IDENTITY)
    const q = handle.quaternion
    const own = quatMul(quatConj(parent), [q.x, q.y, q.z, q.w])
    const key = own.map((v) => v.toFixed(5)).join()
    if (key === lastKey) return
    lastKey = key
    p.onRotate(b.name, own)
  })
  transform.addEventListener('dragging-changed', () => {
    orbit.enabled = !transform.dragging
    if (transform.dragging) return
    lastKey = ''
    props.current.onCommit()
    placeHandle()
    render()
  })
  transform.addEventListener('change', render)

  // Dragging empty space turns the view: a preset view becomes 자유 once the direction changes (panning and zoom keep it).
  let turnedFrom: Vector3 | null = null
  orbit.addEventListener('start', () => {
    turnedFrom = camera.position.clone().sub(orbit.target).normalize()
  })
  orbit.addEventListener('end', () => {
    turnedFrom = null
  })
  orbit.addEventListener('change', () => {
    const now = camera.position.clone().sub(orbit.target).normalize()
    if (turnedFrom !== null && looks.current.view !== 'free' && now.angleTo(turnedFrom) > 0.01) onFree()
    render()
  })

  const pointer = (e: PointerEvent): Vector2 => {
    const rect = host.getBoundingClientRect()
    return new Vector2(e.clientX - rect.left, e.clientY - rect.top)
  }
  const toScreen = (v: Vec3): { at: Vector2; depth: number } => {
    const p = new Vector3(...v).project(camera)
    return { at: new Vector2(((p.x + 1) / 2) * host.clientWidth, ((1 - p.y) / 2) * host.clientHeight), depth: p.z }
  }

  /** Joints first (screen distance, so a small figure is as easy to take as a big one), then bones. */
  const pick = (at: Vector2): Hit | null => {
    const mine = pickedHandle()
    const joint = nearestPick(
      handles.map((h) => {
        const s = toScreen(h.at)
        return { item: h, distance: s.at.distanceTo(at), depth: s.depth, picked: h === mine, draggable: h.drag !== null }
      }),
      JOINT_REACH
    )
    if (joint !== null) return { handle: joint }
    let best: { bone: string; distance: number } | null = null
    for (const b of shownBones()) {
      const distance = segmentDistance(at, toScreen(b.head).at, toScreen(b.tail).at)
      if (distance <= BONE_REACH && (best === null || distance < best.distance)) best = { bone: b.name, distance }
    }
    return best === null ? null : { bone: best.bone }
  }

  const raycaster = new Raycaster()
  const onPlane = (at: Vector2, plane: Plane): Vector3 | null => {
    raycaster.setFromCamera(new Vector2((at.x / host.clientWidth) * 2 - 1, -(at.y / host.clientHeight) * 2 + 1), camera)
    return raycaster.ray.intersectPlane(plane, new Vector3())
  }

  const hover = (hit: Hit | null): void => {
    const draggable = hit !== null && 'handle' in hit && hit.handle.drag !== null && !props.current.readOnly
    host.style.cursor = hit === null ? '' : draggable ? 'grab' : 'pointer'
    const key = hit === null ? null : 'handle' in hit ? `${hit.handle.bone}:${hit.handle.end}` : hit.bone
    if (key === hovered) return
    hovered = key
    draw()
  }

  // A joint or a bone under the pointer is taken here, before OrbitControls and the axis handle see the press.
  const onDown = (e: PointerEvent): void => {
    if (still) return
    host.focus({ preventScroll: true })
    orbit.enabled = true
    if (e.button !== 0) return
    if (transform.object !== undefined && transform.axis !== null) {
      orbit.enabled = false
      return
    }
    const hit = pick(pointer(e))
    if (hit === null) return
    e.stopPropagation()
    host.setPointerCapture(e.pointerId)
    grab = { hit, from: pointer(e), plane: null, start: null }
  }

  const onMove = (e: PointerEvent): void => {
    if (still) return
    const at = pointer(e)
    if (grab === null) {
      if (e.buttons === 0) hover(pick(at))
      return
    }
    const p = props.current
    const h = 'handle' in grab.hit ? grab.hit.handle : null
    if (h === null || h.drag === null || p.readOnly) return
    if (grab.plane === null) {
      if (at.distanceTo(grab.from) < DRAG_START) return
      const plane = new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()), new Vector3(...h.at))
      grab = { ...grab, plane, start: onPlane(grab.from, plane) }
      host.style.cursor = 'grabbing'
      p.onSelect(h.bone, h.end)
    }
    const now = grab.start === null || grab.plane === null ? null : onPlane(at, grab.plane)
    if (now === null || grab.start === null) return
    const d = now.sub(grab.start)
    const to: Vec3 = [h.at[0] + Math.round(d.x), h.at[1] + Math.round(d.y), h.at[2] + Math.round(d.z)]
    // Shift on a hand or an ankle turns only its own bone.
    const reach = h.drag === 'reach' && !e.shiftKey
    const key = `${to.join()}|${reach}`
    if (key === lastKey) return
    lastKey = key
    if (h.drag === 'move') p.onMoveJoint(h.bone, h.end, to)
    else p.onAim(h.bone, to, reach)
  }

  const onUp = (e: PointerEvent): void => {
    if (grab === null) return
    const done = grab
    grab = null
    lastKey = ''
    if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId)
    host.style.cursor = ''
    if (done.plane !== null) {
      props.current.onCommit()
      return
    }
    const ref = 'handle' in done.hit ? done.hit.handle : { bone: done.hit.bone, end: 'head' as const }
    props.current.onSelect(ref.bone, ref.end)
  }
  const onLeave = (): void => {
    if (grab === null) hover(null)
  }
  host.addEventListener('pointerdown', onDown, { capture: true })
  host.addEventListener('pointermove', onMove)
  host.addEventListener('pointerup', onUp)
  host.addEventListener('pointercancel', onUp)
  host.addEventListener('pointerleave', onLeave)

  const nudge = (right: number, up: number): void => {
    const p = props.current
    const h = pickedHandle()
    if (p.readOnly || h === undefined || h.drag === null) return
    const screen = (v: Vector3): Vec3 => axisStep(v.applyQuaternion(camera.quaternion).toArray())
    const to = add(h.at, add(scale(screen(new Vector3(1, 0, 0)), right), scale(screen(UP.clone()), up)))
    if (h.drag === 'move') p.onMoveJoint(h.bone, h.end, to)
    else p.onAim(h.bone, to, h.drag === 'reach')
    p.onCommit()
  }

  const resize = (): void => {
    if (host.clientWidth === 0 || host.clientHeight === 0) return
    renderer.setSize(host.clientWidth, host.clientHeight)
    frame()
    render()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()

  const turn = (yaw: number, pitch: number): void => {
    const s = new Spherical().setFromVector3(camera.position.clone().sub(orbit.target))
    s.theta -= yaw * DEG
    s.phi = Math.min(Math.PI - 0.01, Math.max(0.01, s.phi - pitch * DEG))
    camera.position.copy(orbit.target).add(new Vector3().setFromSpherical(s))
    camera.lookAt(orbit.target)
    orbit.update()
    render()
    // The 3/4 button lets go once the view is turned by hand.
    onFree()
  }

  return {
    draw,
    look,
    turn,
    nudge,
    dispose: () => {
      observer.disconnect()
      host.removeEventListener('pointerdown', onDown, { capture: true })
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerup', onUp)
      host.removeEventListener('pointercancel', onUp)
      host.removeEventListener('pointerleave', onLeave)
      transform.detach()
      // A preview's controls never connected to an element (their dispose would remove listeners from null).
      if (still) transform.getHelper().dispose()
      else {
        transform.dispose()
        orbit.dispose()
      }
      ahead.dispose()
      grid.geometry.dispose()
      for (const m of Array.isArray(grid.material) ? grid.material : [grid.material]) m.dispose()
      boneGeometry.dispose()
      jointGeometry.dispose()
      for (const g of fleshGeometries) g.dispose()
      for (const m of materials.values()) m.dispose()
      for (const m of fleshMaterials.values()) m.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      dom.remove()
    }
  }
}

export function SkeletonViewport(props: ViewportProps) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const stage = useRef<Stage | null>(null)
  const [view, setView] = useState<ViewId>(props.preview ?? 'tq')
  const looks = useRef<Looks>({ view, flesh: props.flesh, axes: props.axes })
  looks.current = { view, flesh: props.flesh, axes: props.axes }
  const [failed, setFailed] = useState(false)
  const [angles, setAngles] = useState<[number, number]>([0, 0])

  useEffect(() => {
    if (host.current === null) return
    const onAngles = (yaw: number, pitch: number): void => setAngles((a) => (a[0] === yaw && a[1] === pitch ? a : [yaw, pitch]))
    try {
      stage.current = createStage(host.current, latest, looks, onAngles, () => setView('free'))
    } catch {
      // No WebGL: the bone list, the number fields and the side view still edit everything.
      setFailed(true)
      return
    }
    return () => {
      stage.current?.dispose()
      stage.current = null
    }
  }, [])

  useEffect(() => {
    stage.current?.draw()
  }, [props.skeleton, props.mode, props.selected, props.readOnly, props.flesh, props.axes, props.drafting])

  useEffect(() => {
    // Turning by hand already left the view where it is.
    if (view !== 'free') stage.current?.look(view)
  }, [view])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const arrow = ARROWS[e.key]
    if (arrow === undefined) return
    e.preventDefault()
    stage.current?.nudge(arrow[0], arrow[1])
  }

  const viewLabel = VIEWS.find((v) => v.id === view)?.label ?? ''

  if (props.preview !== undefined) {
    return (
      <div className="mk-viewport">
        <div ref={host} role="img" aria-label={`${viewLabel}에서 본 미리보기${props.caption ? `, ${props.caption}` : ''}`} className="mk-viewport-gl mk-preview-gl" />
        {failed && <p className="mk-viewport-failed">미리보기를 열 수 없습니다</p>}
        <span className="mk-pane-label">
          {viewLabel}
          {props.caption && <span className="caption"> · {props.caption}</span>}
        </span>
      </div>
    )
  }

  return (
    <div className="mk-viewport">
      <div
        ref={host}
        role="application"
        tabIndex={0}
        aria-label={`3D 뼈대, ${viewLabel} 보기. 고른 뼈 ${props.selected.bone}. 화살표 키로 1px씩 옮깁니다.`}
        className="mk-viewport-gl"
        onKeyDown={onKeyDown}
      />
      {failed && <p className="mk-viewport-failed">3D 화면을 열 수 없습니다</p>}
      {!failed && (
        <>
          <div role="group" aria-label="보는 방향" className="mk-segments mk-views mk-compact">
            {VIEW_BUTTONS.map((id) => (
              <Button key={id} variant="segment" pressed={view === id} onClick={() => setView(id)}>
                {VIEWS.find((v) => v.id === id)?.label}
              </Button>
            ))}
          </div>
          <div role="group" aria-label="자유 보기 돌리기" className="mk-nudges mk-view-side mk-compact">
            {NUDGES.map(([label, icon, yaw, pitch]) => (
              <Button key={label} variant="icon" aria-label={label} onClick={() => stage.current?.turn(yaw, pitch)}>
                <Icon name={icon} size={16} />
              </Button>
            ))}
          </div>
          <span className="mk-view-chip mono">
            {viewLabel} · 돌림 {angles[0]}° · 기울임 {angles[1]}°
          </span>
        </>
      )}
    </div>
  )
}
