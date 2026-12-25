import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { importSoundFiles } from '../../src/main/assets/sounds'
import { playGodotScene, reimportGodot, runGodotHeadless } from '../../src/main/infra/godotRunner'
import { fixturePng } from '../fixtures/png'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { wav } from '../fixtures/wav'

const godot = requirePrereqs('godot').godot ?? ''

it('plays the new ground for an already published room whose Godot cache still holds the old ground', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-room-import-'))
  try {
    const scene = 'res://generated/rooms/room/published.tscn'
    const sceneFile = join(game, scene.slice('res://'.length))
    const room = join(game, 'assets/characters/room')
    const ground = join(room, 'map-ground.png')
    const resultFile = join(game, 'ground-size.txt')
    mkdirSync(dirname(sceneFile), { recursive: true })
    mkdirSync(room, { recursive: true })
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
    writeFileSync(sceneFile, `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://probe.gd" id="1"]

[node name="Room" type="Node2D"]
script = ExtResource("1")
map_folder = "res://assets/characters/room"
`)
    writeFileSync(join(game, 'probe.gd'), `extends Node2D
@export var map_folder := ""

func _ready() -> void:
	var ground := load(map_folder.path_join("map-ground.png")) as Texture2D
	var result := FileAccess.open("res://ground-size.txt", FileAccess.WRITE)
	result.store_string(str(ground.get_width()))
	get_tree().quit()
`)
    const writeGround = (width: number) => writeFileSync(ground, fixturePng(width, 16, data => data.fill(255)))
    writeGround(16)
    const mtime = 1_700_000_000
    utimesSync(ground, mtime, mtime)
    const imported = await reimportGodot(godot, game)
    expect(imported.code, imported.combinedTail).toBe(0)
    writeGround(32)
    utimesSync(ground, mtime, mtime)

    const oldRun = await runGodotHeadless({ executable: godot, args: ['--headless', '--path', game, '--scene', scene] })
    expect(oldRun.code, oldRun.combinedTail).toBe(0)
    expect(readFileSync(resultFile, 'utf8')).toBe('16')

    const launcher = join(game, 'godot-headless')
    writeFileSync(launcher, `#!/bin/sh\nexec "${godot}" --headless "$@"\n`)
    chmodSync(launcher, 0o755)
    await new Promise<void>((resolve, reject) => {
      void playGodotScene(launcher, game, scene, undefined, resolve).catch(reject)
    })
    expect(readFileSync(resultFile, 'utf8')).toBe('32')
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

it('plays a sound registered after the last import though every picture is up to date, and one Godot cannot read stops nothing', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-sound-import-'))
  try {
    const scene = 'res://generated/rooms/room/published.tscn'
    const room = join(game, 'assets/characters/room'), runs = join(game, 'runs.txt')
    mkdirSync(join(game, 'generated/rooms/room'), { recursive: true })
    mkdirSync(room, { recursive: true })
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
    writeFileSync(join(room, 'map-ground.png'), fixturePng(16, 16, data => data.fill(255)))
    writeFileSync(join(game, scene.slice('res://'.length)), `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://probe.gd" id="1"]

[node name="Room" type="Node2D"]
script = ExtResource("1")
map_folder = "res://assets/characters/room"
`)
    writeFileSync(join(game, 'probe.gd'), `extends Node2D
@export var map_folder := ""

func _ready() -> void:
	var heard := []
	for sound in ["sound-1/source.wav", "sound-2/source.ogg"]:
		var file: String = "res://assets/sounds/" + sound
		heard.append(ResourceLoader.exists(file) and load(file) is AudioStream)
	var result := FileAccess.open("res://heard.txt", FileAccess.WRITE)
	result.store_string(str(heard))
	get_tree().quit()
`)
    const launcher = join(game, 'godot-headless')
    writeFileSync(launcher, `#!/bin/sh\necho "$*" >> "${runs}"\nexec "${godot}" --headless "$@"\n`)
    chmodSync(launcher, 0o755)
    const imported = await reimportGodot(godot, game)
    expect(imported.code, imported.combinedTail).toBe(0)
    /** What the game heard, and how many imports ran for it. */
    const play = async (): Promise<[string, number]> => {
      rmSync(runs, { force: true })
      await new Promise<void>((resolve, reject) => { void playGodotScene(launcher, game, scene, undefined, resolve).catch(reject) })
      return [readFileSync(join(game, 'heard.txt'), 'utf8'), readFileSync(runs, 'utf8').split('\n').filter(line => line.includes('--import')).length]
    }
    expect(await play()).toEqual(['[false, false]', 0])
    expect(importSoundFiles(game, [{ name: 'tick.wav', bytes: wav(0.2) }])).toMatchObject({ ok: true, id: 'sound-1' })
    expect(await play()).toEqual(['[true, false]', 1])
    expect(await play()).toEqual(['[true, false]', 0])
    // The header alone passes the app's check.
    expect(importSoundFiles(game, [{ name: 'broken.ogg', bytes: Buffer.concat([Buffer.from('OggS'), Buffer.alloc(40)]) }])).toMatchObject({ ok: true, id: 'sound-2' })
    expect(await play()).toEqual(['[true, false]', 1])
    expect(existsSync(join(game, 'assets/sounds/sound-2/source.ogg.import'))).toBe(true)
    expect(await play()).toEqual(['[true, false]', 0])
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
