import { legacyStaticSpec } from '../fixtures/maker'
import { _electron as electron, expect, test, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { tileEntries, type TilesetSettings } from '../../src/shared/maker/tileset'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'
import { setGamePalette } from '../fixtures/rooms'
import { newMapRoom } from '../fixtures/game-map'

const APP_DIR = join(__dirname, '..', '..')
const TERRAIN_LABEL = '아주 어두운 갱도 배경'
const TERRAIN_DESCRIPTION = TERRAIN_LABEL + ': 검정(#0b0a0c) 위주, 희미한 불씨 주황 점 몇 개'

function addMineTileset(game: string): void {
  const name = 'mine_tiles16'
  const dir = join(game, 'art/make', name)
  mkdirSync(dir)
  const tileset: TilesetSettings = { tileSize: 16, view: 'side', layout: 16,
    upper: { source: 'words', description: TERRAIN_DESCRIPTION }, lower: { source: 'words', description: '갈색 바닥' } }
  const now = new Date().toISOString()
  const spec = legacyStaticSpec(name, { kind: 'tileset', tileset }, now)
  if (!spec.ok) throw new Error('invalid tileset fixture')
  writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec.value))
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ version: 1, char: name, updatedAt: now,
    manifestSha256: 'a'.repeat(64), steps: { '05-tileset': { state: 'done', attempt: 1, startedAt: now, endedAt: now,
      handled: [], candidates: [], outputs: [], checks: [], message: null } } }))
  writeFileSync(join(dir, 'tileset.json'), JSON.stringify({ version: 1, ...tileset,
    tileWidth: 16, tileHeight: 16, columns: 8, tiles: tileEntries(tileset), pairs: 128, mismatches: [] }))
  const atlas = new PNG({ width: 128, height: 32 })
  atlas.data.fill(255)
  writeFileSync(join(dir, 'tiles.png'), PNG.sync.write(atlas))
}

async function openDoodleGame(withTileset = false, view: 'side' | 'quarter' = 'side', extraColors = false) {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-doodle-'))
  const game = join(root, 'game')
  const dir = join(game, 'art/make/doodle_map')
  const userData = join(root, 'userData')
  mkdirSync(join(game, 'art/make'), { recursive: true })
  mkdirSync(userData)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Doodle Test"\n')
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 16 }))
  setGamePalette(game)
  if (extraColors) writeFileSync(join(game, 'palettes/game.gpl'), [
    'GIMP Palette', 'Name: game', '#', ...Array.from({ length: 12 }, (_, i) => `${16 + i * 14} 56 72`), ''
  ].join('\n'))
  if (withTileset) addMineTileset(game)
  const config: AppConfig = {
    games: [{ id: 'doodle', path: game, name: 'Doodle Test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'doodle', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).flatMap(([key, value]) =>
    key !== 'ELECTRON_RENDERER_URL' && value !== undefined ? [[key, value]] : []))
  const app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  const read = (path: string) => readFileSync(join(dir, path), 'utf8')
  return { app, dir, read, close: async () => {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  } }
}

async function openMapForm(page: Page) {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true }).click()
  await newMapRoom(page)
  await page.getByRole('button', { name: '자세히 정하기', exact: true }).click()
  const form = page.getByRole('main', { name: '새 방 만들기' })
  await form.getByRole('textbox', { name: '보이는 이름', exact: true }).fill('doodle_map')
  await expect(form.getByRole('textbox', { name: '파일 ID', exact: true })).toHaveValue('doodle_map')
  await form.getByRole('textbox', { name: '설명', exact: true }).fill('숲 안의 작은 마을')
  await form.getByRole('button', { name: '세부 설정', exact: true }).click()
  return form
}

