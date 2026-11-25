// What the 3D screen and a preview both do: one scene with the figure on the ground, an orthographic camera fitted to
// the skeleton, screen positions for picking, and 뼈 추가 놓기 (the 3D screen and the side preview place bones).
import { AmbientLight, ArrowHelper, DirectionalLight, GridHelper, OrthographicCamera, Plane, Raycaster, Scene, Vector2, Vector3 } from 'three'
import { posedBones } from '../../../../shared/maker/projection'
import type { Bone } from '../../../../shared/maker/skeleton3d'
import type { Vec3 } from '../../../../shared/maker/vec3'
import { ON_END, pointOnBone } from '../placeBone'
import { fleshSegments, jointHandles, type JointHandle } from '../helpers'
import { createFigure } from './figure'
import type { GlHub } from './glHub'
import { BONE_REACH, DISTANCE, presetFrom, type Looks, type PaneProps, type ViewId } from './look'

/** The point the camera turns around, and what moves the camera after it changed (OrbitControls on the 3D screen). */
export interface Aim {
  target: Vector3
  update: () => void
}

/** What only one kind of pane adds to a draw: the joint under the pointer, a drag in progress, the axis handle. */
export interface PaneHooks {
  hovered: () => string | null
  dragging: () => boolean
  afterDraw: () => void
  afterRender: () => void
}

/** Distance from p to the segment a–b (screen px). */
function segmentDistance(p: Vector2, a: Vector2, b: Vector2): number {
  const d = b.clone().sub(a)
  const len2 = d.lengthSq()
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / len2))
  return p.distanceTo(a.clone().addScaledVector(d, t))
}

export type Pane = ReturnType<typeof createPane>

/**
 * A pane on `host`: its 2D canvas shows what `gl` draws. `canPlace`: 뼈 추가 놓기 works here while it is on.
 * Nothing is drawn until `start()` (the caller's own parts are made by then).
 */
