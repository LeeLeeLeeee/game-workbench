// Asset tab light preview (docs/asset-light-preview.md). Temp copies of sprite-lab without and with the
// normal-lab `_n.png` files copied beside the knight PNGs, plus pixel-knights. No Godot needed.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'

const APP_DIR = join(__dirname, '..', '..')
const EXAMPLES = join(APP_DIR, '..', 'examples')
const NORMALS = join(EXAMPLES, 'sprite-lab', 'art', 'normal-lab', 'out')
const SHOTS = join(
  process.env.WB_SHOTS ?? '/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/8e88a918-dc5a-4d56-aa67-35f6e2036849/scratchpad/shots',
  'light'
)

test.describe.configure({ mode: 'serial' })

let root = ''
let app: ElectronApplication
let page: Page

// 2차 V1: the stage with its 보기 줄 (그린 명암 / 빛 계산 L) and 읽는 줄; the light card is the side panel's 빛 tab.
const player = (): Locator => page.getByRole('main', { name: '그림 작업 공간' })
const stageCanvas = (): Locator => player().getByRole('img', { name: /번 프레임/ })
const stageMeta = (): Locator => player().locator('.as-stage-meta')
const lightCard = (): Locator => page.getByRole('region', { name: '빛' })
const handle = (n: number): Locator => player().getByRole('button', { name: new RegExp(`^빛 ${n} 위치`) })
const stage = (): Locator => player().locator('.as-stage')
const lightViews = (): Locator => player().getByRole('group', { name: '보기' })

/** The light circle's whole 44px box lies inside the stage. */
async function expectInStage(n: number): Promise<void> {
  const [h, s] = [await handle(n).boundingBox(), await stage().boundingBox()]
  expect(h).not.toBeNull()
  expect(s).not.toBeNull()
  if (!h || !s) return
  expect(h.x).toBeGreaterThanOrEqual(s.x - 0.5)
  expect(h.y).toBeGreaterThanOrEqual(s.y - 0.5)
  expect(h.x + h.width).toBeLessThanOrEqual(s.x + s.width + 0.5)
  expect(h.y + h.height).toBeLessThanOrEqual(s.y + s.height + 0.5)
}

async function canvasPixels(): Promise<string> {
  // tests/ compile without the DOM lib: the element is a <canvas>, typed only by the one method used.
  return stageCanvas().evaluate((canvas) => (canvas as unknown as { toDataURL(): string }).toDataURL())
}

