import { expect, it } from 'vitest'
import { highPickups } from '../../src/renderer/assets/maker/roomReach'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { emptyRoom, type RoomPlacement } from '../../src/shared/maker/room'

const room = blankRoom({ view: 'side', tileSize: 16, size: [20, 12] }, {}, null)
const bee = { anchor: [8, 48] as [number, number], image: { width: 16, height: 48, data: new Uint8Array() }, visibleBounds: null, file: '' }

it('opts only new side rooms into touching a pickup', () => {
  expect(room.touchPickup).toBe(true)
  expect(emptyRoom({ ...room, touchPickup: false }, room.size).touchPickup).toBe(true)
  expect(blankRoom({ ...room, view: 'quarter' }, {}, null).touchPickup).toBeUndefined()
})

it('allows a running jump from the floor or a neighbouring platform, respecting jump and drawing height', () => {
  const map: RoomPlacement = { ...room, actors: [{ order: 0, asset: 'bee', at: [48, 160], tag: 'player', scale: 1 }],
    items: [{ order: 1, asset: 'candy', at: [48, 16] }, { order: 2, asset: 'candy', at: [48, 64] },
      { order: 3, asset: 'candy', at: [48, 104] }, { order: 4, asset: 'candy', at: [48, 16], pickup: false }] }
  expect([...highPickups(map, { bee })]).toEqual([0])
  expect([...highPickups({ ...map, touchPickup: false }, { bee })]).toEqual([0, 1])
  expect([...highPickups(map, { bee: { ...bee, jump: { cells: 7 } } })]).toEqual([])
  map.pass[7] = '....=...............'
  expect([...highPickups(map, { bee })]).toEqual([])
})
