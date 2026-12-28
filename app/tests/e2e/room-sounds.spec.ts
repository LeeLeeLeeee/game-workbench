import { fixtureEffect } from '../fixtures/action-effect'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { createBlankRoom, openRoom, saveRoom } from '../../src/main/maker/roomEditor'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { launchApp } from '../fixtures/launch'
import { readPlacement } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

// W215: the ambience of a room, the sound of picking something up and the one heard when the goal's count is reached.
test.describe.configure({ mode: 'parallel' })

let root = '', game = '', name = ''
let app: ElectronApplication | null = null
let page: Page

function wave(ms: number, hz: number): Buffer {
  const rate = 8000, frames = Math.round(rate * ms / 1000), bytes = Buffer.alloc(44 + frames * 2)
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36); bytes.writeUInt32LE(frames * 2, 40)
  for (let i = 0; i < frames; i++) bytes.writeInt16LE(Math.round(Math.sin(i * Math.PI * 2 * hz / rate) * 6000), 44 + i * 2)
  return bytes
}
function sound(id: string, label: string, bytes: Buffer): void {
  const dir = join(game, 'assets/sounds', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'source.wav'), bytes)
  writeFileSync(join(dir, 'sound.json'), JSON.stringify({ version: 1, id, name: label, file: 'source.wav', loop: false }))
}

const room = (): Locator => page.getByRole('region', { name: '방 편집', exact: true })
const button = (label: string | RegExp): Locator => room().getByRole('button', { name: label, ...typeof label === 'string' && { exact: true } })
const tool = (label: string): Locator => page.getByRole('group', { name: '방 편집 도구' }).getByRole('button', { name: label, exact: true })
const use = (label: string): Locator => room().getByRole('group', { name: '소리를 쓸 곳' }).getByRole('button', { name: label, exact: true })
const bar = (label: string): Locator => room().getByRole('group', { name: `이 방의 ${label}`, exact: true })
const card = (label: string): Locator => room().locator('.room-sound-card').filter({ hasText: label })
const saved = (): RoomPlacement => readPlacement(game, name)
/** What Web Audio was asked to start, in order: whether each goes round. That it was audible is not claimed. */
const starts = (): Promise<boolean[]> => page.evaluate(() => (window as unknown as { heard: boolean[] }).heard)
const shot = (file: string): Promise<Buffer> => page.screenshot({ path: test.info().outputPath(file) })

/** `change`: what the room has before it is opened. */
async function open(change: Pick<RoomPlacement, 'music' | 'ambience' | 'pickupSound' | 'goal'> = {}): Promise<void> {
  const { revision, placement } = openRoom(game, name)
  const result = saveRoom(game, name, randomUUID(), revision, { ...placement, nextOrder: 20,
    items: [3, 5, 7].map((x, order) => ({ asset: 'gear', at: [x * 16 + 8, 12 * 16], order })), ...change }, false)
  if (!result.ok) throw new Error(result.message)
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await page.addInitScript(() => {
    localStorage.setItem('wb.room.zoom', '1')
    const counted = window as unknown as { heard: boolean[] }
    counted.heard = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) { counted.heard.push(this.loop); start.apply(this, args) }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${name}"]`).click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-sounds-'))
  game = join(root, 'game')
  const gear = join(game, 'assets/characters/gear')
  for (const dir of [gear, join(game, '.workbench'), join(game, 'art/make'), join(root, 'user')]) mkdirSync(dir, { recursive: true })
  const png = new PNG({ width: 16, height: 16 })
  png.data.fill(250)
  writeFileSync(join(gear, 'gear.png'), PNG.sync.write(png))
  writeFileSync(join(gear, 'item.json'), JSON.stringify({ size: 16, grip: null }))
  writeFileSync(join(gear, 'asset.json'), JSON.stringify({ version: 1, kind: 'item', displayName: '태엽', motions: {} }))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 16 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  sound('sound-1', '시계방의 밤', wave(4000, 220))
  sound('sound-2', '째깍째깍', wave(3000, 180))
  sound('sound-3', '태엽 줍기', wave(120, 660))
  sound('sound-4', '다 모음', wave(400, 880))
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 14] }, 'right')
  if (!made.ok) throw new Error(made.message)
  name = made.room
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true' }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'fixture', tab: 'assets', item: null } }))
})
test.afterEach(async () => {
  await app?.close()
  app = null
  rmSync(root, { recursive: true, force: true })
})

