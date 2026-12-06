import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

test('shows direction model judgments and leaves confirmation enabled', async () => {
  const char = 'direction_review'
  const dir = join(root, 'game/art/make', char)
  cpSync(FIXTURE, dir, { recursive: true })
  const read = (file: string) => readFileSync(join(dir, file))
  const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data))
  const step = '07-directions'
  write('requests/directions.json', { s: 'south', n: 'north' })
  const file = `${step}/review/directions.png`
  const spec = JSON.parse(read('spec.json').toString()) as CharacterSpecFile
  write('spec.json', { ...spec, char, view: 'side', directions: { set: 'top-down' } })
  const manifest = JSON.parse(read('requests/manifest.json').toString()) as ManifestFile
  write('requests/manifest.json', { ...manifest, char, specSha256: digest(read('spec.json')),
    steps: [...manifest.steps, { id: step, gate: true, file: `requests/${step}.md`, outDir: step }] })
  write('decisions.json', { version: 1, char, decisions: [] })
  mkdirSync(join(dir, step, 'review'), { recursive: true })
  writeFileSync(join(dir, file), PNG.sync.write(new PNG({ width: 96, height: 32 })))

  const status = JSON.parse(read('status.gate1.json').toString()) as StatusFile
  for (const record of Object.values(status.steps)) record.state = 'done'
  const detail = '같은 캐릭터 · 방향 맞음 · 무기 든 쪽 반대 · 자세 다름'
  status.steps[step] = { ...status.steps['04-touch'], state: 'needs_review', outputs: [{ file, label: '방향 비교' }], checks: [
    { id: 's.outlineGaps', ok: true, severity: 'warning', detail: '아래 · 앞모습 · 남은 흠 1칸', count: 1 },
    { id: 'directionLook', candidate: `${step}/s.png`, ok: true, severity: 'warning', detail: '다른 모델 검사 안 함' },
    { id: 'directionLook', candidate: `${step}/n.png`, ok: true, severity: 'warning', detail },
  ] }
  const editor = `${step}/n.aseprite`
  writeFileSync(join(dir, editor), 'sealed draft')
  status.steps[step].inputs = { [editor]: digest(read(editor)) }
  const reviewed = status.steps[step]
  const saveStatus = () => write('status.json', { ...status, char, manifestSha256: digest(read('requests/manifest.json')), updatedAt: new Date().toISOString() })
  status.steps[step] = { ...reviewed, state: 'running', startedAt: new Date().toISOString(), endedAt: null, outputs: [], checks: [] }
  saveStatus()
  const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
  if (await back.isVisible()) await back.click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`).click()
  await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /방향 그림/ }).click()
  const note = page.locator('.mk-working-note')
  await expect(note).toContainText('방향 2개 중 0개')
  const height = (await note.boundingBox())?.height
  mkdirSync(join(dir, step, 'sources'), { recursive: true })
  await expect.poll(async () => {
    write(`${step}/sources/n-v1.json`, {})
    return note.textContent()
  }, { timeout: 15_000 }).toContain('방향 2개 중 1개')
  expect((await note.boundingBox())?.height).toBe(height)

  status.steps[step] = reviewed
  saveStatus()
  const verdicts = page.getByRole('list', { name: '방향별 검사' })
  const south = verdicts.getByRole('listitem').filter({ hasText: '아래 · 앞모습' })
  const north = verdicts.getByRole('listitem').filter({ hasText: '위 · 뒷모습' })
  await expect(south.getByText('주의', { exact: true })).toBeVisible()
  await expect(south.getByText('외곽선 빠진 곳 1칸 · 다른 모델 검사 안 함', { exact: true })).toBeVisible()
  await expect(north).toContainText(detail)
  const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
  const stageImage = page.getByRole('img', { name: '기준 그림, 아래 · 앞모습, 위 · 뒷모습', exact: true })
  const head = page.locator('.screen-head')
  await expect(confirm).toBeEnabled()
  await expect(page.getByText('자동 검사 2개 중 안 맞음 0 · 주의 2 · 아래 · 앞모습에서 외곽선 빠진 곳 1칸', { exact: true })).toBeVisible()
  await expect(head.getByText(/남은 흠 1칸/)).toHaveCount(1)
  await expect(head.locator('.screen-head-actions').getByText(/남은 흠/)).toHaveCount(0)
  const confirmBox = await confirm.boundingBox()
  const stageBox = await stageImage.boundingBox()
  const headHeight = (await head.boundingBox())?.height
  const southBox = await south.boundingBox()
  const northBox = await north.boundingBox()

  reviewed.checks[0] = { id: 's.outlineGaps', ok: true, detail: '아래 · 앞모습 · 외곽선 빠진 곳 0칸' }
  saveStatus()
  await expect(page.getByText(`자동 검사 2개 중 안 맞음 0 · 주의 1 · ${detail}`, { exact: true })).toBeVisible()
  await expect(head.getByText(/남은 흠/)).toHaveCount(0)
  await expect(south.getByText('통과', { exact: true })).toBeVisible()
  await expect(south.getByText('다른 모델 검사 안 함', { exact: true })).toBeVisible()
  expect(await confirm.boundingBox()).toEqual(confirmBox)
  expect(await stageImage.boundingBox()).toEqual(stageBox)
  expect((await head.boundingBox())?.height).toBe(headHeight)
  expect(await south.boundingBox()).toEqual(southBox)
  expect(await north.boundingBox()).toEqual(northBox)
  await page.getByText('방향 그림 자세히', { exact: true }).click()
  const checks = page.getByRole('region', { name: '방향 그림 자세히', exact: true })
  await expect(checks.getByText('다른 모델이 본 방향 그림 · n')).toBeVisible()
  await expect(checks.getByText(detail, { exact: true })).toBeVisible()
  writeFileSync(join(dir, editor), 'edited draft')
  const result = await page.evaluate((asset) => window.wb.makerConfirm('preview', asset, '07-directions'), char)
  expect(result).toMatchObject({ ok: false, problems: [{ field: step, message: 'Aseprite에서 고친 방향 그림이 아직 반영되지 않았습니다. 「Aseprite에서 고친 것 반영」을 누르세요.' }] })
  expect(JSON.parse(read('decisions.json').toString()).decisions).toEqual([])
  await back.click()
})

test('fits the complete preview inside its padded stage after candidate and window changes', async ({}, testInfo) => {
  // 에셋 한 장 shows every candidate side by side (as 할 일 does), each with its own pick.
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:goblin_sword"]').click()
  const silhouette = page.getByRole('button', { name: '실루엣', exact: true })
  await silhouette.click()
  await expect(silhouette).toHaveAttribute('aria-pressed', 'true')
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
      const proceed = ['후보 1로 진행 (1)', '후보 2로 진행 (2)', '후보 3으로 진행 (3)'][i]
      await expect(page.getByRole('button', { name: proceed, exact: true })).toBeInViewport({ ratio: 1 })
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
  const card = page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:goblin_sword"]')
  const img = page.getByRole('img', { name: '후보 3', exact: true })
  await expect(card.or(img)).toBeVisible()
  if (await card.isVisible()) await card.click()
  await expect(page.getByText('실패한 후보입니다.', { exact: false })).toBeVisible()
  const third = page.locator('.mk-candidate').filter({ has: img })
  await expect(third.getByText('반투명 2픽셀', { exact: false })).toBeVisible()
  await expect(third.getByText('왼쪽 위 (0, 0) 기준: (1, 2) · (2, 2)', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^후보 \d+(?:으로|로) 진행/ })).toHaveCount(0)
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
    const channel = 'wb:maker-confirm'
    type Handler = Parameters<typeof ipcMain.handle>[1]
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const original = handlers.get(channel)!
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (event, gameId, char, step, ...rest) => {
      if (char !== 'goblin_sword' || step !== '04-touch') return original(event, gameId, char, step, ...rest)
      state.makerConfirmCalls += 1
      return { ok: false, problems: [] }
    })
  })
  const list = page.getByRole('main', { name: '에셋 목록' })
  const stages = page.getByRole('list', { name: '제작 단계' })
  await expect(list.or(stages).first()).toBeVisible()
  if (await list.isVisible()) await list.locator('[data-card="make:goblin_sword"]').click()
  await stages.getByRole('button', { name: /^\d+ 픽셀 그림(?: ·|$)/ }).click()
  const comparison = page.getByRole('group', { name: '픽셀 그림 보기', exact: true })
  const divider = comparison.getByRole('slider', { name: '비교 분할선' })
  const warnings = page.getByRole('region', { name: '자동 검사 주의' })
  const confirm = page.getByRole('button', { name: '확정', exact: true })
  const showConversion = page.getByRole('button', { name: '변환 결과 보기', exact: true })
  const touched = comparison.locator('.mk-split-layer').getByRole('img', { name: '손질한 픽셀 그림', exact: true })
  const original = comparison.getByRole('button', { name: '디자인 원본 (1배)', exact: true })
  await expect(touched).toBeVisible()
  await expect(page.getByRole('region', { name: '손질 확인' }).getByText('내 그림', { exact: true })).toHaveCount(0)
  await expect(confirm).toBeEnabled()
  const touchDetails = page.getByRole('region', { name: '손질 확인' }).getByText('상세 보기', { exact: true })
  await touchDetails.click()
  await expect(warnings.getByText('손질 검사 시험')).toBeVisible()
  await expect(warnings.getByText('밀도 검사 시험')).toHaveCount(0)
  await comparison.getByRole('button', { name: '변환 결과와 비교', exact: true }).click()
  await divider.focus()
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
  await comparison.getByRole('button', { name: '비교', exact: true }).click()
  const pictures = comparison.locator('.mk-split-layer')
  const before = pictures.getByRole('img', { name: '고른 디자인', exact: true })
  const after = pictures.getByRole('img', { name: '변환 결과', exact: true })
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
  await touchDetails.click()
  await expect(warnings.getByText('손질 검사 시험')).toBeVisible()
  await expect(confirm).toBeEnabled()
  await touchDetails.blur()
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
  await page.getByRole('button', { name: '세부 설정', exact: true }).click()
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
  await page.getByRole('button', { name: '세부 설정', exact: true }).click()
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

  await page.getByRole('button', { name: '세부 설정', exact: true }).click()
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
  const comparison = page.getByRole('group', { name: '픽셀 그림 보기', exact: true })
  await expect(comparison.locator('.mk-split-layer').getByRole('img', { name: '손질한 픽셀 그림' })).toBeVisible()
  const files = [candidate, '02-pixel/pixel.png', '04-touch/base.png', 'decisions.json', 'status.json']
  const before = files.map(file)
  const reference = notes.getByRole('img', { name: '내 그림', exact: true })
  const fold = notes.getByText('내 그림', { exact: true })
  await expect(reference).toBeHidden()
  await fold.click()
  await expect(reference).toBeVisible()
  await expect(reference).toHaveAttribute('src', second)
  await expect(page.getByRole('button', { name: '확정', exact: true })).toBeEnabled()
  await fold.click()
  await expect(reference).toBeHidden()
  await page.getByRole('button', { name: '변환 결과 보기', exact: true }).click()
  await comparison.getByRole('button', { name: '비교', exact: true }).click()
  const pictures = comparison.locator('.mk-split-layer')
  await expect(pictures.getByRole('img', { name: '고른 디자인', exact: true })).toBeVisible()
  await expect(pictures.getByRole('img', { name: '변환 결과', exact: true })).toBeVisible()
  expect(files.map(file)).toEqual(before)
})

test('edits candidate marks in source pixels, recovers texts after replacement and compares the sent redo', async () => {
  const char = 'markup_guard'
  const dir = join(root, 'game/art/make', char)
  cpSync(FIXTURE, dir, { recursive: true })
  const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
  const read = (file: string) => readFileSync(join(dir, file))
  const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data))
  const spec = JSON.parse(read('spec.json').toString()) as CharacterSpecFile
  write('spec.json', { ...spec, char })
  const manifest = JSON.parse(read('requests/manifest.json').toString()) as ManifestFile
  write('requests/manifest.json', { ...manifest, char, specSha256: digest(read('spec.json')) })
  const file = '01-design/design-v2.main.png'
  const png = new PNG({ width: 48, height: 44 })
  png.data.fill(255)
  const original = PNG.sync.write(png)
  mkdirSync(join(dir, '01-design'), { recursive: true })
  writeFileSync(join(dir, file), original)
  const status = JSON.parse(read('status.01-pick.json').toString()) as StatusFile
  status.steps['01-design'].candidates = [file]
  write('status.json', { ...status, char, manifestSha256: digest(read('requests/manifest.json')), updatedAt: new Date().toISOString() })
  write('decisions.json', { version: 1, char, decisions: [] })

  const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
  const card = page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`)
  if (await back.isVisible()) await back.click()
  await card.click()
  const open = page.getByRole('button', { name: '후보 1 고칠 곳 표시' })
  const candidate = page.locator('.mk-candidate').filter({ has: open })
  const editor = page.getByRole('region', { name: '디자인 고칠 점' })
  const close = editor.getByRole('button', { name: '표시 닫기', exact: true })
  const svg = candidate.locator('svg[aria-label="고칠 곳을 그릴 그림"]')
  const position = (x: number, y: number) => svg.evaluate((element: SVGSVGElement, [x, y]) => {
    const screen = new DOMPoint(x + 0.5, y + 0.5).matrixTransform(element.getScreenCTM()!)
    return { x: screen.x, y: screen.y }
  }, [x, y] as const)
  const dot = async (x: number, y: number) => {
    const point = await position(x, y)
    await page.mouse.click(point.x, point.y)
  }
  const save = editor.getByRole('button', { name: '표시 저장' })
  const send = candidate.getByRole('button', { name: '표시하고 다시 요청', exact: true })
  const text = (i: number) => editor.getByRole('textbox', { name: `표시 ${i}` })
  const texts = ['띠를 파란색으로', '부츠를 초록색으로']
  const decisions = () => (JSON.parse(read('decisions.json').toString()) as DecisionsFile).decisions

  await open.click()
  await candidate.getByRole('button', { name: '붓', exact: true }).click()
  const startY = (await svg.boundingBox())!.y
  await dot(4, 4)
  expect((await svg.boundingBox())!.y).toBe(startY)
  await text(1).fill(texts[0])
  const startWidth = (await svg.boundingBox())!.width
  const initialBounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1100, height: 800 }))
  await expect.poll(async () => (await svg.boundingBox())!.width).toBeLessThan(startWidth)
  await dot(12, 9)
  await text(2).fill(texts[1])
  await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setBounds(bounds), initialBounds)
  await expect.poll(async () => (await svg.boundingBox())!.width).toBe(startWidth)
  await dot(13, 9)
  await candidate.getByRole('button', { name: '마지막 표시 취소' }).click()
  await expect(text(3)).toHaveCount(0)
  await editor.getByRole('button', { name: '영역 다시 그리기' }).first().click()
  await dot(16, 10)
  await candidate.getByRole('button', { name: '마지막 표시 취소' }).click()
  await expect(text(1)).toHaveValue(texts[0])
  await expect(text(2)).toHaveValue(texts[1])
  await save.click()
  await expect(editor.getByText('표시를 저장했습니다.')).toBeVisible()
  expect(decisions()).toEqual([])
  const draft = `01-design/.markup/drafts/${digest(file)}/rev-1`
  expect(JSON.parse(read(`${draft}/markup.json`).toString()).marks.map((mark: { bounds: number[] }) => mark.bounds))
    .toEqual([[4, 4, 4, 4], [12, 9, 12, 9]])

  await close.click()
  await open.click()
  await expect(text(1)).toHaveValue(texts[0])
  await expect(text(2)).toHaveValue(texts[1])
  texts[0] = '띠를 밝은 파란색으로'
  await text(1).fill(texts[0])
  png.data[0] = 2
  const changed = PNG.sync.write(png)
  writeFileSync(join(dir, file), changed)
  await send.click()
  await expect(editor.getByRole('alert')).toContainText('그림이 바뀌었습니다')
  expect(decisions()).toEqual([])
  await editor.getByRole('button', { name: '원본 다시 열기' }).click()
  await editor.getByRole('button', { name: '이전 글 모두 가져오기' }).click()
  await expect(text(1)).toHaveValue(texts[0])
  await expect(text(2)).toHaveValue(texts[1])
  await expect(send).toBeDisabled()
  await candidate.getByRole('button', { name: '붓', exact: true }).click()
  for (const i of [0, 1]) {
    await editor.getByRole('button', { name: '영역 그리기', exact: true }).first().click()
    await dot(5 + i, 5)
  }
  await send.click()
  await expect(editor).toHaveCount(0)
  const redo = decisions().at(-1)!
  expect(redo).toMatchObject({ step: '01-design', kind: 'redo', markup: { revision: 2, attempt: 1 } })
  const snapshot = `01-design/.markup/sent/${redo.markup!.sha256}`
  expect(read(`${snapshot}/source.png`)).toEqual(changed)
  const cli = (...args: string[]) => execFileSync('python3', [join(APP_DIR, '../tools/make/status.py'), ...args], { encoding: 'utf8' })
  const prepared = JSON.parse(cli('prepare', dir))
  expect(prepared).toMatchObject({ next: '01-design', attempt: 2, markup: { sha256: redo.markup!.sha256, candidate: file } })
  cli('start', dir, '01-design')
  writeFileSync(join(dir, file), original)
  cli('finish', dir, '01-design', 'needs_review', '--candidate', file)
  await page.getByRole('button', { name: '후보 1 결과 위에 표시' }).click()
  const comparison = page.getByRole('dialog', { name: '보낸 표시와 결과' })
  await expect(comparison.getByRole('img', { name: '보낸 표시가 있는 원본' })).toBeVisible()
  await expect(comparison.getByRole('img', { name: '디자인 결과' })).toBeVisible()
  for (const note of texts) await expect(comparison.getByText(note)).toBeVisible()
  await expect(comparison.getByRole('checkbox')).not.toBeChecked()
  await comparison.getByRole('button', { name: '닫기' }).click()
  await open.click()
  await expect(editor.getByRole('button', { name: '이전 글 모두 가져오기' })).toBeVisible()
  await candidate.getByRole('button', { name: '붓', exact: true }).click()
  await dot(6, 6)
  await text(1).fill(texts[0])
  await save.click()
  await expect(editor.getByText('표시를 저장했습니다.')).toBeVisible()
  await editor.getByRole('button', { name: '지우기', exact: true }).click()
  await save.click()
  await expect(editor.getByText('표시를 지웠습니다.')).toBeVisible()
  await close.click()
  await open.click()
  await expect(editor.getByText('표시를 지웠습니다.')).toBeVisible()
  await expect(text(1)).toHaveCount(0)
  await expect(send).toBeDisabled()
  await close.click()
  await open.click()
  await candidate.getByRole('button', { name: '붓', exact: true }).click()
  await dot(7, 7)
  await text(1).fill('일반 다시 요청 전의 초안')
  await save.click()
  await expect(editor.getByText('표시를 저장했습니다.')).toBeVisible()
  await close.click()

  write('decisions.json', { version: 1, char, decisions: [...decisions(), {
    id: 'd2', step: '01-design', kind: 'redo', reason: '후보 구도를 바꾸기', choice: null, at: new Date().toISOString()
  }] })
  expect(JSON.parse(cli('prepare', dir))).toMatchObject({ next: '01-design', attempt: 3 })
  cli('start', dir, '01-design')
  writeFileSync(join(dir, file), original)
  cli('finish', dir, '01-design', 'needs_review', '--candidate', file)
  await open.click()
  await editor.getByRole('button', { name: '이전 글 모두 가져오기' }).click()
  await expect(text(1)).toHaveValue('일반 다시 요청 전의 초안')
  await expect(send).toBeDisabled()
  // Escape and 표시 닫기 ask before discarding unsaved marks.
  const leave = page.getByRole('dialog', { name: '저장하지 않은 표시가 있습니다' })
  await text(1).focus()
  await page.keyboard.press('Escape')
  await expect(leave).toBeVisible()
  await leave.getByRole('button', { name: '편집 계속' }).click()
  await expect(leave).toBeHidden()
  await expect(text(1)).toHaveValue('일반 다시 요청 전의 초안')
  await close.click()
  await expect(leave).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(leave).toBeHidden()
  await expect(text(1)).toHaveValue('일반 다시 요청 전의 초안')
  await close.click()
  await leave.getByRole('button', { name: '버리고 닫기' }).click()
  await expect(editor).toHaveCount(0)
  await open.click()
  await expect(editor.getByRole('button', { name: '이전 글 모두 가져오기' })).toBeVisible()
  await expect(text(1)).toHaveCount(0)
})

