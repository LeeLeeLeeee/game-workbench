import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import rules from '../../src/shared/maker/heightRules.json'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

// W99 g3 review 2: map.gd takes the same step range as TS and Python. Below one px per tread a ground stair's first tread
// sits at height 0, its band is -1 and HeightPiece reads -1 as "every surface", drawing the stair twice.
it.skipIf(!existsSync(godot))('map.gd refuses a level lower than one px per tread, as the TS and Python readers do', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-height-step-'))
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Height step test"\n')
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), join(root, 'map.gd'))
    writeFileSync(join(root, 'test.gd'), `extends SceneTree
func _initialize() -> void:
	var room = preload("res://map.gd").new()
	var out := {}
	for step in [1, 2, 3, 4, 16, 17]:
		var data := {"heightStep": step, "heights": ["10"], "stairs": [], "heightFaces": "stone"}
		out[str(step)] = room._height_problem(data, Vector2(2, 1), 16).size() == 0
	room.free()
	print("HEIGHT_STEP:" + JSON.stringify(out))
	quit()
`)
    const result = spawnSync(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 20_000 })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).not.toContain('SCRIPT ERROR')
    const line = result.stdout.split('\n').find((text) => text.startsWith('HEIGHT_STEP:'))
    expect(line, result.stdout + result.stderr).toBeDefined()
    expect(rules.treads).toBe(4)
    expect(JSON.parse(line!.slice('HEIGHT_STEP:'.length))).toEqual({ 1: false, 2: false, 3: false, 4: true, 16: true, 17: false })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
