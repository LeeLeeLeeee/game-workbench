import { expect, it } from 'vitest'
import { gapHint, propBlock, withPropBlocks } from '../../src/renderer/assets/maker/RoomPropBlocks'
import { roomReach } from '../../src/renderer/assets/maker/roomReach'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { writeMapOutput, type MapProp } from '../../src/shared/maker/map'
import type { RoomPropImage } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'

const box: RoomPropImage = { image: roomImage(192, 320), footprint: [3, 1], anchor: [97, 249],
  collision: { x: 34, y: 196, width: 123, height: 53 } }
const prop: MapProp = { name: 'box', x: 10, y: 10, pass: 'block', blockBy: 'collision' }

it('keeps the ground open and clips the guide and the route check at exits and painted cells', () => {
  const map = blankRoom({ view: 'top-down', tileSize: 64, size: [30, 17] }, {}, null)
  map.props = [prop]
  const ground = writeMapOutput(map, { box: box.footprint })
  expect(ground.pass[10]).toBe('.'.repeat(30))
  expect(propBlock(map, prop, box).box).toEqual({ x: 673, y: 651, width: 123, height: 53 })
  expect(propBlock(map, { ...prop, facing: 'left', scale: 0.5, offset: [4, 2] }, box).box)
    .toEqual({ x: 710, y: 679.5, width: 61.5, height: 26.5 })
  map.passEdits.push({ x: 10, y: 10, pass: 'walk' })
  map.exits.push({ id: 'door', cell: [11, 10] })
  expect(withPropBlocks(map, { box }).pass[10].slice(10, 13)).toBe('..#')
  map.props = [{ ...prop, blockBy: undefined }]
  expect(withPropBlocks(map, { box })).toBe(map)
  expect(writeMapOutput(map, { box: box.footprint }).pass[10].slice(10, 13)).toBe('..#')
})

it('counts only intersecting diamonds and avoids claiming a narrow route is impossible', () => {
  const map = blankRoom({ view: 'quarter', tileSize: 64, size: [30, 17] }, {}, null)
  expect(propBlock(map, prop, box).cells).toHaveLength(13)
  const hall = blankRoom({ view: 'top-down', tileSize: 64, size: [6, 1] }, {}, null)
  hall.props = [{ ...prop, x: 2, y: 0 }]
  hall.exits = [{ id: 'door', cell: [0, 0] }]
  expect(roomReach(withPropBlocks(hall, { box }), null)?.warning).toBe(gapHint)
  expect(roomReach(hall, null)?.warning).toBe('')
})
