import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { characterRoom } from '../../src/main/characterRoom'
import { createBlankRoom, openRoom, publishRoom, saveRoom } from '../../src/main/maker/roomEditor'
import type { MapV2 } from '../../src/shared/maker/map'
import { copyRoomExample, legacyRoom, registeredRoomPath } from '../fixtures/rooms'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))

const scripts = resolve('../godot/addons/workbench_play')
let game: string, room: string
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-empty-room-'))
  copyRoomExample(resolve('.'), game)
  rmSync(registeredRoomPath(game, legacyRoom), { recursive: true })
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 17] }, 'right')
  if (!made.ok) throw new Error(made.message)
  room = made.room
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

type Actor = MapV2['actors'][number]
const knight = (at: [number, number], tag: string): Actor => ({ asset: 'knight', at, tag, scale: 1, order: 0 })
/** Puts the room in the game with a rock and these characters, and returns its saved picture. */
function publish(actors: Actor[]): string {
  const opened = openRoom(game, room)
  const props = [{ name: 'draft_cave_rock', x: 12, y: 14 }]
  const saved = saveRoom(game, room, randomUUID(), opened.revision, { ...opened.placement, props, actors }, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, room, saved.revision, undefined, undefined, scripts)).toMatchObject({ ok: true })
  return pixels(readFileSync(join(registeredRoomPath(game, room), 'map-preview.png')))
}
const pixels = (png: Buffer): string => { const { width, height, data } = PNG.sync.read(png); return `${width}x${height} ${data.toString('base64')}` }
const shown = (): string => pixels(Buffer.from(characterRoom(game, 'knight')?.image.split(',')[1] ?? '', 'base64'))

it('leaves out the characters placed in the room and keeps its props', () => {
  const empty = publish([])
  const full = publish([knight([80, 240], 'player'), knight([320, 240], 'enemy')])
  expect(full).not.toBe(empty)
  expect(shown()).toBe(empty)
  const file = join(registeredRoomPath(game, 'draft_cave_rock'), 'draft_cave_rock.png')
  const rock = PNG.sync.read(readFileSync(file))
  rock.data.fill(255)
  writeFileSync(file, PNG.sync.write(rock))
  expect(shown()).not.toBe(empty)
})

it('stands the character on its feet in the room when one above the room made the saved picture taller', () => {
  publish([knight([80, 240], 'player'), knight([320, 4], 'enemy')])
  const { preview } = JSON.parse(readFileSync(join(registeredRoomPath(game, room), 'map.json'), 'utf8')) as { preview: { origin: [number, number] } }
  expect(preview.origin[1]).toBeGreaterThan(0)
  const found = characterRoom(game, 'knight')
  expect(found?.ground?.at).toEqual([0, 0])
  expect(found?.at[0]).toBe(80)
})

it('shows the saved picture when a prop of the room cannot be read', () => {
  const full = publish([knight([80, 240], 'player')])
  rmSync(join(registeredRoomPath(game, 'draft_cave_rock'), 'draft_cave_rock.png'))
  expect(shown()).toBe(full)
})
