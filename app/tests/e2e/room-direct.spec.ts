import { pickFrom } from './room-picks'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { importRoomBackground } from '../../src/main/maker/roomBackground'
import { createBlankRoom, openRoom, saveRoom } from '../../src/main/maker/roomEditor'
import type { RoomPlacement } from '../../src/shared/maker/room'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { copyRoomExample, placementPath, readPlacement, registeredRoomPath } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

/** W163: what a room holds is changed on the room itself. A side room, 40×14 cells of 16px, its ground on the last rows. */
const APP_DIR = join(__dirname, '../..')
const GAME = 'direct', ASSET = '55555555-5555-4555-8555-555555555555'
const COLS = 40, ROWS = 14
let root = '', game = '', library = '', name = ''
let app: ElectronApplication | null = null
let page: Page

const png = (width: number, height: number, color: readonly number[]): Buffer => {
  const image = new PNG({ width, height })
  for (let i = 0; i < width * height; i++) image.data.set(color, i * 4)
  return PNG.sync.write(image)
}
function asset(id: string, files: Record<string, Buffer | object>) {
  mkdirSync(join(registeredRoomPath(game, id), 'states'), { recursive: true })
  for (const [file, content] of Object.entries(files)) writeFileSync(join(registeredRoomPath(game, id), file), Buffer.isBuffer(content) ? content : JSON.stringify(content))
}
const knight = (x: number, order: number, tag: string): RoomPlacement['actors'][number] => ({ asset: 'knight', at: [x, groundY()], scale: 1, tag, order })
const saved = () => readPlacement(game, name)
let ground = 0
const groundY = () => ground * 16

/** Writes the room before the app opens it. */
function setRoom(change: (room: RoomPlacement) => RoomPlacement) {
  const opened = openRoom(game, name)
  const result = saveRoom(game, name, randomUUID(), opened.revision, change(opened.placement), false)
  if (!result.ok) throw new Error(result.message)
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-direct-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(library)
  copyRoomExample(APP_DIR, game)
  asset('chest', { 'chest.png': png(32, 24, [150, 100, 50, 255]), 'states/open.png': png(32, 24, [90, 60, 30, 255]),
    'prop.json': { footprint: [2, 1], tileSize: 16, anchor: [16, 24], collision: { x: 0, y: 8, width: 32, height: 16 }, states: { open: { file: 'states/open.png' } } },
    'asset.json': { version: 1, kind: 'prop', displayName: '상자', motions: { chest: { frameWidth: 32, frameHeight: 24, frameCount: 1 } } } })
  asset('potion', { 'potion.png': png(16, 16, [220, 60, 60, 255]), 'item.json': { version: 1 },
    'asset.json': { version: 1, kind: 'item', displayName: '물약', motions: { potion: { frameWidth: 16, frameHeight: 16, frameCount: 1 } } } })
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [COLS, ROWS] }, 'right')
  if (!made.ok) throw new Error(made.message)
  name = made.room
  const { terrain } = openRoom(game, name).placement
  ground = terrain.findIndex((row) => row[0] === terrain[ROWS - 1][0])
})
test.afterEach(async () => {
  await app?.close()
  app = null
  rmSync(root, { recursive: true, force: true })
})

const room = () => page.getByRole('region', { name: '방 편집', exact: true })
const canvas = () => room().getByLabel('방 칸 편집')
const picked = () => room().getByRole('region', { name: '고른 것', exact: true })
const tool = (title: string) => room().getByRole('group', { name: '방 편집 도구' }).getByRole('button', { name: title, exact: true }).click()
const card = (dock: string, title: string | RegExp) => room().getByRole('region', { name: dock }).locator('.room-palette-card', { hasText: title }).first()
const kind = (title: string) => room().getByRole('group', { name: '놓을 것의 종류' }).getByRole('button', { name: new RegExp(`^${title}`) }).click()
const grip = (scope: Locator, title: RegExp) => scope.getByRole('button', { name: title }).first()

async function open() {
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: GAME, path: game, name: 'Direct', godotPath: null, aixelLibrary: library }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: GAME, tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData, { args: [`--user-data-dir=${userData}`, '--force-color-profile=srgb'] })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.evaluate(() => localStorage.setItem('wb.room.zoom', '1'))
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${name}"]`).click()
  await expect(canvas()).toBeVisible()
}
/** The middle of a cell on the screen. */
async function at(x: number, y: number): Promise<[number, number]> {
  const box = await canvas().boundingBox()
  if (!box) throw new Error('The room board is missing')
  return [box.x + (x + 0.5) * box.width / COLS, box.y + (y + 0.5) * box.height / ROWS]
}
/** Pulls from a point; `during` looks at the room before the button is let go. */
async function pull([x, y]: [number, number], to: [number, number], during?: () => Promise<unknown>) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move((x + to[0]) / 2, (y + to[1]) / 2, { steps: 4 })
  await page.mouse.move(...to, { steps: 4 })
  await during?.()
  await page.mouse.up()
}
/** `end`: held by its right end, as an arrow is. */
async function pullGrip(target: Locator, dx: number, dy = 0, { end = false, during }: { end?: boolean; during?: () => Promise<unknown> } = {}) {
  const box = await target.boundingBox()
  if (!box) throw new Error('The grip is missing')
  const from: [number, number] = [end ? box.x + box.width - 5 : box.x + box.width / 2, box.y + box.height / 2]
  await pull(from, [from[0] + dx, from[1] + dy], during)
}
async function paint(from: [number, number], to: [number, number]) {
  await pull(await at(...from), await at(...to))
}
const undo = () => room().getByRole('button', { name: '되돌리기', exact: true }).click()

