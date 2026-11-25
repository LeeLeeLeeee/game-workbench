// Skeleton edits the editor's panes share.
import { aimBone, reachTo, resetPose, rotateBone, type Skeleton } from '../../../../shared/maker/skeleton3d'
import type { Result } from '../../../../shared/maker/result'
import type { Quat, Vec3 } from '../../../../shared/maker/vec3'
import { partLabel } from '../helpers'

/** A turn in 자세 (null = none); the feet stay on the ground (the domain re-grounds every pose edit). */
export const turned = (sk: Skeleton, name: string, q: Quat | null): Result<Skeleton> => (q === null ? resetPose(sk, name) : rotateBone(sk, name, q))

/** A drag in 자세: the bone points at `to`, or (reach) its limb reaches there. */
export const aimed = (sk: Skeleton, name: string, to: Vec3, reach: boolean): Result<Skeleton> => (reach ? reachTo(sk, name, to) : aimBone(sk, name, to))

/** A bone's Korean name and its own name (먼 1번 다리 위 · leg1_far_up); a name partLabel does not know stays as it is. */
export const named = (name: string): string => (partLabel(name) === name ? name : `${partLabel(name)} · ${name}`)

export const round1 = (x: number): number => Math.round(x * 10) / 10

/** A finished edit: kept (history + save) with its message and step group, or its problems shown; whether it was kept. */
export type Apply = (result: Result<Skeleton>, message?: string | null, group?: string | null) => boolean