function seedDesignCandidate(dir: string, manifest: string): string {
  const now = new Date().toISOString()
  const record = { state: 'pending', attempt: 0, startedAt: null, endedAt: null, handled: [], candidates: [], outputs: [], checks: [], message: null }
  const candidate = '01-design/design-v1.png'
  mkdirSync(join(dir, '01-design'))
  const image = new PNG({ width: 64, height: 64 })
  image.data.fill(255)
  writeFileSync(join(dir, candidate), PNG.sync.write(image))
  writeFileSync(join(dir, 'status.json'), JSON.stringify({
    version: 1, char: 'doodle_map', updatedAt: now, manifestSha256: createHash('sha256').update(manifest).digest('hex'),
    steps: {
      '01-design': { ...record, state: 'needs_review', attempt: 1, startedAt: now, endedAt: now, candidates: [candidate] },
      '02-pixel': record, '05-map': record
    }
  }))
  return candidate
}

test('focuses the multiple-room input and keeps only selected and used doodle colors visible', async () => {
  const { app, close } = await openDoodleGame(false, 'quarter', true)
  try {
    const page = await app.firstWindow()
    const form = await openMapForm(page)
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    const colors = form.getByRole('group', { name: '낙서 재질과 구조', exact: true })
    const chips = colors.getByRole('button')
    const compact = await chips.count()
    await colors.getByRole('button', { name: '다른 색 보기', exact: true }).click()
    const expanded = await chips.count()
    expect(expanded).toBeGreaterThan(compact)
    const used = colors.getByRole('button', { name: '색 2', exact: true })
    await used.click()
    await form.getByLabel('방 배치 낙서 캔버스', { exact: true }).click()
    await colors.getByRole('button', { name: '색 3', exact: true }).click()
    await colors.getByRole('button', { name: '색 접기', exact: true }).click()
    await expect(used).toBeVisible()
    expect(await chips.count()).toBeLessThan(expanded)
    const shots = process.env.WB_W2_SHOTS
    if (shots) await page.screenshot({ path: join(shots, 'g2-doodle-colors.png'), animations: 'disabled' })

    await form.getByRole('button', { name: '여러 개 한꺼번에 만들기', exact: true }).click()
    const names = form.getByRole('textbox', { name: '한 줄에 하나씩', exact: true })
    await expect(names).toBeFocused()
    await expect(names).toBeInViewport()
    await names.fill('샛길 방: 출입구가 두 개 있는 방')
    if (shots) await page.screenshot({ path: join(shots, 'g2-batch-rooms.png'), animations: 'disabled' })
    await form.getByRole('button', { name: '하나만 만들기', exact: true }).click()
    await expect(form.getByRole('textbox', { name: '보이는 이름', exact: true })).toBeFocused()
  } finally {
    await close()
  }
})

