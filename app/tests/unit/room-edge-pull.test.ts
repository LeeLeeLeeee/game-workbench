// W181: a room made larger or smaller by one of its edges.
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createBlankRoom, openRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { keptCells, pulledCells, pullRoom } from '../../src/renderer/assets/maker/RoomEdgePull'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import type { RoomPlacement } from '../../src/shared/maker/room'
import type { MapSettings } from '../../src/shared/maker/map'
import { registeredRoomGround } from '../../src/shared/maker/roomGround'
import { popupPlace } from '../../src/renderer/assets/maker/RoomStageParts'
import { fighterBox } from '../../src/renderer/assets/maker/RoomFighterControls'
import { RoomResizeNotice } from '../../src/renderer/assets/maker/RoomResizeDialog'
import { copyRoomExample, placementPath, readPlacement } from '../fixtures/rooms'

const actor = (asset: string, x: number, y: number, order: number): RoomPlacement['actors'][number] => ({ asset, at: [x, y], scale: 1, tag: 'enemy', order })
function sideRoom(extra: Partial<RoomPlacement> = {}): RoomPlacement {
  const room = blankRoom({ view: 'side', size: [20, 12], tileSize: 16 }, {}, 'right')
  return { ...room, exits: [{ id: 'exit_1', cell: [0, 9], link: { room: 'b', exit: 'exit_1' } }, { id: 'exit_2', cell: [19, 9] }],
    props: [{ name: 'box', x: 10, y: 9, order: 1 }], actors: [actor('bat', 5 * 16 + 8, 160, 2)], rest: [8 * 16 + 8, 160],
    pictures: [{ id: 'sky', file: 'pictures/sky.png', at: [0, 0], layer: 'back', order: 0 }], ...extra } as RoomPlacement
}
const pull = (room: RoomPlacement, side: 'left' | 'right' | 'top' | 'bottom', cells: number) => pullRoom(room, { side, cells }, {}, {})

describe('pulling an edge outward', () => {
  it('takes the door at the right edge along, carries the ground on and leaves the rest in place', () => {
    const room = sideRoom()
    const { placement, asks } = pull(room, 'right', 4)
    expect(asks).toBe(false)
    expect(placement.size).toEqual([24, 12])
    expect(placement.exits.map(({ cell }) => cell)).toEqual([[0, 9], [23, 9]])
    expect(placement.terrain.map((row) => new Set(row).size)).toEqual(Array(12).fill(1))
    expect([placement.props[0].x, placement.actors[0].at, placement.rest, placement.pictures?.[0].at]).toEqual([10, [88, 160], [136, 160], [0, 0]])
  })

  it('moves everything but the left door when the left edge goes out', () => {
    const { placement } = pull(sideRoom(), 'left', 3)
    expect(placement.exits.map(({ id, cell, link }) => [id, cell, link?.room])).toEqual([['exit_1', [0, 9], 'b'], ['exit_2', [22, 9], undefined]])
    expect([placement.props[0].x, placement.actors[0].at, placement.rest, placement.pictures?.[0].at]).toEqual([13, [136, 160], [184, 160], [48, 0]])
  })

  it('moves everything down when the top edge goes out', () => {
    const { placement } = pull(sideRoom(), 'top', 2)
    expect(placement.exits.map(({ cell }) => cell)).toEqual([[0, 11], [19, 11]])
    expect([placement.props[0].y, placement.actors[0].at, placement.pictures?.[0].at]).toEqual([11, [88, 192], [0, 32]])
  })

  it('keeps one wall at the pulled edge of a walled room', () => {
    const plain = blankRoom({ view: 'top-down', size: [10, 8], tileSize: 16 }, {}, 'right')
    const walls = plain.walls.map((row, y) => row.map((_, x) => x === 0 || y === 0 || x === 9 || y === 7 ? 'stone:high' : null))
    const { placement } = pull({ ...plain, walls, exits: [] }, 'right', 3)
    expect(placement.walls[3].flatMap((wall, x) => wall ? [x] : [])).toEqual([0, 12])
    expect(placement.walls[0].every(Boolean)).toBe(true)
  })
})