test('a confirmed design uses a visible brush and waits before resetting later decisions', async () => {
  const char = 'confirmed_markup'
  const dir = join(root, 'game/art/make', char)
  cpSync(FIXTURE, dir, { recursive: true })
  const read = (file: string) => readFileSync(join(dir, file))
  const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data))
  const spec = JSON.parse(read('spec.json').toString()) as CharacterSpecFile
  write('spec.json', { ...spec, char })
  const manifest = JSON.parse(read('requests/manifest.json').toString()) as ManifestFile
  write('requests/manifest.json', { ...manifest, char, specSha256: digest(read('spec.json')) })
  const status = JSON.parse(read('status.done.json').toString()) as StatusFile
  write('status.json', { ...status, char, manifestSha256: digest(read('requests/manifest.json')), updatedAt: new Date().toISOString() })
  const decisions = JSON.parse(read('decisions.json').toString()) as DecisionsFile
  write('decisions.json', { ...decisions, char })
  const before = read('decisions.json')
  const source = new PNG({ width: 1536, height: 1024 })
  source.data.fill(255)
  mkdirSync(join(dir, '01-design'), { recursive: true })
  writeFileSync(join(dir, '01-design/design-v2.png'), PNG.sync.write(source))

  const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
  if (await back.isVisible()) await back.click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`).click()
  const stages = page.getByRole('list', { name: '제작 단계' })
  await stages.getByRole('button', { name: /^1 디자인 · 확정함/ }).click()
  const finished = stages.getByRole('button', { name: /^2 픽셀 그림 · 확정함/ })
  await expect(finished).toBeVisible()
  await page.getByRole('button', { name: '고칠 곳 표시', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '디자인 고칠 곳 표시' })
  await dialog.getByRole('button', { name: '붓', exact: true }).click()
  const svg = dialog.locator('svg[aria-label="고칠 곳을 그릴 그림"]')
  await svg.click()
  const canvas = (await svg.boundingBox())!
  await dialog.getByRole('textbox', { name: '표시 1' }).fill('앞니를 밝게')
  const send = dialog.getByRole('button', { name: '표시대로 다시 요청' })
  const confirmation = dialog.getByText('뒤 단계도 다시 합니다. 뒤 단계에서 확정한 결정이 풀립니다.')
  await send.click()
  await expect(confirmation).toBeVisible()
  expect(read('decisions.json')).toEqual(before)
  expect((await svg.boundingBox())!.y).toBe(canvas.y)
  await dialog.getByRole('button', { name: '취소', exact: true }).click()
  await expect(confirmation).toBeHidden()
  expect(read('decisions.json')).toEqual(before)
  await send.click()
  await dialog.getByRole('button', { name: '뒤 단계도 다시 하기' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(finished).toHaveCount(0)

  const redo = (JSON.parse(read('decisions.json').toString()) as DecisionsFile).decisions.at(-1)!
  expect(redo).toMatchObject({ kind: 'redo', step: '01-design', markup: { revision: 1 } })
  const mask = PNG.sync.read(read(`01-design/.markup/sent/${redo.markup!.sha256}/mask-1.png`))
  const white = mask.data.filter((value, i) => i % 4 === 0 && value === 255).length
  expect(Math.sqrt(white) * canvas.width / source.width).toBeGreaterThanOrEqual(7)
})

test('reflects an Aseprite save, continues the marked touch and highlights changes outside it', async () => {
  const char = 'touch_markup'
  const dir = join(root, 'game/art/make', char)
  cpSync(FIXTURE, dir, { recursive: true })
  const read = (file: string) => readFileSync(join(dir, file))
  const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data))
  const spec = JSON.parse(read('spec.json').toString()) as CharacterSpecFile
  write('spec.json', { ...spec, char })
  const manifest = JSON.parse(read('requests/manifest.json').toString()) as ManifestFile
  write('requests/manifest.json', { ...manifest, char, specSha256: digest(read('spec.json')) })
  const decisions = JSON.parse(read('decisions.json').toString()) as DecisionsFile
  write('decisions.json', { ...decisions, char, decisions: decisions.decisions.slice(0, 1) })
  const status = JSON.parse(read('status.gate1.json').toString()) as StatusFile
  write('status.json', { ...status, char, manifestSha256: digest(read('requests/manifest.json')), updatedAt: new Date().toISOString() })

  const png = new PNG({ width: 84, height: 72 })
  for (let y = 20; y < 40; y++) for (let x = 30; x < 50; x++) png.data.set([120, 131, 72, 255], (y * png.width + x) * 4)
  const clean = PNG.sync.write(png)
  for (const [folder, name] of [['01-design', 'design-v2.png'], ['02-pixel', 'pixel.png'], ['03-clean', 'clean.png']]) {
    mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, folder, name), clean)
  }
  const cli = (script: string, ...args: string[]) =>
    execFileSync('python3', [join(APP_DIR, '../tools/make', script), ...args], { encoding: 'utf8' })
  const start = () => cli('status.py', 'start', dir, '04-touch')
  const finish = () => cli('status.py', 'finish', dir, '04-touch', 'needs_review', '--output', '04-touch/base.png', '픽셀 그림')
  start()
  cli('touch.py', dir)
  finish()
  const edited = join(root, 'touch-saved.png')
  const aseprite = '04-touch/base.aseprite'
  const setPixel = (x: number, y: number, color: number[]) => png.data.set(color, (y * png.width + x) * 4)
  setPixel(34, 25, [120, 60, 70, 255])
  writeFileSync(edited, PNG.sync.write(png))
  const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
  if (await back.isVisible()) await back.click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`).click()
  const stage = page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /^\d+ 픽셀 그림(?: ·|$)/ })
  await stage.click()
  const reflectWarning = page.getByText('Aseprite에서 저장한 내용이 그림에 반영되지 않았습니다.', { exact: true })
  await expect(reflectWarning).toHaveCount(0)
  execFileSync('aseprite', ['-b', edited, '--save-as', join(dir, aseprite)])
  const saved = read(aseprite)
  await expect(reflectWarning).toBeVisible()
  await expect(page.getByRole('button', { name: '글로 다시 요청 · 손질 처음부터', exact: true })).toBeDisabled()
  const reflect = page.getByRole('button', { name: 'Aseprite에서 고친 것 반영', exact: true })
  await page.getByRole('complementary', { name: '옆 패널' }).locator('.mk-more summary', { hasText: /^더 보기$/ }).click()
  await reflect.click()
  await expect(reflectWarning).toHaveCount(0)
  await expect(page.getByText(/^다시 검사했습니다 · 안 맞음 \d+ · 주의 \d+$/)).toBeVisible()
  const touchDetails = page.locator('.mk-touch-patches')
  await touchDetails.getByText('상세 보기', { exact: true }).click()
  await expect(touchDetails.getByText(/^자동 검사 \d+개 (?:모두 통과|중 안 맞음 \d+ · 주의 \d+ · .+)$/)).toBeVisible()
  await touchDetails.getByText('상세 보기', { exact: true }).click()
  await expect(reflect).toBeDisabled()
  await page.getByRole('button', { name: '고칠 곳 표시 · 손질 유지', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '손질 고칠 곳 표시' })
  await expect(dialog.getByRole('button', { name: 'Aseprite 저장 반영' })).toHaveCount(0)
  await dialog.getByRole('button', { name: '1칸 붓' }).click()
  expect(read(aseprite)).toEqual(saved)
  expect(PNG.sync.read(read('04-touch/base.png')).data).toEqual(png.data)
  const patches = read('04-touch/patches.json')
  expect(JSON.parse(patches.toString()).patches).toMatchObject([{ x: 34, y: 25 }])
  const point = await dialog.locator('svg[aria-label="고칠 곳을 그릴 그림"]').evaluate((element: SVGSVGElement) => {
    const position = new DOMPoint(35.5, 25.5).matrixTransform(element.getScreenCTM()!)
    return { x: position.x, y: position.y }
  })
  await page.mouse.click(point.x, point.y)
  await dialog.getByRole('textbox', { name: '표시 1' }).fill('이 칸을 밝게')
  await dialog.getByRole('button', { name: '표시대로 다시 요청' }).click()
  await expect(dialog).toHaveCount(0)
  const prepared = JSON.parse(cli('status.py', 'prepare', dir))
  expect(prepared).toMatchObject({ next: '04-touch', attempt: 2, markup: { marks: [{ text: '이 칸을 밝게', spans: [[25, 35, 36]] }] } })
  expect(read(aseprite)).toEqual(saved)
  expect(read('04-touch/patches.json')).toEqual(patches)
  expect(read('03-clean/clean.png')).toEqual(clean)

  start()
  const oldColor = '#788348'
  const changedPatches = JSON.parse(patches.toString()).patches
  for (const x of [35, 36]) changedPatches.push({ x, y: 25, before: oldColor, after: '#804464', reason: '밝기 조정' })
  write('04-touch/patches.json', { patches: changedPatches })
  cli('touch.py', dir)
  finish()
  await stage.click()
  await page.getByRole('button', { name: '보낸 표시와 비교', exact: true }).click()
  const comparison = page.getByRole('dialog', { name: '보낸 표시와 결과' })
  await expect(comparison.getByText('표시 밖에서 바뀐 칸 1개.', { exact: false })).toBeVisible()
  const result = comparison.getByRole('img', { name: '손질 결과' })
  await expect(result.locator('image')).toHaveCount(2)
  const fitWidth = (await result.boundingBox())!.width
  await comparison.getByRole('combobox', { name: '확대', exact: true }).selectOption('200')
  expect((await result.boundingBox())!.width).toBeCloseTo(fitWidth * 2, 0)
  await comparison.getByRole('button', { name: '닫기' }).click()
  await expect(page.getByRole('button', { name: '확정', exact: true })).toBeEnabled()
})

