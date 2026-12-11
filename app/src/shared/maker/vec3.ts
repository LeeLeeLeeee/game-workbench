// Small 3D maths for the skeleton (architecture §2-1, §3-5): tuples and pure functions, no three.js.

/** Target pixels. Origin = the ground under the pelvis, +x forward (right in the side view), +y up, +z towards the viewer. */
export type Vec3 = [number, number, number]
/** Rotation [x, y, z, w], length 1. */
export type Quat = [number, number, number, number]

export const IDENTITY: Quat = [0, 0, 0, 1]

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const length = (v: Vec3): number => Math.hypot(v[0], v[1], v[2])

/** Rounds .5 up; the epsilon keeps a 2.5 that floating point computed as 2.4999… at 3. */
export const roundHalfUp = (x: number): number => Math.floor(x + 0.5 + 1e-9)

/** −0 → 0, so the same edit always writes the same JSON. */
const tidy = (x: number, places: number): number => {
  const r = Math.round(x * places) / places
  return r === 0 ? 0 : r
}

/** Coordinates are kept to 2 decimals (architecture §1-4). */
export const round2 = (v: Vec3): Vec3 => [tidy(v[0], 100), tidy(v[1], 100), tidy(v[2], 100)]

/** Rotation by `deg` degrees around `axis` (right-handed: counter-clockwise looking down the axis). */
export function quatFromAxisAngle(axis: Vec3, deg: number): Quat {
  const n = length(axis)
  const half = (deg * Math.PI) / 360
  const s = Math.sin(half) / n
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(half)]
}

/** a · b: turn by b, then by a. */
export function quatMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz
  ]
}

/** The opposite turn of a length-1 rotation. */
export const quatConj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

export function quatNormalize(q: Quat): Quat {
  const n = Math.hypot(...q)
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q
  // v + 2w(u × v) + 2u × (u × v), u = (x, y, z)
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)]
}

/** Length 1, w ≥ 0 (q and −q are the same turn), 6 decimals. */
export function roundQuat(q: Quat): Quat {
  const n = quatNormalize(q)
  const sign = n[3] < 0 ? -1 : 1
  return [tidy(n[0] * sign, 1e6), tidy(n[1] * sign, 1e6), tidy(n[2] * sign, 1e6), tidy(n[3] * sign, 1e6)]
}
