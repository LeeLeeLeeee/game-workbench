import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { ManifestFile, StatusFile } from '../../src/shared/maker/files'
import type { AppConfig } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const FIXTURE = join(APP_DIR, 'tests/unit/fixtures/maker/goblin_sword')
const sizes = [[1024, 2048], [2048, 512], [48, 44]] as const
let root = ''
let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-preview-'))
  const game = join(root, 'game')
  const dir = join(game, 'art/make/goblin_sword')
  cpSync(FIXTURE, dir, { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Preview Test"\n')
  writeFileSync(join(dir, 'decisions.json'), JSON.stringify({ version: 1, char: 'goblin_sword', decisions: [] }))
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  manifest.specSha256 = createHash('sha256').update(readFileSync(join(dir, 'spec.json'))).digest('hex')
  const bytes = JSON.stringify(manifest)
  writeFileSync(join(dir, 'requests/manifest.json'), bytes)
  const status = JSON.parse(readFileSync(join(dir, 'status.01-pick.json'), 'utf8')) as StatusFile
  status.manifestSha256 = createHash('sha256').update(bytes).digest('hex')
  status.updatedAt = new Date().toISOString()
  mkdirSync(join(dir, '01-design'), { recursive: true })
  status.steps['01-design'].candidates = sizes.map(([width, height], i) => {
    const png = new PNG({ width, height })
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const border = x < 2 || y < 2 || x >= width - 2 || y >= height - 2
      png.data.set(border ? [239, 185, 75, 255] : [74, 112, 99, 255], (y * width + x) * 4)
    }
    const file = `01-design/design-v${i + 1}.png`
    writeFileSync(join(dir, file), PNG.sync.write(png))
    return file
  })
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'preview', path: game, name: 'Preview Test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'preview', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  }
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('fits the complete preview inside its padded stage after candidate and window changes', async ({}, testInfo) => {
  // 에셋 한 장 shows every candidate side by side (as 할 일 does), each with its own pick.
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:goblin_sword"]').click()
  for (const [width, height] of [[1440, 960], [1100, 800], [1440, 1100]]) {
    await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setBounds(bounds), { width, height })
    for (let i = 0; i < sizes.length; i++) {
      const img = page.getByRole('img', { name: `후보 ${i + 1}`, exact: true })
      // The page scrolls past the first row of candidates: bring this one's top to the top, as a person scrolls to it.
      await page.locator('.mk-candidate').filter({ has: img }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await expect.poll(async () => img.evaluate((el) => {
        const stage = el.parentElement!
        const box = stage.getBoundingClientRect()
        const picture = el.getBoundingClientRect()
        const css = getComputedStyle(stage)
        return Math.max(
          box.left + parseFloat(css.paddingLeft) - picture.left,
          picture.right - box.right + parseFloat(css.paddingRight),
          box.top + parseFloat(css.paddingTop) - picture.top,
          picture.bottom - box.bottom + parseFloat(css.paddingBottom),
          stage.scrollHeight - stage.clientHeight,
          stage.scrollWidth - stage.clientWidth
        )
      })).toBeLessThanOrEqual(1)
      const dimensions = await img.evaluate((el) => ({
        width: el.getBoundingClientRect().width,
        height: el.getBoundingClientRect().height,
        naturalWidth: (el as HTMLImageElement).naturalWidth,
        naturalHeight: (el as HTMLImageElement).naturalHeight
      }))
      expect(dimensions.naturalWidth).toBe(sizes[i][0])
      expect(dimensions.naturalHeight).toBe(sizes[i][1])
      expect(dimensions.width / dimensions.height).toBeCloseTo(sizes[i][0] / sizes[i][1], 2)
      if (i === 2) {
        const zoom = dimensions.width / sizes[i][0]
        expect(zoom).toBeGreaterThanOrEqual(1)
        expect(zoom).toBeCloseTo(Math.floor(zoom), 4)
      }
      await expect(img).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('button', { name: `후보 ${i + 1}로 진행 (${i + 1})`, exact: true })).toBeInViewport({ ratio: 1 })
    }
    await page.screenshot({ path: testInfo.outputPath(`preview-${width}-${height}.png`) })
  }
})

test('keeps failed candidates visible and aligns the alpha diagnostic with the source image', async ({}, testInfo) => {
  const dir = join(root, 'game/art/make/goblin_sword')
  const file = join(dir, '01-design/design-v3.png')
  const png = PNG.sync.read(readFileSync(file))
  png.data[(2 * png.width + 1) * 4 + 3] = 254
  png.data[(2 * png.width + 2) * 4 + 3] = 1
  writeFileSync(file, PNG.sync.write(png))
  const status = JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as StatusFile
  status.steps['01-design'].state = 'failed'
  status.steps['01-design'].message = '반투명 픽셀 2개'
  status.updatedAt = new Date().toISOString()
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await expect(page.getByText('실패한 후보입니다.', { exact: false })).toBeVisible()
  const img = page.getByRole('img', { name: '후보 3', exact: true })
  const third = page.locator('.mk-candidate').filter({ has: img })
  await expect(third.getByText('반투명 2픽셀', { exact: false })).toBeVisible()
  await expect(third.getByText('왼쪽 위 (0, 0) 기준: (1, 2) · (2, 2)', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^후보 \d+로 진행/ })).toHaveCount(0)
  const overlay = third.locator('.mk-diagnostic-overlay')
  await expect(overlay).toBeVisible()
  const bounds = await Promise.all([img.boundingBox(), overlay.boundingBox()])
  expect(bounds[0]).not.toBeNull()
  expect(bounds[1]).not.toBeNull()
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(bounds[0]![key] - bounds[1]![key])).toBeLessThanOrEqual(1)
  await page.screenshot({ path: testInfo.outputPath('failed-candidate-alpha.png') })
  await third.getByRole('button', { name: '문제 위치 숨기기', exact: true }).click()
  await expect(overlay).toHaveCount(0)
})
