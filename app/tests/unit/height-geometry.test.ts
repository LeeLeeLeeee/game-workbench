import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { heightGrid, heightSortY, heightTileSurfaces, hitRoomHeight, projectHeight, roomExitHeightBlocks, unprojectHeight, unreachableWalkCells } from '../../src/shared/maker/heightGeometry'
import { roomHeightImages } from '../../src/shared/maker/heightImage'
import { readMapOutput, type MapV3 } from '../../src/shared/maker/map'
import type { Point } from '../../src/shared/maker/projection'
import { emptyRoom, roomFrame, roomPreview, roomSprites, type RoomPlacement } from '../../src/shared/maker/room'
import { roomImage } from '../../src/shared/maker/roomGround'
import { roomLitPreview } from '../../src/shared/maker/roomLight'
import map32 from '../fixtures/height-room/map.json'
import map18 from '../fixtures/height-room/map-18.json'
import expected from '../fixtures/height-room/expected.json'

function layout(source: typeof map32): MapV3 {
  const map = readMapOutput(source, {
    size: source.size as Point, view: 'quarter', tileSize: source.tileSize, props: [], tilesets: [], description: ''
  })
  if (map?.version !== 3) throw new Error('Shared height fixture must open as map version 3')
  return map
}

const map = layout(map32)
const grid = heightGrid(map)
const tiles = heightTileSurfaces(map)

