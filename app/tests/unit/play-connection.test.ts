import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { enableGym, playConnectionConfig, readPlayConnection, savePlayScene } from '../../src/main/gym/playConnection'
import { godotEditorOpen, writeGymProject } from '../../src/main/gym/projectFile'
import { enableGymInProject, hasEnabledGym } from '../../src/main/gym/tscn'
import { reimportGodot } from '../../src/main/infra/godotRunner'
import { newSkill } from '../../src/shared/playAssets'

let game = ''
beforeEach(() => { game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-play-connect-'))) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('reads v1 without writing and verifies only a passing skill check from the selected game scene', () => {
  const file = join(game, playConnectionConfig)
  const scene = 'scenes/arena.tscn'
  const legacy = JSON.stringify({ version: 1, scene, wiringConfirmed: true })
  mkdirSync(join(game, '.workbench'))
  writeFileSync(file, legacy)
  const entry = { id: 'test', name: 'Test', path: game, godot: null }
  expect(readPlayConnection(entry)).toMatchObject({ scene, verified: null, legacyWired: true })

  const report = (id: string, at: string, info: object) => {
    const dir = join(game, '.workbench/combat-runs', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'report.json'), JSON.stringify({
      venue: 'game', scenePath: scene, finishedAt: at, checks: [{ scope: 'skill', passed: true, skillId: 'strike', caseId: 'hit' }], ...info
    }))
  }
  report('first', '2026-01-01T00:00:00Z', {})
  report('latest', '2026-02-01T00:00:00Z', {})
  report('other-scene', '2026-03-01T00:00:00Z', { scenePath: 'maps/other.tscn' })
  report('workbench', '2026-04-01T00:00:00Z', { venue: 'workbench' })
  report('wrong-scope', '2026-05-01T00:00:00Z', { checks: [{ scope: 'lab', passed: true, skillId: 'strike', caseId: 'hit' }] })
  report('failed', '2026-06-01T00:00:00Z', { checks: [{ scope: 'skill', passed: false, skillId: 'strike', caseId: 'hit' }] })
  const verified = { runId: 'latest', skillId: 'strike', caseId: 'hit', at: '2026-02-01T00:00:00Z' }
  expect(readPlayConnection(entry)).toMatchObject({ scene, verified: { ...verified, skillName: null }, legacyWired: false })
  const skill = join(game, 'assets/skills/strike')
  mkdirSync(skill, { recursive: true })
  writeFileSync(join(skill, 'skill.json'), JSON.stringify(newSkill('strike', '기사 돌진', 'knight', 'attack', 4, 1, 'melee')))
  expect(readPlayConnection(entry)).toMatchObject({ scene, verified: { ...verified, skillName: '기사 돌진' } })
  expect(readFileSync(file, 'utf8')).toBe(legacy)
  savePlayScene(game, scene)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 2, scene, verified })
  savePlayScene(game, 'maps/new.tscn')
  expect(readPlayConnection(entry)).toMatchObject({ scene: 'maps/new.tscn', verified: null })
})

it('preserves CRLF, the existing autoload, the multiline list and line-end comments', () => {
  const original = ['config_version=5', '[autoload]', 'Gym="*res://addons/gym/gym.gd" ; kept', '',
    '[editor_plugins]', 'enabled=PackedStringArray(', '  "res://addons/other/plugin.cfg",', ') ; also kept',
    '', '[rendering]', 'textures/default_filters/use_nearest_mipmap_filter=false', ''].join('\r\n')
  const result = enableGymInProject(original)
  if ('problem' in result) throw new Error(result.problem)
  expect(result).toEqual({ changed: true, text: original.replace('plugin.cfg",\r\n', 'plugin.cfg", "res://addons/gym/plugin.cfg"\r\n') })
  expect(hasEnabledGym(result.text)).toBe(true)
  expect(enableGymInProject(result.text)).toEqual({ changed: false, text: result.text })
})

