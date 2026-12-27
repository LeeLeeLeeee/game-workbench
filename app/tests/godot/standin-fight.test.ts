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
import { STANDIN_ENEMY, STANDIN_HERO } from '../../src/shared/maker/standin'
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
    hero: { keys: { Z: skill('hero') } }, foe: { attacks: [{ to: 2, skill: skill('foe') }] } } }))
  const y = view === 'side' ? 11 : 7
  const room = (hero: string, enemy: string) => {
    const made = createBlankRoom(game, { view, tileSize: 16, size: [30, 14] }, 'right')
    if (!made.ok) throw new Error(made.message)
    const { revision, placement } = openRoom(game, made.room)
    // The app offers a stand-in only while the game has no character, but one already placed stays.
    placement.actors = [{ asset: hero, at: roomCellFoot(placement, [6, y]), scale: 1, tag: 'player', order: 0 },
      { asset: enemy, at: roomCellFoot(placement, [8, y]), scale: 1, tag: 'enemy', order: 1 }]
    placement.exits[0].opens = 'enemy-clear'
    const saved = saveRoom(game, made.room, randomUUID(), revision, placement, false)
    if (!saved.ok) throw new Error(saved.message)
    const tried = tryRoomVersion(game, made.room, openRoom(game, made.room).revision, ADDON)
    if (!tried.ok) throw new Error(tried.message)
    return tried.scene.path
  }
  const scenes = [room('hero', STANDIN_ENEMY), room(STANDIN_HERO, 'foe'), room(STANDIN_HERO, STANDIN_ENEMY)]
  writeFileSync(join(game, 'test.gd'), `extends SceneTree

func _initialize(): run.call_deferred()

func press(down: bool) -> void:
	var event := InputEventKey.new()
	event.physical_keycode = KEY_Z
	event.keycode = KEY_Z
	event.pressed = down
	Input.parse_input_event(event)

func run() -> void:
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
	quit()
`)
  spawnSync(GODOT, ['--headless', '--editor', '--import', '--path', game], { encoding: 'utf8', timeout: 60_000 })
  const result = spawnSync(GODOT, ['--headless', '--fixed-fps', '60', '--path', game, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 60_000 })
  expect(result.stderr).not.toMatch(/SCRIPT ERROR|asset\.json/)
  // [enemies left, doors still closed, the hero was hurt]
  expect(result.stdout.split('\n').filter((line) => line.startsWith('ROOM:')).map((line) => JSON.parse(line.slice(5)))).toEqual([
    [0, 0, expect.any(Boolean)], // The real hero's skill fells the stand-in.
    [1, 1, true], // A real enemy's skill hurts the stand-in hero. The hero has no skill to fell it.
    [1, 0, true] // Nothing can fell this one, so the door does not wait for it.
  ])
})
