// The 3D screen's stage: turning and zooming the view, taking joints and bones, dragging them (a plane facing the
// camera), the axis handle (정밀 축), arrow keys, and the names beside the picked and hovered bones.
import { Object3D, Plane, Spherical, Vector2, Vector3 } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { worldTurns } from '../../../../shared/maker/projection'
import type { Bone } from '../../../../shared/maker/skeleton3d'
import { IDENTITY, add, quatConj, quatMul, scale, type Vec3 } from '../../../../shared/maker/vec3'
import { stackAt, nextInStack, stackPlace, type StackEntry } from '../jointStack'
import { axisStep, nearestPick, partLabel, type JointHandle, type JointRef } from '../helpers'
import type { GlHub } from './glHub'
import { BONE_REACH, DEG, DRAG_START, JOINT_REACH, UP, type EditProps, type Looks, type ViewId } from './look'
import { createPane } from './pane'

export interface EditStage {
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

export function createEditStage(
  host: HTMLDivElement,
  gl: GlHub,
  props: { current: EditProps },
  looks: { current: Looks },
  onAngles: (yaw: number, pitch: number) => void,
  onFree: () => void
): EditStage {
  /** The joint or bone under the pointer: `bone:end` or a bone name. */
  let hovered: string | null = null
  let grab: Grab | null = null
  let lastKey = ''
  // Made right after the pane (they need its camera and canvas); the pane calls back into them only from start().
  let orbit: OrbitControls
  let transform: TransformControls
  const handle = new Object3D()
  /** The picked and the hovered bone's names beside them (absolute, so nothing around moves). */
  const labels: HTMLSpanElement[] = []

  const pane = createPane(host, gl, props, looks, true, () => orbit, {
    hovered: () => hovered,
    dragging: () => transform.dragging || (grab !== null && grab.plane !== null),
    afterDraw: () => placeHandle(),
    afterRender: () => {
      placeLabels()
      const s = new Spherical().setFromVector3(pane.camera.position.clone().sub(orbit.target))
      onAngles(Math.round(-s.theta / DEG) || 0, Math.round(90 - s.phi / DEG) || 0)
    }
  })
  const { camera, canvas: dom } = pane
  pane.scene.add(handle)

  orbit = new OrbitControls(camera, dom)
  // The wheel zooms towards the pointer, so a foot can be looked at closely without moving the view first.
  orbit.zoomToCursor = true
  transform = new TransformControls(camera, dom)
  transform.setTranslationSnap(1)
  transform.setRotationSnap(Math.PI / 180)
  transform.setSpace('world')
  transform.setSize(0.8)
  pane.scene.add(transform.getHelper())

  for (let i = 0; i < 2; i++) {
    const label = document.createElement('span')
    label.className = 'mk-bone-label'
    label.hidden = true
    host.append(label)
    labels.push(label)
  }

  const hoveredBone = (): string | null => hovered?.split(':')[0] ?? null
  const nameOf = (name: string): string => (partLabel(name) === name ? name : `${partLabel(name)} · ${name}`)
  const middle = (b: Bone): Vector3 => new Vector3(...b.head).add(new Vector3(...b.tail)).multiplyScalar(0.5)
  /** `bone:end`: one joint across draws (the handles are made again on every draw). */
  const keyOf = (h: JointRef): string => `${h.bone}:${h.end}`
  /** The joints drawn on the same spot as `h`, front first (jointStack). */
  const stackOf = (h: JointHandle): StackEntry<JointHandle>[] => {
    const c = pane.toScreen(h.at).at
    const entries = pane.handles().map((x): StackEntry<JointHandle> => {
      const s = pane.toScreen(x.at)
      return { item: x, key: keyOf(x), x: s.at.x, y: s.at.y, depth: s.depth }
    })
    return stackAt(entries, c.x, c.y)
  }

  /** The picked bone's name (with `2/3` when its joint shares the spot with others), and the hovered bone's, or while
   *  뼈 추가 놓기 where the yellow start sits. */
  const placeLabels = (): void => {
    const p = props.current
    const bones = pane.shownBones()
    const picked = bones.find((x) => x.name === p.selected.bone)
    const mine = pane.pickedHandle()
    const place = mine === undefined ? null : stackPlace(stackOf(mine), keyOf(mine))
    const spots: ({ text: string; at: Vector3 } | null)[] = [
      picked === undefined ? null : { text: `${nameOf(picked.name)}${place === null ? '' : ` · ${place}`}`, at: middle(picked) },
      null
    ]
    const aim = pane.place.aim()
    if (p.placing?.from) {
      const from = new Vector3(...p.placing.from.head)
      spots[1] = { text: `${partLabel(p.placing.from.parent)} ${pane.place.attachNote(p.placing.from.parent, from)}`, at: from }
    } else if (p.placing !== null && aim !== null) {
      spots[1] = { text: `${partLabel(aim.bone)} ${pane.place.attachNote(aim.bone, aim.at)}`, at: aim.at }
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

  /** 정밀 축: the handle on the picked joint (구조) or the picked bone's head turned like the bone (자세). Not while dragging. */
  const placeHandle = (): void => {
    if (transform.dragging) return
    const p = props.current
    const b = pane.shownBones().find((x) => x.name === p.selected.bone)
    if (p.readOnly || b === undefined || !looks.current.axes) {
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
    pane.render()
  })
  transform.addEventListener('change', pane.render)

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
    pane.render()
  })

  /** Joints first (screen distance, so a small figure is as easy to take as a big one), then bones. */
  const pick = (at: Vector2): Hit | null => {
    const mine = pane.pickedHandle()
    const joint = nearestPick(
      pane.handles().map((h) => {
        const s = pane.toScreen(h.at)
        return { item: h, distance: s.at.distanceTo(at), depth: s.depth, picked: h === mine, draggable: h.drag !== null }
      }),
      JOINT_REACH
    )
    if (joint !== null) return { handle: joint }
    const bone = pane.boneAt(at, BONE_REACH)
    return bone === null ? null : { bone: bone.b.name }
  }

  /** A click on the picked joint (or, in 자세, on the picked bone's other joint) where others are drawn too: the next one. */
  const clicked = (h: JointHandle): JointRef => {
    const p = props.current
    const mine = pane.pickedHandle()
    const current = (mine !== undefined && keyOf(mine) === keyOf(h)) || (p.mode === 'pose' && h.bone === p.selected.bone)
    return (current ? nextInStack(stackOf(h), keyOf(h)) : null) ?? h
  }

  const hover = (hit: Hit | null): void => {
    const draggable = hit !== null && 'handle' in hit && hit.handle.drag !== null && !props.current.readOnly
    host.style.cursor = hit === null ? '' : draggable ? 'grab' : 'pointer'
    const key = hit === null ? null : 'handle' in hit ? `${hit.handle.bone}:${hit.handle.end}` : hit.bone
    if (key === hovered) return
    hovered = key
    pane.draw()
  }

  // A joint or a bone under the pointer is taken here, before OrbitControls and the axis handle see the press.
  const onDown = (e: PointerEvent): void => {
    if (pane.place.here()) {
      pane.place.down(e)
      return
    }
    host.focus({ preventScroll: true })
    orbit.enabled = true
    if (e.button !== 0) return
    if (transform.object !== undefined && transform.axis !== null) {
      orbit.enabled = false
      return
    }
    const hit = pick(pane.pointer(e))
    if (hit === null) return
    e.stopPropagation()
    host.setPointerCapture(e.pointerId)
    grab = { hit, from: pane.pointer(e), plane: null, start: null }
  }

  const onMove = (e: PointerEvent): void => {
    if (pane.place.here() && grab === null) {
      pane.place.move(pane.pointer(e))
      return
    }
    const at = pane.pointer(e)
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
      grab = { ...grab, plane, start: pane.onPlane(grab.from, plane) }
      host.style.cursor = 'grabbing'
      p.onSelect(h.bone, h.end)
    }
    const now = grab.start === null || grab.plane === null ? null : pane.onPlane(at, grab.plane)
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
    if (pane.place.here()) {
      pane.place.leave()
      return
    }
    if (grab === null) hover(null)
  }
  // Placing presses are not also clicks here; forget them.
  const onClick = (): void => {
    pane.place.takePlaced()
  }
  host.addEventListener('click', onClick)
  host.addEventListener('pointerdown', onDown, { capture: true })
  host.addEventListener('pointermove', onMove)
  host.addEventListener('pointerup', onUp)
  host.addEventListener('pointercancel', onUp)
  host.addEventListener('pointerleave', onLeave)

