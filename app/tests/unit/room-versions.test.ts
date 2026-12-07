import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRoom, noteRoomCheck, openRoom, publishRoom, readRoomVersionPlacement, recordRoomInGame, roomVersionPublishProblem, saveRoom, saveRoomVersion, tryRoomVersion } from '../../src/main/maker/roomEditor'
import { readMapOutput } from '../../src/shared/maker/map'
import { roomSprites, type RoomActorImage, type RoomPlacement } from '../../src/shared/maker/room'
import { latestRoomCheck, parseRoomChecks, roomChecksPath } from '../../src/shared/maker/roomChecks'
import { parseRoomVersions, roomChangeCount, roomVersionsFolder, sameRoomVersion } from '../../src/shared/maker/roomVersions'
import { copyRoomExample, floor, lava, legacyRoom, roomTiles } from '../fixtures/rooms'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))

let root: string, game: string
const scripts = resolve('../godot/addons/workbench_play')
const room = 'new_room'

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-versions-'))
  game = join(root, 'game')
  copyRoomExample(resolve('.'), game)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function newRoom() {
  const source = openRoom(game, legacyRoom)
  source.placement.tilesets = [{ name: roomTiles, upper: lava, lower: floor }]
  const { passCheck, ...confirmed } = source.placement
  expect(saveRoom(game, legacyRoom, randomUUID(), source.revision, confirmed, true)).toMatchObject({ ok: true })
  expect(createRoom(game, legacyRoom, room, [8, 8])).toEqual({ ok: true })
  return openRoom(game, room)
}

function edit(change: (map: RoomPlacement) => void) {
  const opened = openRoom(game, room)
  change(opened.placement)
  const saved = saveRoom(game, room, randomUUID(), opened.revision, opened.placement, false)
  if (!saved.ok) throw new Error(saved.message)
  return saved.revision
}

it('keeps a facing on placed characters and mirrors the picture about its foot', () => {
  const opened = newRoom()
  const actor = { asset: 'hero', at: [40, 40] as [number, number], scale: 1, tag: 'player', order: 0 }
  const read = (facing: unknown) => readMapOutput({ ...opened.placement, actors: [{ ...actor, facing }] }, opened.settings)
  expect(read('left')).not.toBeNull()
  expect(read('right')).not.toBeNull()
  expect(read('up')).toBeNull()
  expect(readMapOutput({ ...opened.placement, actors: [actor] }, opened.settings)).not.toBeNull()

  const image = { width: 3, height: 1, data: new Uint8Array([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255]) }
  const hero: RoomActorImage = { image, anchor: [0, 1], file: 'hero.png', visibleBounds: null }
  const sprite = (facing?: 'left' | 'right') => roomSprites({ ...opened.placement, actors: [{ ...actor, ...(facing && { facing }) }] }, {}, { hero })[0]
  expect(sprite().x).toBe(40)
  expect(sprite('right')).toEqual(sprite())
  const left = sprite('left')
  // The foot stays at x 40: the picture now ends there.
  expect(left.x).toBe(37)
  expect([...left.prop.image.data].filter((_, i) => i % 4 === 0)).toEqual([3, 2, 1])
  expect(image.data[0]).toBe(1)
})

it('numbers saved versions, refuses an unchanged one and counts what changed since', () => {
  const opened = newRoom()
  expect(opened.versions).toEqual({ versions: [], inGame: undefined, latest: undefined, next: 1 })
  const first = saveRoomVersion(game, room, opened.revision)
  if (!first.ok) throw new Error(first.message)
  expect(first.versions.versions.map(({ version }) => version)).toEqual([1])
  expect(first.versions.next).toBe(2)
  expect(sameRoomVersion(first.versions.latest!, opened.placement)).toBe(true)
  // Saving a version does not change the working room.
  expect(openRoom(game, room).revision).toBe(opened.revision)
  expect(saveRoomVersion(game, room, opened.revision)).toEqual({ ok: false, message: '1판과 같습니다. 저장할 것이 없습니다.' })
  expect(saveRoomVersion(game, room, 'old')).toMatchObject({ ok: false })

  const revision = edit((map) => { map.exits = [{ id: 'west', cell: [0, 3] }] })
  const working = openRoom(game, room)
  expect(roomChangeCount(working.versions!.latest!, working.placement)).toBe(1)
  const second = saveRoomVersion(game, room, revision)
  if (!second.ok) throw new Error(second.message)
  expect(second.versions.versions.map(({ version }) => version)).toEqual([2, 1])
  expect(readRoomVersionPlacement(game, room, 1)?.exits).toEqual([])
  expect(readRoomVersionPlacement(game, room, 2)?.exits).toEqual([{ id: 'west', cell: [0, 3] }])
  expect(readRoomVersionPlacement(game, room, 9)).toBeNull()
})

