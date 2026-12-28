import { expect, it } from 'vitest'
import { pickupCenter } from '../../src/renderer/assets/maker/RoomLayeredProp'
import { roomImage } from '../../src/shared/maker/roomGround'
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

it('centers a pickup preview on the visible cut at hover time, or the icon when paused', () => {
  const image = roomImage(16, 16), sheet = roomImage(32, 16)
  image.data.fill(255)
  for (const [cut, top] of [6, 1].entries()) {
    for (let y = top; y < top + 6; y++) {
      const start = (y * 32 + cut * 16 + 2) * 4
      sheet.data.fill(255, start, start + 8 * 4)
    }
  }
  const prop = { image, layers: [{ sheet, cellWidth: 16, cellHeight: 16,
    columns: 2, durations: [50, 100], x: 0, y: 0, blend: 'normal' as const }] }
  const item = { x: 20, y: 30, prop }
  expect(pickupCenter(item, 49)).toEqual([26, 39])
  expect(pickupCenter(item, 50)).toEqual([26, 34])
  expect(pickupCenter(item)).toEqual([28, 38])
})
