import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mapCellPosition, mapTileHeight, type MapSettings } from '../../src/shared/maker/map'
import type { Point } from '../../src/shared/maker/projection'
import type { AppConfig } from '../../src/shared/types'
import { copyRoomExample, floor, lava, legacyRoom, readPlacement, registeredRoomPath, roomTiles } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const appDir = join(__dirname, '../..')
const blank = 'second_cave'
const settings: MapSettings = { size: [8, 9], tileSize: 16, view: 'quarter', tilesets: [], props: [], description: '' }
let root: string, game: string, userData: string, app: ElectronApplication | null, page: Page

async function launch() {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
  app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-e2e-'))
  game = join(root, 'game')
  userData = join(root, 'userData')
  copyRoomExample(appDir, game)
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'room', path: game, name: 'Room editor', godotPath: null }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'room', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  await launch()
})

test.afterEach(async () => {
  await app?.close()
  app = null
  if (root) rmSync(root, { recursive: true, force: true })
})

async function restart() {
  await app?.close()
  app = null
  await launch()
}

const room = () => page.getByRole('region', { name: '방 편집', exact: true })
const publish = () => room().getByRole('button', { name: '게임에 넣기', exact: true })
const card = (kind: 'registered' | 'make', name: string) =>
  page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="${kind}:${name}"]`)

async function list() {
  const back = page.getByRole('button', { name: '에셋', exact: true })
  if (!await page.getByRole('main', { name: '에셋 목록' }).isVisible()) {
    await back.first().click()
  }
}

async function openLegacy() {
  await card('registered', legacyRoom).click()
  await page.getByRole('tab', { name: '방 편집', exact: true }).click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
}

async function cell(setting: MapSettings, point: Point): Promise<Point> {
  const box = await room().getByLabel('방 칸 편집').boundingBox()
  if (!box) throw new Error('The room canvas is missing')
  const [left, top] = mapCellPosition(setting, ...point)
  return [box.x + left + setting.tileSize / 2, box.y + top + mapTileHeight(setting) / 2]
}

test('creates a blank room, saves a live stroke, reopens from the maker list, and registers the room', async () => {
  await openLegacy()
  await room().getByLabel('타일셋', { exact: true }).selectOption(roomTiles)
  await room().getByLabel('위 지형').selectOption(lava)
  await room().getByLabel('아래 지형').selectOption(floor)
  await room().getByRole('button', { name: '연결', exact: true }).click()
  await expect(room().getByText('작업 파일 저장됨')).toBeVisible()
  await room().getByRole('button', { name: '이 방으로 새 방', exact: true }).click()
  const form = room().getByRole('form', { name: '이 방으로 새 방' })
  await form.getByLabel('방 이름').fill(blank)
  await form.getByLabel('가로 칸 수').fill('8')
  await form.getByLabel('세로 칸 수').fill('9')
  await form.getByRole('button', { name: '빈 방 만들기' }).click()
  await expect(room().getByText('놓은 프롭 없음')).toBeVisible()
  const bounds = await room().getByLabel('방 칸 편집').boundingBox()
  const brush = room().getByRole('button', { name: 'Dark cooled lava crust with sparse warm orange fissures.', exact: true })
  await brush.click()
  await page.mouse.move(...await cell(settings, [2, 2]))
  await page.mouse.down()
  await expect.poll(() => readPlacement(game, blank).terrain[2][2]).toBe(lava)
  await page.mouse.move(...await cell(settings, [4, 2]))
  await expect.poll(() => readPlacement(game, blank).terrain[2].slice(2, 5)).toEqual([lava, lava, lava])
  await page.mouse.up()
  expect(await room().getByLabel('방 칸 편집').boundingBox()).toEqual(bounds)
  await room().getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).terrain[2].slice(2, 5)).toEqual([floor, floor, floor])
  await room().getByRole('button', { name: '다시 하기', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).terrain[2].slice(2, 5)).toEqual([lava, lava, lava])
  await room().getByRole('button', { name: '통행', exact: true }).click()
  await page.mouse.click(...await cell(settings, [3, 3]))
  await expect.poll(() => readPlacement(game, blank).pass[3][3]).toBe('#')
  expect(existsSync(registeredRoomPath(game, blank))).toBe(false)

  await restart()
  await list()
  await card('make', blank).click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
  await expect(page.getByText('아직 게임에 넣지 않음')).toBeVisible()
  await publish().click()
  await expect.poll(() => existsSync(join(registeredRoomPath(game, blank), 'map-preview.png'))).toBe(true)
  const exported = JSON.parse(readFileSync(join(registeredRoomPath(game, blank), 'map.json'), 'utf8'))
  expect(exported).toMatchObject({ version: 2, pass: readPlacement(game, blank).pass, terrain: readPlacement(game, blank).terrain })
  expect(existsSync(join(registeredRoomPath(game, blank), 'map-ground.png'))).toBe(true)
})

test('keeps v1 publishing disabled after moving a prop and restarting until explicit confirmation', async () => {
  await openLegacy()
  await expect(publish()).toBeDisabled()
  await room().getByRole('button', { name: 'draft_cave_rock · 1, 1', exact: true }).click()
  await page.mouse.click(...await cell({ ...settings, size: [16, 12] }, [2, 2]))
  await expect.poll(() => readPlacement(game, legacyRoom).props[0]).toMatchObject({ x: 2, y: 2 })
  expect(readPlacement(game, legacyRoom).passCheck).toBe('needed')

  await restart()
  await list()
  await openLegacy()
  await expect(room().getByText('옛 형식에서 온 방 · 지형 통행 확인 필요')).toBeVisible()
  await expect(room().getByRole('button', { name: 'draft_cave_rock · 2, 2', exact: true })).toBeVisible()
  await expect(publish()).toBeDisabled()
  await room().getByRole('button', { name: '통행 확인', exact: true }).click()
  await expect.poll(() => readPlacement(game, legacyRoom).passCheck).toBeUndefined()

  await restart()
  await list()
  await openLegacy()
  await expect(publish()).toBeEnabled()
  await expect(room().getByText('출구 없음')).toBeVisible()
  await publish().click()
  await expect(room().getByRole('alert')).toContainText('이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다.')
})
