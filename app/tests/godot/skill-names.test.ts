import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const assets = join(__dirname, '../../../godot/addons/workbench_play/assets.gd')
const path = 'res://assets/skills/skill-1/skill.json'
const entry = { skill: 'skill-1', path }
const valid = { version: 1, skills: { hero_attack: entry } }

it.skipIf(!existsSync(godot)).each([
  { title: 'returns a valid path', table: valid, skillExists: true, expected: path },
  { title: 'returns empty for an unknown name', table: { version: 1, skills: { other: entry } }, skillExists: true, expected: '' },
  { title: 'returns empty for an unsupported version', table: { ...valid, version: '1' }, skillExists: true, expected: '' },
  { title: 'returns empty for a mismatched path', table: { version: 1, skills: { hero_attack: { skill: 'skill-2', path } } }, skillExists: true, expected: '' },
  { title: 'returns empty for a missing skill file', table: valid, skillExists: false, expected: '' }
])('$title', ({ table, skillExists, expected }) => {
  const game = mkdtempSync(join(tmpdir(), 'wb-skill-names-godot-'))
  try {
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
    copyFileSync(assets, join(game, 'assets.gd'))
    writeFileSync(join(game, 'workbench-skills.json'), JSON.stringify(table))
    if (skillExists) {
      mkdirSync(join(game, 'assets/skills/skill-1'), { recursive: true })
      writeFileSync(join(game, 'assets/skills/skill-1/skill.json'), '{}')
    }
    writeFileSync(join(game, 'check.gd'), `extends SceneTree
const Assets = preload("res://assets.gd")
func _initialize():
	var first := Assets.skill_path("hero_attack")
	DirAccess.remove_absolute("res://workbench-skills.json")
	print("SKILL_NAMES ", JSON.stringify([first, Assets.skill_path("hero_attack")]))
	quit()
`)
    const result = execFileSync(godot, ['--headless', '--path', game, '--script', 'res://check.gd'],
      { encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL' })
    expect(result).toContain(`SKILL_NAMES ${JSON.stringify([expected, ''])}`)
  } finally { rmSync(game, { recursive: true, force: true }) }
})
