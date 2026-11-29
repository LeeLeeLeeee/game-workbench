import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import type { StatusFile } from '../../src/shared/maker/files'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { copyLegacyRoomMake, copyRoomExample, legacyRoom, placementPath, prepareRevisedRoom, registeredRoomPath, roomTiles } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const appDir = join(__dirname, '../..')
const notice = '제작본이 게임보다 새로움 · 게임에 다시 넣으세요'

const roomTest = test.extend<{ room: { game: string; start: () => ReturnType<ElectronApplication['firstWindow']> } }>({
  room: async ({}, use) => {
    const root = mkdtempSync(join(tmpdir(), 'wb-map-notice-e2e-'))
    let app: ElectronApplication | undefined
    try {
      const game = join(root, 'game')
      const userData = join(root, 'userData')
      copyRoomExample(appDir, game)
      copyLegacyRoomMake(appDir, game)
      mkdirSync(userData)
      const config: AppConfig = { games: [{ id: 'room', path: game, name: 'Room', godotPath: null }], godotPath: null,
        agents: MANUAL_AGENTS, last: { gameId: 'room', tab: 'todo', item: null } }
      writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
      await use({ game, start: async () => {
        const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
          entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
        app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
        return app.firstWindow()
      } })
    } finally {
      await app?.close()
      rmSync(root, { recursive: true, force: true })
    }
  }
})

roomTest('approves an archived v1 generation and publishes the confirmed revision from Todo', async ({ room: { game, start } }) => {
  const maker = join(game, 'art/make', legacyRoom)
  const statusFile = join(maker, 'status.json')
  const status = JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile
  const final = status.steps['05-map']
  const archiveName = '_attempt-' + final.attempt
  const archive = join(maker, '05-map', archiveName)
  mkdirSync(archive, { recursive: true })
  for (const file of ['map.json', 'map-preview.png']) cpSync(join(maker, file), join(archive, file))
  final.attempt += 1
  final.startedAt = '2099-01-01T01:00:00.000Z'
  final.endedAt = '2099-01-01T01:01:00.000Z'
  writeFileSync(statusFile, JSON.stringify(status))
  prepareRevisedRoom(game)
  const registeredMap = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(registeredMap)
  const page = await start()

  const todo = page.getByRole('complementary', { name: '할 일 목록' })
  const review = todo.getByRole('region', { name: '내가 확인할 것', exact: true })
  const reviewRow = review.getByRole('button', { name: /draft_cave_arena/ })
  await expect(reviewRow).toContainText('등록 경로와 근거를 확인하고 이전하세요')
  await reviewRow.click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(preview).toContainText(`지난 시도 보관본과 일치 · 05-map/${archiveName}/map.json`)
  await page.getByRole('button', { name: '등록 기록 이전', exact: true }).click()
  await expect(reviewRow).toContainText(notice)
  expect(readFileSync(registeredMap)).toEqual(before)
  await reviewRow.click()
  await page.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()

  await expect(reviewRow).toHaveCount(0)
  const after = readFileSync(registeredMap)
  expect(after).not.toEqual(before)
  expect(after).toEqual(readFileSync(join(game, 'art/make', legacyRoom, 'map.json')))
  expect(existsSync(join(registeredRoomPath(game, legacyRoom), 'map-ground.png'))).toBe(true)
})

roomTest('opens the passage review from Todo before publishing', async ({ room: { game, start } }) => {
  const migration = registrationPreview(game, legacyRoom)
  expect(migration?.state).toBe('migrate')
  expect(registerMake(game, legacyRoom, { approval: migration?.approval })).toEqual({ ok: true })
  for (const dependency of [roomTiles, 'draft_cave_rock']) {
    cpSync(join(appDir, '../examples/sprite-lab/art/make', dependency), join(game, 'art/make', dependency), { recursive: true })
  }
  prepareRevisedRoom(game)
  const mapFile = join(game, 'art/make', legacyRoom, 'map.json')
  const map: RoomPlacement = JSON.parse(readFileSync(mapFile, 'utf8'))
  const placement = placementPath(game, legacyRoom)
  writeFileSync(placement, JSON.stringify({ ...map, terrainEdits: [], passCheck: 'needed' }))
  const registeredMap = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const before = readFileSync(registeredMap)
  const page = await start()
  const todo = page.getByRole('complementary', { name: '할 일 목록' })
  const stopped = todo.getByRole('region', { name: '멈춘 것', exact: true })
  const room = stopped.getByRole('button', { name: /draft_cave_arena/ })
  await expect(room).toContainText('통행 확인')
  await room.click()
  await page.getByRole('button', { name: '방 편집에서 통행 확인', exact: true }).click()
  await page.getByRole('button', { name: '통행 확인', exact: true }).click()
  await expect.poll(() => JSON.parse(readFileSync(placement, 'utf8')).passCheck).toBeUndefined()
  expect(readFileSync(registeredMap)).toEqual(before)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '할 일', exact: true }).click()
  await todo.getByRole('region', { name: '내가 확인할 것' }).getByRole('button', { name: /draft_cave_arena/ }).click()
  await page.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()
  await expect.poll(() => readFileSync(registeredMap, 'utf8')).toBe(readFileSync(mapFile, 'utf8'))
})
