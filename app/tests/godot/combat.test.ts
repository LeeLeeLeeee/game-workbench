import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { fixturePng } from '../fixtures/png'
import { runCombat } from '../../src/main/gym/combat'
import { DEFAULT_COMBAT, DEFAULT_SCENE } from '../../src/shared/combat'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/test-prereqs'

const repo = join(__dirname, '../../..')
const godot = requirePrereqs('godot').godot ?? ''

it.skipIf(!existsSync(godot))('native physics agrees on hit, miss, wall, prop, stun and death without modifying input assets', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-combat-godot-'))
  try {
    for (const name of ['knight', 'slime_lava', 'draft_cave_arena', 'draft_cave_rock']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', name), join(game, 'assets/characters', name), { recursive: true })
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    const sprite = join(game, 'assets/characters/knight/attack.png')
    const original = readFileSync(sprite)
    const skill = { ...newSkill('my-dash', '돌진', 'knight', 'attack', 8, 2, 'dash'), activeStart: 1, activeEnd: 3,
      damage: 10, hitboxes: ['front', 'overlap'].map((id) => ({ id, from: 1, to: 3, group: 1, box: { x: 4, y: -30, width: 28, height: 28 } })),
      anchors: { ground: [{ frame: 1, x: 4, y: 0 }] }, combat: { ...DEFAULT_COMBAT, dashDistance: 60, delivery: { kind: 'dash' as const } } }
    const result = await runCombat({ id: 'test', name: 'test', path: game, godot }, repo, {
      bundle: { skill, effects: [] }, scene: { ...DEFAULT_SCENE, map: 'draft_cave_arena', prop: 'draft_cave_rock', propX: 175 }, target: 'slime_lava'
    })
    expect(result, JSON.stringify(result, null, 2)).toMatchObject({ ok: true, passed: true })
    if (!result.ok) return
    expect(result.checks.filter((check) => check.scope === 'skill')).toHaveLength(4)
    expect(result.checks.filter((check) => check.scope === 'common')).toHaveLength(6)
    expect(result.checks.find((check) => check.caseId === 'inside' && check.scope === 'skill')).toMatchObject({
      skillId: 'my-dash', expectedPassed: true, parity: true,
      actual: { targets: [{ hits: 1 }], events: expect.arrayContaining([expect.objectContaining({ kind: 'ready', castId: 1 })]) }
    })
    expect(result.checks.filter((check) => check.scope === 'common').every((check) => check.skillId === 'probe-dash')).toBe(true)
    const input = JSON.parse(readFileSync(join(game, result.dir, 'skill/input.json'), 'utf8')) as { files: { path: string }[] }
    expect(input.files.some((f) => f.path.endsWith('knight/attack.png'))).toBe(true)
    expect(readFileSync(sprite)).toEqual(original)
  } finally { rmSync(game, { recursive: true, force: true }) }
})

