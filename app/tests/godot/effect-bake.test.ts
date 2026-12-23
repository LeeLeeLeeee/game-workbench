import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, expect, it } from 'vitest'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { newEffectLayer, newSkill, skillDefinition, TEMPLATES } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const trigger = { kind: 'motion', id: 'step' } as const
const ringEffect = { version: 2, id: 'ring', name: 'Ring', layers: [
  { ...newEffectLayer('ring-layer', TEMPLATES.ring), attach: 'ground', trigger, delayMs: 2, follow: 'anchor', order: -2, offsetX: 3 }
] }
const skill = () => newSkill('strike', 'Strike', 'actor', 'attack', 2, 1, 'melee')

// R1e: each effect is baked into its own game, made the first time a test asks for it, so a failure stops only the
// tests that use it. The games that were made are then imported together once (Godot --import); each test plays in its
// own copy, and the ring test plays first in a copy of its game made before that import.
let root = ''
const folder = () => root ||= mkdtempSync(join(tmpdir(), 'wb-bake-godot-'))
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }) })
const copy = (from: string, name: string) => {
  const game = join(folder(), name)
  cpSync(from, game, { recursive: true, preserveTimestamps: true })
  return game
}
const play = (game: string, script: string) =>
  spawnSync(godot, ['--headless', '--path', game, '--script', `res://${script}`], { encoding: 'utf8', timeout: 10000 })

/** Made once; a failure is kept and thrown to every caller. */
function once(make: () => string): () => string {
  let made: { game: string } | { error: unknown } | undefined
  return () => {
    if (!made) {
      try { made = { game: make() } } catch (error) { made = { error } }
    }
    if ('error' in made) throw made.error
    return made.game
  }
}

function newGame(name: string): string {
  const game = join(folder(), name)
  cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
  writeFileSync(join(game, 'actor.json'), JSON.stringify({ motions: { attack: { frameCount: 2, durations: [10, 100] } } }))
  return game
}