test('공격이 없는 적은 자세히를 열기 전에 알리고, 덮치기를 켜면 알림을 거둔다', async () => {
  setRoom(now => ({ ...now, actors: [knight(200, 0, 'enemy')] }))
  await open()
  await page.mouse.click(...await at(12, ground - 2))
  const note = picked().getByText('공격 없음 · 안 쫓음')
  await expect(note).toBeVisible()
  await picked().getByRole('button', { name: '예고하고 덮치기' }).click()
  await expect(note).toHaveCount(0)
})

test('W326: 적과 보스마다 날아가지 않음을 따로 켜고 끈다', async () => {
  setRoom(now => ({ ...now, actors: [knight(200, 0, 'enemy'), { ...knight(400, 1, 'boss'), noLaunch: true }] }))
  const before = saved().actors
  await open()
  const hold = picked().getByRole('checkbox', { name: '날아가지 않음' })
  const details = picked().getByRole('button', { name: '자세히' })
  await page.mouse.click(...await at(12, ground - 2))
  await expect(hold).toHaveCount(0)
  await details.click()
  await hold.check()
  await expect.poll(() => saved().actors).toEqual([{ ...before[0], noLaunch: true }, before[1]])
  await details.click()
  await page.mouse.click(...await at(24, ground - 2))
  await details.click()
  await expect(hold).toBeChecked()
  await hold.uncheck()
  await expect.poll(() => saved().actors).toEqual([{ ...before[0], noLaunch: true }, knight(400, 1, 'boss')])
})

test('W163 E4: 적 하나만 알아채는 거리를 바꾸면 그 적만 달라지고, 「알아채는 거리 되돌리기」 한 번으로 돌아온다', async () => {
  // Only a character with an attack has a sight handle.
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { knight: { attacks: [{ skill: 'slash', to: 2 }] } } }))
  setRoom((now) => ({ ...now, actors: [knight(200, 0, 'enemy'), knight(400, 1, 'enemy')] }))
  const before = saved()
  await open()
  await page.mouse.click(...await at(12, ground - 2))
  const sight = grip(room(), /^알아채는 거리 오른쪽 · /)
  await expect(sight).toBeVisible()
  await expect(room().locator('.room-fighter [data-own]')).toHaveCount(0)
  await pullGrip(sight, 32, 0, { during: () => expect(room().locator('.room-fighter-sight')).toHaveAttribute('data-own', 'true') })
  await expect.poll(() => saved().actors[0].override).toEqual({ sight: expect.any(Number) })
  expect(saved().actors[1]).toEqual(before.actors[1])
  await expect(room().locator('.room-fighter-sight')).toHaveAttribute('data-own', 'true')

  // The other one still follows its character.
  await page.mouse.click(...await at(24, ground - 2))
  await expect(sight).toBeVisible()
  await expect(room().locator('.room-fighter [data-own]')).toHaveCount(0)
  await page.mouse.click(...await at(12, ground - 2))
  await expect(picked().getByRole('button', { name: '예고하고 덮치기' })).toHaveAttribute('title', '끄면 캐릭터의 원래 공격을 씁니다')
  await expect(picked().getByRole('button', { name: '알아채는 거리 되돌리기' })).toHaveCount(0)
  await picked().getByRole('button', { name: '자세히' }).click()
  await room().getByRole('button', { name: '알아채는 거리 되돌리기', exact: true }).click()
  await expect.poll(() => saved().actors).toEqual(before.actors)
  await expect(room().locator('.room-fighter [data-own]')).toHaveCount(0)
})