test('크기를 타이핑하는 동안 칸을 보관하고 저장한 낙서를 최종 맵 크기로 보낸다', async () => {
  const { app, dir, read, close } = await openDoodleGame()
  try {
    const page = await app.firstWindow()
    const form = await openMapForm(page)
    const width = form.getByLabel('가로 칸', { exact: true })
    const height = form.getByLabel('세로 칸', { exact: true })
    await width.fill('7')
    await expect(width).toHaveAttribute('aria-invalid', 'true')
    await expect(form.getByText('8–128칸 필요', { exact: true })).toBeVisible()
    await expect(form.getByRole('button', { name: '만들기 시작', exact: true })).toBeDisabled()
    await width.fill('8')
    await expect(width).toHaveAttribute('aria-invalid', 'false')
    await height.fill('8')
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    const drawing = form.getByLabel('방 배치 낙서 캔버스', { exact: true })
    const fitWidth = (await drawing.boundingBox())!.width
    await form.getByRole('button', { name: '확대', exact: true }).click()
    expect.soft((await drawing.boundingBox())!.width).toBeGreaterThan(fitWidth)
    await form.getByRole('button', { name: '맞춤', exact: true }).click()
    await width.fill('32')
    await height.fill('24')
    await form.getByRole('button', { name: '벽', exact: true }).click()
    const bounds = (await drawing.boundingBox())!
    await expect(form.locator('.room-doodle-grid')).toBeVisible()
    await drawing.click({ position: { x: 25.5 * bounds.width / 32, y: 2.5 * bounds.height / 24 } })
    await drawing.click({ position: { x: 26.5 * bounds.width / 32, y: 2.5 * bounds.height / 24 } })
    await width.fill('12')
    const undo = form.getByRole('button', { name: '한 획 되돌리기', exact: true })
    await expect(undo).toBeEnabled({ timeout: 3000 })
    await undo.click()
    await width.selectText()
    await width.pressSequentially('128', { delay: 100 })
    await expect(width).toHaveValue('128')
    await expect(form.locator('.room-doodle-grid')).toHaveCount(0)
    await expect(undo).toBeEnabled()
    await form.getByRole('button', { name: '낙서 저장', exact: true }).click()
    await expect.poll(() => existsSync(join(dir, '.room-doodle/rev-1.json'))).toBe(true)
    const cells = [{ x: 25, y: 2, key: 'structure:wall' }]
    expect.soft(JSON.parse(read('.room-doodle/rev-1.json')).cells).toEqual(cells)

    await width.press('ArrowDown')
    await expect(width).toHaveValue('127')
    await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
    await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
    const { roomDoodle } = JSON.parse(read('requests/manifest.json'))
    expect(roomDoodle).toMatchObject({ revision: 2 })
    expect(JSON.parse(read(roomDoodle.path))).toMatchObject({ size: [127, 24], cells })
    const png = PNG.sync.read(readFileSync(join(dir, roomDoodle.layoutPath)))
    expect([png.width, png.height]).toEqual([127 * 8, 24 * 8])
  } finally {
    await close()
  }
})

