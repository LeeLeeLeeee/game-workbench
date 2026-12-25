import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { CharacterSettings } from '../../src/shared/characterSettings'
import { launchApp } from '../fixtures/launch'

// 「이동 미리보기」 of a body on its feet: its stride and where it is hit are pulled on the picture; a road and closed cells there are only tried.

let root = '', game = ''
let app: ElectronApplication, page: Page
const settingsFile = (): string => join(game, 'workbench-characters.json')
const saved = (): CharacterSettings => (JSON.parse(readFileSync(settingsFile(), 'utf8')) as { characters: Record<string, CharacterSettings> }).characters.bug
const stage = (): Locator => page.locator('.cs-stage')
const button = (name: string | RegExp): Locator => stage().getByRole('button', { name, exact: typeof name === 'string' })
const stride = (): Locator => button(/^다음에 디딜 자리/)
const corner = (name: string): Locator => button(new RegExp(`^맞는 범위 ${name} 모서리`))
const floor = (): Locator => stage().locator('.cs-road')
const drawn = (): Promise<string> => floor().evaluate((node) => (node as HTMLCanvasElement).toDataURL())

function legs(count: number): object[] {
  return Array.from({ length: count }, (_, leg) => {
    const x = count === 2 ? 14 : Math.round(23 - Math.floor(leg / 2) * 18 / (count / 2 - 1)), left = leg % 2 === 0
    return { hip: [x, left ? 5 : 14], foot: [x + (x > 14 ? 4 : x < 14 ? -4 : 0), left ? -8 : 27], bend: left ? 1 : -1 }
  })
}
function picture(width: number, height: number, inside: (x: number, y: number) => boolean, color: [number, number, number]): Buffer {
  const png = new PNG({ width, height })
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (inside(x, y)) png.data.set([...color, 255], (y * width + x) * 4)
  return PNG.sync.write(png)
}

async function open(count = 6, size: [number, number] = [1280, 800], view = 'top-down'): Promise<void> {
  writeFileSync(join(game, 'assets/characters/bug/asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '벌레', role: 'enemy',
    trail: { kind: 'walk', count, stride: 12, body: { width: 28, height: 20 }, head: { width: 12, height: 6, front: [1, 3], back: [10, 3] }, tail: { width: 12, height: 6, front: [1, 2], back: [11, 2] }, legs: legs(count) },
    motions: { 대기: { frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: true, hurtboxes: [{ id: 'mine', from: 0, to: 0, box: { x: -6, y: -20, width: 12, height: 20 } }] } } }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 32 }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const [window] = BrowserWindow.getAllWindows(); window.setMinimumSize(600, 400); window.setContentSize(w, h) }, size)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText('벌레', { exact: true }).first().click()
  await expect(button('달려 보기')).toBeVisible()
}
async function pull(handle: Locator, dx: number, dy: number, drop = true): Promise<void> {
  const box = (await handle.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2)
  await page.mouse.move(x + dx, y + dy)
  if (drop) await page.mouse.up()
}
async function draw(points: [number, number][]): Promise<void> {
  const area = (await stage().boundingBox())!
  await page.mouse.move(area.x + points[0][0], area.y + points[0][1])
  await page.mouse.down()
  for (const [x, y] of points.slice(1)) await page.mouse.move(area.x + x, area.y + y, { steps: 4 })
  await page.mouse.up()
}
/** The middle of the body on the stage, by the corners of where it is hit. */
async function middle(): Promise<[number, number]> {
  const area = (await stage().boundingBox())!, a = (await corner('왼쪽 위').boundingBox())!, b = (await corner('오른쪽 아래').boundingBox())!
  return [(a.x + b.x + b.width) / 2 - area.x, (a.y + b.y + b.height) / 2 - area.y]
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-walk-try-'))
  game = join(root, 'game')
  const dir = join(game, 'assets/characters/bug')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '대기.png'), picture(32, 32, (x, y) => Math.hypot(x - 15.5, y - 15.5) < 13, [150, 90, 60]))
  writeFileSync(join(dir, 'trail-body.png'), picture(28, 20, (x, y) => ((x - 13.5) / 14) ** 2 + ((y - 9.5) / 9.5) ** 2 < 1 && !(x > 21 && x < 24 && Math.abs(Math.abs(y - 9.5) - 3.5) < 1.2), [225, 150, 90]))
  writeFileSync(join(dir, 'trail-head.png'), picture(12, 6, (_x, y) => y > 0 && y < 5, [200, 110, 70]))
  writeFileSync(join(dir, 'trail-tail.png'), picture(12, 6, (x, y) => Math.abs(y - 2) < 2.4 - x * 0.12, [240, 200, 130]))
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { bug: { speed: 160 } } }))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10, view: 'top' }))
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

