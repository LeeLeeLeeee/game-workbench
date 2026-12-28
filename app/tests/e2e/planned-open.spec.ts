// W208: what 기획판 sends is only filled in; the person's button makes it.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { appEnv, launchApp } from '../fixtures/launch'
import { captureDir } from '../fixtures/test-run'

const APP_DIR = join(__dirname, '..', '..')
const SHOTS = captureDir('WB_SHOTS', 'shots', APP_DIR)
test.describe.configure({ mode: 'serial' })

let root = ''
let folder = ''
let app: ElectronApplication
let page: Page

const newGame = (change: object = {}) => ({ screen: 'new-game', folder, name: '등불지기', size: [480, 270], view: 'side', genre: 'side-action', plan: { id: 'plan-1' }, ...change })
const send = (request: object) => promisify(execFile)(app.process().spawnfile, ['.'], {
  cwd: APP_DIR, timeout: 10000, env: appEnv(join(root, 'userData'), { QUIET_WINDOW: '1', GW_OPEN_HANDOFF: '1', GW_OPEN: JSON.stringify(request) })
})

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-planned-'))
  folder = join(root, 'games', 'lantern')
  mkdirSync(join(root, 'userData'))
  app = await launchApp(join(root, 'userData'), { env: { GW_OPEN: JSON.stringify(newGame()) } })
  page = await app.firstWindow()
})
test.afterAll(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('a new game waits for its button, then is made as planned', async () => {
  const dialog = page.getByRole('dialog', { name: '새 게임 만들기' })
  await expect(dialog.getByText('등불지기')).toBeVisible()
  await expect(dialog.getByText('480 × 270px')).toBeVisible()
  await expect(dialog.getByRole('checkbox', { name: /매끄러운 그림/ })).toHaveCount(0)
  await expect(dialog.getByText('옆모습', { exact: true })).toBeVisible()
  await page.screenshot({ path: join(SHOTS, 'planned-new-game.png') })
  await dialog.getByRole('button', { name: '취소' }).click()
  await expect(dialog).toHaveCount(0)
  expect(existsSync(folder)).toBe(false)

  await send(newGame({ size: [480, 0] }))
  await expect(page.getByRole('alert').filter({ hasText: '화면 크기는' })).toBeVisible()
  await expect(dialog).toHaveCount(0)

  await send(newGame())
  await dialog.getByRole('button', { name: '게임 만들기' }).click()
  await expect(page.getByRole('dialog', { name: '등불지기' })).toBeVisible()
  await expect(dialog).toHaveCount(0)
  expect(JSON.parse(readFileSync(join(folder, '.workbench', 'planned.json'), 'utf8'))).toEqual({ version: 1, plan: 'plan-1', rooms: {} })
  await page.screenshot({ path: join(SHOTS, 'planned-game-made.png') })

  await send(newGame())
  await expect(page.getByRole('alert').filter({ hasText: '이미 있는 폴더' })).toBeAttached()
})

test('a large planned game offers smooth fit before creating it', async () => {
  const large = join(root, 'games', 'large')
  await send(newGame({ folder: large, name: '큰 마을', size: [1920, 1080], heroHeight: 384 }))
  const dialog = page.getByRole('dialog', { name: '새 게임 만들기' })
  const smooth = dialog.getByRole('checkbox', { name: /매끄러운 그림/ })
  await expect(smooth).not.toBeChecked()
  await expect(dialog.getByText(/하트와 글자/)).toBeVisible()
  const height = dialog.getByRole('slider')
  await expect(height).toHaveAttribute('aria-valuenow', '112')
  await smooth.check()
  await expect(height).toHaveAttribute('aria-valuenow', '384')
  await smooth.uncheck()
  await expect(height).toHaveAttribute('aria-valuenow', '112')
  await smooth.check()
  await page.screenshot({ path: join(SHOTS, 'planned-smooth.png') })
  await dialog.getByRole('button', { name: '게임 만들기' }).click()
  await expect(dialog).toHaveCount(0)
  expect(JSON.parse(readFileSync(join(large, 'art/make/_game.json'), 'utf8')).smoothHeight).toBe(384)
  expect(readFileSync(join(large, 'project.godot'), 'utf8')).toContain('smooth=true')
})

test('a listed game opens on its map, and an unknown one says so', async () => {
  await send({ screen: 'game', folder })
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('dialog', { name: '등불지기' })).toHaveCount(0)
  await send({ screen: 'game', folder: root })
  await expect(page.getByRole('alert').filter({ hasText: '목록에 없는 게임' })).toBeVisible()
})

