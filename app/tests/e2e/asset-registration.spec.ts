import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { sha256File } from '../../src/main/infra/jsonStore'
import type { AppConfig } from '../../src/shared/types'
import { copyLegacyRoomMake, copyRoomExample, legacyRoom, placementPath } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const appDir = join(__dirname, '../..')
const maker = 'art/make/' + legacyRoom
const original = 'assets/characters/' + legacyRoom
const record = maker + '/registered-v2.json'

const roomTest = test.extend<{ room: { game: string; open: () => Promise<Page> } }>({
  room: async ({}, use) => {
    const root = mkdtempSync(join(tmpdir(), 'wb-map-registration-e2e-'))
    const game = join(root, 'game')
    const userData = join(root, 'userData')
    let app: ElectronApplication | undefined
    try {
      copyRoomExample(appDir, game)
      copyLegacyRoomMake(appDir, game)
      cpSync(join(appDir, '../examples/sprite-lab/palettes'), join(game, 'palettes'), { recursive: true })
      mkdirSync(userData)
      const config: AppConfig = { games: [{ id: 'room', path: game, name: 'Room', godotPath: null }],
        godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'room', tab: 'assets', item: null } }
      writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
      await use({ game, open: async () => {
        const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
          entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
        app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
        const page = await app.firstWindow()
        await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${legacyRoom}"]`).click()
        return page
      } })
    } finally {
      await app?.close()
      rmSync(root, { recursive: true, force: true })
    }
  }
})

roomTest('finds a moved map registration and links it only after approval', async ({ room: { game, open } }) => {
  const placement = placementPath(game, legacyRoom)
  const layout = JSON.parse(readFileSync(placement, 'utf8'))
  writeFileSync(placement, JSON.stringify({ ...layout, terrainEdits: [] }))
  const preview = registrationPreview(game, legacyRoom)
  expect(preview?.state).toBe('migrate')
  expect(registerMake(game, legacyRoom, { approval: preview?.approval })).toMatchObject({ ok: true })
  const relocated = 'generated/assets/' + legacyRoom
  mkdirSync(join(game, 'generated/assets'), { recursive: true })
  renameSync(join(game, original), join(game, relocated))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'generated/assets', defaultFps: 12 }))
  const installed = join(game, relocated, 'map.json')
  const before = readFileSync(installed)
  const saved = join(game, record)
  const oldRecord = readFileSync(saved, 'utf8')
  expect(JSON.parse(oldRecord).dir).toBe(original)

  const page = await open()
  const search = page.getByRole('group', { name: '이동한 등록본 찾기' })
  const link = search.getByRole('button', { name: '이 경로에 연결' })
  await expect(link).toHaveCount(0)
  await search.getByRole('button', { name: '이동한 등록본 찾기' }).click()
  await expect(search).toContainText(relocated)
  await expect(link).toBeVisible()
  expect(readFileSync(saved, 'utf8')).toBe(oldRecord)
  await link.click()
  await expect.poll(() => JSON.parse(readFileSync(saved, 'utf8')).dir).toBe(relocated)
  expect(readFileSync(installed)).toEqual(before)
  expect(existsSync(join(game, original))).toBe(false)
})

roomTest('preserves a colliding map and starts a new room under an unused ID', async ({ room: { game, open } }) => {
  const originalRecord = join(game, maker, 'registered.json')
  rmSync(originalRecord)
  const reference = join(game, 'room.tscn')
  writeFileSync(reference, `[ext_resource type="Texture2D" path="res://${original}/map-preview.png" id="1"]\n`)
  const files = [reference, ...[maker, original].flatMap(dir =>
    readdirSync(join(game, dir), { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)))]
  const snapshot = () => files.map(file => ({ hash: sha256File(file), modified: statSync(file).mtimeMs }))
  const before = snapshot()

  const page = await open()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(preview).toContainText('같은 ID의 에셋이 이미 있습니다.')
  await preview.getByRole('button', { name: '새 에셋', exact: true }).click()
  const form = page.getByRole('main', { name: '새 방 만들기' })
  const name = form.getByRole('textbox', { name: '파일 ID', exact: true })
  const start = form.getByRole('button', { name: '만들기 시작', exact: true })
  await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill('새 동굴 방')
  await form.getByRole('textbox', { name: '설명', exact: true }).fill('돌로 둘러싸인 연습용 동굴입니다.')
  await name.fill(legacyRoom)
  await expect(start).toBeDisabled()
  await expect(form).toContainText('이미 쓰는 파일 ID입니다.')

  const next = 'draft_cave_arena_new'
  await name.fill(next)
  await expect(start).toBeEnabled()
  await start.click()
  const spec = join(game, 'art/make', next, 'spec.json')
  await expect.poll(() => existsSync(spec)).toBe(true)
  expect(JSON.parse(readFileSync(spec, 'utf8'))).toMatchObject({ kind: 'map', char: next })
  expect(existsSync(join(game, 'assets/characters', next))).toBe(false)
  expect(existsSync(originalRecord)).toBe(false)
  expect(existsSync(join(game, record))).toBe(false)
  expect(snapshot()).toEqual(before)
})
