import SECONDS from './strideDefaults.json'

// The app's half of stride.gd: which cut a walking or jumping body shows, and how a hero reaches its speed.
// Tests of both read tests/fixtures/stride-cases.json.

export { SECONDS as STRIDE_SECONDS }

const list = (value: unknown, count: number): unknown[] | undefined => Array.isArray(value) && value.length === count ? value : undefined

/** How far the body goes while each cut is on show, in px of the picture; undefined when unusable. */
export function readStrides(value: unknown, count: number): number[] | undefined {
  const strides = list(value, count)
  return strides?.every((length): length is number => typeof length === 'number' && Number.isFinite(length) && length >= 1) ? strides : undefined
}

/** Which cuts of a jump stand on the floor; undefined when unusable or when none leaves it. */
export function readGrounded(value: unknown, count: number): boolean[] | undefined {
  const grounded = list(value, count)
  return grounded?.every((on): on is boolean => typeof on === 'boolean') && grounded.includes(false) ? grounded : undefined
}

/** Height above the ground in body heights, measured on each cut before projection. */
export function readLifts(value: unknown, count: number): number[] | undefined {
  const lifts = list(value, count)
  return lifts?.every((n): n is number => typeof n === 'number' && n >= 0 && n <= 1) ? lifts : undefined
}

export const strideTotal = (strides: readonly number[]): number => strides.reduce((sum, length) => sum + length, 0)

/** The speed at which the legs turn as fast as they were drawn, in px of the picture a second. */
export const fittingSpeed = (strides: readonly number[], ms: readonly number[]): number => strideTotal(strides) / strideTotal(ms) * 1000

export function walkCut(strides: readonly number[], distance: number): number {
  const round = strideTotal(strides)
  let left = ((distance % round) + round) % round
  for (const [cut, length] of strides.entries()) {
    left -= length
    if (left < 0) return cut
  }
  return strides.length - 1
}

/** The cut a walk is on, counted on from its first: one round of six cuts on, 6. */
export const walkPlace = (strides: readonly number[], distance: number): number =>
  Math.floor(distance / strideTotal(strides)) * strides.length + walkCut(strides, distance)

/** `fall`: the speed downwards. `leap`: the speed a jump leaves the floor with. */
export function airCut(grounded: readonly boolean[], fall: number, leap: number): number {
  const air = grounded.flatMap((on, cut) => on ? [] : [cut])
  return air[Math.max(0, Math.min(air.length - 1, Math.floor((fall + leap) / (2 * leap) * air.length)))]
}

/** The velocity on the floor after `ms`. One that turns back stops first. */
export function spedUp(velocity: number, wanted: number, speed: number, ms: number): number {
  const stops = wanted === 0 || velocity * wanted < 0
  const goal = stops ? 0 : wanted, step = speed / (stops ? SECONDS.stop : SECONDS.start) * ms / 1000
  return Math.abs(goal - velocity) <= step ? goal : velocity + Math.sign(goal - velocity) * step
}
