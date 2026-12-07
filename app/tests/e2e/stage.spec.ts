// Asset tab stage layout at the default 1440×960 window: every 배율 option keeps the canvas inside the stage
// and clear of the overlays (the captions and 실제 크기), using each asset's own manifest.
// No Godot needed: fixtures live in temporary game folders.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { StatusFile } from '../../src/shared/maker/files'
import type { AppConfig, AssetManifest } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const EXAMPLES = join(APP_DIR, '..', 'examples')
const SHOTS = join(
  process.env.WB_SHOTS ?? '/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/8e88a918-dc5a-4d56-aa67-35f6e2036849/scratchpad/shots',
  'stage-fix'
)

test.describe.configure({ mode: 'serial' })

let root = ''
let app: ElectronApplication
let page: Page

interface Box {
  x: number
  y: number
  width: number
  height: number
}

async function box(locator: Locator): Promise<Box> {
  const b = await locator.boundingBox()
  expect(b).not.toBeNull()
  return b as Box
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** Clicks every 배율 option and checks the stage canvas against the stage and its overlays. Returns the labels. */
async function checkScales(gameId: string, frameWidth: number, frameHeight = frameWidth): Promise<string[]> {
  // 2차 V1: the stage is the 그림 작업 공간's picture row; 배율 is in its 보기 줄.
  const player = page.getByRole('main', { name: '그림 작업 공간' })
  const stage = player.locator('.as-stage')
  const canvas = player.getByRole('img', { name: /번 프레임/ })
  const overlays = [...await stage.locator('figcaption').all(), stage.locator('.as-actual canvas')]
  const buttons = player.getByRole('group', { name: '배율' }).getByRole('button')
  const labels = await buttons.allTextContents()
  expect(labels.length).toBeGreaterThan(0)

  for (const label of labels) {
    const button = buttons.filter({ hasText: label })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    const scale = Number.parseInt(label, 10)
    const c = await box(canvas)
    expect(c.width).toBe((frameWidth + 2) * scale)
    expect(c.height).toBe((frameHeight + 2) * scale)

    const s = await box(stage)
    expect(c.x, `${label}: canvas left inside stage`).toBeGreaterThanOrEqual(s.x)
    expect(c.y, `${label}: canvas top inside stage`).toBeGreaterThanOrEqual(s.y)
    expect(c.x + c.width, `${label}: canvas right inside stage`).toBeLessThanOrEqual(s.x + s.width)
    expect(c.y + c.height, `${label}: canvas bottom inside stage`).toBeLessThanOrEqual(s.y + s.height)
    for (const overlay of overlays) {
      expect(intersects(c, await box(overlay)), `${label}: ${await overlay.getAttribute('class')} clear of canvas`).toBe(false)
    }
    await page.screenshot({ path: join(SHOTS, `${gameId}-${scale}x.png`) })
  }
  return labels
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-stage-'))
  const games: AppConfig['games'] = []
  for (const [id, name] of [
    ['sprite-lab', 'Sprite Lab'],
    ['pixel-knights', 'Pixel Knights']
  ] as const) {
    const src = join(EXAMPLES, id)
    const path = join(root, id)
    cpSync(src, path, { recursive: true, filter: (p) => !p.startsWith(join(src, '.godot')) })
    games.push({ id, path, name, godotPath: null })
  }

  // slime_lava is checked against its own make's palette when that request is there (asset-layout.md); without it,
  // the game palette is its baseline, so the palette test below has colors outside the baseline to highlight.
  rmSync(join(root, 'sprite-lab/art/make/slime_lava'), { recursive: true, force: true })

  const dir = join(root, 'sprite-lab/assets/characters/rectangular')
  mkdirSync(dir)
  const image = new PNG({ width: 192, height: 84 })
  for (let y = 0; y < 84; y++) {
    for (let x = 0; x < 192; x++) image.data.set(x < 96 ? [200, 30, 40, 255] : [30, 40, 200, 255], (y * 192 + x) * 4)
  }
  writeFileSync(join(dir, 'idle.png'), PNG.sync.write(image))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, motions: { idle: { frameWidth: 96, frameHeight: 84, frameCount: 2 } } }))
  // V1 review P2-9, P2-10 (re-review P2-4): motions of 10, 9 and 8 frames, one of 3 with notes on what each frame does
  // and one of 4 without.
  const paced = join(root, 'sprite-lab/assets/characters/paced')
  mkdirSync(paced)
  for (const [motion, frames] of [['run', 10], ['hop', 9], ['eight', 8], ['jab', 3], ['step', 4]] as const) {
    const sheet = new PNG({ width: 32 * frames, height: 32 })
    for (let i = 0; i < frames; i++) for (let y = 8; y < 24; y++) for (let x = 8 + i; x < 20 + i; x++) sheet.data.set([200, 180, 60, 255], (y * sheet.width + i * 32 + x) * 4)
    writeFileSync(join(paced, `${motion}.png`), PNG.sync.write(sheet))
  }
  writeFileSync(join(paced, 'asset.json'), JSON.stringify({ version: 1, motions: {
    run: { frameWidth: 32, frameHeight: 32, frameCount: 10, durations: [60, 80, 100, 60, 80, 100, 60, 80, 100, 120] },
    jab: { frameWidth: 32, frameHeight: 32, frameCount: 3, frameIntents: [{ intent: '준비', next: '뻗음' }, { intent: '뻗음', next: '돌아옴' }, { intent: '돌아옴', next: '준비' }] },
    step: { frameWidth: 32, frameHeight: 32, frameCount: 4 },
    hop: { frameWidth: 32, frameHeight: 32, frameCount: 9 },
    eight: { frameWidth: 32, frameHeight: 32, frameCount: 8 }
  } }))
  const unknown = join(root, 'sprite-lab/assets/characters/unknown')
  mkdirSync(unknown)
  writeFileSync(join(unknown, 'idle.png'), PNG.sync.write(new PNG({ width: 96, height: 84 })))

  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games, godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'sprite-lab', tab: 'assets', item: 'knight' } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  mkdirSync(SHOTS, { recursive: true })

  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RENDERER_URL') env[k] = v
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('sprite-lab frames: every 배율 fits the stage, overlays stay off the sprite', async () => {
  const manifest = JSON.parse(readFileSync(join(root, 'sprite-lab/assets/characters/knight/asset.json'), 'utf8')) as AssetManifest
  await expect(page.getByRole('heading', { name: 'knight' })).toBeVisible()
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^attack/ }).click()
  await checkScales('sprite-lab', manifest.motions.attack.frameWidth!, manifest.motions.attack.frameHeight!)
})