for (const width of [1280, 900]) test(`보폭과 맞는 범위를 그림에서 끌어 바꾸고 되돌린다 (${width})`, async () => {
  await open(6, [width, 800])
  await button('이동 미리보기').click()
  await expect(stride()).toHaveAccessibleName(/보폭 12px/)
  await page.screenshot({ path: test.info().outputPath('plain.png'), scale: 'css' })
  await pull(stride(), 30, 0, false)
  await expect(stride()).not.toHaveAccessibleName(/보폭 12px/)
  expect(saved()).toEqual({ speed: 160 })
  await page.mouse.up()
  await expect.poll(() => saved().trail?.stride).toBeGreaterThan(12)
  expect(saved().trail).not.toHaveProperty('count')
  await button('되돌리기').click()
  await expect.poll(saved).toEqual({ speed: 160 })
  await button('다시 하기').click()
  await expect.poll(() => saved().trail?.stride).toBeGreaterThan(12)
  // No farther than the legs reach, however large a number is typed.
  await button(/^보폭 /).click()
  await page.keyboard.type('200')
  await page.keyboard.press('Enter')
  await expect(button(/^보폭 .*다리가 닿는 끝/)).toBeVisible()
  expect(saved().trail!.stride).toBeLessThan(60)
  await stride().press('ArrowLeft')
  await expect(button(/^보폭 .*다리가 닿는 끝/)).toHaveCount(0)
  await pull(corner('오른쪽 아래'), 20, 12)
  await expect.poll(() => saved().trail?.walkBox?.slice(0, 2)).toEqual([-14, -10])
  expect(saved().trail).not.toHaveProperty('box')
  await page.screenshot({ path: test.info().outputPath('changed.png'), scale: 'css' })
  await button('처음 값으로').click()
  await expect.poll(saved).toEqual({ speed: 160 })
})

test('뱀일 때 정한 몸통 수와 머리 범위는 보행에 쓰지 않고, 처음 값으로 돌려도 남는다', async () => {
  const asSnake = { enabled: true, count: 5, box: [-6, -5, 14, 7] as [number, number, number, number] }
  writeFileSync(settingsFile(), JSON.stringify({ version: 1, characters: { bug: { speed: 160, trail: asSnake } } }))
  await open()
  await button('이동 미리보기').click()
  await expect(corner('왼쪽 위')).toHaveAccessibleName(/28 × 20px/)
  await expect(button('처음 값으로')).toBeDisabled()
  await pull(corner('오른쪽 아래'), 20, 12)
  await expect.poll(() => saved().trail?.walkBox?.slice(0, 2)).toEqual([-14, -10])
  await stride().press('ArrowRight')
  await expect.poll(() => saved().trail?.stride).toBe(13)
  expect(saved().trail).toMatchObject(asSnake)
  await button('처음 값으로').click()
  await expect.poll(saved).toEqual({ speed: 160, trail: asSnake })
})

for (const count of [2, 4, 6, 8]) test(`${count}족이 그린 길을 걷고 끝에서 발을 내려놓는다`, async () => {
  await open(count)
  await button('이동 미리보기').click()
  const before = readFileSync(settingsFile(), 'utf8')
  await draw([[420, 330], [620, 330], [700, 420], [560, 480]])
  await expect(button('멈추기')).toBeVisible()
  await page.waitForTimeout(500)
  await page.screenshot({ path: test.info().outputPath('walking.png'), scale: 'css' })
  await expect(button('움직이기')).toBeVisible({ timeout: 10_000 })
  const [x, y] = await middle()
  expect(Math.abs(x - 560)).toBeLessThan(8)
  expect(Math.abs(y - 480)).toBeLessThan(8)
  await page.screenshot({ path: test.info().outputPath('stopped.png'), scale: 'css' })
  expect(readFileSync(settingsFile(), 'utf8')).toBe(before)
})

test('바닥을 누르면 장애물이 놓이고, 몸은 그 앞에서 멈춘다', async () => {
  await open()
  await button('이동 미리보기').click()
  const before = readFileSync(settingsFile(), 'utf8')
  await draw([[420, 330], [800, 330]])
  await expect(button('움직이기')).toBeVisible({ timeout: 10_000 })
  await expect(button('장애물 치우기')).toBeDisabled()
  const plain = await drawn()
  await floor().click({ position: { x: 610, y: 330 } })
  await expect(button('장애물 치우기')).toBeEnabled()
  expect(await drawn()).not.toBe(plain)
  // The body stood past the cell just closed: its feet stay, and the next walk from the start ends before the cell.
  await button('처음부터').click()
  await expect(stage().getByText('장애물에 막혀 멈췄습니다')).toBeVisible({ timeout: 10_000 })
  expect((await middle())[0]).toBeLessThan(612)
  await page.screenshot({ path: test.info().outputPath('blocked.png'), scale: 'css' })
  // Pressed again it is open, and nothing of it is saved.
  await floor().click({ position: { x: 610, y: 330 } })
  await expect(button('장애물 치우기')).toBeDisabled()
  expect(readFileSync(settingsFile(), 'utf8')).toBe(before)
})

test('켜면 게임이 무엇으로 맞는지 보행에 맞게 말한다', async () => {
  await open()
  await button('이동 미리보기').click()
  await button('다리로 걷기').click()
  await expect(page.getByText('동작마다 정한 맞는 범위 대신 몸통의 주황색 범위로 맞습니다.')).toBeVisible()
  await page.getByRole('button', { name: '이대로 켜기' }).click()
  await expect.poll(saved).toEqual({ speed: 160, trail: { enabled: true } })
  await button('이동 미리보기').click()
  await expect(page.getByText(/발을 디디며 걷고, 몸통만 맞습니다/)).toBeVisible()
})

test('쿼터뷰에서는 이동 미리보기가 없다', async () => {
  await open(6, [1280, 800], 'quarter')
  await expect(button('이동 미리보기')).toHaveCount(0)
})

test('옛 실행 애드온에서는 다리로 걷기를 켜면 업데이트를 안내한다', async () => {
  const addon = join(game, 'addons/workbench_play')
  mkdirSync(addon, { recursive: true })
  writeFileSync(join(addon, 'map.gd'), 'extends Node2D\nconst TRAIL_API := 1\n')
  writeFileSync(settingsFile(), JSON.stringify({ version: 1, characters: { bug: { trail: { enabled: true } } } }))
  await open()
  await expect(page.locator('.cs-notice').filter({ hasText: '절차적 보행' })).toContainText('새 실행 애드온 필요')
})
