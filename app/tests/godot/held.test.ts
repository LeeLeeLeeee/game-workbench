import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it('plays marked, sided and legacy grips on Sprite2D and AnimatedSprite2D', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-held-'))
  const run = (...args: string[]) => {
    const result = spawnSync(godot, ['--headless', '--path', game, ...args], { encoding: 'utf8', timeout: 20000 })
    const log = result.stdout + result.stderr
    expect(result.status, log).toBe(0)
    expect(log).not.toMatch(/(?:SCRIPT )?ERROR/)
    return log
  }
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const hand = { version: 1, source: 'marked', frames: [{ at: [2, 3], pose: 'swing_a', layer: 'back' }, null] }
    const rig = { version: 1, source: 'rig', frames: [hand.frames[0], hand.frames[0]], hands: {
      left: [{ at: [6, 4], pose: 'swing_a', layer: 'back' }, null],
      right: [{ at: [1, 2], pose: 'swing_a', layer: 'back' }, null]
    } }
    const rightOnly = { ...rig, hands: { right: rig.hands.right } }
    const unknown = { ...rightOnly, sideUnknown: [true, false] }
    const legacy = { ...hand, source: 'rig' }
    // Only the left hand was set in the game: 3,3 behind the body, though this weapon asks to be in front of it.
    const left = { ...rig, source: 'marked', sideUnknown: [false, true], edited: ['left'],
      hands: { ...rig.hands, left: [{ at: [3, 3], pose: 'swing_a', layer: 'back' }, null] } }
    writeFileSync(join(game, 'asset.json'), JSON.stringify({ version: 1, motions: {
      attack: { hand }, rig: { hand: rig }, rightOnly: { hand: rightOnly }, unknown: { hand: unknown }, legacy: { hand: legacy }, left: { hand: left }
    } }))
    for (const [name, size, grip] of [['pick', 16, [4, 5]], ['sword', 32, [5, 7]]] as const) {
      mkdirSync(join(game, name))
      writeFileSync(join(game, name, 'item.json'), JSON.stringify({
        size, poseSet: { version: 1, sheet: 'tool.poses.png', poses: { swing_a: { cell: 2, grip } } },
        hold: name === 'pick' ? { hand: 'left', layer: 'front' } : { hand: 'right' }
      }))
      if (name === 'pick') writeFileSync(join(game, name, 'default.json'), JSON.stringify({
        size, poseSet: { version: 1, sheet: 'tool.poses.png', poses: { swing_a: { cell: 2, grip } } }
      }))
      writeFileSync(join(game, name, 'tool.poses.png'), PNG.sync.write(new PNG({ width: 4 * size, height: size })))
    }
    writeFileSync(join(game, 'plain.json'), '{"size":16,"grip":[4,5]}')
    writeFileSync(join(game, 'check.gd'), `extends SceneTree
const Held = preload("res://addons/workbench_play/held.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	for width in [8, 9]:
		for animated in [false, true]:
			var actor := Node2D.new()
			root.add_child(actor)
			var image := Image.create_empty(width * (1 if animated else 2), 8, false, Image.FORMAT_RGBA8)
			var texture := ImageTexture.create_from_image(image)
			var sprite: Node2D
			if animated:
				var pictures := SpriteFrames.new()
				pictures.add_animation("swing")
				pictures.add_frame("swing", texture)
				pictures.add_frame("swing", texture)
				sprite = AnimatedSprite2D.new()
				sprite.sprite_frames = pictures
				sprite.animation = "swing"
			else:
				sprite = Sprite2D.new()
				sprite.texture = texture
				sprite.hframes = 2
			actor.add_child(sprite)
			sprite.position = Vector2(30, 40)
			sprite.scale = Vector2(2, 3)
			sprite.offset = Vector2(5, -6)
			var held := Held.new()
			actor.add_child(held)
			held.motions = {"swing": "attack", "기준그림": "attack"}
			held.setup(sprite, "res://asset.json", "res://pick/item.json")
			var weapon := sprite.get_child(0) as Sprite2D
			var origin := Vector2(1, -10)
			assert(weapon.position == origin + Vector2(-2, -2))
			assert(weapon.global_position == sprite.position + weapon.position * sprite.scale)
			assert(weapon.region_rect == Rect2(32, 0, 16, 16) and weapon.visible and weapon.show_behind_parent)
			sprite.flip_h = true
			await process_frame
			await process_frame
			assert(weapon.position == origin + Vector2(width - 16 - 2 + 4, -2))
			assert(weapon.flip_h)
			sprite.centered = false
			held.set_item("res://sword/item.json")
			assert(weapon.position == Vector2(5 + width - 32 - 2 + 5, -6 + 3 - 7))
			assert(weapon.region_rect == Rect2(64, 0, 32, 32))
			sprite.frame = 1
			await process_frame
			await process_frame
			assert(not weapon.visible)
			sprite.frame = 0
			held.set_item("")
			assert(not weapon.visible)
			held.set_item("res://plain.json")
			held.set_item("res://plain.json")
			assert(not weapon.visible)
			sprite.centered = true
			sprite.flip_h = false
			held.motions = {"swing": "rig", "기준그림": "rig"}
			held.set_item("res://pick/item.json")
			assert(weapon.visible and weapon.position == origin + Vector2(2, -1))
			assert(not weapon.show_behind_parent)
			held.set_item("res://sword/item.json")
			assert(weapon.visible and weapon.position == origin + Vector2(-4, -5))
			assert(weapon.show_behind_parent)
			sprite.frame = 1
			await process_frame
			await process_frame
			assert(not weapon.visible)
			sprite.frame = 0
			held.motions = {"swing": "rightOnly", "기준그림": "rightOnly"}
			held.set_item("res://pick/item.json")
			assert(not weapon.visible)
			held.motions = {"swing": "unknown", "기준그림": "unknown"}
			held.set_item("res://sword/item.json")
			assert(weapon.visible and weapon.position == origin + Vector2(-4, -5) and weapon.show_behind_parent)
			held.set_item("res://pick/item.json")
			assert(weapon.visible and weapon.position == origin + Vector2(-2, -2) and not weapon.show_behind_parent)
			sprite.frame = 1
			await process_frame
			await process_frame
			assert(not weapon.visible)
			sprite.frame = 0
			held.motions = {"swing": "legacy", "기준그림": "legacy"}
			held.set_item("res://pick/item.json")
			assert(weapon.visible and weapon.position == origin + Vector2(-2, -2))
			assert(not weapon.show_behind_parent)
			held.motions = {"swing": "left", "기준그림": "left"}
			held.set_item("res://pick/item.json")
			assert(weapon.visible and weapon.position == origin + Vector2(-1, -2) and weapon.show_behind_parent)
			sprite.frame = 1
			await process_frame
			await process_frame
			assert(not weapon.visible)
			held.set_item("res://sword/item.json")
			assert(weapon.visible)
			sprite.frame = 0
			await process_frame
			await process_frame
			assert(weapon.visible and weapon.position == origin + Vector2(-4, -5) and weapon.show_behind_parent)
			held.motions = {"swing": "rig", "기준그림": "rig"}
			held.set_item("res://pick/default.json")
			assert(weapon.visible and weapon.position == origin + Vector2(-2, -2))
			assert(weapon.show_behind_parent)
			actor.free()
	print("held cases passed")
	quit()
`)
    run('--editor', '--import')
    const log = run('--script', 'res://check.gd')
    expect(log).toContain('held cases passed')
    expect(log.match(/무기 자세가 없습니다/g)).toHaveLength(4)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}, 45000)
