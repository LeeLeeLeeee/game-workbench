import { expect, it } from 'vitest'
import { renderGroundMotion } from '../../src/shared/maker/groundMotion'
import { heightTileSurfaces } from '../../src/shared/maker/heightGeometry'
import { readMapOutput } from '../../src/shared/maker/map'
import { roomFrame, roomPreview, roomSprites, roomWallSprites } from '../../src/shared/maker/room'
import { renderRoomGround, roomImage, sidePixel, type RoomImage } from '../../src/shared/maker/roomGround'
import { curvedQuarterTiles, picture, quarterRoom } from '../fixtures/quarter-sides'

const pixel = ({ width, data }: RoomImage, x: number, y: number) => Array.from(data.slice((y * width + x) * 4, (y * width + x + 1) * 4))

it('copies the patterned lip, shades both faces and stops at the top on the far side of the hole', () => {
  const { flat, map, settings } = quarterRoom()
  expect({ ...flat, floor: undefined }).toEqual(picture('expected'))
  expect(pixel(flat, 11, 12)).toEqual([115, 175, 50, 255])
  expect(pixel(flat, 11, 13)).toEqual([81, 123, 35, 255])
  expect(pixel(flat, 12, 13)).toEqual([61, 79, 20, 255])
  expect(pixel(flat, 11, 7)[3]).toBe(0)
  expect(readMapOutput(map, settings)).toEqual(map)
  expect(readMapOutput({ ...map, ground: { ...map.ground, size: [24, 12] } }, settings)).toBeNull()
})

it('uses the completed 16-tile surface and paints transparent gaps within drawn cells', () => {
  const { settings, map, set } = quarterRoom()
  const terrain = map.terrain.map(row => row.map(() => 'rock'))
  const tiles = { ...set.tiles, 0: set.lowerImage }
  const corner = { ...set, layout: 16 as const, tiles }
  const { image } = renderRoomGround(settings, { ...map, terrain }, [corner])
  const { image: top } = renderRoomGround({ ...settings, floorThickness: 0 }, { ...map, terrain }, [corner])
  expect(pixel(image, 11, 12)).toEqual(pixel(top, 11, 11))
  expect(pixel(image, 11, 13)[3]).toBe(255)
  const hole = picture('tile')
  hole.data.fill(0, 4 * (2 * 8 + 3), 4 * (2 * 8 + 4))
  const detailed = { ...set, tiles: { ...set.tiles, 255: hole } }
  const result = renderRoomGround(settings, { ...map, terrain }, [detailed]).image
  expect(pixel(result, 11, 6)).toEqual(pixel(result, 11, 5))
  expect(pixel(result, 11, 6)[3]).toBe(255)
})

it('matches the common curved floor, including the notch and the rock tip inside the void cell', () => {
  const { settings, map, set } = quarterRoom()
  const curved = curvedQuarterTiles(set)
  const top = renderRoomGround({ ...settings, floorThickness: 0 }, map, [curved]).image
  expect(top).toEqual(picture('curved-top'))
  const { floor, ...ground } = renderRoomGround(settings, map, [curved]).image
  expect(floor?.thickness).toBe(settings.floorThickness)
  expect(ground).toEqual(picture('curved-expected'))
  expect(pixel(ground, 10, 4)).toEqual(pixel(top, 10, 3))
  expect(pixel(ground, 12, 5)).toEqual(pixel(top, 12, 4))
  expect(pixel(ground, 13, 6)).toEqual(pixel(top, 13, 5))
})

it.each(['raised', 'stair'])('leaves the ground below a flat edge to the %s cell in front', (kind) => {
  const { settings, set, raised, walls } = quarterRoom()
  const map = { ...raised, heights: kind === 'raised' ? ['000', '010', '000'] : ['000', '000', '000'],
    stairs: kind === 'stair' ? [{ cell: [1, 1] as [number, number], up: 'N' as const }] : [] }
  const image = renderRoomGround(settings, map, [set]).image
  expect(pixel(image, 11, 3)[3]).toBe(255) // Flat top.
  expect(pixel(image, 11, 4)[3]).toBe(0) // The following pixel belongs to the cell in front.
  const curved = renderRoomGround(settings, map, [curvedQuarterTiles(set)]).image
  expect(pixel(curved, 12, 4)[3]).toBe(255)
  expect(pixel(curved, 12, 5)[3]).toBe(0) // The protruding top belongs to the raised cell itself.
  expect(heightTileSurfaces(map, image.floor).some(({ cell, surfaces }) =>
    cell.join() === '1,1' && surfaces.some(surface => surface.kind !== 'top'))).toBe(true)
  if (kind !== 'stair') return

  const frame = roomFrame(image, map, {}, [], walls)
  const preview = roomPreview(frame.ground, frame.sprites)
  const [x, y] = preview.geometry.origin
  expect(pixel(image, 12, 5)[3]).toBe(0)
  expect(pixel(preview.image, 12 - x, 5 - y)[3]).toBe(255)
})

