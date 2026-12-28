import { writeMapOutput } from '../../src/shared/maker/map'
import { bakeEffect } from '../../src/main/assets/effectBake'
import { newEffectLayer } from '../../src/shared/playAssets'
import { roomCellFoot } from '../../src/shared/maker/room'
import type { CameraView } from '../../src/shared/maker/kinds'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { createBlankRoom, openRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { launchApp } from '../fixtures/launch'
import { readPlacement } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

// W214: a goal for a room, chosen on the room itself, and several items placed as decorations at once.
test.describe.configure({ mode: 'parallel' })

let root = '', game = '', name = ''
let app: ElectronApplication | null = null
let page: Page

function picture(width: number, height: number, cuts: number[][]): Buffer {
  const png = new PNG({ width: width * cuts.length, height })
  for (let i = 0; i < png.width * height; i++) png.data.set([...cuts[Math.floor((i % png.width) / width)], 255], i * 4)
  return PNG.sync.write(png)
}
function wave(ms: number): Buffer {
  const rate = 8000, frames = Math.round(rate * ms / 1000), bytes = Buffer.alloc(44 + frames * 2)
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36); bytes.writeUInt32LE(frames * 2, 40)
  return bytes
}
const CUTS = [[200, 10, 10], [10, 200, 10], [10, 10, 200]]
function asset(id: string, files: Record<string, string | Buffer>): void {
  const dir = join(game, 'assets/characters', id)
  mkdirSync(dir, { recursive: true })
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(dir, file), bytes)
}
function prop(id: string, displayName: string, moves: boolean): void {
  asset(id, {
    [`${id}.png`]: picture(16, 24, [[180, 140, 60]]), ...(moves && { 'prop.animation.png': picture(16, 24, CUTS) }),
    'prop.json': JSON.stringify({ footprint: [1, 1], tileSize: 16, anchor: [8, 24], collision: { x: 3, y: 21, width: 10, height: 3 },
      ...(moves && { animation: { sheet: 'prop.animation.png', frameCount: 3, durations: [200, 200, 200], loop: false } }) }),
    'asset.json': JSON.stringify({ version: 1, kind: 'prop', displayName, motions: { [id]: { frameWidth: 16, frameHeight: 24, frameCount: 1 } } })
  })
}

const room = () => page.getByRole('region', { name: '방 편집', exact: true })
const button = (label: string | RegExp) => room().getByRole('button', { name: label, ...typeof label === 'string' && { exact: true } })
const tool = (label: string) => page.getByRole('group', { name: '방 편집 도구' }).getByRole('button', { name: label, exact: true })
const goalDock = () => room().getByRole('region', { name: '방 목표' })
const together = () => room().getByRole('group', { name: '함께 고른 것' }).or(room().getByRole('dialog', { name: '함께 고른 것' })).or(room().getByLabel('함께 고른 것'))
const saved = () => readPlacement(game, name)
const starts = (): Promise<number> => page.evaluate(() => (window as unknown as { heard: number }).heard)
async function at(x: number, y: number): Promise<[number, number]> {
  const box = (await room().getByLabel('방 칸 편집').boundingBox())!
  return [box.x + x * 16 + 8, box.y + y * 16 + 8]
}
async function drag(from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...await at(...from))
  await page.mouse.down()
  await page.mouse.move(...await at(...to), { steps: 6 })
  await page.mouse.up()
}
const shot = (file: string) => page.screenshot({ path: test.info().outputPath(file) })

