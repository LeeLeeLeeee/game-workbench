// W208: what 기획판 sends is only filled in; the person's button makes it.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { appEnv, launchApp } from '../fixtures/launch'
import { captureDir } from '../fixtures/test-run'

const APP_DIR = join(__dirname, '..', '..')
const SHOTS = captureDir('WB_SHOTS', 'shots', APP_DIR)
test.describe.configure({ mode: 'serial' })

let root = ''
let folder = ''
let app: ElectronApplication
let page: Page

const newGame = (change: object = {}) => ({ screen: 'new-game', folder, name: '등불지기', size: [480, 270], view: 'side', genre: 'side-action', plan: { id: 'plan-1' }, ...change })
const send = (request: object) => promisify(execFile)(app.process().spawnfile, ['.'], {
  cwd: APP_DIR, timeout: 10000, env: appEnv(join(root, 'userData'), { QUIET_WINDOW: '1', GW_OPEN_HANDOFF: '1', GW_OPEN: JSON.stringify(request) })
})

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-planned-'))
  folder = join(root, 'games', 'lantern')
  mkdirSync(join(root, 'userData'))
  app = await launchApp(join(root, 'userData'), { env: { GW_OPEN: JSON.stringify(newGame()) } })
  page = await app.firstWindow()
})
test.afterAll(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('a new game waits for its button, then is made as planned', async () => {
  const dialog = page.getByRole('dialog', { name: '새 게임 만들기' })
  await expect(dialog.getByText('등불지기')).toBeVisible()
  await expect(dialog.getByText('480 × 270px')).toBeVisible()
  await expect(dialog.getByText('옆모습', { exact: true })).toBeVisible()
  await page.screenshot({ path: join(SHOTS, 'planned-new-game.png') })
  await dialog.getByRole('button', { name: '취소' }).click()
  await expect(dialog).toHaveCount(0)
  expect(existsSync(folder)).toBe(false)

  await send(newGame({ size: [480, 0] }))
  await expect(page.getByRole('alert').filter({ hasText: '화면 크기는' })).toBeVisible()
  await expect(dialog).toHaveCount(0)

  await send(newGame())
  await dialog.getByRole('button', { name: '게임 만들기' }).click()
  await expect(page.getByRole('dialog', { name: '등불지기' })).toBeVisible()
  await expect(dialog).toHaveCount(0)
  expect(JSON.parse(readFileSync(join(folder, '.workbench', 'planned.json'), 'utf8'))).toEqual({ version: 1, plan: 'plan-1', rooms: {} })
  await page.screenshot({ path: join(SHOTS, 'planned-game-made.png') })

  await send(newGame())
  await expect(page.getByRole('alert').filter({ hasText: '이미 있는 폴더' })).toBeAttached()
})

test('a listed game opens on its map, and an unknown one says so', async () => {
  await send({ screen: 'game', folder })
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('dialog', { name: '등불지기' })).toHaveCount(0)
  await send({ screen: 'game', folder: root })
  await expect(page.getByRole('alert').filter({ hasText: '목록에 없는 게임' })).toBeVisible()
})