test('맵의 요청 미리보기에 낙서 첨부를 표시하고 미저장 낙서를 버리기 전에 묻는다', async () => {
  const { app, dir, read, close } = await openDoodleGame()
  try {
    const page = await app.firstWindow()
    const form = await openMapForm(page)
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    const wall = form.getByRole('button', { name: '벽', exact: true })
    await wall.click()
    await expect(wall.getByText('뜻', { exact: true })).toHaveCount(0)
    await form.getByLabel('벽 색 뜻 (선택)', { exact: true }).fill('낮은 돌담')
    await expect(wall.getByText('뜻', { exact: true })).toBeVisible()
    const drawing = form.getByLabel('방 배치 낙서 캔버스', { exact: true })
    await drawing.click({ position: { x: 1, y: 1 } })
    await form.getByRole('button', { name: '요청문 보기 · 작성 중으로 저장', exact: true }).click()
    const preview = page.getByRole('region', { name: '방 콘셉트', exact: true })
    await expect(preview.getByRole('figure', { name: '방 배치 낙서', exact: true })).toHaveAttribute('title', /^requests\/room-doodle\/rev-1-[a-f0-9]+\/doodle\.json$/)
    const reference = preview.getByRole('img', { name: '배치 참고 그림', exact: true })
    await expect(reference).toBeVisible()
    await expect.poll(() => reference.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await form.getByRole('button', { name: '요청문 닫기', exact: true }).click()
    await expect(form.getByRole('button', { name: '요청문 보기', exact: true })).toBeVisible()
    const first = read('.room-doodle/rev-1.json')
    await drawing.click({ position: { x: 24, y: 24 } })

    const leave = page.getByRole('dialog', { name: '저장하지 않은 낙서가 있습니다' })
    await form.getByRole('button', { name: '게임 지도', exact: true }).click()
    await expect(leave).toBeVisible()
    await leave.getByRole('button', { name: '편집 계속' }).click()
    await expect(form.getByRole('button', { name: '낙서 저장', exact: true })).toBeEnabled()
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
    await expect(leave).toBeVisible()
    await leave.getByRole('button', { name: '버리고 진행' }).click()
    await expect(page.getByRole('main', { name: '에셋 목록' })).toBeVisible()
    expect(read('.room-doodle/rev-1.json')).toBe(first)
    expect(existsSync(join(dir, '.room-doodle/rev-2.json'))).toBe(false)
  } finally {
    await close()
  }
})

for (const action of ['redo', 'pick'] as const) test(action === 'redo'
  ? '맵 낙서를 그리고 저장한 후보를 고치는 동안 보낸 첨부를 유지한다'
  : '미저장 낙서가 있으면 후보 버튼과 단축키 모두 버리기 전에 묻는다', async () => {
  const { app, dir, read, close } = await openDoodleGame(action === 'redo')
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 960))
    const form = await openMapForm(page)
    if (action === 'redo') await form.getByRole('checkbox', { name: /mine_tiles16/ }).check({ timeout: 5000 })
    const [cols, rows] = action === 'redo' ? [32, 16] : [128, 128]
    await form.getByLabel('가로 칸', { exact: true }).fill(String(cols))
    await form.getByLabel('세로 칸', { exact: true }).fill(String(rows))
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    const drawing = form.getByLabel('방 배치 낙서 캔버스', { exact: true })
    await expect(drawing).toHaveAttribute('width', String(cols))
    const fitWidth = (await drawing.boundingBox())!.width
    await form.getByRole('button', { name: '확대', exact: true }).click()
    await expect.poll(async () => (await drawing.boundingBox())!.width).toBeGreaterThan(fitWidth)
    await form.getByRole('button', { name: '맞춤', exact: true }).click()
    await form.getByRole('button', { name: '벽', exact: true }).click()
    await form.getByRole('button', { name: '네모 채우기', exact: true }).click()
    await drawing.scrollIntoViewIfNeeded()
    const bounds = (await drawing.boundingBox())!
    const box = (x: number, y: number) => ({ x: bounds.x + (x + 0.5) * bounds.width / cols, y: bounds.y + (y + 0.5) * bounds.height / rows })
    const start = box(0, 0)
    const end = box(1, 1)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y)
    await page.mouse.up()
    await form.getByRole('button', { name: '한 획 되돌리기', exact: true }).click()
    await form.getByRole('button', { name: '1칸 붓', exact: true }).click()
    await drawing.click({ position: { x: 1, y: 1 } })
    await form.getByLabel('벽 색 뜻 (선택)', { exact: true }).fill('낮은 돌담')
    await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
    await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
    const first = read('requests/manifest.json')
    expect(first).toContain('layout-ref.png')
    const { roomDoodle } = JSON.parse(first)
    expect(JSON.parse(read(roomDoodle.path)).cells).toEqual([{ x: 0, y: 0, key: 'structure:wall' }])
    expect(read('requests/01-design.md')).toContain('낮은 돌담')
    expect(read('requests/05-map.md')).toContain('프롭의 발판 전체')

    const candidate = seedDesignCandidate(dir, first)
    if (action === 'redo') {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1200, 900))
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1200)
    }
    const panel = page.getByRole('region', { name: '다시 요청', exact: true })
    await panel.getByText('방 배치 낙서 편집', { exact: true }).click()
    const retryDrawing = panel.getByLabel('방 배치 낙서 캔버스', { exact: true })
    if (action === 'redo') {
      const viewport = panel.locator('.room-doodle-viewport')
      const scroll = () => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)
      const zoom = panel.getByRole('button', { name: '확대', exact: true })
      const fit = panel.getByRole('button', { name: '맞춤', exact: true })
      const panelBox = (await panel.boundingBox())!
      const terrain = panel.getByRole('button', { name: TERRAIN_LABEL, exact: true })
      await expect(terrain).toHaveAttribute('title', TERRAIN_DESCRIPTION)
      expect((await viewport.boundingBox())!.width).toBeLessThanOrEqual(panelBox.width)
      expect((await retryDrawing.boundingBox())!.width).toBeLessThan(384)
      expect(await scroll()).toBe(0)
      const buttonsFit = () => panel.locator('.room-doodle-controls button').evaluateAll((buttons) =>
        buttons.every((button) => button.getBoundingClientRect().right <= Math.min(window.innerWidth, button.closest('.room-doodle')!.getBoundingClientRect().right + 1)))
      expect(await buttonsFit()).toBe(true)
      await zoom.focus()
      await page.keyboard.press('Enter')
      await expect.poll(scroll).toBeGreaterThan(0)
      expect(await buttonsFit()).toBe(true)
      expect((await panel.boundingBox())!.x).toBeCloseTo(panelBox.x)
      await fit.focus()
      await page.keyboard.press('Enter')
      await expect.poll(scroll).toBe(0)
    }
    await panel.getByRole('button', { name: '출입구', exact: true }).click()
    const retryBounds = (await retryDrawing.boundingBox())!
    await retryDrawing.click({ position: { x: retryBounds.width * (cols - 0.5) / cols, y: retryBounds.height * (rows - 0.5) / rows } })
    const retry = panel.getByRole('button', { name: '다시 요청', exact: true })
    await panel.getByLabel('고칠 점', { exact: true }).fill('길을 출입구와 이어요.')
    await expect(retry).toBeDisabled()
    if (action === 'pick') {
      const pick = page.getByRole('button', { name: '후보 1 받기 (1)', exact: true })
      const prompt = page.getByRole('dialog', { name: '저장하지 않은 낙서가 있습니다' })
      await pick.click()
      await expect(prompt).toBeVisible({ timeout: 3000 })
      await prompt.getByRole('button', { name: '편집 계속' }).click()
      await expect(prompt).toBeHidden()
      await expect(retry).toBeDisabled()
      await expect(panel.getByRole('button', { name: '낙서 저장', exact: true })).toBeEnabled()
      expect(JSON.parse(read('decisions.json')).decisions).toEqual([])
      await page.keyboard.press('1')
      await expect(prompt).toBeVisible()
      await prompt.getByRole('button', { name: '버리고 진행' }).click()
      await expect.poll(() => JSON.parse(read('decisions.json')).decisions.at(-1)).toMatchObject({ kind: 'pick', choice: candidate })
      await expect(prompt).toBeHidden()
      expect(read('requests/manifest.json')).toBe(first)
      expect(existsSync(join(dir, '.room-doodle/rev-2.json'))).toBe(false)
      return
    }
    await panel.getByRole('button', { name: '낙서 저장', exact: true }).click()
    await expect(retry).toBeEnabled()
    expect(read('requests/manifest.json')).toBe(first)
    await retry.click()
    await expect.poll(() => JSON.parse(read('requests/manifest.json')).roomDoodle.revision).toBe(2)
    const next = read('requests/manifest.json')
    expect(JSON.parse(read(JSON.parse(next).roomDoodle.path)).cells).toEqual([
      { x: 0, y: 0, key: 'structure:wall' },
      { x: cols - 1, y: rows - 1, key: 'structure:entrance' }
    ])
    expect(JSON.parse(read('decisions.json')).decisions.at(-1)).toMatchObject({
      step: '01-design', kind: 'redo', roomDoodleManifestSha256: createHash('sha256').update(next).digest('hex')
    })
  } finally {
    await close()
  }
})