// W194: a floor and platforms painted as passage only, as in a room whose ground is one picture.
describe('ground at the pulled edge', () => {
  const cells = (pass: 'block' | 'platform', columns: [number, number], rows: number[]) => rows.flatMap((y) =>
    Array.from({ length: columns[1] - columns[0] + 1 }, (_, i) => ({ x: columns[0] + i, y, pass })))
  const painted = (passEdits: RoomPlacement['passEdits'], extra: Partial<RoomPlacement> = {}) => {
    const room = sideRoom({ exits: [], ...extra })
    return { ...room, terrain: room.terrain.map((row) => row.map(() => room.terrain[0][0])), passEdits }
  }
  const row = (room: RoomPlacement, y: number) => room.pass[y]

  it('runs the floor on, leaves the platform, the prop and the enemy at the edge where they are', () => {
    const room = painted([...cells('block', [0, 19], [10, 11]), ...cells('platform', [15, 19], [5])],
      { props: [{ name: 'box', x: 19, y: 9, order: 1 }] as RoomPlacement['props'], actors: [actor('bat', 18 * 16 + 8, 160, 2)] })
    const right = pull(room, 'right', 10).placement
    expect(row(right, 10)).toBe('#'.repeat(30))
    expect(row(right, 5)).toBe('.'.repeat(15) + '=====' + '.'.repeat(10))
    expect([right.props[0].x, right.actors[0].at]).toEqual([19, [296, 160]])
    const left = pull({ ...room, passEdits: [...cells('block', [0, 19], [10, 11]), ...cells('platform', [0, 3], [5])] }, 'left', 4).placement
    expect(row(left, 10)).toBe('#'.repeat(24))
    expect(row(left, 5)).toBe('....====' + '.'.repeat(16))
    expect(left.props[0].x).toBe(23)
  })

  it('takes a wall drawn on the last column along with its door', () => {
    const room = painted([...cells('block', [0, 19], [10, 11]), ...cells('block', [19, 19], [0, 1, 2, 3, 4, 5, 6, 7, 8])], { exits: [{ id: 'exit_1', cell: [19, 9] }] })
    const { placement } = pull(room, 'right', 3)
    expect([3, 9, 10].map((y) => row(placement, y))).toEqual(['.'.repeat(22) + '#', '.'.repeat(23), '#'.repeat(23)])
    expect(placement.exits[0].cell).toEqual([22, 9])
  })

  it('runs the platform on under a door at the edge', () => {
    const room = painted(cells('platform', [15, 19], [5]), { exits: [{ id: 'exit_1', cell: [19, 4] }] })
    expect(row(pull(room, 'right', 3).placement, 5)).toBe('.'.repeat(15) + '='.repeat(8))
  })

  it('keeps a floor one row high and what stands on it when the bottom goes down', () => {
    const { placement } = pull(painted(cells('block', [0, 19], [11]), { actors: [actor('bat', 88, 176, 2)] }), 'bottom', 2)
    expect([10, 11, 12, 13].map((y) => row(placement, y)[0])).toEqual(['.', '#', '#', '#'])
    expect(placement.actors[0].at).toEqual([88, 176])
  })

  it.each(['left', 'right', 'top', 'bottom'] as const)('gives the same room back when the %s edge returns', (side) => {
    const room = painted([...cells('platform', [15, 19], [5]), ...cells('block', [19, 19], [0, 1, 2]), ...cells('block', [0, 19], [10, 11])],
      { exits: [{ id: 'exit_1', cell: [0, 9] }, { id: 'exit_2', cell: [19, 9] }], props: [{ name: 'box', x: 19, y: 9, order: 1 }, { name: 'box', x: 0, y: 9, order: 2 }] as RoomPlacement['props'] })
    const back = pull(pull(room, side, 2).placement, side, -2)
    expect(back.asks).toBe(false)
    expect(back.placement.pass).toEqual(pull(room, side, 0).placement.pass)
    expect([back.placement.terrain, back.placement.props, back.placement.exits, back.placement.actors, back.placement.rest]).toEqual(
      [room.terrain, room.props, room.exits, room.actors, room.rest])
  })

  it.each([3, -3])('leaves the registered ground picture under the floor that stays (%i)', (cells) => {
    const room = sideRoom({ exits: [], props: [], actors: [], rest: undefined, tilesets: [] })
    const [air, floor] = [room.terrain[0][0], room.terrain[11][0]], t = room.tileSize
    const terrain = room.terrain.map((line, y) => line.map((_, x) => y > 9 || x === 19 ? floor : air))
    const before = { ...room, terrain, passEdits: [] }
    // Every cell of the picture has its own color.
    const picture = { width: 20 * t, height: 12 * t, data: new Uint8Array(20 * t * 12 * t * 4) }
    for (let y = 0; y < 12 * t; y++) for (let x = 0; x < 20 * t; x++) picture.data.set([Math.floor(x / t) + 1, Math.floor(y / t) + 1, 9, 255], (y * 20 * t + x) * 4)
    const { placement } = pull(before, 'right', cells)
    const image = registeredRoomGround({ tileSize: t, view: 'side', size: placement.size } as MapSettings, placement,
      { ...picture, hiddenTerrains: [], side: { size: before.size, terrain, terrains: before.terrains } })!
    const from = (x: number, y: number) => { const i = (y * t * image.width + x * t) * 4; return [image.data[i] - 1, image.data[i + 1] - 1] }
    const last = placement.size[0] - 1
    expect([from(0, 11), from(15, 11), from(last, 11), from(last, 5)]).toEqual([[0, 11], [15, 11], [Math.min(last, 19), 11], [19, 5]])
  })

  it('asks before a painted floor is cut away', () => {
    const room = painted(cells('block', [0, 19], [10, 11]), { props: [], actors: [], rest: undefined })
    expect([pull(room, 'bottom', -1).asks, pull(room, 'bottom', -2).asks]).toEqual([false, true])
  })
})

