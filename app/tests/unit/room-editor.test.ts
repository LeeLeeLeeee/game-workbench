import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { assetOverview } from '../../src/main/assets/overview'
import { createRoom, keepRoomDraft, openRoom, publishRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { registerMake } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { paintRoomTerrain } from '../../src/shared/maker/room'
import { createMakeStore } from '../../src/main/maker/store'
import { getMake } from '../../src/main/maker/usecases'
import { sha256File, writeJsonAtomic } from '../../src/main/infra/jsonStore'
import { copyRoomExample, floor, lava, legacyRoom, placementPath, readPlacement, registeredRoomPath, roomTiles } from '../fixtures/rooms'

let root: string, game: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-'))
  game = join(root, 'game')
  copyRoomExample(resolve('.'), game)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('opens a one-step blank room in the maker list and registers the generated files', () => {
  const original = openRoom(game, legacyRoom)
  original.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, legacyRoom, randomUUID(), original.revision, original.placement, false)).toMatchObject({ ok: true })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 129])).toMatchObject({ ok: false })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 9])).toEqual({ ok: true })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8])).toMatchObject({ ok: false })

  const now = new Date().toISOString()
  const maker = getMake(createMakeStore(game), 'new_room', now)
  expect(maker?.fileProblem).toBeNull()
  expect(maker?.job.steps.map((step) => step.id)).toEqual(['05-map'])
  expect(assetOverview('g', game, () => null, now).makes).toContainEqual(expect.objectContaining({ char: 'new_room', kind: 'map' }))
  const room = openRoom(game, 'new_room')
  expect(room.settings.props).toEqual(['draft_cave_rock'])
  expect(room.settings.tilesets).toEqual([roomTiles])
  expect(room.placement.tilesets).toEqual(original.placement.tilesets)
  expect(room.placement).toMatchObject({
    size: [8, 9], terrain: Array.from({ length: 9 }, () => Array(8).fill(floor)),
    pass: Array(9).fill('........'), actors: [], props: [], exits: [], passEdits: []
  })
  expect(room.placement.walls.flat().every((cell) => cell === null)).toBe(true)
  expect(room.placement).not.toHaveProperty('terrainEdits')
  expect(room.placement.passCheck).toBe('needed')
  expect(existsSync(registeredRoomPath(game, 'new_room'))).toBe(false)
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: false, message: '지형의 통행을 먼저 확인하세요.' })
  const { passCheck, ...confirmed } = room.placement
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, confirmed, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'new_room', saved.revision)).toEqual({ ok: true })
  const registered = registeredRoomPath(game, 'new_room')
  const map = JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8'))
  expect(map).toMatchObject({ version: 2, pass: room.placement.pass })
  expect(map).not.toHaveProperty('passCheck')
  expect(existsSync(join(registered, 'map-ground.png'))).toBe(true)
  expect(existsSync(join(registered, 'map-preview.png'))).toBe(true)
  expect(openRoom(game, 'new_room').inGame).toBe(true)
})

it('preserves v1 pass confirmation while moving a prop and reading the room again', () => {
  const before = readFileSync(join(registeredRoomPath(game, legacyRoom), 'map.json'))
  const session = randomUUID()
  const { placement, revision } = openRoom(game, legacyRoom)
  expect(placement.pass.every((row) => /^\.+$/.test(row))).toBe(true)
  expect(placement.passCheck).toBe('needed')
  expect(publishRoom(game, legacyRoom, revision)).toMatchObject({ ok: false, message: blocked })
  placement.props[0].x = 2
  expect(saveRoom(game, legacyRoom, session, revision, placement, false)).toMatchObject({ ok: true })
  const again = openRoom(game, legacyRoom)
  expect(again.originalPreview).toMatch(/^data:image\/png;base64,/)
  expect(again.placement).toMatchObject({ passCheck: 'needed', props: [{ ...placement.props[0] }, ...placement.props.slice(1)] })
  const { passCheck, ...confirmed } = again.placement
  expect(saveRoom(game, legacyRoom, session, again.revision, confirmed, false)).toMatchObject({ ok: false })
  expect(saveRoom(game, legacyRoom, session, again.revision, confirmed, true)).toMatchObject({ ok: true })
  const checked = openRoom(game, legacyRoom)
  expect(checked.placement).not.toHaveProperty('passCheck')
  expect(publishRoom(game, legacyRoom, checked.revision)).toMatchObject({ ok: false, message: blocked })
  expect(openRoom(game, legacyRoom).revision).toBe(checked.revision)
  expect(readFileSync(join(registeredRoomPath(game, legacyRoom), 'map.json'))).toEqual(before)
})

