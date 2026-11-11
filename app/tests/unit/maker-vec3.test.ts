// Vectors and rotations for the 3D skeleton (architecture §3-5, §6-1).
import { describe, expect, it } from 'vitest'
import {
  cross,
  eulerDegFromQuat,
  normalize,
  quatBetween,
  quatFromAxisAngle,
  quatFromEulerDeg,
  quatMul,
  rotate,
  round2,
  roundHalfUp,
  roundQuat,
  type Vec3
} from '../../src/shared/maker/vec3'

const close = (v: Vec3): Vec3 => round2(v)

describe('rotate', () => {
  it('turns 90° around each axis counter-clockwise', () => {
    expect(close(rotate(quatFromAxisAngle([0, 0, 1], 90), [1, 0, 0]))).toEqual([0, 1, 0])
    expect(close(rotate(quatFromAxisAngle([1, 0, 0], 90), [0, 1, 0]))).toEqual([0, 0, 1])
    expect(close(rotate(quatFromAxisAngle([0, 1, 0], 90), [0, 0, 1]))).toEqual([1, 0, 0])
  })

  it('swings a hanging limb forward with + around z', () => {
    expect(close(rotate(quatFromAxisAngle([0, 0, 1], 30), [0, -10, 0]))).toEqual([5, -8.66, 0])
  })
})

describe('quatMul', () => {
  it('is turning by b, then by a', () => {
    const a = quatFromAxisAngle([0, 0, 1], 90)
    const b = quatFromAxisAngle([1, 0, 0], 90)
    const v: Vec3 = [0, 1, 0]
    expect(close(rotate(quatMul(a, b), v))).toEqual(close(rotate(a, rotate(b, v))))
    expect(close(rotate(quatMul(a, b), v))).toEqual([0, 0, 1])
  })
})

describe('cross / normalize', () => {
  it('follows the right hand and keeps the direction', () => {
    expect(cross([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1])
    expect(close(normalize([3, 0, 4]))).toEqual([0.6, 0, 0.8])
  })
})

describe('quatBetween', () => {
  it('turns one direction onto another the short way', () => {
    expect(close(rotate(quatBetween([0, -10, 0], [5, 0, 0]), [0, -1, 0]))).toEqual([1, 0, 0])
    expect(close(rotate(quatBetween([1, 2, 3], [-2, 0, 1]), normalize([1, 2, 3])))).toEqual(close(normalize([-2, 0, 1])))
    // The same direction: no turn.
    expect(roundQuat(quatBetween([0, 1, 0], [0, 4, 0]))).toEqual([0, 0, 0, 1])
  })

  it('turns opposite directions about z in the side view, else across them', () => {
    expect(roundQuat(quatBetween([1, 0, 0], [-1, 0, 0]))).toEqual([0, 0, 1, 0])
    expect(close(rotate(quatBetween([0, 0, 1], [0, 0, -1]), [0, 0, 1]))).toEqual([0, 0, -1])
    expect(close(rotate(quatBetween([0, 1, 1], [0, -1, -1]), [0, 1, 1]))).toEqual([0, -1, -1])
  })
})

describe('quatFromEulerDeg', () => {
  it('applies x, then y, then z', () => {
    const q = quatFromEulerDeg([90, 0, 90])
    // x 90° takes +y to +z; z 90° leaves +z alone.
    expect(close(rotate(q, [0, 1, 0]))).toEqual([0, 0, 1])
    // x 90° leaves +x alone; z 90° takes +x to +y.
    expect(close(rotate(q, [1, 0, 0]))).toEqual([0, 1, 0])
  })
})

describe('rounding', () => {
  it('rounds .5 up, also below zero', () => {
    expect([roundHalfUp(2.5), roundHalfUp(-2.5), roundHalfUp(2.4999999999), roundHalfUp(-0.4)]).toEqual([3, -2, 3, 0])
  })

  it('keeps 2 decimals and never writes −0', () => {
    expect(round2([1.234, -0.001, 2.004])).toEqual([1.23, 0, 2])
    expect(Object.is(round2([-0.001, 0, 0])[0], 0)).toBe(true)
  })

  it('makes a rotation unit length, w ≥ 0, 6 decimals', () => {
    expect(roundQuat([0, 0, 2, -2])).toEqual([0, 0, -0.707107, 0.707107])
    expect(roundQuat([0, 0, 0, -1])).toEqual([0, 0, 0, 1])
  })
})

describe('eulerDegFromQuat', () => {
  const near = (a: Vec3, b: Vec3): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6))

  it('reads back the degrees quatFromEulerDeg was given', () => {
    for (const deg of [[0, 0, 0], [10, 0, 0], [0, -25, 0], [0, 0, 40], [12, -30, 75], [-170, 45, -100]] as Vec3[]) {
      near(eulerDegFromQuat(quatFromEulerDeg(deg)), deg)
    }
  })

  it('gives the same turn at the 90° edge', () => {
    const q = quatFromEulerDeg([20, 90, 10])
    const back = quatFromEulerDeg(eulerDegFromQuat(q))
    for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]) near(rotate(back, v), rotate(q, v))
  })
})
