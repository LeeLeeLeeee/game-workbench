import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { publishAixelBundle } from '../fixtures/aixel-publish'

const LIBRARY_ID = 'library-bulk'
const CHARACTER = '6a1f0c2e-3b7d-4e55-9a10-6c2b8d4e7f01'

let root = ''
let app: ElectronApplication
let page: Page

const data = (value: unknown): Buffer => Buffer.from(JSON.stringify(value))

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-w277-'))
  const game = join(root, 'game')
  const library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="first-game"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  mkdirSync(join(library, 'exports'), { recursive: true })
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: LIBRARY_ID, name: '새 보관함', createdAt: new Date().toISOString() }))

  for (const [i, name] of ['열매', '새싹'].entries()) {
    const id = CHARACTER.slice(0, -1) + i
    const image = new PNG({ width: 32, height: 32 })
    image.data.fill(0)
    for (let y = 8; y < 32; y++) for (let x = 8; x < 24; x++) image.data.set([180, 120 + i * 80, 70, 255], (y * 32 + x) * 4)
    publishAixelBundle(join(library, 'exports', id), LIBRARY_ID, {
      assetId: id, kind: 'character', name, motions: { 기준그림: { motionId: '00000001-1111-4111-8111-111111111111', cutIds: ['00000002-1111-4111-8111-111111111111'] } }
    }, {
      'asset.json': data({ version: 1, kind: 'character', motions: { 기준그림: { frameWidth: 32, frameHeight: 32, frameCount: 1 } } }),
      '기준그림.png': PNG.sync.write(image)
    })
  }

  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'first-game', path: game, name: 'first-game', godotPath: null, aixelLibrary: library }],
    godotPath: null, last: { gameId: 'first-game', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
})

test.afterAll(async () => {
  if (app) await app.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('첫 주인공을 제안하고 직접 정한 역할을 지킨다', async () => {
  const button = (name: RegExp | string) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const role = page.locator('.ai-import-role')
  await button(/^aixel에서 가져오기/).click()
  await button(/열매/).click()
  await expect(role).toBeVisible()
  await expect(role).toHaveText('열매 · 주인공')
  await expect(page.getByText('일괄 가져오기 완료')).toHaveCount(0)
  await expect(page.getByText('캐릭터는 하나씩 가져옵니다')).toBeVisible()
  await button('적').click()
  await button(/새싹/).click()
  await expect(role).toHaveText('새싹 · 주인공')
  await button(/열매/).click()
  await expect(role).toHaveText('열매 · 적')
  await button(/새싹/).click()
  await button('가져오기').click()
  await expect(page.locator('.ai-list')).toContainText('캐릭터 1개')
  await button(/열매/).click()
  await expect(role).toHaveText('열매 · 적')
})
