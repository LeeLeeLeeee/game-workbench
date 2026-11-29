import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { copyLegacyRoomMake, copyRoomExample, legacyRoom, prepareRevisedRoom, registeredRoomPath } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const appDir = join(__dirname, '../..')
const notice = '제작본이 게임보다 새로움 · 게임에 다시 넣으세요'

test('publishes a confirmed map revision from Todo', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-map-notice-e2e-'))
  let app: ElectronApplication | undefined
  try {
    const game = join(root, 'game')
    const userData = join(root, 'userData')
    copyRoomExample(appDir, game)
    copyLegacyRoomMake(appDir, game)
    const migration = registrationPreview(game, legacyRoom)
    expect(migration?.state).toBe('migrate')
    expect(registerMake(game, legacyRoom, { approval: migration?.approval })).toEqual({ ok: true })
    prepareRevisedRoom(game)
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
    await expect(reviewRow).toContainText(notice)
    await reviewRow.click()
    await page.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()

    await expect(reviewRow).toHaveCount(0)
    const after = readFileSync(registeredMap)
    expect(after).not.toEqual(before)
    expect(after).toEqual(readFileSync(join(game, 'art/make', legacyRoom, 'map.json')))
    expect(existsSync(join(registeredRoomPath(game, legacyRoom), 'map-ground.png'))).toBe(true)
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
