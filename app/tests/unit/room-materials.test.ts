import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { writeJsonAtomic } from '../../src/main/infra/jsonStore'
import { makeDisplayName } from '../../src/main/maker/management'
import { createRoom, openRoom } from '../../src/main/maker/roomEditor'
import { copyWallRoom, registeredRoomPath, wallRoom } from '../fixtures/rooms'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

let game: string

beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-room-materials-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('inherits material choices and optionally copies only the source perimeter', () => {
  copyWallRoom(resolve('.'), game)
  const original = openRoom(game, wallRoom).placement
  const walls = original.walls.map((row, y) => row.map((_, x) => {
    if (y === 0 && x !== 3 && x !== 4 && x !== 6 || x === 0 || x === 4 && y === 4) return 'gray_wall'
    if (y === 7 || x === 7) return 'gray_wall:low'
    return null
  }))
  const wallPieces = walls.map((row) => row.map((wall) => wall ? 0 : -1))
  const source = {
    ...original, walls, wallPieces,
    wallSets: [{ name: 'gray_wall', height: 18, lowHeight: 8 }],
    props: [{ name: 'gray_door', x: 4, y: 3 }],
    exits: [{ id: 'door', cell: [3, 0], frame: 'gray_door' }, { id: 'other_door', cell: [4, 0] }]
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
  expect(room.placement.walls[0].slice(4, 7)).toEqual(['gray_wall', 'gray_wall', 'gray_wall'])
  expect(room.placement.walls[0][9]).toBeNull()
  expect(room.placement.walls[0][0]).toBe('gray_wall')
  expect(room.placement.walls[8][10]).toBe('gray_wall:low')
  expect(room.placement.walls.slice(1, -1).every((row) => row.slice(1, -1).every((wall) => wall === null))).toBe(true)
  expect(room.placement.wallPieces[8][10]).toBeGreaterThanOrEqual(0)
  expect(room.placement.pass[0][0]).toBe('#')
  expect(room.placement.pass[0][4]).toBe('#')
  expect(room.placement.pass[0][9]).toBe('.')
  expect(room.placement).toMatchObject({ props: [], actors: [], exits: [] })
})

it('uses the next free display number even when the source title accumulated numbers', () => {
  copyWallRoom(resolve('.'), game)
  writeJsonAtomic(join(registeredRoomPath(game, wallRoom), 'asset.json'), {
    version: 1, kind: 'map', displayName: '서고 첫 방 2 2'
  })
  expect(createRoom(game, wallRoom, 'archive_two', [8, 8], '서고 첫 방 2').ok).toBe(true)
  expect(createRoom(game, wallRoom, 'archive_three', [8, 8]).ok).toBe(true)
  expect(makeDisplayName(game, 'archive_three')).toBe('서고 첫 방 3')
  expect(createRoom(game, wallRoom, 'archive_four', [8, 8]).ok).toBe(true)
  expect(makeDisplayName(game, 'archive_four')).toBe('서고 첫 방 4')
})