it('makes the scene of a version, reuses it while it is current and records what was tried', () => {
  const opened = newRoom()
  const first = tryRoomVersion(game, room, opened.revision, scripts)
  if (!first.ok) throw new Error(first.message)
  expect(first.version).toBe(1)
  expect(first.scene.path).toBe(`generated/rooms/${room}/1/room.tscn`)
  expect(existsSync(join(game, first.scene.path))).toBe(true)
  const again = tryRoomVersion(game, room, opened.revision, scripts)
  if (!again.ok) throw new Error(again.message)
  expect(again.scene).toEqual(first.scene)
  expect(again.versions.versions).toHaveLength(1)

  noteRoomCheck(game, room, 1, { opened: true })
  const tried = noteRoomCheck(game, room, 1, { tried: 'problem', note: '  박쥐가\n벽 뒤로 숨음 ' })
  expect(tried.versions[0].check).toMatchObject({ version: 1, sceneOpenedAt: expect.any(String), tried: { result: 'problem', note: '박쥐가 벽 뒤로 숨음' } })
  expect(() => noteRoomCheck(game, room, 1, { tried: 'problem', note: ' ' })).toThrow('한 줄로')
  expect(() => noteRoomCheck(game, room, 7, { opened: true })).toThrow('7판')
  // The room list reads this file with the shared reader.
  const file = parseRoomChecks(JSON.parse(readFileSync(join(game, roomChecksPath(room)), 'utf8')))
  expect(latestRoomCheck(file)).toMatchObject({ version: 1, tried: { result: 'problem' } })
  // Records do not touch the working room: the editor's revision stays.
  expect(openRoom(game, room).revision).toBe(opened.revision)

  const revision = edit((map) => { map.exits = [{ id: 'west', cell: [0, 3] }] })
  const second = tryRoomVersion(game, room, revision, scripts)
  if (!second.ok) throw new Error(second.message)
  expect(second.version).toBe(2)
  expect(second.scene.path).toBe(`generated/rooms/${room}/2/room.tscn`)
  // The unreferenced scene of version 1 is pruned; its number is not given out again.
  expect(existsSync(join(game, first.scene.path))).toBe(false)
  expect(noteRoomCheck(game, room, 2, { tried: 'ok' }).versions.map(({ version, check }) => [version, check?.tried?.result]))
    .toEqual([[2, 'ok'], [1, 'problem']])
  rmSync(join(game, roomVersionsFolder(room)), { recursive: true })
  expect(openRoom(game, room).versions).toMatchObject({ versions: [], next: 3 })
})

it('puts a version in the game only while the working room is still that version', () => {
  const opened = newRoom()
  const saved = saveRoomVersion(game, room, opened.revision)
  if (!saved.ok) throw new Error(saved.message)
  expect(roomVersionPublishProblem(game, room, 1)).toBeUndefined()
  expect(roomVersionPublishProblem(game, room, 2)).toContain('2판을 읽을 수 없습니다')
  expect(publishRoom(game, room, opened.revision)).toMatchObject({ ok: true })
  recordRoomInGame(game, room, 1)
  const published = openRoom(game, room)
  expect(published.versions).toMatchObject({ inGame: 1 })
  // Going into the game rewrites derived fields only: the room is still version 1.
  expect(roomVersionPublishProblem(game, room, 1)).toBeUndefined()
  edit((map) => { map.exits = [{ id: 'west', cell: [0, 3] }] })
  expect(roomVersionPublishProblem(game, room, 1)).toContain('1판 뒤로 방을 고쳤습니다')
})

it('drops unreadable version records', () => {
  expect(parseRoomVersions(null).versions).toEqual([])
  expect(parseRoomVersions({ schemaVersion: 1, inGame: 5, versions: [{ version: 2, savedAt: 'b' }, { version: 0, savedAt: 'x' }, { version: 1, savedAt: 'a' }, 'x'] }))
    .toEqual({ schemaVersion: 1, versions: [{ version: 1, savedAt: 'a' }, { version: 2, savedAt: 'b' }] })
})
