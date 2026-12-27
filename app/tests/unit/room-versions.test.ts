import { randomUUID } from 'node:crypto'
import { mkdirSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRoom, importRoomPicture, inspectRoomLayout, noteRoomCheck, openRoom, publishRoom, readRoomVersionPlacement, recordRoomInGame, roomVersionPublishProblem, saveRoom, saveRoomVersion, tryRoomVersion } from '../../src/main/maker/roomEditor'
import { readMapOutput } from '../../src/shared/maker/map'
import { assetOverview } from '../../src/main/assets/overview'
import { roomExitDestination, roomSprites, type RoomActorImage, type RoomPlacement, type RoomPropImage } from '../../src/shared/maker/room'
import { latestRoomCheck, parseRoomChecks, roomChecksPath } from '../../src/shared/maker/roomChecks'
import { roomLights } from '../../src/shared/maker/roomLight'
import { parseRoomVersions, roomChangeCount, roomChangeSummary, roomVersionsFolder, sameRoomVersion } from '../../src/shared/maker/roomVersions'
import { copyRoomExample, floor, lava, legacyRoom, placementPath, registeredRoomPath, roomTiles } from '../fixtures/rooms'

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

it('reads a legacy working layout for migration without upgrading its file', () => {
  const opened = newRoom()
  const file = placementPath(game, room)
  // Rooms of version 1 have no low front walls.
  const legacy = JSON.stringify({ ...opened.placement, version: 1, lowFrontWalls: undefined })
  writeFileSync(file, legacy)
  expect(inspectRoomLayout(game, room, 'work').placement.version).toBe(2)
  expect(readFileSync(file, 'utf8')).toBe(legacy)
})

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

it('W170: shows the hands of a boss with its body, turned and scaled with it, as the same item', () => {
  const opened = newRoom()
  const image = (width: number) => ({ width, height: 10, data: new Uint8Array(width * 10 * 4) })
  const picture = (width: number, more: Partial<RoomActorImage> = {}): RoomActorImage =>
    ({ image: image(width), anchor: [width / 2, 10], file: 'x.png', visibleBounds: null, ...more })
  const actors = { giant: picture(40, { parts: [{ character: 'fist', at: [30, -5] }, { character: 'fist', at: [-30, 0], facing: 'left' }, { character: 'gone', at: [0, 0] }] }), fist: picture(8) }
  const placed = (more: object) => roomSprites({ ...opened.placement, view: 'side',
    actors: [{ asset: 'giant', at: [100, 80], scale: 1, tag: 'boss', order: 1, ...more }] }, {}, actors)
  const middle = (sprites: ReturnType<typeof placed>) => sprites.map(({ x, y, width, height }) => [x + width / 2, y + height])
  expect(middle(placed({}))).toEqual([[100, 80], [130, 75], [70, 80]])
  expect(middle(placed({ facing: 'left', scale: 2 }))).toEqual([[100, 80], [40, 70], [160, 80]])
  expect(placed({}).map(({ kind, index }) => [kind, index])).toEqual([['actor', 0], ['actor', 0], ['actor', 0]])
  expect(placed({ tag: 'player' })).toHaveLength(1)
})

it('mirrors a left-facing prop\'s collision guide with its picture (W60e review 5)', () => {
  const opened = newRoom()
  const image = { width: 16, height: 8, data: new Uint8Array(16 * 8 * 4) }
  const crate: RoomPropImage = { image, footprint: [1, 1], anchor: [8, 8], collision: { x: 2, y: 4, width: 4, height: 4 } }
  const sprite = (facing?: 'left') => roomSprites({ ...opened.placement,
    props: [{ name: 'crate', x: 0, y: 0, ...(facing && { facing }) }] }, { crate })[0]
  expect(sprite().prop.collision).toEqual({ x: 2, y: 4, width: 4, height: 4 })
  expect(sprite('left').prop.collision).toEqual({ x: 10, y: 4, width: 4, height: 4 })
})

