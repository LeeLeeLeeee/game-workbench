import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editGameMap, readGameMap } from '../../src/main/maker/gameMap'
import { makePlannedRooms, sortPlannedRooms } from '../../src/main/maker/plannedRooms'
import { playRooms } from '../../src/main/maker/playRooms'
import { createBlankRoom } from '../../src/main/maker/roomEditor'
import { newRoomsProblem, type NewRoomsRequest } from '../../src/shared/openRequest'
import type { GameEntry } from '../../src/shared/types'

vi.mock('electron', () => ({ app: { getPath: vi.fn(), getAppPath: () => '.' } }))

let game = ''
let entry: GameEntry
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-planned-rooms-'))
  entry = { id: 'g', path: game, name: '등불지기', godotPath: null }
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\n\n[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  setView('side')
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

const setView = (view: string) => {
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 16 }))
}
const ask = (rooms: NewRoomsRequest['rooms'], doors: [string, string][] = []): NewRoomsRequest =>
  ({ screen: 'new-rooms', folder: game, plan: { id: 'plan-1' }, rooms, doors: doors.map(([a, b]) => ({ a, b })) })
const make = (request: NewRoomsRequest) => {
  const result = makePlannedRooms(entry, request)
  if ('problem' in result) throw new Error(result.problem)
  return result
}
const map = () => readGameMap(game, [480, 270])
const room = (name: string) => map().rooms.find((found) => found.name === name)!
/** Where each door of a room is, and the room it leads to. */
const doors = (name: string) => room(name).layout!.doors.map(({ id, at, links }) => ({ id, at, to: links.map((link) => link.room) }))
const planned = () => JSON.parse(readFileSync(join(game, '.workbench/planned.json'), 'utf8'))
const madeFolders = () => readdirSync(join(game, 'art/make')).filter((name) => name.startsWith('room'))

const three = ask([
  { piece: 'a', name: '입구', at: [0, 0], start: true }, { piece: 'b', name: '촛불 복도', at: [700, 0] }, { piece: 'c', name: '종탑', at: [1400, 0] }
], [['a', 'b'], ['c', 'b']])

it('makes the rooms at once with their names, places, doors, start and marks', () => {
  expect(sortPlannedRooms(entry, three)).toMatchObject({ game: '등불지기', join: [], joined: 0,
    make: [{ name: '입구', size: [480, 272], start: true }, { name: '촛불 복도' }, { name: '종탑' }], doors: [{ a: 'a', b: 'b' }, { a: 'c', b: 'b' }] })
  expect(existsSync(join(game, '.workbench/planned.json'))).toBe(false)
  expect(make(three)).toEqual({ made: 3, doors: 2, notes: [] })
  expect(planned()).toEqual({ version: 1, plan: 'plan-1', rooms: { a: 'room', b: 'room_2', c: 'room_3' } })
  expect(map()).toMatchObject({ positions: { room: [0, 0], room_2: [700, 0], room_3: [1400, 0] }, start: { room: 'room', pending: true } })
  expect(map().rooms.map(({ title }) => title)).toEqual(['입구', '촛불 복도', '종탑'])
  expect(doors('room')).toEqual([{ id: 'exit_1', at: [472, 240], to: ['room_2'] }])
  expect(doors('room_2')).toEqual([{ id: 'exit_1', at: [8, 240], to: ['room'] }, { id: 'exit_2', at: [472, 240], to: ['room_3'] }])
  expect(doors('room_3')).toEqual([{ id: 'exit_1', at: [8, 240], to: ['room_2'] }])
})

it('goes into the game and starts in the room the plan starts in', () => {
  make(three)
  expect(playRooms(game, resolve('../godot/addons/workbench_play'))).toMatchObject({ ok: true, scene: 'res://generated/rooms/room/published.tscn', notes: [],
    rooms: [{ room: 'room' }, { room: 'room_2' }, { room: 'room_3' }] })
})

