// W208: a notice is a row under the top menu. It covers no button, and nothing being dragged slips when it comes.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { createBlankRoom, openRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import { launchApp } from '../fixtures/launch'
import { readPlacement } from '../fixtures/rooms'
import { captureDir } from '../fixtures/test-run'
import { MANUAL_AGENTS } from './agents-off'

const SHOTS = captureDir('WB_SHOTS', 'shots', join(__dirname, '..', '..'))
let root = '', game = ''
let app: ElectronApplication, page: Page

function character(name: string, role: string, motions: Record<string, number>): void {
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  const made = Object.entries(motions).map(([motion, frames]) => {
    const png = new PNG({ width: 32 * frames, height: 32 })
    for (let i = 0; i < png.width * 32; i++) if (i % 32 > 7 && i % 32 < 24) png.data.set([200, 90, 60, 255], i * 4)
    writeFileSync(join(dir, `${motion}.png`), PNG.sync.write(png))
    return [motion, { frameWidth: 32, frameHeight: 32, frameCount: frames, durations: Array<number>(frames).fill(100), loop: false }]
  })
  writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', displayName: name, role, motions: Object.fromEntries(made) }))
}
const skill = (): SkillFile => JSON.parse(readFileSync(join(game, 'assets/skills/slash/skill.json'), 'utf8')) as SkillFile
const places = () => JSON.parse(readFileSync(join(game, 'workbench-rooms.json'), 'utf8')).rooms as Record<string, [number, number]>

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-notices-'))
  game = join(root, 'game')
  character('hunter', 'player', { 기준그림: 1, 공격: 4 })
  character('spear', 'enemy', { 기준그림: 1, 공격: 4 })
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify(skillDefinition({ ...newSkill('slash', '베기', 'hunter', '공격', 4, 1, 'melee'), activeEnd: 2,
    hitboxes: [{ id: 'near', from: 1, to: 2, group: 1, box: { x: 4, y: -30, width: 30, height: 20 } }] })))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  for (const door of ['right', 'left'] as const) {
    const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 17] }, door)
    if (!made.ok) throw new Error(made.message)
  }
  const { revision, placement } = openRoom(game, 'room')
  const result = saveRoom(game, 'room', randomUUID(), revision, { ...placement, actors: [{ asset: 'spear', at: [200, 240], scale: 1, tag: 'enemy', order: 0 }], feet: { spear: [16, 32] } }, false)
  if (!result.ok) throw new Error(result.message)
  writeFileSync(join(game, 'workbench-rooms.json'), JSON.stringify({ version: 1, rooms: { room: [0, 0], room_2: [700, 0] } }))
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'g', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'g', tab: 'assets', item: null } }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  await expect(page.getByRole('main', { name: '에셋 목록' })).toBeVisible()
})
test.afterAll(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

/** What another app hands to this one. */
const send = (open: object) => app.evaluate(({ app }, open) => { app.emit('second-instance', {}, [], '', { open }) }, open)
const notice = () => page.locator('.shell-notice')
/** A request that is refused, so all it does is bring a notice. */
const refuse = () => send({ screen: 'game', folder: root })
async function close(): Promise<void> {
  await notice().getByRole('button', { name: '닫기' }).click()
  await expect(notice()).toHaveCount(0)
}
const middle = async (locator: Locator): Promise<[number, number]> => {
  const box = (await locator.boundingBox())!
  return [box.x + box.width / 2, box.y + box.height / 2]
}
/** Pulls by this much; `during` runs with the button still held, halfway. */
async function pull([x, y]: [number, number], dx: number, dy: number, during?: () => Promise<void>): Promise<void> {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 })
  await during?.()
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
}
/** The notice waits for the hand to let go. */
const noticeWhileHeld = async (): Promise<void> => {
  await refuse()
  await page.waitForTimeout(400)
  await expect(notice()).toHaveCount(0)
}
/** Buttons whose middle is under something of the notices, or that no longer fit in the window. */
const covered = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.body button')].filter((button) => {
  const box = button.getBoundingClientRect()
  if (!box.width || !button.checkVisibility()) return false
  return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('.shell-notice')
}).map((button) => button.textContent))