// R1e: the same lamp as test_shadow.py and tests/godot/room-hazards.test.ts, its anchor and light off centre, placed at
// 「배치 배율」 2 facing left in a quarter room: foot (128, 64), picture from x 100 to 140 and y 40, light at (108, 48).
// The picture is red on its left half and blue on its right, so facing left it starts blue.
it('mirrors a left-facing prop\'s picture and light about its foot as the preview and Godot do', () => {
  const opened = newRoom()
  const image = { width: 20, height: 12, data: new Uint8Array(20 * 12 * 4) }
  for (let i = 0; i < 20 * 12; i++) image.data.set(i % 20 < 10 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4)
  const color = (sprite: { prop: { image: { width: number; data: Uint8Array } } }, x: number, y: number) =>
    [...sprite.prop.image.data.subarray((y * sprite.prop.image.width + x) * 4, (y * sprite.prop.image.width + x) * 4 + 3)]
  const lamp: RoomPropImage = { image, footprint: [1, 1], anchor: [6, 12], light: { at: [16, 4], color: '#ffcc66', radius: 40 } }
  const placed = (facing?: 'left') => roomSprites({ ...opened.placement, view: 'quarter', size: [8, 8], tileSize: 32,
    props: [{ name: 'lamp', x: 3, y: 3, scale: 2, ...(facing && { facing }) }] }, { lamp })
  const [left] = placed('left')
  expect(left.at).toEqual([128, 64])
  expect([left.x, left.x + left.width, left.y]).toEqual([100, 140, 40])
  expect([color(left, 0, 5), color(left, 19, 5)]).toEqual([[0, 0, 255], [255, 0, 0]])
  expect([color(placed()[0], 0, 5), color(placed()[0], 19, 5)]).toEqual([[255, 0, 0], [0, 0, 255]])
  expect(roomLights(placed('left'), 'quarter').map(({ x, y }) => [x, y])).toEqual([[108, 48]])
  // Facing right the same lamp reaches the other way.
  expect(roomLights(placed(), 'quarter').map(({ x, y }) => [x, y])).toEqual([[148, 48]])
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
  expect(roomChangeSummary(working.versions!.latest!, working.placement)).toBe('출입구 1')
  // W65d review 8: entries are matched wherever they are, and the room's settings count on their own.
  const three = { ...working.placement, exits: [{ id: 'a', cell: [0, 1] as [number, number] }, { id: 'b', cell: [0, 2] as [number, number] }, { id: 'c', cell: [0, 3] as [number, number] }] }
  expect(roomChangeSummary(three, { ...three, exits: three.exits.slice(1) })).toBe('출입구 1')
  expect(roomChangeSummary(three, { ...three, brightness: 60, exits: [...three.exits, { id: 'd', cell: [0, 4] }] })).toBe('출입구 1 · 방 설정 1')
  // W84: the 게임에 다시 넣기 summary says when layer mode was turned on or off or its order moved.
  const ids = three.terrains.map(({ id }) => id)
  const layered = { ...three, terrainOrder: ids }
  expect(roomChangeSummary(three, layered)).toBe('층으로 겹쳐 그리기 켬')
  expect(roomChangeSummary(layered, three)).toBe('층으로 겹쳐 그리기 끔')
  expect(roomChangeCount(three, layered)).toBe(1)
  const added = { ...layered, terrains: [...three.terrains, { id: 'extra', name: '더', color: '#123456', pass: 'walk' as const }], terrainOrder: [...ids, 'extra'] }
  expect(roomChangeSummary(layered, added)).toBe('지형 종류 1')
  expect(ids.length).toBeGreaterThan(1)
  expect(roomChangeSummary(layered, { ...layered, terrainOrder: [...ids].reverse() })).toBe('층 순서 바뀜')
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
  // room_preview.gd preloads these scripts from its own folder.
  for (const dependency of ['side_body.gd', 'player_life.gd']) {
    expect(readFileSync(join(game, first.scene.path, '..', dependency))).toEqual(readFileSync(join(scripts, dependency)))
  }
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
  writeFileSync(join(game, 'start.gd'), `extends Node\nconst ROOM = "res://generated/rooms/${room}/published.tscn"\n`)
  const second = tryRoomVersion(game, room, revision, scripts)
  if (!second.ok) throw new Error(second.message)
  expect(second.version).toBe(2)
  expect(second.scene.path).toBe(`generated/rooms/${room}/2/room.tscn`)
  // A published scene reference never holds on to any of the numbered previews.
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
  expect(roomVersionPublishProblem(game, room, 1, opened.revision)).toBeUndefined()
  expect(roomVersionPublishProblem(game, room, 2, opened.revision)).toContain('2판을 읽을 수 없습니다')
  expect(publishRoom(game, room, opened.revision)).toMatchObject({ ok: true })
  recordRoomInGame(game, room, 1)
  const published = openRoom(game, room)
  expect(published.versions).toMatchObject({ inGame: 1 })
  // Going into the game rewrites derived fields only: the room is still version 1.
  expect(roomVersionPublishProblem(game, room, 1, published.revision)).toBeUndefined()
  edit((map) => { map.exits = [{ id: 'west', cell: [0, 3] }] })
  expect(roomVersionPublishProblem(game, room, 1, openRoom(game, room).revision)).toContain('1판 뒤로 방을 고쳤습니다')
  // A window that read the room before that edit gets publishRoom's conflict, which offers the newest room.
  expect(roomVersionPublishProblem(game, room, 1, published.revision)).toBeUndefined()
  // W65d: a newer saved version than the one in the game shows in the room list's data.
  const second = saveRoomVersion(game, room, openRoom(game, room).revision)
  if (!second.ok) throw new Error(second.message)
  const listed = assetOverview('g', game, () => null)
  const row = [...listed.registered, ...listed.makes].find((entry) => ('name' in entry ? entry.name : entry.char) === room)
  expect(row?.room).toMatchObject({ inGame: { version: 1 }, latest: 2 })
})

