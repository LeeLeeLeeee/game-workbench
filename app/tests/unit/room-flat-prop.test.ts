import { expect, it } from 'vitest'
import { added, flatRectangle, timedLabels } from '../../src/renderer/assets/maker/roomEdits'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import type { RoomPlacement, RoomPropImage } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'

/** A picture drawn where `drawn` says, asked at each pixel's middle from 0 to 1. */
function picture(width: number, height: number, drawn: (x: number, y: number) => boolean) {
  const image = roomImage(width, height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (drawn((x + 0.5) / width, (y + 0.5) / height)) image.data[(y * width + x) * 4 + 3] = 255
  }
  return image
}
const diamond = (x: number, y: number) => Math.abs(x - 0.5) + Math.abs(y - 0.5) <= 0.5
const ice: RoomPropImage = { footprint: [1, 1], anchor: [16, 16], image: picture(32, 16, diamond), states: ['broken'] }
function place(prop: RoomPropImage, view: RoomPlacement['view'] = 'quarter') {
  const map = blankRoom({ view, tileSize: 32, size: [12, 12] }, {}, null)
  map.props = [{ name: 'ice', x: 0, y: 0 }, { name: 'ice', x: 0, y: 1, pass: 'block' }]
  return added(map, { kind: 'prop', name: 'ice' }, [40, 40], [4, 4], true,
    { props: { ice: prop }, actors: {} }, { ice: prop.footprint }).next.props
}

it('makes only the new ice walkable and keeps the broken state', () => {
  const props = place(ice)
  expect(props.map(prop => prop.pass)).toEqual([undefined, 'block', 'walk'])
  expect(props[2].change).toEqual({ to: 'broken' })
})

it('knows a long floor piece by its slanted shape and leaves raised props and door frames alone', () => {
  // Two columns by one row, seen as a parallelogram.
  const slab = picture(48, 24, (x, y) => {
    const across = x * 3 - 1, down = y * 3
    return down + across >= 0 && down + across <= 4 && down - across >= 0 && down - across <= 2
  })
  expect(place({ ...ice, footprint: [2, 1], image: slab })[2].pass).toBe('walk')
  expect(place({ ...ice, image: roomImage(32, 48) })[2].pass).toBeUndefined()
  expect(place({ ...ice, exitFrame: true })[2].pass).toBeUndefined()
  expect(place(ice, 'side')[2].pass).toBeUndefined()
})

it('keeps blocking for a small thing standing on the floor and for anything from above, where a pot fills its cell too', () => {
  const bottle = picture(32, 16, x => Math.abs(x - 0.5) < 0.15)
  const box = picture(32, 16, x => Math.abs(x - 0.5) < 0.4)
  for (const image of [bottle, box]) expect(place({ ...ice, image })[2].pass).toBeUndefined()
  const pot = picture(32, 32, (x, y) => (x - 0.5) ** 2 + (y - 0.5) ** 2 < 0.24)
  expect(place({ ...ice, image: pot }, 'top-down')[2].pass).toBeUndefined()
})

it('lays a whole strip in one edit and groups times by shared edges', () => {
  const map = blankRoom({ view: 'quarter', tileSize: 32, size: [32, 32] }, {}, null)
  const strip = flatRectangle(map, 'ice', ice, [22, 20], [9, 19])!
  expect(map.props).toHaveLength(0)
  expect(strip.props).toHaveLength(28)
  expect(strip.props.every(p => p.pass === 'walk' && p.change?.to === 'broken')).toBe(true)
  expect(flatRectangle(strip, 'ice', ice, [9, 19], [22, 19])!.props).toEqual(strip.props)
  const timed = (x: number, y: number, seconds: number) => ({ name: 'ice', x, y, timedChange: { to: 'broken' as const, seconds } })
  const props = strip.props.map(p => timed(p.x, p.y, 8))
  props.push(timed(8, 18, 8), timed(9, 18, 22), timed(10, 18, 22))
  const marks = timedLabels(props, { ice: [1, 1] }, new Map(props.map((p, i) => [i, [p.x * 12, p.y * 6]])))
  expect([...marks.values()]).toEqual([8, 8, 22])
})