async function openKnight(game: RegExp): Promise<void> {
  const id = game.test('Sprite Lab N') ? 'sprite-lab-n' : game.test('Sprite Lab Size') ? 'sprite-lab-size' : 'pixel-knights'
  await page.getByRole('combobox', { name: '게임', exact: true }).selectOption(id)
  await page.getByRole('main', { name: '에셋 목록' }).locator('[data-card="registered:knight"]').click()
  await expect(page.getByRole('heading', { name: 'knight' })).toBeVisible()
  // The side panel's 빛 tab shows the light card (a normal-map game only).
  const tab = page.getByRole('complementary', { name: '옆 패널' }).getByRole('button', { name: '빛', exact: true })
  if (await tab.count() && (await tab.getAttribute('aria-pressed')) !== 'true') await tab.click()
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-light-'))
  const copy = (id: string, dest: string): string => {
    const src = join(EXAMPLES, id)
    const path = join(root, dest)
    cpSync(src, path, { recursive: true, filter: (p) => !p.startsWith(join(src, '.godot')) })
    return path
  }
  const lit = copy('sprite-lab', 'sprite-lab-n')
  for (const file of readdirSync(NORMALS).filter((f) => f.endsWith('_n.png'))) {
    cpSync(join(NORMALS, file), join(lit, 'assets', 'characters', 'knight', file))
  }
  // walk_n.png of another size (idle's 320×64 map beside the 640×64 walk.png).
  const bad = copy('sprite-lab', 'sprite-lab-size')
  cpSync(join(NORMALS, 'idle_n.png'), join(bad, 'assets', 'characters', 'knight', 'walk_n.png'))
  const games: AppConfig['games'] = [
    { id: 'sprite-lab', path: copy('sprite-lab', 'sprite-lab'), name: 'Sprite Lab', godotPath: null },
    { id: 'sprite-lab-n', path: lit, name: 'Sprite Lab N', godotPath: null },
    { id: 'sprite-lab-size', path: bad, name: 'Sprite Lab Size', godotPath: null },
    { id: 'pixel-knights', path: copy('pixel-knights', 'pixel-knights'), name: 'Pixel Knights', godotPath: null }
  ]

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

test('without _n.png the light preview stays off: no light card, column or L hint, and L is ignored', async () => {
  await expect(page.getByRole('heading', { name: 'knight' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: '노멀맵' })).toHaveCount(0)
  await expect(lightCard()).toHaveCount(0)
  await expect(page.getByRole('button', { name: '빛', exact: true })).toHaveCount(0)
  await expect(lightViews()).toHaveCount(0)
  await page.keyboard.press('KeyL')
  await expect(stageMeta()).not.toContainText('빛 계산')
  await expect(handle(1)).toHaveCount(0)
})

test('with _n.png: motion rail shows normal maps, L lights the stage with light 1 at the spec defaults', async () => {
  await openKnight(/^Sprite Lab N/)
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ }).click()
  // The 목록 칸 names only a missing normal map (2차 V1); every motion has one here.
  for (const motion of ['idle', 'walk', 'attack']) await expect(page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: new RegExp(`^${motion}`) })).not.toContainText('노멀맵 없음')
  await page.getByRole('complementary', { name: '옆 패널' }).getByRole('button', { name: '검사·색', exact: true }).click()
  const checks = page.getByRole('region', { name: '자동 검사' })
  await expect(checks).toContainText('자동 검사 · walk')
  await expect(checks).toContainText('크기·실루엣 같음 · 초록 위 · 가장자리 바깥 99%')
  await expect(lightViews()).toContainText('빛 계산')
  await page.getByRole('complementary', { name: '옆 패널' }).getByRole('button', { name: '빛', exact: true }).click()

  await player().getByRole('group', { name: '프레임' }).getByRole('button').first().click()
  const drawn = await canvasPixels()
  await page.keyboard.press('KeyL')
  await expect(stageMeta()).toContainText('빛 계산')
  await expect(handle(1)).toHaveAccessibleName('빛 1 위치 x 9, y 6. 끌거나 화살표 키로 옮깁니다')
  await expect(lightViews().getByRole('button', { name: /빛 계산/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(lightCard()).toContainText('x 9 · y 6')
  await expect.poll(canvasPixels).not.toBe(drawn)
  await page.screenshot({ path: join(SHOTS, 'light-default.png') })
  await lightCard().screenshot({ path: join(SHOTS, 'light-default-card.png') })

  await page.keyboard.press('KeyL')
  await expect(stageMeta()).not.toContainText('빛 계산')
  await expect.poll(canvasPixels).toBe(drawn)
  await page.keyboard.press('KeyL')
  await expect(handle(1)).toBeVisible()

  // The card is the side panel's 빛 tab; the 검사·색 tab leaves the lights on the stage, and 빛 shows it again as it was.
  const side = page.getByRole('complementary', { name: '옆 패널' })
  await side.getByRole('button', { name: '검사·색', exact: true }).click()
  await expect(lightCard()).toHaveCount(0)
  await expect(handle(1)).toBeVisible()
  await expect(stageMeta()).toContainText('빛 계산')
  await side.getByRole('button', { name: '빛', exact: true }).click()
  await expect(lightCard()).toContainText('x 9 · y 6')
})

test('dragging a light recomputes the frame; arrows nudge it while the circle has focus', async () => {
  await player().scrollIntoViewIfNeeded()
  const before = await canvasPixels()
  const b = await handle(1).boundingBox()
  expect(b).not.toBeNull()
  const [x, y] = [(b?.x ?? 0) + 22, (b?.y ?? 0) + 22]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 150, y + 30, { steps: 6 })
  await page.mouse.up()
  await expect(handle(1)).not.toHaveAccessibleName(/x 9, y 6\./)
  await expect.poll(canvasPixels).not.toBe(before)

  const name = (await handle(1).getAttribute('aria-label')) ?? ''
  const [, lx, ly] = /x (-?\d+), y (-?\d+)/.exec(name) ?? []
  await handle(1).focus()
  await expect(player()).toContainText('화살표: 빛 옮김')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  await expect(handle(1)).toHaveAccessibleName(`빛 1 위치 x ${Number(lx) + 1}, y ${Number(ly) + 10}. 끌거나 화살표 키로 옮깁니다`)
  // The arrows moved the light, not the frame or the motion.
  await expect(player().locator('.read-bar')).toContainText('1 / ')
  await expect(page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ })).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('Escape')
  await expect(handle(1)).not.toBeFocused()
})

test('빛 추가 stops at 3 lights; 좌우 뒤집기 changes the image', async () => {
  const add = lightCard().getByRole('button', { name: '빛 추가' })
  await add.click()
  await expect(handle(2)).toBeVisible()
  await expect(lightCard().getByRole('button', { name: '빛 2' })).toHaveAttribute('aria-pressed', 'true')
  await expect(lightCard()).not.toContainText('3개까지')
  await lightCard().screenshot({ path: join(SHOTS, 'light-two-lights-card.png') })
  await player().scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(SHOTS, 'light-two-lights.png') })

  await add.click()
  await expect(handle(3)).toBeVisible()
  await expect(add).toBeDisabled()
  await expect(add).toHaveAccessibleDescription('3개까지')
  await lightCard().screenshot({ path: join(SHOTS, 'light-three-lights-card.png') })
  await expect(handle(4)).toHaveCount(0)

  const before = await canvasPixels()
  const flip = lightCard().getByRole('button', { name: '좌우 뒤집기' })
  await flip.click()
  await expect(flip).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(canvasPixels).not.toBe(before)
})

