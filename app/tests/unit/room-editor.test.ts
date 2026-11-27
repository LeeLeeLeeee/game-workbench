import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { assetOverview } from '../../src/main/assets/overview'
import { createRoom, openRoom, publishRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { createMakeStore } from '../../src/main/maker/store'
import { getMake } from '../../src/main/maker/usecases'
import { writeJsonAtomic } from '../../src/main/infra/jsonStore'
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
  expect(room.placement).not.toHaveProperty('passCheck')
  expect(existsSync(registeredRoomPath(game, 'new_room'))).toBe(false)
  expect(publishRoom(game, 'new_room', room.revision)).toEqual({ ok: true })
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
  expect(publishRoom(game, legacyRoom, revision)).toMatchObject({ ok: false, message: '지형의 통행을 먼저 확인하세요.' })
  placement.props[0].x = 2
  expect(saveRoom(game, legacyRoom, session, revision, placement, false)).toMatchObject({ ok: true })
  const again = openRoom(game, legacyRoom)
  expect(again.placement).toMatchObject({ passCheck: 'needed', props: [{ ...placement.props[0] }, ...placement.props.slice(1)] })
  const { passCheck, ...confirmed } = again.placement
  expect(saveRoom(game, legacyRoom, session, again.revision, confirmed, false)).toMatchObject({ ok: false })
  expect(saveRoom(game, legacyRoom, session, again.revision, confirmed, true)).toMatchObject({ ok: true })
  const checked = openRoom(game, legacyRoom)
  expect(checked.placement).not.toHaveProperty('passCheck')
  expect(publishRoom(game, legacyRoom, checked.revision)).toMatchObject({
    ok: false, message: expect.stringContaining('이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다.')
  })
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
