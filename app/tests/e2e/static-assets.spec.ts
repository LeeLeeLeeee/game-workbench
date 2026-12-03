import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'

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

test('shows repeated materials, tile indices, map placements and prop collision without animation controls', async ({}, testInfo) => {
  // 2차 V1: the toggles are in the 보기 줄, the numbers in the 읽는 줄, a map's props in the side panel; the stage is the preview.
  const cases = [
    ['draft_cave_stone', '재질', '반복 보기'],
    ['draft_cave_tiles', '타일셋', '타일 16개'],
    ['draft_cave_arena', '맵', '프롭 4개'],
    ['draft_cave_rock', '프롭', '바닥 기준점']
  ] as const
  for (const [name, kind, expected] of cases) {
    await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${name}"]`).click()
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
    if (kind === '맵') await expect(screen.getByRole('region', { name: '프롭' }).locator('li')).toHaveCount(4)
    if (kind === '타일셋') {
      await expect(screen.locator('.screen-head').getByText('자동 검사 모두 통과')).toBeVisible()
      const checks = screen.getByRole('region', { name: '자동 검사' })
      await expect(checks.getByText('크기', { exact: true })).toHaveCount(0)
      await expect(checks.getByText('프레임 수', { exact: true })).toHaveCount(0)
    }
    if (kind === '프롭') await expect(preview.locator('.static-collision')).toHaveCount(1)
    if (kind === '재질') {
      await expect(preview.locator('pattern')).toHaveCount(1)
      await screen.getByRole('button', { name: '반복 보기', exact: true }).click()
      await expect(preview.locator('pattern')).toHaveCount(0)
    }
    await screen.getByRole('button', { name: '에셋', exact: true }).first().click()
  }
})

test('an asset with no maker record opens a prefilled, editable new asset form', async () => {
  const name = 'draft_cave_rock'
  const file = join(root, 'game/assets/characters', name, 'asset.json')
  const title = '동굴 바위'
  const original = JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), displayName: title })
  writeFileSync(file, original)
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${name}"]`).click()
  const header = page.getByRole('region', { name: '게임에 넣은 에셋' }).locator('.screen-head')
  await expect(header.getByText('제작 기록 없음', { exact: true })).toBeVisible()
  await expect(header.getByRole('button', { name: '고쳐서 다시 만들기', exact: true })).toHaveCount(0)
  await header.getByRole('button', { name: '새 에셋에서 만들기', exact: true }).click()
  const form = page.getByRole('main', { name: '새 에셋', exact: true })
  await expect(form.getByRole('button', { name: '프롭', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const id = form.getByRole('textbox', { name: '이름', exact: true })
  await expect(id).toHaveValue(name)
  await expect(id).toHaveAttribute('placeholder', 'crate')
  const shownName = form.getByRole('textbox', { name: '보이는 이름 (선택)', exact: true })
  await expect(shownName).toHaveValue(title)
  await expect(shownName).toHaveAttribute('placeholder', '나무 상자')
  await expect(id).toBeEditable()
  expect(readFileSync(file, 'utf8')).toBe(original)
  await form.getByRole('textbox', { name: '설명', exact: true }).fill('A small cave rock')
  const start = form.getByRole('button', { name: '만들기 시작', exact: true })
  await expect(start).toBeDisabled()
  await form.getByRole('button', { name: '세부 설정', exact: true }).click()
  await form.getByRole('button', { name: '기본 팔레트 만들기 (24색)', exact: true }).click()
  await expect(form.getByText('기본 팔레트 24색을 palettes/workbench-24.gpl로 만들었습니다.', { exact: true })).toBeVisible()
  await expect(form.getByRole('group', { name: '제작 설정 요약' }).getByRole('button', { name: /팔레트 24색 · 바꾸기$/ })).toHaveAttribute('title', 'palettes/workbench-24.gpl')
  await expect(start).toBeEnabled()
})
