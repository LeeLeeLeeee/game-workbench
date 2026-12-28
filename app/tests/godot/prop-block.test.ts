import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('sweeps each pair of feet, leaves partial cells at both ends of a pursuit, and respects a painted passage', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-prop-block-'))
  try {
    const { write } = projectFiles(root)
    write('project.godot', '[application]\nconfig/name="Prop block test"\n')
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), join(root, 'map.gd'))
    write('assets/characters/box/prop.json', JSON.stringify({ footprint: [3, 1], anchor: [97, 249],
      collision: { x: 34, y: 196, width: 123, height: 53 } }))
    write('test.gd', `extends SceneTree
func _initialize():
	var room = preload("res://map.gd").new()
	room.size = Vector2i(30, 17)
	room.tile_size = 64
	room.view = "top-down"
	for i in 17:
		room._pass.append(".".repeat(30))
	var data = {"props": [{"name":"box","x":10,"y":10,"blockBy":"collision"}]}
	room._build_prop_blocks(data)
	var feet = Vector2(23, 6)
	var a = Vector2(649, 678)
	var b = Vector2(900, 678)
	assert(room.hits_prop(a, b, feet))
	assert(room.hits_prop(a, a + Vector2.RIGHT, feet))
	assert(not room.hits_prop(a, a + Vector2.RIGHT, feet / 2))
	assert(not room.hits_prop(b, Vector2(819, 678), feet))
	room.hero_radius = feet
	var inside = Vector2(736, 678)
	assert(room._clear_at(room.safe_spot(inside, inside)))
	for route in [[a,b],[b,a]]:
		var pos = route[0]
		for i in 180:
			var step = pos.move_toward(room.next_step(pos, route[1], true, feet), 4)
			assert(not room.hits_prop(pos, step, feet))
			pos = step
		assert(pos == route[1])
	data.passEdits = [{"x":11,"y":10,"pass":"walk"}]
	room._build_prop_blocks(data)
	assert(not room.hits_prop(Vector2(736, 600), Vector2(736, 740), feet))
	room.free()
	print("prop walk ok")
	quit()
`)
    const run = spawnSync(godot, ['--headless', '--path', root, '--script', 'test.gd', '--quit-after', '2'], { encoding: 'utf8', timeout: 10000 })
    expect(run.stdout + run.stderr).toContain('prop walk ok')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
