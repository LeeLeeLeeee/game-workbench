import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { attackAt, attacksAt, fighterStats, readCharacterSettingsFile, type CharacterSettings, type FighterTag, type FighterValues } from '../../src/shared/characterSettings'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

const boss: CharacterSettings = {
  motions: { idle: '대기', move: '걷기' }, hp: 20, speed: 30, sight: 12.5, shadow: true,
  attacks: [{ skill: 'stomp', to: 3 }, { skill: 'throw', to: 12 }],
  phases: [{ belowPercent: 50, attacks: [{ skill: 'rage', to: 6 }] }, { belowPercent: 20, attacks: [] }]
}
const wrong: [string, unknown][] = [
  ...[{ stitch: { enabled: true, color: '#8192b7', width: 2 } }, { stitch: { enabled: true, color: '#8192b7', width: 0 } },
    { stitch: 1 }, { blocks: true, knots: false, effect: 'print' }, { effect: '../print' }, { enabled: false, short: true }, { short: true, blocks: true }, { color: 'abc' }, { knots: 1 }, { width: 13 }]
    .map((more): [string, unknown] => ['footpath', { enabled: true, color: '#ffe184', width: 3, ...more }]),
  ['nearMiss', { enabled: true, cells: 0.5, effect: 'spark', sound: 'ping' }], ['nearMiss', { enabled: false, cells: 0.01 }],
  ['nearMiss', { enabled: true, cells: 0 }], ['nearMiss', { enabled: 1, cells: 1 }], ['nearMiss', { enabled: true, cells: 1, effect: '../x' }],
  ['trail', { enabled: true }], ['trail', { enabled: false, count: 3, box: [-512, -9, 512, 12] }],
  ['trail', { enabled: true, count: 15, box: [-5, -8, 6, 8], later: 1 }],
  ['trail', { enabled: true, box: [-5, -8, 6, 8], walkBox: [-9, -10, 12, 13] }],
  ['trail', { enabled: true, walkBox: [-5, -8, -5, 8] }],
  ...[1, 64, 256, 0, 257, 2.5, '3', null].map((stride): [string, unknown] => ['trail', { enabled: true, stride }]),
  ['trail', { count: 9 }], ['trail', { enabled: 1 }], ['trail', null],
  ...[2, 16, 3.5, '9', null].map((count): [string, unknown] => ['trail', { enabled: true, count }]),
  ...[[0, 0, 5], [0, 0, 0, 1], [0, 1, 1, 0], [-513, 0, 1, 1], [0, 0, 1.5, 2], [0, 0, 1, true]]
    .map((box): [string, unknown] => ['trail', { enabled: true, count: 9, box }]),
  ['hp', 0], ['hp', 10000], ['hp', 1.5], ['hp', '3'], ['hp', true], ['speed', 601], ['speed', 600], ['sight', 0], ['sight', 1.2], ['sight', 99.5], ['sight', 99],
  ['auto', '../x'], ['auto', 'skill-4'], ['auto', 'Skill'], ['auto', 'a\n'], ['auto', 'a'.repeat(49)], ['shadow', false], ['shadow', 1], ['fly', 1], ['fly', true], ['touch', 1], ['touch', false], ['touch', true],
  ['attacks', []], ['attacks', {}], ['attacks', [{ skill: 'a', to: 3 }, { skill: 'b', to: 3 }]], ['attacks', Array.from({ length: 9 }, (_, i) => ({ skill: 'a', to: i + 1 }))],
  ['attacks', [{ to: 3 }]], ['attacks', [3]], ['attacks', [{ skill: 'a', to: 3, later: 1 }]],
  ['phases', []], ['phases', [{ belowPercent: 50, attacks: [] }, { belowPercent: 50, attacks: [] }]], ['phases', [{ belowPercent: 100, attacks: [] }]],
  ['phases', [{ belowPercent: 50 }]], ['phases', [1]], ['phases', [{ belowPercent: 50, attacks: [{ skill: 'a', to: 0 }] }]],
  ['parts', []], ['parts', {}], ['parts', [{ character: 'fist', at: [1.5, 0] }]], ['parts', [{ character: 'fist', at: [0, 2001] }]], ['parts', [{ character: 'fist', at: [1] }]],
  ['parts', [{ character: '../fist', at: [0, 0] }]], ['parts', [{ character: 'fist', at: [0, 0], facing: 'right' }]], ['parts', [{ character: 'fist', at: [0, 0], facing: 1 }]],
  ['parts', [{ character: 'fist', at: [-40, 0], later: 1 }, { character: 'fist', at: [40, -2000], facing: 'left' }]], ['parts', Array(5).fill({ character: 'fist', at: [0, 0] })],
  ['keys', {}], ['keys', []], ['keys', { Z: 'skill-1', X: 3, R: 'roll', Shift: 'roll' }], ['keys', { MouseLeft: 'skill-1', MouseRight: 'roll', MouseMiddle: 'roll' }],
  ['weapon', 'pick'], ['weapon', '광부 곡괭이'], ['weapon', ''], ['weapon', '../pick'], ['weapon', 3],
  ['drops', [{ item: 'coin' }, { item: '빨간 물약', chance: 1 }, { item: 'coin', chance: 100, later: 1 }]], ['drops', []], ['drops', {}], ['drops', ['coin']],
  ['drops', [{ item: 'coin' }, { chance: 5 }]], ['drops', [{ item: '../coin' }]], ['drops', Array.from({ length: 9 }, () => ({ item: 'coin' }))],
  ...[0, 101, 1.5, '50', null, true].map((chance): [string, unknown] => ['drops', [{ item: 'coin', chance }]]),
  ['jump', { cells: 3.75, riseMs: 500, lateMs: 100, earlyMs: 100, lowCells: 1.5 }], ['jump', { cells: 10, riseMs: 100, lateMs: 300, earlyMs: 10, lowCells: 0.5, later: 1 }],
  ['jump', { cells: 10.25, riseMs: 1010, lateMs: 5, earlyMs: 310, lowCells: 1.6 }], ['jump', { cells: 0, riseMs: 405, lateMs: 0, earlyMs: '100', lowCells: true }], ['jump', {}], ['jump', []], ['jump', 3],
  ['motions', { move: '../뛰기', hit: '맞기', jump: ' 점프', land: '', idle: 'a:b', defeat: '쓰러지기', attack: '쏘기' }], ['motions', 'x']
]
const files: unknown[] = [
  { version: 1, characters: { giant: boss, hunter: { keys: { Z: 'skill-1', Shift: 'roll' }, auto: 'orbit', fly: true }, odd: 3 } },
  { version: 2, characters: { giant: boss } }, { version: 1 }, { version: '1', characters: {} }, [], { version: 1, characters: [] },
  { version: 1, characters: Object.fromEntries(wrong.map(([key, value], i) => [`c${i}`, { hp: 7, [key]: value }])) }
]
const stats: [FighterTag, CharacterSettings, FighterValues][] = [
  ['player', {}, {}], ['enemy', {}, {}], ['boss', {}, {}], ['enemy', { hp: 8, speed: 100 }, { hp: 2 }], ['enemy', { sight: 9 }, { sight: 2 }],
  ['player', { hp: 8, speed: 90 }, { hp: 2, speed: 5 }], ['enemy', { speed: 40 }, {}], ['boss', { attacks: boss.attacks }, {}], ['enemy', { attacks: [] }, {}],
  ['boss', { attacks: boss.attacks, phases: [{ belowPercent: 50, attacks: [{ skill: 'far', to: 20 }] }] }, {}], ['boss', { phases: boss.phases }, {}]
]
const healths = [[20, 20], [11, 20], [10, 20], [4, 20], [3, 6], [1, 3], [1, 1]]
const distances = [0, 3, 3.1, 12, 12.1]