test('32px frames keep 4배 / 6배 / 8배, all clear of the overlays', async () => {
  const game = page.getByRole('combobox', { name: '게임', exact: true })
  await game.press('ArrowDown')
  await game.pressSequentially('pi')
  const target = page.getByRole('option', { name: /^Pixel Knights/ })
  await expect(game).toHaveAttribute('aria-activedescendant', (await target.getAttribute('id'))!)
  await game.press('Escape')
  await expect(game).toBeFocused()
  await expect(game).toHaveValue(/^Sprite Lab/)
  await game.press('ArrowDown')
  await game.press('ArrowDown')
  await game.press('Enter')
  await expect(game).toHaveValue(/^Pixel Knights/)
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:knight"]').click()
  await expect(page.getByText(/· 32×32 · /)).toBeVisible()
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^attack/ }).click()
  expect(await checkScales('pixel-knights', 32)).toEqual(['4배', '6배', '8배'])
})

test('the same game displays a rectangular asset using its own frame layout and pixels', async () => {
  await page.getByRole('combobox', { name: '게임', exact: true }).click()
  await page.getByRole('option', { name: /^Sprite Lab/ }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:rectangular"]').click()
  await expect(page.getByText(/· 96×84 · /)).toBeVisible()
  await expect(page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^idle/ })).toContainText('2프레임')
  const player = page.getByRole('main', { name: '그림 작업 공간' })
  const playback = player.getByRole('button', { name: '재생', exact: true })
  if (await playback.getAttribute('aria-pressed') === 'true') await playback.click()
  await checkScales('rectangular', 96, 84)
  const canvas = player.getByRole('img', { name: /번 프레임/ })
  const first = player.getByRole('button', { name: /^프레임 1(?:,|$)/ })
  const second = player.getByRole('button', { name: /^프레임 2(?:,|$)/ })
  const pixel = () => canvas.evaluate((el: HTMLCanvasElement) => {
    const rgba = el.getContext('2d')!.getImageData(Math.floor(el.width / 2), Math.floor(el.height / 2), 1, 1).data
    return Array.from(rgba)
  })
  await first.click()
  await expect.poll(pixel).toEqual([200, 30, 40, 255])
  await second.click()
  await expect.poll(pixel).toEqual([30, 40, 200, 255])
})

