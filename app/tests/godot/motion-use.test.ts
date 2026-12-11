import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { newSkill } from '../../src/shared/playAssets'

const repo = join(__dirname, '../../..')
const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'

it.skipIf(!existsSync(godot))('a target stands in the motion aixel named 대기, not the first motion (1-1)', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-motion-use-godot-'))
  try {
    cpSync(join(repo, 'godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
    writeFileSync(join(game, 'skill.json'), JSON.stringify(newSkill('attack', '공격', 'hero', '공격', 2, 0, 'melee')))
    const motion = { durations: [100, 100] }
    writeFileSync(join(game, 'asset.json'), JSON.stringify({ motions: { 공격: motion, 걷기: motion, 대기: motion } }))
    writeFileSync(join(game, 'check.gd'), `extends SceneTree
const Play = preload("res://addons/workbench_play/workbench_play.gd")
func _initialize():
	check.call_deferred()

func check():
	var play := Play.new()
	var attacker := Node2D.new()
	var target := Node2D.new()
	for node in [play, attacker, target]:
		root.add_child(node)
	if not (play.configure(attacker, "res://skill.json", "res://asset.json") and play.add_target("t", target, "res://asset.json", 10)):
		quit(1)
		return
	print("IDLE ", play._targets["t"].motion)
	quit()
`)
    const result = execFileSync(godot, ['--headless', '--path', game, '--script', 'res://check.gd'],
      { encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL' })
    expect(result).toContain('IDLE 대기')
  } finally { rmSync(game, { recursive: true, force: true }) }
})