it('drops unreadable version records', () => {
  expect(parseRoomVersions(null).versions).toEqual([])
  expect(parseRoomVersions({ schemaVersion: 1, inGame: 5, versions: [{ version: 2, savedAt: 'b' }, { version: 0, savedAt: 'x' }, { version: 1, savedAt: 'a' }, 'x'] }))
    .toEqual({ schemaVersion: 1, versions: [{ version: 1, savedAt: 'a' }, { version: 2, savedAt: 'b' }] })
})

it('never overwrites a stored version when the index is lost or cannot be read', () => {
  const opened = newRoom()
  const saved = saveRoomVersion(game, room, opened.revision)
  if (!saved.ok) throw new Error(saved.message)
  const folder = join(game, roomVersionsFolder(room))
  const first = readFileSync(join(folder, '1.json'))
  // A stopped save can leave the stored room without its index line: its number is still taken.
  rmSync(join(folder, 'index.json'))
  const revision = edit((map) => { map.exits = [{ id: 'west', cell: [0, 3] }] })
  const next = saveRoomVersion(game, room, revision)
  if (!next.ok) throw new Error(next.message)
  expect(next.versions.versions.map(({ version }) => version)).toEqual([2])
  expect(readFileSync(join(folder, '1.json'))).toEqual(first)
  // An index that exists but cannot be read is left as it is, and nothing new is written.
  writeFileSync(join(folder, 'index.json'), '{')
  const third = saveRoomVersion(game, room, edit((map) => { map.exits = [] }))
  expect(third).toMatchObject({ ok: false, message: expect.stringContaining('index.json') })
  expect(readFileSync(join(folder, 'index.json'), 'utf8')).toBe('{')
  expect(existsSync(join(folder, '3.json'))).toBe(false)
})

it('makes a new version instead of reopening a scene edited in Godot or made with older preview scripts', () => {
  const opened = newRoom()
  const first = tryRoomVersion(game, room, opened.revision, scripts)
  if (!first.ok) throw new Error(first.message)
  // W59c: the side room fight script goes beside room_preview.gd, which loads it.
  expect(readFileSync(join(game, first.scene.path, '../side_fight.gd'), 'utf8')).toBe(readFileSync(join(scripts, 'side_fight.gd'), 'utf8'))
  // A scene the user changed in Godot is not the room any more: it keeps its number and the room gets a new one.
  const scene = join(game, first.scene.path)
  writeFileSync(scene, readFileSync(scene, 'utf8') + '\nwalk_speed = 120.0\n')
  const edited = tryRoomVersion(game, room, opened.revision, scripts)
  if (!edited.ok) throw new Error(edited.message)
  expect(edited.version).toBe(2)
  expect(readFileSync(scene, 'utf8')).toContain('walk_speed = 120.0')
  // After an app update changes room_preview.gd, the old scene would draw the room the old way.
  const updated = join(root, 'scripts')
  cpSync(scripts, updated, { recursive: true })
  writeFileSync(join(updated, 'room_preview.gd'), readFileSync(join(updated, 'room_preview.gd'), 'utf8') + '\n# newer preview\n')
  const newer = tryRoomVersion(game, room, opened.revision, updated)
  if (!newer.ok) throw new Error(newer.message)
  expect(newer.version).toBe(3)
  expect(readFileSync(join(game, newer.scene.path, '../room_preview.gd'), 'utf8')).toContain('# newer preview')
  // With nothing changed, the scene is reused as it is.
  const same = tryRoomVersion(game, room, opened.revision, updated)
  if (!same.ok) throw new Error(same.message)
  expect(same.scene).toEqual(newer.scene)
})

