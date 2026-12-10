import { expect, it } from 'vitest'
import { propLayerFrame } from '../../src/shared/maker/propLayers'

it('selects the cut at each duration boundary and wraps each Godot SpriteFrames cycle independently', () => {
  // map.gd gives these cuts durations of 20/40/60 ms and 30/50 ms respectively at one frame per second.
  const flow = [20, 60, 120], spray = [30, 80]
  const times = [0, 19.9, 20, 29.9, 30, 59.9, 60, 79.9, 80, 119.9, 120, 140, 160, 240]
  expect(times.map((ms) => [propLayerFrame(flow, ms), propLayerFrame(spray, ms)])).toEqual([
    [0, 0], [0, 0], [1, 0], [1, 0], [1, 1], [1, 1], [2, 1],
    [2, 1], [2, 0], [2, 1], [0, 1], [1, 1], [1, 0], [0, 0]
  ])
  expect(times.map((ms) => propLayerFrame([20], ms))).toEqual(times.map(() => 0))
})
