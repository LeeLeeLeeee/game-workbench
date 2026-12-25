import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { CharacterSettings } from '../../src/shared/characterSettings'
import { launchApp } from '../fixtures/launch'

// 「이동 미리보기」: a snake seen from above. Its length and where it is hit are pulled on the picture; a road drawn there is only tried.

let root = '', game = ''
let app: ElectronApplication, page: Page
const settingsFile = (): string => join(game, 'workbench-characters.json')
const saved = (): CharacterSettings => (JSON.parse(readFileSync(settingsFile(), 'utf8')) as { characters: Record<string, CharacterSettings> }).characters.snake
const stage = (): Locator => page.locator('.cs-stage')
const button = (name: string | RegExp): Locator => stage().getByRole('button', { name, exact: typeof name === 'string' })
const tail = (): Locator => button(/^꼬리, 몸통/)
const corner = (name: string): Locator => button(new RegExp(`^맞는 범위 ${name} 모서리`))

const snake = { kind: 'snake', count: 9, head: { width: 32, height: 32, back: [2, 16] }, body: { width: 20, height: 16, front: [18, 8], back: [2, 8] }, tail: { width: 20, height: 16, front: [18, 8] } }

function picture(width: number, height: number, inside: (x: number, y: number) => boolean, color: [number, number, number]): Buffer {
  const png = new PNG({ width, height })
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (inside(x, y)) png.data.set([...color, 255], (y * width + x) * 4)
  return PNG.sync.write(png)
}

async function open(view: 'top-down' | 'quarter' | 'side' = 'top-down', size: [number, number] = [1280, 800]): Promise<void> {
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 32 }))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10, view: view === 'side' ? 'side' : 'top' }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const [window] = BrowserWindow.getAllWindows(); window.setMinimumSize(600, 400); window.setContentSize(w, h) }, size)
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
  await page.getByText('초록뱀', { exact: true }).first().click()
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

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-trail-try-'))
  game = join(root, 'game')
  const dir = join(game, 'assets/characters/snake')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '대기.png'), picture(32, 32, (x, y) => Math.hypot(x - 15.5, y - 15.5) < 13, [40, 150, 120]))
  writeFileSync(join(dir, 'trail-head.png'), picture(32, 32, (x, y) => Math.hypot(x - 15.5, y - 15.5) < 15 && !(x > 19 && x < 24 && Math.abs(Math.abs(y - 15.5) - 7) < 2), [110, 225, 180]))
  writeFileSync(join(dir, 'trail-body.png'), picture(20, 16, (x, y) => y > 0 && y < 15 && !(x > 8 && x < 12), [60, 190, 150]))
  writeFileSync(join(dir, 'trail-tail.png'), picture(20, 16, (x, y) => Math.abs(y - 7.5) < x * 0.4, [40, 150, 120]))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: '초록뱀', role: 'enemy', trail: snake,
    motions: { 대기: { frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: true, hurtboxes: [{ id: 'mine', from: 0, to: 0, box: { x: -6, y: -20, width: 12, height: 20 } }] } } }))
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { snake: { speed: 160 } } }))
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