function arrivalAssets(): void {
  asset('box', {
    'box.png': picture(16, 20, [[180, 140, 60]]),
    'box.animation.png': picture(16, 20, [...CUTS, CUTS[0]]),
    'prop.json': JSON.stringify({ footprint: [1, 1], tileSize: 16, anchor: [8, 20],
      animation: { sheet: 'box.animation.png', frameCount: 4, durations: [100, 100, 100, 100], loop: false },
      states: { flipped: { file: 'states/flipped.png' } } }),
    'asset.json': JSON.stringify({ version: 1, kind: 'prop', displayName: '도시락', motions: { box: { frameWidth: 16, frameHeight: 20, frameCount: 1 } } })
  })
  const box = join(game, 'assets/characters/box/states')
  mkdirSync(box)
  writeFileSync(join(box, 'flipped.png'), picture(16, 20, [[30, 200, 180]]))
  const burst = join(game, 'assets/effects/burst')
  mkdirSync(join(burst, 'layers'), { recursive: true })
  writeFileSync(join(burst, 'layers/star.png'), picture(16, 16, CUTS))
  const layer = newEffectLayer('star', { style: 'sheet', sheet: { file: 'layers/star.png', frameWidth: 16, frameHeight: 16,
    frameCount: 3, durations: [300, 300, 300], loop: false, anchor: { x: 8, y: 8 } } })
  writeFileSync(join(burst, 'effect.json'), JSON.stringify({ version: 2, id: 'burst', name: '별', layers: [{ ...layer, lasts: 'once' }] }))
  expect(bakeEffect(game, { effectId: 'burst', seed: 1, sampleMs: 20 })).toMatchObject({ ok: true })
}

async function setup(arrival?: CameraView, variant?: 'props' | 'blocked' | 'edge' | 'full' | 'large') {
  const view = arrival ?? 'side'
  root = mkdtempSync(join(tmpdir(), 'wb-room-goal-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 16 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  asset('gear', { 'gear.png': picture(16, 16, [[250, 250, 250]]), 'gear.animation.png': picture(16, 16, CUTS),
    'item.json': JSON.stringify({ size: 16, grip: null, animation: { sheet: 'gear.animation.png', frameCount: 3, durations: [100, 100, 100], loop: true } }),
    'asset.json': JSON.stringify({ version: 1, kind: 'item', displayName: '태엽', motions: {} }) })
  prop('tower_clock', '시계탑', true)
  prop('wall_clock', '벽시계', false)
  const sounds = variant === 'full' ? ['시계방의 밤', '째깍째깍', '태엽 줍기', '다 모음'] : ['종소리']
  for (const [i, label] of sounds.entries()) {
    const id = `sound-${i + 1}`, dir = join(game, 'assets/sounds', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'source.wav'), wave(300))
    writeFileSync(join(dir, 'sound.json'), JSON.stringify({ version: 1, id, name: label, file: 'source.wav', loop: true }))
  }
  const made = createBlankRoom(game, { view, tileSize: 16, size: [30, 14] }, 'right')
  if (!made.ok) throw new Error(made.message)
  name = made.room
  if (arrival || variant === 'props') arrivalAssets()
  const { revision, placement } = openRoom(game, name)
  const result = saveRoom(game, name, randomUUID(), revision, arrival ? writeMapOutput({
    ...placement, exits: [{ id: 'out', cell: [variant === 'edge' ? 0 : 22, 11], end: true }], props: [{ name: 'box', x: 18, y: 11, order: 2 }],
    ...(variant === 'full' && {
      items: [{ asset: 'gear', at: roomCellFoot(placement, [5, 11]), order: 3 }],
      pickupSound: { sound: 'sound-3', volume: 60 },
      goal: { item: 'gear', count: 1, area: [16, 10, 3, 2] as [number, number, number, number], showMs: 2000,
        collectedSound: { sound: 'sound-4', volume: 60 }, prop: 2, hide: true, hideMs: 200, effect: 'burst', sound: 'sound-1' }
    }),
    ...(variant === 'blocked' && { goal: { item: null, count: 0, prop: 2, state: 'flipped', area: [18, 11, 1, 1] as [number, number, number, number] } }),
    actors: [{ asset: '@hero', tag: 'player', at: roomCellFoot(placement, [10, 11]), order: 1, scale: 1 }]
  }, { box: [1, 1] }) : variant === 'props' ? { ...placement, footShadows: true,
    props: [{ name: 'wall_clock', x: 6, y: 7 }, { name: 'wall_clock', x: 15, y: 7, facing: 'left', noFootShadow: true },
      { name: 'wall_clock', x: 23, y: 7 }, { name: 'tower_clock', x: 25, y: 11 }],
    items: [{ asset: 'gear', at: roomCellFoot(placement, [4, 11]), order: 4 }],
    exits: [{ ...placement.exits[0], opens: 'switch', switch: 0, arrival: { prop: 2 } }],
    effects: [{ asset: 'burst', at: roomCellFoot(placement, [3, 4]), when: 'prop', prop: 0, order: 5, front: false, repeat: false }],
    goal: { item: null, count: 0, area: [24, 10, 3, 2], prop: 3 }
  } : { ...placement, nextOrder: 20,
    ...(variant === 'large' && { task: { fell: 12000, seconds: 7200, end: 'win' as const } }),
    items: [3, 5, 7, 9, 11].map((x, order) => ({ asset: 'gear', at: [x * 16 + 8, 12 * 16], order })),
    // Without an order, as rooms made before it was written.
    props: [{ name: 'wall_clock', x: 25, y: 11 }, { name: 'tower_clock', x: 22, y: 11 }] }, false)
  if (!result.ok) throw new Error(result.message)
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'fixture', tab: 'assets', item: null } }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  // Counts what Web Audio was asked to start; whether it was audible is not claimed.
  await page.addInitScript(() => {
    localStorage.setItem('wb.room.zoom', '1')
    const counted = window as unknown as { heard: number }
    counted.heard = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) { counted.heard++; start.apply(this, args) }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${name}"]`).click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
}
test.afterEach(async () => {
  await app?.close()
  app = null
  rmSync(root, { recursive: true, force: true })
})

