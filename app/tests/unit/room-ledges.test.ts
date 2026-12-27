import { expect, it } from 'vitest'
import { roomImage } from '../../src/shared/maker/roomGround'
import { faintLedges } from '../../src/shared/maker/roomLedges'
import type { MapPicture } from '../../src/shared/maker/map'

function solid(width: number, value: number) {
  const image = roomImage(width, 24)
  for (let i = 0; i < image.data.length; i += 4) image.data.set([value, value, value, 255], i)
  return image
}

/** Ground drawn under the open top row only. */
function floor(value: number) {
  const image = solid(32, value)
  image.data.fill(0, 0, 32 * 8 * 4)
  return image
}

const map = { pass: ['....', '##=.', '#...'], tileSize: 8 }
const back: MapPicture = { id: 'sky', file: 'sky.png', layer: 'back', at: [0, 0], order: 0, repeat: 'x', lit: true }
const sources = { sky: { image: solid(8, 100), hash: '' } }

it('배경 자체의 밝기가 윗면 판정에 반영되고 조명을 숨겨도 유지된다', () => {
  for (const lighting of [0, 1]) {
    const check = (brightness: number) => faintLedges(map, floor(100), [{ ...back, brightness }], sources, [0, 0], [], 100, lighting)
    expect(check(100)).toHaveLength(3)
    expect(check(50)).toEqual([])
  }
})

it('checks exposed floor and platform tops, including repeated backgrounds, up to a gap of 20', () => {
  const check = (value: number) => faintLedges(map, floor(value), [back], sources, [0, 0], [], 100, 1)
  expect(check(81).map(cell => cell.x)).toEqual([0, 8, 16])
  expect(check(80)).toEqual([])
  expect(check(120)).toEqual([])
})

it('accounts for the light switch, front pictures and transparent ground', () => {
  const ground = solid(32, 50)
  ground.data.fill(0)
  for (let y = 8; y < 12; y++) for (let x = 0; x < 8; x++) ground.data.set([50, 50, 50, 255], (y * 32 + x) * 4)
  const check = (picture: MapPicture) => faintLedges(map, ground, [picture], sources, [0, 0], [], 50, 1)
  expect(check(back)).toEqual([{ x: 0, y: 8 }])
  expect(check({ ...back, layer: 'front' })).toEqual([])
  expect(check({ ...back, lit: false })).toEqual([])
})

it('follows the camera and the visible part of a cropped picture', () => {
  const picture: MapPicture = { ...back, repeat: undefined, crop: [0, 0, 8, 8], parallax: 0.5 }
  expect(faintLedges(map, floor(100), [picture], sources, [16, 0], [], 100, 1)).toEqual([{ x: 8, y: 8 }])
})

it('counts only visible tops while walking a long room', () => {
  const check = (camera: [number, number]) =>
    faintLedges(map, floor(100), [back], sources, camera, [], 100, 1, [8, 12])
  expect(check([8, 0])).toEqual([{ x: 8, y: 8 }])
  expect(check([12, 0])).toEqual([{ x: 8, y: 8 }, { x: 16, y: 8 }])
  expect(check([8, 9])).toEqual([])
})

it('compares with what is drawn in the open cell, and skips the floor under a hazard', () => {
  const ground = floor(100)
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) ground.data.set([200, 200, 200, 255], (y * 32 + x) * 4)
  const check = (pass: string[]) => faintLedges({ pass, tileSize: 8 }, ground, [back], sources, [0, 0], [], 100, 1).map(cell => cell.x)
  expect(check(['....', '####', '####'])).toEqual([8, 16, 24])
  expect(check(['..!.', '####', '####'])).toEqual([8, 24])
})
