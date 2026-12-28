import { expect, it } from 'vitest'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { scaleRoomSprite } from '../../src/shared/maker/roomLight'
import { actorShadowWidth, flattensShadows, roomFootShadow, standingShadow } from '../../src/shared/maker/roomFootShadow'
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

it('centers a long foot, caps its depth and leaves the old shadow and collision alone', () => {
  const { map, room, shade } = sample('top-down', 20, 30)
  const hero = room.actors.hero
  hero.display = 'smooth'
  hero.anchor = [6, 10]
  const base = standingShadow(hero.image, 6, 10, true)!
  expect(base).toEqual({ x: 4, y: 10, rx: 12, ry: 8 })
  hero.shadowShapes = { base }
  expect(shade('actor')).toMatchObject({ x: 40, y: 150, width: 24, height: 8 })
  delete map.flatShadows
  expect(shade('actor')).toMatchObject({ x: 40, y: 146, width: 24, height: 16 })
  map.actors[0].facing = 'left'
  expect(shade('actor')?.x).toBe(32)
  delete map.shadowLift
  expect(shade('actor')).toMatchObject({ x: 36, y: 141, width: 24, height: 6 })
  expect(actorShadowWidth(hero.image, 1)).toBe(24)
})

it.each(['top-down', 'quarter', 'side'] as const)('only flattens smooth top-down feet, after scaling (%s)', view => {
  const { map, room, shade } = sample(view, 112, 97)
  expect(map.flatShadows).toBe(view === 'top-down' ? true : undefined)
  if (view === 'side') map.pass[10] = '#'.repeat(20)
  const hero = room.actors.hero
  hero.anchor = [56, 60]
  map.actors[0].scale = 4 / 3
  hero.image.data.fill(0)
  for (let y = 16; y < 70; y++) {
    const half = y < 55 ? 17 : 11
    hero.image.data.fill(255, (y * 112 + 56 - half) * 4, (y * 112 + 56 + half) * 4)
  }
  delete map.flatShadows
  const dot = shade('actor'), prop = shade('prop')
  hero.display = 'smooth'
  const before = shade('actor')
  expect(before).toMatchObject({ width: 42, height: view === 'side' ? 19 : 38 })
  map.flatShadows = false
  expect(shade('actor')).toEqual(before)
  map.flatShadows = true
  if (view === 'top-down') {
    expect(shade('actor')).toMatchObject({ width: 42, height: 16, x: 27, y: 136 })
    delete map.shadowLift
    expect(shade('actor')?.height).toBe(16)
  } else expect(shade('actor')).toEqual(before)
  hero.display = undefined
  expect(shade('actor')).toEqual(dot)
  expect(shade('prop')).toEqual(prop)
})

it('asks for the flat shadow add-on only where a smooth character casts one', () => {
  const { map, room: { actors } } = sample('top-down')
  expect(flattensShadows(map, actors)).toBe(false)
  actors.hero.display = 'smooth'
  expect(flattensShadows(map, actors)).toBe(true)
  expect(flattensShadows({ ...map, view: 'quarter' }, actors)).toBe(false)
  expect(flattensShadows({ ...map, footShadows: false }, actors)).toBe(false)
  expect(flattensShadows({ ...map, flatShadows: undefined }, actors)).toBe(false)
  expect(flattensShadows({ ...map, actors: [{ ...map.actors[0], noFootShadow: true }] }, actors)).toBe(false)
  actors.hero.skipShadow = true
  expect(flattensShadows(map, actors)).toBe(false)
})

it('includes separated paws on both sides of a quadruped', () => {
  const image = roomImage(20, 30)
  image.data.fill(255, 29 * 20 * 4, (29 * 20 + 2) * 4)
  image.data.fill(255, (29 * 20 + 18) * 4)
  expect(standingShadow(image, 10, 30, false)).toEqual({ x: 0, y: 0, rx: 14, ry: 4 })
})

it('leaves a tail or a scarf beside the paws out of a quadruped, whose paws stand evenly around the pivot', () => {
  const image = roomImage(40, 30)
  const paint = (l: number, r: number) => image.data.fill(255, (29 * 40 + l) * 4, (29 * 40 + r) * 4)
  paint(12, 15)
  paint(25, 28)
  const bare = standingShadow(image, 20, 30, false)
  expect(bare).toEqual({ x: 0, y: 0, rx: 12, ry: 3 })
  paint(0, 11)
  expect(standingShadow({ ...image }, 20, 30, false)).toEqual(bare)
})

it('uses the shadow of each direction only where a character turns', () => {
  const { map, room, shade } = sample('side', 16, 16)
  map.pass[10] = '#'.repeat(20)
  const plain = shade('actor')
  room.actors.hero.shadowShapes = { base: { x: 6, y: 4, rx: 18, ry: 9 } }
  expect(shade('actor')).toEqual(plain)
})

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

it('measures separated smooth feet without the lantern, keeping the old collision width and prop mask', () => {
  const { map, room, shade } = sample('quarter', 80, 100)
  const hero = room.actors.hero
  hero.anchor = [40, 94]
  const { data } = hero.image
  for (let y = 75; y < 100; y++) {
    data.fill(0, y * 320, (y + 1) * 320)
    for (const [l, r] of [[26, 35], [45, 54], [62, 76]]) data.fill(255, y * 320 + l * 4, y * 320 + r * 4)
  }
  const prop = shade('prop')!
  const dot = shade('actor')!
  expect(dot.width).toBe(60)
  hero.display = 'smooth'
  expect(shade('actor')).toMatchObject({ width: 40, height: 16 })
  expect(actorShadowWidth(hero.image, 1)).toBe(dot.width)
  expect(shade('prop')).toEqual(prop)
  map.feet.hero = [40, 100]
  expect(shade('actor')).toMatchObject({ width: 40, height: 12 })
  hero.display = undefined
  expect(shade('actor')).toEqual(dot)
})

it.each(['one foot', 'skirt', 'floating', 'empty'])('keeps the old dimensions without clear feet (%s)', pose => {
  const { map, room, shade } = sample('top-down', 80, 100)
  delete map.flatShadows
  const hero = room.actors.hero
  hero.anchor = [40, 100]
  const { data } = hero.image
  if (pose === 'one foot') for (let y = 80; y < 100; y++) data.fill(0, y * 320, y * 320 + 45 * 4)
  if (pose === 'floating') data.fill(0, 90 * 320)
  if (pose === 'empty') data.fill(0)
  const old = shade('actor')!
  hero.display = 'smooth'
  expect(shade('actor')).toMatchObject({ width: old.width, height: old.height })
})
