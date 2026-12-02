import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { CharacterSpecFile, DecisionsFile, ManifestFile, StatusFile } from '../../src/shared/maker/files'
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

test('04 review can reopen 02 and compare silhouettes by centre and baseline', async ({}, testInfo) => {
  const dir = join(root, 'game/art/make/goblin_sword')
  const source = new PNG({ width: 240, height: 180 })
  for (let y = 30; y < 150; y++) for (let x = 20; x < 200; x++) source.data.set([118, 92, 58, 255], (y * source.width + x) * 4)
  writeFileSync(join(dir, '01-design/design-v2.main.png'), PNG.sync.write(source))
  const pixel = new PNG({ width: 48, height: 44 })
  for (let y = 8; y < 32; y++) for (let x = 12; x < 44; x++) pixel.data.set([82, 150, 77, 255], (y * pixel.width + x) * 4)
  for (const [folder, file] of [['02-pixel', 'pixel.png'], ['03-clean', 'clean.png'], ['04-touch', 'base.png']]) {
    mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, folder, file), PNG.sync.write(pixel))
  }
  const decisions = JSON.parse(readFileSync(join(FIXTURE, 'decisions.json'), 'utf8')) as DecisionsFile
  writeFileSync(join(dir, 'decisions.json'), JSON.stringify({ ...decisions, decisions: decisions.decisions.slice(0, 1) }))
  const status = JSON.parse(readFileSync(join(dir, 'status.gate1.json'), 'utf8')) as StatusFile
  status.manifestSha256 = createHash('sha256').update(readFileSync(join(dir, 'requests/manifest.json'))).digest('hex')
  status.updatedAt = new Date().toISOString()
  status.steps['02-pixel'].checks = [{ id: 'density', ok: false, severity: 'warning', detail: '밀도 검사 시험' }]
  status.steps['04-touch'].checks.push({ id: 'outlineMix', ok: false, severity: 'warning', detail: '손질 검사 시험' })
  writeFileSync(join(dir, 'status.json'), JSON.stringify(status))
  await app.evaluate(({ BrowserWindow, ipcMain }) => {
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 960 })
    const state = globalThis as typeof globalThis & { makerConfirmCalls: number }
    state.makerConfirmCalls = 0
    ipcMain.removeHandler('wb:maker-confirm')
    ipcMain.handle('wb:maker-confirm', () => {
      state.makerConfirmCalls += 1
      return { ok: false, problems: [] }
    })
  })
  const list = page.getByRole('main', { name: '에셋 목록' })
  const stages = page.getByRole('list', { name: '제작 단계' })
  await expect(list.or(stages).first()).toBeVisible()
  if (await list.isVisible()) await list.locator('[data-card="make:goblin_sword"]').click()
  await stages.getByRole('button', { name: /^\d+ 픽셀 그림(?: ·|$)/ }).click()
  const comparison = page.getByRole('group', { name: '픽셀 그림 비교', exact: true })
  const divider = comparison.getByRole('slider', { name: '비교 분할선' })
  const warnings = page.getByRole('region', { name: '자동 검사 주의' })
  const confirm = page.getByRole('button', { name: /^픽셀 그림 확정/ })
  const showConversion = page.getByRole('button', { name: '변환 결과 보기', exact: true })
  const touched = comparison.getByRole('img', { name: '손질한 픽셀 그림', exact: true })
  const original = comparison.getByRole('button', { name: '디자인 원본 (1배)', exact: true })
  await expect(touched).toBeVisible()
  await expect(page.getByRole('region', { name: '손질 확인' }).getByText('내 그림', { exact: true })).toHaveCount(0)
  await expect(confirm).toBeEnabled()
  await expect(warnings.getByText('손질 검사 시험')).toBeVisible()
  await expect(warnings.getByText('밀도 검사 시험')).toHaveCount(0)
  await original.focus()
  await page.keyboard.press('Tab')
  await expect(divider).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(divider).toHaveAttribute('aria-valuenow', '52')
  await page.keyboard.press('Enter')
  await page.evaluate(() => window.wb.getState())
  expect(await app.evaluate(() => (globalThis as typeof globalThis & { makerConfirmCalls: number }).makerConfirmCalls)).toBe(0)

  await showConversion.click()
  await expect(showConversion).toHaveAttribute('aria-pressed', 'true')
  await expect(confirm).toBeDisabled()
  await expect(warnings.getByText('밀도 검사 시험')).toBeVisible()
  await expect(warnings.getByText('손질 검사 시험')).toHaveCount(0)
  const before = comparison.getByRole('img', { name: '고른 디자인' })
  const after = comparison.getByRole('img', { name: '변환 결과' })
  await expect(divider).toHaveAttribute('aria-valuenow', '50')
  const geometry = async () => {
    const old = (await before.boundingBox())!
    const next = (await after.boundingBox())!
    const scale = next.width / pixel.width
    expect(scale).toBe(Math.round(scale))
    expect(old.width / source.width).toBeCloseTo(scale / 5, 3)
    expect(old.height / source.height).toBeCloseTo(scale / 5, 3)
    expect(old.x + 110 * scale / 5).toBeCloseTo(next.x + 28 * scale, 1)
    expect(old.y + 150 * scale / 5).toBeCloseTo(next.y + 32 * scale, 1)
    return next
  }
  const initial = await geometry()
  const line = (await divider.boundingBox())!
  const stage = comparison.locator('.mk-split-stage')
  const area = (await stage.boundingBox())!
  await page.mouse.move(line.x + line.width / 2, line.y + line.height / 2)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.7, line.y + line.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect(divider).toHaveAttribute('aria-valuenow', '70')
  expect(await geometry()).toEqual(initial)
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => (await after.boundingBox())?.width).toBe(initial.width + pixel.width)
  await geometry()
  const actual = comparison.getByRole('button', { name: '실제 크기 (1배)', exact: true })
  await actual.click()
  await expect(actual).toHaveAttribute('aria-pressed', 'true')
  expect((await geometry()).width).toBe(pixel.width)
  await page.getByRole('button', { name: '밝은 바탕' }).click()
  await expect(stage).toHaveAttribute('data-backdrop', 'light')
  await actual.click()
  expect((await geometry()).width).toBe(initial.width)
  await original.click()
  const full = (await comparison.getByRole('img', { name: '디자인 원본' }).boundingBox())!
  expect([full.width, full.height]).toEqual([source.width, source.height])
  await original.click()
  await expect(divider).toHaveAttribute('aria-valuenow', '70')
  await expect(warnings.getByText('그림 위치 없음')).toBeVisible()
  await expect(warnings.getByRole('button')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('pixel-conversion-wipe.png') })
  await showConversion.click()
  await expect(showConversion).toHaveAttribute('aria-pressed', 'false')
  await expect(touched).toBeVisible()
  await expect(warnings.getByText('손질 검사 시험')).toBeVisible()
  await expect(confirm).toBeEnabled()
  await showConversion.blur()
  await page.keyboard.press('Enter')
  await expect.poll(() => app.evaluate(() => (globalThis as typeof globalThis & { makerConfirmCalls: number }).makerConfirmCalls)).toBe(1)
})

