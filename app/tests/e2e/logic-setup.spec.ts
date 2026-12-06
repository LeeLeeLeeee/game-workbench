import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newSkill } from '../../src/shared/playAssets'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const KNIGHTS = join(APP_DIR, '..', 'examples/pixel-knights')
const GYM = join(APP_DIR, '..', 'godot/addons/gym')
const autoload = 'Gym="*res://addons/gym/gym.gd"'
const plugin = 'enabled=PackedStringArray("res://addons/gym/plugin.cfg")'
let root = ''
let game = ''
let original = ''
let app: ElectronApplication
let page: Page

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-logic-setup-'))
  game = join(root, 'game')
  mkdirSync(game)
  original = readFileSync(join(KNIGHTS, 'project.godot'), 'utf8').replace(`${autoload}\n`, '').replace(`${plugin}\n`, '')
  writeFileSync(join(game, 'project.godot'), original)
  const godotPath = join(root, 'godot')
  writeFileSync(godotPath, '#!/bin/sh\nprintf "%s\\n" "$@" >> "${3}/import-args"\n', { mode: 0o755 })
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'logic', path: game, name: 'Logic', godotPath }], godotPath: null, agents: MANUAL_AGENTS,
    last: { gameId: 'logic', tab: 'gym', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '로직 검사', exact: true }).click()
})

test.afterEach(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

const screen = () => page.getByRole('region', { name: '로직 검사', exact: true })
const project = () => readFileSync(join(game, 'project.godot'), 'utf8')

test('installs the check add-on, writes two lines and imports without a battle setup wizard', async () => {
  await expect(screen().getByText('검사 애드온 없음', { exact: false }).first()).toBeVisible()
  await screen().getByRole('button', { name: '검사 애드온 넣기' }).click()
  await expect(screen().getByRole('button', { name: '새 검사 장면', exact: true }).first()).toBeVisible()
  await expect(screen().getByRole('list', { name: '게임과 연결' })).toHaveCount(0)
  await expect(screen().getByRole('button', { name: 'Godot 편집기 열기' })).toHaveCount(0)
  expect(existsSync(join(game, 'addons/gym/plugin.cfg'))).toBe(true)
  expect(existsSync(join(game, 'addons/workbench_play'))).toBe(false)
  expect(project().replace(`${autoload}\n`, '').replace(`${plugin}\n`, '')).toBe(original)
  expect(project()).toContain(autoload)
  expect(project()).toContain(plugin)
  expect(readFileSync(join(game, 'import-args'), 'utf8').trim().split('\n')).toEqual(['--headless', '--path', game, '--import'])
  const backups = join(game, '.workbench/project-godot-backups')
  expect(readdirSync(backups)).toHaveLength(1)
  expect(readFileSync(join(backups, readdirSync(backups)[0]), 'utf8')).toBe(original)

  // A focus refresh notices changes made in the Godot project, even if the files are still there.
  writeFileSync(join(game, 'project.godot'), project().replace(`${plugin}\n`, ''))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await screen().getByRole('button', { name: '다시 켜기' }).click()
  await expect(screen().getByRole('button', { name: '새 검사 장면', exact: true }).first()).toBeVisible()
  expect(project().match(/Gym=/g)).toHaveLength(1)
  expect(project().match(/res:\/\/addons\/gym\/plugin.cfg/g)).toHaveLength(1)
})

test('asks before replacing a hand-edited check add-on', async () => {
  await expect(screen().getByRole('button', { name: '검사 애드온 넣기' })).toBeEnabled()
  cpSync(GYM, join(game, 'addons/gym'), { recursive: true })
  const script = join(game, 'addons/gym/gym.gd')
  const edited = readFileSync(script, 'utf8') + '\n# Game edit\n'
  writeFileSync(script, edited)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await screen().getByRole('button', { name: '다시 켜기' }).click()
  await expect(screen().getByRole('alert')).toContainText('gym.gd')
  expect(readFileSync(script, 'utf8')).toBe(edited)
  expect(project()).toBe(original)
  await screen().getByRole('button', { name: '백업하고 바꾸기' }).click()
  await expect(screen().getByRole('button', { name: '새 검사 장면', exact: true }).first()).toBeVisible()
  expect(readFileSync(script, 'utf8')).toBe(readFileSync(join(GYM, 'gym.gd'), 'utf8'))
  const saves = join(game, '.workbench/addon-backups')
  expect(readFileSync(join(saves, readdirSync(saves)[0], 'gym/gym.gd'), 'utf8')).toBe(edited)
})

test('shows the verified skill name and identifies a deleted skill', async () => {
  cpSync(join(APP_DIR, '..', 'godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  writeFileSync(join(game, 'arena.tscn'), '[gd_scene format=3]\n')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, '.workbench/play-connection.json'), JSON.stringify({
    version: 2, scene: 'arena.tscn', verified: { runId: 'run-1', skillId: 'strike', caseId: 'hit', at: '2026-12-03T00:00:00Z' }
  }))
  const skill = join(game, 'assets/skills/strike')
  mkdirSync(skill, { recursive: true })
  writeFileSync(join(skill, 'skill.json'), JSON.stringify(newSkill('strike', '기사 돌진', 'knight', 'attack', 4, 1, 'melee')))

  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  await page.getByRole('dialog').locator('details').filter({ hasText: '게임 폴더' }).getByText('자세히', { exact: true }).click()
  const connection = page.getByRole('region', { name: '게임 연결' })
  await expect(connection.getByText('연결됨 · 2026-12-03 · 기사 돌진')).toBeVisible()
  rmSync(skill, { recursive: true })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(connection.getByText('연결됨 · 2026-12-03 · 지운 스킬')).toBeVisible()
})
