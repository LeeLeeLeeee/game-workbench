import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { exportPathEffect } from '../../src/main/assets/pathEffect'
import { savePath } from '../../src/main/assets/pathStore'
import { DEFAULT_PATH_PLACEMENT, pathValue } from '../../src/shared/paths'
import { newEffectLayer, newSkill, skillDefinition, TEMPLATES } from '../../src/shared/playAssets'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'

it.skipIf(!existsSync(godot))('plays baked cells at a motion event, mirrors their anchor and skips a stale bake', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-bake-godot-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    const dir = join(game, 'assets/effects/ring')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const effect = { version: 2, id: 'ring', name: 'Ring', layers: [
      { ...newEffectLayer('ring-layer', TEMPLATES.ring), attach: 'ground', trigger: { kind: 'motion', id: 'step' },
        delayMs: 2, follow: 'anchor', order: -2, offsetX: 3 }
    ] }
    writeFileSync(join(dir, 'effect.json'), JSON.stringify(effect))
    const bake = bakeEffect(game, { effectId: 'ring', seed: 5, sampleMs: 20 })
    expect(bake).toMatchObject({ ok: true })
    if (!bake.ok) return
    writeFileSync(join(game, 'actor.json'), JSON.stringify({ motions: { attack: { frameCount: 2, durations: [10, 100] } } }))
    const skill = newSkill('strike', 'Strike', 'actor', 'attack', 2, 1, 'melee')
    const cue = { effect: 'ring', at: 'start' as const, frame: 0, when: 'always' as const, attach: 'attacker' as const, offsetX: 2, offsetY: 0, scale: 0.5, flip: true }
    writeFileSync(join(game, 'skill.json'), JSON.stringify(skillDefinition({ ...skill, effects: [cue, cue],
      anchors: { ground: [{ frame: 1, x: 5, y: 0 }] }, motionEvents: [{ id: 'step', frame: 1, anchor: 'ground' }] })))
    writeFileSync(join(game, 'verify.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")

func _initialize():
	run.call_deferred()

func tick(play, first: bool):
	play.step_check({"aimX":0,"aimY":30,"dx":0,"dy":0,"fire":first})

func run():
	var actor := Node2D.new()
	root.add_child(actor)
	actor.position = Vector2(40, 30)
	var play := Play.new()
	root.add_child(play)
	play.set_physics_process(false)
	if not play.configure(actor, "res://skill.json", "res://actor.json", {"floorY":28}):
		quit(2)
		return
	for i in 12: tick(play, i == 0)
	if play.get_child_count() != 0:
		quit(3)
		return
	tick(play, false)
	if play.get_child_count() != 1:
		quit(4)
		return
	var sprite := play.get_child(0) as Sprite2D
	if sprite.position != Vector2(30, 28) or sprite.scale != Vector2(-0.5, 0.5) or sprite.z_index != -2:
		quit(5)
		return
	if sprite.offset != Vector2(-${bake.record.layers[0].anchor.x}, -${bake.record.layers[0].anchor.y}):
		quit(6)
		return
	var first := sprite.texture as AtlasTexture
	actor.position.x += 2
	for i in 20: tick(play, false)
	if not first or sprite.texture == first or sprite.position.x != 32:
		quit(7)
		return
	quit()
`)
    const run = () => spawnSync(godot, ['--headless', '--path', game, '--script', 'res://verify.gd'], { encoding: 'utf8', timeout: 10000 })
    const first = run()
    expect(first.status, first.stdout + first.stderr).toBe(0)
    expect(first.stderr).not.toContain('SCRIPT ERROR')
    const imported = spawnSync(godot, ['--headless', '--path', game, '--import'], { encoding: 'utf8', timeout: 10000 })
    expect(imported.status, imported.stdout + imported.stderr).toBe(0)
    const resourceRun = run()
    expect(resourceRun.status, resourceRun.stdout + resourceRun.stderr).toBe(0)
    expect(resourceRun.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ ...effect, name: 'Changed' }))
    const stale = run()
    expect(stale.status, stale.stdout + stale.stderr).toBe(4)
    expect(stale.stdout).toContain('구운 이펙트 없음 · ring')
  } finally { rmSync(game, { recursive: true, force: true }) }
}, 20000)

it.skipIf(!existsSync(godot))('plays all four E5 baked materials when a delayed motion feedback executes', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-materials-godot-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    const dir = join(game, 'assets/effects/materials')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const materials = ['slash', 'lines', 'orb', 'streak'] as const
    const trigger = { kind: 'motion', id: 'step' } as const
    const layers = materials.map((style, i) => ({
      ...newEffectLayer(style, TEMPLATES[style]), trigger, delayMs: 2, order: i - 2
    }))
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'materials', name: 'Materials', layers }))
    const bake = bakeEffect(game, { effectId: 'materials', seed: 5, sampleMs: 20 })
    expect(bake).toMatchObject({ ok: true })
    writeFileSync(join(game, 'actor.json'), JSON.stringify({ motions: { attack: { frameCount: 2, durations: [10, 100] } } }))
    const skill = newSkill('strike', 'Strike', 'actor', 'attack', 2, 1, 'melee')
    writeFileSync(join(game, 'skill.json'), JSON.stringify(skillDefinition({ ...skill, effects: [],
      motionEvents: [{ id: 'step', frame: 1 }], feedbacks: [{
        kind: 'effect', id: 'material-cue', trigger, delayMs: 5, effect: 'materials', attach: 'attacker',
        offsetX: 0, offsetY: 0, scale: 1, flip: false
      }] })))
    writeFileSync(join(game, 'verify.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")
var cues: Array[Dictionary] = []

func _initialize():
	run.call_deferred()

func tick(play, first := false):
	play.step_check({"aimX":100,"aimY":0,"dx":0,"dy":0,"fire":first})

func run():
	var actor := Node2D.new()
	root.add_child(actor)
	var play := Play.new()
	root.add_child(play)
	play.set_physics_process(false)
	if not play.configure(actor, "res://skill.json", "res://actor.json", {}):
		quit(2)
		return
	play.combat_event.connect(func(event):
		if event.get("motionId") == "step" or event.kind == "feedback": cues.append(event))
	for i in 17: tick(play, i == 0)
	if play.get_child_count() != 0 or cues.size() != 2:
		quit(3)
		return
	if cues[0].timeMs != 10 or cues[1].timeMs != 15 or cues[1].causeSeq != cues[0].seq:
		quit(4)
		return
	tick(play)
	if play.get_child_count() != 4:
		quit(5)
		return
	var first: Array[AtlasTexture] = []
	for i in 4:
		var sprite := play.get_child(i) as Sprite2D
		if not sprite or sprite.z_index != i - 2 or not sprite.texture is AtlasTexture:
			quit(6)
			return
		first.append(sprite.texture as AtlasTexture)
	for i in 60: tick(play)
	for i in 4:
		var texture := (play.get_child(i) as Sprite2D).texture as AtlasTexture
		if not texture or texture == first[i] or not texture.get_image().get_used_rect().has_area():
			quit(7 + i)
			return
	quit()
`)
    const imported = spawnSync(godot, ['--headless', '--path', game, '--import'], { encoding: 'utf8', timeout: 10000 })
    expect(imported.status, imported.stdout + imported.stderr).toBe(0)
    const result = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://verify.gd'], { encoding: 'utf8', timeout: 10000 })
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
  } finally { rmSync(game, { recursive: true, force: true }) }
}, 20000)

