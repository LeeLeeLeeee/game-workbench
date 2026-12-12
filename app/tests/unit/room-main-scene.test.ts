import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { adoptPublishedRoomScene, adoptRoomMainScene, gameStartRoom, projectMainScene, setGameStartRoom, withMainScene } from '../../src/main/maker/roomMainScene'

let game: string
const project = () => readFileSync(join(game, 'project.godot'), 'utf8')
const scene = (version: number, room = 'lake') => `res://generated/rooms/${room}/${version}/room.tscn`
const published = (room: string) => `res://generated/rooms/${room}/published.tscn`
const main = () => projectMainScene(project())
// 「게임에 넣기」 writes a side room's published scene.
function publish(room: string) {
  mkdirSync(join(game, 'generated/rooms', room), { recursive: true })
  writeFileSync(join(game, 'generated/rooms', room, 'published.tscn'), '[gd_scene format=3]\n')
}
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

it('moves a tried version of the room to its published scene when the room goes into the game', () => {
  adoptRoomMainScene(game, scene(1))
  publish('lake')
  expect(adoptPublishedRoomScene(game, 'lake')).toBe(true)
  expect(main()).toBe(`"${published('lake')}"`)
  expect(gameStartRoom(game)).toEqual({ room: 'lake' })
  expect(adoptPublishedRoomScene(game, 'lake')).toBe(false)
})

it('starts a game without a main scene in the first published room', () => {
  publish('lake')
  expect(adoptPublishedRoomScene(game, 'lake')).toBe(true)
  expect(main()).toBe(`"${published('lake')}"`)
})

it('leaves the main scene when another room goes into the game or the room has no published scene', () => {
  adoptRoomMainScene(game, scene(1))
  publish('bell')
  expect(adoptPublishedRoomScene(game, 'bell')).toBe(false)
  expect(main()).toBe(`"${scene(1)}"`)
  // A top-down room has no published scene to start in.
  expect(adoptPublishedRoomScene(game, 'lake')).toBe(false)
  expect(main()).toBe(`"${scene(1)}"`)
  publish('lake')
  adoptPublishedRoomScene(game, 'lake')
  expect(adoptPublishedRoomScene(game, 'bell')).toBe(false)
  expect(main()).toBe(`"${published('lake')}"`)
})

it('keeps the start room when another room is tried', () => {
  publish('lake')
  adoptPublishedRoomScene(game, 'lake')
  expect(adoptRoomMainScene(game, scene(3, 'boss'))).toBe(false)
  expect(main()).toBe(`"${published('lake')}"`)
  expect(gameStartRoom(game)).toEqual({ room: 'lake' })
})

it('never moves a main scene the user chose on 「게임에 넣기」', () => {
  adoptRoomMainScene(game, scene(1))
  const chosen = project().replace(`run/main_scene="${scene(1)}"`, `run/main_scene="${scene(1, 'bell')}"`)
  writeFileSync(join(game, 'project.godot'), chosen)
  publish('bell')
  expect(adoptPublishedRoomScene(game, 'bell')).toBe(false)
  expect(project()).toBe(chosen)
})

it('sets the start room only for a room in the game, and asks before replacing a scene the user chose', () => {
  expect(setGameStartRoom(game, 'bell', true)).toMatchObject({ ok: false })
  publish('bell')
  expect(setGameStartRoom(game, 'bell', false)).toMatchObject({ ok: false })
  expect(projectMainScene(project())).toBeNull()

  writeFileSync(join(game, 'project.godot'), project().replace('config/name="lake"\n', 'config/name="lake"\nrun/main_scene="res://menu.tscn"\n'))
  expect(setGameStartRoom(game, 'bell', true)).toMatchObject({ ok: false, chosen: 'res://menu.tscn' })
  expect(main()).toBe('"res://menu.tscn"')
  expect(setGameStartRoom(game, 'bell', true, true)).toEqual({ ok: true })
  expect(main()).toBe(`"${published('bell')}"`)
  expect(gameStartRoom(game)).toEqual({ room: 'bell' })

  // Written by the app now: the next start room needs no question.
  publish('lake')
  expect(setGameStartRoom(game, 'lake', true)).toEqual({ ok: true })
  expect(gameStartRoom(game)).toEqual({ room: 'lake' })
})
