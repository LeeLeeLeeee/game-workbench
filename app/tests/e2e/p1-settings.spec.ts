import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const KNIGHTS = join(APP_DIR, '..', 'examples/pixel-knights')
const PLAY = join(APP_DIR, '..', 'godot/addons/workbench_play')
let root = ''
let game = ''
let app: ElectronApplication
let page: Page

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-p1-settings-'))
  game = join(root, 'game')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), readFileSync(join(KNIGHTS, 'project.godot'), 'utf8'))
  // An add-on from an older app: map.gd as it was first committed.
  cpSync(PLAY, join(game, 'addons/workbench_play'), { recursive: true })
  const first = execFileSync('git', ['-C', PLAY, 'log', '--format=%H', '--', 'map.gd'], { encoding: 'utf8' }).trim().split('\n').at(-1)
  writeFileSync(join(game, 'addons/workbench_play/map.gd'), execFileSync('git', ['-C', PLAY, 'show', `${first}:./map.gd`], { encoding: 'utf8' }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'p1', path: game, name: 'P1', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS,
    last: { gameId: 'p1', tab: 'gym', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterEach(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('shows the game name and loading status while settings are being read', async () => {
  await app.evaluate(({ ipcMain }, channel) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const get = handlers.get(channel)!
    const ready = new Promise<void>(resolve => ipcMain.once('test:settings-ready', () => resolve()))
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (...args) => { await ready; return get(...args) })
  }, IPC.getSettings)
  const settings = page.getByRole('dialog')
  try {
    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    await expect(settings.getByRole('status')).toHaveText('게임 설정을 불러오는 중…')
    await expect(settings.getByRole('heading', { name: 'P1' })).toBeVisible()
  } finally {
    await app.evaluate(({ ipcMain }) => { ipcMain.emit('test:settings-ready') })
  }
  await expect(settings.getByLabel('Godot 실행 파일')).toBeVisible()
  await expect(settings.getByText('게임 설정을 불러오는 중…')).toHaveCount(0)
})

// 1-3: Godot and the aixel library show without opening 「자세히」. 1-9: an old add-on has 「앱 것으로 바꾸기」 next to it.
test('1-3, 1-9: 게임 설정은 Godot과 aixel 라이브러리 칸을 펼치지 않고 보이고, 옛 애드온 옆에 바꾸기 단추를 둔다', async () => {
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  const settings = page.getByRole('dialog')
  await expect(settings.getByLabel('Godot 실행 파일')).toBeVisible()
  await expect(settings.getByRole('textbox', { name: 'aixel 라이브러리', exact: true })).toBeVisible()

  await settings.locator('details').filter({ hasText: '게임 폴더' }).getByText('자세히', { exact: true }).click()
  const connection = settings.getByRole('region', { name: '게임 연결' })
  await expect(connection.getByText('애드온 업데이트 가능', { exact: false })).toBeVisible()
  await connection.getByRole('button', { name: '앱 것으로 바꾸기', exact: true }).click()
  await expect(connection.locator('.sk-row').filter({ has: page.getByText('실행 애드온', { exact: true }) }).getByText('넣음', { exact: true })).toBeVisible()
  expect(readFileSync(join(game, 'addons/workbench_play/map.gd'), 'utf8')).toBe(readFileSync(join(PLAY, 'map.gd'), 'utf8'))
})

// W63a: the asset folder notice opens 게임 설정 with 「자세히」 open on the asset folder field.
test('에셋 폴더 설정 단추는 게임 설정의 자세히를 펼치고 에셋 폴더 칸에 초점을 둔다', async () => {
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, '.workbench', 'settings.json'), JSON.stringify({ characterDir: 'assets/missing', palette: null }))
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('button', { name: '에셋 폴더 설정', exact: true }).click()
  const folder = page.getByRole('dialog').getByLabel('에셋 폴더 (게임에 넣은 에셋이 있는 곳)')
  await expect(folder).toBeVisible()
  await expect(folder).toBeFocused()
  await expect(folder).toHaveValue('assets/missing')
})
