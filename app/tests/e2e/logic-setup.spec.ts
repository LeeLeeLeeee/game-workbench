// 로직 검사 with the Gym add-on on and no scene yet (Logic-Setup, V4b review P2): the 주 버튼 is 새 검사 장면, and each
// 게임과 연결 step keeps its own button on the stage's rows.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const KNIGHTS = join(APP_DIR, '..', 'examples/pixel-knights')
let root = ''
let game = ''
let app: ElectronApplication
let page: Page

async function launchLogic(path: string, userData: string, godotPath: string): Promise<ElectronApplication> {
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'logic', path, name: 'Logic', godotPath }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'logic', tab: 'gym', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  return electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-logic-setup-'))
  game = join(root, 'game')
  mkdirSync(game)
  const project = readFileSync(join(KNIGHTS, 'project.godot'), 'utf8')
  writeFileSync(join(game, 'project.godot'), project.replace(/^Gym=.*\n/m, '').replace(/^enabled=.*\n/m, ''))
  const godotPath = join(root, 'godot')
  writeFileSync(godotPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  app = await launchLogic(game, join(root, 'userData'), godotPath)
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('with no scene the connection steps keep their own buttons', async () => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '로직 검사', exact: true }).click()
  const screen = page.getByRole('region', { name: '로직 검사', exact: true })
  const head = screen.locator('.screen-head')
  const status = head.locator('.screen-head-status')
  const primary = head.locator('.btn-primary')
  const steps = screen.getByRole('list', { name: '게임과 연결' }).getByRole('listitem')
  const gym = steps.first()
  await expect(status).toContainText('검사 애드온 없음')
  await expect(primary).toHaveText('검사 애드온 넣기')
  await primary.click()
  await expect.poll(() => existsSync(join(game, 'addons/gym/plugin.cfg'))).toBe(true)
  await expect(status).toContainText('검사 애드온 파일 넣음 · Gym 꺼짐 · 다음: Godot 편집기 열기')
  await expect(gym).toContainText('파일 넣음 · Gym 꺼짐')
  await expect(gym).toContainText('Godot의 프로젝트 설정 → 플러그인에서 Gym을 켜세요.')
  await expect(primary).toHaveText('Godot 편집기 열기')
  await expect(gym.getByRole('button', { name: '검사 애드온 넣기', exact: true })).toHaveCount(0)
  cpSync(join(KNIGHTS, 'project.godot'), join(game, 'project.godot'))
  await gym.getByRole('button', { name: '다시 확인', exact: true }).click()
  await expect(gym).toContainText('파일 넣음 · Gym 켜짐')
  await expect(status).toContainText('검사 장면 없음 · 다음: 새 검사 장면 · 게임과 연결 1 / 4')
  await expect(primary).toHaveText('새 검사 장면')

  // 02: its own (outlined) button puts the add-on into the game copy.
  const install = steps.nth(1).getByRole('button', { name: '실행 애드온 넣기', exact: true })
  await expect(install).toBeVisible()
  await install.click()
  await expect.poll(() => existsSync(join(game, 'addons/workbench_play/workbench_play.gd'))).toBe(true)
  await expect(steps.nth(1)).toContainText('넣음')
  await expect(steps.nth(1).getByRole('status')).toContainText('Godot 편집기에서 이 게임을 열고 새 애드온과 소리 가져오기를 마치세요.')
  await expect(steps.nth(1).getByRole('button', { name: 'Godot 편집기 열기' })).toBeVisible()

  // 03: confirming the wiring is on its row too; the 주 버튼 stays 새 검사 장면.
  const wired = steps.nth(2).getByRole('button', { name: '공격·피격·HP를 이었음', exact: true })
  await expect(wired).toBeVisible()
  await wired.click()
  await expect.poll(() => existsSync(join(game, '.workbench/play-connection.json')) &&
    JSON.parse(readFileSync(join(game, '.workbench/play-connection.json'), 'utf8')).wiringConfirmed).toBe(true)
  await expect(head.locator('.btn-primary')).toHaveText('새 검사 장면')

  // 04: 전투 장면 고르기 is on its row and in 더 보기 (not pressed: it opens the system's file window).
  await expect(steps.nth(3).getByRole('button', { name: '전투 장면 고르기', exact: true })).toBeVisible()
  await head.getByRole('button', { name: '더 보기' }).click()
  await expect(page.getByRole('menuitem', { name: '전투 장면 고르기', exact: true })).toBeVisible()
  const project = readFileSync(join(game, 'project.godot'), 'utf8')
  // Godot can leave the autoload entry in place even when the plugin is off.
  writeFileSync(join(game, 'project.godot'), project.replace(/^enabled=.*$/m, 'enabled=PackedStringArray()'))
  await page.getByRole('menuitem', { name: '연결 상태 다시 확인', exact: true }).click()
  await expect(status).toContainText('검사 애드온 파일 넣음 · Gym 꺼짐 · 다음: Godot 편집기 열기')
  await expect(primary).toHaveText('Godot 편집기 열기')
  await expect(gym).toContainText('파일 넣음 · Gym 꺼짐')
  await expect(screen.getByRole('button', { name: '새 검사 장면', exact: true })).toHaveCount(0)

  writeFileSync(join(game, 'project.godot'), project)
  await head.getByRole('button', { name: '더 보기' }).click()
  await page.getByRole('menuitem', { name: '연결 상태 다시 확인', exact: true }).click()
  await expect(gym).toContainText('파일 넣음 · Gym 켜짐')
  await expect(status).toContainText('검사 장면 없음 · 다음: 새 검사 장면')
  await expect(primary).toHaveText('새 검사 장면')
})