test('W163: 이미 만든 방을 열어 다른 것을 바꿔도 배경의 빛과 자리는 그대로다', async () => {
  publishBackground()
  const placed = importRoomBackground({ id: GAME, path: game, aixelLibrary: library }, name, ASSET)
  if (!placed.ok) throw new Error(placed.message)
  writeFileSync(join(game, 'art/make', name, '05-map/pictures/near.png'), png(60, 40, [40, 60, 40, 255]))
  setRoom((now) => ({ ...now, brightness: 40, actors: [knight(200, 0, 'enemy')],
    pictures: [{ ...placed.picture, lit: false, parallax: 0.4, repeat: 'x' }, { ...placed.picture, id: 'near', file: 'pictures/near.png', layer: 'front', lit: true, order: 1 }] }))
  const bytes = readFileSync(placementPath(game, name))
  const { pictures } = saved()
  await open()
  for (const title of ['방 그림', '지형', '통행', '출입구', '놓기']) await tool(title)
  await page.mouse.click(...await at(12, ground - 2))
  await expect(picked()).toBeVisible()
  await page.keyboard.press('Escape')
  expect(readFileSync(placementPath(game, name))).toEqual(bytes)
  await page.mouse.move(...await at(12, ground - 2))
  await page.mouse.down()
  await page.mouse.move(...await at(16, ground - 2), { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => saved().actors[0].at[0]).toBeGreaterThan(200)
  expect(saved()).toMatchObject({ pictures, brightness: 40 })
})

test('W163 H1·H2: 아이템은 상자 안으로, 적은 등장 위치의 줄로 들어간다', async () => {
  setRoom((now) => ({ ...now, props: [{ name: 'chest', x: 5, y: ground - 1, order: 0 }], actors: [{ ...knight(400, 1, 'spawn'), spawn: { list: ['knight'], gapMs: 2000 } }] }))
  await open()
  await kind('아이템')
  await card('놓을 것', '물약').click()
  await page.mouse.move(...await at(6, ground - 1))
  await expect(room().getByText('안에 넣기')).toBeVisible()
  await page.mouse.click(...await at(6, ground - 1))
  await expect.poll(() => saved().props[0].change).toEqual({ to: 'open', drop: { asset: 'potion' } })
  expect(saved().items ?? []).toEqual([])
  await page.keyboard.press('Escape')

  await kind('캐릭터')
  await card('놓을 것', 'knight').click()
  await page.mouse.move(...await at(24, ground - 2))
  await expect(room().getByText('차례에 넣기')).toBeVisible()
  await page.mouse.click(...await at(24, ground - 2))
  await expect.poll(() => saved().actors).toMatchObject([{ tag: 'spawn', spawn: { list: ['knight', 'knight'], gapMs: 2000 } }])
  await page.keyboard.press('Escape')
  await page.mouse.click(...await at(24, ground - 2))
  await pullGrip(grip(picked(), /^줄 끝 · /), 100)
  await expect.poll(() => saved().actors[0].spawn?.list.length).toBeGreaterThan(2)
  const { list } = saved().actors[0].spawn ?? { list: [] }
  await pullGrip(grip(picked(), /^그림 사이 · /), 10)
  await expect.poll(() => saved().actors[0].spawn).toEqual({ list, gapMs: 3000 })
  await undo()
  await expect.poll(() => saved().actors[0].spawn?.gapMs).toBe(2000)
})

test('W311: 하나뿐인 시작은 지키고, 복제하거나 다시 놓은 주인공은 바로 말한다', async () => {
  asset('bird', { 'idle.png': png(32, 32, [65, 54, 33, 255]),
    'asset.json': { version: 1, kind: 'character', role: 'player', motions: { idle: { frameWidth: 32, frameHeight: 32, frameCount: 1 } } } })
  await open()
  await kind('캐릭터')
  const tags = () => saved().actors.map(actor => actor.tag)
  const button = (name: string) => picked().getByRole('button', { name, exact: true })
  const line = picked().getByRole('textbox', { name: '대사', exact: true })
  await card('놓을 것', 'bird').click()
  await page.mouse.click(...await at(12, ground - 2))
  await expect.poll(tags).toEqual(['player'])
  await button('말하기').click()
  await expect(picked().getByText(/주인공 시작이 한 곳뿐/)).toBeVisible()
  await expect(button('주인공 시작을 풀고 말하기')).toHaveCount(0)
  await button('하나 더').click()
  await expect.poll(tags).toEqual(['player', ''])
  await button('말하기').click()
  await expect(line).toBeFocused()
  await button('닫기').click()
  await undo()
  await expect.poll(tags).toEqual(['player'])

  await card('놓을 것', 'bird').click()
  await page.mouse.click(...await at(24, ground - 2))
  await expect.poll(tags).toEqual(['player', ''])
  await button('말하기').click()
  await expect(line).toBeFocused()
  await line.fill('새싹이 났어!')
  await button('닫기').click()
  await expect.poll(() => saved().actors[1].talk?.lines).toEqual(['새싹이 났어!'])
})

test('W311: 저장한 주인공 시작 둘 중 고른 것만 확인 후 풀고 되돌릴 수 있다', async () => {
  setRoom(now => ({ ...now, actors: [knight(200, 0, 'player'), knight(400, 1, 'player')] }))
  const file = placementPath(game, name)
  const before = readFileSync(file)
  const actors = saved().actors
  const button = (name: string) => picked().getByRole('button', { name, exact: true })
  await open()
  await page.mouse.click(...await at(24, ground - 2))
  await button('말하기').click()
  await button('취소').click()
  expect(readFileSync(file)).toEqual(before)
  await button('말하기').click()
  await button('주인공 시작을 풀고 말하기').click()
  await expect(picked().getByRole('textbox', { name: '대사', exact: true })).toBeFocused()
  await button('닫기').click()
  await expect.poll(() => saved().actors).toEqual([actors[0], { ...actors[1], tag: '' }])
  await undo()
  await expect.poll(() => saved().actors).toEqual(actors)
})

test('W163 I3·J3: 해를 끌면 방이 어두워지고, 말풍선에 적은 대사가 저장된다', async () => {
  setRoom((now) => ({ ...now, actors: [knight(400, 0, 'npc')] }))
  await open()
  const sun = room().getByRole('button', { name: /^해 · 방 밝기 / })
  await pullGrip(sun, 0, 48, { during: () => expect(sun).toHaveAccessibleName('해 · 방 밝기 55%') })
  await expect.poll(() => saved().brightness).toBe(55)
  await undo()
  await expect.poll(() => saved().brightness).toBeUndefined()

  await page.mouse.click(...await at(24, ground - 2))
  await picked().getByRole('button', { name: '말하기', exact: true }).click()
  const line = picked().getByRole('textbox', { name: '대사' })
  await expect(line).toBeFocused()
  await line.fill('여기서부터는 조심하게.')
  await line.press('Enter')
  await expect.poll(() => saved().actors[0].talk).toEqual({ lines: ['여기서부터는 조심하게.'] })
  await picked().getByRole('button', { name: '대사 더하기', exact: true }).click()
  await line.fill('바위 거인이 깨어났어.')
  await line.press('Enter')
  await expect.poll(() => saved().actors[0].talk?.lines).toEqual(['여기서부터는 조심하게.', '바위 거인이 깨어났어.'])
  await picked().getByRole('button', { name: '초상 · 없음', exact: true }).click()
  await picked().getByRole('group', { name: '초상 고르기' }).getByRole('button', { name: 'knight', exact: true }).click()
  await expect.poll(() => saved().actors[0].talk?.face).toBe('knight')
})

test('같은 그림의 두 인물 중 한 명만 가만히 있을 때 움직이고 한 번에 되돌린다', async () => {
  asset('bird', { 'idle.png': png(96, 32, [65, 54, 33, 255]),
    'asset.json': { version: 1, kind: 'character', motions: { idle: { frameWidth: 32, frameHeight: 32, frameCount: 3 } } } })
  setRoom(now => ({ ...now, actors: [400, 464].map((x, i) => ({ ...knight(x, i, 'npc'), asset: 'bird' })) }))
  const before = saved()
  await open()
  await page.mouse.click(...await at(24, ground - 1))
  const select = picked().getByLabel('가만히 있을 때')
  await expect(select).toHaveValue('')
  await select.selectOption('idle')
  await expect.poll(() => saved().actors.map(a => a.idleMotion)).toEqual(['idle', undefined])
  await expect(page.locator('.room-layered-prop')).toHaveCount(1)
  await page.getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect.poll(saved).toEqual(before)
  await expect(page.locator('.room-layered-prop')).toHaveCount(0)
})

const bird = () => asset('bird', { '기준그림.png': png(16, 24, [65, 54, 33, 255]), 'idle.png': png(96, 32, [65, 54, 33, 255]),
  'asset.json': { version: 1, kind: 'character', motions: { 기준그림: { frameWidth: 16, frameHeight: 24, frameCount: 1 }, idle: { frameWidth: 32, frameHeight: 32, frameCount: 3 } } } })

test('가만히 있을 때의 동작은 손에는 붙지 않는다', async () => {
  bird()
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { bird: { parts: [{ character: 'knight', at: [20, -10] }] } } }))
  setRoom(now => ({ ...now, actors: [{ ...knight(400, 0, 'npc'), asset: 'bird', idleMotion: 'idle' }] }))
  await open()
  await expect(page.locator('.room-layered-prop')).not.toHaveCount(0)
  await expect(page.locator('.room-layered-prop')).toHaveCount(1)
})

