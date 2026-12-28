import { expect, it } from 'vitest'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { scaleRoomSprite } from '../../src/shared/maker/roomLight'
import { roomFootShadow } from '../../src/shared/maker/roomFootShadow'
import { roomImage } from '../../src/shared/maker/roomGround'
import { roomSprites, type RoomSnapshot } from '../../src/shared/maker/room'

it('smooths both scales without mixing transparent RGB into the edge or changing pixel art', () => {
  const edge = roomImage(2, 1)
  edge.data.set([255, 0, 0, 255, 0, 255, 0, 0])
  expect([...scaleRoomSprite(edge, 1, 1, 'smooth').data]).toEqual([255, 0, 0, 128])
  expect([...scaleRoomSprite(edge, 4, 1, 'smooth').data]).toEqual([255, 0, 0, 255, 255, 0, 0, 191, 255, 0, 0, 64, 0, 0, 0, 0])
  expect([...scaleRoomSprite(edge, 1, 1).data]).toEqual([0, 255, 0, 0])
})

function sample(view: 'top-down' | 'side' | 'quarter', w = 12, h = 20) {
  const map = blankRoom({ size: [20, 12], tileSize: 16, view }, {}, null)
  map.props.push({ name: 'jar', x: 3, y: 9, order: 0 })
  map.actors.push({ asset: 'hero', at: [48, 144], scale: 1, tag: 'player', order: 1 })
  const image = roomImage(w, h)
  image.data.fill(255)
  const ground = roomImage(320, 192)
  ground.data.fill(255)
  const room: Pick<RoomSnapshot, 'actors' | 'props'> = {
    actors: { hero: { image, anchor: [6, h], file: '', visibleBounds: null } },
    props: { jar: { image, anchor: [6, h], footprint: [1, 1] } }
  }
  const shade = (kind: 'actor' | 'prop') => roomFootShadow(map, room,
    roomSprites(map, room.props, room.actors).find(s => s.kind === kind)!, ground)
  return { map, room, shade, ground }
}

it('starts a new quarter room with low front walls before the first wall and honours both shadow switches', () => {
  const { map, shade } = sample('quarter')
  expect(map.lowFrontWalls).toBe(true)
  expect(shade('prop')?.width).toBe(14)
  map.props[0].noFootShadow = true
  expect(shade('prop')).toBeNull()
  expect(shade('actor')).toBeTruthy()
  map.footShadows = false
  expect(shade('actor')).toBeNull()
})

it('preserves the character setting in old rooms and skips flying actors in new ones', () => {
  const { map, room, shade } = sample('top-down')
  delete map.footShadows
  expect(shade('actor')).toBeNull()
  room.actors.hero.shadow = true
  expect(shade('actor')).toBeTruthy()
  expect(shade('prop')).toBeNull()
  map.footShadows = true
  room.actors.hero.skipShadow = true
  expect(shade('actor')).toBeNull()
})

it('skips mats, a translucent base, a baked shadow and a suspended prop', () => {
  expect(sample('top-down', 16, 16).shade('prop')).toBeNull()
  expect(sample('quarter', 16, 8).shade('prop')).toBeNull()
  const soft = sample('top-down')
  soft.room.props.jar.image.data[12 * 20 * 4 - 1] = 100
  expect(soft.shade('prop')).toBeNull()
  soft.room.props.jar.display = 'smooth'
  expect(soft.shade('prop')?.width).toBe(14)
  const { room, map, shade } = sample('side')
  room.props.jar.skipShadow = true
  expect(shade('prop')).toBeNull()
  room.props.jar.skipShadow = false
  expect(shade('prop')?.y).toBe(160)
  map.props[0].y--
  expect(shade('prop')).toBeNull()
})

it('clips a jumping actor to the opaque part of a ledge, not the air or the adjacent gap', () => {
  const { ground, map, room, shade } = sample('side')
  map.pass[10] = '...' + '#'.repeat(17)
  ground.data[(160 * 320 + 48) * 4 + 3] = 0
  const shadow = shade('actor')!
  expect(shadow.y).toBe(160)
  expect(shadow.image.data[(48 - shadow.x) * 4 + 3]).toBe(0)
  expect(shadow.image.data[(47 - shadow.x) * 4 + 3]).toBe(0)
  expect(shadow.image.data[(49 - shadow.x) * 4 + 3]).toBe(102)
  room.actors.hero.display = 'smooth'
  ground.data[(160 * 320 + 48) * 4 + 3] = 254
  const soft = shade('actor')!
  for (const x of [47, 48, 49]) expect(soft.image.data[(x - soft.x) * 4 + 3]).toBe(x === 49 ? 102 : 0)
})

it.each(['side', 'top-down', 'quarter'] as const)('matches the runtime ellipse at final size in %s', view => {
  const { map, room, shade } = sample(view, 16, 16)
  if (view === 'side') map.pass[10] = '#'.repeat(20)
  const dot = shade('actor')!.image
  expect(new Set(dot.data.filter((_, i) => i % 4 === 3))).toEqual(new Set([0, 102]))
  room.actors.hero.display = 'smooth'
  const mask = shade('actor')!.image
  const y = view === 'side' ? 1 : 4
  expect(Array.from({ length: 10 }, (_, x) => mask.data[(y * 20 + 10 + x) * 4 + 3]))
    .toEqual([102, 102, 102, 102, 102, 102, 102, 97, 58, 7])
  map.actors[0].scale = 2
  expect(shade('actor')!.width).toBe(40)
})
