// The skeleton as meshes: flesh capsules, bone sticks, joint balls and 뼈 추가 놓기's yellow marks. Meshes are kept
// and moved on every draw (WP-3.1): a hover or a drag step makes no new meshes, and a capsule is made again only when
// its bone's thickness or length changed.
import { CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, SphereGeometry, Vector3, type Material } from 'three'
import type { Bone } from '../../../../shared/maker/skeleton3d'
import { lighten } from '../boneColours'
import { fleshSegments, type JointHandle } from '../helpers'
import { ADD_AT, BONE_R, FLESH_OPACITY, FLESH_PICKED_OPACITY, HOVER_LIGHTEN, JOINT_R, PICKED_R, SIDE_COLOURS, UP, tint } from './look'

export interface FigureState {
  bones: readonly Bone[]
  handles: readonly JointHandle[]
  /** The joint a drag or an arrow key moves for the pick. */
  mine: JointHandle | undefined
  selectedBone: string
  colours: ReadonlyMap<string, number>
  flesh: boolean
  /** The bone drawn lighter: the hovered one, or while placing the one the start would go on. */
  hot: string | null
  /** The joint under the pointer: `bone:end`. */
  hovered: string | null
  /** 뼈 추가 놓기: the start dot, and (after the start) the pointer the new bone reaches to. */
  start: Vector3 | null
  cursor: Vector3 | null
}

export interface Figure {
  root: Group
  draw: (s: FigureState) => void
  dispose: () => void
}

/** Meshes of one kind, taken in order on each draw; the ones left over are hidden. */
function pool(group: Group, make: () => Mesh) {
  let used = 0
  return {
    take: (): Mesh => {
      if (used === group.children.length) group.add(make())
      const mesh = group.children[used++] as Mesh
      mesh.visible = true
      return mesh
    },
    finish: (): void => {
      for (let i = used; i < group.children.length; i++) group.children[i].visible = false
      used = 0
    }
  }
}

export function createFigure(): Figure {
  const root = new Group()
  const fleshGroup = new Group()
  const boneGroup = new Group()
  const jointGroup = new Group()
  const placeGroup = new Group()
  root.add(fleshGroup, boneGroup, jointGroup, placeGroup)

  const boneGeometry = new CylinderGeometry(1, 1, 1, 10)
  const jointGeometry = new SphereGeometry(1, 16, 12)
  /** Capsules by `radius:length`: kept while some bone still has that shape. */
  let capsules = new Map<string, CapsuleGeometry>()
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
  const anyMaterial = (): Material => material(0)

  const fleshes = pool(fleshGroup, () => new Mesh(undefined, anyMaterial()))
  const sticks = pool(boneGroup, () => new Mesh(boneGeometry, anyMaterial()))
  const balls = pool(jointGroup, () => new Mesh(jointGeometry, anyMaterial()))
  const marks = pool(placeGroup, () => new Mesh(jointGeometry, anyMaterial()))

  /** A stick from `from` along `dir`, `r` thick. */
  const stick = (mesh: Mesh, from: Vector3, dir: Vector3, r: number): void => {
    mesh.position.copy(from).addScaledVector(dir, 0.5)
    mesh.quaternion.setFromUnitVectors(UP, dir.clone().normalize())
    mesh.scale.set(r, dir.length(), r)
  }

  const draw = (s: FigureState): void => {
    const kept = new Map<string, CapsuleGeometry>()
    if (s.flesh) {
      for (const { bone: b, from, to } of fleshSegments(s.bones)) {
        const start = new Vector3(...from)
        const dir = new Vector3(...to).sub(start)
        const len = dir.length()
        const key = `${b.radius}:${len}`
        const geometry = kept.get(key) ?? capsules.get(key) ?? new CapsuleGeometry(b.radius, len, 4, 16)
        kept.set(key, geometry)
        const own = s.colours.get(b.name) ?? SIDE_COLOURS[b.side]
        const mesh = fleshes.take()
        mesh.geometry = geometry
        mesh.material = fleshMaterial(s.hot === b.name ? lighten(own, HOVER_LIGHTEN) : own, b.name === s.selectedBone)
        mesh.position.copy(start).addScaledVector(dir, 0.5)
        if (dir.lengthSq() > 0) mesh.quaternion.setFromUnitVectors(UP, dir.normalize())
        else mesh.quaternion.identity()
      }
    }
    for (const [key, g] of capsules) if (!kept.has(key)) g.dispose()
    capsules = kept

    // A weapon bone and its tail are blue; the hand it hangs on (its head) keeps the arm's colour.
    const weapons = new Set(s.bones.filter((b) => b.group === 'weapon').map((b) => b.name))
    for (const b of s.bones) {
      const picked = b.name === s.selectedBone
      const own = s.colours.get(b.name)
      const colour = own === undefined || picked ? tint(weapons.has(b.name), picked, b.side) : s.hot === b.name ? lighten(own, HOVER_LIGHTEN) : own
      const mesh = sticks.take()
      mesh.material = material(colour)
      const from = new Vector3(...b.head)
      stick(mesh, from, new Vector3(...b.tail).sub(from), picked ? BONE_R * 1.6 : BONE_R)
    }
    for (const h of s.handles) {
      const picked = h === s.mine
      const over = s.hovered === `${h.bone}:${h.end}`
      const mesh = balls.take()
      mesh.material = material(tint(h.end === 'tail' && weapons.has(h.bone), picked, h.side))
      mesh.position.set(...h.at)
      // A joint that only picks is smaller; the one under the pointer grows.
      mesh.scale.setScalar((picked ? PICKED_R : JOINT_R) * (h.drag === null ? 0.7 : 1) * (over ? 1.5 : 1))
    }
    const dot = (at: Vector3): void => {
      const mesh = marks.take()
      mesh.geometry = jointGeometry
      mesh.material = material(ADD_AT)
      mesh.position.copy(at)
      mesh.quaternion.identity()
      mesh.scale.setScalar(PICKED_R * 1.2)
    }
    if (s.start !== null) dot(s.start)
    if (s.cursor !== null) {
      const from = s.start ?? s.cursor
      const dir = s.cursor.clone().sub(from)
      if (dir.lengthSq() > 0) {
        const mesh = marks.take()
        mesh.geometry = boneGeometry
        mesh.material = material(ADD_AT)
        stick(mesh, from, dir, BONE_R * 1.6)
      }
      dot(s.cursor)
    }
    fleshes.finish()
    sticks.finish()
    balls.finish()
    marks.finish()
  }

  return {
    root,
    draw,
    dispose: () => {
      boneGeometry.dispose()
      jointGeometry.dispose()
      for (const g of capsules.values()) g.dispose()
      for (const m of materials.values()) m.dispose()
      for (const m of fleshMaterials.values()) m.dispose()
    }
  }
}
