import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'

const APP_DIR = join(__dirname, '../..')
let root = ''
let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-static-'))
  const game = join(root, 'game')
  const assets = join(game, 'assets/characters')
  mkdirSync(assets, { recursive: true })
  for (const name of ['draft_cave_stone', 'draft_cave_tiles', 'draft_cave_arena', 'draft_cave_rock']) {
    cpSync(join(APP_DIR, '../examples/sprite-lab/assets/characters', name), join(assets, name), { recursive: true })
  }
  const smooth = join(assets, 'smooth')
  mkdirSync(smooth)
  const image = new PNG({ width: 16, height: 16 })
  image.data.fill(0)
  image.data.set([255, 0, 0, 255, 0, 255, 0, 255, 255, 0, 0, 128, 0, 0, 0, 255], 16 * 4)
  writeFileSync(join(smooth, 'smooth.png'), PNG.sync.write(image))
  writeFileSync(join(smooth, 'asset.json'), JSON.stringify({
    version: 1, kind: 'prop', palette: { file: null, colors: ['#000000', '#ffffff'] },
    motions: { smooth: { frameWidth: 16, frameHeight: 16, frameCount: 1 } }
  }))
  writeFileSync(join(smooth, 'prop.json'), JSON.stringify({
    display: 'smooth', footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 8, width: 16, height: 8 }
  }))
  const tiles = join(assets, 'draft_cave_tiles')
  cpSync(join(tiles, 'tiles.png'), join(tiles, 'variants.png'))
  const colors = new Set<string>()
  for (const file of ['tiles.png', 'lower.png']) {
    const { data } = PNG.sync.read(readFileSync(join(tiles, file)))
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3]) colors.add(`#${data.subarray(index, index + 3).toString('hex')}`)
    }
  }
  const manifest = join(tiles, 'asset.json')
  writeFileSync(manifest, JSON.stringify({
    ...JSON.parse(readFileSync(manifest, 'utf8')), palette: { file: null, colors: [...colors] }
  }))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Static Assets"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 12 }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'static', path: game, name: 'Static Assets', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'static', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('shows repeated materials, tile indices, map placements and prop collision without animation controls', async ({}, testInfo) => {
  // 2차 V1: the toggles are in the 보기 줄, the numbers in the 읽는 줄, a map's props in the side panel; the stage is the preview.
  const cases = [
    ['draft_cave_stone', '재질', '반복 보기'],
    ['draft_cave_tiles', '타일셋', '타일 16개'],
    ['draft_cave_arena', '방', '소품 4개'],
    ['draft_cave_rock', '소품', '바닥 기준점']
  ] as const
  for (const [name, kind, expected] of cases) {
    const card = page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${name}"]`)
    await expect(card.locator('.ah-meta')).toContainText(kind)
    await card.click()
    const screen = page.getByRole('region', { name: '게임에 넣은 에셋' })
    const preview = screen.getByRole('region', { name: `${kind} 미리보기` })
    await expect(preview).toBeVisible()
    await expect(screen.getByText(expected, { exact: false }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: '애니메이션 만들기', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '검사 장면에서 시험', exact: true })).toHaveCount(0)
    for (const width of [1100, 1440]) {
      await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setBounds({ width, height: 960 }), width)
      await expect.poll(() => preview.evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight))).toBeLessThanOrEqual(1)
      await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`) })
    }
    if (kind === '방') await expect(screen.getByRole('region', { name: '소품' }).locator('li')).toHaveCount(4)
    if (kind === '타일셋') {
      await expect(screen.locator('.screen-head').getByText('자동 검사 모두 통과')).toBeVisible()
      const checks = screen.getByRole('region', { name: '자동 검사' })
      await expect(checks.getByText('크기', { exact: true })).toHaveCount(0)
      await expect(checks.getByText('프레임 수', { exact: true })).toHaveCount(0)
    }
    if (kind === '소품') {
      await expect(preview.locator('.static-collision')).toHaveCount(1)
      await expect(screen.getByLabel('게임 역할').locator('option[value="prop"]')).toHaveText('소품')
    }
    if (kind === '재질') {
      await expect(preview.locator('pattern')).toHaveCount(1)
      await screen.getByRole('button', { name: '반복 보기', exact: true }).click()
      await expect(preview.locator('pattern')).toHaveCount(0)
    }
    await screen.getByRole('button', { name: '에셋', exact: true }).first().click()
  }
})

test('a smooth prop highlights all outside colors or one selected color on demand', async () => {
  await page.locator('[data-card="registered:smooth"]').click()
  const check = page.locator('button.check-row').filter({ hasText: '팔레트 밖 2색 · 2픽셀' })
  await check.click()
  const dots = page.locator('.static-preview-stage path[fill="#ff5454"]')
  await expect(dots).toHaveAttribute('d', 'M0,1h1v1h-1zM1,1h1v1h-1z')
  await page.locator('.swatch-off[aria-label="#00ff00"]').click()
  await expect(dots).toHaveAttribute('d', 'M1,1h1v1h-1z')
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).first().click()
})

test('a registered asset with no maker record keeps its original files', async () => {
  const name = 'draft_cave_rock'
  const file = join(root, 'game/assets/characters', name, 'asset.json')
  const title = '동굴 바위'
  const original = JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), displayName: title })
  writeFileSync(file, original)
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${name}"]`).click()
  const header = page.getByRole('region', { name: '게임에 넣은 에셋' }).locator('.screen-head')
  await expect(header.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(header.getByRole('button', { name: '고쳐서 다시 만들기', exact: true })).toHaveCount(0)
  await expect(header.getByRole('button', { name: '새 에셋에서 만들기', exact: true })).toHaveCount(0)
  expect(readFileSync(file, 'utf8')).toBe(original)
})