test('the hero height of the plan is dragged to one the game can have', async () => {
  const clock = join(root, 'games', 'clock')
  await send(newGame({ folder: clock, name: '시계방', size: [960, 540], heroHeight: 86 }))
  const picker = page.getByRole('dialog', { name: '새 게임 만들기' }).getByRole('region', { name: '주인공 키' })
  await expect(picker.getByRole('status')).toHaveText('기획 86px → 제작 88px')
  await page.screenshot({ path: join(SHOTS, 'planned-hero.png') })
  const hero = picker.getByRole('slider', { name: '주인공 머리 끌기' })
  const box = (await hero.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y - 400, { steps: 4 })
  await page.mouse.up()
  await expect(picker.getByRole('status')).toHaveText('기획 86px → 제작 112px')
  await hero.press('ArrowDown')
  await picker.getByRole('button', { name: '키 한 단계 작게' }).click()
  await expect(picker.getByRole('status')).toHaveText('기획 86px → 제작 104px')
  await page.getByRole('button', { name: '게임 만들기' }).click()
  await expect(page.getByRole('dialog', { name: '시계방' })).toBeVisible()
  expect(JSON.parse(readFileSync(join(clock, 'art', 'make', '_game.json'), 'utf8'))).toMatchObject({ tileSize: 16, characterHeightRatio: 6.5 })
})

test('planned rooms are confirmed over the game map, then made with their doors', async () => {
  const rooms = [{ piece: 'a', name: '입구', at: [0, 0], start: true }, { piece: 'b', name: '촛불 복도', at: [700, 0] }]
  const ask = (more: object[] = [], doors = [{ a: 'a', b: 'b' }]) => ({ screen: 'new-rooms', folder, plan: { id: 'plan-1' }, rooms: [...rooms, ...more], doors })
  const dialog = page.getByRole('dialog', { name: '기획의 방 만들기' })
  await send(ask())
  await expect(dialog.getByRole('region', { name: '새로 만들 방' }).getByRole('listitem')).toHaveCount(2)
  await expect(dialog.getByRole('region', { name: '이을 문' })).toContainText('입구 ↔ 촛불 복도')
  expect(existsSync(join(folder, 'art', 'make', 'room'))).toBe(false)
  await dialog.getByRole('button', { name: '방 만들기' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('방 2개', { exact: true })).toBeVisible()

  await send(ask([{ piece: 'c', name: '종탑', at: [1400, 0] }, { piece: 'd', name: '지하', at: [1400, 500] }], [{ a: 'a', b: 'b' }, { a: 'b', b: 'c' }, { a: 'b', b: 'd' }]))
  await expect(dialog.getByRole('region', { name: '문만 이을 방' }).getByRole('listitem')).toHaveCount(2)
  await expect(dialog.getByRole('region', { name: '이을 문' }).getByRole('listitem')).toHaveText(['촛불 복도 ↔ 종탑'])
  await expect(dialog.getByRole('region', { name: '직접 놓아야 할 문' }).getByRole('listitem')).toHaveText(['촛불 복도 ↔ 지하'])
  await expect(dialog.getByText('이미 이어진 문 1개는 그대로 둡니다.')).toBeVisible()
  await page.screenshot({ path: join(SHOTS, 'planned-rooms.png') })
  await dialog.getByRole('button', { name: '방 만들기' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '문 1개는 놓을 자리가 없어 만들지 않았습니다. 방을 열어 직접 놓으세요: 촛불 복도 ↔ 지하' })).toBeVisible()
  expect(JSON.parse(readFileSync(join(folder, '.workbench', 'planned.json'), 'utf8')).rooms).toEqual({ a: 'room', b: 'room_2', c: 'room_3', d: 'room_4' })
  await expect(page.getByText('방 4개', { exact: true })).toBeVisible()
  await page.getByRole('toolbar', { name: '지도 도구' }).getByRole('button', { name: '맞춤' }).click()
  await page.screenshot({ path: join(SHOTS, 'planned-rooms-made.png') })

  await send(ask())
  await expect(page.getByRole('alert').filter({ hasText: '이미 모두 있습니다' })).toBeVisible()
})