test('가만히 있을 때 움직이던 인물을 주인공 시작으로 정해도 저장된다', async () => {
  bird()
  const made = createBlankRoom(game, { view: 'top-down', tileSize: 16, size: [COLS, ROWS] }, 'right')
  if (!made.ok) throw new Error(made.message)
  name = made.room
  setRoom(now => ({ ...now, actors: [{ ...knight(200, 0, 'npc'), at: [200, 88], asset: 'bird', idleMotion: 'idle' }] }))
  await open()
  await room().getByRole('button', { name: '이 방의 주인공 시작 정하기' }).click()
  await pickFrom(room().getByLabel('주인공 시작 캐릭터'), '0')
  await expect.poll(() => saved().actors[0].tag, { timeout: 5000 }).toBe('player')
  expect(saved().actors[0]).not.toHaveProperty('idleMotion')
})

test('대사를 넘긴 뒤의 동작과 다시 걸 때의 대사를 고르고 원래대로 돌린다', async () => {
  bird()
  setRoom(now => ({ ...now, actors: [
    { ...knight(400, 0, 'npc'), asset: 'bird', talk: { lines: ['받아!', '고마워!'] } },
    { ...knight(352, 1, 'player'), asset: 'bird' }
  ] }))
  const original = readFileSync(placementPath(game, name), 'utf8')
  await open()
  await page.mouse.click(...await at(24, ground - 1))
  const button = (name: string) => picked().getByRole('button', { name, exact: true })
  const field = (name: string) => picked().getByRole('combobox', { name })
  const talk = () => saved().actors[0].talk
  await button('말하기').click()
  await button('이 대사 뒤로').click()
  await expect(button('같은 대사')).toHaveAttribute('aria-pressed', 'true')
  await expect(field('상대 걷기')).toHaveCount(0)
  await expect(field('주인공 대기').locator('optgroup[label="되풀이"] option')).toHaveText(['idle'])
  await button('말 걸지 않음').click()
  await expect.poll(() => talk()?.again).toBe('off')
  await button('같은 대사').click()
  for (const title of ['주인공 대기', '주인공 걷기', '상대 대기']) await field(title).selectOption('idle')
  await expect(picked().getByText(/바뀐 모습으로/)).toBeVisible()
  await button('한 줄만').click()
  await picked().getByLabel('다시 걸 때 대사').fill('밝아졌어!')
  await expect.poll(() => talk()?.again).toEqual({ line: '밝아졌어!' })
  expect(talk()?.lineMotions?.[0].after).toEqual({ hero: { asset: 'bird', idle: 'idle', move: 'idle' }, speakerIdle: 'idle' })
  await picked().locator('.pt-card').nth(1).click()
  await expect(field('주인공 대기')).toHaveValue('')
  await expect(picked().getByLabel('다시 걸 때 대사')).toHaveValue('밝아졌어!')
  await picked().locator('.pt-card').first().click()
  await button('같은 대사').click()
  for (const title of ['주인공 대기', '주인공 걷기', '상대 대기']) await field(title).selectOption('')
  await expect.poll(() => readFileSync(placementPath(game, name), 'utf8')).toBe(original)
})

