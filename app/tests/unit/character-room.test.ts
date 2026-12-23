import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { characterRoom } from '../../src/main/characterRoom'

let game: string
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-character-room-'))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

const actor = (asset: string, at: [number, number], tag = 'enemy') => ({ asset, at, tag, scale: 1, order: 0 })
function room(name: string, map: Record<string, unknown>, picture = true): void {
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'map', displayName: name }))
  writeFileSync(join(dir, 'map.json'), JSON.stringify({ version: 2, view: 'side', size: [6, 5], tileSize: 16, preview: { size: [96, 80], origin: [0, 0] },
    pass: ['......', '......', '..==..', '......', '######'], actors: [], ...map }))
  if (picture) writeFileSync(join(dir, 'map-preview.png'), name)
}
const image = (name: string): string => `data:image/png;base64,${Buffer.from(name).toString('base64')}`

it('stands a character in the room it was put in, on the floor below it', () => {
  room('a_first', { actors: [actor('hunter', [8, 64], 'player')] })
  room('b_cave', { preview: { size: [96, 90], origin: [3, 10] }, actors: [actor('hunter', [8, 64], 'player'), actor('bat', [40, 10]), actor('giant', [72, 64])] })
  expect(characterRoom(game, 'bat')).toEqual({ image: image('b_cave'), at: [43, 42] })
  expect(characterRoom(game, 'giant')).toEqual({ image: image('b_cave'), at: [75, 74] })
})

it('stands one that is in no room where the hero stands, in the start room before the others', () => {
  room('a_first', { actors: [actor('hunter', [8, 64], 'player')] })
  room('b_start', { actors: [actor('giant', [72, 64]), actor('hunter', [24, 64], 'player')] })
  expect(characterRoom(game, 'bat')).toEqual({ image: image('a_first'), at: [8, 64] })
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\n\nrun/main_scene="res://generated/rooms/b_start/published.tscn"\n')
  expect(characterRoom(game, 'bat')).toEqual({ image: image('b_start'), at: [24, 64] })
})

it('finds the floor of an empty side room and has no room without a picture or a place to stand', () => {
  expect(characterRoom(game, 'bat')).toBeNull()
  room('no_picture', { actors: [actor('bat', [8, 64])] }, false)
  room('old_room', { version: 1, pass: undefined, actors: undefined })
  expect(characterRoom(game, 'bat')).toBeNull()
  room('z_empty', {})
  expect(characterRoom(game, 'bat')).toEqual({ image: image('z_empty'), at: [48, 64] })
})