it('keeps both edits when another window or agent changes the room', () => {
  const first = openRoom(game, legacyRoom)
  const second = openRoom(game, legacyRoom)
  first.placement.props[0].x = 3
  second.placement.terrain[0][1] = lava
  expect(saveRoom(game, legacyRoom, randomUUID(), first.revision, first.placement, false)).toMatchObject({ ok: true })
  const backup = saveRoom(game, legacyRoom, randomUUID(), second.revision, second.placement, false)
  expect(backup).toMatchObject({ ok: false, message: expect.stringContaining('다른 창이나 파일') })
  expect(readPlacement(game, legacyRoom).props[0].x).toBe(3)
  if (backup.ok) throw new Error('The stale edit was accepted')
  expect(JSON.parse(readFileSync(join(game, backup.draft), 'utf8'))).toEqual(second.placement)
  const third = openRoom(game, legacyRoom)
  expect(third.drafts).toContain(backup.draft)

  const agent = structuredClone(third.placement)
  agent.props[0].x = 4
  writeJsonAtomic(placementPath(game, legacyRoom), agent)
  third.placement.props[0].x = 5
  const rejected = saveRoom(game, legacyRoom, randomUUID(), third.revision, third.placement, false)
  expect(rejected.ok).toBe(false)
  expect(readPlacement(game, legacyRoom)).toEqual(agent)
  if (rejected.ok) throw new Error('The agent edit was overwritten')
  expect(JSON.parse(readFileSync(join(game, rejected.draft), 'utf8'))).toEqual(third.placement)
})

it('keeps work and rejects a stale save if the game map changes', () => {
  const room = openRoom(game, legacyRoom)
  const file = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const external = JSON.parse(readFileSync(file, 'utf8'))
  external.terrain[0][1] = lava
  writeJsonAtomic(file, external)
  room.placement.props[0].x = 2
  const result = saveRoom(game, legacyRoom, randomUUID(), room.revision, room.placement, false)
  expect(result).toMatchObject({ ok: false, message: expect.stringContaining('다른 창이나 파일') })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(external)
  if (result.ok) throw new Error('The game map change was missed')
  expect(JSON.parse(readFileSync(join(game, result.draft), 'utf8'))).toEqual(room.placement)
})

const blocked = '이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다'

it('keeps the registered card when opening an old room creates its work folder', () => {
  openRoom(game, legacyRoom)
  const overview = assetOverview('g', game, () => null)
  expect(overview.makes.find((row) => row.char === legacyRoom)).toBeUndefined()
  expect(overview.registered).toContainEqual(expect.objectContaining({
    name: legacyRoom, made: true, registrationBlock: blocked
  }))
})

it('still opens a room when one draft is unreadable', () => {
  const { placement } = openRoom(game, legacyRoom)
  const next = paintRoomTerrain(placement, [[0, 0]], lava)
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), next, placement)
  writeFileSync(join(game, draft), '{')
  expect(openRoom(game, legacyRoom).drafts).toContain(draft)
  expect(() => openRoom(game, legacyRoom, draft)).toThrow()
})

it('carries available tilesets into a new room made before the old room was linked', () => {
  expect(openRoom(game, legacyRoom).unlinked).toContain(roomTiles)
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  expect(room.placement.tilesets).toEqual([])
  expect(room.tiles[roomTiles]).toBeDefined()
  room.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, 'new_room', randomUUID(), room.revision, room.placement, false)).toMatchObject({ ok: true })
  expect(openRoom(game, 'new_room').placement.tilesets).toEqual(room.placement.tilesets)
})

function registerNewRoom() {
  const source = openRoom(game, legacyRoom)
  source.placement.tilesets = [{ name: roomTiles, upper: lava, lower: floor }]
  const { passCheck, ...confirmed } = source.placement
  expect(saveRoom(game, legacyRoom, randomUUID(), source.revision, confirmed, true)).toMatchObject({ ok: true })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  expect(publishRoom(game, 'new_room', room.revision)).toEqual({ ok: true })
  return registeredRoomPath(game, 'new_room')
}

function filesUnder(dir: string): Record<string, string> {
  return Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [path, sha256File(path)]
    }))
}

it('blocks the todo registration path without writing over any game files', () => {
  const registered = registerNewRoom()
  writeJsonAtomic(join(registered, '05-map/memo.json'), { user: 'keep' })
  const room = openRoom(game, 'new_room')
  room.placement.terrain[0][1] = lava
  expect(saveRoom(game, 'new_room', randomUUID(), room.revision, room.placement, false)).toMatchObject({ ok: true })
  const before = filesUnder(game)
  const result = registerMake(game, 'new_room')
  expect(filesUnder(game)).toEqual(before)
  expect(result).toEqual({ ok: false, message: blocked })
  const entries = makeEntries('g', game, () => null, new Date().toISOString(), false, () => null)
  expect(entries.find((entry) => entry.char === 'new_room')?.item).toMatchObject({ group: 'stopped', blockedReason: blocked })
})

it.each(['map moved within its folder', 'only registered.json remains'])('never registers again when %s', (scenario) => {
  const registered = registerNewRoom()
  renameSync(join(registered, 'map.json'), join(registered, '05-map/saved-map.json'))
  if (scenario === 'only registered.json remains') renameSync(registered, join(game, 'moved-room'))
  const before = filesUnder(game)
  const room = openRoom(game, 'new_room')
  const result = publishRoom(game, 'new_room', room.revision)
  const direct = registerMake(game, 'new_room')
  expect(filesUnder(game)).toEqual(before)
  expect(room.registered).toBe(true)
  expect(result).toEqual({ ok: false, message: blocked })
  expect(direct).toEqual(result)
})

