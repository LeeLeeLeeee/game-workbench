import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { fixturePng } from '../fixtures/png'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { SNAKE } from '../fixtures/snake-game'
import { playArena } from '../../src/main/gym/arena'
import { prepareCombat, runCombat } from '../../src/main/gym/combat'
import { DEFAULT_ARENA } from '../../src/shared/arena'
import { singleCast } from '../../src/shared/arenaCombat'
import type { TrailSettings } from '../../src/shared/characterSettings'
import { DEFAULT_SCENE, type CombatRunInput } from '../../src/shared/combat'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'

// The skill screen's Godot check hits an enemy that moves as a snake where the game does (top_fight.gd): on its head alone.

const repo = join(__dirname, '../../..'), godot = requirePrereqs('godot').godot ?? ''
const own = { x: -40, y: -40, width: 80, height: 80 }, head = { x: -6, y: -5, width: 20, height: 12, turn: false }
const box: [number, number, number, number] = [-6, -5, 14, 7]
const skill = skillDefinition({ ...newSkill('slash', '베기', 'hero', '공격', 4, 1, 'melee', 'top'),
  hitboxes: [{ id: 'near', from: 1, to: 1, group: 1, box: { x: 4, y: -12, width: 40, height: 24 } }] }) as SkillFile
const input: CombatRunInput = { bundle: { skill, effects: [] }, target: 'snake', scene: DEFAULT_SCENE }
let path = ''
const at = () => ({ id: 'snake', name: 'snake', path, godot, view: 'top' as const })
const write = (file: string, data: string | Buffer | object): void => {
  mkdirSync(dirname(join(path, file)), { recursive: true })
  writeFileSync(join(path, file), typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data))
}
const asset = 'assets/characters/snake/asset.json'
const setUp = (view: 'top-down' | 'quarter' | 'side', trail: TrailSettings, others = {}): void => {
  write('art/make/_game.json', { version: 1, view, tileSize: 32 })
  write('workbench-characters.json', { version: 1, characters: { snake: { trail }, ...others } })
}

beforeEach(() => {
  path = mkdtempSync(join(tmpdir(), 'wb-snake-combat-'))
  const sheet = (frameCount: number) => ({ frameWidth: 32, frameHeight: 32, frameCount, durations: Array<number>(frameCount).fill(100) })
  const hurtboxes = [{ id: 'mine', from: 0, to: 0, box: own }]
  write('assets/characters/hero/asset.json', { version: 1, kind: 'character', role: 'player', motions: { 대기: { ...sheet(1), loop: true }, 공격: { ...sheet(4), loop: false } } })
  write(asset, { version: 1, kind: 'character', role: 'enemy', trail: SNAKE, reactions: { light: '맞기' },
    motions: { 대기: { ...sheet(1), loop: true, hurtboxes }, 맞기: { ...sheet(1), loop: false, hurtboxes } } })
  for (const [file, frames] of [['hero/대기', 1], ['hero/공격', 4], ['snake/대기', 1], ['snake/맞기', 1]] as const) {
    write(`assets/characters/${file}.png`, fixturePng(32 * frames, 32, (data) => data.fill(255)))
  }
  for (const part of ['head', 'body', 'tail'] as const) {
    write(`assets/characters/snake/trail-${part}.png`, fixturePng(SNAKE[part].width, SNAKE[part].height, (data) => data.fill(255)))
  }
  write('.workbench/settings.json', { characterDir: 'assets/characters', defaultFps: 10, view: 'top' })
  write('project.godot', 'config_version=5\n')
})
afterEach(() => rmSync(path, { recursive: true, force: true }))

/** The attack reaches x = 154. The snake looks left at it: its own box reaches 40 px that way, its head 6. */
const outside = (): number | undefined => {
  const plan = prepareCombat(at(), input)
  if (!plan.ok) throw new Error(plan.message)
  return plan.cases.find((row) => row.id === 'outside')?.scene.targets[0].x
}
const placed = (id: string, x: number, hitCount: number) => ({ id, name: id, view: 'top' as const, targetAsset: 'snake', expect: { targets: { A: { hitCount } } },
  scene: { attacker: { x: 110, y: 104 }, aim: { x: 155, y: 104 }, obstacles: [], durationMs: 900, inputs: singleCast({ x: 155, y: 104 }),
    targets: [{ id: 'A', x, y: 104, hp: 60, resistance: 0, defense: 'normal' as const, blockPercent: 0, invincibleMs: 0, facing: { x: -1, y: 0 } }] } })

