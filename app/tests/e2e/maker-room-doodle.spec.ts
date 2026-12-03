import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { newSpec } from '../../src/shared/maker/spec'
import { tileEntries, type TilesetSettings } from '../../src/shared/maker/tileset'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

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
  const spec = newSpec(name, { kind: 'tileset', tileset }, now, [])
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

async function openDoodleGame(withTileset = false) {
  const root = mkdtempSync(join(tmpdir(), 'wb-room-doodle-'))
  const game = join(root, 'game')
  const dir = join(game, 'art/make/doodle_map')
  const userData = join(root, 'userData')
  mkdirSync(join(game, 'art/make'), { recursive: true })
  mkdirSync(userData)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Doodle Test"\n')
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 16 }))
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
  const newButton = page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: '새 에셋', exact: true }).first()
  await newButton.click()
  const form = page.getByRole('main', { name: '새 에셋' })
  await form.getByRole('group', { name: '에셋 종류' }).getByRole('button', { name: '맵', exact: true }).click()
  await form.getByRole('textbox', { name: '이름', exact: true }).fill('doodle_map')
  await form.getByRole('textbox', { name: '설명', exact: true }).fill('숲 안의 작은 마을')
  await form.getByRole('button', { name: '기본 팔레트 만들기 (24색)', exact: true }).click()
  return form
}

test('크기를 타이핑하는 동안 칸을 보관하고 저장한 낙서를 최종 맵 크기로 보낸다', async () => {
  const { app, dir, read, close } = await openDoodleGame()
  try {
    const page = await app.firstWindow()
    const form = await openMapForm(page)
    const width = form.getByLabel('가로 칸', { exact: true })
    const height = form.getByLabel('세로 칸', { exact: true })
    await width.fill('8')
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
    await form.getByRole('button', { name: '요청문 보기', exact: true }).click()
    await expect(page.getByText('함께 보내는 것', { exact: true })).toBeVisible()
    await expect(page.getByText('방 배치 낙서', { exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: '배치 참고 그림', exact: true })).toBeVisible()
    await form.getByRole('button', { name: '요청문 닫기', exact: true }).click()
    const first = read('.room-doodle/rev-1.json')
    await drawing.click({ position: { x: 24, y: 24 } })

    const leave = page.getByRole('dialog', { name: '저장하지 않은 낙서가 있습니다' })
    await form.getByRole('button', { name: '에셋', exact: true }).click()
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

    const now = new Date().toISOString()
    const record = { state: 'pending', attempt: 0, startedAt: null, endedAt: null, handled: [], candidates: [], outputs: [], checks: [], message: null }
    const candidate = '01-design/design-v1.png'
    mkdirSync(join(dir, '01-design'))
    const image = new PNG({ width: 64, height: 64 })
    image.data.fill(255)
    writeFileSync(join(dir, candidate), PNG.sync.write(image))
    writeFileSync(join(dir, 'status.json'), JSON.stringify({
      version: 1, char: 'doodle_map', updatedAt: now, manifestSha256: createHash('sha256').update(first).digest('hex'),
      steps: {
        '01-design': { ...record, state: 'needs_review', attempt: 1, startedAt: now, endedAt: now, candidates: [candidate] },
        '02-pixel': record, '05-map': record
      }
    }))
    const panel = page.getByRole('region', { name: '다시 요청', exact: true })
    await panel.getByText('방 배치 낙서 고치기', { exact: true }).click()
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
      const pick = page.getByRole('button', { name: '후보 1로 진행 (1)', exact: true })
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
