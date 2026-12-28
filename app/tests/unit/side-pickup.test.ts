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

it('allows a long fall from a high ledge and a prop that becomes a platform in play', () => {
  const tall = blankRoom({ view: 'side', tileSize: 16, size: [30, 40] }, {}, null)
  const pass = (rows: Record<number, string>) => Array.from({ length: 40 }, (_, y) => rows[y] ?? '.'.repeat(30))
  const map: RoomPlacement = { ...tall, actors: [{ order: 0, asset: 'bee', at: [24, 64], tag: 'player', scale: 1 }], pass: pass({ 4: '####' + '.'.repeat(26) }),
    items: [{ order: 1, asset: 'candy', at: [160, 544] }, { order: 2, asset: 'candy', at: [448, 544] }, { order: 3, asset: 'candy', at: [448, 64] }] }
  expect([...highPickups(map, { bee })]).toEqual([1, 2])
  const floor = { ...map, pass: pass({ 39: '#'.repeat(30) }), items: [{ order: 1, asset: 'candy', at: [80, 320] as [number, number] }] }
  const lift = { name: 'lift', x: 3, y: 24, order: 2 }
  expect([...highPickups({ ...floor, props: [lift] }, { bee })]).toEqual([0])
  expect([...highPickups({ ...floor, props: [{ ...lift, change: { to: 'open', pass: 'platform' } }] }, { bee }, { lift: [3, 1] })]).toEqual([])
  expect([...highPickups({ ...floor, props: [{ ...lift, timedChange: { to: 'open', pass: 'platform', seconds: 3 } }] }, { bee }, { lift: [3, 1] })]).toEqual([])
})