it('saves a link to a room without exits and pairs it with the first exit placed there (W60e)', async () => {
  const { createRoomWithSentDoodle, sentDoodleRoom } = await import('../fixtures/room-doodle-room')
  createRoomWithSentDoodle(game, 'side')
  expect(createRoom(game, sentDoodleRoom, room, [8, 8])).toEqual({ ok: true })
  const saveExits = (name: string, exits: RoomPlacement['exits']) => {
    const { placement, revision } = openRoom(game, name)
    return saveRoom(game, name, randomUUID(), revision, { ...placement, exits }, false)
  }
  const waiting = { id: 'east', cell: [31, 3] as [number, number], link: { room, roomTitle: '새 방' } }
  expect(saveExits(sentDoodleRoom, [waiting])).toMatchObject({ ok: true })
  expect(openRoom(game, sentDoodleRoom).placement.exits).toEqual([waiting])
  expect(saveExits(room, [{ id: 'west', cell: [0, 3] }])).toMatchObject({ ok: true,
    pairedLinks: [{ exit: 'west', link: { room: sentDoodleRoom, exit: 'east', roomTitle: expect.any(String) } }] })
  expect(openRoom(game, sentDoodleRoom).placement.exits[0].link).toEqual({ room, exit: 'west', roomTitle: '새 방' })
  // Only a link still waiting is paired: a second exit leaves the first pair alone.
  expect(saveExits(room, [{ id: 'west', cell: [0, 3] }, { id: 'north', cell: [3, 0] }])).not.toHaveProperty('pairedLinks')
})

it('keeps the way back when a linked exit is renamed, and says when the other room is in the game (W65d)', async () => {
  const { createRoomWithSentDoodle, sentDoodleRoom } = await import('../fixtures/room-doodle-room')
  createRoomWithSentDoodle(game, 'side')
  expect(createRoom(game, sentDoodleRoom, room, [8, 8])).toEqual({ ok: true })
  const saveExits = (name: string, exits: RoomPlacement['exits'], renames?: { from: string; to: string }[]) => {
    const { placement, revision } = openRoom(game, name)
    return saveRoom(game, name, randomUUID(), revision, { ...placement, exits }, false, undefined, renames)
  }
  expect(saveExits(room, [{ id: 'west', cell: [0, 3] }])).toMatchObject({ ok: true })
  // The other room goes in the game before any link: its copy in the game has no link back (review 1).
  const other = openRoom(game, room)
  expect(publishRoom(game, room, other.revision, undefined, undefined, scripts)).toMatchObject({ ok: true })
  const exit = { id: 'east', cell: [31, 3] as [number, number], link: { room, exit: 'west', roomTitle: '새 방' } }
  expect(saveExits(sentDoodleRoom, [exit])).toMatchObject({ ok: true, returnLinks: [{ room, exit: 'west' }] })
  // Renaming east to gate: the other room's west now points at gate, and it has to go in the game again.
  expect(saveExits(sentDoodleRoom, [{ ...exit, id: 'gate' }], [{ from: 'east', to: 'gate' }])).toMatchObject({ ok: true,
    renamedLinks: [{ room, exit: 'west', inGame: true }] })
  expect(openRoom(game, room).placement.exits[0].link).toMatchObject({ room: sentDoodleRoom, exit: 'gate' })
  // Removing the exit and placing a new one on the same cell is not a rename, even in one save (review 4).
  expect(saveExits(sentDoodleRoom, [{ id: 'new_gate', cell: [31, 3] }])).not.toHaveProperty('renamedLinks')
  expect(openRoom(game, room).placement.exits[0].link?.exit).toBe('gate')
})

