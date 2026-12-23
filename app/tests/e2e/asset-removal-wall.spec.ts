// W184: a wall set leaves a room's materials when nothing in the room uses it, and then the game.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRoom } from '../../src/main/maker/roomEditor'
import type { AppConfig } from '../../src/shared/types'
import { copyWallRoom, readPlacement, registeredRoomPath, wallRoom } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const CAPTURES = process.env.WB_REMOVAL_CAPTURES
const WALL = 'gray_wall'
let root = ''
let game = ''
let app: ElectronApplication
let page: Page
const shot = async (name: string): Promise<void> => {
  if (CAPTURES) await page.screenshot({ path: join(CAPTURES, `${name}.png`) })
}
const menu = (name: string) => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true })
const files = (dir: string): Record<string, string> => Object.fromEntries(readdirSync(dir)
  .map((name) => [name, readFileSync(join(dir, name)).toString('base64')]))

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-wall-removal-'))
  game = join(root, 'game')
  mkdirSync(game)
  copyWallRoom(APP_DIR, game)
  writeFileSync(join(registeredRoomPath(game, WALL), 'asset.json'), JSON.stringify({ version: 1, kind: 'wall', displayName: '회색 벽',
    motions: { walls: { frameWidth: 192, frameHeight: 81, frameCount: 1 }, 'walls-low': { frameWidth: 192, frameHeight: 24, frameCount: 1 } } }))
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  expect(createRoom(game, wallRoom, 'hall', [8, 8])).toEqual({ ok: true })
  const specFile = join(game, 'art/make/hall/spec.json')
  const spec = JSON.parse(readFileSync(specFile, 'utf8'))
  writeFileSync(specFile, JSON.stringify({ ...spec, map: { ...spec.map, wallSets: [WALL] } }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'wall', path: game, name: 'Wall', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'wall', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})
test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test.setTimeout(60_000)
test('a wall set goes out of the room, then out of the game, and comes back', async () => {
  const card = page.locator(`[data-card="registered:${WALL}"]`)
  const dialog = page.getByRole('dialog', { name: /게임에서 빼기/ })
  await card.focus()
  await page.keyboard.press('Delete')
  const use = dialog.getByRole('region', { name: '먼저 치울 곳' }).getByRole('button')
  await expect(use).toContainText('방 재료로 고른 벽')
  await use.click()
  const editor = page.getByRole('region', { name: '방 편집' })
  await editor.getByRole('button', { name: '벽', exact: true }).click()
  const materials = editor.getByRole('group', { name: '이 방 재료인 벽 세트' })
  const takeOut = materials.getByRole('button', { name: /방 재료에서 빼기/ })
  await expect(takeOut).toBeVisible()
  await shot('9-벽-세트-빼기')

  await editor.getByRole('button', { name: '방 둘레에 벽 두르기' }).click()
  await expect(materials).toContainText('28칸에서 씀')
  await expect(takeOut).toHaveCount(0)
  await shot('10-벽-세트-쓰는-중')
  const undo = editor.getByRole('button', { name: '되돌리기', exact: true })
  await undo.click()
  await takeOut.click()
  await expect(materials).toHaveCount(0)
  await expect.poll(() => readPlacement(game, 'hall').unusedWallSets).toEqual([WALL])
  await undo.click()
  await expect(takeOut).toBeVisible()
  await expect.poll(() => readPlacement(game, 'hall').unusedWallSets ?? []).toEqual([])
  await takeOut.click()
  await expect.poll(() => readPlacement(game, 'hall').unusedWallSets).toEqual([WALL])

  const folder = registeredRoomPath(game, WALL)
  const before = files(folder)
  await menu('에셋').click()
  await card.focus()
  await page.keyboard.press('Delete')
  await expect(page.locator('.removal-undo')).toContainText('게임에서 뺌')
  expect(existsSync(folder)).toBe(false)
  await menu('정리').click()
  await page.getByRole('navigation', { name: '종류' }).getByRole('button', { name: /게임에서 뺀 것/ }).click()
  await expect(page.getByRole('article')).toContainText('벽 세트')
  await page.getByRole('button', { name: '되살리기' }).click()
  await expect(page.getByText('게임에서 뺀 것 없음')).toBeVisible()
  expect(files(folder)).toEqual(before)
})