it.each(['top-down', 'quarter'] as const)('hits a snake on its head alone in %s, in Godot as in the app', async view => {
  setUp(view, { enabled: true, box })
  const before = readFileSync(join(path, asset))
  expect(outside()).toBe(161)
  const proposed = await runCombat(at(), repo, input, undefined, { scope: 'skill' })
  expect(proposed, JSON.stringify(proposed)).toMatchObject({ ok: true, passed: true })
  const near = await runCombat(at(), repo, input, undefined, { scope: 'skill', checks: { version: 1, cases: [placed('touch', 159, 1), placed('past', 161, 0)] } })
  expect(near, JSON.stringify(near)).toMatchObject({ ok: true, passed: true, checks: [{ caseId: 'touch', parity: true }, { caseId: 'past', parity: true }] })
  if (!near.ok) return
  const { cases } = JSON.parse(readFileSync(join(path, near.dir, 'skill/input.json'), 'utf8')) as { cases: { rules: { idle: object; reactions: { light: object } } }[] }
  for (const motion of [cases[0].rules.idle, cases[0].rules.reactions.light]) expect(motion).toMatchObject({ hurtboxes: [{ id: 'head', from: 0, to: 0, box: head }] })
  expect(readFileSync(join(path, asset))).toEqual(before)
}, 60_000)

it('raises the head in side view and mirrors it once towards the attacker', async () => {
  setUp('side', { enabled: true, box })
  const cases = [placed('touch', 167, 1), placed('past', 169, 0)].map(row => ({ ...row, view: 'side' as const }))
  const result = await runCombat({ ...at(), view: 'side' }, repo, input, undefined, { scope: 'skill', checks: { version: 1, cases } })
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, passed: true, checks: [{ caseId: 'touch', parity: true }, { caseId: 'past', parity: true }] })
}, 60_000)

it.each([['turned off', 'top-down', false], ['turned off in quarter view', 'quarter', false]] as const)('hits a snake %s by its motions as before', async (_, view, enabled) => {
  setUp(view, { enabled, box })
  expect(outside()).toBe(195)
  const result = await runCombat(at(), repo, input, undefined, { scope: 'skill', checks: { version: 1, cases: [placed('past-head', 161, 1)] } })
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, passed: true, checks: [{ parity: true }] })
}, 60_000)

it('calls a result outdated when the head changes, not when another character does', () => {
  const print = (): string => {
    const plan = prepareCombat(at(), input)
    if (!plan.ok) throw new Error(plan.message)
    return plan.fingerprint
  }
  setUp('top-down', { enabled: true, box })
  const first = print()
  setUp('top-down', { enabled: true, box }, { hero: { hp: 9 } })
  expect(print()).toBe(first)
  setUp('top-down', { enabled: true, box: [-6, -5, 15, 7] })
  expect(print()).not.toBe(first)
  setUp('top-down', { enabled: false, box })
  expect(print()).not.toBe(first)
})

it('plays the map fight against the same head', async () => {
  const hurt = async (view: 'top' | 'side' = 'top'): Promise<unknown> => {
    const result = await playArena({ ...at(), view, godot: '/usr/bin/true' }, repo, { ...input, scene: { ...DEFAULT_SCENE, arena: structuredClone(DEFAULT_ARENA) } })
    expect(result).toMatchObject({ ok: true })
    const { rules } = JSON.parse(readFileSync(join(path, 'gym/workbench_arena/default.json'), 'utf8')) as { rules: { idle: { hurtboxes: { box: object }[] } } }
    return rules.idle.hurtboxes[0].box
  }
  setUp('top-down', { enabled: true, box })
  expect(await hurt()).toEqual(head)
  setUp('quarter', { enabled: true, box })
  expect(await hurt()).toEqual(head)
  setUp('quarter', { enabled: false, box })
  expect(await hurt()).toEqual(own)
  setUp('side', { enabled: true, box })
  expect(await hurt('side')).toEqual({ ...head, y: -21 })
})

it('leaves the game’s own battle scene to the boxes that scene uses', async () => {
  setUp('top-down', { enabled: true, box })
  cpSync(join(repo, 'godot/addons/workbench_play'), join(path, 'addons/workbench_play'), { recursive: true })
  write('assets/skills/slash/skill.json', skill)
  write('.workbench/play-connection.json', { version: 2, scene: 'battle.tscn', verified: null })
  write('battle.tscn', '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://battle.gd" id="1"]\n[node name="Battle" type="Node2D"]\nscript = ExtResource("1")\n')
  write('battle.gd', `extends Node2D
func workbench_combat_case(case: Dictionary, skill_path: String, attacker_asset: String, target_asset: String):
	var play = preload("res://addons/workbench_play/workbench_play.gd").new()
	var hero := Node2D.new()
	var actor := Node2D.new()
	for node in [hero, actor, play]: add_child(node)
	var spot: Dictionary = case.scene.targets[0]
	hero.position = Vector2(case.scene.attacker.x, case.scene.attacker.y)
	actor.position = Vector2(spot.x, spot.y)
	play.configure(hero, skill_path, attacker_asset, {"view": case.view, "fps": case.attackerFps, "floorY": case.rules.floorY, "hurtbox": case.rules.hurtbox})
	play.add_target(spot.id, actor, target_asset, spot.hp, {"motionFps": case.targetFps, "reactions": case.reactions, "facing": Vector2(spot.facing.x, spot.facing.y)})
	return play
`)
  const result = await runCombat(at(), repo, { ...input, venue: 'game' }, undefined, { scope: 'skill', checks: { version: 1, cases: [placed('past-head', 161, 1)] } })
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, passed: true, checks: [{ parity: true }] })
}, 60_000)