test('step 02 says when the game add-on is older than the app and replaces it, naming files the game edited', async () => {
  const screen = page.getByRole('region', { name: '로직 검사', exact: true })
  const step = screen.getByRole('list', { name: '게임과 연결' }).getByRole('listitem').nth(1)
  const addon = join(game, 'addons/workbench_play')
  const source = join(APP_DIR, '../godot/addons/workbench_play')
  // An old map.gd (no LIGHT_API) and a combat.gd the game changed.
  writeFileSync(join(addon, 'map.gd'), readFileSync(join(addon, 'map.gd'), 'utf8').replace(/^const LIGHT_API := \d+$/m, ''))
  writeFileSync(join(addon, 'combat.gd'), readFileSync(join(addon, 'combat.gd'), 'utf8') + '\n# game change\n')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(step).toContainText('애드온이 옛 판입니다: map.gd')
  await expect(step).toContainText('옛 파일이 있으면 게임이 앱의 지금 애드온과 다르게 돌 수 있습니다.')
  await expect(step).not.toContainText('방 그림')
  await expect(step).toContainText('게임에서 고친 파일 combat.gd, map.gd도 앱 것으로 덮습니다.')
  // The game saves another add-on file after the list was shown: nothing is replaced and the list shows it (astra P1-3).
  const check = join(addon, 'check.gd')
  writeFileSync(check, readFileSync(check, 'utf8') + '\n# saved after the warning\n')
  await step.getByRole('button', { name: '앱 것으로 바꾸기', exact: true }).click()
  await expect(step).toContainText('확인한 뒤 애드온 파일이 바뀌었습니다.')
  await expect(step).toContainText('게임에서 고친 파일 check.gd, combat.gd, map.gd도 앱 것으로 덮습니다.')
  expect(readFileSync(check, 'utf8')).toContain('# saved after the warning')
  await step.getByRole('button', { name: '앱 것으로 바꾸기', exact: true }).click()
  const backupNote = /바꾸기 전 애드온은 \.workbench\/addon-backups\/workbench_play-[\w-]+\/workbench_play에 있습니다\. 되돌리려면 게임의 addons\/workbench_play를 이 폴더로 바꾸세요\(Finder에서 숨은 폴더 보기: ⌘⇧\.\)\./
  await expect(step).toContainText(/애드온을 앱 것으로 바꿨습니다\./)
  await expect(step).toContainText(backupNote)
  await expect(step.getByRole('button', { name: '앱 것으로 바꾸기', exact: true })).toHaveCount(0)
  for (const file of ['map.gd', 'combat.gd', 'check.gd']) expect(readFileSync(join(addon, file), 'utf8')).toBe(readFileSync(join(source, file), 'utf8'))
  // The row keeps where the old add-on is when the screen is opened again (Opus review P2-1).
  await page.reload()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '로직 검사', exact: true }).click()
  await expect(step).toContainText(backupNote)
  await expect(step).not.toContainText('애드온을 앱 것으로 바꿨습니다.')
})