test('음악 아래에 환경음을 깔아 함께 듣고, 줍는 소리는 한 번만 들린다', async () => {
  await open({ music: { sound: 'sound-1', volume: 40 } })
  await button('소리 4').click()
  await bar('음악').getByRole('button', { name: '듣기' }).click()
  await expect(bar('음악').getByRole('button', { name: '멈추기' })).toBeVisible()

  await use('환경음').click()
  await card('째깍째깍').getByRole('button', { name: '환경음으로 놓기' }).click()
  await expect.poll(() => saved().ambience).toEqual({ sound: 'sound-2', volume: 40 })
  await bar('환경음').getByRole('button', { name: '듣기' }).click()
  // One does not stop the other.
  await expect(bar('환경음').getByRole('button', { name: '멈추기' })).toBeVisible()
  await expect(bar('음악').getByRole('button', { name: '멈추기' })).toBeVisible()
  expect((await starts()).every((loops) => loops)).toBe(true)

  await use('줍는 소리').click()
  await button('태엽 줍기 미리 듣기').dragTo(room().locator('.room-stage'), { targetPosition: { x: 600, y: 300 } })
  await expect.poll(() => saved().pickupSound).toEqual({ sound: 'sound-3', volume: 60 })
  await shot('pickup-sound.png')
  await expect(room().getByText('이 방의 줍는 소리로 정했습니다', { exact: false })).toBeVisible()
  await expect(button('알림 보기')).toHaveCount(0)
  const before = (await starts()).length
  await bar('줍는 소리').getByRole('button', { name: '듣기' }).click()
  await expect.poll(async () => (await starts()).slice(before)).toEqual([false])
  await page.waitForTimeout(400)
  expect((await starts()).slice(before)).toEqual([false])
  await expect(bar('줍는 소리').getByRole('button', { name: '듣기' })).toBeVisible()
  await shot('sounds.png')

  await bar('환경음').getByLabel('환경음 음량').press('ArrowLeft')
  await expect.poll(() => saved().ambience?.volume).toBe(35)
  expect(saved().music).toEqual({ sound: 'sound-1', volume: 40 })
  await bar('환경음').getByRole('button', { name: '빼기' }).click()
  await expect.poll(() => saved().ambience).toBeUndefined()
  await expect(bar('환경음')).toHaveCount(0)
  await button('되돌리기').click()
  await expect.poll(() => saved().ambience).toEqual({ sound: 'sound-2', volume: 35 })
  await bar('줍는 소리').getByRole('button', { name: '빼기' }).click()
  await expect.poll(() => saved().pickupSound).toBeUndefined()
  expect(saved().music).toEqual({ sound: 'sound-1', volume: 40 })
})

