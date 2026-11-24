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
import type { Bone, BoneEnd, BoneSide, Skeleton } from '../../../shared/maker/skeleton3d'
import { IDENTITY, add, quatConj, quatMul, scale, type Quat, type Vec3 } from '../../../shared/maker/vec3'
import { Button, Icon } from '../../ui'
import { lighten } from './boneColours'
import { stackAt, nextInStack, stackPlace, type StackEntry } from './jointStack'
import { ON_END, pointOnBone } from './placeBone'
import { axisStep, fleshSegments, jointHandles, nearestPick, partLabel, type EditMode, type JointHandle, type JointRef } from './helpers'

export type { EditMode, JointRef } from './helpers'

/** A 2D preview beside the 3D screen: one side, looked at straight on, editing nothing. */
export type PreviewView = 'front' | 'side' | 'back'

interface ViewportProps {
  /** Left out = the 3D screen (starts at 3/4, edits, turns). */
  preview?: PreviewView
  /** A preview's note after its name (옆 · 그림 AI에 보내는 그림). */
  caption?: string
  /** A preview pressed (not while placing): the 3D screen should look from its side. */
  onPreviewClick?: (view: PreviewView) => void
  /** The 3D screen turns to `view` whenever `n` changes (a preview was pressed); zoom and place stay. */
  lookRequest?: { view: PreviewView; n: number }
  /** 3D screen only: the view it shows, on the first draw and whenever it changes (a button, a preview, turning by hand). */
  onViewChange?: (view: ViewId) => void
  /** 살 보기 and 정밀 축, shared by the 3D screen and the previews. */
  flesh: boolean
  axes: boolean
  skeleton: Skeleton
  /** Flesh and bone colour per bone name (boneColours); a bone left out keeps its side's grey. */
  colours: ReadonlyMap<string, number>
  /**
   * 뼈 추가 놓기 (2026-11-22), in the 3D screen and the side preview: null = off. Without `from` the pointer on a bone
   * shows the start (nearest point on its axis) and a click takes it; with it the new bone follows the pointer (on the
   * plane through the start facing the camera) and a click ends it. A right click cancels.
   */
  placing: { from: { parent: string; head: Vec3 } | null } | null
  onPlaceStart: (parent: string, head: Vec3) => void
  onPlaceEnd: (tail: Vec3) => void
  onPlaceCancel: () => void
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

export type ViewId = 'side' | 'front' | 'back' | 'top' | 'tq' | 'free'

/** Where the camera looks from; the top view leans a hair towards +z so +x stays right and the near side down. */
const VIEWS: { id: ViewId; label: string; from: Vec3 | null }[] = [
  { id: 'side', label: '옆', from: [0, 0, 1] },
  { id: 'front', label: '앞', from: [1, 0, 0] },
  { id: 'back', label: '뒤', from: [-1, 0, 0] },
  { id: 'top', label: '위', from: [0, 1, 0.001] },
  { id: 'tq', label: '비스듬히', from: [0.57, 0.34, 0.82] },
  { id: 'free', label: '자유', from: null }
]
/** The 3D screen's view buttons: they turn the camera only, zoom and place stay (전체 보기 fits again). */
const VIEW_BUTTONS: ViewId[] = ['side', 'front', 'back', 'top', 'tq', 'free']

/** styles.css tokens: midnight stage; pearl near, fog center, ash far, light blue weapons, white for the picked bone (pale blue for a weapon). */
const STAGE = 0x0b0f15
const SIDE_COLOURS: Record<BoneSide, number> = { near: 0xd4d4d5, center: 0xa3a3a3, far: 0x737373 }
const WEAPON = 0x6aa8ff
const PICKED = 0xffffff
const WEAPON_PICKED = 0xcfe3ff
/** A weapon stays blue when picked (the note says so); everything else turns white. */
const tint = (weapon: boolean, lit: boolean, side: BoneSide): number => (weapon ? (lit ? WEAPON_PICKED : WEAPON) : lit ? PICKED : SIDE_COLOURS[side])
/** Flesh: see-through, so the bones inside stay visible; the picked bone's much stronger, a hovered one lighter. */
const FLESH_OPACITY = 0.3
const FLESH_PICKED_OPACITY = 0.6
const HOVER_LIGHTEN = 0.3
/** 뼈 추가 놓기: the start dot and the new bone, yellow. */
const ADD_AT = 0xffd84a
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
  /** Turns the camera to a preset view around where it looks, keeping zoom and place (자유: stays). */
  look: (view: ViewId) => void
  /** 전체 보기: the whole skeleton in the middle at zoom 1, from the current view. */
  fit: () => void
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
  // The wheel zooms towards the pointer, so a foot can be looked at closely without moving the view first.
  orbit.zoomToCursor = true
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
  const fleshMaterial = (colour: number, picked: boolean): MeshLambertMaterial => {
    const key = `${colour}-${picked}`
    const known = fleshMaterials.get(key)
    if (known !== undefined) return known
    const made = new MeshLambertMaterial({
      color: colour,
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
  const hoveredBone = (): string | null => hovered?.split(':')[0] ?? null
  /** 3D screen only: the picked and the hovered bone's names beside them (absolute, so nothing around moves). */
  const labels = still ? [] : [document.createElement('span'), document.createElement('span')]
  for (const label of labels) {
    label.className = 'mk-bone-label'
    label.hidden = true
    host.append(label)
  }
  /** 뼈 추가 놓기 in this pane: the bone and point under the pointer before the start, the pointer's point after it. */
  const placeHere = (): boolean => props.current.placing !== null && (!still || props.current.preview === 'side')
  let aim: { bone: string; at: Vector3 } | null = null
  let cursor: Vector3 | null = null
  let grab: Grab | null = null
  let lastKey = ''

  const nameOf = (name: string): string => (partLabel(name) === name ? name : `${partLabel(name)} · ${name}`)
  const middle = (b: Bone): Vector3 => new Vector3(...b.head).add(new Vector3(...b.tail)).multiplyScalar(0.5)
  /** 뼈 추가 놓기: whether the start is on its bone's end (the new bone is connected there) or part way along it. */
  const attachNote = (bone: string, at: Vector3): string => {
    const b = shownBones().find((x) => x.name === bone)
    return b !== undefined && at.distanceTo(new Vector3(...b.tail)) <= ON_END ? '끝에 붙음' : '중간에 매달림'
  }
  /** The picked bone's name (with `2/3` when its joint shares the spot with others), and the hovered bone's, or while
   *  뼈 추가 놓기 where the yellow start sits. */
  const placeLabels = (): void => {
    if (labels.length === 0) return
    const p = props.current
    const bones = shownBones()
    const picked = bones.find((x) => x.name === p.selected.bone)
    const mine = pickedHandle()
    const place = mine === undefined ? null : stackPlace(stackOf(mine), keyOf(mine))
    const spots: ({ text: string; at: Vector3 } | null)[] = [
      picked === undefined ? null : { text: `${nameOf(picked.name)}${place === null ? '' : ` · ${place}`}`, at: middle(picked) },
      null
    ]
    if (p.placing?.from) {
      const from = new Vector3(...p.placing.from.head)
      spots[1] = { text: `${partLabel(p.placing.from.parent)} ${attachNote(p.placing.from.parent, from)}`, at: from }
    } else if (p.placing !== null && aim !== null) {
      spots[1] = { text: `${partLabel(aim.bone)} ${attachNote(aim.bone, aim.at)}`, at: aim.at }
    } else if (p.placing === null) {
      const over = bones.find((x) => x.name === hoveredBone())
      if (over !== undefined && over.name !== p.selected.bone) spots[1] = { text: nameOf(over.name), at: middle(over) }
    }
    labels.forEach((label, i) => {
      const spot = spots[i]
      if (spot === null) {
        label.hidden = true
        return
      }
      const at = spot.at.clone().project(camera)
      label.hidden = false
      label.dataset.picked = String(i === 0)
      label.textContent = spot.text
      label.style.left = `${Math.round(((at.x + 1) / 2) * host.clientWidth)}px`
      label.style.top = `${Math.round(((1 - at.y) / 2) * host.clientHeight)}px`
    })
  }

  const render = (): void => {
    renderer.render(scene, camera)
    placeLabels()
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

  const presetFrom = (view: ViewId): Vec3 | null => VIEWS.find((v) => v.id === view)?.from ?? null

  /** A preset view's direction around the point looked at: zoom and place stay, so a knee zoomed in on stays there. */
  const look = (view: ViewId): void => {
    const from = presetFrom(view)
    if (from === null) return
    camera.position.copy(orbit.target).addScaledVector(new Vector3(...from).normalize(), DISTANCE)
    camera.lookAt(orbit.target)
    orbit.update()
    render()
  }

  /** 전체 보기: the skeleton's middle looked at from the current view (자유: the direction it was turned to), zoom 1. */
  const fit = (): void => {
    const turned = camera.position.clone().sub(orbit.target).normalize()
    const { mid, size } = measure()
    center = mid
    radius = size
    orbit.target.copy(center)
    const from = presetFrom(looks.current.view)
    camera.position.copy(center).addScaledVector(from === null ? turned : new Vector3(...from).normalize(), DISTANCE)
    camera.zoom = 1
    camera.lookAt(center)
    frame()
    orbit.update()
    render()
  }
  /** Not zoomed or moved by hand since the last fit: only then does a big skeleton change fit it again. */
  const untouched = (): boolean => camera.zoom === 1 && orbit.target.distanceTo(center) < 0.01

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

    if (p.placing === null) {
      aim = null
      cursor = null
    }
    // While placing, the bone the start would go on is the one lit.
    const hot = p.placing !== null && p.placing.from === null ? (aim?.bone ?? null) : hoveredBone()
    if (looks.current.flesh) {
      for (const { bone: b, from, to } of fleshSegments(bones)) {
        const start = new Vector3(...from)
        const dir = new Vector3(...to).sub(start)
        const geometry = new CapsuleGeometry(b.radius, dir.length(), 4, 16)
        fleshGeometries.push(geometry)
        const own = p.colours.get(b.name) ?? SIDE_COLOURS[b.side]
        const mesh = new Mesh(geometry, fleshMaterial(hot === b.name ? lighten(own, HOVER_LIGHTEN) : own, b.name === p.selected.bone))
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
      const own = p.colours.get(b.name)
      const colour = own === undefined || picked ? tint(weapons.has(b.name), picked, b.side) : hot === b.name ? lighten(own, HOVER_LIGHTEN) : own
      const mesh = new Mesh(boneGeometry, material(colour))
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
    const dot = (at: Vector3): void => {
      const mesh = new Mesh(jointGeometry, material(ADD_AT))
      mesh.position.copy(at)
      mesh.scale.setScalar(PICKED_R * 1.2)
      figure.add(mesh)
    }
    const start = p.placing?.from ? new Vector3(...p.placing.from.head) : aim?.at ?? null
    if (start !== null) dot(start)
    if (p.placing?.from && cursor !== null) {
      const dir = cursor.clone().sub(start ?? cursor)
      if (dir.lengthSq() > 0) {
        const mesh = new Mesh(boneGeometry, material(ADD_AT))
        mesh.position.copy(start ?? cursor).addScaledVector(dir, 0.5)
        mesh.quaternion.setFromUnitVectors(UP, dir.clone().normalize())
        mesh.scale.set(BONE_R * 1.6, dir.length(), BONE_R * 1.6)
        figure.add(mesh)
      }
      dot(cursor)
    }
    placeHandle()
    // Refit when the skeleton grew, shrank or moved a lot (키), not on every small edit, while dragging in any pane, or
    // once the view was zoomed or moved by hand (전체 보기 fits it then).
    const { mid, size } = measure()
    const off = radius === 0 || size / radius > 1.1 || size / radius < 0.9 || mid.distanceTo(center) > radius * 0.15
    const dragging = transform.dragging || (grab !== null && grab.plane !== null) || props.current.drafting
    if (off && !dragging && (radius === 0 || untouched())) {
      fit()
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
  /** Screen px per target pixel (the camera is orthographic: the same everywhere on screen). */
  const pxPerUnit = (): number => (host.clientWidth * camera.zoom) / Math.max(1e-6, camera.right - camera.left)

  /**
   * The bone under the pointer: its line within `reach` px, or (살 보기) anywhere on its flesh, so pressing a fat belly
   * takes it (2026-11-22). The bone whose line is nearest wins, so a thin leg drawn over the belly stays pickable.
   * `t`: where along the bone (0 head – 1 tail) the pointer is.
   */
  const boneAt = (at: Vector2, reach: number): { b: Bone; t: number } | null => {
    const bones = shownBones()
    const flesh = looks.current.flesh ? new Map(fleshSegments(bones).map((f) => [f.bone.name, f])) : null
    const px = pxPerUnit()
    let best: { b: Bone; t: number; distance: number } | null = null
    for (const b of bones) {
      const a = toScreen(b.head).at
      const d = toScreen(b.tail).at.sub(a)
      const len2 = d.lengthSq()
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, at.clone().sub(a).dot(d) / len2))
      const distance = at.distanceTo(a.clone().addScaledVector(d, t))
      const f = flesh?.get(b.name)
      const onFlesh = f !== undefined && segmentDistance(at, toScreen(f.from).at, toScreen(f.to).at) <= b.radius * px
      if ((distance <= reach || onFlesh) && (best === null || distance < best.distance)) best = { b, t, distance }
    }
    return best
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
    const bone = boneAt(at, BONE_REACH)
    return bone === null ? null : { bone: bone.b.name }
  }

  /** `bone:end`: one joint across draws (the handles are made again on every draw). */
  const keyOf = (h: JointRef): string => `${h.bone}:${h.end}`
  /** The joints drawn on the same spot as `h`, front first (jointStack). */
  const stackOf = (h: JointHandle): StackEntry<JointHandle>[] => {
    const c = toScreen(h.at).at
    const entries = handles.map((x): StackEntry<JointHandle> => {
      const s = toScreen(x.at)
      return { item: x, key: keyOf(x), x: s.at.x, y: s.at.y, depth: s.depth }
    })
    return stackAt(entries, c.x, c.y)
  }
  /** A click on the picked joint (or, in 자세, on the picked bone's other joint) where others are drawn too: the next one. */
  const clicked = (h: JointHandle): JointRef => {
    const p = props.current
    const mine = pickedHandle()
    const current = (mine !== undefined && keyOf(mine) === keyOf(h)) || (p.mode === 'pose' && h.bone === p.selected.bone)
    return (current ? nextInStack(stackOf(h), keyOf(h)) : null) ?? h
  }

  const raycaster = new Raycaster()
  const onPlane = (at: Vector2, plane: Plane): Vector3 | null => {
    raycaster.setFromCamera(new Vector2((at.x / host.clientWidth) * 2 - 1, -(at.y / host.clientHeight) * 2 + 1), camera)
    return raycaster.ray.intersectPlane(plane, new Vector3())
  }

  /** The bone under the pointer and the nearest point on its axis (as a bone pick, a little wider). */
  const boneUnder = (at: Vector2): { bone: string; at: Vector3 } | null => {
    const hit = boneAt(at, BONE_REACH * 1.5)
    return hit === null ? null : { bone: hit.b.name, at: new Vector3(...pointOnBone(hit.b.head, hit.b.tail, hit.t)) }
  }
  /** After the start: the pointer on the plane through the start facing the camera (the side view: the start's z). */
  const placePoint = (at: Vector2): Vector3 | null => {
    const from = props.current.placing?.from
    if (!from) return null
    const plane = new Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()), new Vector3(...from.head))
    return onPlane(at, plane)
  }
  const placeMove = (at: Vector2): void => {
    host.style.cursor = 'crosshair'
    if (props.current.placing?.from) cursor = placePoint(at)
    else aim = boneUnder(at)
    draw()
  }
  /** A left press that placed: its click is not also a preview press. */
  let placed = false
  const placeDown = (e: PointerEvent): void => {
    e.stopPropagation()
    e.preventDefault()
    placed = e.button === 0
    const p = props.current
    if (e.button === 2) {
      p.onPlaceCancel()
      return
    }
    if (e.button !== 0) return
    const at = pointer(e)
    if (p.placing?.from) {
      const end = placePoint(at)
      if (end !== null) p.onPlaceEnd([Math.round(end.x), Math.round(end.y), Math.round(end.z)])
      return
    }
    const under = boneUnder(at)
    if (under !== null) p.onPlaceStart(under.bone, [under.at.x, under.at.y, under.at.z])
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
    if (placeHere()) {
      placeDown(e)
      return
    }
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
    if (placeHere() && grab === null) {
      placeMove(pointer(e))
      return
    }
    if (still) {
      host.style.cursor = props.current.onPreviewClick ? 'pointer' : ''
      return
    }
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
    const ref = 'handle' in done.hit ? clicked(done.hit.handle) : { bone: done.hit.bone, end: 'head' as const }
    props.current.onSelect(ref.bone, ref.end)
  }
  const onLeave = (): void => {
    if (placeHere()) {
      aim = null
      host.style.cursor = ''
      draw()
      return
    }
    if (grab === null) hover(null)
  }
  // A preview pressed: the 3D screen looks from its side.
  const onClick = (): void => {
    const was = placed
    placed = false
    const p = props.current
    if (!still || was || placeHere() || p.preview === undefined) return
    p.onPreviewClick?.(p.preview)
  }
  host.addEventListener('click', onClick)
  // A right click cancels placing; no menu over the stage then.
  const onMenu = (e: MouseEvent): void => {
    if (placeHere()) e.preventDefault()
  }
  host.addEventListener('contextmenu', onMenu)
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
    fit,
    turn,
    nudge,
    dispose: () => {
      observer.disconnect()
      host.removeEventListener('pointerdown', onDown, { capture: true })
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerup', onUp)
      host.removeEventListener('pointercancel', onUp)
      host.removeEventListener('pointerleave', onLeave)
      host.removeEventListener('contextmenu', onMenu)
      host.removeEventListener('click', onClick)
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
      for (const label of labels) label.remove()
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
  }, [props.skeleton, props.mode, props.selected, props.readOnly, props.flesh, props.axes, props.drafting, props.colours, props.placing])

  useEffect(() => {
    // Turning by hand already left the view where it is.
    if (view !== 'free') stage.current?.look(view)
  }, [view])

  // The view the 3D screen shows, told to the editor (its note says which axis an arrow key moves along).
  useEffect(() => {
    if (props.preview === undefined) latest.current.onViewChange?.(view)
  }, [view])

  // A preview pressed: the 3D screen turns to its side.
  const asked = props.lookRequest
  useEffect(() => {
    if (asked !== undefined && props.preview === undefined) setView(asked.view)
  }, [asked?.n])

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
        <div
          ref={host}
          role="img"
          aria-label={`${viewLabel}에서 본 미리보기${props.caption ? `, ${props.caption}` : ''}`}
          title={props.onPreviewClick ? '누르면 큰 화면을 이 방향으로 돌립니다' : undefined}
          className="mk-viewport-gl mk-preview-gl"
        />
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
        aria-label={`3D 뼈대, ${viewLabel} 보기. 고른 뼈 ${props.selected.bone}. 화살표 키로 1px씩 옮깁니다. 휠은 마우스 쪽으로 확대, 오른쪽 끌기는 화면 옮기기.`}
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
          <div role="group" aria-label="화면 돌리기와 맞추기" className="mk-nudges mk-view-side mk-compact">
            {NUDGES.map(([label, icon, yaw, pitch]) => (
              <Button key={label} variant="icon" aria-label={label} onClick={() => stage.current?.turn(yaw, pitch)}>
                <Icon name={icon} size={16} />
              </Button>
            ))}
            <Button variant="segment" onClick={() => stage.current?.fit()}>
              전체 보기
            </Button>
          </div>
          <span className="mk-view-chip mono">
            {viewLabel} · 돌림 {angles[0]}° · 기울임 {angles[1]}°
          </span>
        </>
      )}
    </div>
  )
}
