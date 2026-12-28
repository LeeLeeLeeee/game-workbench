import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createSkill } from '../../src/main/assets/playAssets'
import { createBlankRoom, openRoom, saveRoom, tryRoomVersion } from '../../src/main/maker/roomEditor'
import { roomCellFoot } from '../../src/shared/maker/room'
import { withMapHeight } from '../../src/shared/maker/roomHeight'
import { STANDIN_ENEMY, STANDIN_HERO, STANDIN_ITEM } from '../../src/shared/maker/standin'
import { newSkill } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/test-prereqs'

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.'), getPath: () => tmpdir() }, dialog: {}, shell: {}, BrowserWindow: {}, ipcMain: {} }))

const GODOT = requirePrereqs('godot').godot ?? ''
const ADDON = resolve('../godot/addons/workbench_play')

it.each(['side', 'top-down', 'quarter'] as const)('fights stand-ins with real skills in a %s room, and opens the door of a cleared room', (view) => {
  const game = mkdtempSync(join(tmpdir(), 'wb-standin-fight-'))
  onTestFinished(() => rmSync(game, { recursive: true, force: true }))
  for (const folder of ['.workbench', 'art/make', 'addons', 'assets/characters']) mkdirSync(join(game, folder), { recursive: true })
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Standins"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', view }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 16, characterHeightRatio: 2 }))
  cpSync(ADDON, join(game, 'addons/workbench_play'), { recursive: true })
  const skill = (character: string) => {
    const folder = join(game, 'assets/characters', character)
    mkdirSync(folder)
    const motion = (frameCount: number) => ({ frameWidth: 24, frameHeight: 32, frameCount, fps: 10, loop: false })
    const picture = (frames: number) => PNG.sync.write(Object.assign(new PNG({ width: 24 * frames, height: 32 }), { data: Buffer.alloc(24 * frames * 32 * 4, 255) }))
    writeFileSync(join(folder, '기준그림.png'), picture(1))
    writeFileSync(join(folder, '공격.png'), picture(4))
    writeFileSync(join(folder, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', motions: { 기준그림: motion(1), 공격: motion(4) } }))
    const made = createSkill(game, { ...newSkill('new', '베기', character, '공격', 4, 1, 'melee', view === 'side' ? 'side' : 'top'),
      hitboxes: [{ id: 'cut', from: 1, to: 1, group: 1, box: { x: 0, y: -32, width: 34, height: 32 } }] })
    if (!made.ok) throw new Error(made.message)
    return made.id
  }
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: {
    [STANDIN_HERO]: { nearMiss: { enabled: true, cells: 0.5 } },
    hero: { keys: { Z: skill('hero') } }, foe: { attacks: [{ to: 2, skill: skill('foe') }] } } }))
  const y = view === 'side' ? 11 : 7
  const room = (hero: string, enemy: string, lunge = false, walls: [number, number][] = [], layout?: 'raised' | 'cliff' | 'reach' | 'stairs' | 'straddle' | 'pair') => {
    const made = createBlankRoom(game, { view, tileSize: 16, size: [30, 14] }, 'right')
    if (!made.ok) throw new Error(made.message)
    const opened = openRoom(game, made.room), { revision } = opened
    const heights = Array.from({ length: 14 }, (_, row) => row > 4 && row < 10 ? '000111111111'.padEnd(30, '0') : '0'.repeat(30))
    if (layout && !['raised', 'pair'].includes(layout)) heights.fill('1111111'.padEnd(30, '0'))
    const placement = layout && layout !== 'pair' ? withMapHeight(opened.placement, {
      heightStep: 8, heights, stairs: layout === 'stairs' || layout === 'straddle' ? [-1, 0, 1].map(dy => ({ cell: [7, y + dy], up: 'W' as const })) : [], heightFaces: ''
    }) as typeof opened.placement : opened.placement
    // The app offers a stand-in only while the game has no character, but one already placed stays.
    placement.actors = [{ asset: hero, at: roomCellFoot(placement, [6, y]), scale: 1, tag: 'player', order: 0 },
      { asset: enemy, at: roomCellFoot(placement, [layout === 'reach' ? 11 : 8, y]), scale: 1, tag: 'enemy', order: 1 }]
    if (lunge) placement.actors[1].lunge = { warnMs: 500, cells: 4, ...(enemy === 'foe' && !layout && { stopPx: 12, motion: '공격' }) }
    else placement.exits[0].opens = 'enemy-clear'
    if (layout === 'pair' || layout === 'straddle') placement.actors.push({ ...placement.actors[1], at: roomCellFoot(placement, [4, y]), order: 2 })
    placement.passEdits = [...placement.passEdits, ...walls.map(([x, y]) => ({ x, y, pass: 'block' as const }))]
    const saved = saveRoom(game, made.room, randomUUID(), revision, placement, false)
    if (!saved.ok) throw new Error(saved.message)
    const tried = tryRoomVersion(game, made.room, openRoom(game, made.room).revision, ADDON)
    if (!tried.ok) throw new Error(tried.message)
    return tried.scene.path
  }
  const made = createBlankRoom(game, { view, tileSize: 16, size: [30, 14] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const { placement, revision } = openRoom(game, made.room)
  const at = roomCellFoot(placement, [6, y])
  placement.actors = [{ asset: STANDIN_HERO, at, scale: 1, tag: 'player', order: 0 }]
  placement.items = [{ asset: STANDIN_ITEM, at, order: 1 }, { asset: STANDIN_ITEM, at, order: 2, role: 'key' }]
  placement.exits[0].opens = 'key'
  placement.goal = { item: STANDIN_ITEM, count: 1, area: [10, y, 1, 1] }
  const saved = saveRoom(game, made.room, randomUUID(), revision, placement, false)
  if (!saved.ok) throw new Error(saved.message)
  const pickup = tryRoomVersion(game, made.room, openRoom(game, made.room).revision, ADDON)
  if (!pickup.ok) throw new Error(pickup.message)
  const scenes = [room('hero', STANDIN_ENEMY), room(STANDIN_HERO, 'foe'), room(STANDIN_HERO, STANDIN_ENEMY)]
  const lunges = [room(STANDIN_HERO, STANDIN_ENEMY, true), room(STANDIN_HERO, 'foe', true)]
  // Raised floors draw at 0, over a warning at -1.
  if (view === 'quarter') lunges.push(room(STANDIN_HERO, STANDIN_ENEMY, true, [], 'raised'))
  const pair = view === 'side' ? '' : room(STANDIN_HERO, 'foe', true, [], 'pair')
  const cliff = view === 'quarter' ? room(STANDIN_HERO, STANDIN_ENEMY, true, [], 'cliff') : ''
  const stairs = view === 'quarter' ? room(STANDIN_HERO, STANDIN_ENEMY, true, [], 'stairs') : ''
  // A skill that reaches over the edge still comes near it, and two enemies on a stair and its landing part.
  const reach = view === 'quarter' ? room(STANDIN_HERO, 'foe', false, [], 'reach') : ''
  const straddle = view === 'quarter' ? room(STANDIN_HERO, STANDIN_ENEMY, true, [], 'straddle') : ''
  // A wall between them: only a room seen from above has a way round it.
  const walled = room(STANDIN_HERO, STANDIN_ENEMY, true, Array.from({ length: view === 'side' ? 2 : 5 }, (_, i) => [7, view === 'side' ? y - i : y - 2 + i]))
  writeFileSync(join(game, 'test.gd'), `extends SceneTree

func _initialize(): run.call_deferred()

func press(down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = KEY_Z
	event.keycode = KEY_Z
	event.pressed = down
	Input.parse_input_event(event)

func run() -> void:
	var collect = load("res://${pickup.scene.path}").instantiate()
	root.add_child(collect)
	current_scene = collect
	for i in 6: await physics_frame
	var picked := [collect.links.item_count("${STANDIN_ITEM}"), collect.links.hud_key_count(), collect.links.closed_count(), collect.ending.won]
	var door: Array = collect.links.exits()[0].cell
	collect.player.position = collect.room.cell_center(Vector2i(int(door[0]) - 1, int(door[1])))
	collect.links.try_key_door()
	picked.append_array([collect.links.hud_key_count(), collect.links.closed_count()])
	collect.player.position = collect.room.cell_center(Vector2i(10, ${y}))
	for i in 3: await process_frame
	picked.append(collect.ending.won)
	print("PICKED:", JSON.stringify(picked))
	paused = false
	collect.free()
	await process_frame
	for path in ${JSON.stringify(scenes)}:
		var scene = load("res://" + path).instantiate()
		root.add_child(scene)
		current_scene = scene
		var least: int = scene.life.hp
		for i in 260:
			await physics_frame
			if i % 30 == 10: press(true)
			if i % 30 == 14: press(false)
			least = mini(least, scene.life.hp)
		print("ROOM:", JSON.stringify([scene.fight.enemies.size(), scene.links.closed_count(), least < 5]))
		scene.free()
		await process_frame
	for path in ${JSON.stringify(lunges)}:
		for dodge in [false, true]:
			var scene = load("res://" + path).instantiate()
			root.add_child(scene)
			current_scene = scene
			for i in 8: await physics_frame
			var foe = scene.fight.enemies[0]
			var play = foe.plays[0].play
			var start: Vector2 = foe.node.position
			var aim: Vector2 = scene.player.position
			var hp: int = scene.life.hp
			var warning = play._warn.duplicate(true)
			var seen: bool = play.z_index == (0 if scene.room.view == "side" or scene.room.height_at(start) > 0 else -1)
			# Step just clear of the strip. The hero's head still overlaps it from above.
			if dodge: scene.player.position += Vector2(-19, 0) if scene.room.view == "side" else Vector2(0, 15)
			for i in 14: await physics_frame
			var fixed = not warning.is_empty() and play._warn == warning and foe.node.position == start
			var near = false
			var poses := {}
			for i in 24:
				await physics_frame
				if foe.sprite.get_meta("workbench_motion", "") == "공격":
					poses[foe.sprite.get_meta("workbench_cut", -1)] = true
				near = near or scene.fight._near._last.values().has(false)
			var chosen = foe.mark.asset == "foe"
			var landed = absf(foe.node.position.distance_to(aim) - (12 if chosen else 0)) < 1.0 and (poses.size() >= 2) == chosen
			var resting: Vector2 = foe.node.position
			for i in 16: await physics_frame
			print("DASH:", JSON.stringify([fixed, landed, resting == foe.node.position, scene.fight.enemy_casts == 1,
				scene.life.hp == hp - (0 if dodge else 1), not dodge or near, scene.fight.hint.is_empty(), seen]))
			scene.free()
			await process_frame
	for trial in ${JSON.stringify([pair, cliff, stairs].filter(Boolean).flatMap(path => path === pair ? [[path, false]] : [[path, false], [path, true]]))}:
		var scene = load("res://" + trial[0]).instantiate()
		root.add_child(scene)
		current_scene = scene
		var fight = scene.fight
		var one = fight.enemies[0]
		var start = one.node.position
		if fight.enemies.size() == 2:
			var two = fight.enemies[1]
			var other = two.node.position
			for i in 22: await physics_frame
			var fixed = start == one.node.position and other == two.node.position
			var landed = false
			for i in 44:
				await physics_frame
				if one.node.position.distance_to(scene.player.position) < 1 and two.node.position.distance_to(scene.player.position) < 1:
					landed = true
			var gap = fight._flat(one.node.position - two.node.position).length()
			print("PAIR:", JSON.stringify([fixed, landed, gap > 18, fight.enemy_casts]))
		else:
			if trial[1]:
				one.node.position = scene.player.position
				scene.player.position = start
				start = one.node.position
			var goal = scene.player.position
			for i in 46: await physics_frame
			var label = "CLIFF:" if trial[0] == "${cliff}" else "STAIRS:"
			print(label, JSON.stringify([start == one.node.position, fight.enemy_casts, one.node.position.distance_to(goal) < 1]))
		scene.free()
		await process_frame
	for path in ${JSON.stringify([reach, straddle].filter(Boolean))}:
		var scene = load("res://" + path).instantiate()
		root.add_child(scene)
		current_scene = scene
		var fight = scene.fight
		if fight.enemies.size() == 1:
			var hp: int = scene.life.hp
			for i in 240: await physics_frame
			print("REACH:", JSON.stringify([fight.enemy_casts > 0, scene.life.hp < hp]))
		else:
			var one = fight.enemies[0]
			var two = fight.enemies[1]
			var stair: Vector2 = scene.room.cell_center(Vector2i(7, ${y}))
			var landing: Vector2 = scene.room.cell_center(Vector2i(6, ${y}))
			for enemy in fight.enemies: enemy.rest_until = INF
			scene.player.position = scene.room.cell_center(Vector2i(20, ${y}))
			one.node.position = stair.lerp(landing, 0.45)
			two.node.position = stair.lerp(landing, 0.55)
			for i in 30: await physics_frame
			print("STRADDLE:", fight._flat(one.node.position - two.node.position).length() > 10)
		scene.free()
		await process_frame
	var walled = load("res://${walled}").instantiate()
	root.add_child(walled)
	current_scene = walled
	var hurt := false
	for i in 500:
		await physics_frame
		hurt = hurt or walled.life.hp < 5
		if hurt: break
	print("WALLED:", JSON.stringify([hurt, walled.fight.enemy_casts]))
	quit()
`)
  spawnSync(GODOT, ['--headless', '--editor', '--import', '--path', game], { encoding: 'utf8', timeout: 60_000 })
  const result = spawnSync(GODOT, ['--headless', '--fixed-fps', '60', '--path', game, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 60_000 })
  expect(result.stderr).not.toMatch(/SCRIPT ERROR|asset\.json/)
  expect(result.stdout).toContain('PICKED:[1,1,1,false,0,0,true]')
  expect(result.stdout.split('\n').filter(line => line.startsWith('DASH:')).map(line => JSON.parse(line.slice(5))))
    .toEqual(Array(lunges.length * 2).fill(Array(8).fill(true)))
  if (pair) expect(result.stdout).toContain('PAIR:[true,true,true,2]')
  if (cliff) expect(result.stdout.split('CLIFF:[true,0,false]')).toHaveLength(3)
  if (stairs) expect(result.stdout.split('STAIRS:[false,1,true]')).toHaveLength(3)
  if (reach) expect(result.stdout).toContain('REACH:[true,true]')
  if (straddle) expect(result.stdout).toContain('STRADDLE:true')
  expect(result.stdout).toContain(`WALLED:${JSON.stringify(view === 'side' ? [false, 0] : [true, 1])}`)
  // [enemies left, doors still closed, the hero was hurt]
  expect(result.stdout.split('\n').filter((line) => line.startsWith('ROOM:')).map((line) => JSON.parse(line.slice(5)))).toEqual([
    [0, 0, expect.any(Boolean)], // The real hero's skill fells the stand-in.
    [1, 1, true], // A real enemy's skill hurts the stand-in hero. The hero has no skill to fell it.
    [1, 0, true] // Nothing can fell this one, so the door does not wait for it.
  ])
})