it.skipIf(!existsSync(godot))('plays the exported path sheet at its fixed foot boundary in both directions without the source path', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-path-bake-godot-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const source = pathValue(savePath(game, null, {
      name: '반달', meaning: '칼끝', view: 'side', anchor: 'actorFeet', kind: 'timed',
      backdrop: { width: 20, height: 20 },
      points: [{ x: 4, y: -8, tMs: 0 }, { x: 10, y: -4, tMs: 80 }]
    }))
    const effect = exportPathEffect(game, source.path, source.sha256, DEFAULT_PATH_PLACEMENT)
    expect(effect).toMatchObject({ ok: true })
    if (!effect.ok) return
    rmSync(join(game, 'art/make/.paths'), { recursive: true })
    const bake = bakeEffect(game, { effectId: effect.id, seed: 1, sampleMs: 20 })
    expect(bake).toMatchObject({ ok: true })
    if (!bake.ok) return
    writeFileSync(join(game, 'actor.json'), JSON.stringify({ motions: { attack: { frameCount: 2, durations: [100, 300] } } }))
    const skill = newSkill('strike', 'Strike', 'actor', 'attack', 2, 1, 'melee')
    writeFileSync(join(game, 'skill.json'), JSON.stringify(skillDefinition({ ...skill, effects: [{
      effect: effect.id, at: 'start', frame: 0, when: 'always', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 1, flip: true
    }] })))
    writeFileSync(join(game, 'verify.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")

func _initialize():
	run.call_deferred()

func tick(play, facing: int, fire: bool):
	play.step_check({"aimX":40 + facing * 30,"aimY":30,"dx":0,"dy":0,"fire":fire})

func head_at(sprite: Sprite2D, x: int, y: int, column: int) -> bool:
	var cell := sprite.texture as AtlasTexture
	if not cell or int(cell.region.size.x) != 13:
		return false
	var image := cell.atlas.get_image()
	var origin := Vector2i(cell.region.position)
	var index := origin + Vector2i(x, y) - Vector2i(sprite.offset)
	var center := sprite.position.x + sprite.scale.x * (sprite.offset.x + x + 0.5)
	return image.get_pixelv(index).a == 1.0 and floori(center) == column

func check(facing: int) -> bool:
	var actor := Node2D.new()
	root.add_child(actor)
	actor.position = Vector2(40, 30)
	var play := Play.new()
	root.add_child(play)
	play.set_physics_process(false)
	if not play.configure(actor, "res://skill.json", "res://actor.json", {"floorY":30}):
		return false
	tick(play, facing, true)
	if play.get_child_count() != 1:
		return false
	var sprite := play.get_child(0) as Sprite2D
	if sprite.position != Vector2(40, 30) or sprite.offset != Vector2(0, -10) or sprite.scale != Vector2(facing, 1):
		return false
	if not head_at(sprite, 4, -8, 44 if facing == 1 else 35):
		return false
	actor.position.x += 15
	for i in 80: tick(play, facing, false)
	if sprite.position != Vector2(40, 30) or not head_at(sprite, 10, -4, 50 if facing == 1 else 29):
		return false
	play.free()
	actor.free()
	return true

func run():
	if not check(1):
		quit(2)
	elif not check(-1):
		quit(3)
	else:
		quit()
`)
    const imported = spawnSync(godot, ['--headless', '--path', game, '--import'], { encoding: 'utf8', timeout: 15000 })
    expect(imported.status, imported.stdout + imported.stderr).toBe(0)
    const run = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://verify.gd'], { encoding: 'utf8', timeout: 10000 })
    expect(run.status, run.stdout + run.stderr).toBe(0)
    expect(run.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
  } finally { rmSync(game, { recursive: true, force: true }) }
}, 30000)