test.describe('쿼터뷰 방 배치 낙서', () => {
  const drawingName = '방 배치 낙서 캔버스'
  const previewName = '쿼터뷰 방 배치 낙서 미리보기'

  async function openQuarterDrawing(page: Page, cols: number, rows: number) {
    const form = await openMapForm(page)
    await form.getByLabel('가로 칸', { exact: true }).fill(String(cols))
    await form.getByLabel('세로 칸', { exact: true }).fill(String(rows))
    await form.getByText('방 배치 낙서 (선택)', { exact: true }).click()
    const drawing = form.getByLabel(drawingName, { exact: true })
    await expect(drawing).toBeVisible({ timeout: 5000 })
    return { form, drawing, preview: form.getByRole('img', { name: previewName }) }
  }

  async function cellCenter(drawing: Locator, cols: number, rows: number, x: number, y: number) {
    const bounds = (await drawing.boundingBox())!
    return { x: bounds.x + (x + 0.5) * bounds.width / cols, y: bounds.y + (y + 0.5) * bounds.height / rows }
  }

  /** Each test opens the requests once: before that the button also saves the room as a draft (W66e A4-4), after it only shows. */
  async function requestPreview(page: Page, form: Locator) {
    await expect(form.getByRole('button', { name: '요청문 보기', exact: true })).toHaveCount(0)
    await form.getByRole('button', { name: '요청문 보기 · 작성 중으로 저장', exact: true }).click()
    const attachment = page.getByRole('img', { name: '배치 참고 그림', exact: true })
    await expect(attachment).toHaveAttribute('src', /^data:image\/png;base64,/)
    const url = (await attachment.getAttribute('src'))!
    await form.getByRole('button', { name: '요청문 닫기', exact: true }).click()
    await expect(form.getByRole('button', { name: '요청문 보기', exact: true })).toBeVisible()
    await expect(form.getByRole('button', { name: '요청문 보기 · 작성 중으로 저장', exact: true })).toHaveCount(0)
    return Buffer.from(url.slice('data:image/png;base64,'.length), 'base64')
  }

  test('16×32에서 미리보기로 드래그해도 편집판의 마지막 칸까지만 칠한다', async () => {
    const { app, read, close } = await openDoodleGame(false, 'quarter')
    try {
      const page = await app.firstWindow()
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1660, 960))
      const { form, drawing, preview } = await openQuarterDrawing(page, 16, 32)
      await form.getByRole('button', { name: '벽', exact: true }).click()
      await drawing.scrollIntoViewIfNeeded()
      const start = await cellCenter(drawing, 16, 32, 15, 1)
      const outside = await cellCenter(drawing, 16, 32, 15, 11)
      const projected = (await preview.boundingBox())!
      const previewX = projected.x + projected.width * 0.6
      expect(projected.x).toBeGreaterThan(start.x)
      expect(outside.y).toBeGreaterThan(projected.y)
      expect(outside.y).toBeLessThan(projected.y + projected.height)

      await page.mouse.move(start.x, start.y)
      await page.mouse.down()
      await page.mouse.move(previewX, start.y)
      await page.mouse.move(previewX, outside.y)
      await page.mouse.up()

      await requestPreview(page, form)
      expect(JSON.parse(read('.room-doodle/rev-1.json')).cells).toEqual([{ x: 15, y: 1, key: 'structure:wall' }])
    } finally {
      await close()
    }
  })

  test('32×16의 두 보기에서 같은 칸을 찾고 크기 입력 뒤에도 획을 되돌린다', async () => {
    const { app, dir, read, close } = await openDoodleGame(false, 'quarter')
    try {
      const page = await app.firstWindow()
      const resize = (width: number) => app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 960), width)
      await resize(1660)
      const { form, drawing, preview } = await openQuarterDrawing(page, 32, 16)
      await expect(preview).toBeVisible({ timeout: 5000 })
      await drawing.scrollIntoViewIfNeeded()
      const beside = async () => (await preview.boundingBox())!.x > (await drawing.boundingBox())!.x
      await expect.poll(beside).toBe(true)
      const projected = (await preview.boundingBox())!
      expect(projected.width / projected.height).toBeCloseTo(2, 1)
      await resize(1100)
      await expect.poll(beside).toBe(false)
      await expect.poll(async () => (await preview.boundingBox())!.y).toBeGreaterThan((await drawing.boundingBox())!.y)
      await resize(1660)
      await expect.poll(beside).toBe(true)

      await form.getByRole('button', { name: '벽', exact: true }).click()
      await drawing.scrollIntoViewIfNeeded()
      const at = (x: number, y: number) => cellCenter(drawing, 32, 16, x, y)
      const first = await at(25, 2)
      await page.mouse.move(first.x, first.y)
      await expect(form.locator('.room-doodle-highlight')).toHaveAttribute('data-cell', '25,2')
      await expect(preview.locator('.room-doodle-projection-highlight')).toHaveAttribute('data-cell', '25,2')
      await page.mouse.click(first.x, first.y)
      const diamond = (await preview.boundingBox())!
      await page.mouse.move(diamond.x + diamond.width * 11 / 48, diamond.y + diamond.height * 16 / 48)
      await expect(form.locator('.room-doodle-highlight')).toHaveAttribute('data-cell', '5,10')
      const erase = form.getByRole('button', { name: '지우개', exact: true })
      await erase.click()
      const eraseAt = await at(25, 2)
      await page.mouse.click(eraseAt.x, eraseAt.y)
      const undo = form.getByRole('button', { name: '한 획 되돌리기', exact: true })
      await undo.click()
      await form.getByRole('button', { name: '네모 채우기', exact: true }).click()
      const from = await at(1, 1), to = await at(3, 2)
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y)
      await page.mouse.up()
      const width = form.getByLabel('가로 칸', { exact: true })
      await width.fill('')
      await expect(drawing).toBeHidden()
      await width.pressSequentially('32', { delay: 100 })
      await undo.click()

      const png = PNG.sync.read(await requestPreview(page, form))
      expect([png.width, png.height, png.data[3]]).toEqual([384, 192, 0])
      expect(JSON.parse(read('.room-doodle/rev-1.json')).cells).toEqual([{ x: 25, y: 2, key: 'structure:wall' }])

      await drawing.click({ position: { x: 2, y: 2 } })
      await form.getByRole('button', { name: '게임 지도', exact: true }).click()
      const leave = page.getByRole('dialog', { name: '저장하지 않은 낙서가 있습니다' })
      await expect(leave).toBeVisible()
      await leave.getByRole('button', { name: '편집 계속' }).click()
      await expect(form.getByRole('button', { name: '낙서 저장', exact: true })).toBeEnabled()
      await form.getByRole('button', { name: '게임 지도', exact: true }).click()
      await leave.getByRole('button', { name: '버리고 진행' }).click()
      await expect(page.getByRole('region', { name: '이 게임의 방' })).toBeVisible()
      expect(existsSync(join(dir, '.room-doodle/rev-2.json'))).toBe(false)
    } finally {
      await close()
    }
  })

  test('128×128 확대 미리보기가 커서 칸을 따라가고 01에서 보기를 바꿔도 획을 유지한다', async () => {
    const { app, dir, read, close } = await openDoodleGame(false, 'quarter')
    try {
      const page = await app.firstWindow()
      const { form, drawing, preview } = await openQuarterDrawing(page, 128, 128)
      const viewport = form.locator('.room-doodle-viewport')
      const overflow = () => viewport.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])
      await expect.poll(overflow).toEqual([0, 0])
      await expect(form.locator('.room-doodle-grid')).toBeHidden()
      await form.getByRole('button', { name: '벽', exact: true }).click()
      await form.getByRole('button', { name: '확대', exact: true }).click()
      await viewport.scrollIntoViewIfNeeded()
      const scrolled = await viewport.evaluate((el) => {
        el.scrollTo(el.scrollWidth, el.scrollHeight)
        return [el.scrollLeft, el.scrollTop]
      })
      expect(Math.min(...scrolled)).toBeGreaterThan(0)
      const last = await cellCenter(drawing, 128, 128, 127, 127)
      await page.mouse.click(last.x, last.y)
      const highlight = preview.locator('.room-doodle-projection-highlight')
      await expect(highlight).toHaveAttribute('data-cell', '127,127')
      const previewViewport = form.locator('.room-doodle-projection-viewport')
      const focused = (await highlight.boundingBox())!
      expect(focused.width).toBeGreaterThanOrEqual(12)
      await expect.poll(() => previewViewport.evaluate((el) => {
        const { x, y } = el.getBoundingClientRect()
        const active = el.querySelector('.room-doodle-projection-highlight')!.getBoundingClientRect()
        return Math.abs(active.x + active.width / 2 - (x + el.clientWidth / 2)) <= 1 &&
          active.bottom <= y + el.clientHeight + 1
      })).toBe(true)
      await previewViewport.scrollIntoViewIfNeeded()
      const diamond = (await preview.boundingBox())!
      await page.mouse.move(diamond.x + diamond.width / 2, diamond.y + diamond.height * 253 / 256)
      await expect(highlight).toHaveAttribute('data-cell', '126,126')
      expect(await previewViewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
      await form.getByRole('button', { name: '맞춤', exact: true }).click()
      await expect.poll(async () => (await preview.boundingBox())!.width).toBeLessThan(512)
      const previewBytes = await requestPreview(page, form)
      await form.getByRole('button', { name: '만들기 시작', exact: true }).click()
      await expect.poll(() => existsSync(join(dir, 'requests/manifest.json'))).toBe(true)
      const first = read('requests/manifest.json')
      const { roomDoodle } = JSON.parse(first)
      const lastWall = { x: 127, y: 127, key: 'structure:wall' }
      expect(JSON.parse(read(roomDoodle.path)).cells).toEqual([lastWall])
      expect(readFileSync(join(dir, roomDoodle.layoutPath)).equals(previewBytes)).toBe(true)
      seedDesignCandidate(dir, first)

      const panel = page.getByRole('region', { name: '다시 요청', exact: true })
      await panel.getByText('방 배치 낙서 편집', { exact: true }).click()
      const retryDrawing = panel.getByLabel(drawingName, { exact: true })
      const retryPreview = panel.getByRole('img', { name: previewName })
      const edit = panel.getByRole('button', { name: '칸 편집', exact: true })
      const show = panel.getByRole('button', { name: '쿼터뷰 미리보기', exact: true })
      await expect(edit).toHaveAttribute('aria-pressed', 'true')
      await expect(retryPreview).toBeHidden()
      await panel.getByRole('button', { name: '출입구', exact: true }).click()
      await retryDrawing.scrollIntoViewIfNeeded()
      const entrance = await cellCenter(retryDrawing, 128, 128, 0, 0)
      await page.mouse.click(entrance.x, entrance.y)
      await show.click()
      await expect(retryDrawing).toBeHidden()
      const bounds = (await retryPreview.boundingBox())!
      expect(bounds.width / bounds.height).toBeCloseTo(2, 1)
      await retryPreview.click({ position: { x: bounds.width / 2, y: bounds.height / 2 } })
      await panel.getByRole('button', { name: '확대', exact: true }).click()
      await expect.poll(async () => (await retryPreview.boundingBox())!.width).toBeGreaterThan(bounds.width)
      await edit.click()
      await expect(retryDrawing).toBeVisible()
      await panel.getByRole('button', { name: '한 획 되돌리기', exact: true }).click()
      await panel.getByRole('button', { name: '낙서 저장', exact: true }).click()
      await expect.poll(() => existsSync(join(dir, '.room-doodle/rev-2.json'))).toBe(true)
      expect(JSON.parse(read('.room-doodle/rev-2.json')).cells).toEqual([lastWall])
      expect(read('requests/manifest.json')).toBe(first)
      await panel.getByLabel('고칠 점', { exact: true }).fill('벽 옆에 길을 그려요.')
      await panel.getByRole('button', { name: '다시 요청', exact: true }).click()
      await expect.poll(() => JSON.parse(read('requests/manifest.json')).roomDoodle.revision).toBe(2)
      const { roomDoodle: retried } = JSON.parse(read('requests/manifest.json'))
      expect(JSON.parse(read(retried.path)).cells).toEqual([lastWall])
      expect(readFileSync(join(dir, retried.layoutPath)).equals(previewBytes)).toBe(true)
    } finally {
      await close()
    }
  })
})
