import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { characterSettingsOf } from '../../src/main/characterSettings'
import { installedRoomRuntime, previewScripts, refreshInstalledRoomRuntime } from '../../src/main/maker/roomRuntime'

// W202: a side_body.gd changed by hand is replaced when Godot opens; its jump goes to the hero first.
const addon = join(__dirname, '../../../godot/addons/workbench_play')
const script = readFileSync(join(addon, 'side_body.gd'), 'utf8')
let game: string
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-hand-jump-'))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'assets/characters/room'), { recursive: true })
  writeFileSync(join(game, 'assets/characters/room/asset.json'), JSON.stringify({ version: 1, kind: 'map', displayName: 'room' }))
  writeFileSync(join(game, 'assets/characters/room/map.json'), JSON.stringify({ version: 2, view: 'side', size: [2, 2], tileSize: 16, pass: ['..', '##'],
    actors: [{ asset: 'hunter', at: [8, 16], tag: 'player', scale: 1, order: 0 }, { asset: 'slime', at: [24, 16], tag: 'enemy', scale: 1, order: 1 }] }))
  mkdirSync(join(game, installedRoomRuntime), { recursive: true })
  for (const file of previewScripts) cpSync(join(addon, file), join(game, installedRoomRuntime, file))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

const settings = (characters: object): void => writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters }))
function open(cells: string, rise: string, more = ''): void {
  writeFileSync(join(game, installedRoomRuntime, 'side_body.gd'), script.replace('jump_cells := 3.25', `jump_cells := ${cells}`).replace('rise_seconds := 0.4', `rise_seconds := ${rise}`) + more)
  refreshInstalledRoomRuntime(game, addon)
  expect(readFileSync(join(game, installedRoomRuntime, 'side_body.gd'), 'utf8')).toBe(script)
}

it('keeps the two numbers with the hero, on the steps a jump has', () => {
  settings({ hunter: { speed: 160 }, slime: { hp: 2 } })
  open('4.1', '0.45')
  expect(characterSettingsOf(game)).toEqual({ hunter: { speed: 160, jump: { cells: 4, riseMs: 450 } }, slime: { hp: 2 } })
  expect(readdirSync(join(game, '.workbench/room-runtime-backups'))).toHaveLength(1)
})

it('keeps only the number that was changed, and nothing when neither was', () => {
  open('3.25', '0.4', '# mine\n')
  expect(characterSettingsOf(game)).toEqual({})
  open('5', '0.4')
  expect(characterSettingsOf(game)).toEqual({ hunter: { jump: { cells: 5 } } })
})

it('leaves a jump set in the app, and a settings file it cannot read', () => {
  settings({ hunter: { jump: { lateMs: 100 } } })
  open('5', '0.5')
  expect(characterSettingsOf(game)).toEqual({ hunter: { jump: { lateMs: 100 } } })
  writeFileSync(join(game, 'workbench-characters.json'), '{')
  open('5', '0.5')
  expect(readFileSync(join(game, 'workbench-characters.json'), 'utf8')).toBe('{')
})
