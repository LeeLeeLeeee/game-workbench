import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { adoptRoomMainScene, projectMainScene, withMainScene } from '../../src/main/maker/roomMainScene'

let game: string
const project = () => readFileSync(join(game, 'project.godot'), 'utf8')
const scene = (version: number) => `res://generated/rooms/lake/${version}/room.tscn`
// What 「게임 폴더 추가」 writes for a new game (config.ts addGame) after the gym add-on is enabled.
const NEW_GAME = 'config_version=5\n\n[application]\nconfig/name="lake"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\ntextures/vram_compression/import_etc2_astc=true\n\n[autoload]\nGym="*res://addons/gym/gym.gd"\n'

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-main-scene-'))
  writeFileSync(join(game, 'project.godot'), NEW_GAME)
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('makes the first tried room the main scene of a new game and keeps a backup', () => {
  expect(adoptRoomMainScene(game, scene(1))).toBe(true)
  expect(project()).toBe(NEW_GAME.replace('config/name="lake"\n', `config/name="lake"\nrun/main_scene="${scene(1)}"\n`))
  expect(readdirSync(join(game, '.workbench/project-godot-backups'))).toHaveLength(1)
})

it('moves a main scene the app set on to the newest tried room', () => {
  adoptRoomMainScene(game, scene(1))
  expect(adoptRoomMainScene(game, scene(2))).toBe(false)
  expect(projectMainScene(project())).toBe(`"${scene(2)}"`)
})

it('leaves a main scene the user chose alone', () => {
  adoptRoomMainScene(game, scene(1))
  const chosen = project().replace(`run/main_scene="${scene(1)}"`, 'run/main_scene="uid://b8x3main"')
  writeFileSync(join(game, 'project.godot'), chosen)
  expect(adoptRoomMainScene(game, scene(2))).toBe(false)
  expect(project()).toBe(chosen)

  const own = mkdtempSync(join(tmpdir(), 'wb-main-scene-own-'))
  try {
    const text = 'config_version=5\n\n[application]\nrun/main_scene="res://main.tscn"\n'
    writeFileSync(join(own, 'project.godot'), text)
    expect(adoptRoomMainScene(own, scene(1))).toBe(false)
    expect(readFileSync(join(own, 'project.godot'), 'utf8')).toBe(text)
    expect(existsSync(join(own, '.workbench/main-scene.json'))).toBe(false)
  } finally { rmSync(own, { recursive: true, force: true }) }
})

it('adds [application] when project.godot has none and keeps Windows line ends', () => {
  expect(withMainScene('config_version=5\n', scene(1))).toBe(`config_version=5\n\n[application]\n\nrun/main_scene="${scene(1)}"\n`)
  expect(withMainScene('[application]\r\nconfig/name="a"\r\n\r\n[rendering]\r\n', scene(1)))
    .toBe(`[application]\r\nconfig/name="a"\r\nrun/main_scene="${scene(1)}"\r\n\r\n[rendering]\r\n`)
})
