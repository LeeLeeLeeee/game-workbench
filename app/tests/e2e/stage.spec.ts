// Asset tab stage layout at the default 1440×960 window: every 배율 option keeps the canvas inside the stage
// and clear of the overlays (title, meta, 실제 크기), for 32px (pixel-knights) and 64px (sprite-lab) frames.
// No Godot needed: the asset tab only reads PNGs and .workbench/settings.json.
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'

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
async function checkScales(gameId: string, frameSize: number): Promise<string[]> {
  const player = page.getByRole('region', { name: '재생' })
  const stage = player.locator('.stage')
  const canvas = player.getByRole('img', { name: /번 프레임/ })
  const overlays = [stage.locator('.stage-title'), stage.locator('.stage-meta'), stage.locator('.stage-actual')]
  const buttons = player.getByRole('group', { name: '배율' }).getByRole('button')
  const labels = await buttons.allTextContents()
  expect(labels.length).toBeGreaterThan(0)

  for (const label of labels) {
    const button = buttons.filter({ hasText: label })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    const scale = Number.parseInt(label, 10)
    const c = await box(canvas)
    expect(c.width).toBe((frameSize + 2) * scale)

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

  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games, godotPath: null, last: { gameId: 'sprite-lab', tab: 'assets', item: 'knight' } }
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

test('64px frames: every 배율 fits the stage, overlays stay off the sprite', async () => {
  const settings = JSON.parse(readFileSync(join(root, 'sprite-lab', '.workbench', 'settings.json'), 'utf8')) as {
    frameWidth: number
    frameHeight: number
  }
  expect([settings.frameWidth, settings.frameHeight]).toEqual([64, 64])
  await expect(page.getByRole('heading', { name: 'knight' })).toBeVisible()
  await page.getByRole('row', { name: /attack/ }).click()
  await checkScales('sprite-lab', 64)
})

test('32px frames keep 4배 / 6배 / 8배, all clear of the overlays', async () => {
  await page.getByRole('button', { name: /Pixel Knights/ }).click()
  await page.getByRole('region', { name: '캐릭터 목록' }).getByRole('button', { name: /knight/ }).click()
  await expect(page.getByText(/^32×32 · /)).toBeVisible()
  await page.getByRole('row', { name: /attack/ }).click()
  expect(await checkScales('pixel-knights', 32)).toEqual(['4배', '6배', '8배'])
})
