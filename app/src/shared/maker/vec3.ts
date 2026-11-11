// Small 3D maths for the skeleton (architecture §2-1, §3-5): tuples and pure functions, no three.js.

/** Target pixels. Origin = the ground under the pelvis, +x forward (right in the side view), +y up, +z towards the viewer. */
export type Vec3 = [number, number, number]
/** Rotation [x, y, z, w], length 1. */
export type Quat = [number, number, number, number]

export const IDENTITY: Quat = [0, 0, 0, 1]

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const length = (v: Vec3): number => Math.hypot(v[0], v[1], v[2])
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t))
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const normalize = (v: Vec3): Vec3 => scale(v, 1 / length(v))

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

/** Degrees [x twist, y left-right, z forward-back] → one rotation: x first, then y, then z. */
export function quatFromEulerDeg([x, y, z]: Vec3): Quat {
  return quatMul(quatFromAxisAngle([0, 0, 1], z), quatMul(quatFromAxisAngle([0, 1, 0], y), quatFromAxisAngle([1, 0, 0], x)))
}

/** The inverse of quatFromEulerDeg: degrees [x, y, z], turned x first, then y, then z. */
export function eulerDegFromQuat([x, y, z, w]: Quat): Vec3 {
  const deg = (r: number): number => (r * 180) / Math.PI
  const sinY = Math.min(1, Math.max(-1, -2 * (x * z - y * w)))
  // y at ±90°: x and z turn about the same axis, so all of it goes to z.
  if (Math.abs(sinY) > 1 - 1e-6) {
    const r01 = 2 * (x * y - z * w)
    const r02 = 2 * (x * z + y * w)
    return [0, sinY > 0 ? 90 : -90, deg(sinY > 0 ? -Math.atan2(r01, r02) : Math.atan2(-r01, -r02))]
  }
  return [
    deg(Math.atan2(2 * (y * z + x * w), 1 - 2 * (x * x + y * y))),
    deg(Math.asin(sinY)),
    deg(Math.atan2(2 * (x * y + z * w), 1 - 2 * (y * y + z * z)))
  ]
}

/** The opposite turn of a length-1 rotation. */
export const quatConj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

export function quatNormalize(q: Quat): Quat {
  const n = Math.hypot(...q)
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}

/** The shortest turn taking direction a onto direction b. Opposite directions turn 180° about z when a lies in the side view. */
export function quatBetween(a: Vec3, b: Vec3): Quat {
  const u = normalize(a)
  const v = normalize(b)
  const d = dot(u, v)
  if (d > -1 + 1e-9) {
    const c = cross(u, v)
    return quatNormalize([c[0], c[1], c[2], 1 + d])
  }
  const across = cross(u, [0, 0, 1])
  const axis: Vec3 = Math.abs(u[2]) < 1e-9 ? [0, 0, 1] : length(across) > 1e-9 ? across : [1, 0, 0]
  return quatFromAxisAngle(axis, 180)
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
