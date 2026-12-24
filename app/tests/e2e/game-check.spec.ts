// 게임 검사 (W209): what the app already knows to be off, as pictures; a card opens where it is put right.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { captureDir } from '../fixtures/test-run'
import { MANUAL_AGENTS } from './agents-off'

const SHOTS = captureDir('WB_SHOTS', 'shots', join(__dirname, '../..'))

let root: string, game: string, app: ElectronApplication | undefined, page: Page

function character(name: string, role: string, [width, height]: [number, number], color: [number, number, number]): void {
  const png = new PNG({ width, height, fill: true })
  for (let i = 0; i < png.data.length; i += 4) png.data.set([...color, 255], i)
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '기준그림.png'), PNG.sync.write(png))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', role, displayName: name, motions: { 기준그림: { frameWidth: width, frameHeight: height, frameCount: 1, fps: 1, loop: false } } }))
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-game-check-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="Check"\n')
  writeFileSync(join(game, 'game.gd'), 'const HERO := "assets/characters/hero"\nconst BAT := "assets/characters/bat"\n')
  writeFileSync(join(game, 'game.gpl'), 'GIMP Palette\nName: Game\n10 20 30 a\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: 'game.gpl' }))
  // 40px, the height of a person in this game: 32px × 1.25.
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32, characterHeightRatio: 1.25 }))
  character('hero', 'player', [20, 40], [10, 20, 30])
  character('bat', 'enemy', [30, 40], [200, 20, 30])
  character('spare', 'enemy', [16, 24], [10, 20, 30])
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'check', path: game, name: 'Check', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'check', tab: 'cleanup', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await menu()
  await expect(page.getByRole('button', { name: '다시 검사' })).toBeEnabled()
})
test.afterEach(async () => {
  await app?.close()
  app = undefined
  rmSync(root, { recursive: true, force: true })
})

const menu = () => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true }).click()
const check = () => page.getByRole('region', { name: '게임 검사' })
const card = (id: string) => check().locator(`[data-check="${id}"]`)

test('the height line lies on the head of a character exactly that tall, and the hero walks beside another', async () => {
  const sizes = check().getByRole('region', { name: '크기 견주기' })
  await expect(sizes.getByText('기준 키 40px')).toBeVisible()
  const top = async (selector: string) => (await sizes.locator(selector).first().boundingBox())!
  const [line, hero, bat] = [await top('.gc-line'), await top('.gc-hero img'), await top('[aria-label="bat 40px"] img')]
  expect(Math.abs(line.y - hero.y)).toBeLessThanOrEqual(1)
  expect(Math.abs(line.y - bat.y)).toBeLessThanOrEqual(1)
  expect(Math.abs(hero.y + hero.height - bat.y - bat.height)).toBeLessThanOrEqual(1)

  await page.screenshot({ path: join(SHOTS, 'game-check.png') })
  await page.mouse.move(hero.x + 10, hero.y + 20)
  await page.mouse.down()
  await page.mouse.move(bat.x + bat.width + 10, hero.y + 20, { steps: 5 })
  await page.mouse.up()
  const moved = await top('.gc-hero img')
  expect(Math.abs(moved.x - (bat.x + bat.width))).toBeLessThanOrEqual(2)
  await sizes.getByRole('button', { name: 'hero 옮기기' }).press('ArrowLeft')
  await expect.poll(async () => (await top('.gc-hero img')).x).toBeCloseTo(moved.x - 16, 0)
})

test('a card opens where it is put right and the way back leads here', async () => {
  await expect(check().locator('.gc-card')).toHaveCount(2)
  await expect(card('palette:bat')).toContainText('팔레트에 없는 색이 1가지 있습니다.')
  await card('palette:bat').locator('.gc-open').click()
  await expect(page.getByRole('region', { name: '자동 검사' })).toContainText('팔레트')
  await page.getByRole('button', { name: '캐릭터 무대', exact: true }).click()
  await page.getByRole('button', { name: '게임 검사', exact: true }).click()
  await expect(card('unused:asset/spare')).toContainText('쓰지 않습니다')

  // Fixed on disk: the card goes by itself.
  character('bat', 'enemy', [30, 40], [10, 20, 30])
  await expect(card('palette:bat')).toHaveCount(0)
})