test('missing metadata preserves the whole image and game settings have no shared frame controls', async () => {
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:unknown"]').click()
  await expect(page.getByText(/· 96×84 · /)).toBeVisible()
  await expect(page.getByText('프레임 정보 없음 · 원본 전체 표시', { exact: false })).toBeVisible()
  await expect(page.getByRole('region', { name: '자동 검사' }).getByText('기준 없음', { exact: true })).toHaveCount(2)
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  const dialog = page.getByRole('dialog')
  // 2차 V4 (Settings.dc.html): the sentence is behind the window's own "?".
  await dialog.getByRole('button', { name: '설정 도움말', exact: true }).click()
  await expect(dialog.getByText('프레임 크기와 개수는 에셋마다 따로 관리합니다.', { exact: false })).toBeVisible()
  await dialog.getByRole('group', { name: '설정 탭' }).getByRole('button', { name: '게임', exact: true }).click()
  await dialog.locator('details').filter({ hasText: '게임 폴더' }).getByText('자세히', { exact: true }).click()
  await expect(dialog.getByRole('spinbutton')).toHaveCount(1)
  await expect(dialog.getByRole('spinbutton')).toHaveAccessibleName('한 칸 크기 (px)')
  await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()
})

test('palette colors share one compact layout and keep pixel highlighting inside and outside the baseline', async () => {
  let colorSize: { width: number; height: number } | null = null
  // The heading shows asset.json's displayName when there is one.
  for (const [name, title] of [['knight', 'knight'], ['slime_lava', '용암 슬라임']] as const) {
    await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).click()
    await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${name}"]`).click()
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    const palette = page.getByRole('region', { name: '팔레트', exact: true })
    const colors = palette.locator('.swatches').getByRole('button')
    expect(await colors.count()).toBeGreaterThan(0)
    for (const color of await colors.all()) {
      const { width, height } = await box(color)
      colorSize ??= { width, height }
      expect({ width, height }).toEqual(colorSize)
    }
    const color = colors.first()
    const hex = await color.getAttribute('aria-label')
    expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    await color.click()
    await expect(color).toHaveAttribute('aria-pressed', 'true')
    await expect(palette.locator('[aria-live="polite"]')).toContainText(`${hex} ·`)
    await expect(page.getByRole('main', { name: '그림 작업 공간' }).getByRole('img', { name: /번 프레임/ }))
      .toHaveAccessibleName(new RegExp(`색 ${hex} 픽셀에 테두리 표시`))
    if (name === 'slime_lava') {
      await expect(color).toHaveAccessibleDescription(/팔레트 밖/)
      // Every motion of slime_lava uses 10 colours, none of them in the 24-colour game palette.
      await expect(palette).toContainText('점선 = 팔레트 밖 10')
      // The check names its baseline (scan.ts): 게임 팔레트 here, 제작 팔레트 for a make's own palette.
      await expect(page.getByRole('region', { name: '자동 검사' }).getByRole('button', { name: /^게임 팔레트/ }))
        .toHaveAttribute('aria-pressed', 'true')
    }
    await page.screenshot({ path: join(SHOTS, `${name}-palette.png`) })
    await color.click()
    await expect(color).toHaveAttribute('aria-pressed', 'false')
    // The colour line keeps its place and is empty again (its sentence is in "?", 2차 V1).
    await expect(palette.locator('[aria-live="polite"]')).toHaveText('')
  }
})