describe('pulling an edge inward', () => {
  it('only shortens ground that goes on, without asking', () => {
    const { placement, asks, cut } = pull(sideRoom(), 'right', -4)
    expect([asks, cut]).toEqual([false, []])
    expect(placement.exits.map(({ cell }) => cell)).toEqual([[0, 9], [15, 9]])
  })

  it('names what it would take away', () => {
    expect(pull(sideRoom(), 'right', -10)).toMatchObject({ asks: true, cut: [{ kind: '소품', cell: [10, 9], name: 'box' }] })
    expect(pull(sideRoom(), 'left', 0 - 6)).toMatchObject({ asks: true, cut: [{ kind: '캐릭터', cell: [5, 9], name: 'bat' }] })
    expect(pull(sideRoom(), 'left', -9).cut.map(({ kind }) => kind)).toEqual(['모닥불', '캐릭터'])
  })

  it('asks when a drawn piece of ground is cut', () => {
    const room = sideRoom({ props: [], actors: [], rest: undefined })
    const terrain = room.terrain.map((row) => [...row])
    terrain[5][15] = terrain[11][0]
    expect(pull({ ...room, terrain }, 'right', -3)).toMatchObject({ drawn: false, asks: false })
    expect(pull({ ...room, terrain }, 'right', -5)).toMatchObject({ drawn: true, asks: true })
  })
})

it('turns a pointer into cells along the edge and stops at the sizes a room can have', () => {
  const room = sideRoom()
  expect(pulledCells(room, 'right', 70, 500, 2)).toBe(2)
  expect(pulledCells(room, 'left', -70, 0, 2)).toBe(2)
  expect(pulledCells(room, 'top', 0, 45, 1)).toBe(-3)
  expect(pulledCells({ ...room, view: 'quarter' }, 'right', 32, 16, 1)).toBe(4)
  expect([keptCells(room, 'right', -50), keptCells(room, 'right', 500)]).toEqual([-12, 108])
})