test('reflects a saved direction in the current review and reruns its checks', async () => {
  const char = 'direction_reflect'
  const dir = join(root, 'game/art/make', char)
  cpSync(FIXTURE, dir, { recursive: true })
  const read = (file: string) => readFileSync(join(dir, file))
  const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data))
  const step = '07-directions'
  const spec = JSON.parse(read('spec.json').toString()) as CharacterSpecFile
  write('spec.json', { ...spec, char, view: 'side', parts: false, directions: { set: 'top-down' } })
  const manifest = JSON.parse(read('requests/manifest.json').toString()) as ManifestFile
  manifest.steps = manifest.steps.filter(record => record.id !== '05-joints' && record.id !== '06-parts')
  write('requests/manifest.json', { ...manifest, char, specSha256: digest(read('spec.json')),
    steps: [...manifest.steps, { id: step, gate: true, file: `requests/${step}.md`, outDir: step }] })
  const status = JSON.parse(read('status.gate1.json').toString()) as StatusFile
  delete status.steps['05-joints']
  delete status.steps['06-parts']
  for (const record of Object.values(status.steps)) record.state = 'done'
  status.steps[step] = { ...status.steps['04-touch'], state: 'pending', attempt: 0, checks: [], outputs: [] }
  write('status.json', { ...status, char, manifestSha256: digest(read('requests/manifest.json')), updatedAt: new Date().toISOString() })
  write('decisions.json', { version: 1, char, decisions: [] })
  mkdirSync(join(dir, step), { recursive: true })
  mkdirSync(join(dir, '04-touch'), { recursive: true })
  const png = new PNG({ width: 24, height: 24 })
  const inside = [232, 203, 135, 255]
  for (let y = 5; y < 20; y++) for (let x = 7; x < 17; x++) {
    const border = x === 7 || x === 16 || y === 5 || y === 19
    png.data.set(border ? [22, 19, 10, 255] : inside, (y * png.width + x) * 4)
  }
  const basis = PNG.sync.write(png)
  writeFileSync(join(dir, '04-touch/base.png'), basis)
  const templates = {
    s: { label: '아래 · 앞모습', facing: 'south', weaponSide: 'screen left', prompt: 'Draw this character.' },
    n: { label: '위 · 뒷모습', facing: 'north', weaponSide: 'screen right', prompt: 'Draw this character.' }
  }
  write('requests/directions.json', templates)
  const ids = Object.keys(templates)
  for (const id of ids) writeFileSync(join(dir, step, `ref-${id}.png`), basis)
  for (const id of ids) {
    execFileSync('python3', [join(APP_DIR, '../tools/make/directions.py'), dir, id, '--from', join(dir, '04-touch/base.png')])
  }

  const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
  if (await back.isVisible()) await back.click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`).click()
  await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /방향 그림/ }).click()
  const verdicts = page.getByRole('list', { name: '방향별 검사' })
  const open = page.getByRole('button', { name: 'Aseprite로 열기', exact: true })
  await expect(open).toHaveCount(2)
  for (const label of [templates.s.label, templates.n.label]) {
    await expect(verdicts.getByRole('listitem').filter({ hasText: label })
      .getByRole('button', { name: 'Aseprite로 열기', exact: true })).toBeVisible()
  }

  const aseprite = `${step}/n.aseprite`
  const edited = join(root, 'direction-saved.png')
  const savePixel = (color: number[]) => {
    png.data.set(color, (10 * png.width + 10) * 4)
    writeFileSync(edited, PNG.sync.write(png))
    execFileSync('aseprite', ['-b', edited, '--save-as', join(dir, aseprite)])
    return read(aseprite)
  }
  const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
  const warning = page.getByText('Aseprite에서 저장한 방향 그림이 반영되지 않았습니다.', { exact: true })
  const reflect = page.getByRole('button', { name: 'Aseprite에서 고친 것 반영', exact: true })
  await expect(confirm).toBeEnabled()
  await expect(page.getByText(/^자동 검사 \d+개 모두 통과$/)).toBeVisible()
  await expect(reflect).toBeDisabled()

  const saved = savePixel([255, 0, 0, 255])
  await expect(warning).toBeVisible()
  await expect(confirm).toBeDisabled()
  await reflect.click()
  await expect(page.getByText('다시 검사했습니다 · 안 맞음 1 · 주의 0', { exact: true })).toBeVisible()
  await expect(page.getByText(/^자동 검사 \d+개 중 안 맞음 1 · 주의 0 · 위 · 뒷모습에서 팔레트 밖 1칸$/)).toBeVisible()
  await expect(warning).toHaveCount(0)
  expect(read(aseprite)).toEqual(saved)
  expect(PNG.sync.read(read(`${step}/n.png`)).data).toEqual(png.data)
  const reflected = JSON.parse(read('status.json').toString()) as StatusFile
  expect(reflected.steps[step].inputs?.[aseprite]).toBe(digest(saved))
  await expect(confirm).toHaveCount(0)

  const corrected = savePixel(inside)
  await expect(warning).toBeVisible()
  await reflect.click()
  await expect(page.getByText('다시 검사했습니다 · 안 맞음 0 · 주의 0', { exact: true })).toBeVisible()
  await expect(page.getByText(/^자동 검사 \d+개 모두 통과$/)).toBeVisible()
  await expect(confirm).toBeEnabled()
  expect(read(aseprite)).toEqual(corrected)
})

test('reflects saved weapon poses in the current review without overwriting the editor', async () => {
  const char = 'iron_sword'
  const dir = join(root, 'game/art/make', char)
  cpSync(join(FIXTURE, '..', char), dir, { recursive: true })
  const read = (file: string) => readFileSync(join(dir, file))
  const digest = (file: string) => createHash('sha256').update(read(file)).digest('hex')
  const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data))
  const step = '06-poses'
  const editor = `${step}/${char}-poses.aseprite`
  const spec = JSON.parse(readFileSync(join(dir, 'spec.json'), 'utf8'))
  write('spec.json', { ...spec, item: { ...spec.item, madeFor: 'knight' }, criteria: { ...spec.criteria, outline: 'none' } })
  const manifest = JSON.parse(readFileSync(join(dir, 'requests/manifest.json'), 'utf8')) as ManifestFile
  manifest.steps.push({ id: step, gate: true, file: `requests/${step}.md`, outDir: step })
  write('requests/manifest.json', { ...manifest, specSha256: digest('spec.json') })
  const now = new Date().toISOString()
  const decisions = { version: 1, char, decisions: [] }
  write('decisions.json', decisions)
  const status: StatusFile = {
    version: 1, char, updatedAt: now, manifestSha256: digest('requests/manifest.json'),
    steps: Object.fromEntries(manifest.steps.map(({ id }) => [id, {
      state: id === step ? 'pending' : 'done', attempt: 1, startedAt: now, endedAt: now,
      handled: [], candidates: [], outputs: [], checks: [], message: null
    }]))
  }
  write('status.json', status)
  execFileSync('python3', ['-c', `
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw
import poses