test('the baseline palette is visible beside used colors and follows edits in game settings', async () => {
  const palette = page.getByRole('region', { name: '팔레트', exact: true })
  await palette.locator('summary').filter({ hasText: '게임 팔레트' }).filter({ hasText: '24색' }).click()
  const reference = palette.getByRole('list', { name: '게임 팔레트 색상' })
  await expect(reference.getByRole('listitem')).toHaveCount(24)
  await expect(reference.locator('code').first()).toHaveText('#14121a')
  await expect(reference.locator('code').last()).toHaveText('#2a5a7a')
  await expect(reference.locator('.palette-color').first()).toHaveCSS('background-color', 'rgb(20, 18, 26)')
  const panelBox = await box(palette)
  for (const color of await reference.getByRole('listitem').all()) {
    const colorBox = await box(color)
    expect(colorBox.x + colorBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width)
  }
  await page.screenshot({ path: join(SHOTS, 'baseline-palette.png') })

  await palette.getByRole('button', { name: '게임 팔레트 설정' }).click()
  const dialog = page.getByRole('dialog')
  // 2차 V4 (Settings.dc.html): 게임 팔레트 설정 opens the window on its 게임 팔레트 tab.
  await expect(dialog.getByRole('group', { name: '설정 탭' }).getByRole('button', { name: '게임 팔레트', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const settingsPalette = dialog.getByRole('region', { name: '게임 팔레트' })
  const colors = settingsPalette.getByRole('list', { name: '게임 팔레트 색상' })
  const path = settingsPalette.getByRole('textbox', { name: '게임 팔레트 파일', exact: true })
  await expect(colors.getByRole('listitem')).toHaveCount(24)
  await expect(colors.locator('code').first()).toHaveText('#14121a')
  await page.screenshot({ path: join(SHOTS, 'settings-palette.png') })

  await path.fill('palettes/missing.gpl')
  await expect(settingsPalette).toContainText('파일을 찾을 수 없음')
  await expect(colors).toHaveCount(0)
  await path.fill('')
  await expect(settingsPalette).toContainText('게임 팔레트를 정하지 않았습니다.')
  await expect(colors).toHaveCount(0)
  await path.fill('palettes/sprite-lab.gpl')
  await expect(colors.getByRole('listitem')).toHaveCount(24)
  await dialog.getByRole('button', { name: '닫기', exact: true }).last().click()
  await expect(palette.locator('summary').filter({ hasText: '게임 팔레트' }).filter({ hasText: '24색' })).toBeVisible()
})

test('10 frames: the time band keeps a piece over each cell; notes or none keep one stage height', async () => {
  await page.getByRole('region', { name: '게임에 넣은 에셋' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:paced"]').click()
  const motions = page.getByRole('navigation', { name: '동작' })
  const stage = page.getByRole('main', { name: '그림 작업 공간' }).locator('.as-stage')
  // V1 review P2-9: past 8 frames the row scrolls sideways by itself and the band's pieces are as wide as the cells.
  await motions.getByRole('button', { name: /^run/ }).click()
  const strip = page.locator('.as-strip')
  await expect(strip).toHaveAttribute('data-many', 'true')
  const pieces = await strip.locator('.as-strip-band span').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width))
  const cells = await strip.getByRole('group', { name: '프레임' }).getByRole('button').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width))
  expect(pieces).toHaveLength(10)
  expect(cells).toHaveLength(10)
  for (const [i, width] of pieces.entries()) {
    expect(width).toBeGreaterThan(0)
    expect(Math.abs(width - cells[i])).toBeLessThan(1)
  }
  expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  // V1 review P2-10: a motion with notes and one without keep one stage height.
  await motions.getByRole('button', { name: /^jab/ }).click()
  await expect(page.locator('.read-bar')).toContainText('준비')
  const withNotes = (await box(stage)).height
  await motions.getByRole('button', { name: /^step/ }).click()
  await expect(page.locator('.read-bar')).not.toContainText('→')
  expect((await box(stage)).height).toBe(withNotes)
  await motions.getByRole('button', { name: /^run/ }).click()
  expect((await box(stage)).height).toBe(withNotes)
})

// V1 re-review P2-4: the frame row is as high with 8 frames as with 9, whether the 9 fit (1920) or scroll (1440, 1100).
test('8 and 9 frames keep one stage height at 1100, 1440 and 1920; Space on a frame cell plays', async () => {
  const motions = page.getByRole('navigation', { name: '동작' })
  const stage = page.getByRole('main', { name: '그림 작업 공간' }).locator('.as-stage')
  const strip = page.locator('.as-strip')
  for (const width of [1920, 1440, 1100]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setBounds({ width: w, height: 960 }), width)
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
    await motions.getByRole('button', { name: /^eight/ }).click()
    await expect(strip).not.toHaveAttribute('data-many', 'true')
    const eight = (await box(stage)).height
    await motions.getByRole('button', { name: /^hop/ }).click()
    await expect(strip).toHaveAttribute('data-many', 'true')
    const fits = await strip.evaluate((el) => el.scrollWidth <= el.clientWidth)
    if (width === 1920) expect(fits).toBe(true)
    expect((await box(stage)).height, `${width}: 9 frames${fits ? ' that fit' : ''}`).toBe(eight)
  }
  // 2차 V1 decision: a frame cell is part of the player; Space there plays and pauses instead of pressing it again.
  await motions.getByRole('button', { name: /^eight/ }).click()
  const play = page.locator('.read-bar').getByRole('button', { name: '재생', exact: true })
  await page.getByRole('main', { name: '그림 작업 공간' }).getByRole('group', { name: '프레임' }).getByRole('button', { name: /^프레임 3,/ }).click()
  await expect(play).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Space')
  await expect(play).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Space')
  await expect(play).toHaveAttribute('aria-pressed', 'false')
})

