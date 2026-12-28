import { expect, it } from 'vitest'
import { added, flatRectangle, threatenedItems, timedAreas, timedLabel } from '../../src/renderer/assets/maker/roomEdits'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { writeMapOutput } from '../../src/shared/maker/map'
import { roomCellFoot, type RoomPlacement, type RoomPropImage } from '../../src/shared/maker/room'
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

it('starts only newly placed side-view platforms with platform passage', () => {
  const prop = { ...ice, platform: true }
  expect(place(prop, 'side').map(p => p.pass)).toEqual([undefined, 'block', 'platform'])
  expect(place(prop, 'top-down')[2].pass).toBeUndefined()
  expect(place(ice, 'side')[2].pass).toBeUndefined()
})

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

it('lays a whole strip in one edit and groups equal times across shared edges and corners', () => {
  const map = blankRoom({ view: 'quarter', tileSize: 32, size: [32, 32] }, {}, null)
  const strip = flatRectangle(map, 'ice', ice, [22, 20], [9, 19])!
  expect(map.props).toHaveLength(0)
  expect(strip.props).toHaveLength(28)
  expect(strip.props.every(p => p.pass === 'walk' && p.change?.to === 'broken')).toBe(true)
  expect(flatRectangle(strip, 'ice', ice, [9, 19], [22, 19])!.props).toEqual(strip.props)
  const timed = (x: number, y: number, seconds: number) => ({ name: 'ice', x, y, timedChange: { to: 'broken' as const, seconds } })
  const props = strip.props.map(p => timed(p.x, p.y, 8))
  props.push(timed(8, 18, 8), timed(9, 18, 22), timed(10, 18, 22))
  const areas = timedAreas({ ...strip, props }, { ice: [1, 1] })
  expect(areas.map(a => [a.seconds, a.area.length])).toEqual([[8, 29], [22, 2]])
  const centers = new Map(props.map((p, i) => [i, [p.x * 12, p.y * 6] as [number, number]]))
  const bounds = { width: 400, height: 200 }
  // The quarter cells do not line up with these made-up middles. Leave only the middles to choose from.
  const onStage = (): [number, number] => [-1, -1]
  const first = timedLabel(areas[0], centers, [], bounds, 32, 20, onStage)!
  const second = timedLabel(areas[1], centers, [first], bounds, 32, 20, onStage)!
  expect(second.x + second.width).toBeLessThan(first.x)
  expect(timedLabel(areas[0], centers, [first], bounds, 32, 20, onStage)).not.toEqual(first)
  expect(timedLabel(areas[0], centers, [{ x: 0, y: 0, ...bounds }], bounds, 32, 20, onStage)).toBeUndefined()
})

it('소품이 바뀌면 위험하거나 막히는 칸의 열쇠와 아이템만 알리고 옮기지 않는다', () => {
  const map = blankRoom({ view: 'quarter', tileSize: 32, size: [12, 12] }, {}, null)
  const pickup = (x: number) => ({ at: roomCellFoot(map, [x, 4]), asset: 'star', order: 0 })
  map.items = [{ ...pickup(3), role: 'key' }, pickup(5), pickup(6), { ...pickup(2), pickup: false }]
  const before = structuredClone(map.items)
  const check = () => threatenedItems(map, { ice: [2, 1] })
  expect(check()).toEqual([])
  map.props = [{ name: 'ice', x: 2, y: 4, timedChange: { to: 'broken', seconds: 8, pass: 'hazard' } },
    { name: 'gate', x: 5, y: 4, pass: 'walk', change: { to: 'broken', pass: 'block' } }]
  expect(check()).toEqual([{ index: 0, cell: [3, 4], key: true, seconds: 8, pass: 'hazard' },
    { index: 1, cell: [5, 4], key: false, pass: 'block' }])
  map.passEdits = [{ x: 3, y: 4, pass: 'walk' }]
  map.walls[4][5] = 'stone'
  expect(check()).toEqual([])
  expect(map.items).toEqual(before)
})

