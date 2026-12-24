import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import { launchApp } from '../fixtures/launch'

// 스킬 장면을 GIF로 저장(W203): the range is pulled on the timeline, and what is saved is drawn anew without guide lines.

let root = '', game = '', saved = ''
let app: ElectronApplication, page: Page

function paint(file: string, width: number, height: number, color: (x: number, y: number) => readonly [number, number, number] | null): void {
  const png = new PNG({ width, height })
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const at = color(x, y); if (at) png.data.set([...at, 255], (y * width + x) * 4) }
  writeFileSync(file, PNG.sync.write(png))
}
function character(name: string, displayName: string, role: string): void {
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  const motions = Object.entries({ 기준그림: 1, 대기: 2, 공격: 4 }).map(([motion, frames]) => {
    // Another color in each cut, so every cut is another picture.
    paint(join(dir, `${motion}.png`), 48 * frames, 48, (x) => x % 48 >= 12 && x % 48 < 36 ? [200, 90, 60 + Math.floor(x / 48) * 20] : null)
    return [motion, { frameWidth: 48, frameHeight: 48, frameCount: frames, durations: Array<number>(frames).fill(100), loop: motion === '대기' }]
  })
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName, role, motions: Object.fromEntries(motions) }))
}
function room(color: (x: number, y: number) => readonly [number, number, number]): void {
  const dir = join(game, 'assets/characters/cave')
  mkdirSync(dir, { recursive: true })
  paint(join(dir, 'map-preview.png'), 640, 320, color)
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'map', displayName: '굴', motions: { 'map-preview': { frameWidth: 640, frameHeight: 320, frameCount: 1 } } }))
  writeFileSync(join(dir, 'map.json'), JSON.stringify({ version: 2, view: 'side', tileSize: 32, size: [20, 10], preview: { size: [640, 320], origin: [0, 0] },
    pass: Array.from({ length: 10 }, (_, y) => (y < 8 ? '.' : '#').repeat(20)), props: [], exits: [], actors: [{ asset: 'hunter', at: [160, 256], tag: 'player' }] }))
}

const stage = (): Locator => page.locator('.ss-root')
const panel = (): Locator => stage().getByRole('complementary', { name: 'GIF로 저장' })
const end = (name: string): Locator => stage().getByRole('slider', { name: `GIF ${name}` })

async function launch(): Promise<void> {
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }, filePath) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 900)
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog
  }, saved)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
  await page.getByRole('button', { name: /베기/ }).first().click()
  await expect(stage().locator('.ss-said')).not.toBeEmpty()
  await stage().getByRole('button', { name: 'GIF로 저장' }).click()
  await expect(panel()).toContainText(/그림 \d+장/)
}
/** The size in the header, and each frame's time in hundredths of a second. */
function readGif(): { size: [number, number]; delays: number[] } {
  const bytes = readFileSync(saved), delays: number[] = []
  for (let at = bytes.indexOf(Buffer.from([0x21, 0xf9, 4])); at >= 0; at = bytes.indexOf(Buffer.from([0x21, 0xf9, 4]), at + 8)) delays.push(bytes.readUInt16LE(at + 4))
  return { size: [bytes.readUInt16LE(6), bytes.readUInt16LE(8)], delays }
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-skill-gif-'))
  game = join(root, 'game')
  saved = join(root, 'saved.gif')
  character('hunter', '사냥꾼', 'player')
  character('spear', '창병', 'enemy')
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify(skillDefinition(newSkill('slash', '베기', 'hunter', '공격', 4, 1, 'melee'))))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false }, last: { gameId: 'fixture', tab: 'skills', item: null } }))
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('시간줄에서 구간을 끌고 크기를 골라 저장한다. 스킬 파일은 그대로다', async () => {
  const file = join(game, 'assets/skills/slash/skill.json'), before = readFileSync(file, 'utf8')
  await launch()
  const cut = (index: number): Promise<{ x: number; y: number; width: number; height: number } | null> => stage().locator('.st-cut').nth(index).boundingBox()
  const to = (await end('끝').boundingBox())!, third = (await cut(2))!
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2)
  await page.mouse.down()
  // Let go near the edge: the end goes onto it.
  await page.mouse.move(third.x + third.width + 9, to.y + 4, { steps: 4 })
  await page.mouse.up()
  await expect(end('끝')).toHaveAttribute('aria-valuenow', '300')
  await end('시작').press('ArrowRight')
  await expect(end('시작')).toHaveAttribute('aria-valuenow', '100')
  // The ends do not pass each other.
  await end('시작').press('Shift+ArrowRight')
  await expect(end('시작')).toHaveAttribute('aria-valuenow', '200')
  await end('시작').press('ArrowLeft')

  const size = /(\d+) × (\d+)px/
  await panel().getByRole('button', { name: '1배' }).click()
  const [, width, height] = size.exec((await panel().textContent())!)!.map(Number)
  await panel().getByRole('button', { name: '4배' }).click()
  await expect(panel()).toContainText(`${width * 4} × ${height * 4}px`)
  await expect(panel()).toContainText(/그림 \d+장/)
  await panel().getByRole('button', { name: 'GIF로 저장' }).click()
  await expect(panel().getByRole('status')).toContainText('저장했습니다')
  const gif = readGif()
  expect(gif.size).toEqual([width * 4, height * 4])
  // Two cuts of 0.1초, and the stop at the hit.
  const shown = Number(/([\d.]+)초/.exec((await panel().textContent())!)![1])
  expect(Math.abs(gif.delays.reduce((sum, one) => sum + one, 0) / 100 - shown)).toBeLessThanOrEqual(0.01)
  expect(Math.min(...gif.delays)).toBeGreaterThanOrEqual(2)
  expect(readFileSync(file, 'utf8')).toBe(before)

  await panel().getByRole('button', { name: '닫기' }).click()
  await expect(end('끝')).toHaveCount(0)
  await expect(stage().locator('[data-box]').first()).toBeVisible()
})