test('대사 뒤에 쓸 동작이 없어지거나 주인공이 바뀌면 그 대사에 표시한다', async () => {
  bird()
  const lines = ['하나', '둘', '셋']
  const after = [{ speakerIdle: 'idle' }, { speakerIdle: 'gone' }, { hero: { asset: 'someone', idle: 'idle' } }]
  setRoom(now => ({ ...now, actors: [
    { ...knight(400, 0, 'npc'), asset: 'bird', talk: { lines, lineMotions: lines.map((line, i) => ({ line, motion: null, after: after[i] })) } },
    { ...knight(352, 1, 'player'), asset: 'bird' }
  ] }))
  await open()
  await page.mouse.click(...await at(24, ground - 1))
  await picked().getByRole('button', { name: '말하기', exact: true }).click()
  const cards = picked().locator('.pt-card')
  for (const at of [1, 2]) await expect(cards.nth(at)).toContainText('⚠ 이후 동작 변경')
  await expect(cards.first()).toContainText('이후 동작 변경')
  await expect(cards.first()).not.toContainText('⚠')
})

test('몸 동작은 대사와 함께 옮겨지고, 초상과 말풍선을 바꿔도 두 사람의 선택이 남는다', async () => {
  for (const [id, action] of [['post', 'offer'], ['fox', 'jump']]) {
    asset(id, { 'idle.png': png(32, 32, [65, 54, 33, 255]), [action + '.png']: png(96, 48, [20, 150, 100, 255]),
      'asset.json': { version: 1, kind: 'character', motions: { idle: { frameWidth: 32, frameHeight: 32, frameCount: 1 },
        [action]: { frameWidth: 32, frameHeight: 48, frameCount: 3, directionGroundY: 46 } } } })
  }
  setRoom(now => ({ ...now, actors: [
    { ...knight(400, 0, 'npc'), asset: 'fox', talk: { lines: ['편지야!', '고마워!'] } },
    { ...knight(352, 1, 'player'), asset: 'post' }
  ] }))
  await open()
  await page.mouse.click(...await at(24, ground - 1))
  const button = (name: string | RegExp) => picked().getByRole('button', { name, exact: true })
  await button('말하기').click()
  await button(/주인공 동작/).click()
  await expect(button('jump')).toHaveCount(0)
  await button('offer').hover()
  await expect(picked().locator('.pt-screen canvas')).toBeVisible()
  expect(saved().actors[0].talk).toEqual({ lines: ['편지야!', '고마워!'] })
  await button('offer').click()
  await button(/상대 동작/).click()
  await expect(button('offer')).toHaveCount(0)
  await button('jump').click()
  await button('초상 · 없음').click()
  await picked().getByRole('group', { name: '초상 고르기' }).getByRole('button', { name: 'fox', exact: true }).click()
  await button('말풍선').click()
  await button('뒤로').click()
  const talk = () => saved().actors[0].talk
  await expect.poll(() => talk()?.lineMotions?.[1]).toEqual({ line: '편지야!', bubble: true, motion: null, heroMotion: 'offer', speakerMotion: 'jump' })
  await expect(picked().locator('.pt-card').nth(1)).toContainText('jump')
  await button(/상대 동작/).click()
  await button('없음').click()
  await expect.poll(() => talk()?.lineMotions?.[1]).toEqual({ line: '편지야!', bubble: true, motion: null, heroMotion: 'offer' })
  expect(talk()?.face).toBe('fox')
})