const ringGame = once(() => {
  const game = newGame('ring-game')
  mkdirSync(join(game, 'assets/effects/ring'), { recursive: true })
  writeFileSync(join(game, 'assets/effects/ring/effect.json'), JSON.stringify(ringEffect))
  const bake = bakeEffect(game, { effectId: 'ring', seed: 5, sampleMs: 20 })
  if (!bake.ok) throw new Error(`고리 굽기 실패: ${bake.message}`)
  const cue = { effect: 'ring', at: 'start' as const, frame: 0, when: 'always' as const, attach: 'attacker' as const, offsetX: 2, offsetY: 0, scale: 0.5, flip: true }
  writeFileSync(join(game, 'skill-ring.json'), JSON.stringify(skillDefinition({ ...skill(), effects: [cue, cue],
    anchors: { ground: [{ frame: 1, x: 5, y: 0 }] }, motionEvents: [{ id: 'step', frame: 1, anchor: 'ground' }] })))
  writeFileSync(join(game, 'verify-ring.gd'), `extends SceneTree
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
	if not play.configure(actor, "res://skill-ring.json", "res://actor.json", {"floorY":28}):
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
  return game
})

const materialsGame = once(() => {
  const game = newGame('materials-game')
  mkdirSync(join(game, 'assets/effects/materials'), { recursive: true })
  const materials = ['slash', 'lines', 'orb', 'streak'] as const
  const layers = materials.map((style, i) => ({
    ...newEffectLayer(style, TEMPLATES[style]), trigger, delayMs: 2, order: i - 2
  }))
  writeFileSync(join(game, 'assets/effects/materials/effect.json'), JSON.stringify({ version: 2, id: 'materials', name: 'Materials', layers }))
  const bake = bakeEffect(game, { effectId: 'materials', seed: 5, sampleMs: 20 })
  if (!bake.ok) throw new Error(`재질 굽기 실패: ${bake.message}`)
  writeFileSync(join(game, 'skill-materials.json'), JSON.stringify(skillDefinition({ ...skill(), effects: [],
    motionEvents: [{ id: 'step', frame: 1 }], feedbacks: [{
      kind: 'effect', id: 'material-cue', trigger, delayMs: 5, effect: 'materials', attach: 'attacker',
      offsetX: 0, offsetY: 0, scale: 1, flip: false
    }] })))
  writeFileSync(join(game, 'verify-materials.gd'), `extends SceneTree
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
	if not play.configure(actor, "res://skill-materials.json", "res://actor.json", {}):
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
  return game
})

/** The games that could be made, laid over each other (their shared files are the same) and imported once. */
const importedGame = once(() => {
  const game = join(folder(), 'imported')
  for (const made of [ringGame, materialsGame]) {
    try { cpSync(made(), game, { recursive: true, preserveTimestamps: true }) } catch { /* that test reports it */ }
  }
  if (!existsSync(game)) throw new Error('가져올 이펙트가 없습니다')
  const run = spawnSync(godot, ['--headless', '--path', game, '--import'], { encoding: 'utf8', timeout: 10000 })
  if (run.status !== 0) throw new Error(`가져오기 실패 (${run.status}): ${run.stdout}${run.stderr}`)
  return game
})

it('plays baked cells at a motion event, mirrors their anchor and skips a stale bake', () => {
  const first = play(copy(ringGame(), 'ring-before-import'), 'verify-ring.gd')
  expect(first.status, first.stdout + first.stderr).toBe(0)
  expect(first.stderr).not.toContain('SCRIPT ERROR')
  const game = copy(importedGame(), 'ring')
  const resourceRun = play(game, 'verify-ring.gd')
  expect(resourceRun.status, resourceRun.stdout + resourceRun.stderr).toBe(0)
  expect(resourceRun.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
  writeFileSync(join(game, 'assets/effects/ring/effect.json'), JSON.stringify({ ...ringEffect, name: 'Changed' }))
  const stale = play(game, 'verify-ring.gd')
  expect(stale.status, stale.stdout + stale.stderr).toBe(4)
  expect(stale.stdout).toContain('구운 이펙트 없음 · ring')
}, 30000)

it('plays all four E5 baked materials when a delayed motion feedback executes', () => {
  materialsGame()
  const result = play(copy(importedGame(), 'materials'), 'verify-materials.gd')
  expect(result.status, result.stdout + result.stderr).toBe(0)
  expect(result.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
}, 30000)

it('plays a multi-cut 512 drawing in order, for its times, uncropped and with its contact point on the target', () => {
  const colors = [[230, 40, 40], [40, 200, 60], [50, 80, 240], [240, 210, 40], [200, 60, 220]]
  const durations = [90, 60, 120, 90, 200]
  const game = newGame('drawing-game')
  const dir = join(game, 'assets/effects/drawing')
  mkdirSync(dir, { recursive: true })
  // Each cut is a 100-wide block that stands on the anchor row and grows 60 taller a cut.
  const sheet = new PNG({ width: 512 * 5, height: 512 })
  colors.forEach((color, i) => {
    for (let y = 400 - 100 - i * 60; y < 400; y++) for (let x = 206; x < 306; x++) sheet.data.set([...color, 255], (y * sheet.width + i * 512 + x) * 4)
  })
  writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(sheet))
  writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'drawing', name: 'Drawing', layers: [
    { ...newEffectLayer('drawing', { style: 'sheet', sheet: {
      file: 'sheet.png', frameWidth: 512, frameHeight: 512, frameCount: 5, durations, loop: false, anchor: { x: 256, y: 400 }, display: 'smooth'
    } }), attach: 'attacker' }
  ] }))
  const bake = bakeEffect(game, { effectId: 'drawing', seed: 5, sampleMs: 20 })
  if (!bake.ok) throw new Error(`그림 굽기 실패: ${bake.message}`)
  writeFileSync(join(game, 'skill-drawing.json'), JSON.stringify(skillDefinition({ ...skill(), effects: [
    { effect: 'drawing', at: 'start', frame: 0, when: 'always', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 0.5, flip: false }
  ] })))
  writeFileSync(join(game, 'verify-drawing.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")

func _initialize():
	run.call_deferred()

func run():
	var actor := Node2D.new()
	root.add_child(actor)
	actor.position = Vector2(160, 230)
	var play := Play.new()
	root.add_child(play)
	play.set_physics_process(false)
	if not play.configure(actor, "res://skill-drawing.json", "res://actor.json", {"floorY":230}):
		quit(2)
		return
	var cuts: Array = []
	var last: Texture2D = null
	for i in 700:
		play.step_check({"aimX":300,"aimY":230,"dx":0,"dy":0,"fire":i == 0})
		if play.get_child_count() == 0:
			if last != null: break
			continue
		var sprite := play.get_child(0) as Sprite2D
		if sprite.is_queued_for_deletion(): break
		if sprite.texture != last:
			last = sprite.texture
			var image := last.get_image()
			var used := image.get_used_rect()
			var middle := image.get_pixelv(used.get_center())
			var corner := sprite.to_global(sprite.offset + Vector2(used.position))
			var foot := sprite.to_global(sprite.offset + Vector2(used.end))
			cuts.append({"color": [middle.r8, middle.g8, middle.b8], "ticks": 0, "box": [corner.x, corner.y, foot.x, foot.y]})
		cuts[-1].ticks += 1
	print("CUTS:", JSON.stringify(cuts))
	quit()
`)
  const run = spawnSync(godot, ['--headless', '--path', game, '--import'], { encoding: 'utf8', timeout: 20000 })
  expect(run.status, run.stdout + run.stderr).toBe(0)
  const result = play(game, 'verify-drawing.gd')
  expect(result.status, result.stdout + result.stderr).toBe(0)
  expect(result.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
  const cuts = JSON.parse(result.stdout.split('\n').find((line) => line.startsWith('CUTS:'))!.slice('CUTS:'.length))
  // Drawn at half size, every cut stands on the target's floor (y 230) and keeps its whole height.
  expect(cuts).toEqual(colors.map((color, i) => ({ color, ticks: durations[i], box: [135, 180 - i * 30, 185, 230] })))
}, 60000)
