import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { writeJsonAtomic } from '../../src/main/infra/jsonStore'
import { playRooms } from '../../src/main/maker/playRooms'
import { createBlankRoom, keepRoomDraft, noteRoomCheck, openRoom, publishRoom, sameRegisteredRoom, saveRoom, saveRoomVersion } from '../../src/main/maker/roomEditor'
import type { CameraView } from '../../src/shared/maker/kinds'
import { roomChecksPath } from '../../src/shared/maker/roomChecks'
import { paintRoomTerrain, roomSceneLayout, sameRoomPlacementIgnoringTerrainLabels, type RoomPlacement } from '../../src/shared/maker/room'
import { registeredRoomPath } from '../fixtures/rooms'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))

let game: string
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-kept-fields-'))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Rooms"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

function blank(view: CameraView, door: 'left' | 'right' = 'left'): string {
  const made = createBlankRoom(game, { view, tileSize: 16, size: [20, 12] }, door)
  if (!made.ok) throw new Error(made.message)
  return made.room
}
function save(room: string, change: (placement: RoomPlacement) => RoomPlacement): void {
  const { placement, revision } = openRoom(game, room)
  const saved = saveRoom(game, room, randomUUID(), revision, change(placement), true)
  if (!saved.ok) throw new Error(saved.message)
}
const site = (map: RoomPlacement, at: [number, number]) => ({ tileset: 'grass', terrain: map.terrain[at[1]][at[0]], at })
const hidden = (map: RoomPlacement, ...cells: [number, number][]): RoomPlacement =>
  ({ ...map, terrainDetailEdits: { ...map.terrainDetailEdits, hidden: cells.map((at) => ({ ...site(map, at), place: 'inside' as const })) } })
const pinned = (map: RoomPlacement, ...cells: [number, number][]): RoomPlacement =>
  ({ ...map, terrainDetailEdits: { ...map.terrainDetailEdits, pinned: cells.map((at) => ({ ...site(map, at), piece: 'stone' })) } })
const placementFile = (room: string) => join(game, 'art/make', room, '05-map/placement.json')

it.each([true, false])('recovers the front wall height a draft set to low=%s', (low) => {
  const room = blank('quarter')
  const withLow = (map: RoomPlacement, value: boolean): RoomPlacement => {
    const { lowFrontWalls: _, ...rest } = map
    return value ? { ...rest, lowFrontWalls: true } : rest
  }
  if (!low) save(room, (map) => withLow(map, true))
  const base = openRoom(game, room).placement
  const draft = keepRoomDraft(game, room, randomUUID(), withLow(base, low), base)
  save(room, (map) => ({ ...map, seed: map.seed + 1 }))
  const recovered = openRoom(game, room, draft)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement.lowFrontWalls ?? false).toBe(low)
  expect(recovered.placement.seed).toBe(base.seed + 1)
  expect(existsSync(join(game, draft))).toBe(false)
})

it('recovers the tile details a draft hid, showed again and pinned next to those another window saved', () => {
  const room = blank('top-down')
  save(room, (map) => hidden(map, [1, 1], [2, 2]))
  const base = openRoom(game, room).placement
  const draft = keepRoomDraft(game, room, randomUUID(), pinned(hidden(base, [2, 2], [3, 3]), [4, 4]), base)
  save(room, (map) => pinned(map, [5, 5]))
  const recovered = openRoom(game, room, draft)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement.terrainDetailEdits?.hidden?.map(({ at }) => at)).toEqual([[2, 2], [3, 3]])
  expect(recovered.placement.terrainDetailEdits?.pinned?.map(({ at }) => at)).toEqual([[5, 5], [4, 4]])
  expect(existsSync(join(game, draft))).toBe(false)
})

it('recovers a draft that showed every hidden tile detail again', () => {
  const room = blank('top-down')
  save(room, (map) => hidden(map, [1, 1]))
  const base = openRoom(game, room).placement
  const { terrainDetailEdits: _, ...shown } = base
  const draft = keepRoomDraft(game, room, randomUUID(), shown, base)
  expect(openRoom(game, room, draft).placement).not.toHaveProperty('terrainDetailEdits')
})

it('keeps a draft\'s tile detail with the terrain it was put on until the user chooses that terrain', () => {
  const room = blank('top-down')
  save(room, (map) => ({ ...map, terrains: [...map.terrains, ...['sand', 'mud'].map((id) => ({ ...map.terrains[0], id, name: id }))] }))
  const base = openRoom(game, room).placement
  const mine = hidden(paintRoomTerrain(base, [[1, 1]], 'sand'), [1, 1], [3, 3])
  const draft = keepRoomDraft(game, room, randomUUID(), mine, base)
  save(room, (map) => hidden(paintRoomTerrain(map, [[1, 1], [3, 3]], 'mud'), [2, 2]))
  const asked = openRoom(game, room, draft)
  expect(asked.recovery?.conflicts).toMatchObject([{ kind: 'terrain', x: 1, y: 1, saved: 'mud', mine: 'sand' }])
  // [3, 3] was hidden on terrain another window has painted over since.
  expect(asked.placement.terrainDetailEdits?.hidden?.map(({ at }) => at)).toEqual([[2, 2]])
  const picked = openRoom(game, room, draft, undefined, { revision: asked.revision, id: asked.recovery!.conflicts[0].id, use: 'mine' })
  expect(picked.recovery).toBeUndefined()
  expect(picked.placement.terrainDetailEdits?.hidden).toEqual([expect.objectContaining({ at: [2, 2] }), expect.objectContaining({ at: [1, 1], terrain: 'sand' })])
})