test('대사마다 말풍선과 대화 상자를 고르고 초상을 바꿔도 표시를 지킨다', async () => {
  const image = new PNG({ width: 32, height: 32 })
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const r = (x - 16) ** 2 + (y - 18) ** 2
    const eye = y >= 14 && y <= 18 && (x === 11 || x === 12 || x === 20 || x === 21)
    if (r < 196) image.data.set(eye || r > 144 ? [48, 30, 60, 255] : [255, 214, 124, 255], (y * 32 + x) * 4)
  }
  asset('sun', { 'idle.png': PNG.sync.write(image), 'asset.json': { version: 1, kind: 'character',
    motions: { idle: { frameWidth: 32, frameHeight: 32, frameCount: 1 } } } })
  setRoom(now => ({ ...now, actors: [{ ...knight(400, 0, 'npc'), asset: 'sun', talk: { lines: ['안녕!', '저 별까지 실을 이어 볼래?', '길을 따라 걸어 봐.'] } }] }))
  await open()
  await page.mouse.click(...await at(24, ground - 1))
  await picked().getByRole('button', { name: '말하기', exact: true }).click()
  await picked().getByRole('button', { name: /저 별까지/ }).click()
  const bubble = picked().getByRole('button', { name: '말풍선', exact: true })
  await expect(bubble).toHaveAttribute('aria-pressed', 'false')
  await bubble.click()
  await expect(bubble).toHaveAttribute('aria-pressed', 'true')
  const line = picked().getByRole('textbox', { name: '대사' })
  await line.fill('저 별까지 실을 이어 볼까?')
  await line.press('Enter')
  await picked().getByRole('button', { name: '초상 · 없음', exact: true }).click()
  await picked().getByRole('group', { name: '초상 고르기' }).getByRole('button', { name: 'sun', exact: true }).click()
  await expect.poll(() => saved().actors[0].talk?.lineMotions?.[1]).toEqual({ line: '저 별까지 실을 이어 볼까?', motion: null, bubble: true })
  await picked().getByRole('button', { name: '앞으로', exact: true }).click()
  await expect.poll(() => saved().actors[0].talk?.lineMotions?.map(row => !!row.bubble)).toEqual([true, false, false])
  await line.fill('별을 모두 이으면\n밤하늘에 그림이\n나타나.')
  await line.press('Enter')
  await picked().getByRole('button', { name: /이어 보기/ }).click()
  const paper = picked().locator('.pt-bubble')
  await expect(paper).toContainText('밤하늘에 그림이')
  const first = (await paper.boundingBox())!
  await page.keyboard.press('z')
  await expect(paper).toContainText('나타나.')
  const last = (await paper.boundingBox())!
  expect(last.width).toBeLessThan(first.width)
  expect(last.height).toBe(first.height)
  const text = (await paper.getByText('나타나.').boundingBox())!
  expect(Math.abs(text.y + text.height / 2 - last.y - last.height / 2)).toBeLessThan(1)
})

test('W277 통행에서 그린 빈 발판에만 지형을 칠하고 한 번에 되돌린다', async () => {
  await open()
  const row = ground - 5
  await tool('지형')
  await card('칠할 것', '막힘').click()
  await paint([4, row], [5, row])
  await expect.poll(() => saved().pass[row].slice(4, 6)).toBe('==')
  await tool('통행')
  await room().getByRole('region', { name: '붓' }).getByRole('button', { name: '발판', exact: true }).click()
  await paint([4, row], [8, row])
  await paint([12, row - 3], [16, row - 3])
  await expect.poll(() => saved().pass[row].slice(4, 9)).toBe('=====')
  await tool('놓기')
  const menu = room().locator('.room-view-menu summary')
  await menu.click()
  const passage = room().getByRole('button', { name: '통행 보기 켬' })
  if (await passage.isVisible()) await passage.click()
  await menu.click()
  await page.mouse.move(0, 0)
  await expect.poll(() => saved().pass[row - 3].slice(12, 17)).toBe('=====')
  const before = saved()
  // Inside the top edge of an empty platform, away from the grid lines.
  const outline = () => canvas().evaluate((node, y) => {
    const board = node as HTMLCanvasElement
    return board.getContext('2d')!.getImageData(6 * 16 + 8, y * 16 + 1, 1, 1).data[3]
  }, row)
  expect(await outline()).toBeGreaterThan(0)
  const fill = room().getByRole('button', { name: /발판 8칸에/ })
  await fill.click()
  const expected = structuredClone(before.terrain)
  expected[row].fill(before.terrain[ROWS - 1][0], 6, 9)
  expected[row - 3].fill(before.terrain[ROWS - 1][0], 12, 17)
  await expect.poll(() => saved().terrain).toEqual(expected)
  expect(await outline()).toBe(0)
  expect(saved().pass).toEqual(before.pass)
  expect(saved().passEdits).toEqual(before.passEdits)
  await expect(fill).toHaveCount(0)
  await undo()
  await expect.poll(() => saved().terrain).toEqual(before.terrain)
  expect(saved().pass).toEqual(before.pass)
  await expect(fill).toBeVisible()
  expect(await outline()).toBeGreaterThan(0)
})

test('W163 E2·E5: 떠 있는 바닥은 발판이 되고 손으로 정한 통행은 남으며, 문은 그림째 놓고 끌어 옮긴다', async () => {
  await open()
  await tool('지형')
  await card('칠할 것', '막힘').click()
  await paint([4, ground - 5], [8, ground - 5])
  await expect.poll(() => saved().pass[ground - 5].slice(3, 10)).toBe('.=====.')
  // One stroke, floor and passage together, goes back at once.
  await undo()
  await expect.poll(() => saved().pass[ground - 5].slice(3, 10)).toBe('.......')
  expect(saved().passEdits).toEqual([])
  await paint([4, ground - 5], [8, ground - 5])
  await expect.poll(() => saved().pass[ground - 5].slice(4, 9)).toBe('=====')
  await tool('통행')
  await room().getByRole('region', { name: '붓' }).getByRole('button', { name: '막힘', exact: true }).click()
  await page.mouse.click(...await at(6, ground - 5))
  await expect.poll(() => saved().pass[ground - 5].slice(4, 9)).toBe('==#==')
  await tool('지형')
  await paint([9, ground - 5], [10, ground - 5])
  await expect.poll(() => saved().terrain[ground - 5][10]).toBe(saved().terrain[ROWS - 1][0])
  expect(saved().pass[ground - 5][6]).toBe('#')

  await tool('출입구')
  await card('놓을 문', '새 출입구').click()
  await page.mouse.click(...await at(14, ground - 1))
  await expect.poll(() => saved().exits.map(({ cell }) => cell)).toEqual([[COLS - 1, ground - 1], [14, ground - 1]])
  await page.keyboard.press('Escape')
  await pull(await at(14, ground - 1), await at(18, ground - 1))
  await expect.poll(() => saved().exits.map(({ cell }) => cell)).toEqual([[COLS - 1, ground - 1], [18, ground - 1]])
})

