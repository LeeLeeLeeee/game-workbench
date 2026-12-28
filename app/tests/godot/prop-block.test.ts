import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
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
	# Feet as wide as the cell still fit through what a person painted open.
	assert(not room.hits_prop(Vector2(736, 600), Vector2(736, 740), Vector2(32, 9)))
	assert(room.hits_prop(Vector2(690, 600), Vector2(690, 740), Vector2(32, 9)))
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

it('sends wide feet around, stops a side enemy at the picture, opens a broken prop and lets nothing drop inside', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-prop-block-'))
  try {
    const { write } = projectFiles(root)
    write('project.godot', '[application]\nconfig/name="Prop block play test"\n')
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(root, 'addons/workbench_play'), { recursive: true })
    write('assets/characters/box/prop.json', JSON.stringify({ footprint: [3, 1], anchor: [97, 249],
      collision: { x: 34, y: 196, width: 123, height: 53 } }))
    write('assets/characters/low/prop.json', JSON.stringify({ footprint: [2, 1], anchor: [32, 32],
      collision: { x: 9.6, y: 11.2, width: 44.8, height: 19.2 } }))
    write('test.gd', `extends SceneTree
const MapLoader = preload("res://addons/workbench_play/map.gd")
const SideFight = preload("res://addons/workbench_play/side_fight.gd")
const SideBody = preload("res://addons/workbench_play/side_body.gd")
const DropSpots = preload("res://addons/workbench_play/drop_spots.gd")
func room_of(view: String, size: Vector2i, tile: int, data: Dictionary):
	var room = MapLoader.new()
	root.add_child(room)
	room.size = size
	room.tile_size = tile
	room.view = view
	for y in size.y:
		room._pass.append(("#" if view == "side" and y == 15 else ".").repeat(size.x))
	room._build_prop_blocks(data)
	return room
func _initialize():
	var room = room_of("quarter", Vector2i(12, 9), 32, {"props": [{"name":"low","x":4,"y":3,"blockBy":"collision"}, {"name":"low","x":3,"y":5,"blockBy":"collision"}]})
	var feet := Vector2(17, 5)
	var pos := Vector2(168, 20)
	for i in 500:
		var step: Vector2 = pos.move_toward(room.next_step(pos, Vector2(311, 105), true, feet), 2.5)
		if room.hits_prop(pos, step, feet):
			break
		pos = step
	print("wide feet arrive ", pos == Vector2(311, 105))
	room.free()

	room = room_of("side", Vector2i(30, 17), 64, {"props": [{"name":"box","x":10,"y":14,"pass":"block","blockBy":"collision"}]})
	room._build_ledges(64)
	var fight = SideFight.new()
	fight.room = room
	var node := Node2D.new()
	room.add_child(node)
	node.position = Vector2(480, 960)
	var body = SideBody.new()
	body.player_input = false
	root.add_child(body)
	body.setup(room, node)
	for i in 200:
		fight._walk({"node": node, "body": body, "fly": false, "height": 60.0}, 2.0)
		body.step(1.0 / 60, 0, false, false)
	print("side enemy ", node.position)
	print("side drop ", DropSpots.spots(room, Vector2(735, 850), 1, Vector2(300, 960), body)[0].y)
	fight.free()
	body.free()
	room.free()

	var data := {"terrains":[{"id":"water","pass":"block"}], "terrain":[], "props":[{"name":"box","x":10,"y":10,"blockBy":"collision","change":{"to":"broken"}}]}
	for y in 17:
		var row := []
		row.resize(30)
		row.fill("water")
		data.terrain.append(row)
	room = room_of("top-down", Vector2i(30, 17), 64, data)
	room._map_data = data
	room._saved_rows = room._pass.duplicate()
	room._build_collision(1, 64)
	room._placed_props[0] = {"sprite": Sprite2D.new(), "spot": Vector2.ZERO}
	room.change_prop(0)
	print("broken ", room.pass_at(Vector2i(11, 10)), " ", room._prop_blocks.size())
	room._placed_props[0].sprite.free()
	room.free()

	var door := {"name":"box","x":10,"y":10,"facing":"left","swapFootprint":true,"change":{"to":"open","pass":"walk"}}
	data.props = [door]
	room = room_of("quarter", Vector2i(30, 17), 64, data)
	room._map_data = data
	room._saved_rows = room._pass.duplicate()
	room._build_collision(1, 64)
	room._placed_props[0] = {"sprite": Sprite2D.new(), "spot": Vector2.ZERO}
	print("door cells ", room.prop_cells(door))
	var span = room._placed_footprint(door, {"footprint":[3,1]})
	print("door foot ", room._prop_foot(Vector2i(10, 10), span))
	room._pass_again(room.prop_cells(door))
	print("door closed ", room.pass_at(Vector2i(10, 12)), " ", room.pass_at(Vector2i(12, 10)))
	room.change_prop(0)
	print("door open ", room.pass_at(Vector2i(10, 12)), " ", room.pass_at(Vector2i(12, 10)))
	room._placed_props[0].sprite.free()
	room.free()
	quit()
`)
    const run = spawnSync(godot, ['--headless', '--path', root, '--script', 'test.gd'], { encoding: 'utf8', timeout: 30000 })
    const out = run.stdout + run.stderr
    expect(out).toContain('wide feet arrive true')
    expect(out).toContain('side enemy (656.0, 960.0)')
    expect(out).toContain('side drop 896.0')
    expect(out).toContain('broken walk 0')
    expect(out).toContain('door cells [(10, 10), (10, 11), (10, 12)]')
    expect(out).toContain('door foot (512.0, 384.0)')
    expect(out).toContain('door closed block walk')
    expect(out).toContain('door open walk walk')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
