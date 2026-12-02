import type { AnimationPose, PosePoint, PoseRig } from '../../shared/animationPose'

export interface PoseHandle { id: string; label: string; kind: 'ik' | 'move' | 'rot'; name: string }

export const add = ([x, y]: PosePoint, [dx, dy]: PosePoint): PosePoint => [x + dx, y + dy]
export const subtract = ([x, y]: PosePoint, [x0, y0]: PosePoint): PosePoint => [x - x0, y - y0]
const scale = ([x, y]: PosePoint, by: number): PosePoint => [x * by, y * by]
const length = ([x, y]: PosePoint): number => Math.hypot(x, y)
export const angle = ([x, y]: PosePoint): number => Math.atan2(-y, x) * 180 / Math.PI
export function rotate([x, y]: PosePoint, degrees: number): PosePoint {
  const r = degrees * Math.PI / 180
  return [x * Math.cos(r) + y * Math.sin(r), -x * Math.sin(r) + y * Math.cos(r)]
}

export function chainLabel(name: string): string {
  const side = name.includes('near') ? '가까운 ' : name.includes('far') ? '먼 ' : ''
  if (/^(arm|hand|wrist)/.test(name)) return `${side}손목`
  if (/^(leg|foot|ankle|fl|hl)/.test(name)) {
    const leg = /^(fl|fore)/.test(name) ? '앞' : /^(hl|hind)/.test(name) ? '뒤' : /^leg(\d+)/.exec(name)?.[1]
    return `${side}${leg ? `${leg} ` : ''}발목`
  }
  return name
}

export function poseHandles(rig: PoseRig): PoseHandle[] {
  const out: PoseHandle[] = Object.keys(rig.chains).map((name) => ({ id: `ik:${name}`, label: chainLabel(name), name, kind: 'ik' }))
  const root = rig.bones.find((bone) => bone.parent === null)
  if (root) out.push({ id: `move:${root.name}`, label: '몸통 이동', kind: 'move', name: root.name })
  const ikBones = new Set(Object.values(rig.chains).flatMap((chain) => chain.bones))
  for (const bone of rig.bones) {
    if (ikBones.has(bone.name)) continue
    const weapon = rig.weapons.find((item) => item.bone === bone.name)
    const label = weapon ? `무기 회전 · ${weapon.slot}`
      : /^(torso|chest|spine|trunk)$/.test(bone.name) ? '상체 회전'
      : bone.name === 'head' ? '머리 회전' : null
    if (label) out.push({ id: `rot:${bone.name}`, label, name: bone.name, kind: 'rot' })
  }
  const labels = new Map<string, number>()
  for (const { label } of out) labels.set(label, (labels.get(label) ?? 0) + 1)
  return out.map((handle) => (labels.get(handle.label) ?? 0) > 1
    ? { ...handle, label: `${handle.label} · ${handle.name}` } : handle)
}

/** Local guide lines use the same two-bone geometry as rig2d.solve. The worker still draws and checks each fixed pose. */
export function solvePoseGuide(rig: PoseRig, pose: AnimationPose) {
  const bones = new Map(rig.bones.map((bone) => [bone.name, bone]))
  const chains = new Map(Object.entries(rig.chains).filter(([name]) => pose.ik?.[name]).map(([name, chain]) => [chain.bones[0], { ...chain, name }]))
  const joints: Record<string, { at: PosePoint; angle: number }> = Object.create(null)
  const forced = new Map<string, number>()
  for (const bone of rig.bones) {
    const parent = bone.parent === null ? null : joints[bone.parent]
    const offset = parent && bone.parent !== null ? subtract(bone.pivot, bones.get(bone.parent)!.pivot) : bone.pivot
    const at = add(parent ? add(parent.at, rotate(offset, parent.angle)) : offset, pose.move?.[bone.name] ?? [0, 0])
    let direction = pose.world?.[bone.name] ?? forced.get(bone.name) ?? ((parent?.angle ?? 0) + (pose.rot?.[bone.name] ?? 0))
    const chain = chains.get(bone.name)
    if (chain) {
      const mid = bones.get(chain.bones[1])!.pivot
      const upper = subtract(mid, bone.pivot)
      const lower = subtract(chain.end, mid)
      const l1 = length(upper), l2 = length(lower)
      const target = subtract(pose.ik![chain.name], at)
      if (l1 > 0 && l2 > 0) {
        const distance = Math.min(l1 + l2 - 1e-6, Math.max(Math.abs(l1 - l2) + 1e-6, length(target)))
        const cos = (l1 * l1 + distance * distance - l2 * l2) / (2 * l1 * distance)
        const turn = angle(target) + (chain.bend ?? 1) * Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI
        const reach = scale(target, distance / Math.max(1e-9, length(target)))
        direction = turn - angle(upper)
        forced.set(chain.bones[1], angle(subtract(reach, rotate([l1, 0], turn))) - angle(lower))
      }
    }
    joints[bone.name] = { at, angle: direction }
  }
  const ends = Object.fromEntries(Object.entries(rig.chains).map(([name, chain]) => {
    const last = chain.bones[1]
    return [name, add(joints[last].at, rotate(subtract(chain.end, bones.get(last)!.pivot), joints[last].angle))]
  }))
  return { joints, ends }
}

const tenth = (value: number) => Math.round(value * 10) / 10
const grid = ([x, y]: PosePoint): PosePoint => [tenth(x), tenth(y)]

export function shiftPose(pose: AnimationPose, handle: PoseHandle, at: PosePoint, cursor: PosePoint, next: PosePoint,
  planted?: Record<string, PosePoint>): AnimationPose {
  const delta = subtract(next, cursor)
  const { kind, name } = handle
  if (kind === 'ik') return { ...pose, ik: { ...pose.ik, [name]: grid(add(at, delta)) } }
  if (kind === 'move') {
    if (delta[0] === 0 && delta[1] === 0) return pose
    const move = grid(add(pose.move?.[name] ?? [0, 0], delta))
    const moved = subtract(move, pose.move?.[name] ?? [0, 0])
    const ik = (pose.ik || planted) && {
      ...Object.fromEntries(Object.entries(pose.ik ?? {}).map(([key, point]) => [key, grid(add(point, moved))])),
      ...planted
    }
    return { ...pose, move: { ...pose.move, [name]: move }, ...(ik ? { ik } : {}) }
  }
  const channel = pose.world?.[name] === undefined ? 'rot' : 'world'
  const turn = angle(subtract(next, at)) - angle(subtract(cursor, at))
  const degrees = (pose[channel]?.[name] ?? 0) + turn
  return { ...pose, [channel]: { ...pose[channel], [name]: tenth(((degrees % 360 + 540) % 360) - 180) } }
}

export function movePoseToGround(rig: PoseRig, pose: AnimationPose, dy: number): AnimationPose {
  const shift = ([x, y]: PosePoint): PosePoint => [x, y + dy]
  const roots = rig.bones.filter((bone) => bone.parent === null)
    .map(({ name }) => [name, shift(pose.move?.[name] ?? [0, 0])])
  const ik = pose.ik && Object.fromEntries(Object.entries(pose.ik).map(([name, at]) => [name, shift(at)]))
  return { ...pose, move: { ...pose.move, ...Object.fromEntries(roots) }, ...(ik ? { ik } : {}) }
}
