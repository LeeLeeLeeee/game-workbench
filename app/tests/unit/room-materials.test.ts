import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { writeJsonAtomic } from '../../src/main/infra/jsonStore'
import { createRoom, openRoom } from '../../src/main/maker/roomEditor'
import { copyWallRoom, registeredRoomPath, wallRoom } from '../fixtures/rooms'

let game: string

beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-room-materials-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('inherits material choices and optionally copies only the source perimeter', () => {
  copyWallRoom(resolve('.'), game)
  const original = openRoom(game, wallRoom).placement
  const walls = original.walls.map((row, y) => row.map((_, x) => {
    if (y === 0 && x !== 3 || x === 0 || x === 4 && y === 4) return 'gray_wall'
    if (y === 7 || x === 7) return 'gray_wall:low'
    return null
  }))
  const wallPieces = walls.map((row) => row.map((wall) => wall ? 0 : -1))
  const source = {
    ...original, walls, wallPieces,
    wallSets: [{ name: 'gray_wall', height: 18, lowHeight: 8 }],
    props: [{ name: 'gray_door', x: 4, y: 3 }],
    exits: [{ id: 'door', cell: [3, 0], frame: 'gray_door' }]
  }
  rmSync(join(game, 'art', 'make', wallRoom), { recursive: true })
  writeJsonAtomic(join(registeredRoomPath(game, wallRoom), 'map.json'), source)

  expect(createRoom(game, wallRoom, 'blank_room', [8, 8])).toEqual({ ok: true })
  const blank = openRoom(game, 'blank_room')
  expect(blank.settings.wallSets).toEqual(['gray_wall'])
  expect(blank.settings.props).toContain('gray_door')
  expect(blank.placement.walls.flat().every((wall) => wall === null)).toBe(true)

  expect(createRoom(game, wallRoom, 'new_room', [11, 9], '', true)).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  expect(room.settings.wallSets).toEqual(['gray_wall'])
  expect(room.placement.walls[0][4]).toBeNull()
  expect(room.placement.walls[0][0]).toBe('gray_wall')
  expect(room.placement.walls[8][10]).toBe('gray_wall:low')
  expect(room.placement.walls.slice(1, -1).every((row) => row.slice(1, -1).every((wall) => wall === null))).toBe(true)
  expect(room.placement.wallPieces[8][10]).toBeGreaterThanOrEqual(0)
  expect(room.placement.pass[0][0]).toBe('#')
  expect(room.placement.pass[0][4]).toBe('.')
  expect(room.placement).toMatchObject({ props: [], actors: [], exits: [] })
})