test('처치 수와 시간을 저장하고 버티기를 제한 시간으로 바꾼 뒤 목표를 뺀다', async () => {
  await setup()
  await tool('목표').click()
  await room().getByRole('checkbox', { name: '쓰러뜨리기', exact: true }).check()
  const count = room().getByRole('spinbutton', { name: '쓰러뜨릴 수' })
  const end = room().getByRole('combobox', { name: '목표를 이루면' })
  await count.fill('10000')
  await expect(end).toBeDisabled()
  await count.fill('40')
  await expect(end).toBeEnabled()
  expect(saved().task).toBeUndefined()
  await button('안에 끝내기').click()
  const time = room().getByRole('spinbutton', { name: '목표 시간' })
  await time.fill('12')
  await time.press('Enter')
  await expect.poll(() => saved().task).toEqual({ fell: 40, seconds: 12, end: 'lose' })
  await button('버티기').click()
  await time.fill('')
  await time.pressSequentially('45')
  await expect.poll(() => saved().task).toEqual({ fell: 40, seconds: 12, end: 'win' })
  await time.press('Tab')
  await expect.poll(() => saved().task?.seconds).toBe(45)
  await button('되돌리기').click()
  await expect.poll(() => saved().task?.seconds).toBe(12)
  await time.fill('3600')
  await time.press('Enter')
  await expect(time).toHaveValue('12')
  await time.fill('45')
  await time.press('Enter')
  await expect.poll(() => saved().task).toEqual({ fell: 40, seconds: 45, end: 'win' })
  await expect(room().getByText(/목표에 40마리 모자라요/)).toBeVisible()
  await button('안에 끝내기').click()
  await expect.poll(() => saved().task).toEqual({ fell: 40, seconds: 45, end: 'lose' })
  await button('목표 빼기').click()
  await expect.poll(() => saved().task).toBeUndefined()
})

test('옛 방의 처치 수와 시간이 한계를 넘어도 다른 조건을 바꿀 때 그대로 둔다', async () => {
  await setup(undefined, 'large')
  await tool('목표').click()
  const count = room().getByRole('spinbutton', { name: '쓰러뜨릴 수' })
  await expect(count).toHaveValue('12000')
  await expect(room().getByRole('spinbutton', { name: '목표 시간' })).toHaveValue('7200')
  await count.click()
  await button('안에 끝내기').click()
  await expect.poll(() => saved().task).toEqual({ fell: 12000, seconds: 7200, end: 'lose' })
})

test('1280×800에서 다 모은 소리와 도착 연출을 모두 정해도 목표 패널이 넘치지 않는다', async () => {
  await setup('side', 'full')
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
  await tool('목표').click()
  await expect(goalDock().getByRole('combobox', { name: '사라지는 시간' })).toHaveValue('200')
  await expect(goalDock().getByRole('button', { name: '성공 연출 미리 보기' })).toBeEnabled()
  await expect(goalDock().getByRole('button', { name: '다 모음', pressed: true })).toHaveCount(1)
  await expect(goalDock().getByRole('button', { name: '별', pressed: true })).toHaveCount(1)
  const dock = room().locator('.room-dock')
  expect(await dock.evaluate(el => [el, ...el.querySelectorAll('.room-picks')]
    .filter(part => part.scrollWidth > part.clientWidth || part.scrollHeight > part.clientHeight)
    .map(part => part.getAttribute('aria-label') ?? part.className))).toEqual([])
})