d = Path(sys.argv[1])
folder = d / '06-poses'
(d / '04-touch').mkdir(exist_ok=True)
(folder / 'sources').mkdir(parents=True)
(folder / 'poses-ref.png').touch()
color = (160, 48, 48, 255)
icon = Image.new('RGBA', (16, 16))
ImageDraw.Draw(icon).line((3, 7, 10, 7), fill=color)
icon.save(d / '04-touch/base.png')
(d / 'item.json').write_text(json.dumps({'size': 16, 'grip': [4, 7]}))
tips = {'held': (13, 10), 'raised': (5, 1), 'swing_a': (13, 5), 'swing_b': (9, 13)}
grip = (7, 7)
bounds = {}
for pose, tip in tips.items():
    frame = Image.new('RGBA', (16, 16))
    draw = ImageDraw.Draw(frame)
    draw.line([grip, tip], fill=(16, 16, 16, 255), width=3)
    draw.line([grip, tip], fill=color)
    bounds[pose] = frame.getbbox()
    frame.resize((144, 144), Image.Resampling.NEAREST).save(folder / 'sources' / f'{pose}-v1.png')
assert poses.run(d, prepare=True) == 0
points = {}
for pose, tip in tips.items():
    with Image.open(folder / 'review' / f'{pose}.png') as frame:
        left, top, _, _ = frame.getbbox()
    dx, dy = left - bounds[pose][0], top - bounds[pose][1]
    points[pose] = {'grip': [grip[0] + dx, grip[1] + dy], 'tip': [tip[0] + dx, tip[1] + dy]}
