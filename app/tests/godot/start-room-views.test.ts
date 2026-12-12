import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { setGameStartRoom } from '../../src/main/maker/roomMainScene'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const repo = join(__dirname, '../../..')
const addon = join(repo, 'godot/addons/workbench_play')
const scripts = ['map.gd', 'room_preview.gd', 'side_body.gd', 'side_fight.gd', 'top_fight.gd', 'room_links.gd', 'room_objects.gd', 'player_life.gd']

const skill = {
  version: 2, id: 'skill-1', name: 'skill-1', description: '', character: 'knight', motion: 'attack', activeStart: 1, activeEnd: 3, hitFrame: 1,
  damage: 1, cooldownMs: 300, staging: { hitstop: 40, flash: 90, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 },
  effects: [], combat: { dashDistance: 0, dashMs: 180, hitstopTarget: 'both', stunMs: 200, recoveryMs: 100, knockMs: 220, knockEase: 'out',
    knockDirection: 'away', reaction: 'light', flashColor: '#ffffff', flashStrength: 55, delivery: { kind: 'melee' } },
  hitboxes: [{ id: 'front', from: 1, to: 3, group: 1, box: { x: 0, y: -12, width: 30, height: 24 } }]
}

// Prints what Godot's ▶ opened once the room has had a few frames, then quits.
const probe = `extends Node
func _ready() -> void:
	for i in 10:
		await get_tree().process_frame
	var scene := get_tree().current_scene
	var hero = scene.get("player") if scene != null else null
	var fight = scene.get("fight") if scene != null else null
	var start = scene.get("walk_start") if scene != null else null
	print("START %s %s %s %s" % [scene.scene_file_path if scene != null else "", str(hero != null), str(fight != null and fight.hint == "Z 공격"),
		str(hero != null and start != null and (hero as Node2D).position.distance_to(start) < 1.0)])
	get_tree().quit()
`

// W62b: a room seen from above and a quarter-view room chosen as the start room open from Godot's ▶ like a side room.
it.skipIf(!existsSync(godot))('starts the game in a start room seen from above or in quarter view', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-start-views-'))
  const write = (path: string, content: string | Buffer) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const png = (path: string, width: number, height: number) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(255)
    write(path, PNG.sync.write(image))
  }
  try {
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    cpSync(join(repo, 'examples/sprite-lab/assets/characters/knight'), join(root, 'assets/characters/knight'), { recursive: true })
    write('assets/skills/skill-1/skill.json', JSON.stringify(skill))
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    write('probe.gd', probe)
    for (const file of scripts) write(`generated/rooms/_runtime/${file}`, readFileSync(join(addon, file)))
    const rooms = {
      lawn: { view: 'top-down', size: [16, 10], tileSize: 16, ground: [256, 160], at: [72, 88] },
      yard: { view: 'quarter', size: [10, 10], tileSize: 32, ground: [320, 160], at: [160, 72] }
    }
    for (const [name, room] of Object.entries(rooms)) {
      png(`assets/maps/${name}/map-ground.png`, room.ground[0], room.ground[1])
      const map = {
        version: 2, size: room.size, view: room.view, tileSize: room.tileSize, assetRoot: 'res://assets/maps',
        pass: Array(room.size[1]).fill('.'.repeat(room.size[0])), ground: { file: 'map-ground.png', size: room.ground },
        actors: [{ asset: 'knight', at: room.at, tag: 'player', scale: 1, order: 0 }],
        actorAssets: { knight: { file: 'res://assets/characters/knight/idle.png', size: [80, 64], anchor: [40, 64] } }
      }
      write(`generated/rooms/${name}/published.tscn`, [
        '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://generated/rooms/_runtime/room_preview.gd" id="1"]',
        '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")',
        `map_folder = "res://assets/maps/${name}"`, `map_json = ${JSON.stringify(JSON.stringify(map))}`, ''
      ].join('\n'))
    }
    for (const name of Object.keys(rooms)) {
      write('project.godot', '[application]\nconfig/name="Start room views"\n\n[autoload]\nProbe="*res://probe.gd"\n')
      expect(setGameStartRoom(root, name, true)).toEqual({ ok: true })
      expect(readFileSync(join(root, 'project.godot'), 'utf8')).toContain(`run/main_scene="res://generated/rooms/${name}/published.tscn"`)
      const run = spawnSync(godot, ['--headless', '--path', root, '--fixed-fps', '60'], { encoding: 'utf8', timeout: 60_000 })
      const output = run.stdout + run.stderr
      expect(run.status, output).toBe(0)
      expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
      expect(output).toContain(`START res://generated/rooms/${name}/published.tscn true true true`)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