it('makes only what is missing when asked again, and nothing when all is there', () => {
  make(three)
  expect(sortPlannedRooms(entry, three)).toEqual({ problem: expect.stringContaining('이미 모두 있습니다') })
  const before = doors('room_2')
  const more = ask([...three.rooms, { piece: 'd', name: '지하', at: [2100, 0] }], [['a', 'b'], ['c', 'd']])
  expect(sortPlannedRooms(entry, more)).toMatchObject({ make: [{ piece: 'd' }], join: [{ piece: 'a', name: '입구' }, { piece: 'b' }, { piece: 'c' }], doors: [{ a: 'c', b: 'd' }], joined: 1 })
  expect(make(more)).toEqual({ made: 1, doors: 1, notes: [] })
  expect(doors('room_2')).toEqual(before)
  expect(doors('room_3')[1]).toMatchObject({ at: [472, 240], to: ['room_4'] })
  // A marked room deleted since is made again.
  rmSync(join(game, 'art/make/room_4'), { recursive: true })
  expect(sortPlannedRooms(entry, more)).toMatchObject({ make: [{ piece: 'd' }] })
})

it('joins a room linked by hand without making it or touching the doors it has', () => {
  const own = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 17] }, 'left', '내 방')
  if (!own.ok) throw new Error(own.message)
  editGameMap(game, { kind: 'place', rooms: { room: [50, 60] } }, [480, 270])
  editGameMap(game, { kind: 'end', room: 'room', exit: 'exit_1', end: true }, [480, 270])
  const request = ask([{ piece: 'a', name: '기획의 이름', room: 'room' }, { piece: 'b', name: '새 곳', at: [100, 100] }], [['a', 'b']])
  expect(sortPlannedRooms(entry, request)).toMatchObject({ make: [{ piece: 'b' }], join: [{ piece: 'a', name: '내 방', room: 'room' }] })
  expect(make(request)).toEqual({ made: 1, doors: 1, notes: [] })
  expect(room('room').layout!.doors[0]).toMatchObject({ id: 'exit_1', end: true, links: [] })
  expect(doors('room')[1].to).toEqual(['room_2'])
  // The room there keeps its place; the new one asked for on top of it moves off.
  expect(map().positions.room).toEqual([50, 60])
  expect(map().positions.room_2[1]).toBeGreaterThan(60 + 272)
  expect(planned().rooms).toEqual({ b: 'room_2' })
})

it('makes nothing when a linked room is gone, the plan is another or the mark cannot be read', () => {
  const refused = (request: NewRoomsRequest, reason: string) => {
    expect(makePlannedRooms(entry, request)).toEqual({ problem: expect.stringContaining(reason) })
    expect(madeFolders()).toEqual([])
  }
  refused(ask([{ piece: 'a', name: '입구', room: 'gone' }, { piece: 'b', name: '복도' }]), '아무것도 만들지 않았습니다')
  const file = join(game, '.workbench/planned.json')
  writeFileSync(file, JSON.stringify({ version: 1, plan: 'other', rooms: {} }))
  refused(three, '다른 기획')
  writeFileSync(file, '{')
  refused(three, 'planned.json을 읽을 수 없어')
  expect(readFileSync(file, 'utf8')).toBe('{')
})

it('leaves out a side room door that has no place, and says so', () => {
  const hub = ask([{ piece: 'h', name: '광장', at: [0, 0] }, ...['b', 'c', 'd'].map((piece, index) => ({ piece, name: `방 ${piece}`, at: [700, index * 500] as [number, number] }))],
    [['h', 'b'], ['h', 'c'], ['h', 'd']])
  const before = readdirSync(game, { recursive: true })
  expect(sortPlannedRooms(entry, hub)).toMatchObject({ doors: [{ a: 'h', b: 'b' }, { a: 'h', b: 'c' }], byHand: [{ a: 'h', b: 'd' }] })
  expect(readdirSync(game, { recursive: true })).toEqual(before)
  expect(make(hub)).toEqual({ made: 4, doors: 2, notes: ['문 1개는 놓을 자리가 없어 만들지 않았습니다. 방을 열어 직접 놓으세요: 광장 ↔ 방 d'] })
  expect(doors('room').map(({ at }) => at[0]).sort((a, b) => a - b)).toEqual([8, 472])
  // Asked again, only the door without a place is left: there is nothing to press for.
  expect(sortPlannedRooms(entry, hub)).toEqual({ problem: expect.stringMatching(/이미 모두 있습니다.*광장 ↔ 방 d/) })
})