test('a goal, a sketch and a door rule wait in the room until they are applied there', async () => {
  const assetId = '11111111-1111-4111-8111-111111111111'
  // As the first import of an asset leaves it.
  const settingsFile = join(folder, '.workbench', 'settings.json')
  writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(readFileSync(settingsFile, 'utf8')), characterDir: 'assets/characters' }))
  const picture = new PNG({ width: 16, height: 16 })
  picture.data.fill(255)
  for (const [name, displayName, source] of [['coin', '동전', null], ['spring', '태엽', { type: 'asset-tool', assetId }]] as const) {
    const dir = join(folder, 'assets', 'characters', name)
    mkdirSync(dir, { recursive: true })
    const files = { 'item.json': { version: 1 }, 'asset.json': { version: 1, kind: 'item', displayName, motions: { [name]: { frameWidth: 16, frameHeight: 16, frameCount: 1 } } },
      ...(source && { '.workbench-registration': { version: 1, source } }) }
    for (const [file, content] of Object.entries(files)) writeFileSync(join(dir, file), JSON.stringify(content))
    writeFileSync(join(dir, `${name}.png`), PNG.sync.write(picture))
  }
  const goal = { item: 'spring', name: '뛰는 태엽', count: 3, destination: '괘종시계 앞', action: '시계추가 흔들린다', asset: assetId }
  const sketch = { size: [96, 54], blocks: [[0, 48, 96, 6], [30, 30, 20, 3], [60, 20, 10, 10]] }
  const ask = (count: number) => ({ screen: 'new-rooms', folder, plan: { id: 'plan-1' }, rooms: [
    { piece: 'e', name: '시계방', at: [0, 1000], goal: { ...goal, count }, sketch }, { piece: 'f', name: '다락', at: [700, 1000] }], doors: [{ a: 'e', b: 'f', opens: 'key', need: { id: 'k', name: '녹슨 열쇠' } }] })
  const dialog = page.getByRole('dialog', { name: '기획의 방 만들기' })
  await send(ask(3))
  await expect(dialog.getByRole('region', { name: '새로 만들 방' })).toContainText('목표 · 뛰는 태엽 3개를 모아 「괘종시계 앞」에 도착')
  await expect(dialog.getByRole('region', { name: '이을 문' })).toContainText('시계방 쪽 문 · 열쇠로 열림 · 필요한 것: 녹슨 열쇠')
  await page.screenshot({ path: join(SHOTS, 'planned-goal-ask.png') })
  await dialog.getByRole('button', { name: '방 만들기' }).click()
  await expect(dialog).toHaveCount(0)

  await send({ screen: 'game', folder, room: 'room_5' })
  const plan = page.getByRole('region', { name: '기획에서 온 것' })
  const card = page.locator('.room-plan-card')
  const openCard = async () => {
    await expect(card).toBeVisible()
    if (await card.getAttribute('open') === null) await card.locator('summary').click()
  }
  await openCard()
  await expect(plan).toContainText('목표 · 뛰는 태엽 3개')
  await expect(plan.getByText('연결 필요').first()).toBeVisible()
  const shapes = plan.getByRole('group', { name: '방 그림의 도형' }).getByRole('button')
  await expect(shapes).toHaveCount(3)
  await expect(shapes.nth(1)).toHaveAccessibleName('도형 2 · 발판')
  await shapes.nth(2).click()
  await expect(shapes.nth(2)).toHaveAccessibleName('도형 3 · 발판')
  await shapes.nth(2).click()
  await expect(shapes.nth(2)).toHaveAccessibleName('도형 3 · 장식')
  await plan.getByRole('button', { name: '방 위에 겹쳐 보기' }).click()
  await page.screenshot({ path: join(SHOTS, 'planned-room-plan.png') })
  await plan.getByRole('button', { name: /^방에 적용/ }).click()
  await expect(plan.getByText('방에 더 옮길 칸 없음')).toBeVisible()
  await page.screenshot({ path: join(SHOTS, 'planned-room-applied.png') })
  await page.keyboard.press('Meta+z')
  await expect(plan.getByRole('button', { name: /^방에 적용/ })).toBeVisible()
  await page.keyboard.press('Meta+Shift+z')
  await expect(plan.getByText('방에 더 옮길 칸 없음')).toBeVisible()

  // The item made from the plan's own aixel asset is offered first; the person ties it.
  const items = plan.getByRole('group', { name: '뛰는 태엽에 이을 게임 아이템' }).getByRole('button')
  await expect(items).toHaveCount(3)
  await expect(items.nth(1)).toHaveAccessibleName('태엽 · 같은 aixel 에셋')
  await items.nth(1).click()
  await expect(plan.getByText('연결함', { exact: true })).toBeVisible()
  await plan.getByRole('button', { name: '방 목표로 옮기고 도착할 곳 그리기' }).click()
  await expect(page.getByRole('region', { name: '방 목표' })).toContainText('어디까지 가야 하나요?')
  await page.screenshot({ path: join(SHOTS, 'planned-goal-draft.png') })
  const board = (await page.getByLabel('방 칸 편집').boundingBox())!
  const at = (x: number, y: number): [number, number] => [board.x + (x + 0.5) * board.width / 30, board.y + (y + 0.5) * board.height / 17]
  await page.mouse.move(...at(3, 12))
  await page.mouse.down()
  await page.mouse.move(...at(6, 14), { steps: 6 })
  await page.mouse.up()
  await expect(plan.getByText('방 목표와 같음')).toBeVisible()
  const saved = () => JSON.parse(readFileSync(join(folder, 'art', 'make', 'room_5', '05-map', 'placement.json'), 'utf8')).goal
  await expect.poll(saved).toEqual({ item: 'spring', count: 3, area: [3, 12, 4, 3] })

  await send(ask(4))
  await expect(dialog.getByRole('heading', { name: '바뀐 기획 1건을 받을까요?' })).toBeVisible()
  await expect(dialog.getByRole('region', { name: '바뀐 기획' })).toContainText('뛰는 태엽 3개를 모아 「괘종시계 앞」에 도착 → 뛰는 태엽 4개를 모아')
  await page.screenshot({ path: join(SHOTS, 'planned-changed.png') })
  await dialog.getByRole('button', { name: '기획 받기' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '방은 그대로입니다' })).toBeVisible()
  await send({ screen: 'game', folder, room: 'room_5' })
  await openCard()
  await expect(plan).toContainText('목표 · 뛰는 태엽 4개')
  await expect(plan.getByText('방에 더 옮길 칸 없음')).toBeVisible()
  await expect(plan).toContainText('방 · 태엽 3개')
  expect(saved()).toEqual({ item: 'spring', count: 3, area: [3, 12, 4, 3] })
  await plan.getByRole('button', { name: '방 목표를 기획 값으로 바꾸기' }).click()
  await expect.poll(saved).toEqual({ item: 'spring', count: 4, area: [3, 12, 4, 3] })
  await page.screenshot({ path: join(SHOTS, 'planned-goal-changed.png') })
})