// W155: the game reads the settings file as the app does (src/shared/characterSettings.ts), wrong values included.
it('reads the settings, numbers, phases and distances as the app does', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-character-settings-'))
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Character settings test"\n')
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/character_settings.gd'), join(root, 'character_settings.gd'))
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/assets.gd'), join(root, 'assets.gd'))
    writeFileSync(join(root, 'cases.json'), JSON.stringify({ files, stats, healths, distances, boss }))
    writeFileSync(join(root, 'test.gd'), `extends SceneTree
const Settings = preload("res://character_settings.gd")

func _initialize():
	var cases: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
	var result := {"none": Settings.read_file()}
	result.files = cases.files.map(func(raw):
		FileAccess.open(Settings.FILE, FileAccess.WRITE).store_string(JSON.stringify(raw))
		return Settings.read_file())
	FileAccess.open(Settings.FILE, FileAccess.WRITE).store_string("{ broken")
	result.broken = Settings.read_file()
	result.stats = cases.stats.map(func(one): return Settings.stats(one[0], one[1], one[2]))
	result.attacks = cases.healths.map(func(one): return Settings.attacks_at(cases.boss, int(one[0]), int(one[1])))
	result.none_set = Settings.attacks_at({}, 1, 10)
	result.at = cases.distances.map(func(distance): return Settings.attack_at(cases.boss.attacks, distance))
	print("SETTINGS ", JSON.stringify(result))
	quit()
`)
    const run = spawnSync(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 30_000 })
    const output = run.stdout + run.stderr
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    const line = /SETTINGS (.*)/.exec(output)
    expect(line, output).not.toBeNull()
    const result = JSON.parse(line![1])
    expect(result.none).toEqual({})
    expect(result.broken).toEqual({})
    for (const [i, raw] of files.entries()) expect(result.files[i], JSON.stringify(raw)).toEqual(readCharacterSettingsFile(raw))
    for (const [i, [tag, character, override]] of stats.entries()) {
      const { hp, speed, patrolSpeed, sight, thrownSight } = fighterStats(tag, character, override)
      expect(result.stats[i]).toEqual({ hp, speed, patrol: patrolSpeed, sight, thrown_sight: thrownSight })
    }
    expect(result.attacks).toEqual(healths.map(([hp, max]) => attacksAt(boss, hp, max)))
    expect(result.none_set).toBeNull()
    expect(result.at).toEqual(distances.map((distance) => attackAt(boss.attacks!, distance) ?? {}))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