(folder / 'poses.json').write_text(json.dumps({'poses': points}))
raise SystemExit(poses.run(d))
`, dir], { cwd: join(APP_DIR, '../tools/make') })

  const { poses: { raised: { grip: [x, y] } } } = JSON.parse(read(`${step}/poses.json`).toString())
  const edit = join(dir, 'edit-pose.lua')
  writeFileSync(edit, `
local sprite = app.open(app.params.file)
local cel = sprite.layers[1]:cel(2)
local color = app.params.bad == "true" and app.pixelColor.rgba(255, 0, 0, 255) or app.pixelColor.rgba(160, 48, 48, 255)
cel.image:drawPixel(${x} - cel.position.x, ${y} - cel.position.y, color)
sprite:saveAs(app.params.file)
`)
  const saveEdit = (bad: boolean): Buffer => {
    execFileSync('aseprite', ['-b', '--script-param', `file=${join(dir, editor)}`, '--script-param', `bad=${bad}`, '--script', edit])
    return read(editor)
  }
  const checkedPixel = (): number[] => {
    const frame = PNG.sync.read(read(`${step}/review/raised.png`))
    const offset = (y * frame.width + x) * 4
    return [...frame.data.subarray(offset, offset + 4)]
  }
  const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
  if (await back.isVisible()) await back.click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`).click()
  await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /무기 자세/ }).click()
  const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
  const reflect = page.getByRole('button', { name: 'Aseprite에서 고친 것 반영' })
  await expect(confirm).toBeEnabled()
  await expect(page.getByText('자동 검사 30개 모두 통과', { exact: true })).toBeVisible()
  await expect(reflect).toBeDisabled()
  const saved = saveEdit(true)
  const message = 'Aseprite에서 저장한 무기 자세가 반영되지 않았습니다.'
  const result = await page.evaluate(({ step, char }) => window.wb.makerConfirm('preview', char, step), { step, char } as const)
  expect(result).toMatchObject({ ok: false, problems: [{ field: step, message }] })
  await expect(page.getByText(message, { exact: true })).toBeVisible()
  await expect(confirm).toBeDisabled()
  await reflect.click()
  await expect(page.getByText('다시 검사했습니다 · 안 맞음 1 · 주의 0')).toBeVisible()
  await expect(page.getByText('자동 검사 30개 중 안 맞음 1 · 주의 0 · 치켜들기에서 팔레트 밖 1칸', { exact: true })).toBeVisible()
  await expect(reflect).toBeDisabled()
  await expect(confirm).toHaveCount(0)
  expect(checkedPixel()).toEqual([255, 0, 0, 255])
  expect(read(editor)).toEqual(saved)
  expect(JSON.parse(read(`${step}/export.json`).toString())).toEqual({ version: 1, asepriteSha256: digest(editor) })
  expect(JSON.parse(read('status.json').toString()).steps[step]).toMatchObject({ attempt: 1, state: 'needs_review' })

  const corrected = saveEdit(false)
  await expect(reflect).toBeEnabled()
  await reflect.click()
  await expect(page.getByText('다시 검사했습니다 · 안 맞음 0 · 주의 0')).toBeVisible()
  await expect(page.getByText('자동 검사 30개 모두 통과', { exact: true })).toBeVisible()
  await expect(confirm).toBeEnabled()
  expect(checkedPixel()).toEqual([160, 48, 48, 255])
  expect(read(editor)).toEqual(corrected)
  expect(JSON.parse(read('decisions.json').toString())).toEqual(decisions)
})