test('「그대로 둠」 folds a card away, survives a restart of the screen, comes back with ⌘Z and leaves no trace', async () => {
  const file = join(game, '.workbench/judgments.json')
  expect(existsSync(file)).toBe(false)
  await card('palette:bat').getByRole('button', { name: 'bat 그대로 둠' }).click()
  await expect(check().getByText('그대로 둔 것 1').first()).toBeVisible()
  expect((JSON.parse(readFileSync(file, 'utf8')) as { kept: unknown }).kept).toEqual({ 'palette:bat': '#c8141e' })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '정리', exact: true }).click()
  await menu()
  await expect(check().locator('.gc-put [data-check="palette:bat"]')).toHaveCount(1)
  await page.getByRole('button', { name: '다시 검사' }).click()
  await expect(page.getByRole('button', { name: '다시 검사' })).toBeEnabled()
  await check().locator('.gc-put > summary').click()
  await check().getByRole('button', { name: 'bat 다시 알리기' }).click()
  await expect(check().locator('.gc-put')).toHaveCount(0)
  await page.keyboard.press('Meta+z')
  await expect(check().locator('.gc-put')).toHaveCount(1)
  await page.keyboard.press('Meta+z')
  await expect(check().locator('.gc-put')).toHaveCount(0)
  expect(JSON.parse(readFileSync(file, 'utf8'))).not.toHaveProperty('kept')
})

/** Holds the answers of an app call, each read when it was asked for, until let go. */
async function hold(channel: string): Promise<{ asked: () => Promise<number>; letGo: () => Promise<void> }> {
  await app!.evaluate(({ ipcMain }, name) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> })._invokeHandlers
    const answer = handlers.get(name)!
    const held = { asked: 0, letGo: () => undefined as void }
    const free = new Promise<void>((resolve) => { held.letGo = resolve })
    Object.assign(globalThis, { [`held ${name}`]: held })
    handlers.set(name, async (...args) => {
      const result = await answer(...args)
      held.asked++
      await free
      return result
    })
  }, channel)
  return {
    asked: () => app!.evaluate((_, name) => (Reflect.get(globalThis, `held ${name}`) as { asked: number }).asked, channel),
    letGo: () => app!.evaluate((_, name) => (Reflect.get(globalThis, `held ${name}`) as { letGo: () => void }).letGo(), channel)
  }
}

test('a look that read the kept cards before a change does not bring the old ones back', async () => {
  const overview = await hold(IPC.assetOverview)
  await page.getByRole('button', { name: '다시 검사' }).click()
  await expect.poll(overview.asked).toBe(1)
  await card('palette:bat').getByRole('button', { name: 'bat 그대로 둠' }).click()
  await expect(check().locator('.gc-put')).toHaveCount(1)
  await overview.letGo()
  await expect(page.getByRole('button', { name: '다시 검사' })).toBeEnabled()
  await expect(check().locator('.gc-put [data-check="palette:bat"]')).toHaveCount(1)
})

test('⌘Z twice in a row takes back two changes, even before the first is saved', async () => {
  await card('palette:bat').getByRole('button', { name: 'bat 그대로 둠' }).click()
  await card('unused:asset/spare').getByRole('button', { name: 'spare 그대로 둠' }).click()
  await expect(check().locator('.gc-put .gc-card')).toHaveCount(2)
  const saving = await hold(IPC.setGameCheckKept)
  await page.keyboard.press('Meta+z')
  await page.keyboard.press('Meta+z')
  await expect.poll(saving.asked).toBeGreaterThan(0)
  await saving.letGo()
  await expect(check().locator('.gc-put')).toHaveCount(0)
  await expect(check().locator('.gc-group .gc-card')).toHaveCount(2)
  expect(JSON.parse(readFileSync(join(game, '.workbench/judgments.json'), 'utf8'))).not.toHaveProperty('kept')
})
