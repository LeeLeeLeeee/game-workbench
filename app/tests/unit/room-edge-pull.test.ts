// W181: a room made larger or smaller by one of its edges.
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createBlankRoom, openRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { keptCells, pulledCells, pullRoom } from '../../src/renderer/assets/maker/RoomEdgePull'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import type { RoomPlacement } from '../../src/shared/maker/room'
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

describe('pulling an edge inward', () => {
  it('only shortens ground that goes on, without asking', () => {
    const { placement, asks, cut } = pull(sideRoom(), 'right', -4)
    expect([asks, cut]).toEqual([false, []])
    expect(placement.exits.map(({ cell }) => cell)).toEqual([[0, 9], [15, 9]])
  })

  it('names what it would take away', () => {
    expect(pull(sideRoom(), 'right', -10)).toMatchObject({ asks: true, cut: [{ kind: '소품', cell: [10, 9], name: 'box' }] })
    expect(pull(sideRoom(), 'left', 0 - 6)).toMatchObject({ asks: true, cut: [{ kind: '캐릭터', cell: [5, 9], name: 'bat' }] })
    expect(pull(sideRoom(), 'left', -8).cut.map(({ kind }) => kind)).toEqual(['모닥불', '캐릭터'])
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

  it.each([[1, true], [127, true], [0, false], [128, false], [1.5, false]])('reads a line %s: %s', (line, reads) => {
    const room = readPlacement(game, name)
    writeFileSync(placementPath(game, name), JSON.stringify({ ...room, resizeChanges: [{ split: [line, 6], added: [1, 0] }] }))
    const read = () => openRoom(game, name)
    if (reads) expect(read().placement.resizeChanges).toEqual([{ split: [line, 6], added: [1, 0] }])
    else expect(read).toThrow('방 크기를 바꾼 기록을 읽을 수 없습니다.')
  })
})