  const nudge = (right: number, up: number): void => {
    const p = props.current
    const h = pane.pickedHandle()
    if (p.readOnly || h === undefined || h.drag === null) return
    const screen = (v: Vector3): Vec3 => axisStep(v.applyQuaternion(camera.quaternion).toArray())
    const to = add(h.at, add(scale(screen(new Vector3(1, 0, 0)), right), scale(screen(UP.clone()), up)))
    if (h.drag === 'move') p.onMoveJoint(h.bone, h.end, to)
    else p.onAim(h.bone, to, h.drag === 'reach')
    p.onCommit()
  }

  const turn = (yaw: number, pitch: number): void => {
    const s = new Spherical().setFromVector3(camera.position.clone().sub(orbit.target))
    s.theta -= yaw * DEG
    s.phi = Math.min(Math.PI - 0.01, Math.max(0.01, s.phi - pitch * DEG))
    camera.position.copy(orbit.target).add(new Vector3().setFromSpherical(s))
    camera.lookAt(orbit.target)
    orbit.update()
    pane.render()
    // The 3/4 button lets go once the view is turned by hand.
    onFree()
  }

  pane.start()

  return {
    draw: pane.draw,
    look: pane.look,
    fit: pane.fit,
    turn,
    nudge,
    dispose: () => {
      host.removeEventListener('pointerdown', onDown, { capture: true })
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerup', onUp)
      host.removeEventListener('pointercancel', onUp)
      host.removeEventListener('pointerleave', onLeave)
      host.removeEventListener('click', onClick)
      transform.detach()
      transform.dispose()
      orbit.dispose()
      for (const label of labels) label.remove()
      pane.dispose()
    }
  }
}
