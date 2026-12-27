import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { copyRoom, createBlankRoom, installedFilmRoom, openRoom, publishRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { sha256File, writeJsonAtomic } from '../../src/main/infra/jsonStore'
import { withMapHeight } from '../../src/shared/maker/roomHeight'
import { tileImage, tilesetFiles, tilesetRoom } from '../fixtures/aixel-tiles'
import { copyRoomExample, floor, lava, legacyRoom, readPlacement, registeredRoomPath, roomTiles } from '../fixtures/rooms'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))

const scripts = resolve('../godot/addons/workbench_play')
let game: string
beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-map-room-')); copyRoomExample(resolve('.'), game) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

const files = (dir: string): Record<string, string> => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => [join(entry.parentPath, entry.name), sha256File(join(entry.parentPath, entry.name))]))
const made = (result: ReturnType<typeof copyRoom>): string => {
  if (!result.ok) throw new Error(result.message)
  return result.room
}

it.each(['side', 'top-down', 'quarter'] as const)('makes the first %s room of a game without AI and puts it in the game', (view) => {
  rmSync(join(game, 'assets/characters'), { recursive: true })
  const room = made(createBlankRoom(game, { view, tileSize: 16, size: [30, 17] }, 'right'))
  const opened = openRoom(game, room)
  expect(opened.warnings).toEqual([])
  expect(opened.placement.pass.at(-1)).toBe((view === 'side' ? '#' : '.').repeat(30))
  expect(opened.placement.pass[0]).toBe('.'.repeat(30))
  expect(opened.placement.exits).toEqual([{ id: 'exit_1', cell: [29, view === 'side' ? 14 : 8], ...(view === 'side' && { tall: true }) }])
  expect(publishRoom(game, room, opened.revision, undefined, undefined, scripts)).toMatchObject({ ok: true })
  expect(existsSync(join(game, 'generated/rooms', room, 'published.tscn'))).toBe(true)
})

it('keeps the ground of raised floors in the picture sent to a film', () => {
  writeJsonAtomic(join(game, 'workbench-map.json'), { version: 1, maps: [2, 3] })
  const room = made(createBlankRoom(game, { view: 'quarter', tileSize: 16, size: [8, 8] }, null))
  const { revision, placement } = openRoom(game, room)
  const heights = Array.from({ length: 8 }, (_, y) => y > 1 && y < 5 ? '00222200' : '00000000')
  const raised = withMapHeight(placement, { heightStep: 8, heights, stairs: [], heightFaces: '' }) as typeof placement
  const saved = saveRoom(game, room, randomUUID(), revision, raised, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, room, saved.revision, undefined, undefined, scripts)).toMatchObject({ ok: true })
  const { ground, frame } = installedFilmRoom(game, room)
  const stored = PNG.sync.read(readFileSync(join(registeredRoomPath(game, room), 'map-ground.png')))
  expect(Buffer.from(ground.data).equals(stored.data)).toBe(true)
  // The flat floor is moved up, not left in place.
  expect(Buffer.from(frame.ground.data).equals(stored.data)).toBe(false)
})

it('names blank rooms one after another', () => {
  const format = { view: 'side', tileSize: 16, size: [20, 12] as [number, number] } as const
  expect([createBlankRoom(game, format, 'left'), createBlankRoom(game, format, 'left')]).toEqual([{ ok: true, room: 'room' }, { ok: true, room: 'room_2' }])
  const name = (room: string) => JSON.parse(readFileSync(join(game, 'art/make', room, '_display.json'), 'utf8')).name
  expect([name('room'), name('room_2')]).toEqual(['새 방', '새 방 2'])
  expect(createBlankRoom(game, { ...format, size: [20, 200] }, 'left')).toMatchObject({ ok: false })
})

it('draws a blank room with a tileset that fits', () => {
  const dir = registeredRoomPath(game, 'side_ground')
  mkdirSync(dir)
  for (const [file, bytes] of Object.entries(tilesetFiles({ view: 'side', layout: 16 }))) writeFileSync(join(dir, file), bytes)
  writeJsonAtomic(join(dir, 'asset.json'), { version: 1, kind: 'tileset', motions: {} })
  const { placement, unlinked } = openRoom(game, made(createBlankRoom(game, { view: 'side', tileSize: 16, size: [20, 12] }, 'left')))
  expect(placement.tilesets).toMatchObject([{ name: 'side_ground' }])
  expect(unlinked).toEqual([])
  const [{ upper }] = placement.tilesets
  expect(placement.terrain.at(-1)).toEqual(Array(20).fill(upper))
  expect(placement.pass.at(-1)).toBe('#'.repeat(20))
})

it('copies a whole room and leaves the original as it was', () => {
  const source = openRoom(game, legacyRoom)
  const { passCheck, ...room } = source.placement
  room.tilesets = [{ name: roomTiles, upper: lava, lower: floor }]
  room.exits = [{ id: 'west', cell: [0, 3], opens: 'enemy-clear', link: { room: legacyRoom, exit: 'west' } }]
  room.actors = [{ asset: 'knight', at: [40, 40], scale: 1, tag: 'player', order: 90 }, { asset: 'knight', at: [80, 40], scale: 1, tag: 'enemy', order: 91, override: { hp: 9 } }]
  room.rest = [48, 48]
  const saved = saveRoom(game, legacyRoom, randomUUID(), source.revision, room, true)
  if (!saved.ok) throw new Error(saved.message)
  const folders = [join(game, 'art/make', legacyRoom), registeredRoomPath(game, legacyRoom)]
  const before = folders.map(files)

  const copy = made(copyRoom(game, legacyRoom))
  const placed = readPlacement(game, copy)
  expect(placed).toMatchObject({ terrain: room.terrain, props: room.props, tilesets: room.tilesets, exits: [{ id: 'west', cell: [0, 3], opens: 'enemy-clear' }] })
  expect(placed.exits[0]).not.toHaveProperty('link')
  expect(placed.actors).toEqual([room.actors[1]])
  expect(placed).not.toHaveProperty('rest')

  const opened = openRoom(game, copy)
  opened.placement.props = opened.placement.props.slice(1)
  expect(saveRoom(game, copy, randomUUID(), opened.revision, opened.placement, false)).toMatchObject({ ok: true })
  expect(publishRoom(game, copy, openRoom(game, copy).revision, undefined, undefined, scripts)).toMatchObject({ ok: true })
  expect(folders.map(files)).toEqual(before)
})

it('copies a room that is only in the game, with its drawn ground', () => {
  const dir = registeredRoomPath(game, 'drawn')
  mkdirSync(dir)
  writeJsonAtomic(join(dir, 'asset.json'), { version: 1, kind: 'map', displayName: '그린 방', motions: {} })
  writeJsonAtomic(join(dir, 'map.json'), { ...tilesetRoom('unused'), view: 'side', tilesets: [] })
  writeFileSync(join(dir, 'map-preview.png'), tileImage(128, 128))
  writeFileSync(join(dir, 'map-ground.png'), tileImage(128, 128))
  const copy = made(copyRoom(game, 'drawn'))
  expect(copy).toBe('drawn_2')
  expect(existsSync(join(game, 'art/make/drawn'))).toBe(false)
  const { revision } = openRoom(game, copy)
  expect(publishRoom(game, copy, revision, undefined, undefined, scripts)).toMatchObject({ ok: true })
  const preview = (room: string) => PNG.sync.read(readFileSync(join(registeredRoomPath(game, room), 'map-preview.png')))
  expect(preview(copy).data.equals(preview('drawn').data)).toBe(true)
})