test('a door the floor of the sketch would bury is moved onto it only when asked', async () => {
  const sketch = { size: [96, 54], blocks: [[0, 44, 96, 10]] }
  await send({ screen: 'new-rooms', folder, plan: { id: 'plan-1' }, rooms: [{ piece: 'g', name: '등대 아래', at: [0, 2000], sketch }, { piece: 'h', name: '등탑', at: [1200, 2000] }],
    doors: [{ a: 'g', b: 'h', opens: 'enemy-clear' }] })
  const dialog = page.getByRole('dialog', { name: '기획의 방 만들기' })
  await dialog.getByRole('button', { name: '방 만들기' }).click()
  await expect(dialog).toHaveCount(0)
  const room: string = JSON.parse(readFileSync(join(folder, '.workbench', 'planned.json'), 'utf8')).rooms.g
  await send({ screen: 'game', folder, room })
  const card = page.locator('.room-plan-card')
  await expect(card).toBeVisible()
  if (await card.getAttribute('open') === null) await card.locator('summary').click()
  const plan = page.getByRole('region', { name: '기획에서 온 것' })
  const saved = () => JSON.parse(readFileSync(join(folder, 'art', 'make', room, '05-map', 'placement.json'), 'utf8')).exits
  const [exit] = saved()
  expect(exit).toMatchObject({ cell: [29, 14], opens: 'enemy-clear', link: { exit: 'exit_1' } })

  const place = plan.getByRole('group', { name: '「오른쪽 문 · 등탑」 출입구 자리' })
  const apply = plan.getByRole('button', { name: /^방에 적용/ })
  await expect(place).toContainText('방 그림의 바닥에 묻힘')
  await expect(apply).toBeDisabled()
  await place.getByRole('button', { name: '그대로 두기' }).click()
  await expect(apply).toBeEnabled()
  await expect(apply).not.toContainText('출입구')
  await place.getByRole('button', { name: '바닥 위로 옮기기' }).click()
  await expect(apply).toContainText('출입구 1개')
  await place.scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(SHOTS, 'planned-room-buried-door.png') })
  await apply.click()
  await expect(plan.getByText('방에 더 옮길 칸 없음')).toBeVisible()
  await expect(place).toHaveCount(0)
  await expect.poll(saved).toEqual([{ ...exit, cell: [29, 13] }])
  await page.screenshot({ path: join(SHOTS, 'planned-room-door-moved.png') })
  // The floor and the door go back in one step, and come again in one.
  await page.keyboard.press('Meta+z')
  await expect.poll(saved).toEqual([exit])
  await expect(place).toBeVisible()
  await page.keyboard.press('Meta+Shift+z')
  await expect.poll(saved).toEqual([{ ...exit, cell: [29, 13] }])
  await expect(place).toHaveCount(0)
})

test('an empty folder picked as the library says how to make one in aixel', async () => {
  const empty = join(root, 'empty-library')
  mkdirSync(empty)
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
  }, empty)
  const pick = () => page.evaluate(async () => window.wb.aixelPickLibrary((await window.wb.getState()).games[0].id))
  expect(await pick()).toEqual({ problem: expect.stringMatching(/새 보관함으로 만드세요.*같은 폴더를 다시/) })
  writeFileSync(join(empty, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'l', name: 'L' }))
  expect(await pick()).toMatchObject({ library: empty, profile: { status: 'written' } })
})
