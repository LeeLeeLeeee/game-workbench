import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { registrationRecordPath } from '../../src/main/assets/registrationState'
import { sha256File } from '../../src/main/infra/jsonStore'
import { otherRoomsToPlay, playRooms } from '../../src/main/maker/playRooms'
import { changedRoom, createBlankRoom, importRoomPicture, openRoom, publishRoom, saveRoom, tryRoomVersion } from '../../src/main/maker/roomEditor'
import { startSceneOf } from '../../src/main/maker/roomMainScene'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { tileImage } from '../fixtures/aixel-tiles'
import { registeredRoomPath } from '../fixtures/rooms'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))

const scripts = resolve('../godot/addons/workbench_play')
let game: string
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-play-rooms-'))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

const blank = (door: 'left' | 'right'): string => {
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 17] }, door)
  if (!made.ok) throw new Error(made.message)
  return made.room
}
function edit(room: string, change: (placement: RoomPlacement) => void) {
  const { placement, revision } = openRoom(game, room)
  change(placement)
  const saved = saveRoom(game, room, randomUUID(), revision, placement, true)
  if (!saved.ok) throw new Error(saved.message)
}
const files = (dir: string): Record<string, string> => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => [join(entry.parentPath, entry.name), sha256File(join(entry.parentPath, entry.name))]))
const installed = (room: string) => JSON.parse(readFileSync(join(registeredRoomPath(game, room), 'map.json'), 'utf8'))

it('puts two linked rooms in at once, then only the one that changed', () => {
  const [a, b] = [blank('right'), blank('left')]
  expect(otherRoomsToPlay(game, a)).toHaveLength(1)
  edit(a, (placement) => { placement.exits[0].link = { room: b, exit: 'exit_1' } })
  expect(playRooms(game, scripts)).toEqual({ ok: true, scene: `res://generated/rooms/${a}/published.tscn`, notes: [],
    startVersion: { room: a, version: 1 }, rooms: [{ room: a, version: 1 }, { room: b, version: 1 }] })
  expect(otherRoomsToPlay(game, a)).toEqual([])
  expect(installed(a).exits[0].link).toMatchObject({ room: b, exit: 'exit_1' })
  expect(installed(b).exits[0].link).toMatchObject({ room: a, exit: 'exit_1' })

  const before = files(registeredRoomPath(game, a))
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, rooms: [], startVersion: { room: a, version: 1 } })
  edit(b, (placement) => { placement.exits[0].cell = [0, 13] })
  expect(playRooms(game, scripts, undefined, { room: b })).toMatchObject({ ok: true, scene: `res://generated/rooms/${b}/published.tscn`, notes: [], rooms: [{ room: b, version: 2 }],
    opened: { room: { inGame: true, versions: { inGame: 2 } } } })
  expect(files(registeredRoomPath(game, a))).toEqual(before)
  expect(startSceneOf(game)).toBe(`res://generated/rooms/${a}/published.tscn`)
})

it.each(['map.json', 'map-ground.png'])('puts no room in when %s of one was edited in the game', (file) => {
  const [a, b] = [blank('right'), blank('left')]
  expect(playRooms(game, scripts)).toMatchObject({ ok: true })
  for (const room of [a, b]) edit(room, (placement) => { placement.exits[0].cell = [5, 14] })
  const target = join(registeredRoomPath(game, b), file)
  const edited = Buffer.concat([readFileSync(target), Buffer.from(file === 'map.json' ? '\n' : 'x')])
  writeFileSync(target, edited)
  const before = files(game)
  expect(playRooms(game, scripts)).toMatchObject({ ok: false, rooms: [], stopped: [{ room: b, title: '새 방 2' }] })
  expect(files(game)).toEqual(before)
  expect(playRooms(game, scripts, undefined, { room: b, scene: 'res://tried.tscn' }, [b])).toMatchObject({ ok: true, scene: 'res://tried.tscn', rooms: [{ room: a, version: 2 }] })
  expect(readFileSync(target)).toEqual(edited)
})