function publishBackground() {
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'lib', name: '작업실', createdAt: '2026-12-23T00:00:00.000Z' }))
  publishAixelBundle(join(library, 'exports', ASSET), 'lib', { assetId: ASSET, kind: 'background', name: '배경 1', profile: { gameId: GAME, version: 1 } }, {
    'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'background' })), 'background.png': png(200, 120, [90, 120, 160, 255]) })
}

test('W163: 배경은 끌어다 놓고, 가장자리로 잇거나 자르고, 화살표로 빠르기를 정한다', async () => {
  publishBackground()
  await open()
  await tool('방 그림')
  await card('놓을 방 그림', '배경 1').dragTo(canvas(), { targetPosition: { x: 240, y: 90 } })
  await expect.poll(() => saved().pictures?.length).toBe(1)
  await expect(picked()).toBeVisible()
  const first = saved().pictures![0]
  const right = grip(room(), /^오른쪽 가장자리 · /)
  await pullGrip(right, -40, 0, { during: () => expect(room().locator('.room-picture-live')).toContainText('만 씀') })
  await expect.poll(() => saved().pictures![0].crop?.[2]).toBeLessThan(200)
  await undo()
  await expect.poll(() => saved().pictures).toEqual([first])
  await pullGrip(right, 60)
  await expect.poll(() => saved().pictures![0].repeat).toBe('x')
  await pullGrip(grip(room(), /^움직이는 빠르기 · /), -45, 0, { end: true })
  await expect.poll(() => saved().pictures![0].parallax).toBeCloseTo(0.5, 1)
})

test('W163: 고른 것을 누를 때마다 하나씩 놓고, 빈 곳을 끌면 화면이 움직인다', async () => {
  await open()
  await kind('캐릭터')
  await card('놓을 것', 'knight').click()
  for (const x of [6, 12, 18]) await page.mouse.click(...await at(x, ground - 1))
  await expect.poll(() => saved().actors.length).toBe(3)
  await page.keyboard.press('Escape')
  await page.mouse.click(...await at(30, 2))
  expect(saved().actors).toHaveLength(3)

  await room().getByRole('button', { name: '4배', exact: true }).click()
  const stage = room().locator('.room-stage')
  const seen = () => stage.evaluate((node) => node.scrollLeft)
  await expect.poll(() => stage.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeGreaterThan(200)
  const box = await stage.boundingBox()
  if (!box) throw new Error('The stage is missing')
  const from = await seen()
  await pull([box.x + box.width / 2, box.y + 60], [box.x + box.width / 2 - 150, box.y + 60])
  await expect.poll(seen).toBe(from + 150)
  expect(saved().actors).toHaveLength(3)
})

test('W163: 「확인할 것」은 방 그림 밖에 있어 바닥 구석까지 칠할 수 있다', async () => {
  await open()
  await tool('지형')
  const notice = await room().getByRole('region', { name: '확인할 것' }).boundingBox()
  const stage = await room().locator('.room-stage').boundingBox()
  if (!notice || !stage) throw new Error('The notices or the stage are missing')
  expect(notice.y).toBeGreaterThanOrEqual(stage.y + stage.height)
  const before = saved().terrain[ROWS - 1][0]
  await room().getByRole('button', { name: /^빈 곳/ }).click()
  await page.mouse.click(...await at(0, ROWS - 1))
  await expect.poll(() => saved().terrain[ROWS - 1][0]).not.toBe(before)
})

test('W181: 방 가장자리를 끌어 넓히고 줄인다. 지워질 것이 있으면 먼저 묻고, 끝난 그림은 그 자리에서 잇는다', async () => {
  publishBackground()
  const placed = importRoomBackground({ id: GAME, path: game, aixelLibrary: library }, name, ASSET)
  if (!placed.ok) throw new Error(placed.message)
  setRoom((now) => ({ ...now, actors: [knight(8 * 16 + 8, 0, 'player'), knight(30 * 16 + 8, 1, 'enemy')],
    pictures: [{ id: placed.picture.id, file: placed.picture.file, at: [COLS * 16 - 200, 0], layer: 'back', order: 0 }] }))
  await open()
  const edge = (side: string) => grip(room(), new RegExp(`^방 ${side} 끝 · `))
  const note = room().getByRole('region', { name: '방 크기', exact: true })
  const width = () => saved().size[0]
  await edge('왼쪽').scrollIntoViewIfNeeded()
  await pullGrip(edge('왼쪽'), 3 * 16, 0, { during: () => expect(note).toContainText('37×14칸') })
  await expect.poll(() => [width(), saved().actors[0].at[0], saved().pictures?.[0].at]).toEqual([COLS - 3, 5 * 16 + 8, [COLS * 16 - 248, 0]])
  await page.keyboard.press('Meta+z')
  await expect.poll(() => [width(), saved().actors[0].at[0]]).toEqual([COLS, 8 * 16 + 8])

  await edge('오른쪽').scrollIntoViewIfNeeded()
  await pullGrip(edge('오른쪽'), -15 * 16)
  await expect(note).toContainText('지워짐')
  await page.keyboard.press('Escape')
  await expect(note).toBeHidden()
  expect(width()).toBe(COLS)
  await pullGrip(edge('오른쪽'), -15 * 16)
  await note.getByRole('button', { name: '지우고 줄이기' }).click()
  await expect.poll(() => [width(), saved().actors.length, saved().exits[0].cell[0]]).toEqual([COLS - 15, 1, COLS - 16])
  await undo()
  await expect.poll(() => [width(), saved().actors.length]).toEqual([COLS, 2])

  await edge('오른쪽').press('ArrowRight')
  await expect.poll(width).toBe(COLS + 1)
  const ended = room().getByRole('region', { name: '끝난 그림', exact: true })
  expect(saved().pictures?.[0].repeat).toBeUndefined()
  await ended.getByRole('button', { name: '옆으로 잇기' }).click()
  await expect.poll(() => saved().pictures?.[0].repeat).toBe('x')
  await expect(ended).toBeHidden()
  // No code of its own: nothing outside the rooms holds a cell to move.
  await expect(room().getByText('게임 데이터에서 옮길 칸 좌표')).toHaveCount(0)
})

test('W194: 목록을 펴 두어도 오른쪽 끝에 놓은 것의 단추를 누를 수 있다', async () => {
  setRoom((now) => ({ ...now, items: [{ asset: 'potion', at: [(COLS - 2) * 16 + 8, groundY()], order: 1 }] }))
  await open()
  await room().getByRole('button', { name: '2배', exact: true }).click()
  await room().getByRole('button', { name: /^놓은 것 \d+개$/ }).click()
  const list = room().getByRole('region', { name: '방에 놓은 것', exact: true })
  await list.locator('.room-props button').filter({ hasText: '물약' }).click()
  const [side, box] = [await picked().boundingBox(), await list.boundingBox()]
  expect(side!.x + side!.width <= box!.x || side!.y + side!.height <= box!.y).toBe(true)
  await picked().getByRole('button', { name: '자세히' }).click()
  await expect(picked().locator('.room-picked-body')).toBeVisible()
  await expect(list).toBeVisible()
})

test('W183: 게임을 끝내는 적을 차례로 나오는 적에 넣으면 끝이 지워진 것을 그 자리에서 알린다', async () => {
  setRoom((now) => ({ ...now, actors: [{ ...knight(200, 0, 'enemy'), end: true }, { ...knight(400, 1, 'spawn'), spawn: { list: ['knight'], gapMs: 2000 } }] }))
  await open()
  await pull(await at(12, ground - 2), await at(24, ground - 2), () => expect(room().getByText('차례에 넣기')).toBeVisible())
  await expect.poll(() => saved().actors).toHaveLength(1)
  expect(saved().actors[0]).not.toHaveProperty('end')
  const note = picked().getByText('「쓰러뜨리면 게임 끝」 지워짐', { exact: false })
  await expect(note).toBeVisible()
  if (process.env.WB_W183_SHOTS) await page.screenshot({ path: join(process.env.WB_W183_SHOTS, 'room-spawn-lost.png'), animations: 'disabled' })
  await undo()
  await expect.poll(() => saved().actors[0].end).toBe(true)
  await expect(note).toHaveCount(0)
})

test('W278: 양끝과 가운데에 한 줄로 그린 바닥을 모두 발판으로 저장한다', async () => {
  await open()
  await tool('지형')
  await card('칠할 것', '막힘').click()
  for (const x of [0, 16, 33]) await paint([x + 6, ground - 5], [x, ground - 5])
  await expect.poll(() => saved().pass[ground - 5]).toBe('=======.........=======..........=======')
})

test('밟는 선을 정하면 위에 선 적도 함께 옮기고 한 번에 되돌리며, 적을 그 선에 끌어다 놓는다', async () => {
  const top = (ground - 4) * 16
  setRoom(now => ({ ...now, version: 4, actors: [knight(176, 0, 'enemy'), knight(400, 1, 'enemy')].map((actor, i) => i ? actor : { ...actor, at: [176, top] }),
    props: [{ name: 'chest', x: 10, y: ground - 4, order: 2, pass: 'platform' }, { name: 'chest', x: 30, y: ground - 4, order: 3, pass: 'platform', standLine: [0, 40, 0] }] }))
  await open()
  await page.mouse.click(...await at(30, ground - 4))
  await expect(picked().getByText('밟는 선이 그림에서 벗어남')).toBeVisible()
  await page.mouse.click(...await at(10, ground - 4))
  await expect(picked().getByText('칸과 그림 8px 차이')).toBeVisible()
  await picked().getByRole('button', { name: '그림에 맞추기' }).click()
  await page.getByRole('button', { name: '적용', exact: true }).click()
  await expect.poll(() => [saved().props[0].standLine, saved().actors[0].at]).toEqual([[0, 32, 0], [176, top - 8]])
  await undo()
  await expect.poll(() => [saved().props[0].standLine, saved().actors[0].at]).toEqual([undefined, [176, top]])
  await room().getByRole('button', { name: '다시 하기', exact: true }).click()
  await expect.poll(() => saved().actors[0].at).toEqual([176, top - 8])
  // Its feet are a cell to the right of where it is held.
  await pull(await at(24, ground - 2), await at(10, ground - 7))
  await expect.poll(() => saved().actors[1].at).toEqual([184, top - 8])
})