test('저장하는 동안 닫거나 값을 바꾸면 그 결과를 버린다', async () => {
  await launch()
  const save = panel().getByRole('button', { name: 'GIF로 저장' })
  // Both presses at once, before the file can be ready.
  const saveThen = (name: string): Promise<void> => panel().evaluate((node, other) => {
    const button = (text: string): HTMLButtonElement => [...node.querySelectorAll('button')].find((one) => one.textContent === text)!
    button('GIF로 저장').click()
    button(other).click()
  }, name)
  await saveThen('4배')
  await expect(save).toBeEnabled()
  await page.waitForTimeout(1500)
  expect(existsSync(saved)).toBe(false)
  await expect(panel().getByRole('status')).toHaveCount(0)
  await saveThen('닫기')
  await expect(panel()).toHaveCount(0)
  await page.waitForTimeout(1500)
  expect(existsSync(saved)).toBe(false)

  await stage().getByRole('button', { name: 'GIF로 저장' }).click()
  await expect(save).toBeEnabled()
  await save.click()
  await expect(panel().getByRole('status')).toContainText('저장했습니다')
  expect(existsSync(saved)).toBe(true)
})

test('방 배경을 넣고 저장하고, 배경의 색이 넘치면 까닭을 알리고 배경을 빼면 저장된다', async () => {
  room((x, y) => [Math.floor(x / 40) * 10, Math.floor(y / 40) * 20, 90])
  await launch()
  await expect(panel().getByRole('button', { name: '넣기' })).toHaveAttribute('aria-pressed', 'true')
  await panel().getByRole('button', { name: 'GIF로 저장' }).click()
  await expect(panel().getByRole('status')).toContainText('저장했습니다')
  await app.close()
  rmSync(saved)

  room((x, y) => [x % 256, y % 256, 90])
  await launch()
  await panel().getByRole('button', { name: 'GIF로 저장' }).click()
  await expect(panel().getByRole('alert')).toContainText(/1번 컷에서 한 그림의 색이 \d+개라 저장할 수 없습니다.*방 배경의 색이 많기 때문입니다/)
  expect(existsSync(saved)).toBe(false)
  await panel().getByRole('button', { name: '배경 빼기' }).click()
  await expect(panel().getByRole('button', { name: '빼기', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(panel()).toContainText(/그림 \d+장/)
  await panel().getByRole('button', { name: 'GIF로 저장' }).click()
  await expect(panel().getByRole('status')).toContainText('저장했습니다')
  expect(readGif().delays.length).toBeGreaterThan(3)
})