test('방에서 태엽을 누르고 도착할 곳을 끌고 시계탑을 눌러 목표를 만들고, 연출을 미리 본다', async () => {
  await setup()
  expect(saved().goal).toBeUndefined()
  await tool('목표').click()
  // The room stays where it is while the goal fills in.
  const place = await at(5, 11)
  await button(/^목표 추가/).click()
  await page.mouse.click(...await at(5, 11))
  await expect(goalDock()).toContainText('도착 범위까지 정하면 저장됨')
  expect(saved().goal).toBeUndefined()
  await drag([17, 11], [15, 10])
  await expect.poll(() => saved().goal).toEqual({ item: 'gear', count: 5, area: [15, 10, 3, 2] })
  await expect(room().locator('.room-area')).toHaveAttribute('data-area', '15,10,3,2')

  await goalDock().getByRole('button', { name: '하나 덜' }).click()
  await goalDock().getByRole('button', { name: '하나 덜' }).click()
  await expect.poll(() => saved().goal?.count).toBe(3)

  // The clock without cuts of its own is refused, the other one is marked on the stage.
  await page.mouse.click(...await at(25, 11))
  await expect(room().getByText(/「벽시계」에는 재생할 동작이 없습니다/)).toBeVisible()
  await page.mouse.click(...await at(22, 11))
  await expect.poll(() => saved().goal?.prop).toBe(1)
  expect(saved().props.map(({ order }) => order)).toEqual([0, 1])
  await expect(room().getByText('성공하면 움직임', { exact: true })).toBeVisible()
  await goalDock().getByRole('group', { name: '성공 소리' }).getByRole('button', { name: '종소리' }).click()
  await expect.poll(() => saved().goal?.sound).toBe('sound-1')
  await shot('goal.png')
  expect(await at(5, 11)).toEqual(place)

  const preview = goalDock().getByRole('button', { name: '성공 연출 미리 보기' })
  const layers = room().locator('.room-layered-prop')
  const before = await layers.count(), heard = await starts()
  await preview.click()
  await expect(goalDock().getByRole('button', { name: '멈추기' })).toBeVisible()
  await expect(layers).toHaveCount(before + 1)
  // Ends by itself, a looping sound too, and the clock stands still again.
  await expect(preview).toBeVisible()
  await expect(layers).toHaveCount(before)
  expect(await starts()).toBe(heard + 1)

  for (let i = 0; i < 3; i++) await goalDock().getByRole('button', { name: '하나 더', exact: true }).click()
  await expect(goalDock()).toContainText('목표는 6개인데 방에는 5개만 있어요')
  await button('되돌리기').click()
  await expect.poll(() => saved().goal?.count).toBe(5)
  await goalDock().getByRole('button', { name: '목표 지우기' }).click()
  await expect.poll(() => saved().goal).toBeUndefined()
  await button('되돌리기').click()
  await expect.poll(() => saved().goal?.sound).toBe('sound-1')
})

test('키보드로도 모을 아이템과 도착할 곳을 정한다', async () => {
  await setup()
  await tool('목표').click()
  const board = room().getByLabel('방 칸 편집')
  const step = async (key: string, times: number) => { for (let i = 0; i < times; i++) await board.press(key) }
  await board.focus()
  await step('ArrowDown', 14)
  await step('ArrowUp', 2)
  await step('ArrowLeft', 30)
  await step('ArrowRight', 3)
  await board.press('Enter')
  await expect(goalDock()).toContainText('도착 범위까지 정하면 저장됨')
  await step('ArrowRight', 12)
  await board.press('Enter')
  await expect(room().getByText('반대쪽 칸에서 Enter · Esc 취소', { exact: false })).toBeVisible()
  await step('ArrowRight', 2)
  await step('ArrowUp', 1)
  await board.press('Enter')
  await expect.poll(() => saved().goal).toEqual({ item: 'gear', count: 5, area: [15, 10, 3, 2] })
})