it('takes a change of tile details alone for a changed room and puts it in the game', () => {
  const room = blank('top-down')
  expect(publishRoom(game, room, openRoom(game, room).revision)).toMatchObject({ ok: true })
  const before = openRoom(game, room)
  expect(before.inGame).toBe(true)
  save(room, (map) => hidden(map, [1, 1]))
  const after = openRoom(game, room)
  expect(after.inGame).toBe(false)
  expect(roomSceneLayout(after.placement)).not.toBe(roomSceneLayout(before.placement))
  expect(sameRoomPlacementIgnoringTerrainLabels(before.placement, after.placement, 'game')).toBe(false)
  // An empty record, as resizing a room leaves, is no change.
  expect(sameRegisteredRoom({ ...before.placement, terrainDetailEdits: { hidden: [], pinned: [] } }, before.placement)).toBe(true)
  expect(roomSceneLayout({ ...before.placement, terrainDetailEdits: { hidden: [], pinned: [] } })).toBe(roomSceneLayout(before.placement))

  expect(playRooms(game, resolve('../godot/addons/workbench_play'))).toMatchObject({ ok: true, rooms: [{ room }] })
  expect(JSON.parse(readFileSync(join(registeredRoomPath(game, room), 'map.json'), 'utf8')).terrainDetailEdits)
    .toEqual(after.placement.terrainDetailEdits)
  expect(openRoom(game, room).inGame).toBe(true)
})

it('saves the sounds of a room, puts them in the game and takes them out again', () => {
  const room = blank('side')
  const sounds = { music: { sound: 'song', volume: 40 }, ambience: { sound: 'rain', volume: 30 }, pickupSound: { sound: 'coin', volume: 80 } }
  const inGame = () => JSON.parse(readFileSync(join(registeredRoomPath(game, room), 'map.json'), 'utf8')) as Record<string, unknown>
  const publish = () => expect(publishRoom(game, room, openRoom(game, room).revision)).toMatchObject({ ok: true })
  publish()
  for (const key of Object.keys(sounds)) expect(inGame()).not.toHaveProperty(key)

  save(room, (map) => ({ ...map, ...sounds }))
  expect(JSON.parse(readFileSync(placementFile(room), 'utf8'))).toMatchObject(sounds)
  expect(openRoom(game, room)).toMatchObject({ placement: sounds, inGame: false })
  publish()
  expect(inGame()).toMatchObject(sounds)
  expect(openRoom(game, room).inGame).toBe(true)

  save(room, ({ ambience: _, pickupSound: __, ...map }) => map)
  expect(openRoom(game, room).inGame).toBe(false)
  publish()
  expect(inGame()).toMatchObject({ music: sounds.music })
  for (const key of ['ambience', 'pickupSound']) expect(inGame()).not.toHaveProperty(key)
})

it.each(['return', 'waiting', 'rename'])('keeps the old shadow data of the other room when a door joins it (%s)', (way) => {
  const [a, b] = [blank('side', 'right'), blank('side', 'left')]
  const id = (room: string) => openRoom(game, room).placement.exits[0].id
  const link = (room: string, to: { room: string; exit?: string }) => save(room, (map) => ({ ...map, exits: map.exits.map((exit) => ({ ...exit, link: to })) }))
  if (way === 'rename') link(b, { room: a, exit: id(a) })
  if (way === 'waiting') link(b, { room: a })
  openRoom(game, b)
  const old = { shadowPalette: ['#101820'], wallShades: [{ at: [1, 1], set: 'old' }] }
  writeJsonAtomic(placementFile(b), { ...JSON.parse(readFileSync(placementFile(b), 'utf8')), ...old })
  const before = readFileSync(placementFile(b), 'utf8')

  if (way === 'return') link(a, { room: b, exit: id(b) })
  if (way === 'waiting') save(a, (map) => ({ ...map, exits: [...map.exits.map(({ link: _, ...exit }) => exit), { id: 'exit_9', cell: [5, 10] }] }))
  if (way === 'rename') {
    const { placement, revision } = openRoom(game, a)
    const [exit] = placement.exits
    const saved = saveRoom(game, a, randomUUID(), revision, { ...placement, exits: [{ ...exit, id: 'east' }] }, true, undefined, [{ from: exit.id, to: 'east' }])
    if (!saved.ok) throw new Error(saved.message)
  }
  expect(readFileSync(placementFile(b), 'utf8')).not.toBe(before)
  expect(JSON.parse(readFileSync(placementFile(b), 'utf8'))).toMatchObject(old)
})

it.each([['broken', '{"checks": ['], ['of a newer app', '{"schemaVersion": 2, "checks": []}']])('leaves play checks it cannot read as they are (%s)', (_, text) => {
  const room = blank('side')
  expect(saveRoomVersion(game, room, openRoom(game, room).revision)).toMatchObject({ ok: true })
  noteRoomCheck(game, room, 1, { tried: 'problem', note: '문에 끼임' })
  const file = join(game, roomChecksPath(room))
  writeFileSync(file, text)
  expect(() => noteRoomCheck(game, room, 1, { opened: true })).toThrow('점검 기록')
  expect(readFileSync(file, 'utf8')).toBe(text)
  // The room itself still opens.
  expect(openRoom(game, room).versions?.versions).toHaveLength(1)
})
