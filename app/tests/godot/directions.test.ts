import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('picks drawn and mirrored directions, and warns once about a missing motion', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-directions-'))
  try {
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/directions.gd'), join(game, 'directions.gd'))
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    writeFileSync(join(game, 'check.gd'), `extends SceneTree

const Directions = preload("res://directions.gd")

func _initialize() -> void:
	var top: Dictionary = {
		"directions": {"set": "top-down", "base": "e", "flip": {"w": "e"}},
		"motions": {
			"other": {"of": "jump", "dir": "n"},
			"walk-front": {"of": "walk", "dir": "s"},
			"walk-back": {"of": "walk", "dir": "n"},
		},
	}
	assert(Directions.pick(top, "walk", Vector2.RIGHT) == {"motion": "walk", "flip": false})
	assert(Directions.pick(top, "walk", Vector2.LEFT) == {"motion": "walk", "flip": true})
	assert(Directions.pick(top, "walk", Vector2(0.1, 1)) == {"motion": "walk-front", "flip": false})
	assert(Directions.pick(top, "walk", Vector2.UP) == {"motion": "walk-back", "flip": false})
	assert(Directions.pick(top, "walk", Vector2.ZERO) == {"motion": "walk", "flip": false})
	# Eight travel headings map to four top-down sectors.
	for heading: Vector2 in [Vector2.RIGHT, Vector2.ONE, Vector2.DOWN, Vector2(-1, 1), Vector2.LEFT, -Vector2.ONE, Vector2.UP, Vector2(1, -1)]:
		var sector := Directions.sector(top, heading)
		var expected := {"s": "walk-front", "n": "walk-back", "e": "walk", "w": "walk"}
		assert(Directions.pick(top, "walk", heading) == {"motion": expected[sector], "flip": sector == "w"})
	var lateral := {
		"directions": {"set": "top-down", "base": "s", "drawn": ["s", "e", "n", "w"], "flip": {}},
		"motions": {
			"walk": {}, "walk-east": {"of": "walk", "dir": "e", "partRig": {"groundY": 19}},
			"stand": {}, "stand-east": {"of": "stand", "dir": "e"}, "기준그림-w": {},
		},
	}
	assert(Directions.pick(lateral, "walk", Vector2.LEFT) == {"motion": "walk-east", "flip": true, "groundY": 19})
	assert(Directions.pick(lateral, "stand", Vector2.LEFT, true) == {"motion": "stand-east", "flip": true})
	lateral.motions.erase("stand-east")
	assert(Directions.pick(lateral, "stand", Vector2.LEFT, true) == {"motion": "기준그림-w", "flip": false})
	lateral.motions["walk-west"] = {"of": "walk", "dir": "w"}
	assert(Directions.pick(lateral, "walk", Vector2.LEFT) == {"motion": "walk-west", "flip": false})
	var usable := func(name: String) -> bool: return name != "walk-west"
	assert(Directions.pick(lateral, "walk", Vector2.LEFT, false, usable) == {"motion": "walk-east", "flip": true, "groundY": 19})
	lateral.motions.erase("walk-east")
	assert(Directions.pick(lateral, "walk", Vector2.RIGHT) == {"motion": "walk-west", "flip": true})
	var quarter: Dictionary = {
		"directions": {"set": "quarter", "base": "se", "flip": {"sw": "se", "nw": "ne"}},
		"motions": {
			"walk": {"frameHeight": 32, "groundY": 20},
			"walk-far": {"of": "walk", "dir": "ne"},
			"기준그림": {"frameHeight": 32.0, "directionGroundY": 27.0},
			"기준그림-ne": {"of": "기준그림", "dir": "ne", "frameHeight": 32, "groundY": 20, "directionGroundY": 25},
		},
	}
	assert(Directions.pick(quarter, "walk", Vector2(2, 1)) == {"motion": "walk", "flip": false})
	assert(Directions.pick(quarter, "walk", Vector2(-2, 1)) == {"motion": "walk", "flip": true})
	assert(Directions.pick(quarter, "walk", Vector2(2, -1)) == {"motion": "walk-far", "flip": false})
	assert(Directions.pick(quarter, "walk", Vector2(-2, -1)) == {"motion": "walk-far", "flip": true})
	assert(Directions.pick(quarter, "기준그림", Vector2(2, 1)) == {"motion": "기준그림", "flip": false, "groundY": 27})
	assert(Directions.pick(quarter, "기준그림", Vector2(-2, 1)) == {"motion": "기준그림", "flip": true, "groundY": 27})
	assert(Directions.pick(quarter, "기준그림", Vector2(2, -1)) == {"motion": "기준그림-ne", "flip": false, "groundY": 25})
	assert(Directions.pick(quarter, "기준그림", Vector2(-2, -1)) == {"motion": "기준그림-ne", "flip": true, "groundY": 25})
	var mixed := quarter.duplicate(true)
	mixed.directions.drawn = ["se", "ne", "sw", "nw"]
	mixed.directions.flip = {}
	for dir: String in ["ne", "sw", "nw"]:
		mixed.motions["stand-" + dir] = {"of": "stand", "dir": dir}
	var nw := Vector2(-2, -1)
	assert(Directions.pick(mixed, "stand", nw, true) == {"motion": "stand-nw", "flip": false})
	assert(Directions.pick(mixed, "walk", nw) == {"motion": "walk-far", "flip": true})
	assert(Directions.pick(mixed, "walk", Vector2(-2, 1)) == {"motion": "walk", "flip": true})
	mixed.motions["walk-left"] = {"of": "walk", "dir": "nw"}
	assert(Directions.pick(mixed, "walk", nw) == {"motion": "walk-left", "flip": false})
	mixed.motions.erase("walk-far")
	assert(Directions.pick(mixed, "walk", Vector2(2, -1)) == {"motion": "walk-left", "flip": true})
	quarter.motions["stand"] = {"frameHeight": 32, "groundY": 22}
	assert(Directions.pick(quarter, "stand", Vector2(-2, -1), true) == {"motion": "기준그림-ne", "flip": true, "groundY": 25})
	quarter.motions["stand-ne"] = {"of": "stand", "dir": "ne", "frameHeight": 32, "groundY": 24}
	assert(Directions.pick(quarter, "stand", Vector2(-2, -1), true) == {"motion": "stand-ne", "flip": true})
	quarter.motions.erase("stand-ne")
	assert(Directions.pick(quarter, "stand", Vector2(-2, 1), true) == {"motion": "stand", "flip": true})
	quarter.motions["기준그림-ne"].directionGroundY = 32
	assert(Directions.pick(quarter, "기준그림", Vector2(2, -1)) == {"motion": "기준그림-ne", "flip": false})
	assert(Directions.pick({}, "walk", Vector2.LEFT) == {"motion": "walk", "flip": true})
	for i in range(2):
		assert(Directions.pick(quarter, "jump", Vector2(-1, -1)) == {"motion": "jump", "flip": true})
	print("direction cases passed")
	quit()
`)
    const result = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://check.gd'], { encoding: 'utf8', timeout: 15000 })
    const log = result.stdout + result.stderr
    expect(result.status, log).toBe(0)
    expect(log).not.toMatch(/(?:SCRIPT )?ERROR/)
    expect(log).toContain('direction cases passed')
    expect(log.match(/방향 동작이 없습니다/g)).toHaveLength(1)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}, 20000)