describe('shared height fixtures', () => {
  it('joins side shadows to the rear rim and never stacks them at stairs or two-level corners', () => {
    const ground = roomImage(...map.ground.size)
    ground.data.fill(255)
    ground.smoothCliff = { left: 86, right: 66, drop: 1 }
    const heights = [...map.heights]
    heights[4] = '0000001220000000'
    const { ground: base } = roomHeightImages(ground, { ...map, heights, heightFaces: '' }, {})
    const [x, y] = projectHeight(map, [9, 4], 0)
    const shade = (dx: number) => base.data[((y - map.heightStep) * base.width + x + dx) * 4]
    expect([shade(0), shade(4), shade(9)]).toEqual([214, 242, 255])
    let darkest = 255
    for (let i = 0; i < base.data.length; i += 4) {
      if (base.data[i + 3]) darkest = Math.min(darkest, base.data[i])
    }
    expect(darkest).toBe(214)
  })

  it('keeps the original pixels for explicit faces and saved paint, even the placeholder pair', () => {
    const ground = roomImage(...map.ground.size)
    ground.data.fill(255)
    const smooth = { ...ground, display: 'smooth' as const, smoothCliff: { left: 86, right: 66, drop: 1, color: '#e2bf85' } }
    const pixels = (image: typeof ground, layout: MapV3) => roomHeightImages(image, layout, {}).sprites
      .map(sprite => createHash('sha256').update(sprite.image.data).digest('hex'))
    const plain = { ...map, heightFaces: '', heightFaceColors: undefined }
    expect(pixels(smooth, plain)).not.toEqual(pixels(ground, plain))
    const wall = { ...plain, heightFaces: 'wall' }
    const saved: MapV3 = { ...plain, heightFaceColors: ['#262626', '#e6e6e6'] }
    expect(pixels(smooth, { ...saved, autoHeightColors: true })).toEqual(pixels(smooth, plain))
    expect(pixels(ground, { ...saved, autoHeightColors: true })).toEqual(pixels(ground, saved))
    for (const protectedMap of [wall, saved]) expect(pixels(smooth, protectedMap)).toEqual(pixels(ground, protectedMap))
  })

  it.each([
    { cell: [0, 3] as Point, inner: [1, 3] as Point, blocked: undefined },
    { cell: [3, 0] as Point, inner: [3, 1] as Point, blocked: undefined },
    { cell: [0, 3] as Point, inner: [0, 4] as Point, blocked: [1, 3] },
    { cell: [0, 3] as Point, inner: [0, 4] as Point, blocked: [1, 3], hazard: true },
  ])('uses the arrival cell $inner from exit $cell even when another neighbor is level', ({ cell, inner, blocked, hazard }) => {
    const size: Point = [8, 8]
    const pass = Array.from({ length: 8 }, (_, y) =>
      Array.from({ length: 8 }, (_, x) => blocked?.[0] === x && blocked[1] === y ? (hazard ? '!' : '#') : '.').join(''))
    const heights = Array.from({ length: 8 }, (_, y) =>
      Array.from({ length: 8 }, (_, x) => inner[0] === x && inner[1] === y ? '1' : '0').join(''))
    const room = { ...map, size, pass, heights, stairs: [], exits: [{ id: 'gate', cell }] }
    expect(roomExitHeightBlocks(room)).toMatchObject([{ id: 'gate', cell, inner }])
  })

  it('finds isolated walkable floor in a flat quarter-view room', () => {
    const flat = { size: [4, 2] as Point, pass: ['..#.', '.###'] }
    expect(unreachableWalkCells(flat, [[0, 0]])).toEqual([[3, 0]])
    expect(unreachableWalkCells(flat, [[0, 0], [3, 0]])).toEqual([])
  })

  it('allows a diagonal landing in a flat room and checks both edges in a height room', () => {
    const flat = { size: [2, 2] as Point, pass: ['.#', '#.'] }
    expect(unreachableWalkCells(flat, [[0, 0]])).toEqual([])
    expect(heightGrid({ ...map, ...flat, heights: ['00', '00'], stairs: [] }).unreachable([[0, 0]])).toEqual([[1, 1]])
  })

  it('keeps floors separated by blocked edges in a four-direction top-down room', () => {
    const flat = { size: [2, 2] as Point, pass: ['.#', '#.'] }
    expect(unreachableWalkCells(flat, [[0, 0]], undefined, false)).toEqual([[1, 1]])
  })

  it('hatches only unreachable square tiles in a top-down room', () => {
    const room: RoomPlacement = {
      ...emptyRoom({ ...map, view: 'top-down', tileSize: 16 }, [8, 8]),
      pass: Array.from({ length: 8 }, () => '...#....')
    }
    const cells = unreachableWalkCells(room, [[0, 0]], undefined, false)
    expect(cells).toHaveLength(32)
    const ground = roomImage(...room.ground.size)
    for (let i = 0; i < ground.data.length; i += 4) ground.data.set([115, 90, 70, 255], i)
    const render = (opacity: number) => roomFrame(ground, room, [], {}, cells, opacity).ground.data
    const plain = render(0)
    const hatched = render(1)
    const pixel = (data: Uint8Array, x: number, y: number) => {
      const i = (y * ground.width + x) * 4
      return [...data.subarray(i, i + 4)]
    }
    expect(pixel(hatched, 64, 0)).not.toEqual(pixel(plain, 64, 0))
    expect(pixel(hatched, 67, 0)).toEqual(pixel(plain, 67, 0))
    expect(pixel(hatched, 32, 0)).toEqual(pixel(plain, 32, 0))
    expect(pixel(hatched, 48, 0)).toEqual(pixel(plain, 48, 0))
  })

  it('hatches unreachable floor and raised tops under opaque props and actors', () => {
    const room: RoomPlacement = { ...map,
      props: [{ name: 'table', x: 8, y: 5, pass: 'block', order: 0 }],
      actors: [{ asset: 'actor', at: projectHeight(map, [10.5, 5.5]), scale: 1, order: 1, tag: '' }] }
    const ground = roomImage(...room.ground.size)
    for (let i = 0; i < ground.data.length; i += 4) ground.data.set([115, 90, 70, 255], i)
    const object = roomImage(1, 1)
    object.data.set([51, 68, 85, 255])
    const props = { table: { image: object, anchor: [0, 6] as Point, footprint: [1, 1] as Point } }
    const sprites = roomSprites(room, props, { actor: { image: object, anchor: [0, 0], file: '', visibleBounds: null } })
    const render = (cells?: Point[]) => {
      const frame = roomFrame(ground, room, sprites, {}, cells)
      const { image, geometry } = roomPreview(frame.ground, frame.sprites)
      return ([x, y]: Point) => {
        const i = ((y + geometry.origin[1]) * image.width + x + geometry.origin[0]) * 4
        return [...image.data.subarray(i, i + 4)]
      }
    }
    const plain = render()
    const hatched = render([[8, 5], [10, 5]])
    for (const sprite of sprites) {
      const red = Array.from({ length: 8 }, (_, i) => hatched([sprite.x + i + 1, sprite.y])[0])
      expect(Math.max(...red) - Math.min(...red)).toBeGreaterThan(100)
      expect(hatched([sprite.x, sprite.y])).toEqual([...object.data])
    }
    const reachable = projectHeight(map, [11.5, 5.5])
    expect(hatched(reachable)).toEqual(plain(reachable))
  })

  it('projects fractional 18px treads and hits them with the original ground coordinate', () => {
    const stair = heightTileSurfaces(layout(map18)).find(({ cell }) => cell.join() === '7,7')!
    const tops = stair.surfaces.flatMap((surface) => surface.kind === 'top' ? [{ height: surface.height, points: surface.points }] : [])
    expect(tops).toEqual(expected.treads18)
    expect(projectHeight(map, [6.5, 4.5], 16)).toEqual([224, 72])
    expect(hitRoomHeight(tiles, [224, 72])).toEqual({ cell: [6, 4], ground: [224, 88] })
  })

  it('tests exact vertex crossings in both directions, stairs, and the blocked landing', () => {
    expect(grid.closedEdges()).toEqual(expected.closedEdges)
    for (const { at, height } of expected.heightSamples) expect(grid.at(projectHeight(map, at as Point))).toBe(height)
    for (const { from, to, open } of expected.movements) {
      const a = projectHeight(map, from as Point), b = projectHeight(map, to as Point)
      expect(grid.canMove(a, b), from.join()).toBe(open)
      expect(grid.canMove(b, a), to.join()).toBe(open)
    }
  })

  it('keeps the bright middle column of a box corner off the right face of a raised tile', () => {
    const t = map.tileSize, ground = roomImage(...map.ground.size)
    const corner = roomImage(t, 2 * t)
    for (let y = 0; y < corner.height; y++) for (let x = 0; x < t; x++) {
      corner.data.set([x, 0, 0, 255], (y * t + x) * 4)
    }
    const set = { height: 48, lowHeight: 4, box: { variants: [] }, high: { 8: corner }, low: {}, masks: {}, fallback: 0 }
    const { sprites } = roomHeightImages(ground, map, { [map.heightFaces]: set })
    const columns = new Set<number>()
    for (const { image } of sprites) {
      for (let i = 0; i < image.data.length; i += 4) columns.add(image.data[i])
    }
    expect(columns.has(t / 2 - 1)).toBe(true)
    expect(columns.has(t / 2 + 1)).toBe(true)
    expect(columns.has(t / 2)).toBe(false)
  })

  it.each([['map.json', map32], ['map-18.json', map18]] as const)('matches Python preview pixels for %s', (file, fixture) => {
    const map = layout(fixture)
    const room = { ...map, actors: map.actors.map((actor) => ({ ...actor, scale: 1.5 })),
      brightness: 70 }
    const ground = roomImage(...room.ground.size)
    for (let y = 0; y < ground.height; y++) for (let x = 0; x < ground.width; x++) {
      const [a, b] = unprojectHeight(room, [x + 0.5, y + 0.5])
      if (a >= 0 && a < room.size[0] && b >= 0 && b < room.size[1]) {
        ground.data.set(x % 2 ? [96, 80, 64, 255] : [80, 64, 48, 255], (y * ground.width + x) * 4)
      }
    }
    const corner = roomImage(room.tileSize, room.tileSize)
    for (let i = 0; i < corner.data.length; i += 4) corner.data.set([71, 60, 49, 255], i)
    const actor = roomImage(16, 4)
    for (let i = 0; i < actor.data.length; i += 4) actor.data.set([255, (i / 4 % actor.width) * 16, 0, 255], i)
    const walls = { [room.heightFaces]: { lowHeight: room.heightStep, height: room.tileSize,
      masks: { 65: 0 }, fallback: 0, high: {}, low: { 0: corner } } }
    const actors = Object.fromEntries(room.actors.map(({ asset }) => [asset,
      { image: actor, anchor: [1, 3] as Point, file: '', visibleBounds: null }]))
    const frame = roomFrame(ground, room, roomSprites(room, {}, actors), walls)
    const { image, geometry } = roomLitPreview(frame.ground, ground, room, frame.sprites)

    expect([geometry, createHash('sha256').update(image.data).digest('hex')]).toEqual(expected.heightPreview[file])
  })

  it('keeps actors at ground coordinates and sorts them by their raised surfaces', () => {
    const actors = map.actors.map(({ asset, at, order }) => {
      const height = grid.at(at)
      const foot = [at[0], at[1] - height]
      const sortY = heightSortY(at[1], height)
      expect({ height, foot, sortY })
        .toEqual(expected.actors32[asset as keyof typeof expected.actors32])
      return { name: asset, sortY, order }
    })
    const sorted = [
      ...actors,
      ...tiles.filter(({ cell }) => cell.join() === '3,3').map(({ sortY }) => ({ name: `cliff_${sortY}`, sortY, order: -1 })),
      { name: 'wall_3_8', sortY: projectHeight(map, [3.5, 8.5])[1], order: -1 },
      { name: 'stairs_7_7', sortY: tiles.find(({ cell }) => cell.join() === '7,7')!.sortY, order: -1 },
      { name: 'plateau_7_5', sortY: tiles.find(({ cell }) => cell.join() === '7,5')!.sortY, order: -1 }
    ].sort((a, b) => a.sortY - b.sortY || a.order - b.order)
    expect(sorted.map(({ name }) => name)).toEqual(expected.drawingOrder32)
  })
})