export function createPane(
  host: HTMLDivElement,
  gl: GlHub,
  props: { current: PaneProps },
  looks: { current: Looks },
  canPlace: boolean,
  aimAt: () => Aim,
  hooks: PaneHooks
) {
  gl.acquire()
  const canvas = document.createElement('canvas')
  host.append(canvas)

  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, DISTANCE * 2)
  // Flesh is lit from the viewer's upper left, so its roundness reads in the 3/4 view.
  const sun = new DirectionalLight(0xffffff, 1.6)
  sun.position.set(-0.5, 1, 1)
  camera.add(sun)
  // Ground at y = 0, a line every 8px over the biggest canvas.
  const grid = new GridHelper(256, 32, 0x2b313a, 0x1a1f27)
  const ahead = new ArrowHelper(new Vector3(1, 0, 0), new Vector3(0, 0, 0), 24, 0x525252, 4, 3)
  const figure = createFigure()
  scene.add(new AmbientLight(0xffffff, 1.2), camera, grid, ahead, figure.root)

  let handles: JointHandle[] = []
  let center = new Vector3()
  let radius = 0

  const shownBones = (): Bone[] => {
    const p = props.current
    return p.mode === 'pose' ? posedBones(p.skeleton) : p.skeleton.bones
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

  const render = (): void => {
    gl.paint(canvas, host.clientWidth, host.clientHeight, scene, camera)
    hooks.afterRender()
  }

  const frame = (): void => {
    const aspect = host.clientWidth / Math.max(1, host.clientHeight)
    const half = radius * 1.15
    camera.left = -half * Math.max(1, aspect)
    camera.right = half * Math.max(1, aspect)
    camera.top = half * Math.max(1, 1 / aspect)
    camera.bottom = -half * Math.max(1, 1 / aspect)
    camera.updateProjectionMatrix()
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

  /** A preset view's direction around the point looked at: zoom and place stay, so a knee zoomed in on stays there. */
  const look = (view: ViewId): void => {
    const from = presetFrom(view)
    if (from === null) return
    const aim = aimAt()
    camera.position.copy(aim.target).addScaledVector(new Vector3(...from).normalize(), DISTANCE)
    camera.lookAt(aim.target)
    aim.update()
    render()
  }

  /** 전체 보기: the skeleton's middle looked at from the current view (자유: the direction it was turned to), zoom 1. */
  const fit = (): void => {
    const aim = aimAt()
    const turned = camera.position.clone().sub(aim.target).normalize()
    const { mid, size } = measure()
    center = mid
    radius = size
    aim.target.copy(center)
    const from = presetFrom(looks.current.view)
    camera.position.copy(center).addScaledVector(from === null ? turned : new Vector3(...from).normalize(), DISTANCE)
    camera.zoom = 1
    camera.lookAt(center)
    frame()
    aim.update()
    render()
  }
  /** Not zoomed or moved by hand since the last fit: only then does a big skeleton change fit it again. */
  const untouched = (): boolean => camera.zoom === 1 && aimAt().target.distanceTo(center) < 0.01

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

  const raycaster = new Raycaster()
  const onPlane = (at: Vector2, plane: Plane): Vector3 | null => {
    raycaster.setFromCamera(new Vector2((at.x / host.clientWidth) * 2 - 1, -(at.y / host.clientHeight) * 2 + 1), camera)
    return raycaster.ray.intersectPlane(plane, new Vector3())
  }

  // ── 뼈 추가 놓기 ──
  /** In this pane: the bone and point under the pointer before the start, the pointer's point after it. */
  const placeHere = (): boolean => props.current.placing !== null && canPlace
  let aim: { bone: string; at: Vector3 } | null = null
  let cursor: Vector3 | null = null
  /** A left press that placed: its click is not also a preview press. */
  let placed = false

  /** Whether the start is on its bone's end (the new bone is connected there) or part way along it. */
  const attachNote = (bone: string, at: Vector3): string => {
    const b = shownBones().find((x) => x.name === bone)
    return b !== undefined && at.distanceTo(new Vector3(...b.tail)) <= ON_END ? '끝에 붙음' : '중간에 매달림'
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

  const draw = (): void => {
    const p = props.current
    const bones = shownBones()
    handles = jointHandles(bones, p.mode)
    if (p.placing === null) {
      aim = null
      cursor = null
    }
    // While placing, the bone the start would go on is the one lit.
    const hovered = hooks.hovered()
    const hot = p.placing !== null && p.placing.from === null ? (aim?.bone ?? null) : (hovered?.split(':')[0] ?? null)
    figure.draw({
      bones,
      handles,
      mine: pickedHandle(),
      selectedBone: p.selected.bone,
      colours: p.colours,
      flesh: looks.current.flesh,
      hot,
      hovered,
      start: p.placing?.from ? new Vector3(...p.placing.from.head) : (aim?.at ?? null),
      cursor: p.placing?.from ? cursor : null
    })
    hooks.afterDraw()
    // Refit when the skeleton grew, shrank or moved a lot (키), not on every small edit, while dragging in any pane, or
    // once the view was zoomed or moved by hand (전체 보기 fits it then).
    const { mid, size } = measure()
    const off = radius === 0 || size / radius > 1.1 || size / radius < 0.9 || mid.distanceTo(center) > radius * 0.15
    if (off && !hooks.dragging() && !p.drafting && (radius === 0 || untouched())) {
      fit()
      return
    }
    render()
  }

  const placeMove = (at: Vector2): void => {
    host.style.cursor = 'crosshair'
    if (props.current.placing?.from) cursor = placePoint(at)
    else aim = boneUnder(at)
    draw()
  }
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
  const placeLeave = (): void => {
    aim = null
    host.style.cursor = ''
    draw()
  }
  // A right click cancels placing; no menu over the stage then.
  const onMenu = (e: MouseEvent): void => {
    if (placeHere()) e.preventDefault()
  }
  host.addEventListener('contextmenu', onMenu)

  const resize = (): void => {
    if (host.clientWidth === 0 || host.clientHeight === 0) return
    frame()
    render()
  }
  const observer = new ResizeObserver(resize)

  return {
    canvas,
    scene,
    camera,
    handles: () => handles,
    shownBones,
    pickedHandle,
    render,
    look,
    fit,
    draw,
    pointer,
    toScreen,
    boneAt,
    onPlane,
    place: {
      here: placeHere,
      move: placeMove,
      down: placeDown,
      leave: placeLeave,
      /** Before the start: the bone and point under the pointer. */
      aim: () => aim,
      attachNote,
      /** Whether the last press placed (and forgets it). */
      takePlaced: (): boolean => {
        const was = placed
        placed = false
        return was
      }
    },
    /** Starts watching the host's size and draws the first time. */
    start: (): void => {
      observer.observe(host)
      resize()
    },
    dispose: (): void => {
      observer.disconnect()
      host.removeEventListener('contextmenu', onMenu)
      ahead.dispose()
      grid.geometry.dispose()
      for (const m of Array.isArray(grid.material) ? grid.material : [grid.material]) m.dispose()
      figure.dispose()
      canvas.remove()
      gl.release()
    }
  }
}
