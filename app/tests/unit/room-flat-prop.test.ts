import { expect, it } from 'vitest'
import { added } from '../../src/renderer/assets/maker/roomEdits'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import type { RoomPlacement, RoomPropImage } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'

const ice: RoomPropImage = { footprint: [1, 1], anchor: [16, 16], image: roomImage(32, 16), states: ['broken'] }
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

it('matches the floor size in each projection and leaves raised props and door frames alone', () => {
  expect(place({ ...ice, footprint: [2, 1], image: roomImage(48, 24) })[2].pass).toBe('walk')
  expect(place({ ...ice, footprint: [2, 1], image: roomImage(64, 32) }, 'top-down')[2].pass).toBe('walk')
  expect(place({ ...ice, image: roomImage(32, 48) })[2].pass).toBeUndefined()
  expect(place({ ...ice, exitFrame: true })[2].pass).toBeUndefined()
  expect(place({ ...ice, image: roomImage(32, 32) }, 'side')[2].pass).toBeUndefined()
})
