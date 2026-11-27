import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { copyRoomExample, legacyRoom, prepareRevisedRoom, registeredRoomPath } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const appDir = join(__dirname, '../..')
const notice = '제작본이 게임보다 새로움 · 다시 넣기는 아직 지원하지 않음'

test('shows the confirmed map revision in Todo, the maker and the registered card', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-map-notice-e2e-'))
  let app: ElectronApplication | undefined
  try {
    const game = join(root, 'game')
    const userData = join(root, 'userData')
    copyRoomExample(appDir, game)
    prepareRevisedRoom(appDir, game)
    const registeredMap = join(registeredRoomPath(game, legacyRoom), 'map.json')
    const before = readFileSync(registeredMap)
    mkdirSync(userData)
    const config: AppConfig = { games: [{ id: 'room', path: game, name: 'Room', godotPath: null }], godotPath: null,
      agents: MANUAL_AGENTS, last: { gameId: 'room', tab: 'todo', item: null } }
    writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
    const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
      entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
    app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
    const page = await app.firstWindow()

    const todo = page.getByRole('complementary', { name: '할 일 목록' })
    const review = todo.getByRole('region', { name: '내가 확인할 것', exact: true })
    const reviewRow = review.getByRole('button', { name: /draft_cave_arena/ })
    await reviewRow.click()
    await page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true }).click()

    const notices = todo.getByRole('region', { name: '알림', exact: true })
    await expect(notices.getByText(notice, { exact: true })).toBeVisible()
    await expect(reviewRow).toHaveCount(0)
    await expect(todo.getByRole('region', { name: '멈춘 것', exact: true })).not.toContainText(legacyRoom)
    await notices.getByRole('button', { name: /draft_cave_arena/ }).click()
    await page.getByRole('button', { name: '제작 화면 열기', exact: true }).click()

    const maker = page.getByRole('region', { name: '에셋 한 장', exact: true })
    await expect(maker.locator('.screen-head-status')).toHaveText(notice)
    await expect(maker.getByRole('button', { name: '게임에 넣은 에셋 보기', exact: true })).toBeVisible()
    await maker.getByRole('button', { name: '에셋', exact: true }).click()

    const assets = page.getByRole('main', { name: '에셋 목록', exact: true })
    await expect(assets.locator(`[data-card="registered:${legacyRoom}"]`).getByText(notice, { exact: true })).toBeVisible()
    await expect(assets.locator(`[data-card="make:${legacyRoom}"]`)).toHaveCount(0)
    expect(readFileSync(registeredMap)).toEqual(before)
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