for (const width of [1280, 900]) test(`꼬리와 모서리를 끌어 바꾸고 되돌린다 (${width})`, async () => {
  await open('top-down', [width, 800])
  const layout = readFileSync(join(game, 'assets/characters/snake/asset.json'), 'utf8')
  await button('이동 미리보기').click()
  await expect(tail()).toHaveAccessibleName(/몸통 9마디/)
  await expect(stage().locator('.cs-band').first()).toBeHidden()
  await page.screenshot({ path: test.info().outputPath('plain.png'), scale: 'css' })

  // Up along the first straight stretch the body gets shorter, and only the end of the drag is saved.
  const before = (await tail().boundingBox())!
  await pull(tail(), 0, -64, false)
  await expect(tail()).not.toHaveAccessibleName(/몸통 9마디/)
  expect(saved()).toEqual({ speed: 160 })
  await page.mouse.up()
  await expect.poll(() => saved().trail?.count).toBeLessThan(9)
  expect(saved().trail?.enabled).toBe(false)
  expect((await tail().boundingBox())!.y).toBeLessThan(before.y - 40)
  await button('되돌리기').click()
  await expect.poll(saved).toEqual({ speed: 160 })
  await expect(tail()).toHaveAccessibleName(/몸통 9마디/)
  await button('다시 하기').click()
  await expect.poll(() => saved().trail?.count).toBeLessThan(9)

  await pull(corner('오른쪽 아래'), 20, 12)
  await expect.poll(() => saved().trail?.box?.slice(0, 2)).toEqual([-16, -16])
  expect(saved().trail!.box![2]).toBeGreaterThan(16)
  expect(saved().trail!.box![3]).toBeGreaterThan(16)
  await corner('왼쪽 위').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(() => saved().trail?.box?.[0]).toBe(-11)
  // The number is typed on the picture, and one too big stops at the most.
  await button(/^몸통 수/).click()
  await page.keyboard.type('40')
  await page.keyboard.press('Enter')
  await expect.poll(() => saved().trail?.count).toBe(15)
  await page.screenshot({ path: test.info().outputPath('changed.png'), scale: 'css' })
  expect(readFileSync(join(game, 'assets/characters/snake/asset.json'), 'utf8')).toBe(layout)
})

test('빈 바닥에 그린 길을 한 번 따라가고, 길은 저장하지 않는다', async () => {
  await open()
  await button('이동 미리보기').click()
  await expect(button('기본 길')).toBeDisabled()
  const before = readFileSync(settingsFile(), 'utf8'), area = (await stage().boundingBox())!
  await page.mouse.move(area.x + 420, area.y + 330)
  await page.mouse.down()
  for (const [x, y] of [[520, 330], [620, 330], [700, 380], [700, 420]]) await page.mouse.move(area.x + x, area.y + y, { steps: 4 })
  await page.mouse.up()
  await expect(button('멈추기')).toBeVisible()
  // It stops by itself at the end of the road, with its head there.
  await expect(button('움직이기')).toBeVisible()
  const leftTop = (await corner('왼쪽 위').boundingBox())!, rightBottom = (await corner('오른쪽 아래').boundingBox())!
  expect(Math.abs((leftTop.x + rightBottom.x + rightBottom.width) / 2 - area.x - 700)).toBeLessThan(8)
  expect(Math.abs((leftTop.y + rightBottom.y + rightBottom.height) / 2 - area.y - 420)).toBeLessThan(8)
  await page.screenshot({ path: test.info().outputPath('drawn.png'), scale: 'css' })
  await button('움직이기').click()
  await expect(button('멈추기')).toBeVisible()
  await stage().locator('.cs-road').click({ position: { x: 300, y: 600 } })
  await expect(button('움직이기')).toBeVisible()
  // The road is no step to take back.
  await expect(button('되돌리기')).toBeDisabled()
  await button('기본 길').click()
  await expect(button('기본 길')).toBeDisabled()
  expect(readFileSync(settingsFile(), 'utf8')).toBe(before)
})

/** Which side of the head its eyes are on, 12 screen px from its middle: they are holes in the picture, so no head color shows there. */
const looks = async (): Promise<'left' | 'right' | 'aside'> => {
  const area = (await stage().boundingBox())!, a = (await corner('왼쪽 위').boundingBox())!, b = (await corner('오른쪽 아래').boundingBox())!
  const x = (a.x + b.x + b.width) / 2 - area.x, y = (a.y + b.y + b.height) / 2 - area.y
  return stage().locator('.cs-road').evaluate((node, [x, y]) => {
    const ctx = (node as HTMLCanvasElement).getContext('2d')!, dpr = window.devicePixelRatio
    const eye = (side: number): boolean => [-16, 16].every((down) => ctx.getImageData(Math.round((x + side * 12) * dpr), Math.round((y + down) * dpr), 1, 1).data[1] < 150)
    return eye(-1) ? 'left' : eye(1) ? 'right' : 'aside'
  }, [x, y] as const)
}
/** Draws to the right and a little back, so that the road ends inside the turn. */
async function turnBack(back: number): Promise<void> {
  const area = (await stage().boundingBox())!
  await page.mouse.move(area.x + 420, area.y + 440)
  await page.mouse.down()
  await page.mouse.move(area.x + 500, area.y + 440)
  await page.mouse.move(area.x + 500 - back, area.y + 440)
  await page.mouse.up()
}