it('stages the visible stroke before another save replies and recovers it over the latest placement', () => {
  const session = randomUUID()
  const other = randomUUID()
  const room = openRoom(game, legacyRoom)
  const initial = structuredClone(room.placement)
  const first = structuredClone(initial)
  first.terrain[0][1] = lava
  const latest = structuredClone(first)
  latest.terrain[0][2] = lava
  keepRoomDraft(game, legacyRoom, session, first, initial)
  const draft = keepRoomDraft(game, legacyRoom, session, latest, initial)
  const saved = saveRoom(game, legacyRoom, session, room.revision, first, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(existsSync(join(game, draft))).toBe(true)
  expect(readPlacement(game, legacyRoom).terrain[0][2]).toBe(initial.terrain[0][2])

  const current = openRoom(game, legacyRoom)
  current.placement.terrain[0][1] = floor
  current.placement.props[0].x = 4
  expect(saveRoom(game, legacyRoom, other, current.revision, current.placement, false)).toMatchObject({ ok: true })
  expect(saveRoom(game, legacyRoom, session, saved.revision, latest, false)).toMatchObject({ ok: false, draft })

  const recovered = openRoom(game, legacyRoom, draft)
  expect(recovered.placement.terrain[0].slice(1, 3)).toEqual([floor, lava])
  expect(recovered.placement.props[0].x).toBe(4)
  expect(recovered.drafts).not.toContain(draft)
  expect(readPlacement(game, legacyRoom)).toEqual(recovered.placement)
})

it('records paint coordinates even when a stroke returns an old terrain to its original color', () => {
  const { placement } = openRoom(game, legacyRoom)
  expect(placement.terrainEdits).toBeUndefined()
  const first = paintRoomTerrain(placement, [[1, 0]], lava)
  const second = paintRoomTerrain(first, [[1, 0]], floor)
  expect(second.terrain[0][1]).toBe(floor)
  expect(second.terrainEdits).toEqual([{ x: 1, y: 0, terrain: floor }])
})

it('keeps only unsaved edits when a new stroke arrives after the previous write but before its reply', () => {
  const session = randomUUID()
  const room = openRoom(game, legacyRoom)
  const first = paintRoomTerrain(room.placement, [[1, 0]], lava)
  const path = keepRoomDraft(game, legacyRoom, session, first, room.placement)
  expect(saveRoom(game, legacyRoom, session, room.revision, first, false)).toMatchObject({ ok: true })

  const current = openRoom(game, legacyRoom)
  expect(current.drafts).not.toContain(path)
  const other = paintRoomTerrain(current.placement, [[1, 0]], floor)
  expect(saveRoom(game, legacyRoom, randomUUID(), current.revision, other, false)).toMatchObject({ ok: true })
  const second = paintRoomTerrain(first, [[2, 0]], lava)
  keepRoomDraft(game, legacyRoom, session, second, room.placement)

  expect(openRoom(game, legacyRoom, path).placement.terrain[0].slice(1, 3)).toEqual([floor, lava])
})

it('preserves earlier representative-room edits when recording the first explicit brush stroke', () => {
  const maker = join(game, 'art/make')
  for (const name of [legacyRoom, roomTiles]) {
    cpSync(resolve('../examples/sprite-lab/art/make', name), join(maker, name), { recursive: true })
  }
  const old = readPlacement(game, legacyRoom)
  expect(old.terrain[0].slice(1, 3)).toEqual([floor, floor])
  const original = { version: 1, terrain: structuredClone(old.terrain), terrains: old.terrains }
  writeJsonAtomic(join(maker, legacyRoom, '02-pixel/terrain.json'), original)
  old.terrain[0][1] = lava
  writeJsonAtomic(placementPath(game, legacyRoom), old)
  const readLegacyPaint = (dir: string): unknown => JSON.parse(execFileSync('python3', [
    resolve('../tools/make/map_terrain.py'), 'placement-edits', dir
  ], { encoding: 'utf8' }))
  const room = openRoom(game, legacyRoom, undefined, readLegacyPaint)
  const painted = paintRoomTerrain(room.placement, [[2, 0]], floor)
  expect(saveRoom(game, legacyRoom, randomUUID(), room.revision, painted, false)).toMatchObject({ ok: true })
  expect(readPlacement(game, legacyRoom).terrainEdits).toEqual(expect.arrayContaining([
    { x: 1, y: 0, terrain: lava }, { x: 2, y: 0, terrain: floor }
  ]))
  original.terrain[0][2] = lava
  writeJsonAtomic(join(maker, legacyRoom, '02-pixel/terrain.json'), original)
  expect(readLegacyPaint(join(maker, legacyRoom))).toMatchObject({ terrainEdits: expect.arrayContaining([
    { x: 1, y: 0, terrain: lava }, { x: 2, y: 0, terrain: floor }
  ]) })
})