test('step 02 reports an update that stopped halfway and puts the old add-on back only when asked', async () => {
  const screen = page.getByRole('region', { name: '로직 검사', exact: true })
  const step = screen.getByRole('list', { name: '게임과 연결' }).getByRole('listitem').nth(1)
  const addon = join(game, 'addons/workbench_play')
  // An update stopped after moving the old add-on out: journal, old folder in its backup, finished staging, no add-on.
  writeFileSync(join(addon, 'map.gd'), 'extends Node2D # old\n')
  const before = readFileSync(join(addon, 'map.gd'), 'utf8')
  const backup = '.workbench/addon-backups/workbench_play-stopped'
  const staging = 'addons/.workbench_play-update-stopped'
  mkdirSync(join(game, backup), { recursive: true })
  cpSync(join(APP_DIR, '../godot/addons/workbench_play'), join(game, staging), { recursive: true })
  cpSync(addon, join(game, backup, 'workbench_play'), { recursive: true })
  rmSync(addon, { recursive: true })
  const { createHash } = await import('node:crypto')
  const old = join(game, backup, 'workbench_play')
  const tree = (folder: string, prefix = ''): Record<string, string> => Object.assign({}, ...readdirSync(folder, { withFileTypes: true }).map((entry) =>
    entry.isDirectory() ? tree(join(folder, entry.name), `${prefix}${entry.name}/`)
      : { [prefix + entry.name]: createHash('sha256').update(readFileSync(join(folder, entry.name))).digest('hex') }))
  writeFileSync(join(game, '.workbench/addon-update.json'), JSON.stringify({ version: 1, staging, backup, before: tree(old) }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(step).toContainText(`애드온 바꾸기가 중간에 멈췄습니다. 바꾸기 전 애드온은 ${backup}/workbench_play에 있습니다.`)
  // Reading moved nothing.
  expect(existsSync(addon)).toBe(false)
  expect(existsSync(join(game, staging))).toBe(true)
  await step.getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect(step).toContainText('바꾸기 전 애드온으로 되돌렸습니다.')
  expect(readFileSync(join(addon, 'map.gd'), 'utf8')).toBe(before)
  expect(existsSync(join(game, staging))).toBe(false)
  expect(existsSync(join(game, '.workbench/addon-update.json'))).toBe(false)
})

test('a ready connection closes after updating and shows the result beside it', async () => {
  const addon = join(game, 'addons/workbench_play')
  cpSync(join(APP_DIR, '../godot/addons/workbench_play'), addon, { recursive: true })
  const map = join(addon, 'map.gd')
  writeFileSync(map, readFileSync(map, 'utf8').replace(/^const (?:LIGHT|PICTURE)_API := \d+$/gm, ''))
  mkdirSync(join(game, 'gym'), { recursive: true })
  mkdirSync(join(game, '.workbench'), { recursive: true })
  for (const name of ['coyote_time.tscn', 'coyote_time.gd']) cpSync(join(KNIGHTS, 'gym', name), join(game, 'gym', name))
  writeFileSync(join(game, '.workbench/play-connection.json'), JSON.stringify({ version: 1, wiringConfirmed: true, scene: 'gym/coyote_time.tscn' }))
  await page.reload()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '로직 검사', exact: true }).click()
  await page.getByRole('button', { name: /coyote_time/ }).first().click()
  const connection = page.locator('details.gym-play-connection')
  await expect(connection.locator('summary')).toContainText('연결됨')
  await expect(connection.getByText(/방 그림을 게임에서 쓰려면/)).toBeVisible()
  await connection.getByRole('button', { name: '앱 것으로 바꾸기' }).click()
  await expect(connection).toHaveJSProperty('open', false)
  const result = page.locator('.gym-play-connection + [role="status"]')
  await expect(result).toBeVisible()
  await expect(result).toContainText('애드온을 앱 것으로 바꿨습니다.')
  await expect(result).toContainText('.workbench/addon-backups/')
})