it('tells of several doors without a place in one line', () => {
  const pieces = Array.from({ length: 9 }, (_, index) => `p${index}`)
  const hub = ask([{ piece: 'h', name: '광장' }, ...pieces.map((piece) => ({ piece, name: piece }))], pieces.map((piece) => ['h', piece]))
  const sorted = sortPlannedRooms(entry, hub)
  expect(sorted).toMatchObject({ doors: { length: 2 }, byHand: { length: 7 } })
  expect(make(hub)).toMatchObject({ doors: 2, notes: [expect.stringMatching(/^문 7개는 .* 외 2개$/)] })
})

it('puts doors of rooms seen from above on the wall that faces the other room, apart from each other', () => {
  setView('top-down')
  const result = make(ask([{ piece: 'h', name: '광장', at: [0, 0] }, { piece: 'up', name: '위', at: [0, -500] }, { piece: 'r1', name: '오른쪽 1', at: [700, -100] }, { piece: 'r2', name: '오른쪽 2', at: [700, 300] }],
    [['h', 'up'], ['h', 'r1'], ['h', 'r2']]))
  expect(result).toMatchObject({ doors: 3, notes: [] })
  const [up, first, second] = doors('room').map(({ at }) => at)
  expect(up[1]).toBeLessThanOrEqual(16)
  expect(doors('room_2')[0].at[1]).toBeGreaterThan(250)
  expect([first[0], second[0]]).toEqual([472, 472])
  expect(Math.abs(first[1] - second[1])).toBeGreaterThanOrEqual(64)
})

it('works without places, and undoes the doors in one step', () => {
  make(ask([{ piece: 'a', name: '하나' }, { piece: 'b', name: '둘' }], [['a', 'b'], ['b', 'a']]))
  expect([doors('room'), doors('room_2')]).toMatchObject([[{ at: [472, 240], to: ['room_2'] }], [{ at: [8, 240], to: ['room'] }]])
  expect(editGameMap(game, { kind: 'undo' }, [480, 270])).toMatchObject({ ok: true })
  expect([doors('room'), doors('room_2')]).toEqual([[], []])
})

it.each([
  [{ folder: 'x' }, '전체 경로'],
  [{ plan: null }, '어느 기획'],
  [{ rooms: [] }, '1~100개'],
  [{ rooms: [{ piece: 'a', name: '' }] }, '이름'],
  [{ rooms: [{ piece: 'a', name: 'A', at: [0.5, 0] }] }, '자리'],
  [{ rooms: [{ piece: 'a', name: 'A', size: [1, 1] }] }, '크기'],
  [{ rooms: [{ piece: 'a', name: 'A' }, { piece: 'a', name: 'B' }] }, '두 번'],
  [{ rooms: [{ piece: 'a', name: 'A', start: true }, { piece: 'b', name: 'B', start: true }] }, '둘 이상'],
  [{ doors: [{ a: 'a', b: 'a' }] }, '서로 다른 두 방'],
  [{ doors: [{ a: 'a', b: 'zz' }] }, '서로 다른 두 방']
])('says why rooms cannot be taken: %j', (change, reason) => {
  expect(newRoomsProblem({ ...three, folder: game })).toBeNull()
  expect(newRoomsProblem({ ...three, folder: game, ...change })).toContain(reason)
})