test('되도는 중에 길이 끝나면 멈춘 채로 머리를 마저 돌린다', async () => {
  await open()
  await button('이동 미리보기').click()
  await turnBack(10)
  await expect(button('멈추기')).toBeVisible()
  await expect(button('움직이기')).toBeVisible()
  expect(await looks()).toBe('left')
  // It is tried again from the start, where it looks ahead.
  await button('처음부터').click()
  await expect(button('움직이기')).toBeVisible()
  expect(await looks()).toBe('left')
  await page.screenshot({ path: test.info().outputPath('turned.png'), scale: 'css' })
})

test('되도는 중에 사람이 멈추면 머리도 그대로 서 있고, 손잡이는 바로 잡힌다', async () => {
  writeFileSync(settingsFile(), JSON.stringify({ version: 1, characters: { snake: { speed: 20 } } }))
  await open()
  await button('이동 미리보기').click()
  await turnBack(60)
  // Back by more than 4px and less than the neck is long, the head is on its way round.
  await stage().evaluate((node) => new Promise<void>((done) => {
    let most = 0
    const look = (): void => {
      const at = parseFloat(node.querySelector<HTMLElement>('.cs-corner')!.style.left)
      most = Math.max(most, at)
      if (most - at < 8) { requestAnimationFrame(look); return }
      [...node.querySelectorAll('button')].find((item) => item.textContent === '멈추기')!.click()
      done()
    }
    look()
  }))
  await expect(button('움직이기')).toBeVisible()
  const picture = (): Promise<string> => stage().locator('.cs-road').evaluate((node) => (node as HTMLCanvasElement).toDataURL())
  const stopped = await picture()
  expect(await looks()).toBe('aside')
  await page.waitForTimeout(500)
  expect(await picture()).toBe(stopped)
  await tail().press('ArrowLeft')
  await expect.poll(() => saved().trail?.count).toBe(8)
  expect(await looks()).toBe('aside')
})

test('짧은 길의 처음에서도, 움직이는 동안에도 꼬리를 끌어 늘리고 줄인다', async () => {
  await open()
  await button('이동 미리보기').click()
  const area = (await stage().boundingBox())!, edge = area.x + 60, y = area.y + 400
  // Too short, and too near the box: neither makes a road.
  await page.mouse.move(area.x + 640, y)
  await page.mouse.down()
  await page.mouse.move(area.x + 660, y)
  await page.mouse.up()
  await expect(button('기본 길')).toBeDisabled()
  await page.mouse.move(edge, y)
  await page.mouse.down()
  await page.mouse.move(edge + 50, y, { steps: 5 })
  await page.mouse.up()
  await expect(button('기본 길')).toBeEnabled()
  await expect(button('움직이기')).toBeVisible()
  const grip = (await tail().boundingBox())!
  expect(grip.x).toBeGreaterThan(area.x)
  expect(grip.y).toBeGreaterThan(area.y)
  await page.screenshot({ path: test.info().outputPath('short.png'), scale: 'css' })
  const end = async (bodies: number): Promise<{ x: number; y: number }> => {
    for (let now = Number(/(\d+)마디/.exec((await tail().getAttribute('aria-label'))!)![1]); now !== bodies; now += Math.sign(bodies - now)) {
      await tail().press(bodies > now ? 'ArrowRight' : 'ArrowLeft')
      await expect(tail()).toHaveAccessibleName(new RegExp(`몸통 ${now + Math.sign(bodies - now)}마디`))
    }
    return (await tail().boundingBox())!
  }
  const long = await end(12), short = await end(5)
  await pull(tail(), long.x - short.x, long.y - short.y)
  await expect.poll(() => saved().trail?.count).toBeGreaterThan(5)
  await button('처음 크기로').click()
  await expect.poll(saved).toEqual({ speed: 160 })
  await button('기본 길').click()
  await button('움직이기').click()
  const from = (await tail().boundingBox())!
  await expect.poll(async () => Math.abs((await tail().boundingBox())!.x - from.x) + Math.abs((await tail().boundingBox())!.y - from.y)).toBeGreaterThan(20)
  await tail().press('ArrowLeft')
  await expect(button('움직이기')).toBeVisible()
  await expect.poll(() => saved().trail?.count).toBe(8)
})