test('step 04 validates a new battle scene with Godot and keeps it when replacements are rejected', async () => {
  const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
  test.skip(!existsSync(godot), 'Godot is required for real scene validation')
  const battle = join(root, 'battle-game')
  const setup = join(battle, '.workbench/play-connection.json')
  mkdirSync(join(battle, '.workbench'), { recursive: true })
  for (const addon of ['gym', 'workbench_play']) {
    cpSync(join(APP_DIR, '../godot/addons', addon), join(battle, 'addons', addon), { recursive: true })
  }
  writeFileSync(join(battle, 'project.godot'), [
    'config_version=5',
    '[application]',
    'config/name="Battle test"',
    '[autoload]',
    'Gym="*res://addons/gym/gym.gd"',
    '[editor_plugins]',
    'enabled=PackedStringArray("res://addons/gym/plugin.cfg")',
  ].join('\n') + '\n')
  writeFileSync(setup, JSON.stringify({ version: 1, wiringConfirmed: true, scene: null }))
  writeFileSync(join(battle, 'valid.gd'), 'extends Node2D\n\nfunc workbench_combat_case(_case, _skill_path, _attacker_asset, _target_asset):\n\treturn null\n')
  writeFileSync(join(battle, 'valid.tscn'), '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://valid.gd" id="1"]\n[node name="Battle" type="Node2D"]\nscript = ExtResource("1")\n')
  const plainScene = '[gd_scene format=3]\n[node name="Battle" type="Node2D"]\n'
  const invalid = join(battle, 'invalid.tscn')
  const outside = join(root, 'outside.tscn')
  writeFileSync(invalid, plainScene)
  writeFileSync(outside, plainScene)
  execFileSync(godot, ['--headless', '--path', battle, '--import'], { timeout: 60_000, killSignal: 'SIGKILL' })

  await app.close()
  app = await launchLogic(battle, join(root, 'battle-userData'), godot)
  page = await app.firstWindow()
  const screen = page.getByRole('region', { name: '로직 검사', exact: true })
  const step = screen.getByRole('list', { name: '게임과 연결' }).getByRole('listitem').nth(3)
  const choose = async (path: string, name: string) => {
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, path)
    const button = step.getByRole('button', { name, exact: true })
    await expect(button).toBeVisible()
    await button.click()
  }
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '로직 검사', exact: true }).click()
  await choose(join(battle, 'valid.tscn'), '전투 장면 고르기')
  await expect(step).toContainText('valid.tscn')
  await expect(step).toContainText('연결됨')
  const installed = readFileSync(setup, 'utf8')
  expect(JSON.parse(installed)).toEqual({ version: 1, wiringConfirmed: true, scene: 'valid.tscn' })

  for (const [path, error] of [[invalid, 'workbench_combat_case'], [outside, '게임 폴더 안의 파일을 고르세요.']]) {
    await choose(path, '전투 장면 다시 고르기')
    await expect(step.getByRole('alert')).toContainText(error)
    await expect(step).toContainText('valid.tscn')
    expect(readFileSync(setup, 'utf8')).toBe(installed)
  }
})
