import { expect, it } from 'vitest'
import { weaponTipTrack } from '../../src/shared/tipTrack'
import type { MotionHand, WeaponPoseSet } from '../../src/shared/weapon'

it('tracks four poses from the frame feet and keeps time across frames without a weapon', () => {
  const poseSet: WeaponPoseSet = {
    version: 1, sheet: 'pick.poses.png', madeFor: 'hero',
    poses: {
      held: { cell: 0, angle: -30, grip: [2, 3], tip: [6, 5] },
      raised: { cell: 1, angle: 110, grip: [2, 7], tip: [1, 1] },
      swing_a: { cell: 2, angle: 20, grip: [3, 4], tip: [9, 2] },
      swing_b: { cell: 3, angle: -70, grip: [2, 3], tip: [3, 10] }
    }
  }
  const hand: MotionHand = { version: 1, source: 'marked', frames: [
    null,
    { at: [3, 5], pose: 'held', layer: 'front' },
    { at: [4, 4], pose: 'raised', layer: 'back' },
    null,
    { at: [5, 3], pose: 'swing_a', layer: 'front' },
    { at: [3, 6], pose: 'swing_b', layer: 'front' }
  ] }
  const sheet = { frameWidth: 7, frameHeight: 8 }
  const durations = [40, 50, 60, 70, 80, 90]
  const points = [
    { x: 3.5, y: -1, tMs: 40 },
    { x: -0.5, y: -10, tMs: 90 },
    { x: 7.5, y: -7, tMs: 220 },
    { x: 0.5, y: 5, tMs: 300 }
  ]
  expect(weaponTipTrack(hand, poseSet, sheet, durations)).toEqual(points)
  expect(weaponTipTrack(hand, poseSet, sheet, durations, true)).toEqual(points.map(({ x, ...point }) => ({ ...point, x: -x })))
})
