import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { ensureGodotImported } from '../../src/main/infra/godotRunner'
import { adoptRoomMainScene } from '../../src/main/maker/roomMainScene'
import { refreshInstalledRoomRuntime } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it.skipIf(!existsSync(godot))('runs a new game\'s first tried room from Godot\'s main scene without gym parse errors', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-first-play-'))
  try {
    // A new game as 「게임 폴더 추가」 leaves it: the gym add-on copied and enabled, Godot never opened (no .godot).
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="first"\n\n[rendering]\n' +
      'renderer/rendering_method="gl_compatibility"\n\n[autoload]\nGym="*res://addons/gym/gym.gd"\n\n[editor_plugins]\n' +
      'enabled=PackedStringArray("res://addons/gym/plugin.cfg")\n')
    cpSync(join(__dirname, '../../../godot/addons/gym'), join(game, 'addons/gym'), { recursive: true })
    mkdirSync(join(game, 'generated/rooms/lake/1'), { recursive: true })
    writeFileSync(join(game, 'generated/rooms/lake/1/room.tscn'), '[gd_scene format=3]\n\n[node name="Room" type="Node2D"]\n')

    expect(adoptRoomMainScene(game, 'res://generated/rooms/lake/1/room.tscn')).toBe(true)
    await ensureGodotImported(godot, game)
    const run = spawnSync(godot, ['--headless', '--path', game, '--quit-after', '5'], { encoding: 'utf8', timeout: 60_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toContain('no main scene')
    expect(output).not.toContain('SCRIPT ERROR')
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

it.skipIf(!existsSync(godot))('opens an installed room with the refreshed runtime and its original layout', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-installed-play-'))
  try {
    const runtime = join(game, 'generated/rooms/_runtime')
    const room = join(game, 'generated/rooms/bell')
    const registered = join(game, 'assets/characters/bell')
    for (const directory of [runtime, room, registered]) mkdirSync(directory, { recursive: true })
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="Installed room"\n')
    writeFileSync(join(runtime, 'room_preview.gd'), 'extends Node2D\n@export var map_folder := ""\n@export var map_json := ""\n')
    const data = { version: 2, view: 'side', size: [2, 2], tileSize: 16, pass: ['..', '##'],
      ground: { file: 'map-ground.png', size: [32, 32] } }
    writeFileSync(join(registered, 'map-ground.png'), PNG.sync.write(new PNG({ width: 32, height: 32 })))
    const scene = `[gd_scene format=3]

[ext_resource type="Script" path="res://generated/rooms/_runtime/room_preview.gd" id="1"]

[node name="Room" type="Node2D"]
script = ExtResource("1")
map_folder = "res://assets/characters/bell"
map_json = ${JSON.stringify(JSON.stringify(data))}
`
    const published = join(room, 'published.tscn')
    writeFileSync(published, scene)
    writeFileSync(join(game, 'check.gd'), `extends SceneTree

func _initialize() -> void:
	check.call_deferred()

func check() -> void:
	var room = load("res://generated/rooms/bell/published.tscn").instantiate()
	root.add_child(room)
	print("ROOM_OBJECTS ", room.has_node("RoomObjects"))
	print("ROOM_LAYOUT ", room.get_node("Room").pass_at(Vector2i(0, 1)))
	quit()
`)
    refreshInstalledRoomRuntime(game, join(__dirname, '../../../godot/addons/workbench_play'))
    const run = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://check.gd'], { encoding: 'utf8', timeout: 30_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    expect(output).toContain('ROOM_OBJECTS true')
    expect(output).toContain('ROOM_LAYOUT block')
    expect(readFileSync(published, 'utf8')).toBe(scene)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