// B22 (W99): removing an exit another room links to leaves that link pointing at a name that is gone. Opening this room
// says which of its exit names other rooms still name, in any copy, so a new exit does not take one.
it('lists the exit names other rooms link to, including one removed here', async () => {
  const { createRoomWithSentDoodle, sentDoodleRoom } = await import('../fixtures/room-doodle-room')
  createRoomWithSentDoodle(game, 'side')
  expect(createRoom(game, sentDoodleRoom, room, [8, 8])).toEqual({ ok: true })
  const saveExits = (name: string, exits: RoomPlacement['exits']) => {
    const { placement, revision } = openRoom(game, name)
    return saveRoom(game, name, randomUUID(), revision, { ...placement, exits }, false)
  }
  expect(saveExits(room, [{ id: 'exit_1', cell: [0, 3] }])).toMatchObject({ ok: true })
  const exit = { id: 'exit_1', cell: [31, 3] as [number, number], link: { room, exit: 'exit_1', roomTitle: '새 방' } }
  expect(saveExits(sentDoodleRoom, [exit])).toMatchObject({ ok: true, returnLinks: [{ room, exit: 'exit_1' }] })
  expect(saveExits(room, [])).toMatchObject({ ok: true })
  const opened = openRoom(game, room)
  expect(opened.linksHere).toEqual([{ room: sentDoodleRoom, title: expect.any(String), exit: 'exit_1', to: 'exit_1' }])
  // The other room keeps its link as it was: nobody chose a new arrival exit yet.
  const other = openRoom(game, sentDoodleRoom)
  expect(other.placement.exits[0].link).toEqual({ room, exit: 'exit_1', roomTitle: '새 방' })
  expect(roomExitDestination(other.linkRooms ?? [], other.placement.exits[0].link)).toBeUndefined()
})

// W99 g1 review 4: a side room whose work copy is old or unreadable is not listed, but its game copy still links here.
it('keeps the exit names a side room links to from its game copy when its work copy cannot be read', async () => {
  const { createRoomWithSentDoodle, sentDoodleRoom } = await import('../fixtures/room-doodle-room')
  createRoomWithSentDoodle(game, 'side')
  expect(createRoom(game, sentDoodleRoom, room, [8, 8])).toEqual({ ok: true })
  const saveExits = (name: string, exits: RoomPlacement['exits']) => {
    const { placement, revision } = openRoom(game, name)
    return saveRoom(game, name, randomUUID(), revision, { ...placement, exits }, false)
  }
  expect(saveExits(room, [{ id: 'exit_1', cell: [0, 3] }])).toMatchObject({ ok: true })
  expect(saveExits(sentDoodleRoom, [{ id: 'exit_1', cell: [31, 3], link: { room, exit: 'exit_1', roomTitle: '새 방' } }])).toMatchObject({ ok: true })
  const side = openRoom(game, sentDoodleRoom)
  expect(publishRoom(game, sentDoodleRoom, side.revision, undefined, undefined, scripts)).toMatchObject({ ok: true })
  expect(saveExits(room, [])).toMatchObject({ ok: true })
  writeFileSync(join(game, 'art/make', sentDoodleRoom, '05-map', 'placement.json'), JSON.stringify({ version: 1, exits: [] }))
  const opened = openRoom(game, room)
  expect(opened.linkRooms?.some(({ name }) => name === sentDoodleRoom)).toBe(false)
  expect(opened.linksHere).toEqual([expect.objectContaining({ room: sentDoodleRoom, exit: 'exit_1', to: 'exit_1' })])
})