test('켜기 전에 정해 둔 맞는 범위를 알리고, 언제든 기본 동작으로 돌아간다', async () => {
  const file = join(game, 'assets/characters/snake/asset.json'), asset = JSON.parse(readFileSync(file, 'utf8')) as { motions: Record<string, unknown> }
  asset.motions['걷기'] = { frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: true }
  writeFileSync(file, JSON.stringify(asset))
  writeFileSync(join(game, 'assets/characters/snake/걷기.png'), picture(32, 32, (x) => x > 4 && x < 28, [40, 150, 120]))
  writeFileSync(settingsFile(), JSON.stringify({ version: 1, characters: { snake: { speed: 160, weapon: 'sword' } } }))
  const layout = readFileSync(file, 'utf8')
  await open()
  await button('이동 미리보기').click()
  await expect(button('기본 동작')).toHaveAttribute('aria-pressed', 'true')
  await button('지나온 길 따라가기').click()
  const asks = page.getByRole('dialog', { name: '지나온 길 따라가기' })
  await expect(asks).toContainText('동작마다 정한 맞는 범위')
  await expect(asks).toContainText('동작 그림 대신')
  await expect(asks).toContainText('무기는 앞쪽에 물고 머리를 따라 돕니다')
  await page.screenshot({ path: test.info().outputPath('ask.png'), scale: 'css' })
  await page.keyboard.press('Escape')
  await expect(asks).toHaveCount(0)
  expect(saved().trail).toBeUndefined()
  await button('지나온 길 따라가기').click()
  await asks.getByRole('button', { name: '이대로 켜기' }).click()
  await expect.poll(() => saved().trail).toEqual({ enabled: true })
  await expect(button('지나온 길 따라가기')).toHaveAttribute('aria-pressed', 'true')
  await button('기본 동작').click()
  await expect.poll(saved).toEqual({ speed: 160, weapon: 'sword' })
  expect(readFileSync(file, 'utf8')).toBe(layout)
  await button('이동 미리보기').click()
  await expect(button('달려 보기')).toBeVisible()
})

test('그림이 없어지면 기본 동작으로 움직인다고 알린다', async () => {
  rmSync(join(game, 'assets/characters/snake/trail-tail.png'))
  writeFileSync(settingsFile(), JSON.stringify({ version: 1, characters: { snake: { trail: { enabled: true, count: 7 } } } }))
  await open()
  await expect(page.getByRole('alert').filter({ hasText: '게임에서는 기본 동작으로 움직입니다' })).toContainText('꼬리')
  await expect(button('이동 미리보기')).toHaveCount(0)
  expect(saved().trail).toEqual({ enabled: true, count: 7 })
})