test('목표에서 다 모은 순간 낼 소리를 고르고, 음량을 바꾸고, 뺀다', async () => {
  await open({ pickupSound: { sound: 'sound-3', volume: 60 }, goal: { item: 'gear', count: 3, area: [15, 10, 3, 2], sound: 'sound-1' } })
  await tool('목표').click()
  const dock = room().getByRole('region', { name: '방 목표' }), picks = dock.getByRole('group', { name: '다 모은 소리', exact: true })
  await expect(picks.getByRole('button', { name: '줍는 소리 그대로' })).toHaveAttribute('aria-pressed', 'true')
  // The sounds are read when 목표 opens; a pick is heard at once.
  await expect(dock.getByRole('button', { name: '성공 연출 미리 보기' })).toBeEnabled()
  await picks.getByRole('button', { name: '다 모음' }).click()
  await expect.poll(() => saved().goal).toEqual({ item: 'gear', count: 3, area: [15, 10, 3, 2], sound: 'sound-1', collectedSound: { sound: 'sound-4', volume: 60 } })
  await expect.poll(starts).toEqual([false])
  const line = bar('다 모은 소리')
  await line.getByRole('button', { name: '듣기' }).click()
  await expect.poll(starts).toEqual([false, false])
  await line.getByLabel('다 모은 소리 음량').press('ArrowRight')
  await expect.poll(() => saved().goal?.collectedSound?.volume).toBe(65)
  // Everything in the dock is in sight: it has nothing to scroll to.
  expect(await room().locator('.room-dock').evaluate((el) => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth])).toEqual([0, 0])
  await shot('collected.png')
  // Another part of the goal leaves it as it is.
  await dock.getByRole('button', { name: '하나 덜' }).click()
  await expect.poll(() => saved().goal?.count).toBe(2)
  expect(saved().goal?.collectedSound).toEqual({ sound: 'sound-4', volume: 65 })
  await line.getByRole('button', { name: '빼기' }).click()
  await expect.poll(() => saved().goal).toEqual({ item: 'gear', count: 2, area: [15, 10, 3, 2], sound: 'sound-1' })
  await expect(picks.getByRole('button', { name: '줍는 소리 그대로' })).toHaveAttribute('aria-pressed', 'true')
  await button('되돌리기').click()
  await expect.poll(() => saved().goal?.collectedSound?.volume).toBe(65)
})

test('소리 파일이 없어도 방이 열리고, 없는 소리를 뺄 수 있다', async () => {
  await open({ ambience: { sound: 'gone-1', volume: 40 }, pickupSound: { sound: 'gone-2', volume: 60 } })
  await expect(bar('환경음')).toContainText('없는 소리')
  await expect(bar('환경음').getByRole('button', { name: '듣기' })).toBeDisabled()
  await bar('환경음').getByRole('button', { name: '빼기' }).click()
  await expect.poll(() => saved().ambience).toBeUndefined()
  expect(saved().pickupSound).toEqual({ sound: 'gone-2', volume: 60 })
})

test('게임의 애드온이 옛 판이면 새 소리를 넣었을 때 알려 준다', async () => {
  const addon = join(game, 'addons/workbench_play'), loader = join(addon, 'map.gd')
  cpSync(join(__dirname, '../../../godot/addons/workbench_play'), addon, { recursive: true })
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const ROOM_SOUND_API.*\n/m, ''))
  await open()
  const warning = room().getByText('게임에서는 지금 환경음과 아이템 소리가 나지 않음')
  await button('소리 4').click()
  await card('시계방의 밤').getByRole('button', { name: '음악으로 놓기' }).click()
  await expect.poll(() => saved().music?.sound).toBe('sound-1')
  await expect(warning).toHaveCount(0)
  await use('환경음').click()
  await card('째깍째깍').getByRole('button', { name: '환경음으로 놓기' }).click()
  await expect(warning).toHaveCount(1)
  await expect(room().getByText(/환경음과 아이템 소리를 게임에서 쓰려면 새 실행 애드온 필요/)).toHaveCount(1)
})

test('주울수록 음 높이기를 켜면 한 옥타브를 차례로 듣고 끄면 원음으로 돌아간다', async () => {
  await open({ pickupSound: { sound: 'sound-3', volume: 60 } })
  await button('소리 4').click()
  await use('줍는 소리').click()
  const pickup = bar('줍는 소리')
  const rising = pickup.getByLabel('주울수록 음 높이기')
  await expect(rising).not.toBeChecked()
  await rising.check()
  await expect.poll(() => saved().pickupSound?.rising).toBe(true)
  await page.evaluate(() => {
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      document.body.dataset.pitch = String(this.playbackRate.value)
      start.apply(this, args)
    }
  })
  const pitch = () => page.evaluate(() => Number(document.body.dataset.pitch))
  for (const [i, semitones] of [0, 2, 4, 5, 7, 9, 11, 12].entries()) {
    await pickup.getByRole('button', { name: `${i + 1}번째 듣기` }).click()
    expect(await pitch()).toBeCloseTo(2 ** (semitones / 12))
  }
  await rising.uncheck()
  await expect.poll(() => saved().pickupSound?.rising).toBeFalsy()
  await pickup.getByRole('button', { name: '듣기' }).click()
  expect(await pitch()).toBe(1)
})