it('keeps the tried version current after the same press put the room in for the first time', () => {
  const room = blank('right')
  const tried = tryRoomVersion(game, room, openRoom(game, room).revision, scripts)
  expect(tried).toMatchObject({ ok: true, version: 1 })
  expect(playRooms(game, scripts, undefined, { room })).toMatchObject({ ok: true, opened: { room: { sceneCurrent: true } } })
  const opened = openRoom(game, room)
  expect(opened.sceneCurrent).toBe(true)
  expect(tryRoomVersion(game, room, opened.revision, scripts)).toMatchObject({ ok: true, version: 1 })
  // Another ground in the game folder is another picture: the tried version no longer shows it.
  const file = join(registeredRoomPath(game, room), 'map-ground.png')
  const png = PNG.sync.read(readFileSync(file))
  png.data[0] ^= 255
  writeFileSync(file, PNG.sync.write(png))
  expect(openRoom(game, room).sceneCurrent).toBe(false)
})

it('asks about a picture taken out of a room before any room goes in', () => {
  cpSync(scripts, join(game, 'addons/workbench_play'), { recursive: true })
  const [a, b] = [blank('right'), blank('left')]
  const source = join(game, 'cloud.png')
  writeFileSync(source, tileImage(16, 16))
  const imported = importRoomPicture(game, b, source)
  if (!imported.ok) throw new Error(imported.message)
  edit(b, (placement) => { placement.pictures = [imported.picture] })
  expect(playRooms(game, scripts)).toMatchObject({ ok: true })
  edit(a, (placement) => { placement.exits[0].cell = [5, 14] })
  edit(b, (placement) => { placement.pictures = [] })
  const before = files(game)
  expect(playRooms(game, scripts)).toMatchObject({ ok: false, rooms: [], stopped: [{ room: b }] })
  expect(files(game)).toEqual(before)

  edit(b, (placement) => { placement.pictures = [imported.picture] })
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, rooms: [{ room: a }] })
})

it('plays an old room without a registration record as it was, without asking, and puts the others in', () => {
  const [a, b] = [blank('right'), blank('left')]
  expect(playRooms(game, scripts)).toMatchObject({ ok: true })
  for (const room of [a, b]) edit(room, (placement) => { placement.exits[0].cell = [5, 14] })
  rmSync(join(registeredRoomPath(game, b), '.workbench-registration'))
  rmSync(join(game, registrationRecordPath(`art/make/${b}`)))
  const before = files(registeredRoomPath(game, b))
  expect(playRooms(game, scripts, undefined, { room: b, scene: 'res://tried.tscn' })).toEqual({ ok: true, scene: 'res://tried.tscn', rooms: [{ room: a, version: 2 }],
    notes: ['「새 방 2」은(는) 등록 기록이 없어 게임에 넣지 않았습니다. 이 방으로 새 방을 만들면 넣을 수 있습니다.'] })
  expect(files(registeredRoomPath(game, b))).toEqual(before)
})

it('leaves a room that is still being made out', () => {
  const [a, b] = [blank('right'), blank('left')]
  const status = join(game, 'art/make', b, 'status.json')
  const saved = JSON.parse(readFileSync(status, 'utf8'))
  saved.steps['05-map'].state = 'working'
  writeFileSync(status, JSON.stringify(saved))
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, rooms: [{ room: a }] })
  expect(playRooms(game, scripts, undefined, { room: b })).toMatchObject({ ok: false, stopped: [{ room: b, message: '아직 만드는 중인 방입니다.' }] })
})

it('opens the scene the user chose as the start of the game', () => {
  writeFileSync(join(game, 'project.godot'), '[application]\nrun/main_scene="res://main.tscn"\n')
  blank('right')
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, scene: 'res://main.tscn' })
  expect(readFileSync(join(game, 'project.godot'), 'utf8')).toContain('res://main.tscn')
})

it.each(['map-ground.png', 'map-preview.png', 'map.json'])('puts no room in when %s of one was edited in the game', (file) => {
  const [a, b] = [blank('right'), blank('left')]
  expect(playRooms(game, scripts).ok).toBe(true)
  const path = join(registeredRoomPath(game, b), file)
  writeFileSync(path, file.endsWith('.png') ? tileImage(480, 272) : `${readFileSync(path, 'utf8')}\n`)
  for (const room of [a, b]) edit(room, (placement) => { placement.brightness = 80 })
  const before = files(game)
  expect(playRooms(game, scripts)).toMatchObject({ ok: false, rooms: [], stopped: [{ room: b, message: expect.stringMatching(`${file}.*앱 밖에서 바뀌었습니다`) }] })
  expect(files(game)).toEqual(before)
})