it('adds the plugin to an empty list without a leading comma and refuses a foreign Gym autoload', () => {
  const original = '[autoload]\nFirst="*res://first.gd"\nOther="*res://other.gd"\n\n[editor_plugins]\nenabled=PackedStringArray() ; keep\n'
  const result = enableGymInProject(original)
  if ('problem' in result) throw new Error(result.problem)
  expect(result.text).toContain('enabled=PackedStringArray("res://addons/gym/plugin.cfg") ; keep')
  expect(result.text).toContain('First="*res://first.gd"\nOther="*res://other.gd"\nGym="*res://addons/gym/gym.gd"\n\n[editor_plugins]')
  const foreign = result.text.replace('*res://addons/gym/gym.gd', '*res://other/gym.gd')
  expect(hasEnabledGym(foreign)).toBe(false)
  expect(enableGymInProject(foreign)).toEqual({ problem: expect.stringContaining('다른 파일을 가리킵니다') })
})

it('leaves a changed project.godot intact', () => {
  const file = join(game, 'project.godot')
  writeFileSync(file, 'config_version=5\n; saved in Godot\n')
  expect(() => writeGymProject(game, Buffer.from('config_version=5\n'), 'new project')).toThrow('project.godot가 바뀌었습니다')
  expect(readFileSync(file, 'utf8')).toBe('config_version=5\n; saved in Godot\n')
})

it('detects both editor launch forms for the same real path', () => {
  const path = '/Users/test/with a space'
  const bin = '/Applications/Godot.app/Contents/MacOS/Godot'
  expect(godotEditorOpen(` 101 ${bin} --path ${path} -e\n`, path)).toBe(true)
  expect(godotEditorOpen(` 102 ${bin} --editor --path "${path}" --some-flag\n`, path)).toBe(true)
  expect(godotEditorOpen(` 103 ${bin} --headless --path ${path} --import\n 104 ${bin} --path "${path}-other" -e\n`, path)).toBe(false)
})

it('detects the editor when its --path and the registered game use different paths to the same directory', () => {
  const alias = join(game, 'registered game')
  symlinkSync(game, alias, 'dir')
  const bin = '/Applications/Godot.app/Contents/MacOS/Godot'
  expect(godotEditorOpen(` 105 ${bin} --path "${alias}" -e\n`, game)).toBe(true)
  expect(godotEditorOpen(` 106 ${bin} --path ${game} -e\n`, alias)).toBe(true)
})

it('forces one Godot import even with a cache and joins callers while it runs', async () => {
  mkdirSync(join(game, '.godot'))
  const args = join(game, 'args')
  const executable = join(game, 'fake-godot')
  writeFileSync(executable, '#!/bin/sh\nprintf "%s\\n" "$@" >> "${3}/args"\n')
  chmodSync(executable, 0o755)
  const first = reimportGodot(executable, game)
  const second = reimportGodot(executable, game)
  expect(second).toBe(first)
  expect(await second).toMatchObject({ code: 0, timedOut: false })
  expect(readFileSync(args, 'utf8').trim().split('\n')).toEqual(['--headless', '--path', game, '--import'])
})

it('stops before copying files when the Godot editor owns the project', async () => {
  const { spawn } = await import('node:child_process')
  const { once } = await import('node:events')
  const bin = join(game, 'Godot')
  const project = 'config_version=5\n'
  writeFileSync(bin, '#!/bin/sh\nread line\n', { mode: 0o755 })
  writeFileSync(join(game, 'project.godot'), project)
  const child = spawn(bin, ['--path', game, '-e'], { stdio: ['pipe', 'ignore', 'ignore'] })
  try {
    await once(child, 'spawn')
    expect(await enableGym({ id: 'test', name: 'Test', path: game, godot: bin }, join(__dirname, '../../../godot/addons/gym')))
      .toEqual({ ok: false, stage: 'check', problem: 'Godot 편집기를 닫은 뒤 다시 누르세요.' })
    expect(readFileSync(join(game, 'project.godot'), 'utf8')).toBe(project)
    expect(existsSync(join(game, 'addons'))).toBe(false)
  } finally { child.stdin.end() }
})
