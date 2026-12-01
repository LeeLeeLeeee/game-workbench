import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { combatLayerOptions } from '../../src/renderer/gym/combatPlayback'
import type { CombatEvent } from '../../src/shared/arena'
import { displayRect, type DisplayRect } from '../../src/shared/display'
import { newEffectLayer, newSkill, skillDefinition, TEMPLATES, type SheetSpec, type SkillEffect } from '../../src/shared/playAssets'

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

it.skipIf(!existsSync(godot))('plays app-baked pixel and smooth sheets with facing offsets and isolated frame mipmaps', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-smooth-bake-godot-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(__dirname, '../fixtures/baked-play.gd'), join(game, 'baked-play.gd'))
    writeFileSync(join(game, 'project.godot'), '[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    const dir = join(game, 'assets/effects/two-cells')
    mkdirSync(dir, { recursive: true })
    const size = 64
    const sheet: SheetSpec = { file: 'sheet.png', frameWidth: size, frameHeight: size, frameCount: 2, durations: [50, 50], loop: false, anchor: { x: 10, y: 32 } }
    const pixels = new PNG({ width: 2 * size, height: size })
    for (let y = 0; y < pixels.height; y++) for (let x = 0; x < pixels.width; x++) {
      pixels.data.set(x < size ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * pixels.width + x) * 4)
    }
    writeFileSync(join(dir, 'sheet.png'), PNG.sync.write(pixels))
    const layers = [
      { ...newEffectLayer('pixel-layer', { style: 'sheet', sheet }), offsetX: 3, offsetY: 2 },
      { ...newEffectLayer('smooth-layer', { style: 'sheet', sheet: { ...sheet, display: 'smooth', resolution: 4 } }), offsetX: 5, offsetY: -2, order: 1 }
    ]
    writeFileSync(join(dir, 'effect.json'), JSON.stringify({ version: 2, id: 'two-cells', name: 'Two cells', layers }))
    const bake = bakeEffect(game, { effectId: 'two-cells', seed: 5, sampleMs: 20 })
    expect(bake).toMatchObject({ ok: true, record: { rendererVersion: 2 } })
    if (!bake.ok) return

    type Sprite = DisplayRect & { filter: string; mipmaps: boolean; mirrored: boolean; smallest: string | null }
    const attach = { x: 144, y: 95 }
    const skill = newSkill('strike', 'Strike', 'actor', 'attack', 2, 1, 'melee')
    for (const directionX of [1, -1]) for (const flip of [true, false]) {
      const ref: SkillEffect = { effect: 'two-cells', at: 'start', frame: 0, when: 'always', attach: 'attacker', offsetX: 10, offsetY: -4, scale: 1.5, flip }
      const event: CombatEvent = {
        ...attach, time: 0, timeMs: 0, kind: 'cast', label: 'Strike', seq: 0, frame: null, animFrame: 0, castId: 1,
        skillId: skill.id, attackerId: 'actor', attackId: 1, group: null, targetId: null, view: 'side', attackShape: null,
        hurtShape: null, attackShapeId: null, hurtShapeId: null, contact: null, direction: { x: directionX, y: 0 },
        anchors: { attacker: attach }, hpBefore: null, hpAfter: null
      }
      const app = combatLayerOptions(skill, ref, event, [event], () => ({ attacker: attach, target: null, frame: 0 }))
      const input = join(game, 'input.json')
      writeFileSync(input, JSON.stringify({
        effect: ref.effect, attach: [attach.x, attach.y], direction: [directionX, 0],
        scale: ref.scale, flip, offset: [ref.offsetX, ref.offsetY], times: [0, 60, 100]
      }))
      const result = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://baked-play.gd', '--', input], { encoding: 'utf8', timeout: 10000 })
      expect(result.status, result.stdout + result.stderr).toBe(0)
      expect(result.stderr).not.toMatch(/(?:SCRIPT )?ERROR/)
      const line = result.stdout.split(/\r?\n/).find((line) => line.startsWith('{"layers":'))
      expect(line, result.stdout).toBeDefined()
      const played = JSON.parse(line ?? '') as { layers: string[]; times: Sprite[][] }
      expect(played.layers).toEqual(layers.map(({ id }) => id))
      expect(played.times.map((row) => row.length)).toEqual([2, 2, 0])
      const mirrored = app.layerFlip(null)
      expect(mirrored).toBe(directionX < 0 && flip)
      for (const [index, layer] of layers.entries()) {
        const baked = bake.record.layers[index]
        const origin = app.layerOrigin(layer, null, 0)
        expect(origin).not.toBeNull()
        if (!origin) throw new Error('Expected the attacker attachment point')
        const offset = app.layerOffset(layer, null, 0)
        const rect = displayRect({ width: baked.cellWidth, height: baked.cellHeight, anchor: baked.anchor, resolution: baked.resolution },
          { x: origin.x + offset.x, y: origin.y + offset.y }, ref.scale, mirrored)
        const smooth = index === 1
        for (const [frame, smallest] of ['ff0000ff', '0000ffff'].entries()) {
          const sprite = played.times[frame][index]
          expect(sprite).toMatchObject({ filter: smooth ? 'linear' : 'nearest', mipmaps: smooth, mirrored, smallest: smooth ? smallest : null })
          for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(sprite[key] - rect[key])).toBeLessThanOrEqual(1e-4)
        }
      }
    }
  } finally { rmSync(game, { recursive: true, force: true }) }
}, 20000)