function otherRoom(title: string, change: Pick<RoomPlacement, 'music' | 'ambience' | 'pickupSound' | 'goal'>): string {
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [30, 14] }, null, title)
  if (!made.ok) throw new Error(made.message)
  const { revision, placement } = openRoom(game, made.room)
  const result = saveRoom(game, made.room, randomUUID(), revision, { ...placement, ...change }, false)
  if (!result.ok) throw new Error(result.message)
  return made.room
}

const clockSounds = {
  music: { sound: 'sound-1', volume: 35 }, ambience: { sound: 'sound-2', volume: 30 },
  pickupSound: { sound: 'sound-3', volume: 20, rising: true },
  goal: { item: 'gear', count: 1, area: [4, 5, 2, 2], collectedSound: { sound: 'sound-4', volume: 70 } }
} satisfies Partial<RoomPlacement>

test('다른 방에서 고른 소리만 미리 듣고 한 번에 가져오거나 되돌린다', async () => {
  const other = otherRoom('시계탑', clockSounds)
  const original = readPlacement(game, other)
  const goal = { item: 'gear', count: 3, area: [15, 10, 3, 2], sound: 'sound-1' } satisfies NonNullable<RoomPlacement['goal']>
  await open({ pickupSound: { sound: 'sound-3', volume: 60 }, goal })
  await button('소리 4').click()
  await expect(button('태엽 줍기 미리 듣기')).toBeEnabled()
  await shot('sounds-room.png')
  const before = saved()
  await button('다른 방에서 가져오기').click()
  const dialog = page.getByRole('dialog', { name: '다른 방에서 소리 가져오기' })
  await expect(dialog.getByText('덮어쓰기')).toBeVisible()
  await expect(dialog.getByText('20% · 주울수록 음 높이기')).toBeVisible()
  await dialog.getByLabel('환경음', { exact: true }).uncheck()
  await shot('sounds-compare.png')
  expect(await dialog.evaluate(el => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])).toEqual([0, 0])
  await button('다른 방 음악 듣기').click()
  await button('다른 방 음악 멈추기').click()
  await button('이 방 줍는 소리 듣기').click()
  await button('다른 방 줍는 소리 1번째 듣기').click()
  await button('다른 방 줍는 소리 2번째 듣기').click()
  await button('다른 방 다 모은 소리 듣기').click()
  expect(await starts()).toEqual([true, false, false, false, false])
  expect(saved()).toEqual(before)
  await button('3개 가져오기').click()
  await expect.poll(saved).toEqual({ ...before, music: clockSounds.music, pickupSound: clockSounds.pickupSound,
    goal: { ...goal, collectedSound: clockSounds.goal.collectedSound } })
  await expect(bar('줍는 소리').getByLabel('주울수록 음 높이기')).toBeChecked()
  await shot('sounds-applied.png')
  expect(readPlacement(game, other)).toEqual(original)
  await button('되돌리기').click()
  await expect.poll(saved).toEqual(before)
})

