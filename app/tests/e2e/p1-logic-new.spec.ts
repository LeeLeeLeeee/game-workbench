import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-p1-logic-new-'))
  game = join(root, 'game')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), readFileSync(join(KNIGHTS, 'project.godot'), 'utf8'))
  cpSync(join(APP_DIR, '..', 'godot/addons/gym'), join(game, 'addons/gym'), { recursive: true })
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'logic', path: game, name: 'Logic', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS,
    last: { gameId: 'logic', tab: 'gym', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true }).click()
})

test.afterEach(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

// 3-10: the name rule shows before a wrong name, and there is a 만들기 button.
// 1-3: without Godot, 「Godot 실행 파일 고르기」 sits next to the message and opens the scene just made.
test('1-3, 3-10: 새 검사 장면은 이름 규칙과 만들기 단추를 보이고, Godot이 없으면 그 자리에서 고른다', async () => {
  const screen = page.getByRole('region', { name: '검사', exact: true })
  await screen.getByRole('button', { name: '새 검사 장면', exact: true }).first().click()
  await expect(screen.getByText('예: 점프 시험')).toBeVisible()
  // W77 review: a Korean name is taken and shown as the file name it becomes.
  await screen.getByLabel('새 검사 장면 이름').fill('점프 시험')
  await expect(screen.getByText('파일 이름 jeompeu_siheom', { exact: true })).toBeVisible()
  await screen.getByLabel('새 검사 장면 이름').fill('jump_test')
  await expect(screen.getByText('파일 이름 jump_test', { exact: true })).toBeVisible()
  await screen.getByRole('button', { name: '만들기', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Godot 실행 파일을 찾을 수 없습니다' })).toBeVisible()
  expect(existsSync(join(game, 'gym/jump_test.tscn'))).toBe(true)

  const godot = join(root, 'godot')
  const args = join(root, 'editor-args')
  writeFileSync(godot, `#!/bin/sh\nprintf "%s\\n" "$@" >> "${args}"\n`, { mode: 0o755 })
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
  }, godot)
  await page.getByRole('button', { name: 'Godot 실행 파일 고르기' }).click()
  await expect(page.getByRole('button', { name: 'Godot 실행 파일 고르기' })).toHaveCount(0)
  await expect.poll(() => existsSync(args) ? readFileSync(args, 'utf8').trim().split('\n') : []).toEqual(['--path', game, '-e', 'res://gym/jump_test.tscn'])
})