test('lights stay across motions and games; pixel-knights is unaffected', async () => {
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^attack/ })).toHaveAttribute('aria-current', 'true')
  await expect(handle(3)).toBeVisible()

  await openKnight(/^Pixel Knights/)
  await expect(page.getByText(/· 32×32 · /)).toBeVisible()
  await expect(page.getByRole('columnheader', { name: '노멀맵' })).toHaveCount(0)
  await expect(lightCard()).toHaveCount(0)
  await page.keyboard.press('KeyL')
  await expect(stageMeta()).not.toContainText('빛 계산')

  await openKnight(/^Sprite Lab N/)
  await expect(handle(3)).toBeVisible()
  await expect(lightCard().getByRole('button', { name: '좌우 뒤집기' })).toHaveAttribute('aria-pressed', 'true')
})

test('지우기 shows the next light in the fields; no lights → 그린 명암; 빛 추가 turns 빛 계산 on', async () => {
  const card = lightCard()
  await card.getByRole('button', { name: '빛 1', exact: true }).click()
  await card.getByLabel('높이').fill('5')
  await expect(player()).toContainText('빛 1 · 높이 5')
  const second = (await handle(2).getAttribute('aria-label')) ?? ''
  const [, x2, y2] = /x (-?\d+), y (-?\d+)/.exec(second) ?? []
  await card.getByRole('button', { name: '지우기' }).click()
  // The old light 2 is now light 1: its position, height and warm color, not the removed light's height 5.
  await expect(card).toContainText(`x ${x2} · y ${y2}`)
  await expect(card.getByLabel('높이')).toHaveValue('22')
  await expect(card.getByRole('button', { name: '빛 색 따뜻한 색' })).toHaveAttribute('aria-pressed', 'true')

  await card.getByRole('button', { name: '지우기' }).click()
  await card.getByRole('button', { name: '지우기' }).click()
  await expect(lightViews().getByRole('button', { name: '그린 명암' })).toHaveAttribute('aria-pressed', 'true')
  await expect(stageMeta()).not.toContainText('빛 계산')
  await expect(card).not.toContainText('그림에서 끌어서 옮깁니다')

  await card.getByRole('button', { name: '빛 추가' }).click()
  await expect(lightViews().getByRole('button', { name: /빛 계산/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(handle(1)).toBeVisible()
  await expect(stageMeta()).toContainText('빛 계산')
  await expect(card).toContainText('그림에서 끌어서 옮깁니다')
})

test('a light circle stays whole inside the stage at the corners and after a 배율 change', async () => {
  await player().scrollIntoViewIfNeeded()
  const scales = player().getByRole('group', { name: '배율' }).getByRole('button')
  await scales.first().click()
  const drag = async (dx: number, dy: number): Promise<void> => {
    const b = await handle(1).boundingBox()
    const [x, y] = [(b?.x ?? 0) + 22, (b?.y ?? 0) + 22]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 6 })
    await page.mouse.up()
  }
  await drag(-1000, -1000)
  await expectInStage(1)
  await scales.last().click()
  await expectInStage(1)
  // Still reachable: it can be dragged out of the corner.
  const before = (await handle(1).getAttribute('aria-label')) ?? ''
  await drag(1000, 1000)
  await expect(handle(1)).not.toHaveAccessibleName(before)
  await expectInStage(1)
  await stage().screenshot({ path: join(SHOTS, 'light-corner.png') })
})

test('a normal map of another size: no lights on the stage and no outline toggle on its failing row', async () => {
  await openKnight(/^Sprite Lab Size/)
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ }).click()
  const side = page.getByRole('complementary', { name: '옆 패널' })
  await side.getByRole('button', { name: '검사·색', exact: true }).click()
  const checks = page.getByRole('region', { name: '자동 검사' })
  await expect(checks).toContainText('크기 다름 · 그림 640×64, 노멀맵 320×64')
  await expect(checks.getByRole('button', { name: /노멀맵/ })).toHaveCount(0)
  await side.getByRole('button', { name: '빛', exact: true }).click()
  await page.keyboard.press('KeyL')
  await expect(lightViews().getByRole('button', { name: /빛 계산/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(handle(1)).toHaveCount(0)
  await expect(stageMeta()).not.toContainText('빛 계산')
  await expect(lightCard()).not.toContainText('그림에서 끌어서 옮깁니다')
  // idle has no _n.png: its row says so (V1 review P3-2), and the same light is computed without normals.
  await expect(page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^idle/ })).toContainText('노멀맵 없음')
  await expect(page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ })).not.toContainText('노멀맵 없음')
  await page.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^idle/ }).click()
  await expect(handle(1)).toBeVisible()
  await expect(stageMeta()).toContainText('노멀맵 없음 · 굴곡 없이 계산')
})