test('opens and reflects a direction that failed its first check', async () => {
  const char = 'direction_failed'
  const dir = join(root, 'game/art/make', char)
  cpSync(FIXTURE, dir, { recursive: true })
  const read = (file: string) => readFileSync(join(dir, file))
  const digest = (file: string) => createHash('sha256').update(read(file)).digest('hex')
  const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data))
  const step = '07-directions'
  const spec = JSON.parse(read('spec.json').toString()) as CharacterSpecFile
  write('spec.json', { ...spec, char, view: 'side', parts: false, directions: { set: 'top-down' } })
  const manifest = JSON.parse(read('requests/manifest.json').toString()) as ManifestFile
  manifest.steps = manifest.steps.filter(record => record.id !== '05-joints' && record.id !== '06-parts')
  manifest.steps.push({ id: step, gate: true, file: `requests/${step}.md`, outDir: step })
  write('requests/manifest.json', { ...manifest, char, specSha256: digest('spec.json') })
  const status = JSON.parse(read('status.gate1.json').toString()) as StatusFile
  delete status.steps['05-joints']
  delete status.steps['06-parts']
  for (const record of Object.values(status.steps)) record.state = 'done'
  status.steps[step] = { ...status.steps['04-touch'], state: 'pending', attempt: 0, checks: [], outputs: [] }
  write('status.json', { ...status, char, manifestSha256: digest('requests/manifest.json'), updatedAt: new Date().toISOString() })
  write('decisions.json', { version: 1, char, decisions: [] })
  write('requests/directions.json', {
    s: { label: '아래 · 앞모습', facing: 'south', weaponSide: 'screen left', prompt: 'Draw this character.' },
    n: { label: '위 · 뒷모습', facing: 'north', weaponSide: 'screen right', prompt: 'Draw this character.' }
  })
  const png = new PNG({ width: 24, height: 24 })
  for (let y = 5; y < 20; y++) for (let x = 7; x < 17; x++) {
    const border = x === 7 || x === 16 || y === 5 || y === 19
    png.data.set(border ? [22, 19, 10, 255] : [232, 203, 135, 255], (y * png.width + x) * 4)
  }
  const basis = PNG.sync.write(png)
  mkdirSync(join(dir, '04-touch'), { recursive: true })
  const base = join(dir, '04-touch/base.png')
  writeFileSync(base, basis)
  mkdirSync(join(dir, step, 'patches/n'), { recursive: true })
  write(`${step}/patches/n/patches.json`, {
    patches: [{ x: 10, y: 10, before: '#e8cb87', after: '#ff0000' }]
  })
  const cli = join(APP_DIR, '../tools/make/directions.py')
  for (const id of ['s', 'n']) writeFileSync(join(dir, step, `ref-${id}.png`), basis)
  execFileSync('python3', [cli, dir, 's', '--from', base])
  expect(spawnSync('python3', [cli, dir, 'n', '--from', base]).status).toBe(1)

  const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
  if (await back.isVisible()) await back.click()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`).click()
  await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /방향 그림/ }).click()
  const north = page.getByRole('list', { name: '방향별 검사' })
    .getByRole('listitem').filter({ hasText: '위 · 뒷모습' })
  await expect(north.getByText('안 맞음', { exact: true })).toBeVisible()
  await expect(north.getByText('팔레트 밖 1칸 · 다른 모델 검사 안 함', { exact: true })).toBeVisible()
  await expect(north.getByRole('button', { name: 'Aseprite로 열기', exact: true })).toBeVisible()
  const confirm = page.getByRole('button', { name: '확정하고 게임에 넣기', exact: true })
  await expect(confirm).toHaveCount(0)

  execFileSync('aseprite', ['-b', base, '--save-as', join(dir, step, 'n.aseprite')])
  await expect(page.getByText('Aseprite에서 저장한 방향 그림이 반영되지 않았습니다.', { exact: true })).toBeVisible()
  await expect(confirm).toHaveCount(0)
  await page.getByRole('button', { name: 'Aseprite에서 고친 것 반영', exact: true }).click()
  await expect(page.getByText('다시 검사했습니다 · 안 맞음 0 · 주의 0', { exact: true })).toBeVisible()
  await expect(page.getByText(/^자동 검사 \d+개 모두 통과$/)).toBeVisible()
  await expect(north.getByText('안 맞음', { exact: true })).toHaveCount(0)
  await expect(confirm).toBeEnabled()
})

for (const scenario of ['manual', 'auto', 'reason'] as const) {
  const autoContinue = scenario === 'auto'
  const checkReason = scenario === 'reason'
  const title = checkReason ? 'saves the reason entered when picking a visually excluded design'
    : `picks a visually excluded design in place with auto continue ${autoContinue ? 'on' : 'off'}`
  test(title, async () => {
    test.fixme(checkReason, 'W34-1. The app drops the entered reason and Python checks the stored reason against the exclusion reason.')
    const char = `excluded_${scenario}`
    const dir = join(root, 'game/art/make', char)
    const choice = '01-design/design-v3.main.png'
    const reason = '망토가 팔을 가립니다.'
    const cli = join(root, `claude-${char}`)
    const started = `${cli}.started`
    writeFileSync(cli, '#!/bin/sh\nprintf started > "$0.started"\n', { mode: 0o755 })
    cpSync(FIXTURE, dir, { recursive: true })
    const read = (file: string) => readFileSync(join(dir, file))
    const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
    const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data))
    const spec = JSON.parse(read('spec.json').toString()) as CharacterSpecFile
    write('spec.json', { ...spec, char })
    const manifest = JSON.parse(read('requests/manifest.json').toString()) as ManifestFile
    write('requests/manifest.json', { ...manifest, char, specSha256: digest(read('spec.json')) })
    write('decisions.json', { version: 1, char, decisions: [] })
    mkdirSync(join(dir, '01-design'), { recursive: true })
    const png = new PNG({ width: 48, height: 44 })
    png.data.fill(255)
    writeFileSync(join(dir, choice), PNG.sync.write(png))
    write('01-design/design-v3.main.preview.json', {
      version: 1, ok: true, fits: true, height: 44, targetHeight: 44, block: [4, 4], problems: [],
      clusters: { isolated: 0.083, mean: 8, warning: true },
    })
    write('01-design/checks.json', [{ id: 'visualExclusion', candidate: choice, detail: reason, ok: false }])
    const status = JSON.parse(read('status.01-pick.json').toString()) as StatusFile
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'failed', candidates: [], message: '디자인 후보가 없습니다.' }
    write('status.json', { ...status, char, manifestSha256: digest(read('requests/manifest.json')), updatedAt: new Date().toISOString() })

    await page.evaluate(settings => window.wb.saveAgentSettings(settings), { ...MANUAL_AGENTS, claudePath: cli, autoContinue })
    try {
      const back = page.getByRole('button', { name: '에셋', exact: true }).and(page.locator('.screen-back'))
      if (await back.isVisible()) await back.click()
      await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${char}"]`).click()
      const image = page.getByRole('img', { name: '후보 1', exact: true })
      const card = page.locator('.mk-candidate').filter({ has: image })
      const stage = card.locator('.mk-img-stage')
      const pick = card.getByRole('button', { name: '이대로 쓰기', exact: true })
      await expect(card.getByText('그림 판단 제외', { exact: true })).toBeVisible()
      await expect(card.getByText(reason, { exact: true })).toBeVisible()
      await page.getByRole('button', { name: '후보 검사 자세히' }).click()
      const checks = page.getByRole('dialog', { name: '후보 검사 자세히' })
      await expect(checks).toContainText('외톨이 칸이 8%를 넘으면 주의가 뜹니다.')
      await checks.getByRole('button', { name: '닫기' }).click()
      await expect(pick).toBeEnabled()
      await pick.scrollIntoViewIfNeeded()
      const cardBox = await card.boundingBox()
      const stageBox = await stage.boundingBox()
      expect(cardBox).not.toBeNull()
      expect(stageBox).not.toBeNull()

      await pick.click()
      const dialog = page.getByRole('dialog', { name: '후보 1 선택 확인' })
      await expect(dialog).toBeVisible()
      await expect(dialog).toContainText(`${reason} 부위를 나눌 때 손질이 필요할 수 있습니다.`)
      const decisions = () => (JSON.parse(read('decisions.json').toString()) as DecisionsFile).decisions
      expect(decisions()).toEqual([])
      const useCandidate = dialog.getByRole('button', { name: '이대로 쓰기', exact: true })
      await expect(useCandidate).toBeDisabled()
      const userReason = '이 후보가 참고 그림의 자세와 가장 가깝습니다.'
      await dialog.getByRole('textbox', { name: '이 그림을 고르는 이유' }).fill(userReason)
      await useCandidate.click()
      await expect(card.getByText('고름', { exact: true })).toBeVisible()
      await expect(pick).toHaveCount(0)
      expect(decisions()).toMatchObject([{ step: '01-design', kind: 'pick', choice, fromRejected: true }])
      if (checkReason) {
        expect(decisions()).toMatchObject([{ reason: userReason }])
        return
      }
      expect(await stage.boundingBox()).toEqual(stageBox)
      expect(await card.boundingBox()).toEqual(cardBox)

      const target = { kind: 'make', gameId: 'preview', char } as const
      if (!autoContinue) {
        expect(await page.evaluate(t => window.wb.agentRunGet(t), target)).toBeNull()
        const queued = await page.evaluate(t => window.wb.agentRunEnqueue(t.gameId, [t]), target)
        expect(queued).toMatchObject({ ok: true, accepted: 1 })
      }
      await expect.poll(() => existsSync(started)).toBe(true)
    } finally {
      await page.evaluate(settings => window.wb.saveAgentSettings(settings), MANUAL_AGENTS)
    }
  })
}