it('says in plain words that the ground picture in the game is broken, and what to do', () => {
  const room = blank('left')
  expect(playRooms(game, scripts).ok).toBe(true)
  const ground = join(registeredRoomPath(game, room), 'map-ground.png')
  const good = readFileSync(ground)
  edit(room, (placement) => { placement.brightness = 80 })
  writeFileSync(ground, 'broken')
  const before = files(game)
  expect(playRooms(game, scripts)).toMatchObject({ ok: false, stopped: [{ room, message: expect.stringMatching(/map-ground\.png.*깨져.*되돌리거나 지운 뒤/) }] })
  expect(files(game)).toEqual(before)
  // Both ways out that the words name.
  rmSync(ground)
  expect(playRooms(game, scripts)).toMatchObject({ ok: false, stopped: [{ room, message: expect.stringContaining('없습니다') }] })
  const asked = publishRoom(game, room, openRoom(game, room).revision, undefined, undefined, scripts)
  if (asked.ok || !asked.approval) throw new Error('게임에 넣기가 되살릴지 묻지 않았습니다.')
  // The first press brings the file back; the room itself goes in with the next one.
  publishRoom(game, room, openRoom(game, room).revision, undefined, asked.approval, scripts)
  expect(readFileSync(ground).equals(good)).toBe(true)
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, rooms: [{ room }] })
  writeFileSync(ground, 'broken')
  writeFileSync(ground, good)
  edit(room, (placement) => { placement.brightness = 60 })
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, rooms: [{ room }] })
}, 20_000)

it('puts a room in after the user backed out of the question in the room editor', () => {
  const room = blank('left')
  expect(playRooms(game, scripts).ok).toBe(true)
  const preview = join(registeredRoomPath(game, room), 'map-preview.png')
  const good = readFileSync(preview)
  writeFileSync(preview, tileImage(16, 16))
  edit(room, (placement) => { placement.brightness = 80 })
  expect(publishRoom(game, room, openRoom(game, room).revision, undefined, undefined, scripts).ok).toBe(false)
  writeFileSync(preview, good)
  edit(room, (placement) => { placement.brightness = 60 })
  expect(playRooms(game, scripts)).toMatchObject({ ok: true, rooms: [{ room }] })
})

it('W159 H2, J3: puts a room in whose coming enemies or portrait name a deleted character', () => {
  cpSync(resolve('../examples/sprite-lab/assets/characters/slime_lava'), join(game, 'assets/characters/slime_lava'), { recursive: true })
  cpSync(scripts, join(game, 'addons/workbench_play'), { recursive: true })
  const a = blank('right')
  const spawn = { list: ['slime_lava', 'deleted'], gapMs: 1000 }
  edit(a, (placement) => { placement.actors.push({ asset: 'slime_lava', at: [200, 240], scale: 1, tag: 'spawn', order: 1, spawn },
    { asset: 'slime_lava', at: [100, 240], scale: 1, tag: 'npc', order: 2, talk: { lines: ['안녕'], face: 'no_face' } }) })
  expect(openRoom(game, a)).toMatchObject({ warnings: [], notices: ['deleted 캐릭터가 없습니다. 게임에서는 차례로 나오는 적에서 빠집니다.',
    '초상으로 쓸 no_face 캐릭터가 없습니다. 게임에서는 대사만 보입니다.'] })
  expect(playRooms(game, scripts)).toMatchObject({ ok: true })
  expect(installed(a).actors[0].spawn).toEqual(spawn)
  const scene = readFileSync(join(game, `generated/rooms/${a}/published.tscn`), 'utf8')
  const data = JSON.parse(JSON.parse(/^map_json = (".*")$/m.exec(scene)![1]))
  expect(Object.keys(data.actorAssets)).toEqual(['slime_lava'])
})

it('names the other rooms even when one of them cannot be read', () => {
  const open = blank('right'), broken = blank('left')
  blank('left')
  expect(otherRoomsToPlay(game, open)).toHaveLength(2)
  const file = Object.keys(files(game)).find((path) => path.includes(`/${broken}/`) && path.endsWith('/placement.json'))!
  writeFileSync(file, '{')
  expect(() => changedRoom(game, broken)).toThrow()
  expect(otherRoomsToPlay(game, open)).toHaveLength(1)
})