test('쿼터뷰에서도 그린 길을 따라가고, 꼬리와 모서리를 끌어 바꾼다', async () => {
  await open('quarter')
  await button('이동 미리보기').click()
  await expect(stage().getByText('발밑 기준')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('plain.png'), scale: 'css' })
  const area = (await stage().boundingBox())!
  await page.mouse.move(area.x + 420, area.y + 300)
  await page.mouse.down()
  for (const [x, y] of [[640, 300], [760, 400], [560, 470]]) await page.mouse.move(area.x + x, area.y + y, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(900)
  await page.screenshot({ path: test.info().outputPath('following.png'), scale: 'css' })
  await expect(button('움직이기')).toBeVisible({ timeout: 15_000 })
  await page.screenshot({ path: test.info().outputPath('stopped.png'), scale: 'css' })
  expect(saved()).toEqual({ speed: 160 })
  await tail().press('ArrowRight')
  await expect.poll(() => saved().trail?.count).toBe(10)
  await pull(corner('오른쪽 아래'), 12, 12)
  await expect.poll(() => saved().trail?.box?.[2]).toBeGreaterThan(16)
})

test('옆뷰에서는 바닥을 기어가다 돌아서고, 들었다 놓으면 떨어져 눕는다', async () => {
  await open('side')
  await button('이동 미리보기').click()
  await expect(tail()).toHaveAccessibleName(/몸통 9마디/)
  await page.screenshot({ path: test.info().outputPath('plain.png'), scale: 'css' })
  await pull(tail(), 120, 0)
  await expect.poll(() => saved().trail?.count).toBeLessThan(9)
  await button('처음 크기로').click()
  await expect.poll(saved).toEqual({ speed: 160 })

  const head = async (): Promise<{ x: number; y: number }> => { const box = (await corner('왼쪽 위').boundingBox())!; return { x: box.x, y: box.y } }, stood = await head()
  await button('움직이기').click()
  let most = 0
  await expect.poll(async () => { const { x } = await head(); most = Math.max(most, x); return most - x }, { timeout: 20_000, intervals: [50] }).toBeGreaterThan(30)
  await page.screenshot({ path: test.info().outputPath('turned.png'), scale: 'css' })
  await button('멈추기').click()
  await button('떨어뜨리기').click()
  await expect.poll(async () => (await head()).y).toBeLessThan(stood.y - 40)
  await page.screenshot({ path: test.info().outputPath('falling.png'), scale: 'css' })
  await expect(button('움직이기')).toBeVisible({ timeout: 10_000 })
  await page.screenshot({ path: test.info().outputPath('landed.png'), scale: 'css' })
  expect(Math.abs((await head()).y - stood.y)).toBeLessThan(1)
  expect(saved()).toEqual({ speed: 160 })
})

for (const view of ['quarter', 'side'] as const) test(`시점을 모르는 실행 애드온에서는 뱀을 켜면 업데이트를 안내한다 (${view})`, async () => {
  const addon = join(game, 'addons/workbench_play')
  mkdirSync(addon, { recursive: true })
  writeFileSync(join(addon, 'map.gd'), 'extends Node2D\nconst TRAIL_API := 1\nconst WALK_API := 1\n')
  writeFileSync(settingsFile(), JSON.stringify({ version: 1, characters: { snake: { trail: { enabled: true } } } }))
  await open(view)
  await expect(page.locator('.cs-notice').filter({ hasText: '새 실행 애드온 필요' })).toBeVisible()
  await button('이동 미리보기').click()
  await expect(tail()).toBeVisible()
})

test('옛 실행 애드온에서는 뱀을 켜면 업데이트를 안내한다', async () => {
  const addon = join(game, 'addons/workbench_play')
  mkdirSync(addon, { recursive: true })
  writeFileSync(join(addon, 'map.gd'), 'extends Node2D\n')
  writeFileSync(settingsFile(), JSON.stringify({ version: 1, characters: { snake: { trail: { enabled: true } } } }))
  await open()
  await expect(page.locator('.cs-notice').filter({ hasText: '뱀의 경로 따라가기' })).toContainText('새 실행 애드온 필요')
})
