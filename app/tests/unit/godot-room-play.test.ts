import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { playGodotScene } from '../../src/main/infra/godotRunner'

let dir: string
let game: string
let godot: string
const calls = () => existsSync(join(dir, 'calls.txt')) ? readFileSync(join(dir, 'calls.txt'), 'utf8').trim().split('\n') : []

beforeEach(() => {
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
const waitForCalls = async (count: number) => {
  for (let i = 0; i < 50 && calls().length < count; i++) await new Promise((resolve) => setTimeout(resolve, 20))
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