it.skipIf(!existsSync(godot))('native combat respects asset reactions, item damage and bare-handed scene checks', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-combat-reactions-and-items-godot-'))
  try {
    cpSync(join(repo, 'godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
    writeFileSync(join(game, 'reaction-skill.json'), JSON.stringify(newSkill('attack', '공격', 'hero', 'attack', 2, 0, 'melee')))
    const motion = (id: string) => ({ durations: [100, 100], hurtboxes: [{ id, from: 0, to: 1, box: { x: 0, y: -10, width: 10, height: 10 } }] })
    writeFileSync(join(game, 'idle.png'), fixturePng(2, 1, data => data.fill(255)))
    writeFileSync(join(game, 'reaction-asset.json'), JSON.stringify({
      motions: { attack: motion('attack'), idle: motion('idle'), flinch: motion('flinch'), stagger: motion('stagger') },
      reactions: { light: 'flinch', heavy: 'stagger' }
    }))
    writeFileSync(join(game, 'item-asset.json'), JSON.stringify({ motions: { attack: { durations: [100, 100] } } }))
    writeFileSync(join(game, 'item-skill.json'), JSON.stringify(skillDefinition({
      ...newSkill('strike', '공격', 'hero', 'attack', 2, 0, 'melee'), version: 2, damage: 4,
      hits: [{ group: 1, damage: 10 }],
      hitboxes: [{ id: 'strike', from: 0, to: 0, group: 1, box: { x: 5, y: -30, width: 25, height: 30 } }],
    })))
    for (const [name, add] of [['bonus', 2], ['clamp', -20]] as const) {
      writeFileSync(join(game, name + '.json'), JSON.stringify({ combat: { damage: { add, multiply: 1.5 }, skills: ['other'] } }))
    }
    writeFileSync(join(game, 'check.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")
const REACTION_ASSET := "res://reaction-asset.json"
const ITEM_ASSET := "res://item-asset.json"

func _initialize():
	check.call_deferred()

func check():
	var reactions := Node.new()
	root.add_child(reactions)
	print("HURTBOXES ", JSON.stringify(check_reactions(reactions)))
	reactions.free()
	var items := Node.new()
	root.add_child(items)
	print("ITEM DAMAGE ", JSON.stringify(check_item_damage(items)))
	items.free()
	quit()

func check_reactions(scene: Node) -> Array:
	var play := Play.new()
	var attacker := Node2D.new()
	var normal := Node2D.new()
	var override_actor := Node2D.new()
	for node in [play, attacker, normal, override_actor]:
		scene.add_child(node)
	if not (play.configure(attacker, "res://reaction-skill.json", REACTION_ASSET)
		and play.add_target("normal", normal, REACTION_ASSET, 100)
		and play.add_target("overridden", override_actor, REACTION_ASSET, 100, {"reactions":{"light":null}})):
		return []
	var results := []
	for target in play.state.targets:
		for reaction in ["light", "heavy"]:
			target.reaction = reaction
			target.facing = Vector2.RIGHT
			var shapes: Array = play._core.hurt_shapes(target)
			results.append(shapes[0].id if not shapes.is_empty() else null)
	return results

func check_item_damage(scene: Node) -> Array:
	var play := Play.new()
	var attacker := Node2D.new()
	var target := Node2D.new()
	target.position.x = 20
	for node in [play, attacker, target]:
		scene.add_child(node)
	var results := []
	for setup in [
		[{"item": "res://bonus.json"}, {}, false],
		[{"item": "res://clamp.json"}, {}, false],
		[{}, {}, false],
		[{"item": "res://bonus.json"}, {"defense":"block","blockPercent":50}, false],
		[{"item": "res://bonus.json"}, {}, true],
	]:
		if not play.configure(attacker, "res://item-skill.json", ITEM_ASSET, setup[0]) or not play.add_target("target", target, ITEM_ASSET, 30, setup[1]):
			return results
		if setup[2]:
			play.use_bare_hands_for_check()
		play.step_check({"aimX":20,"aimY":0,"dx":0,"dy":0,"fire":true})
		results.append([30 - play.state.targets[0].hp, play.state.targets[0].hits])
	return results
`)
    const result = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://check.gd'],
      { encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL' })
    const lines = (result.stdout ?? '').split(/\r?\n/)
    expect.soft(lines.find((line) => line.startsWith('HURTBOXES ')), 'Godot reaction result')
      .toBe('HURTBOXES ["flinch","stagger","idle","stagger"]')
    expect.soft(lines.find((line) => line.startsWith('ITEM DAMAGE ')), 'Godot item damage result')
      .toBe('ITEM DAMAGE [[17,1],[0,1],[10,1],[9,1],[10,1]]')
    const diagnostic = [result.error?.message, result.signal, result.stderr].filter(Boolean).join('\n')
    expect.soft(result.status, `Godot exit status\n${diagnostic}`).toBe(0)
  } finally { rmSync(game, { recursive: true, force: true }) }
})