test('04 shares a pixel grid across the wipe and centres only warnings with valid cells', async ({}, testInfo) => {
  const dir = join(root, 'sprite-lab/art/make/mouse')
  const record = join(dir, 'status.json')
  const status = JSON.parse(readFileSync(record, 'utf8')) as StatusFile
  const base = PNG.sync.read(readFileSync(join(dir, '04-touch/base.png')))
  const conversion = PNG.sync.read(readFileSync(join(dir, '02-pixel/pixel.png')))
  // Simulate an older job with a differently sized canvas; its (0, 0) and pixel pitch are still shared.
  const wider = new PNG({ width: base.width + 5, height: base.height + 1 })
  PNG.bitblt(base, wider, 0, 0, base.width, base.height, 0, 0)
  writeFileSync(join(dir, '04-touch/base.png'), PNG.sync.write(wider))
  writeFileSync(join(dir, '04-touch/patches.json'), JSON.stringify({ patches: [{ x: 27, y: 13, reason: '외곽선' }] }))
  status.steps['04-touch'].checks = [
    { id: 'outlineClumps', ok: false, severity: 'warning', detail: '2×2 외곽선 덩어리 1곳 (cells = 덩어리 왼쪽 위 칸)', cells: [[27, 13], [-2, 5], [wider.width - 1, 0]] },
    { id: 'strayPixels', ok: false, severity: 'warning', detail: '둘레 8칸과 색이 다른 칸 59개',
      cells: Array.from({ length: 40 }, (_, i) => [5 + i % 10, 9 + Math.floor(i / 10)]) },
    { id: 'nearColours', ok: false, severity: 'warning', detail: '비슷한 색 #545454·#555555 (차이 1)', cellCount: 72,
      cells: Array.from({ length: 40 }, (_, i) => [10 + i % 10, 14 + Math.floor(i / 10)]) },
    { id: 'outlineMix', ok: false, severity: 'warning', detail: '그림 전체 검사' },
    { id: 'clusters', ok: false, severity: 'warning', detail: '색 덩어리 검사' }
  ]
  status.updatedAt = new Date().toISOString()
  writeFileSync(record, JSON.stringify(status))

  await app.evaluate(({ BrowserWindow, ipcMain }) => {
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 960 })
    type Handler = (...args: unknown[]) => unknown
    const channel = 'wb:maker-image'
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const original = handlers.get(channel)
    if (!original) throw new Error(`No handler for ${channel}`)
    const state = globalThis as typeof globalThis & { releasePixelBase: () => void }
    const pending = new Promise<void>((resolve) => { state.releasePixelBase = resolve })
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (event, game: string, char: string, file: string) => {
      if (char === 'mouse' && file === '04-touch/base.png') await pending
      return original(event, game, char, file)
    })
  })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="make:mouse"]').click()
  await page.getByRole('list', { name: '제작 단계' }).getByRole('button', { name: /^\d+ 픽셀 그림(?: ·|$)/ }).click()
  const compare = page.getByRole('group', { name: '픽셀 그림 보기', exact: true })
  const stage = compare.locator('.mk-split-stage')
  const divider = compare.getByRole('slider', { name: '비교 분할선' })
  const before = compare.getByRole('img', { name: '변환 결과', exact: true })
  // The stage's picture, not the small 1x preview in its corner.
  const after = compare.locator('.mk-split-layer').getByRole('img', { name: '손질한 픽셀 그림', exact: true })
  const warnings = page.getByRole('region', { name: '자동 검사 주의' })
  const locatedWarning = warnings.getByRole('listitem').filter({ hasText: '2×2 외곽선 뭉침 1곳' })
  await expect(compare).toHaveAttribute('aria-busy', 'true')
  await expect(stage).toBeVisible()
  const notes = page.getByRole('region', { name: '손질 확인' })
  await notes.getByText('상세 보기', { exact: true }).click()
  const openingStage = await box(stage)
  await expect(locatedWarning).toBeVisible()
  await expect(locatedWarning.getByText('그림 위치 없음')).toHaveCount(0)
  await expect(locatedWarning.getByRole('button')).toHaveCount(0)
  const openingWarning = await box(locatedWarning)
  await app.evaluate(() => (globalThis as typeof globalThis & { releasePixelBase: () => void }).releasePixelBase())
  await expect(locatedWarning.getByRole('button', { name: '외곽선 뭉침 위치 보기' })).toBeVisible()
  await expect(after).toBeVisible()
  expect(await box(stage)).toEqual(openingStage)
  expect(await box(locatedWarning)).toEqual(openingWarning)
  // The comparison stays off until it is asked for (2026-12-05).
  await expect(divider).toHaveCount(0)
  const pixelPair = compare.getByRole('button', { name: '변환 결과와 비교', exact: true })
  await pixelPair.click()
  await expect(divider).toBeVisible()
  const geometry = async () => {
    const left = await box(before)
    const right = await box(after)
    const scale = right.width / wider.width
    expect(scale).toBe(Math.round(scale))
    expect([left.x, left.y, left.width / conversion.width, left.height / conversion.height]).toEqual([right.x, right.y, scale, scale])
    return right
  }
  const initial = await geometry()
  const area = await box(stage)
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.25, area.y + area.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(divider).toHaveAttribute('aria-valuenow', '25')
  expect(await geometry()).toEqual(initial)
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 3)
  await page.mouse.wheel(0, -120)
  await expect.poll(async () => (await box(after)).width).toBe(initial.width + wider.width)
  const zoomed = await geometry()
  await page.mouse.down()
  await page.mouse.move(area.x + area.width / 2 + 20, area.y + area.height / 3 + 20, { steps: 3 })
  await page.mouse.up()
  const panned = await geometry()
  expect([panned.x - zoomed.x, panned.y - zoomed.y]).toEqual([20, 20])
  await divider.press('ArrowRight')
  await expect(divider).toHaveAttribute('aria-valuenow', '27')
  const actual = compare.getByRole('button', { name: '실제 크기 (1배)', exact: true })
  const handle = divider.locator('span')
  await actual.click()
  const actualImage = await geometry()
  expect(actualImage.width).toBe(wider.width)
  const actualHandle = await box(handle)
  expect(actualHandle.y).toBeGreaterThan(actualImage.y + actualImage.height)
  expect(area.y + area.height - actualHandle.y - actualHandle.height).toBeLessThanOrEqual(10)
  await actual.click()
  expect((await geometry()).width).toBe(initial.width)
  const fitHandle = await box(handle)
  expect(Math.abs(fitHandle.y + fitHandle.height / 2 - area.y - area.height / 2)).toBeLessThanOrEqual(1)
  const alternate = compare.getByRole('button', { name: '고른 디자인과 비교' })
  const beforePairChange = await box(after)
  await alternate.click()
  await expect(compare.getByRole('img', { name: '고른 디자인', exact: true })).toBeVisible()
  expect(await box(after)).toEqual(beforePairChange)
  await alternate.click()
  await page.getByRole('button', { name: '밝은 바탕' }).click()
  await expect(stage).toHaveAttribute('data-backdrop', 'light')

  await expect(warnings.getByText('그림 위치 없음')).toHaveCount(2)
  await expect(warnings.getByText('59개 중 40칸 표시', { exact: true })).toBeVisible()
  await expect(warnings.getByText('72개 중 40칸 표시', { exact: true })).toBeVisible()
  await expect(warnings.getByText('비슷한 색 #545454·#555555 (차이 1)', { exact: true })).toBeVisible()
  await expect(warnings.getByText(/cells\s*=/)).toHaveCount(0)
  await expect(warnings.getByRole('button')).toHaveCount(3)
  await warnings.getByRole('button', { name: '외곽선 뭉침 위치 보기' }).click()
  const marks = compare.getByRole('img', { name: '경고 위치' }).locator('.stage-mark')
  await expect(marks).toHaveCount(1)
  await expect(marks.first()).toHaveCSS('border-top-color', 'rgb(68, 38, 111)')
  await page.getByRole('button', { name: '어두운 바탕' }).click()
  await expect(marks.first()).toHaveCSS('border-top-color', 'rgb(255, 255, 255)')
  await page.getByRole('button', { name: '밝은 바탕' }).click()
  const highlight = await box(marks.first())
  const centred = await box(stage)
  const aligned = await box(after)
  const scale = aligned.width / wider.width
  const coordinates = await marks.first().evaluate((mark) => ['left', 'top', 'width', 'height'].map((name) => parseFloat((mark as HTMLElement).style.getPropertyValue(name))))
  expect(coordinates).toEqual([aligned.x - centred.x + 27 * scale, aligned.y - centred.y + 13 * scale, 2 * scale, 2 * scale])
  expect(Math.abs(highlight.x + highlight.width / 2 - centred.x - centred.width / 2)).toBeLessThanOrEqual(1)
  expect(Math.abs(highlight.y + highlight.height / 2 - centred.y - centred.height / 2)).toBeLessThanOrEqual(1)
  const strayWarning = warnings.getByRole('button', { name: '외톨이 칸 위치 보기' })
  await strayWarning.click()
  await expect(strayWarning).toHaveAttribute('aria-pressed', 'true')
  await expect(marks).toHaveCount(40)
  await expect(marks.first()).toHaveCSS('width', `${scale}px`)
  const paint = notes.getByRole('button', { name: '고친 칸 보기' })
  const stageHeight = (await box(stage)).height
  await paint.click()
  await expect(marks).toHaveCount(0)
  const overlay = compare.getByRole('img', { name: '고친 칸 표시' })
  expect(await box(overlay)).toEqual(await box(after))
  expect((await box(stage)).height).toBe(stageHeight)
  await paint.click()
  await expect(marks).toHaveCount(40)
  expect((await box(stage)).height).toBe(stageHeight)
  await warnings.scrollIntoViewIfNeeded()
  await expect(stage).toBeInViewport({ ratio: 1 })
  await expect(warnings).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('pixel-touch-warning.png') })
  await strayWarning.click()
  await expect(strayWarning).toHaveAttribute('aria-pressed', 'false')
  await expect(marks).toHaveCount(0)
})