test('다른 방에 없는 소리와 이 방에 없는 목표는 건너뛰고 방을 바꿔도 복사한 값은 독립적이다', async () => {
  otherRoom('시계탑', clockSounds)
  const other = otherRoom('새벽길', { ambience: clockSounds.ambience, goal: clockSounds.goal })
  await open({ music: clockSounds.music })
  await button('소리 4').click()
  await button('다른 방에서 가져오기').click()
  const dialog = page.getByRole('dialog', { name: '다른 방에서 소리 가져오기' })
  await dialog.getByLabel('가져올 방').selectOption({ label: '시계탑' })
  await expect(dialog.getByText('같은 설정')).toBeVisible()
  await expect(dialog.getByText('수집 목표 필요')).toBeVisible()
  await dialog.getByLabel('가져올 방').selectOption({ label: '새벽길' })
  await expect(dialog.getByLabel('다 모은 소리', { exact: true })).toBeDisabled()
  await expect(dialog.getByLabel('음악', { exact: true })).toBeDisabled()
  await expect(button('1개 가져오기')).toBeEnabled()
  await shot('sounds-skip.png')
  const before = saved()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(saved()).toEqual(before)
  await button('다른 방에서 가져오기').click()
  await dialog.getByLabel('가져올 방').selectOption({ label: '새벽길' })
  await button('1개 가져오기').click()
  const expected = { ...before, ambience: clockSounds.ambience }
  await expect.poll(saved).toEqual(expected)
  const { revision, placement } = openRoom(game, other)
  const changed = saveRoom(game, other, randomUUID(), revision, { ...placement, ambience: { sound: 'sound-3', volume: 55 } }, false)
  expect(changed.ok).toBe(true)
  expect(openRoom(game, name).placement.ambience).toEqual(clockSounds.ambience)
  expect(saved()).toEqual(expected)
})

test('도착만 하는 방은 다 모은 소리를 건너뛰고 양쪽 줍는 소리는 같은 음부터 듣는다', async () => {
  otherRoom('시계탑', { ...clockSounds, music: { sound: 'gone', volume: 35 } })
  await open({ pickupSound: { ...clockSounds.pickupSound, volume: 40 }, goal: { item: null, count: 0, area: [15, 10, 3, 2] } })
  const before = saved()
  await button('소리 4').click()
  await button('다른 방에서 가져오기').click()
  const dialog = page.getByRole('dialog', { name: '다른 방에서 소리 가져오기' })
  await expect(dialog.getByText('파일 확인 필요')).toBeVisible()
  await expect(dialog.getByLabel('다 모은 소리', { exact: true })).toBeDisabled()
  await button('다른 방 줍는 소리 1번째 듣기').click()
  await button('이 방 줍는 소리 1번째 듣기').click()
  await button('2개 가져오기').click()
  await expect.poll(saved).toEqual({ ...before, ambience: clockSounds.ambience, pickupSound: clockSounds.pickupSound })
})

test('줍기 이펙트는 모든 방의 기본값과 아이템별 예외를 따로 저장한다', async () => {
  fixtureEffect(game)
  await open()
  await button('소리 4').click()
  await use('줍는 소리').click()
  const effect = room().getByLabel('줍기 이펙트', { exact: true })
  const savedEffects = () => JSON.parse(readFileSync(join(game, 'workbench-characters.json'), 'utf8')).pickupEffects
  await effect.selectOption('burst')
  await expect(effect).toHaveValue('burst')
  await room().getByLabel('줍기 이펙트를 쓸 대상').selectOption('gear')
  await expect(effect).toHaveValue('@inherit')
  await shot('pickup.png')
  await effect.selectOption('')
  await expect.poll(savedEffects).toEqual({ '@default': 'burst', gear: null })
  await effect.selectOption('@inherit')
  await expect.poll(savedEffects).toEqual({ '@default': 'burst' })
  await tool('놓기').click()
  await room().getByLabel('방 칸 편집').click({ position: { x: 56, y: 184 } })
  const picked = room().getByRole('group', { name: '주우면' })
  const star = picked.getByRole('button', { name: '별', exact: true })
  await star.hover()
  await expect(room().locator('.room-arrive-effect')).toHaveCount(1)
  await star.click()
  await expect.poll(savedEffects).toEqual({ '@default': 'burst', gear: 'burst' })
  await picked.getByRole('button', { name: /게임 기본/ }).click()
  await expect.poll(savedEffects).toEqual({ '@default': 'burst' })
})