test('소품을 무대와 놓은 것에서 함께 골라 뒤집고 옮기고 뺀다', async () => {
  await setup(undefined, 'props')
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
  await tool('놓기').click()
  await page.keyboard.down('Shift')
  await page.mouse.click(...await at(6, 7))
  await page.mouse.click(...await at(15, 7))
  await page.keyboard.up('Shift')
  await shot('props.png')
  const panel = together().first()
  await expect(panel).toContainText('벽시계 2개')
  await expect(panel).toContainText('보는 쪽 섞임')
  await expect(panel).toContainText('발밑 그림자 섞임')
  const list = room().getByRole('region', { name: '방에 놓은 것' })
  await button(/^놓은 것/).click()
  const clocks = list.getByRole('button', { name: /^벽시계/ })
  await clocks.first().click()
  await clocks.nth(1).click({ modifiers: ['Shift'] })
  await expect(panel).toContainText('벽시계 2개')
  await shot('list.png')
  await list.getByRole('button', { name: /같은 소품/ }).click()
  await expect(panel).toContainText('벽시계 3개')
  await panel.getByRole('button', { name: '끔', exact: true }).click()
  await expect.poll(() => saved().props.map(p => !!p.noFootShadow)).toEqual([true, true, true, false])
  await panel.getByRole('button', { name: '왼쪽', exact: true }).click()
  await expect.poll(() => saved().props.map(p => p.facing)).toEqual(['left', 'left', 'left', undefined])
  await shot('all.png')
  await drag([6, 7], [7, 8])
  const positions = () => saved().props.map(p => [p.x, p.y])
  await expect.poll(positions).toEqual([[7, 8], [16, 8], [24, 8], [25, 11]])
  await button('되돌리기').click()
  await expect.poll(positions).toEqual([[6, 7], [15, 7], [23, 7], [25, 11]])

  await clocks.first().click()
  await list.getByRole('button', { name: /^태엽/ }).click({ modifiers: ['Shift'] })
  await expect(panel).toContainText('소품 1개 · 아이템 1개')
  await expect(panel).not.toContainText(/발밑 그림자|보는 쪽|장식으로 놓기/)
  await shot('mixed.png')
  await panel.getByRole('button', { name: '오른쪽 칸으로' }).click()
  await expect.poll(() => saved().props[0].x).toBe(7)
  expect(saved().items?.[0].at).toEqual(roomCellFoot(saved(), [5, 11]))
  await panel.getByRole('button', { name: '모두 빼기' }).click()
  await expect.poll(() => saved().props.map(p => p.order)).toEqual([1, 2, 3])
  expect(saved().items ?? []).toHaveLength(0)
  // A missing switch remains missing. The next clock must never inherit its links.
  expect(saved().exits[0]).toMatchObject({ switch: 0, arrival: { prop: 2 } })
  expect(saved().effects).toMatchObject([{ when: 'prop', prop: 0 }])
  expect(saved().goal?.prop).toBe(3)
  await shot('removed.png')
  await button('되돌리기').click()
  await expect.poll(positions).toEqual([[7, 7], [15, 7], [23, 7], [25, 11]])
  expect(saved().items).toHaveLength(1)
})

test('함께 고른 것이 있을 때 방을 줄여 일부가 지워지면 고르기를 푼다', async () => {
  await setup(undefined, 'props')
  await tool('놓기').click()
  // The last clock and the gear stay picked by their places in the lists.
  await page.keyboard.down('Shift')
  await page.mouse.click(...await at(15, 7))
  await page.mouse.click(...await at(4, 11))
  await page.keyboard.up('Shift')
  await expect(together().first()).toContainText('소품 1개 · 아이템 1개')
  const edge = room().getByRole('button', { name: /^방 왼쪽 끝 · / }).or(room().getByLabel(/^방 왼쪽 끝 · /)).first()
  for (let i = 0; i < 5; i++) await edge.press('ArrowRight')
  const cut = room().getByRole('button', { name: '지우고 줄이기' })
  if (await cut.isVisible()) await cut.click()
  await expect.poll(() => saved().items?.length ?? 0).toBe(0)
  await expect(together()).toHaveCount(0)
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
})