test('no menu has a button under a notice, and each screen still ends at the window', async () => {
  await refuse()
  await expect(notice()).toContainText('목록에 없는 게임')
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  for (const name of ['할 일', '에셋', '방', '스킬·이펙트', '검사', '정리']) {
    await menu.getByRole('button', { name }).click()
    await expect(page.locator('.body h1, .body h2').first()).toBeVisible()
    expect(await covered(), name).toEqual([])
    const [bar, body, screen] = await page.evaluate(() => ['.shell-notice', '.body', '.body > :last-child'].map((part) => {
      const { top, bottom } = document.querySelector(part)!.getBoundingClientRect()
      return [top, bottom]
    }))
    expect(bar[0], name).toBe(44)
    expect(body, name).toEqual([bar[1], 900])
    expect(screen[1], name).toBeLessThanOrEqual(900)
    await page.screenshot({ path: join(SHOTS, `notice-${name.replace('·', '-')}.png`) })
  }
  await menu.getByRole('button', { name: '에셋' }).click()
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click({ trial: true, timeout: 5000 })
  await close()
})

test('a room dragged on the game map lands where it is let go, whether a notice comes, stays or goes', async () => {
  await send({ screen: 'game', folder: game })
  const map = page.getByRole('region', { name: '이 게임의 방' })
  const room = map.locator('[data-map-id="room-room_2"]')
  await expect(room).toBeVisible()
  // Holds the zoom, which otherwise follows where the rooms are.
  await map.getByRole('button', { name: '크게', exact: true }).click()
  const width = (await room.boundingBox())!.width
  const step = 80 * 480 / width
  const drag = async (dy: number, during?: () => Promise<void>) => {
    const before = places().room_2
    await pull(await middle(room), 80, dy, during)
    await expect.poll(() => places().room_2).not.toEqual(before)
    const moved = places().room_2
    expect(Math.abs(moved[0] - before[0] - step)).toBeLessThan(3)
    expect(Math.abs(moved[1] - before[1] - dy * 480 / width)).toBeLessThan(3)
  }
  await drag(60, noticeWhileHeld)
  await expect(notice()).toBeVisible()
  await drag(-60)
  await close()
  await drag(40)
})

test('a character dragged in a room moves by what the hand moved', async () => {
  await send({ screen: 'game', folder: game, room: 'room' })
  const editor = page.getByRole('region', { name: '방 편집', exact: true })
  const canvas = editor.getByLabel('방 칸 편집')
  await expect(canvas).toBeVisible()
  const x = () => readPlacement(game, 'room').actors[0].at[0]
  const scale = async () => (await canvas.boundingBox())!.width / 480
  const drag = async (by: number, during?: () => Promise<void>) => {
    const before = x(), box = (await canvas.boundingBox())!, zoom = await scale()
    await pull([box.x + before * zoom, box.y + 226 * zoom], by * zoom, 0, during)
    await expect.poll(x).not.toBe(before)
    expect(Math.abs(x() - before - by)).toBeLessThanOrEqual(1)
  }
  await drag(64, noticeWhileHeld)
  await expect(notice()).toBeVisible()
  await expect(canvas).toBeVisible()
  await drag(-48)
  await page.screenshot({ path: join(SHOTS, 'notice-room.png') })
  await close()
  await drag(32)
})

test('a hit box pulled on the skill stage grows by what the hand moved', async () => {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트' }).click()
  await page.getByRole('button', { name: /베기/ }).first().click()
  const stage = page.locator('.ss-root')
  await expect(stage.locator('.ss-said')).not.toBeEmpty()
  await stage.locator('[data-box=near]').click()
  await page.keyboard.press('Escape')
  const knob = stage.locator('[data-knob="corner-10"]')
  const grow = async (during?: () => Promise<void>) => {
    const before = skill().hitboxes![0].box.width
    await pull(await middle(knob), 40, 0, during)
    await expect.poll(() => skill().hitboxes![0].box.width).not.toBe(before)
    return skill().hitboxes![0].box.width - before
  }
  const plain = await grow()
  expect(Math.abs(await grow(noticeWhileHeld) - plain)).toBeLessThanOrEqual(1)
  await expect(notice()).toBeVisible()
  const zoomed = await grow()
  expect(zoomed).toBeGreaterThan(0)
  await page.screenshot({ path: join(SHOTS, 'notice-skill.png') })
  await close()
  expect(Math.abs(await grow() - plain)).toBeLessThanOrEqual(1)
})
