import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { sha256 } from '../../src/main/infra/jsonStore'
import { newEffectLayer, newSkill, skillDefinition, TEMPLATES } from '../../src/shared/playAssets'
import fixture from '../fixtures/weapon-tip.json'
import w55 from '../fixtures/w55-slash.json'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

it.skipIf(!existsSync(godot))('uses the attack frame for signals and baked layers, follows missing tips and freezes after the motion', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-tip-godot-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    const dir = join(game, 'assets/effects/ring')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const effectPng = new PNG({ width: 1, height: 1 })
    effectPng.data.set([255, 255, 255, 255])
    writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(effectPng))
    const sheet = { style: 'sheet' as const, sheet: { file: 'sheet.png' as const, frameWidth: 1, frameHeight: 1,
      frameCount: 1, durations: [100], loop: true, anchor: { x: 0, y: 0 } } }
    const layers = [
      { ...newEffectLayer('inherited', sheet), follow: 'world', lasts: { ms: 2000 }, order: 0 },
      { ...newEffectLayer('attacker', sheet), attach: 'attacker', follow: 'world', lasts: { ms: 2000 }, order: 1 },
      { ...newEffectLayer('ground', sheet), attach: 'ground', follow: 'world', lasts: { ms: 2000 }, order: 2 },
      { ...w55.layers[0], id: 'w55-slash', order: 3 }
    ]
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'ring', name: 'Ring', layers }))
    const baked = bakeEffect(game, { effectId: 'ring', seed: 5, sampleMs: 20 })
    expect(baked, JSON.stringify(baked)).toMatchObject({ ok: true })
    const png = PNG.sync.write(new PNG({ width: fixture.frameWidth * 4, height: fixture.frameHeight }))
    writeFileSync(join(game, 'attack.png'), png)
    writeFileSync(join(game, 'actor.json'), JSON.stringify({ version: 1, motions: { attack: {
      frameWidth: fixture.frameWidth, frameHeight: fixture.frameHeight, frameCount: 4,
      durations: fixture.durations, partRig: fixture.partRig, partRigSheetSha256: sha256(png)
    } } }))
    const skill = newSkill('strike', 'Strike', 'actor', 'attack', 4, 1, 'melee')
    const cue = { effect: 'ring', at: 'start' as const, frame: 0, when: 'always' as const,
      attach: 'weapon' as const, offsetX: 0, offsetY: 0, scale: 1, flip: false }
    writeFileSync(join(game, 'skill.json'), JSON.stringify(skillDefinition({ ...skill, effects: [cue, { ...cue, at: 'frame', frame: 1 }] })))
    writeFileSync(join(game, 'verify.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")
var cues: Array[Vector2] = []

func _initialize():
	run.call_deferred()

func tick(play, first := false):
	play.step_check({"aimX":200,"aimY":50,"dx":0,"dy":0,"fire":first})

func near(actual: Vector2, expected: Vector2):
	return actual.distance_to(expected) < 0.01

func run():
	var actor := Node2D.new()
	root.add_child(actor)
	actor.position = Vector2(100, 50)
	var sprite := Sprite2D.new()
	sprite.centered = false
	sprite.texture = ImageTexture.create_from_image(Image.create_empty(288, 64, false, Image.FORMAT_RGBA8))
	sprite.hframes = 4
	sprite.scale = Vector2(0.44, 0.44)
	actor.add_child(sprite)
	var play := Play.new()
	root.add_child(play)
	play.set_physics_process(false)
	play.effect_requested.connect(func(_id, position, _event): cues.append(position))
	if not play.configure(actor, "res://skill.json", "res://actor.json", {"sprite":sprite}): quit(2); return
	for i in 121: tick(play, i == 0)
	if cues.size() != 2 or not near(cues[0], Vector2(100, 50)) or not near(cues[1], Vector2(103.74, 55.94)):
		print("CUES ", cues); quit(3); return
	var inherited := play.get_child(0) as Sprite2D
	var attacker := play.get_child(1) as Sprite2D
	var ground := play.get_child(2) as Sprite2D
	var w55_slash := play.get_child(3) as Sprite2D
	if not near(inherited.global_position, cues[1]) or not near(attacker.global_position, cues[1]) or not near(ground.global_position, Vector2(100, 50)) or not near(w55_slash.global_position, cues[1]):
		print("LAYERS ", inherited.global_position, " ", attacker.global_position, " ", ground.global_position); quit(4); return
	sprite.flip_h = true
	for i in 140: tick(play)
	if not near(inherited.global_position, Vector2(123.98, 74.86)): print("FLIP ", inherited.global_position); quit(5); return
	actor.position.x += 10
	for i in 80: tick(play)
	if not near(inherited.global_position, Vector2(133.98, 74.86)): print("MISSING ", inherited.global_position); quit(6); return
	for i in 180: tick(play)
	actor.position.x += 25
	for i in 10: tick(play)
	if not near(inherited.global_position, Vector2(133.98, 74.86)): print("FROZEN ", inherited.global_position); quit(7); return
	for i in 400: tick(play)
	if not play.can_act(): print("NOT READY"); quit(8); return
	tick(play, true)
	for i in 120: tick(play)
	if cues.size() != 4 or not near(cues[2], Vector2(135, 50)) or not near(cues[3], Vector2(162.94, 55.94)) or not near(inherited.global_position, Vector2(133.98, 74.86)):
		print("RECAST ", cues, " ", inherited.global_position); quit(9); return
	var animated := AnimatedSprite2D.new()
	root.add_child(animated)
	animated.position = Vector2(100, 50)
	animated.centered = false
	animated.offset = Vector2(3, -2)
	animated.scale = Vector2(0.44, 0.44)
	animated.rotation = PI / 2
	animated.flip_v = true
	animated.sprite_frames = SpriteFrames.new()
	for i in 4: animated.sprite_frames.add_frame("default", ImageTexture.create_from_image(Image.create_empty(72, 64, false, Image.FORMAT_RGBA8)))
	var animated_cues: Array[Vector2] = []
	var animated_play := Play.new()
	root.add_child(animated_play)
	animated_play.set_physics_process(false)
	animated_play.effect_requested.connect(func(_id, position, _event): animated_cues.append(position))
	if not animated_play.configure(animated, "res://skill.json", "res://actor.json", {"sprite":sprite}): quit(10); return
	for i in 121: tick(animated_play, i == 0)
	if animated_cues.size() != 2 or not near(animated_cues[1], Vector2(78.66, 55.06)):
		print("ANIMATED ", animated_cues); quit(11); return
	var no_sprite := Node2D.new()
	root.add_child(no_sprite)
	no_sprite.position = Vector2(10, 20)
	var fallback_cues: Array[Vector2] = []
	var fallback_play := Play.new()
	root.add_child(fallback_play)
	fallback_play.set_physics_process(false)
	fallback_play.effect_requested.connect(func(_id, position, _event): fallback_cues.append(position))
	if not fallback_play.configure(no_sprite, "res://skill.json", "res://actor.json", {}): quit(12); return
	for i in 121: tick(fallback_play, i == 0)
	if fallback_cues != [Vector2(10, 20), Vector2(10, 20)]: print("FALLBACK ", fallback_cues); quit(13); return
	print("weapon tip passed")
	quit()
`)
    const result = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://verify.gd'], { encoding: 'utf8', timeout: 20000 })
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stdout).toContain('weapon tip passed')
    expect(result.stdout.match(/무기 끝을 따라갈 스프라이트가 없어/g)).toHaveLength(1)
    expect(result.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)

    const asset = JSON.parse(readFileSync(join(game, 'actor.json'), 'utf8'))
    asset.motions.attack.partRigSheetSha256 = '0'.repeat(64)
    writeFileSync(join(game, 'actor.json'), JSON.stringify(asset))
    rmSync(join(game, 'attack.png'))
    writeFileSync(join(game, 'verify-hash.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")
var cues: Array[Vector2] = []
func _initialize(): run.call_deferred()
func check(sprite: Node2D, expected: Vector2, label: String):
	var actor := Node2D.new()
	root.add_child(actor)
	actor.position = Vector2(100, 50)
	actor.add_child(sprite)
	var play := Play.new()
	root.add_child(play)
	play.set_physics_process(false)
	cues.clear()
	play.effect_requested.connect(func(_id, position, _event): cues.append(position))
	if not play.configure(actor, "res://skill.json", "res://actor.json", {"sprite":sprite}): return false
	for i in 121: play.step_check({"aimX":200,"aimY":50,"dx":0,"dy":0,"fire":i == 0})
	if cues.size() != 2 or cues[1].distance_to(expected) > 0.01: print(label, " ", cues); return false
	return true
func run():
	var matching := Sprite2D.new()
	matching.centered = false
	matching.texture = ImageTexture.create_from_image(Image.create_empty(288, 64, false, Image.FORMAT_RGBA8))
	matching.hframes = 4
	if not check(matching, Vector2(108.5, 63.5), "HASH"): quit(3); return
	var wrong_count := Sprite2D.new()
	wrong_count.centered = false
	wrong_count.texture = ImageTexture.create_from_image(Image.create_empty(216, 64, false, Image.FORMAT_RGBA8))
	wrong_count.hframes = 3
	if not check(wrong_count, Vector2(100, 50), "SPRITE COUNT"): quit(4); return
	var wrong_size := Sprite2D.new()
	wrong_size.centered = false
	wrong_size.texture = ImageTexture.create_from_image(Image.create_empty(320, 64, false, Image.FORMAT_RGBA8))
	wrong_size.hframes = 4
	if not check(wrong_size, Vector2(100, 50), "SPRITE SIZE"): quit(5); return
	var animated := AnimatedSprite2D.new()
	animated.centered = false
	animated.sprite_frames = SpriteFrames.new()
	for i in 3: animated.sprite_frames.add_frame("default", ImageTexture.create_from_image(Image.create_empty(72, 64, false, Image.FORMAT_RGBA8)))
	if not check(animated, Vector2(100, 50), "ANIMATED COUNT"): quit(6); return
	var animated_size := AnimatedSprite2D.new()
	animated_size.centered = false
	animated_size.sprite_frames = SpriteFrames.new()
	for i in 4: animated_size.sprite_frames.add_frame("default", ImageTexture.create_from_image(Image.create_empty(80, 64, false, Image.FORMAT_RGBA8)))
	if not check(animated_size, Vector2(100, 50), "ANIMATED SIZE"): quit(7); return
	print("trusted rig and sprite checks passed")
	quit()
`)
    const mismatch = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://verify-hash.gd'], { encoding: 'utf8', timeout: 20000 })
    expect(mismatch.status, mismatch.stdout + mismatch.stderr).toBe(0)
    expect(mismatch.stdout).toContain('trusted rig and sprite checks passed')
    expect(mismatch.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
  } finally { rmSync(game, { recursive: true, force: true }) }
}, 30000)