it('keeps edge alpha and applies an optional color only below the lip', () => {
  const { flat } = quarterRoom(3, '#ff0a01')
  expect(pixel(flat, 11, 12)).toEqual([115, 175, 50, 255])
  expect(pixel(flat, 11, 13)).toEqual([179, 7, 1, 255])
  const rgba = new Uint8Array(4)
  sidePixel(rgba, 0, Uint8Array.of(3, 5, 11, 99), 0, { left: 50, right: 10, drop: 0 }, true, 1)
  expect(Array.from(rgba)).toEqual([2, 3, 6, 99])
})

it('bakes only animated top pixels, keeping the first-cut sides on the base', () => {
  const { settings, map, set, flat } = quarterRoom()
  const cut = picture('tile')
  cut.data[(8 + 3) * 4] = 0 // Animate an interior pixel and leave the front edge intact.
  const second = { ...set, tiles: Object.fromEntries(Object.keys(set.tiles).map(k => [k, cut])) }
  const moving = { ...set, name: 'rock', motion: { cuts: [set, second, set, second], durations: [80, 80, 80, 80] } }
  const plain = renderGroundMotion({ ...settings, floorThickness: 0 }, map, [moving], undefined, picture('top'))
  expect(plain).not.toBeNull()
  expect(renderGroundMotion(settings, map, [moving], undefined, flat)).toEqual(plain)
})

it('retains the original dimensions and every byte without either opt-in or outside quarter view', () => {
  const { settings, map, set } = quarterRoom()
  for (const floorThickness of [0, undefined]) {
    expect(renderRoomGround({ ...settings, floorThickness }, map, [set]).image).toEqual(picture('top'))
  }
  expect(renderRoomGround(settings, map, [{ ...set, quarterSides: undefined }]).image).toEqual(picture('top'))
  for (const view of ['top-down', 'side'] as const) {
    const old = renderRoomGround({ ...settings, view, floorThickness: undefined }, map, []).image
    expect(renderRoomGround({ ...settings, view }, map, []).image).toEqual(old)
  }
})

it('preserves every ground pixel and its dimensions when styled terrains have no cells', () => {
  const { settings, map, set } = quarterRoom()
  const grass = { id: 'grass', name: 'Grass', color: '#66aa44', pass: 'walk' as const }
  const unused = { ...map, terrain: map.terrain.map(row => row.map(() => grass.id)), terrains: [...map.terrains, grass] }
  const withoutThickness = renderRoomGround({ ...settings, floorThickness: 0 }, unused, [set]).image
  expect(renderRoomGround(settings, unused, [set]).image).toEqual(withoutThickness)
})

it('limits raised faces to the lower neighbour or thickness and sorts them in the existing step bands', () => {
  const { raised, ground } = quarterRoom(6)
  const pieces = heightTileSurfaces(raised, ground.floor).filter(({ cell }) => cell[0] === 0)
  expect(pieces.map(({ sortY }) => sortY)).toEqual([2, 4])
  const faces = pieces.flatMap(({ surfaces }) => surfaces).flatMap(s => s.kind === 'top' ? [] : [[s.kind, s.low, s.high]])
  expect(faces).toEqual([['south', 2, 4], ['south', 4, 8], ['east', 4, 8]])
})

it('extends the wall to the floor bottom without moving the top or changing which actors cover it', () => {
  const { flat, map, walls } = quarterRoom()
  const [before] = roomWallSprites(map, walls)
  const [wall] = roomWallSprites(map, walls, flat.floor)
  expect([wall.x, wall.y, wall.sortY]).toEqual([before.x, before.y, before.sortY])
  for (let x = 1; x <= 6; x++) {
    const bottom = (image: RoomImage, col: number) => Array.from({ length: image.height }, (_, y) => pixel(image, col, y)[3]).findLastIndex(Boolean)
    expect(wall.y + bottom(wall.prop.image, x)).toBe(bottom(flat, wall.x + x))
  }
  map.actors = [9, 11].map((y, order) => ({ asset: 'hero', at: [12, y], scale: 1, tag: '', order }))
  const sprites = roomSprites(map, {}, { hero: { image: roomImage(2, 4), file: 'hero.png', anchor: [1, 4], visibleBounds: null } }, undefined, [wall])
  expect(sprites.map(s => s.sortY)).toEqual([9, 10, 11])
  expect(sprites[1]).toBe(wall)
})