it('saves side exit links, fills an unused return exit, and lists only existing destinations', async () => {
  const { createRoomWithSentDoodle, sentDoodleRoom } = await import('../fixtures/room-doodle-room')
  createRoomWithSentDoodle(game, 'side')
  expect(createRoom(game, sentDoodleRoom, room, [8, 8])).toEqual({ ok: true })
  const saveExits = (name: string, exits: RoomPlacement['exits']) => {
    const { placement, revision } = openRoom(game, name)
    return saveRoom(game, name, randomUUID(), revision, { ...placement, exits }, false)
  }
  expect(saveExits(room, [{ id: 'west', cell: [0, 3] }])).toMatchObject({ ok: true })
  const exit = { id: 'east', cell: [31, 3] as [number, number], opens: 'enemy-clear' as const,
    link: { room, exit: 'west', roomTitle: '새 방' } }
  expect(saveExits(sentDoodleRoom, [exit])).toMatchObject({ ok: true, returnLinks: [{ room, exit: 'west' }] })
  expect(openRoom(game, sentDoodleRoom).placement.exits).toEqual([exit])
  expect(openRoom(game, room).placement.exits[0]).toMatchObject({ link: { room: sentDoodleRoom, exit: 'east' } })
  const other = { ...exit, id: 'other', cell: [31, 4] as [number, number] }
  expect(saveExits(sentDoodleRoom, [exit, other])).not.toHaveProperty('returnLinks')
  expect(openRoom(game, room).placement.exits[0].link?.exit).toBe('east')

  const destination = openRoom(game, room)
  expect(publishRoom(game, room, destination.revision, undefined, undefined, scripts)).toMatchObject({ ok: true, room: expect.any(Object) })
  const installed = JSON.parse(readFileSync(join(game, 'assets/characters', room, 'map.json'), 'utf8'))
  expect(installed.exits).toEqual(destination.placement.exits)
  const published = join(game, 'generated/rooms', room, 'published.tscn')
  const scene = readFileSync(published, 'utf8')
  expect(scene).toContain('map_folder = "res://assets/characters/new_room"')
  expect(scene).toContain('east')
  expect(saveExits(room, [{ id: 'new', cell: [1, 3] }])).toMatchObject({ ok: true })
  const working = openRoom(game, room)
  expect(tryRoomVersion(game, room, working.revision, scripts)).toMatchObject({ ok: true })
  expect(readFileSync(published, 'utf8')).toBe(scene)

  const linked = () => openRoom(game, sentDoodleRoom).linkRooms?.find(({ name }) => name === room)
  expect(linked()?.registered).toBe(false)
  // Without its production request the room opens in the registered room's editor, as from the room list (W60e review 2).
  rmSync(join(game, 'art/make', room, 'spec.json'))
  expect(linked()).toMatchObject({ registered: true })

  rmSync(join(game, 'art/make', room), { recursive: true })
  rmSync(join(game, 'assets/characters', room), { recursive: true })
  const source = openRoom(game, sentDoodleRoom)
  expect(roomExitDestination(source.linkRooms ?? [], source.placement.exits[0].link)).toBeUndefined()
})

it('roomedit review 5 refuses a new link if its destination disappeared while queued', async () => {
  const { createRoomWithSentDoodle, sentDoodleRoom } = await import('../fixtures/room-doodle-room')
  createRoomWithSentDoodle(game, 'side')
  expect(createRoom(game, sentDoodleRoom, room, [8, 8])).toEqual({ ok: true })
  const target = openRoom(game, room)
  const added = saveRoom(game, room, randomUUID(), target.revision, { ...target.placement, exits: [{ id: 'west', cell: [0, 3] }] }, false)
  if (!added.ok) throw new Error(added.message)
  const source = openRoom(game, sentDoodleRoom)
  expect(saveRoom(game, room, randomUUID(), added.revision, target.placement, false)).toMatchObject({ ok: true })
  expect(saveRoom(game, sentDoodleRoom, randomUUID(), source.revision, { ...source.placement,
    exits: [{ id: 'east', cell: [31, 3], link: { room, exit: 'west' } }] }, false))
    .toMatchObject({ ok: false, draft: expect.any(String), message: expect.stringMatching(/west/) })
})