test('saves a drawn sketch, shows it in the design request and reopens the saved copy beside 04', async () => {
  const char = 'sketch_guard'
  const dir = join(root, 'game/art/make', char)
  mkdirSync(dir)
  const spec = JSON.parse(readFileSync(join(FIXTURE, 'spec.json'), 'utf8')) as CharacterSpecFile
  spec.char = char
  spec.criteria.palette.file = null
  writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec))
  const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
  const card = page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`)
  const sketchSummary = page.getByText(/^내 그림 \(선택\)/)
  const canvas = page.locator('canvas[aria-label="스케치 캔버스"]')
  const imageOfCanvas = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
  const draw = async (vertical: number) => {
    await canvas.scrollIntoViewIfNeeded()
    const bounds = (await canvas.boundingBox())!
    const y = bounds.y + bounds.height * vertical
    await page.mouse.move(bounds.x + bounds.width * 0.3, y)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width * 0.7, y, { steps: 5 })
    await page.mouse.up()
  }
  const bytesOf = (image: string) => Buffer.from(image.split(',')[1], 'base64')
  const digestOf = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  const file = (name: string) => readFileSync(join(dir, name))
  const saveDrawing = page.getByRole('button', { name: '그림 저장', exact: true })
  const start = page.getByRole('button', { name: '만들기 시작', exact: true })

  await expect(back.or(card)).toBeVisible()
  if (await back.isVisible()) await back.click()
  await card.click()
  await expect(canvas).toBeHidden()
  await sketchSummary.click()
  const blank = await imageOfCanvas()
  await draw(0.4)
  const first = await imageOfCanvas()
  expect(first).not.toBe(blank)
  await page.getByRole('button', { name: '지우개', exact: true }).click()
  await draw(0.4)
  expect(await imageOfCanvas()).not.toBe(first)
  await page.getByRole('button', { name: '획 되돌리기' }).click()
  expect(await imageOfCanvas()).toBe(first)
  await saveDrawing.click()
  await expect(sketchSummary).toContainText('저장됨')
  expect(file(`.sketch/${digestOf(bytesOf(first))}.png`)).toEqual(bytesOf(first))

  await back.click()
  await card.click()
  await expect(canvas).toBeVisible()
  await expect.poll(imageOfCanvas).toBe(first)
  await page.getByRole('button', { name: '요청문 보기' }).click()
  const preview = page.getByRole('region', { name: '요청문', exact: true })
  await expect(preview.getByRole('img', { name: '뼈대 그림', exact: true })).toBeVisible()
  await expect(preview.getByRole('img', { name: '내 그림', exact: true })).toHaveAttribute('src', first)
  await preview.getByText('자세히', { exact: true }).click()
  const requestText = preview.getByLabel('요청문 내용')
  await expect(requestText).toBeVisible()
  expect(await requestText.evaluate((element) => {
    const card = element.closest('.panel')!
    return card.clientHeight > 240 && card.scrollHeight === card.clientHeight && element.scrollHeight === element.clientHeight
  })).toBe(true)
  await preview.getByRole('button', { name: '요청문 닫기' }).click()
  await start.click()
  await page.getByRole('button', { name: '제작 기준 편집' }).click()
  expect(file('sketch-ref.png')).toEqual(bytesOf(first))

  await expect(canvas).toBeVisible()
  await expect.poll(imageOfCanvas).toBe(first)
  await draw(0.6)
  const second = await imageOfCanvas()
  expect(second).not.toBe(first)
  await saveDrawing.click()
  await expect(page.getByText('제작 기준이 바뀌었습니다. ‘만들기 시작’을 눌러 요청을 다시 저장하세요.', { exact: true })).toBeVisible()
  await expect(start).toBeEnabled()
  expect(file('sketch-ref.png')).toEqual(bytesOf(first))
  await start.click()
  const stages = page.getByRole('list', { name: '제작 단계' })
  await expect(stages).toBeVisible()
  expect(file('sketch-ref.png')).toEqual(bytesOf(second))
  const manifest = file('requests/manifest.json')
  expect((JSON.parse(manifest.toString()) as ManifestFile).sketchRefSha256).toBe(digestOf(bytesOf(second)))

  const candidate = '01-design/design-v2.png'
  const pick = JSON.parse(readFileSync(join(FIXTURE, 'status.01-pick.json'), 'utf8')) as StatusFile
  const writeStatus = (status: StatusFile) => writeFileSync(join(dir, 'status.json'), JSON.stringify({
    ...status, char, manifestSha256: digestOf(manifest), updatedAt: new Date().toISOString()
  }))
  const png = new PNG({ width: 48, height: 44 })
  png.data.fill(255)
  for (const picture of [...pick.steps['01-design'].candidates, '02-pixel/pixel.png', '03-clean/clean.png', '04-touch/base.png']) {
    mkdirSync(join(dir, picture.split('/')[0]), { recursive: true })
    writeFileSync(join(dir, picture), PNG.sync.write(png))
  }
  writeStatus(pick)
  await page.getByRole('button', { name: '후보 2로 진행 (2)', exact: true }).click()
  await expect.poll(() => (JSON.parse(file('decisions.json').toString()) as DecisionsFile).decisions[0]).toMatchObject({ kind: 'pick', choice: candidate })
  const touch = JSON.parse(readFileSync(join(FIXTURE, 'status.gate1.json'), 'utf8')) as StatusFile
  writeStatus(touch)

  await stages.getByRole('button', { name: /^\d+ 픽셀 그림(?: ·|$)/ }).click()
  const notes = page.getByRole('region', { name: '손질 확인' })
  const comparison = page.getByRole('group', { name: '픽셀 그림 비교', exact: true })
  await expect(comparison.getByRole('img', { name: '손질한 픽셀 그림' })).toBeVisible()
  const files = [candidate, '02-pixel/pixel.png', '04-touch/base.png', 'decisions.json', 'status.json']
  const before = files.map(file)
  const reference = notes.getByRole('img', { name: '내 그림', exact: true })
  const fold = notes.getByText('내 그림', { exact: true })
  await expect(reference).toBeHidden()
  await fold.click()
  await expect(reference).toBeVisible()
  await expect(reference).toHaveAttribute('src', second)
  await expect(page.getByRole('button', { name: /^픽셀 그림 확정/ })).toBeEnabled()
  await fold.click()
  await expect(reference).toBeHidden()
  await page.getByRole('button', { name: '변환 결과 보기', exact: true }).click()
  await expect(comparison.getByRole('img', { name: '고른 디자인' })).toBeVisible()
  await expect(comparison.getByRole('img', { name: '변환 결과' })).toBeVisible()
  expect(files.map(file)).toEqual(before)
})