test('Shift로 태엽 여럿을 골라 한 번에 장식으로 놓고, 하나씩도 바꾼다', async () => {
  await setup()
  await page.keyboard.down('Shift')
  await page.mouse.click(...await at(3, 11))
  await page.mouse.click(...await at(5, 11))
  await page.keyboard.up('Shift')
  await expect(together().first()).toContainText('태엽 2개')
  // Start above the group popup. Row 8 is covered by its pickup buttons.
  await page.keyboard.down('Shift')
  await drag([6, 4], [7, 11])
  await page.keyboard.up('Shift')
  await expect(together().first()).toContainText('태엽 3개')
  await shot('group.png')
  const before = saved().items!
  await together().first().getByRole('button', { name: '장식으로 놓기' }).click()
  await expect.poll(() => saved().items?.map(({ pickup, still }) => [pickup, still])).toEqual(
    [[false, true], [false, true], [false, true], [undefined, undefined], [undefined, undefined]])
  expect(saved().items?.map(({ at }) => at)).toEqual(before.map(({ at }) => at))
  await expect(room().locator('.room-layered-prop')).toHaveCount(2)

  // The goal counts only what is left to gather.
  await tool('목표').click()
  await page.mouse.click(...await at(3, 11))
  await expect(room().getByText('장식으로 놓은 아이템은 주울 수 없습니다')).toBeVisible()
  await page.mouse.click(...await at(9, 11))
  await expect(goalDock()).toContainText('방에 2개')

  // One of them moves again but stays a decoration.
  await tool('놓기').click()
  await page.mouse.click(...await at(3, 11))
  await room().getByRole('group', { name: '움직임', exact: true }).getByRole('button', { name: '원본대로' }).click()
  await expect.poll(() => { const { pickup, still } = saved().items![0]; return [pickup, still] }).toEqual([false, undefined])
  await button('되돌리기').click()
  await button('되돌리기').click()
  await expect.poll(() => saved().items).toEqual(before)
})

for (const view of ['side', 'top-down', 'quarter'] as const) test(view + ' · 모을 것 없이 도시락에 도착한다', async () => {
  await setup(view)
  await tool('목표').click()
  await button(/^목표 추가/).click()
  await button('모을 것 없음').click()
  const board = (await room().getByLabel('방 칸 편집').boundingBox())!
  const cell = (x: number, y: number): [number, number] => {
    const [left, top] = roomCellFoot(saved(), [x, y])
    return [board.x + left, board.y + top - (view === 'side' ? 8 : 0)]
  }
  await page.mouse.move(...cell(16, 10))
  await page.mouse.down()
  await page.mouse.move(...cell(18, 11), { steps: 6 })
  await page.mouse.up()
  await button(/도시락.*그림/).click()
  await goalDock().getByRole('button', { name: '별', exact: true }).click()
  await goalDock().getByRole('button', { name: '종소리' }).click()
  await goalDock().getByRole('checkbox', { name: '소품 안으로 사라지기' }).check()
  await expect.poll(() => saved().goal).toEqual({ item: null, count: 0, area: [16, 10, 3, 2], prop: 2, state: 'flipped', effect: 'burst', sound: 'sound-1', hide: true })
  const heard = await starts()
  await button('성공 연출 미리 보기').click()
  await expect(room().locator('.room-arrive-hero')).toHaveCount(1)
  await expect(room().locator('.room-arrive-effect .room-layered-prop')).toHaveCount(1)
  await shot(view + '-arrive.png')
  await expect.poll(starts).toBeGreaterThan(heard)
  await expect(button('성공 연출 미리 보기')).toBeVisible()
  await expect(room().locator('.room-arrive-hero')).toHaveCount(0)
  if (view !== 'quarter') return
  await button(/도시락.*동작/).click()
  const timing = goalDock().getByRole('combobox', { name: '사라지는 시간' })
  await expect(timing).toHaveValue('250')
  await timing.selectOption({ label: '0.2초 · 3컷 시작' })
  await expect.poll(() => saved().goal?.hideMs).toBe(200)
  await shot('timing-goal.png')
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'))
  await button('성공 연출 미리 보기').evaluate(el => (el as HTMLElement).click())
  const hero = room().locator('.room-arrive-hero')
  const color = () => room().locator('canvas.room-layered-prop').first().evaluate((el: HTMLCanvasElement) =>
    Array.from(el.getContext('2d')!.getImageData(1, 1, 1, 1).data).slice(0, 3))
  await page.clock.runFor(176)
  expect(await color()).toEqual(CUTS[1])
  await expect(hero).toHaveCSS('visibility', 'visible')
  await page.clock.runFor(48)
  expect(await color()).toEqual(CUTS[2])
  await expect(hero).toHaveCSS('visibility', 'hidden')
  await page.clock.resume()
  await expect(button('성공 연출 미리 보기')).toBeVisible()
  await button(/도시락.*그림/).click()
  await expect(timing).toHaveCount(0)
  await expect.poll(() => saved().goal?.hideMs).toBeUndefined()
})

