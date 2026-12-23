import { expect, it } from 'vitest'
import { motionDurations } from '../../src/shared/motionUse'

it('keeps the frames’ own times only when there is a usable one for each frame', () => {
  const motion = (durations: number[] | undefined, fps = 10) => ({ durations, fps, sheet: { frameCount: 2 } })
  expect(motionDurations(motion([30, 50]))).toEqual([30, 50])
  expect(motionDurations(motion(undefined))).toEqual([100, 100])
  expect(motionDurations(motion([30]))).toEqual([100, 100])
  expect(motionDurations(motion([30, 0]))).toEqual([100, 100])
})
