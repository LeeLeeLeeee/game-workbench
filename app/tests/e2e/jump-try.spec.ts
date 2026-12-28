import { fixtureEffect } from '../fixtures/action-effect'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { CharacterSettings } from '../../src/shared/characterSettings'
import { launchApp } from '../fixtures/launch'

// 「뛰어 보기」: the hero jumps on the stage, and its jump is set by dragging on the curve. This game has no room, so it is the plain floor.

let root = '', game = ''
let app: ElectronApplication, page: Page
const stage = (): Locator => page.locator('.cs-stage')
const button = (name: string | RegExp): Locator => stage().getByRole('button', { name, exact: typeof name === 'string' })
const jump = (): CharacterSettings['jump'] => (JSON.parse(readFileSync(join(game, 'workbench-characters.json'), 'utf8')) as { characters: Record<string, CharacterSettings> }).characters.hunter?.jump
const lift = (): Promise<number> => stage().evaluate((node) => parseFloat(node.style.getPropertyValue('--lift')))

async function open(view: 'side' | 'top', size: [number, number] = [1280, 800]): Promise<void> {
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 32 }))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10, view }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const [window] = BrowserWindow.getAllWindows(); window.setMinimumSize(600, 400); window.setContentSize(w, h) }, size)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText('사냥꾼', { exact: true }).first().click()
  await expect(button('달려 보기')).toBeVisible()
}
async function pull(handle: Locator, dx: number, dy: number): Promise<void> {
  const box = (await handle.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2)
  await page.mouse.move(x + dx, y + dy)
  await page.mouse.up()
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-jump-try-'))
  game = join(root, 'game')
  const dir = join(game, 'assets/characters/hunter')
  mkdirSync(dir, { recursive: true })
  const png = new PNG({ width: 32, height: 64 })
  for (let y = 4; y < 64; y++) for (let x = 8; x < 24; x++) png.data.set([200, 90, 60, 255], (y * 32 + x) * 4)
  writeFileSync(join(dir, '대기.png'), PNG.sync.write(png))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '사냥꾼', role: 'player', motions: { 대기: { frameWidth: 32, frameHeight: 64, frameCount: 1, durations: [100], loop: true } } }))
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { hunter: { speed: 160 } } }))
  mkdirSync(join(game, '.workbench'))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'assets', item: null } }))
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('곡선을 끌고 숫자를 쳐서 점프를 바꾸고, 출발값과 되돌리기로 돌아온다', async () => {
  await open('side')
  await button('뛰어 보기').click()
  await expect(button('뛰어 보기')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('보통')).toHaveAttribute('aria-pressed', 'true')
  // Two screen px to one of the game: a cell is 64px, and a tenth of a second 32px.
  await pull(button(/^점프 높이 3.25칸, 오르는/), 32, -32)
  await expect.poll(jump).toEqual({ cells: 3.75, riseMs: 500 })
  await expect(button('가볍게')).toHaveAttribute('aria-pressed', 'true')
  await button(/^점프 높이 3.75칸, 눌러서/).click()
  await page.keyboard.type('5')
  await page.keyboard.press('Enter')
  await expect.poll(jump).toEqual({ cells: 5, riseMs: 500 })
  await button('되돌리기').click()
  await expect.poll(jump).toEqual({ cells: 3.75, riseMs: 500 })
  await button('보통').click()
  await expect.poll(jump).toBeUndefined()
})

for (const width of [1280, 900]) test(`단추를 누른 뒤에도 Space로 뛰고, 너그러운 점프는 켜서 끈다 (${width})`, async () => {
  await open('side', [width, 800])
  await button('뛰어 보기').click()
  await page.keyboard.down('Space')
  await expect.poll(lift, { intervals: [20] }).toBeLessThan(-60)
  await page.keyboard.up('Space')
  await expect.poll(lift).toBe(0)

  for (const name of ['벗어난 뒤에도 뛰기', '착지 직전에 받기', '짧게 누르면 낮게']) await button(name).click()
  await expect.poll(jump).toEqual({ lateMs: 100, earlyMs: 100, lowCells: 1.5 })
  // The button just pressed is not pressed again: the hero jumps.
  await page.keyboard.down('Space')
  await expect.poll(lift, { intervals: [20] }).toBeLessThan(-60)
  await page.keyboard.up('Space')
  expect(jump()).toEqual({ lateMs: 100, earlyMs: 100, lowCells: 1.5 })
  await expect.poll(lift).toBe(0)

  await pull(button(/^짧게 눌렀을 때의 높이/), 0, -48)
  await expect.poll(() => jump()?.lowCells).toBeGreaterThan(1.5)
  await pull(button(/^착지 전에 누른 점프/), 0, -30)
  await expect.poll(() => jump()?.earlyMs).toBeGreaterThan(100)
  const [chip, ...handles] = await Promise.all([stage().locator('.cs-jump-chip').boundingBox(), ...(await stage().locator('.cs-grip-jump').all()).map((grip) => grip.boundingBox())])
  for (const [index, a] of handles.entries()) for (const b of [chip, ...handles.slice(index + 1)]) {
    expect(Math.abs(a!.x + a!.width / 2 - b!.x - b!.width / 2) >= (b === chip ? b!.width / 2 + 9 : 28) || Math.abs(a!.y + a!.height / 2 - b!.y - b!.height / 2) >= (b === chip ? b!.height / 2 + 9 : 28)).toBe(true)
  }
  await page.screenshot({ path: test.info().outputPath('eased.png'), scale: 'css' })

  // It runs by itself, and only the jump is pressed.
  await button('달려 보기').click()
  await page.keyboard.press('Space')
  await expect.poll(lift, { intervals: [20] }).toBeLessThan(-20)
  await expect(button('멈추기')).toBeVisible()
  await button('짧게 누르면 낮게 보기').click()
  await expect(button('달려 보기')).toBeVisible()
  await expect.poll(lift, { intervals: [20] }).toBeLessThan(-20)
})

test('위에서 본 게임과 적에게는 「뛰어 보기」가 없다', async () => {
  await open('top')
  await expect(button('뛰어 보기')).toHaveCount(0)
  await app.close()
  await open('side')
  await expect(button('뛰어 보기')).toBeVisible()
  await page.getByRole('group', { name: '게임 역할' }).getByRole('button', { name: '적', exact: true }).click()
  await expect(button('뛰어 보기')).toHaveCount(0)
})

test('착지 이펙트는 옆모습 주인공의 착지에서 고른다', async () => {
  fixtureEffect(game)
  await open('side')
  await page.locator('[data-state="land"]').click()
  await page.getByRole('button', { name: /착지 이펙트/ }).click()
  await expect(page.getByText(/1.5칸 이상/)).toBeVisible()
  await button('뛰어 보기').click({ trial: true })
  await page.screenshot({ path: test.info().outputPath('land.png') })
  await page.getByRole('button', { name: '별', exact: true }).click()
  await expect.poll(() => JSON.parse(readFileSync(join(game, 'workbench-characters.json'), 'utf8')).characters.hunter.landEffect).toBe('burst')
  await button('뛰어 보기').click()
  await page.keyboard.down('Space')
  await expect.poll(lift, { intervals: [20] }).toBeLessThan(-60)
  await expect.poll(lift).toBe(0)
  await page.keyboard.up('Space')
})