describe('the record of a pull', () => {
  let game = '', name = ''
  beforeEach(() => {
    game = mkdtempSync(join(tmpdir(), 'wb-edge-pull-'))
    copyRoomExample(join(__dirname, '../..'), game)
    const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [20, 12] }, 'right')
    if (!made.ok) throw new Error(made.message)
    name = made.room
  })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

  it('is saved and read again for an edge at the first line', () => {
    const room = openRoom(game, name)
    const next = pull(pull(room.placement, 'left', 2).placement, 'top', 3).placement
    expect(saveRoom(game, name, randomUUID(), room.revision, next, false)).toMatchObject({ ok: true })
    expect(openRoom(game, name).placement).toMatchObject({ size: [22, 15], resizeChanges: [{ split: [1, 6] }, { split: [11, 1] }] })
  })

  it('is one line for an edge moved cell by cell, and says what goes along', () => {
    const step = (room: RoomPlacement, ...sides: ['left' | 'right', number][]) => sides.reduce((now, [side, cells]) => pull(now, side, cells).placement, room)
    const plain = sideRoom({ props: [], actors: [], rest: undefined })
    const once = step(plain, ['right', 4]), slowly = step(plain, ['right', 1], ['right', 1], ['right', 2])
    expect(slowly).toEqual(once)
    expect(step(plain, ['right', -4]).resizeChanges).toEqual(step(plain, ['right', -1], ['right', -3]).resizeChanges)
    expect(step(plain, ['right', 2], ['left', 1], ['right', 1], ['right', -1]).resizeChanges).toHaveLength(4)
    const said = (room: RoomPlacement) => renderToStaticMarkup(createElement(RoomResizeNotice, { size: room.size, changes: room.resizeChanges! })).match(/<li[^>]*>(.*?)<\/li>/)?.[1]
    expect([said(once), said(step(plain, ['left', 3])), said(step(plain, ['right', -4]))]).toEqual([
      '가장자리 · 가로 19번의 문과 벽만 +4칸 이동 · 세로 그대로', '가장자리 · 가로 0번의 문과 벽은 그대로, 나머지 +3칸 이동 · 세로 그대로',
      '가장자리 · 가로 16–19번 삭제, 19번의 문과 벽만 -4칸 이동 · 세로 그대로'])
  })

  it.each([[1, true], [127, true], [0, false], [128, false], [1.5, false]])('reads a line %s: %s', (line, reads) => {
    const room = readPlacement(game, name)
    writeFileSync(placementPath(game, name), JSON.stringify({ ...room, resizeChanges: [{ split: [line, 6], added: [1, 0] }] }))
    const read = () => openRoom(game, name)
    if (reads) expect(read().placement.resizeChanges).toEqual([{ split: [line, 6], added: [1, 0] }])
    else expect(read).toThrow('방 크기를 바꾼 기록을 읽을 수 없습니다.')
  })
})

it('keeps the short controls below the fighter and puts details outside the health and speed handles', () => {
  const stage = { width: 1432, height: 607 }
  const left = { x: 404, y: 215, width: 218, height: 140 }
  const right = { ...left, x: stage.width - left.x - left.width }
  const quick = { width: 296, height: 88 }, details = { width: 344, height: 530 }
  const place = (box: typeof left, size: typeof quick) => popupPlace(box, size, stage, null, undefined, true)
  expect(place(left, quick).top).toBeGreaterThan(left.y + left.height)
  expect(place(left, details).left + details.width).toBeLessThan(left.x)
  expect(place(right, details).left).toBeGreaterThan(right.x + right.width)
  const atEdge = { ...left, x: 2 }
  expect(place(atEdge, details).left).toBeGreaterThan(atEdge.x + atEdge.width)
})

it('leaves an enemy, its health and speed numbers and the corner buttons uncovered anywhere in the room, up to 4x', () => {
  type Box = { x: number; y: number; width: number; height: number }
  const meet = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
  const covered: string[] = []
  for (const stage of [{ width: 1432, height: 607 }, { width: 1272, height: 479 }]) {
    const corner = { x: stage.width - 172, y: stage.height - 40, width: 160, height: 28 }
    for (const sprite of [40, 160]) for (const hp of [40, 140]) for (const size of [{ width: 296, height: 88 }, { width: 344, height: 530 }]) {
      for (let x = 0; x <= stage.width - sprite; x += 8) for (let y = 0; y <= stage.height - sprite; y += 8) {
        const box = { x, y, width: sprite, height: sprite }, middle = x + sprite / 2
        // Where RoomFighterControls draws the numbers.
        const health = { x: Math.max(4, Math.min(middle - hp / 2, stage.width - hp - 60)) + hp + 10, y: Math.max(6, y - 20) - 5, width: 50, height: 22 }
        const speed = { x: Math.max(4, Math.min(middle, stage.width - 90)), y: Math.min(y + sprite + 6, stage.height - 40) + 20, width: 84, height: 22 }
        const { left, top, maxWidth, maxHeight } = popupPlace(fighterBox(box, stage.width), size, stage, corner, undefined, true)
        const popup = { x: left, y: top, width: Math.min(size.width, maxWidth), height: Math.min(size.height, maxHeight) }
        for (const [name, part] of Object.entries({ box, health, speed, corner })) {
          if (meet(popup, part)) covered.push(`${name} · ${stage.width} · ${sprite}px at ${x},${y} · ${size.height}`)
        }
      }
    }
  }
  expect(covered).toEqual([])
})

