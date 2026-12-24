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

test('planned rooms are confirmed over the game map, then made with their doors', async () => {
  const rooms = [{ piece: 'a', name: '입구', at: [0, 0], start: true }, { piece: 'b', name: '촛불 복도', at: [700, 0] }]
  const ask = (more: object[] = [], doors = [{ a: 'a', b: 'b' }]) => ({ screen: 'new-rooms', folder, plan: { id: 'plan-1' }, rooms: [...rooms, ...more], doors })
  const dialog = page.getByRole('dialog', { name: '기획의 방 만들기' })
  await send(ask())
  await expect(dialog.getByRole('region', { name: '새로 만들 방' }).getByRole('listitem')).toHaveCount(2)
  await expect(dialog.getByRole('region', { name: '이을 문' })).toContainText('입구 ↔ 촛불 복도')
  expect(existsSync(join(folder, 'art', 'make', 'room'))).toBe(false)
  await dialog.getByRole('button', { name: '방 만들기' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('방 2개', { exact: true })).toBeVisible()

  await send(ask([{ piece: 'c', name: '종탑', at: [1400, 0] }, { piece: 'd', name: '지하', at: [1400, 500] }], [{ a: 'a', b: 'b' }, { a: 'b', b: 'c' }, { a: 'b', b: 'd' }]))
  await expect(dialog.getByRole('region', { name: '문만 이을 방' }).getByRole('listitem')).toHaveCount(2)
  await expect(dialog.getByRole('region', { name: '이을 문' }).getByRole('listitem')).toHaveText(['촛불 복도 ↔ 종탑'])
  await expect(dialog.getByRole('region', { name: '직접 놓아야 할 문' }).getByRole('listitem')).toHaveText(['촛불 복도 ↔ 지하'])
  await expect(dialog.getByText('이미 이어진 문 1개는 그대로 둡니다.')).toBeVisible()
  await page.screenshot({ path: join(SHOTS, 'planned-rooms.png') })
  await dialog.getByRole('button', { name: '방 만들기' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '문 1개는 놓을 자리가 없어 만들지 않았습니다. 방을 열어 직접 놓으세요: 촛불 복도 ↔ 지하' })).toBeVisible()
  expect(JSON.parse(readFileSync(join(folder, '.workbench', 'planned.json'), 'utf8')).rooms).toEqual({ a: 'room', b: 'room_2', c: 'room_3', d: 'room_4' })
  await expect(page.getByText('방 4개', { exact: true })).toBeVisible()
  await page.getByRole('toolbar', { name: '지도 도구' }).getByRole('button', { name: '맞춤' }).click()
  await page.screenshot({ path: join(SHOTS, 'planned-rooms-made.png') })

  await send(ask())
  await expect(page.getByRole('alert').filter({ hasText: '이미 모두 있습니다' })).toBeVisible()
})