it('이미 위험하거나 막힌 칸, 나중에 놓은 소품이 통행을 정하는 칸은 알리지 않는다', () => {
  const map = blankRoom({ view: 'quarter', tileSize: 32, size: [12, 12] }, {}, null)
  map.items = [{ at: roomCellFoot(map, [3, 4]), asset: 'star', order: 0 }]
  const count = (...props: RoomPlacement['props']) => threatenedItems(writeMapOutput({ ...map, props }, {}) as RoomPlacement, {}).length
  const at = { x: 3, y: 4 }
  const melts = { name: 'ice', ...at, pass: 'walk' as const, timedChange: { to: 'broken' as const, seconds: 8, pass: 'hazard' as const } }
  const bridge = { name: 'bridge', ...at, pass: 'walk' as const }
  expect(count(bridge, melts)).toBe(1)
  expect(count(melts, bridge)).toBe(0)
  expect(count({ ...melts, pass: 'hazard' })).toBe(0)
  expect(count({ name: 'gate', ...at, pass: 'block', blockBy: 'collision', change: { to: 'open', pass: 'block' } })).toBe(0)
  expect(count({ ...melts, x: 6 })).toBe(0)
  expect(count({ ...melts, timedChange: undefined })).toBe(0)
})

it('여러 시각은 숫자와 색으로 나누고 때리면 바뀌는 소품은 그대로 둔다', () => {
  const map = blankRoom({ view: 'quarter', tileSize: 32, size: [32, 32] }, {}, null)
  map.props = [8, 22, 34, 39, 45, 59, 60, 8].map((seconds, i) => ({
    name: 'ice', x: i * 2, y: 1, timedChange: { to: 'broken', seconds },
  }))
  map.props.push({ name: 'pot', x: 16, y: 1, change: { to: 'broken' } },
    { ...map.props[0], x: 17, change: { to: 'broken' } })
  const before = structuredClone(map)
  const areas = timedAreas(map, { ice: [2, 1], pot: [1, 1] })
  expect(areas.map(a => a.seconds)).toEqual([8, 22, 34, 39, 45, 59, 60, 8])
  expect(new Set(areas.map(a => a.color)).size).toBe(7)
  expect(areas[0].color).toEqual(areas[7].color)
  expect(areas[0].outline.match(/M/g)).toHaveLength(6)
  expect(map).toEqual(before)
})

it('큰 소품의 가운데를 캐릭터가 가려도 남은 칸에 시각을 적는다', () => {
  const map = blankRoom({ view: 'top-down', tileSize: 32, size: [32, 32] }, {}, null)
  map.props = [{ name: 'raft', x: 2, y: 3, timedChange: { to: 'broken', seconds: 8 } }]
  const [area] = timedAreas(map, { raft: [6, 4] })
  const hero = { x: 144, y: 128, width: 32, height: 64 }
  const box = timedLabel(area, new Map([[0, [160, 160]]]), [hero], { width: 640, height: 480 }, 32, 20, at => at)!
  expect(box.x + box.width <= hero.x || box.x >= hero.x + hero.width).toBe(true)
  expect(box.x >= 64 && box.y >= 96 && box.x + box.width <= 256 && box.y + box.height <= 224).toBe(true)
})

it('테두리는 옆뷰, 탑뷰, 쿼터뷰에서 큰 소품의 칸과 맞고 높이가 다른 칸 사이에도 그린다', () => {
  const box = (path: string) => {
    const points = [...path.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(([, x, y]) => [+x, +y])
    const xs = points.map(p => p[0]), ys = points.map(p => p[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  const timedChange = { to: 'broken' as const, seconds: 8 }
  for (const view of ['side', 'top-down', 'quarter'] as const) {
    const map = blankRoom({ view, tileSize: 32, size: [16, 12] }, {}, null)
    for (const swapFootprint of [false, true]) {
      map.props = [{ name: 'raft', x: 4, y: 3, timedChange, ...(swapFootprint && { swapFootprint }) }]
      const [w, h] = swapFootprint ? [2, 3] : [3, 2]
      const [area] = timedAreas(map, { raft: [3, 2] })
      expect(area.area).toHaveLength(6)
      expect(area.outline.match(/M/g)).toHaveLength(10)
      expect(box(area.outline)).toEqual(view === 'quarter'
        ? [(4 - 3 - h + 12) * 16, 7 * 8, (4 + w - 3 + 12) * 16, (7 + w + h) * 8]
        : [128, 96, 128 + w * 32, 96 + h * 32])
    }
  }
  const flat = blankRoom({ view: 'quarter', tileSize: 32, size: [16, 12] }, {}, null)
  const heights = Array.from({ length: 12 }, (_, y) => Array.from({ length: 16 }, (_, x) => y === 3 && x === 5 ? '1' : '0').join(''))
  const map = { ...flat, version: 3, heightStep: 16, heights, stairs: [], heightFaces: '',
    props: [4, 5].map(x => ({ name: 'ice', x, y: 3, timedChange })) } as unknown as RoomPlacement
  const [area] = timedAreas(map, { ice: [1, 1] })
  expect(area.outline.match(/M/g)).toHaveLength(8)
})