it.each(['등록본', '제작본'])('roomedit review 6 warns about old names in the %s without overwriting the work copy', async (copy) => {
  const { createRoomWithSentDoodle, sentDoodleRoom } = await import('../fixtures/room-doodle-room')
  createRoomWithSentDoodle(game, 'side')
  expect(createRoom(game, sentDoodleRoom, room, [8, 8])).toEqual({ ok: true })
  const source = openRoom(game, sentDoodleRoom)
  const added = saveRoom(game, sentDoodleRoom, randomUUID(), source.revision, { ...source.placement, exits: [{ id: 'east', cell: [31, 3] }] }, false)
  if (!added.ok) throw new Error(added.message)
  const target = openRoom(game, room)
  const dir = copy === '등록본' ? registeredRoomPath(game, room) : join(game, 'art/make', room)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'map.json'), JSON.stringify({ ...target.placement, exits: [{ id: 'west', cell: [0, 3], link: { room: sentDoodleRoom, exit: 'east' } }] }))
  const before = readFileSync(placementPath(game, room))
  expect(saveRoom(game, sentDoodleRoom, randomUUID(), added.revision, { ...source.placement,
    exits: [{ id: 'gate', cell: [31, 3] }] }, false, undefined, [{ from: 'east', to: 'gate' }]))
    .toMatchObject({ ok: true, returnLinkProblem: expect.stringContaining(copy) })
  expect(readFileSync(placementPath(game, room))).toEqual(before)
})

it('W199: keeps each version\'s pictures, so a file written over under the same name is told and shown as it was', () => {
  newRoom()
  const picture = (color: number[]) => {
    const image = new PNG({ width: 8, height: 8 })
    for (let i = 0; i < 64; i++) image.data.set(color, i * 4)
    return PNG.sync.write(image)
  }
  const [red, blue] = [picture([200, 0, 0, 255]), picture([0, 0, 200, 255])]
  const made = importRoomPicture(game, room, { bytes: red })
  if (!made.ok) throw new Error(made.message)
  const saved = saveRoomVersion(game, room, edit((map) => { map.pictures = [made.picture] }))
  if (!saved.ok) throw new Error(saved.message)
  expect(saved.versions.oldPictures).toBeUndefined()
  const { id, file } = made.picture
  const source = join(dirname(placementPath(game, room)), file)

  writeFileSync(source, blue)
  const changed = openRoom(game, room)
  expect([...changed.versions!.oldPictures![id]!.image.data.subarray(0, 3)]).toEqual([200, 0, 0])
  expect([...changed.pictures![id].image.data.subarray(0, 3)]).toEqual([0, 0, 200])
  expect(roomVersionPublishProblem(game, room, 1, changed.revision)).toContain('방을 고쳤습니다')
  const second = saveRoomVersion(game, room, changed.revision)
  if (!second.ok) throw new Error(second.message)
  expect(second.versions.versions.map(({ version }) => version)).toEqual([2, 1])
  expect(second.versions.oldPictures).toBeUndefined()
  expect(roomVersionPublishProblem(game, room, 2, changed.revision)).toBeUndefined()
  expect(saveRoomVersion(game, room, changed.revision)).toMatchObject({ ok: false })

  // Copies leave with the last version that used them; a version from before they were kept says nothing.
  const copies = join(game, roomVersionsFolder(room), 'pictures')
  expect(readdirSync(copies)).toHaveLength(2)
  for (let n = 0; n < 20; n++) {
    const next = saveRoomVersion(game, room, edit((map) => { map.exits = [{ id: `e${n}`, cell: [0, 3] }] }))
    if (!next.ok) throw new Error(next.message)
  }
  expect(readdirSync(copies)).toHaveLength(1)
  const index = join(game, roomVersionsFolder(room), 'index.json')
  const kept = JSON.parse(readFileSync(index, 'utf8'))
  for (const record of kept.versions) delete record.pictures
  writeFileSync(index, JSON.stringify(kept))
  writeFileSync(source, red)
  expect(openRoom(game, room).versions!.oldPictures).toBeUndefined()
})

it('counts only the raised cells when a flat room gets its first height', () => {
  const flat = { ...newRoom().placement, view: 'quarter' as const }
  const heights = flat.terrain.map((row, y) => [...row].map((_, x) => x < 3 && y < 2 ? '1' : '0').join(''))
  const raised = { ...flat, version: 3, heightStep: 16, heights, stairs: [], heightFaces: '' } as unknown as RoomPlacement
  expect(roomChangeSummary(flat, raised)).toContain('높이 칸 6')
  expect(roomChangeSummary(raised, flat)).toContain('높이 칸 6')
})