it('keeps the buttons of what is picked clear of the open list', () => {
  const stage = { width: 1000, height: 600 }, size = { width: 340, height: 40 }, list = { x: 688, y: 300, width: 300, height: 240 }
  const picked = { x: 900, y: 450, width: 16, height: 16 }
  expect(popupPlace(picked, size, stage)).toMatchObject({ left: 656, top: 400 })
  expect(popupPlace(picked, size, stage, list)).toMatchObject({ left: 344, top: 400 })
  expect(popupPlace({ ...picked, y: 200 }, size, stage, list)).toMatchObject({ left: 656, top: 150 })
})

it('ignores a hidden list and fits expanded details beside the crab and its controls', () => {
  const picked = { x: 404, y: 217, width: 220, height: 140 }
  const stage = { width: 1432, height: 607 }, size = { width: 889, height: 256 }
  const hidden = { x: 0, y: -157, width: 0, height: 0 }
  const { left, top, maxWidth } = popupPlace(picked, size, stage, hidden)
  expect(left).toBeGreaterThan(picked.x + picked.width)
  expect(top).toBeGreaterThanOrEqual(4)
  expect(left + maxWidth).toBeLessThanOrEqual(stage.width - 4)
  expect(popupPlace(picked, size, stage)).toMatchObject({ left, top })
})

it('keeps details below a pick on a narrow stage, with room to scroll', () => {
  const box = { x: 220, y: 130, width: 180, height: 100 }
  const stage = { width: 620, height: 400 }
  const { top, maxHeight } = popupPlace(box, { width: 560, height: 300 }, stage)
  expect(top).toBeGreaterThan(box.y + box.height)
  expect(top + maxHeight).toBeLessThanOrEqual(stage.height - 4)
})

it('settles in one place with every button in reach, wherever the pick is and with the list open or not', () => {
  const meet = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
  type Box = { x: number; y: number; width: number; height: number }
  for (const stage of [{ width: 1432, height: 607 }, { width: 900, height: 500 }]) {
    for (const list of [null, { x: stage.width - 312, y: stage.height - 252, width: 300, height: 240 }]) {
      for (const size of [{ width: 340, height: 40 }, { width: 560, height: 120 }, { width: 889, height: 256 }]) {
        const heightAt = (width: number) => width >= size.width ? size.height : Math.ceil(size.height * size.width / width * 1.15)
        for (const [width, height] of [[16, 16], [32, 48], [220, 140]]) {
          for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
            const box = { x: i / 12 * stage.width - width / 2, y: j / 12 * stage.height - height / 2, width, height }
            const { left, top, maxWidth, maxHeight } = popupPlace(box, size, stage, list, heightAt)
            const shown = { x: left, y: top, width: Math.min(size.width, maxWidth), height: Math.min(maxHeight, heightAt(Math.min(size.width, maxWidth))) }
            const where = JSON.stringify({ stage, list, size, box, shown })
            expect(left >= 4 && top >= 4 && left + shown.width <= stage.width - 4 && top + shown.height <= stage.height - 4, where).toBe(true)
            expect(shown.width >= Math.min(size.width, 340) && shown.height >= 40, where).toBe(true)
            if (list) expect(meet(shown, list), where).toBe(false)
            if (stage.width > 1000) expect(meet(shown, box), where).toBe(false)
          }
        }
      }
    }
  }
})

it('keeps the bar whole over a picture that fills the stage', () => {
  const place = popupPlace({ x: -760, y: -300, width: 2000, height: 1200 }, { width: 560, height: 40 }, { width: 1432, height: 607 })
  expect(place).toMatchObject({ top: 4 })
  expect(place.maxWidth).toBeGreaterThanOrEqual(560)
})

it('keeps a strip’s controls off the hero, the selected ice and the corner buttons', () => {
  const strip = { x: 400, y: 196, width: 200, height: 95 }
  const hero = { x: 609, y: 155, width: 42, height: 50 }
  const corner = { x: 1100, y: 356, width: 170, height: 34 }
  const { left, top } = popupPlace(strip, { width: 334, height: 292 }, { width: 1280, height: 400 }, corner, undefined, true, hero)
  expect(left + 334).toBeLessThan(strip.x)
  expect(top).toBeGreaterThanOrEqual(0)
})
