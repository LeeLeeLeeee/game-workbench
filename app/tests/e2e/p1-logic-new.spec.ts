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
  mkdirSync(join(game, 'gym'))
  writeFileSync(join(game, 'gym/old_scene.tscn'), '[gd_scene format=3]\n\n[node name="OldScene" type="Node2D"]\n')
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

test('새 검사 장면은 입력한 이름을 표시하고, 옛 장면은 파일 이름으로 표시한다', async () => {
  const list = page.getByRole('region', { name: '검사 장면 목록' })
  await expect(list.getByRole('button', { name: /^old_scene/ })).toBeVisible()
  await list.getByRole('button', { name: '새 검사 장면', exact: true }).click()
  const create = list.getByRole('button', { name: '만들기', exact: true })
  await expect(create).toBeDisabled()
  await list.getByLabel('새 검사 장면 이름').fill('점프 시험')
  await create.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Godot 실행 파일을 찾을 수 없습니다' })).toBeVisible()
  await expect(list.getByRole('button', { name: /^점프 시험/ })).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: '점프 시험', exact: true })).toBeVisible()
  expect(existsSync(join(game, 'gym/jeompeu_siheom.tscn'))).toBe(true)

  const godot = join(root, 'godot')
  const args = join(root, 'editor-args')
  writeFileSync(godot, `#!/bin/sh\nprintf "%s\\n" "$@" >> "${args}"\n`, { mode: 0o755 })
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
  }, godot)
  await page.getByRole('button', { name: 'Godot 실행 파일 고르기' }).click()
  await expect(page.getByRole('button', { name: 'Godot 실행 파일 고르기' })).toHaveCount(0)
  await expect.poll(() => existsSync(args) ? readFileSync(args, 'utf8').trim().split('\n') : []).toEqual(['--path', game, '-e', 'res://gym/jeompeu_siheom.tscn'])
})
