// 뼈 추가 by placing (2026-11-22): a click on a bone is the new bone's start, a second click its end. Built from the
// skeleton3d edits as they are, so the side and group come from the parent as addBone gives them; the flesh is given
// (a new limb on a body is thin like the legs there, not as thick as the body).
import { fail, ok, type Result } from '../../../shared/maker/result'
import { addBone, moveJoint, setBoneMeta, type Bone, type Skeleton } from '../../../shared/maker/skeleton3d'
import { length, sub, type Vec3 } from '../../../shared/maker/vec3'

/** A start this close to the parent's end (px) is on it: the new bone is connected there. */
export const ON_END = 1.5

/** A new limb's flesh when it does not go on from another new bone: the legs' usual (middle) value, else 2px. */
export function limbRadius(bones: readonly Bone[]): number {
  const legs = bones
    .filter((b) => b.group === 'leg' && b.radius > 0)
    .map((b) => b.radius)
    .sort((a, b) => a - b)
  return legs.length === 0 ? 2 : legs[Math.floor(legs.length / 2)]
}

/** The point a share t (0–1, clamped) of the way from a to b: where on a bone the pointer is. */
export function pointOnBone(a: Vec3, b: Vec3, t: number): Vec3 {
  const k = Math.min(1, Math.max(0, t))
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

/**
 * A new bone under `parent` from `head` (on the parent) to `tail`: connected when the head is on the parent's end,
 * else hanging from the parent where it starts. {skeleton, name}; one edit, so one 되돌리기 takes it away.
 */
export function placeBone(sk: Skeleton, parent: string, head: Vec3, tail: Vec3, radius?: number): Result<{ skeleton: Skeleton; name: string }> {
  const p = sk.bones.find((b) => b.name === parent)
  if (p === undefined) return fail([{ field: 'parent', message: `‘${parent}’ 뼈가 없습니다.` }])
  if (length(sub(tail, head)) < 1) return fail([{ field: 'tail', message: '끝점을 시작점에서 떨어뜨려 누르세요.' }])
  const added = addBone(sk, parent)
  if (!added.ok) return added
  const made = added.value.bones.find((b) => !sk.bones.some((o) => o.name === b.name))
  if (made === undefined) return fail([{ field: 'parent', message: '새 뼈를 만들지 못했습니다.' }])
  const onEnd = length(sub(head, p.tail)) <= ON_END
  let next: Result<Skeleton> = radius === undefined ? added : setBoneMeta(added.value, made.name, { radius })
  if (next.ok && !onEnd) {
    next = setBoneMeta(next.value, made.name, { connected: false })
    if (next.ok) next = moveJoint(next.value, made.name, 'head', head, false)
  }
  if (next.ok) next = moveJoint(next.value, made.name, 'tail', tail, false)
  return next.ok ? ok({ skeleton: next.value, name: made.name }) : next
}
