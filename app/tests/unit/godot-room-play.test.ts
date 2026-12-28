import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { playGodotScene, scheduleRoomGodotReimport } from '../../src/main/infra/godotRunner'
import { isGodotEditorOpen } from '../../src/main/gym/projectFile'

vi.mock('../../src/main/gym/projectFile', () => ({ isGodotEditorOpen: vi.fn() }))

let dir: string
let game: string
let godot: string
const calls = () => existsSync(join(dir, 'calls.txt')) ? readFileSync(join(dir, 'calls.txt'), 'utf8').trim().split('\n').filter(Boolean) : []

beforeEach(() => {
  vi.mocked(isGodotEditorOpen).mockReset().mockReturnValue(false)
  dir = mkdtempSync(join(tmpdir(), 'wb-godot-play-'))
  game = join(dir, 'game')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  // A stand-in Godot: records its arguments, and an import makes .godot as the real one does.
  godot = join(dir, 'godot')
  writeFileSync(godot, `#!/bin/sh\necho "$*" >> "${join(dir, 'calls.txt')}"\ncase "$*" in *--import*) mkdir -p "${join(game, '.godot')}";; esac\n`)
  chmodSync(godot, 0o755)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const scene = 'res://generated/rooms/lake/1/room.tscn'
const published = 'res://generated/rooms/lake/published.tscn'
const waitForCalls = async (count: number) => {
  for (let i = 0; i < 50 && calls().length < count; i++) await new Promise((resolve) => setTimeout(resolve, 20))
}

function cachedRoom(options: { roomScene: string; folder: string; picture: string; stale?: boolean; cache?: boolean }) {
  const { roomScene, folder, picture, stale = true, cache = true } = options
  const imported = join(game, '.godot/imported')
  const base = `${picture.split('/').at(-1)}-0123456789abcdef0123456789abcdef`
  const md5File = join(imported, base + '.md5')
  const sceneFile = join(game, roomScene.slice(6))
  const png = join(game, folder, picture)
  mkdirSync(dirname(png), { recursive: true })
  mkdirSync(dirname(sceneFile), { recursive: true })
  mkdirSync(imported, { recursive: true })
  writeFileSync(sceneFile, roomScene === published ? `map_folder = "res://${folder}"\n` : '[gd_scene format=3]\n')
  writeFileSync(png, stale ? 'new ground' : 'old ground')
  writeFileSync(png + '.import', `[remap]\npath="res://.godot/imported/${base}.ctex"\n`)
  if (cache) writeFileSync(join(imported, base + '.ctex'), 'texture')
  const digest = (bytes: string) => `source_md5="${createHash('md5').update(bytes).digest('hex')}"\n`
  writeFileSync(md5File, digest('old ground'))
  const finishImport = () => writeFileSync(md5File, digest('new ground'))
  const command = `case "$*" in *--import*) cat "${join(dir, 'fresh.md5')}" > "${md5File}";; esac\n`
  writeFileSync(join(dir, 'fresh.md5'), digest('new ground'))
  writeFileSync(godot, command, { flag: 'a' })
  return finishImport
}

it('imports a new game once before opening its room scene', async () => {
  await playGodotScene(godot, game, scene)
  await waitForCalls(2)
  expect(calls()).toEqual([`--headless --path ${game} --import`, `--path ${game} --scene ${scene} -- --workbench-live`])
})

it('opens the room scene straight away once the game was imported', async () => {
  mkdirSync(join(game, '.godot'))
  await playGodotScene(godot, game, scene)
  await waitForCalls(1)
  expect(calls()).toEqual([`--path ${game} --scene ${scene} -- --workbench-live`])
})

it('previews the start menu without changing the main scene or enabling live room shortcuts', async () => {
  mkdirSync(join(game, '.godot'))
  await playGodotScene(godot, game, published, undefined, undefined, true)
  await waitForCalls(1)
  expect(calls()).toEqual([`--path ${game} --scene ${published} -- --workbench-start`])
  expect(readFileSync(join(game, 'project.godot'), 'utf8')).toBe('config_version=5\n')
})

it.each([true, false])('plays without a new import if the floor is current or has no cached texture (cache %s)', async (cache) => {
  cachedRoom({ roomScene: published, folder: 'assets/characters/lake', picture: 'map-ground.png', cache, stale: !cache })
  await playGodotScene(godot, game, published)
  await waitForCalls(1)
  expect(calls()).toEqual([`--path ${game} --scene ${published} -- --workbench-live`])
  expect(isGodotEditorOpen).not.toHaveBeenCalled()
})

it('waits for the publication refresh and imports only once before playing', async () => {
  cachedRoom({ roomScene: published, folder: 'assets/characters/lake', picture: 'map-ground-motion.png' })
  expect(scheduleRoomGodotReimport(godot, game, [published])).toBe(true)
  await playGodotScene(godot, game, published)
  await waitForCalls(2)
  expect(calls()).toEqual([`--headless --path ${game} --import`, `--path ${game} --scene ${published} -- --workbench-live`])
})

it('waits for an open editor to refresh a saved room picture before playing it', async () => {
  const finishImport = cachedRoom({ roomScene: scene, folder: 'generated/rooms/lake/1', picture: 'pictures/sky.png' })
  vi.mocked(isGodotEditorOpen).mockReturnValue(true)
  await expect(playGodotScene(godot, game, scene)).rejects.toThrow('Godot 편집기에서 이 게임의 가져오기를 마친 뒤')
  expect(calls()).toEqual([])

  finishImport()
  await playGodotScene(godot, game, scene)
  await waitForCalls(1)
  expect(calls()).toEqual([`--path ${game} --scene ${scene} -- --workbench-live`])
})