test('옆모습의 맨 왼쪽 칸은 출입구 표시를 권하지 않는다', async () => {
  await setup('side', 'edge')
  await expect(room().getByText('출입구 표시 없음', { exact: true })).toHaveCount(0)
  await shot('timing-edge.png')
})

test('도착지를 막은 소품은 통행 확인에서 직접 열 수 있다', async () => {
  await setup('quarter', 'blocked')
  const warning = room().getByText('막힌 도착지', { exact: true })
  await expect(warning).toBeVisible()
  expect(saved().pass[11][18]).toBe('#')
  await button(/도시락.*다닐 수 있음/).click()
  await expect(warning).toHaveCount(0)
  await expect.poll(() => saved().props[0].pass).toBe('walk')
  expect(saved().pass[11][18]).toBe('.')
  expect(saved().goal?.prop).toBe(2)
})

test('게임이 끝나는 출입구에도 도착 연출을 붙였다가 뺀다', async () => {
  await setup('quarter')
  await expect(room().getByText('출입구 표시 없음', { exact: true })).toBeVisible()
  await shot('exit-plain.png')
  await button('출입구 표시 고르기').click()
  const floor = room().getByRole('group', { name: '바닥 이펙트' })
  await floor.getByRole('button', { name: '별' }).click()
  await expect.poll(() => saved().exits[0].markerEffect).toBe('burst')
  await expect(button('출입구 표시 고르기')).toHaveCount(0)
  await expect(room().locator('.room-layered-prop')).toHaveCount(1)
  await shot('exit-star.png')
  const dock = room().locator('details.room-arrive-exit')
  await dock.locator('summary').click()
  const hide = dock.getByRole('checkbox', { name: '주인공 사라지기' })
  await hide.check()
  await expect.poll(() => saved().exits[0]?.arrival).toEqual({ hide: true })
  await dock.getByRole('button', { name: '성공 연출 미리 보기' }).click()
  await expect(room().locator('.room-arrive-hero')).toHaveCount(1)
  await shot('exit-arrive.png')
  await dock.getByRole('button', { name: /도시락.*동작/ }).click()
  const timing = dock.getByRole('combobox', { name: '사라지는 시간' })
  await expect(timing).toHaveValue('250')
  await expect.poll(() => saved().exits[0]?.arrival).toEqual({ prop: 2, hide: true })
  await timing.selectOption({ label: '0.2초 · 3컷 시작' })
  await expect.poll(() => saved().exits[0]?.arrival).toEqual({ prop: 2, hide: true, hideMs: 200 })
  await shot('timing-exit.png')
  await timing.selectOption('250')
  await expect.poll(() => saved().exits[0]?.arrival).toEqual({ prop: 2, hide: true })
  await dock.getByRole('group', { name: '움직일 소품' }).getByRole('button', { name: '없음' }).click()
  await hide.uncheck()
  await floor.getByRole('button', { name: '없음' }).click()
  await expect.poll(() => saved().exits[0]).toEqual({ id: 'out', cell: [22, 11], end: true })
  await expect(button('출입구 표시 고르기')).toBeVisible()
  await room().getByRole('group', { name: '닫힌 문틀' }).getByRole('button', { name: '도시락' }).click()
  await expect.poll(() => saved().exits[0].frame).toBe('box')
  await expect(button('출입구 표시 고르기')).toHaveCount(0)
  await shot('exit-picture.png')
})
