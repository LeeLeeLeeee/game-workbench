import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig, GameEntry } from '../../src/shared/types'
import { sha256File } from '../../src/main/infra/jsonStore'
import { launchApp } from '../fixtures/launch'
import { registeredRoomPath } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'
import { openPickedDetail } from './room-picks'

// 게임 지도 (W156). WB_W156_SHOTS: a folder for captures.
const appDir = join(__dirname, '..', '..')
let root: string, game: string, app: ElectronApplication | undefined, page: Page

function picture(name: string, kind: 'character' | 'item', color: [number, number, number]): void {
  const png = new PNG({ width: 16, height: 28, fill: true })
  for (let i = 0; i < png.data.length; i += 4) png.data.set([...color, 255], i)
  const dir = join(game, 'assets/characters', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, kind === 'item' ? `${name}.png` : '기준그림.png'), PNG.sync.write(png))
  if (kind === 'item') writeFileSync(join(dir, 'item.json'), JSON.stringify({ version: 1, grip: [8, 14] }))
  writeFileSync(join(dir, 'asset.json'), JSON.stringify(kind === 'item' ? { version: 1, kind, displayName: '열쇠', motions: {} }
    : { version: 1, kind, role: name === 'hero' ? 'player' : 'enemy', motions: { 기준그림: { frameWidth: 16, frameHeight: 28, frames: 1, fps: 1, loop: false } } }))
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-game-map-e2e-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="Map"\n\n[display]\nwindow/size/viewport_width=480\nwindow/size/viewport_height=270\n\n[workbench_pixel_screen]\nenabled=true\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 16 }))
  cpSync(join(appDir, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  picture('hero', 'character', [120, 170, 240])
  picture('bat', 'character', [220, 110, 100])
  picture('gold_key', 'item', [240, 200, 80])
})
test.afterEach(async () => {
  await app?.close()
  app = undefined
  rmSync(root, { recursive: true, force: true })
})

async function launch(entry: Partial<GameEntry> = {}): Promise<void> {
  const userData = join(root, 'userData')
  mkdirSync(userData, { recursive: true })
  const config: AppConfig = { games: [{ id: 'map', path: game, name: 'Map', godotPath: null, ...entry }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'map', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await size(1440, 900)
  await page.getByRole('navigation').getByRole('button', { name: '방', exact: true }).click()
  await expect(stage()).toBeVisible()
}
const size = async (width: number, height: number) => {
  await app!.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height])
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
}
const shot = async (name: string) => {
  const dir = process.env.WB_W156_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`), animations: 'disabled' })
}
const stage = () => page.getByRole('region', { name: '이 게임의 방' })
const part = (id: string) => stage().locator(`[data-map-id="${id}"]`)
const menu = () => stage().locator('.gm-menu')
const placement = (room: string) => JSON.parse(readFileSync(join(game, 'art/make', room, '05-map/placement.json'), 'utf8'))
const files = () => Object.fromEntries(readdirSync(game, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).filter((file) => !/room-drafts|\.DS_Store/.test(file)).map((file) => [file, sha256File(file)]))
const middle = async (id: string): Promise<[number, number]> => {
  const box = (await part(id).boundingBox())!
  return [box.x + box.width / 2, box.y + box.height / 2]
}
async function dragTo(from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 })
  await page.mouse.move(...to, { steps: 4 })
  await page.mouse.up()
}
async function blankRoom(at?: [number, number]): Promise<void> {
  const count = await stage().locator('.gm-room').count()
  const box = (await stage().boundingBox())!
  await dragTo(await middle('add-room'), at ?? [box.x + box.width / 2, box.y + box.height / 2])
  await menu().getByRole('button', { name: '빈 방' }).click()
  await expect(stage().locator('.gm-room')).toHaveCount(count + 1)
}
/** Puts characters where a hand would in the room editor. */
function actor(room: string, asset: string, at: [number, number], tag: string): void {
  const file = join(game, 'art/make', room, '05-map/placement.json')
  const room_ = placement(room)
  writeFileSync(file, JSON.stringify({ ...room_, actors: [...room_.actors, { asset, at, scale: 1, tag, order: room_.actors.length }], feet: { ...room_.feet, [asset]: [8, 28] } }))
}
const played = () => app!.evaluate(({ ipcMain }) => {
  const calls: string[] = []
  Object.assign(globalThis, { played: calls }) // Read back by scenes().
  ipcMain.removeHandler('wb:play-godot-scene')
  ipcMain.handle('wb:play-godot-scene', (_event, _game: string, scene: string) => { calls.push(scene); return { ok: true } })
})
const scenes = () => app!.evaluate(() => (globalThis as unknown as { played: string[] }).played)
/** Every answer on the channel comes `ms` later, as on a busy disk. */
const slow = (channel: string, ms: number) => app!.evaluate(({ ipcMain }, { channel, ms }) => {
  type Handler = (...args: unknown[]) => unknown
  const original = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers.get(channel)!
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (...args) => { const answer = await original(...args); await new Promise((done) => setTimeout(done, ms)); return answer })
}, { channel, ms })

test('W176: an opened room shows down to its floor, and all of it beside a picture wider than it', async () => {
  await launch()
  await blankRoom()
  const map = join(game, 'art/make/room/05-map')
  mkdirSync(join(map, 'pictures'), { recursive: true })
  writeFileSync(join(map, 'pictures/wide.png'), PNG.sync.write(new PNG({ width: 1280, height: 270, fill: true })))
  writeFileSync(join(map, 'placement.json'), JSON.stringify({ ...placement('room'), pictures: [{ id: 'wide', file: 'pictures/wide.png', at: [-400, 0], layer: 'back', order: 0 }] }))
  await stage().locator('.gm-room').first().click()
  await menu().getByRole('button', { name: '방 열기' }).click()
  const view = page.locator('.room-stage')
  const board = view.locator('.room-board')
  await expect(board).toBeVisible()
  await expect.poll(async () => {
    const [v, b] = [(await view.boundingBox())!, (await board.boundingBox())!]
    return b.y >= v.y && b.y + b.height <= v.y + v.height && b.x >= v.x && b.x + b.width <= v.x + v.width
  }).toBe(true)
})

test('makes two rooms, joins their doors by dragging and puts both in the game with one press', async () => {
  await launch()
  await expect(stage().getByText('아직 방이 없습니다')).toBeVisible()
  await shot('01-empty')
  await blankRoom()
  await blankRoom()
  // The second one was dropped on the first: it stands beside it.
  const places = Object.values(JSON.parse(readFileSync(join(game, 'workbench-rooms.json'), 'utf8')).rooms as Record<string, [number, number]>)
  expect(places).toHaveLength(2)
  expect(Math.abs(places[0][1] - places[1][1])).toBeGreaterThan(272)
  await page.getByRole('button', { name: '맞춤' }).click()
  await dragTo(await middle('door-room-exit_1'), await middle('door-room_2-exit_1'))
  await expect(stage().getByRole('status').filter({ hasText: '오가는 길을 이었습니다' })).toBeVisible()
  expect(placement('room').exits[0].link).toMatchObject({ room: 'room_2', exit: 'exit_1' })
  expect(placement('room_2').exits[0].link).toMatchObject({ room: 'room', exit: 'exit_1' })

  // From a door to an empty place: a copy, joined to it by a new door.
  actor('room', 'hero', [60, 240], 'player')
  actor('room_2', 'bat', [300, 240], 'enemy')
  const from = await middle('door-room_2-exit_1')
  await dragTo(from, [from[0] + 420, from[1] - 60])
  await menu().getByRole('button', { name: /복사/ }).click()
  await expect(stage().locator('.gm-room')).toHaveCount(3)
  await expect.poll(() => placement('room_2').exits[0].moreLinks?.length).toBe(1)
  await page.getByRole('button', { name: '맞춤' }).click()
  await expect(part('door-room_2-exit_1')).toContainText('둘 중 하나')

  await part('door-room_2-exit_1').click()
  await menu().getByRole('button', { name: '적을 다 잡으면' }).click()
  await expect.poll(() => placement('room_2').exits[0].opens).toBe('enemy-clear')
  await part('door-room-exit_1').click()
  await menu().getByRole('button', { name: '문 보상 열쇠' }).click()
  await expect.poll(() => placement('room').exits[0].reward).toEqual({ asset: 'gold_key' })
  const rewardDoor = part('door-room-exit_1')
  await expect(rewardDoor).toHaveAccessibleName(/보상 열쇠 · 일반 아이템/)
  await menu().getByRole('button', { name: '열쇠로 쓰기', pressed: false }).click()
  await expect(rewardDoor).toHaveAttribute('title', '보상 열쇠 · 문을 여는 열쇠')
  await expect(rewardDoor.locator('.gm-reward svg')).toBeVisible()
  await shot('02-joined')

  await expect(page.getByRole('button', { name: '전체 3' })).toBeVisible()
  await expect(part('room-room_3').locator('..')).toContainText('해 보기를 누르면 게임에 들어감')
  await played()
  await page.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect.poll(scenes).toEqual(['res://generated/rooms/room/published.tscn'])
  for (const room of ['room', 'room_2', 'room_3']) expect(existsSync(join(registeredRoomPath(game, room), 'map-preview.png'))).toBe(true)
  await expect(stage().locator('.gm-card img')).toHaveCount(3)
  await page.mouse.move(700, 200)
  await shot('03-in-game')
  await size(1180, 760)
  await page.getByRole('button', { name: '맞춤' }).click()
  await part('room-room').click()
  await expect(menu()).toContainText('게임 1판')
  await shot('04-small-window')
  const clipped = await page.evaluate(() => [...document.querySelectorAll('.game-map button, .game-map .gm-menu')].filter((node) => {
    const box = node.getBoundingClientRect()
    return box.width > 0 && (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight)
  }).map((node) => node.textContent))
  expect(clipped).toEqual([])
})

test('W209: 게임 검사 shows a door whose room is gone, and opens the map on that door', async () => {
  await launch()
  await blankRoom()
  await blankRoom()
  await page.getByRole('button', { name: '맞춤' }).click()
  await dragTo(await middle('door-room-exit_1'), await middle('door-room_2-exit_1'))
  await expect.poll(() => placement('room').exits[0].link?.room).toBe('room_2')
  rmSync(join(game, 'art/make/room_2'), { recursive: true })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '검사', exact: true }).click()
  const card = page.getByRole('region', { name: '게임 검사' }).locator('[data-check="door:room/exit_1"]')
  await expect(card).toContainText('가는 방 「room_2」이 없습니다')
  await expect(card.locator('.gc-spot')).toHaveCount(1)
  await expect(page.getByRole('button', { name: '다시 검사' })).toBeEnabled()
  await card.locator('.gc-open').click()
  await expect(part('door-room-exit_1')).toBeFocused()
  await expect(part('door-room-exit_1')).toBeInViewport()
})

test('asks first when a room was edited in the game, and puts none in', async () => {
  await launch()
  await blankRoom()
  await blankRoom()
  await page.getByRole('button', { name: '맞춤' }).click()
  await played()
  await page.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect.poll(scenes).toHaveLength(1)
  writeFileSync(join(registeredRoomPath(game, 'room_2'), 'map-ground.png'), 'edited')
  await dragTo(await middle('door-room-exit_1'), await middle('door-room_2-exit_1'))
  await expect.poll(() => placement('room').exits[0].link?.room).toBe('room_2')
  const before = files()
  await page.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  const dialog = page.getByRole('dialog', { name: '해 보기 전에 확인할 방' })
  await expect(dialog).toContainText('새 방 2')
  await shot('05-asks-first')
  await dialog.getByRole('button', { name: '취소' }).click()
  expect(files()).toEqual(before)
  expect(await scenes()).toHaveLength(1)

  await page.getByRole('button', { name: '게임 화면', exact: true }).click()
  const editor = page.getByRole('region', { name: '게임 화면', exact: true })
  await editor.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect(dialog).toContainText('새 방 2')
  await dialog.getByRole('button', { name: '이 방 빼고 해 보기' }).click()
  await expect.poll(scenes).toEqual(Array(2).fill('res://generated/rooms/room/published.tscn'))
  expect(readFileSync(join(registeredRoomPath(game, 'room_2'), 'map-ground.png'), 'utf8')).toBe('edited')
})

test('sets the campfire, the start and the screen on the map, and does it all with the keyboard', async () => {
  // A linked aixel library: its profile of this game says how tall the screen is.
  const library = join(root, 'library')
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'lib', name: 'lib' }))
  const screenHeight = () => {
    const file = join(library, 'profiles/map.json')
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).screenHeight : undefined
  }
  await launch({ aixelLibrary: library })
  await blankRoom()
  await blankRoom()
  actor('room', 'hero', [60, 240], 'player')
  await page.getByRole('button', { name: '맞춤' }).click()
  await played()
  await page.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect.poll(scenes).toHaveLength(1)
  await expect(part('start')).toBeVisible()

  const pending = page.getByText('누르면 바뀐 방 2개를 게임에 넣습니다')
  const todos = () => page.evaluate(async () => (await window.wb.todoList('map')).items
    .map(({ task }) => task).filter((task) => task.includes('게임에 넣기 전')).sort())
  await expect(pending).toHaveCount(0)

  // Doors: an arrow key picks the other door, Enter joins them.
  await part('door-room-exit_1').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect.poll(() => placement('room').exits[0].link?.room).toBe('room_2')

  await expect(pending).toBeVisible()
  await expect(page.getByRole('button', { name: '내 차례 2', exact: true })).toBeVisible()
  const linked = '바뀐 1건 · 게임에 넣기 전'
  await expect(stage().getByText(linked, { exact: true })).toHaveCount(2)
  await expect.poll(todos).toEqual([linked, linked])

  // The campfire: dropped on a room, moved with the arrow keys, taken back with undo.
  const target = await middle('room-room_2')
  await dragTo(await middle('door-room_2-exit_1'), await middle('door-room_2-exit_1'))
  const rest = stage().getByRole('button', { name: '모닥불', exact: true })
  const box = (await rest.boundingBox())!
  await page.keyboard.press('Escape')
  await dragTo([box.x + 20, box.y + 18], target)
  await expect.poll(() => placement('room_2').rest?.[1]).toBe(240)
  const [x] = placement('room_2').rest
  await part('rest-room_2').focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => placement('room_2').rest[0]).toBe(x + 16)
  await page.getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(() => placement('room_2').rest[0]).toBe(x)
  await part('room-room_2').click()
  await expect(menu()).toContainText('마지막으로 지난 모닥불')
  const back = stage().getByText('시작 방에서 오면 · 이 모닥불에서')
  await expect(back).toBeVisible()
  // Where the hero comes back is no trouble: red is for a room the start does not reach.
  await expect(back).not.toHaveAttribute('data-lost')
  // The room's window leaves the tools at the bottom in reach.
  const [windowBox, tools] = [(await menu().boundingBox())!, (await stage().getByRole('toolbar', { name: '지도 도구' }).boundingBox())!]
  expect(windowBox.y + windowBox.height).toBeLessThanOrEqual(tools.y)
  await shot('06-campfire')
  await page.keyboard.press('Escape')
  await expect(menu()).toHaveCount(0)

  // The start moves with its hero, and waits for the next try.
  await dragTo(await middle('start'), [target[0], target[1] + 10])
  await expect(part('start')).toContainText('해 보기를 누르면 여기서 시작')
  expect(placement('room').actors).toEqual([])
  expect(placement('room_2').actors[0]).toMatchObject({ asset: 'hero', tag: 'player' })
  await expect.poll(todos).toEqual(['바뀐 2건 · 게임에 넣기 전', '바뀐 3건 · 게임에 넣기 전'])
  await shot('07-start-waits')

  // The screen: only the two lines of project.godot change.
  await stage().getByRole('button', { name: '화면 480×270' }).click()
  const handle = page.getByRole('slider', { name: '게임 화면 크기' })
  await shot('08-screen')
  const spot = (await handle.boundingBox())!
  await dragTo([spot.x + 10, spot.y + 10], [spot.x + 60, spot.y - 20])
  await expect(stage().getByRole('button', { name: '화면 640×360' })).toBeVisible()
  expect(readFileSync(join(game, 'project.godot'), 'utf8')).toContain('[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=360\n\n[workbench_pixel_screen]')
  await expect.poll(screenHeight).toBe(360)
  await shot('09-screen-640')
  // 960×540 holds 480×270 twice, so the size is also marked as the game's own.
  await handle.focus()
  await page.keyboard.press('ArrowRight')
  await expect(stage().getByRole('button', { name: '화면 640×400' })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(stage().getByRole('button', { name: '화면 960×540' })).toBeVisible()
  expect(readFileSync(join(game, 'project.godot'), 'utf8')).toContain('[workbench_pixel_screen]\nenabled=true\nown_size=true')
  await expect.poll(screenHeight).toBe(540)
  await shot('09-screen-960')
  for (const name of ['화면 1280×720', '화면 1920×1080']) {
    await page.keyboard.press('ArrowRight')
    await expect(stage().getByRole('button', { name })).toBeVisible()
  }
  await expect.poll(screenHeight).toBe(1080)
  for (const name of ['화면 1280×720', '화면 960×540', '화면 640×400', '화면 640×360']) {
    await page.keyboard.press('ArrowLeft')
    await expect(stage().getByRole('button', { name })).toBeVisible()
  }
  await page.keyboard.press('ArrowLeft')
  await expect(stage().getByRole('button', { name: '화면 480×270' })).toBeVisible()
  await expect.poll(screenHeight).toBe(270)

  await page.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect.poll(scenes).toHaveLength(2)
  expect((await scenes())[1]).toBe('res://generated/rooms/room_2/published.tscn')
  await expect(part('start')).not.toContainText('해 보기를')
  await expect(pending).toHaveCount(0)
  await expect.poll(todos).toEqual([])
  await expect(page.getByRole('button', { name: '할 일 없음 2', exact: true })).toBeVisible()
})

test('says when the code decides and when the add-on is old', async () => {
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Map"\nrun/main_scene="res://main.tscn"\n')
  rmSync(join(game, 'addons/workbench_play/combat.gd'))
  await launch()
  await expect(page.getByText('이 게임은 코드가 정합니다.')).toBeVisible()
  await expect(page.getByRole('button', { name: '앱 것으로 바꾸기' })).toBeVisible()
  await shot('10-notices')
  await page.getByRole('button', { name: '앱 것으로 바꾸기' }).click()
  await expect(page.getByRole('button', { name: '앱 것으로 바꾸기' })).toHaveCount(0)
})

test('asks for the new add-on when the old one cannot show the chosen screen', async () => {
  const script = join(game, 'addons/workbench_play/pixel_screen.gd')
  writeFileSync(script, readFileSync(script, 'utf8').replace(/^const OWN_SCREEN_API := .*\n/m, ''))
  await launch()
  await blankRoom()
  const note = page.getByText('큰 게임 화면을 게임에서 쓰려면 새 실행 애드온 필요')
  await expect(page.getByRole('button', { name: '앱 것으로 바꾸기' })).toBeVisible()
  await expect(note).toHaveCount(0)
  await stage().getByRole('button', { name: '화면 480×270' }).click()
  await page.getByRole('slider', { name: '게임 화면 크기' }).focus()
  for (const name of ['화면 640×360', '화면 640×400', '화면 960×540']) {
    await page.keyboard.press('ArrowRight')
    await expect(stage().getByRole('button', { name })).toBeVisible()
  }
  await expect(note).toBeVisible()
  await shot('11-old-addon')
  await page.getByRole('button', { name: '앱 것으로 바꾸기' }).click()
  await expect(note).toHaveCount(0)
})

test('shows a second start where the hero can also arrive, and keeps one', async () => {
  await launch()
  await blankRoom()
  await blankRoom()
  actor('room', 'hero', [60, 240], 'player')
  actor('room_2', 'hero', [90, 240], 'player')
  await page.getByRole('button', { name: '맞춤' }).click()
  await dragTo(await middle('door-room-exit_1'), await middle('door-room_2-exit_1'))
  await expect.poll(() => placement('room').exits[0].link?.room).toBe('room_2')
  await expect(part('start')).toBeVisible()
  await expect(part('extra-room_2')).toContainText('시작이 또 있음')
  await shot('11-second-start')
  await part('extra-room_2').click()
  await menu().getByRole('button', { name: '치우기' }).click()
  await expect(part('extra-room_2')).toHaveCount(0)
  expect(placement('room_2').actors).toEqual([])
  expect(placement('room').actors).toHaveLength(1)
  // A room no door leads to keeps its own hero without a word.
  await part('room-room').click()
  await menu().getByRole('button', { name: '복사' }).click()
  await expect(stage().locator('.gm-room')).toHaveCount(3)
  actor('room_3', 'hero', [90, 240], 'player')
  await part('door-room-exit_1').click()
  await menu().getByRole('button', { name: '열쇠' }).first().click()
  await expect.poll(() => placement('room').exits[0].opens).toBe('key')
  await expect(part('extra-room_3')).toHaveCount(0)
})

test('opening the map of a game writes no file', async () => {
  await launch()
  await blankRoom()
  await app!.close()
  rmSync(join(game, 'workbench-rooms.json'))
  const before = files()
  await launch()
  await expect(part('room-room')).toBeVisible()
  await part('room-room').click()
  await expect(menu().getByRole('button', { name: '방 열기' })).toBeVisible()
  expect(files()).toEqual(before)
})

test('places game screen pieces on the room and keeps their anchors when reopened', async ({}, testInfo) => {
  const fixture = join(appDir, 'tests/fixtures/registration-game/quarter')
  for (const part of ['assets', 'art', '.workbench/settings.json', 'project.godot']) {
    cpSync(join(fixture, part), join(game, part), { recursive: true })
  }
  const keyDir = join(game, 'assets/characters/key_icon')
  writeFileSync(join(keyDir, '.workbench-registration'), JSON.stringify({ version: 1, source: { type: 'asset-tool' } }))
  await launch()

  const screenFile = join(game, 'workbench-screen.json')
  const saved = () => JSON.parse(readFileSync(screenFile, 'utf8'))
  const open = () => page.getByRole('button', { name: '게임 화면', exact: true }).click()
  await page.screenshot({ path: testInfo.outputPath('game-map.png'), animations: 'disabled', scale: 'css' })
  await open()
  const editor = page.getByRole('region', { name: '게임 화면', exact: true })
  const frame = editor.locator('.gs-frame')
  await expect(frame.locator('.gs-room')).toBeVisible()
  expect(existsSync(screenFile)).toBe(false)
  const point = async (x: number, y: number): Promise<[number, number]> => {
    const box = (await frame.boundingBox())!
    return [box.x + x * box.width, box.y + y * box.height]
  }
  const place = async (piece: string, x: number, y: number) => {
    const tray = editor.getByRole('button', { name: `${piece} 놓기` })
    await expect(tray).toBeEnabled()
    const box = (await tray.boundingBox())!
    await dragTo([box.x + box.width / 2, box.y + box.height / 2], await point(x, y))
    await expect(editor.getByRole('button', { name: piece, exact: true })).toBeVisible()
  }
  await place('보스 막대', 0.5, 0.11)
  await expect.poll(() => saved().boss?.at).toEqual({ center: 0, top: expect.any(Number) })
  const handle = editor.getByRole('button', { name: '보스 막대 길이' })
  const box = (await handle.boundingBox())!
  await dragTo([box.x + box.width / 2, box.y + box.height / 2], [box.x + box.width / 2 + 40, box.y + box.height / 2])
  await expect.poll(() => saved().boss.width).toBeGreaterThan(200)
  expect(saved().boss.at.center).toBe(0)

  // W182: what can be done with a piece never lies over the screen, and picking one does not resize it.
  await place('보스 막대', 0.5, 0.95)
  const size0 = (await frame.boundingBox())!, away = (await editor.getByRole('button', { name: '치우기' }).boundingBox())!
  expect(away.y).toBeGreaterThan(size0.y + size0.height)
  await page.screenshot({ path: testInfo.outputPath('boss-tools.png'), animations: 'disabled', scale: 'css' })
  await page.mouse.click(...await point(0.5, 0.5))
  await expect(editor.getByRole('button', { name: '치우기' })).toHaveCount(0)
  expect(await frame.boundingBox()).toEqual(size0)
  await place('보스 막대', 0.5, 0.11)

  await place('체력', 0.11, 0.09)
  await editor.getByRole('button', { name: '막대', exact: true }).click()
  await expect.poll(() => saved().health.style).toBe('bar')
  const placedHealth = saved().health
  await editor.getByLabel('체력 숨기기').click()
  await expect.poll(() => saved().hidden).toEqual({ health: true })
  await expect(frame.getByRole('button', { name: '체력', exact: true })).toHaveCount(0)
  await expect(editor.getByLabel('기본 하트')).toHaveCount(0)
  await editor.getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect.poll(() => saved().hidden).toBeUndefined()
  expect(saved().health).toEqual(placedHealth)
  await expect(editor.getByLabel('기본 하트')).toHaveCount(0)
  await place('돈', 0.94, 0.09)
  await place('열쇠', 0.94, 0.17)
  await editor.getByRole('button', { name: '그림 고르기' }).click()
  const image = editor.locator('.gs-icon-options').getByRole('button').filter({ has: page.locator('img') }).first()
  await image.click()
  await expect.poll(() => saved().key.image).toBe('assets/characters/key_icon/key_icon.png')
  // Shots show at the bottom right as soon as a weapon has a magazine, and are only written once they are placed.
  await expect(editor.getByLabel('기본 탄약')).toHaveCount(0)
  writeFileSync(join(game, 'workbench-weapons.json'), JSON.stringify({ version: 1, weapons: { gun: { skill: 'shoot', magazine: 6 } } }))
  await expect(editor.getByLabel('기본 탄약')).toBeVisible()
  expect(saved().ammo).toBeUndefined()
  await editor.getByLabel('탄약 숨기기').click()
  await expect(editor.getByLabel('기본 탄약')).toHaveCount(0)
  await editor.getByLabel('탄약 보이기').click()
  await expect(editor.getByLabel('기본 탄약')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('ammo.png'), animations: 'disabled', scale: 'css' })
  await place('탄약', 0.1, 0.9)
  await expect.poll(() => saved().ammo?.at).toEqual({ left: expect.any(Number), bottom: expect.any(Number) })
  await expect(editor.getByLabel('기본 탄약')).toHaveCount(0)
  await place('미니맵', 0.87, 0.86)
  const mapRoom = frame.locator('.gs-minimap .current')
  await expect(mapRoom).toBeVisible()
  const roomSize = await mapRoom.evaluate(room => [parseFloat((room as HTMLElement).style.width), parseFloat((room as HTMLElement).style.height)])
  expect(roomSize[0]).toBeLessThanOrEqual(24.001)
  expect(roomSize[1]).toBeLessThanOrEqual(16.001)
  await place('피해 숫자', 0.60, 0.50)
  await expect.poll(() => saved().damageNumbers).toBe(true)
  const undo = editor.getByRole('button', { name: '되돌리기', exact: true })
  const redo = editor.getByRole('button', { name: '다시 하기', exact: true })
  await undo.click()
  await expect.poll(() => saved().damageNumbers).toBeUndefined()
  await redo.click()
  await expect.poll(() => saved().damageNumbers).toBe(true)
  // The save may still be running: the key waits for it, as the button does.
  await editor.getByRole('button', { name: '피해 숫자', exact: true }).press('Control+z')
  await expect.poll(() => saved().damageNumbers).toBeUndefined()
  await expect(redo).toBeEnabled()
  await page.keyboard.press('Meta+Shift+KeyZ')
  await expect.poll(() => saved().damageNumbers).toBe(true)
  const before = saved()
  await page.mouse.click(...await point(0.5, 0.75))
  await page.screenshot({ path: testInfo.outputPath('game-screen.png'), animations: 'disabled', scale: 'css' })

  await editor.getByRole('button', { name: '게임 지도', exact: true }).click()
  await expect(stage()).toBeVisible()
  await size(1180, 760)
  await open()
  const boss = editor.getByRole('button', { name: '보스 막대', exact: true })
  await expect(boss).toBeVisible()
  const centered = (await boss.boundingBox())!
  expect(Math.abs(centered.x + centered.width / 2 - (await point(0.5, 0))[0])).toBeLessThan(2)
  expect(saved()).toEqual(before)
  await editor.getByRole('button', { name: '체력', exact: true }).click()
  await editor.getByRole('button', { name: '치우기' }).click()
  await expect(editor.getByLabel('기본 하트').locator('i')).toHaveCount(5)
  await editor.getByLabel('체력 숨기기').click()
  await expect.poll(() => saved().hidden).toEqual({ health: true })

  await editor.getByRole('button', { name: '게임 지도', exact: true }).click()
  rmSync(join(keyDir, 'key_icon.png'))
  await open()
  await expect(editor.getByTitle('등록 그림을 찾을 수 없습니다')).toBeVisible()
  await expect(editor.getByLabel('기본 하트')).toHaveCount(0)
  await editor.getByLabel('체력 보이기').click()
  await expect(editor.getByLabel('기본 하트')).toBeVisible()

  await editor.getByRole('button', { name: '게임 지도', exact: true }).click()
  writeFileSync(screenFile, '{"version":7}')
  await open()
  await expect(editor.getByRole('alert')).toContainText('게임 화면 배치 파일을 읽을 수 없습니다')
  await expect(editor.getByRole('button', { name: '미니맵 놓기' })).toBeDisabled()
  expect(readFileSync(screenFile, 'utf8')).toBe('{"version":7}')
})

for (const view of ['side', 'top-down']) {
  test(`a ${view} room entered by a door needs no start of its own, and two starts are pointed out`, async () => {
    writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view, tileSize: 16 }))
    await launch()
    await blankRoom()
    await blankRoom()
    const [from, to] = [placement('room').exits[0], placement('room_2').exits[0]].map(({ id }) => id)
    actor('room', 'hero', [60, 100], 'player')
    actor('room', 'hero', [90, 100], 'player')
    await page.getByRole('button', { name: '맞춤' }).click()
    const editor = page.getByRole('region', { name: '방 편집', exact: true })
    const missing = editor.getByText(/주인공 (시작 )?없음/)
    await part('room-room_2').dblclick()
    await expect(missing).toBeVisible()
    await page.getByRole('button', { name: '게임 지도', exact: true }).click()

    await dragTo(await middle(`door-room-${from}`), await middle(`door-room_2-${to}`))
    await expect.poll(() => placement('room').exits[0].link?.room).toBe('room_2')
    await part('room-room_2').dblclick()
    await expect(editor).toBeVisible()
    await expect(editor.getByText('알림 없음', { exact: true })).toBeVisible()
    await expect(missing).toHaveCount(0)
    await page.getByRole('button', { name: '게임 지도', exact: true }).click()

    await part('room-room').dblclick()
    await expect(editor.getByText(/^주인공 시작 2곳 · 하나만 남기세요/)).toBeVisible()
  })
}

test('W181: the screen size is set on the map before there is a room', async () => {
  await launch()
  await page.getByRole('toolbar', { name: '지도 도구' }).getByRole('button', { name: /^화면 480×270/ }).click()
  const size_ = stage().getByRole('slider', { name: '게임 화면 크기' })
  await expect(size_).toHaveAttribute('aria-valuetext', '480×270')
  await shot('w181-screen-without-rooms')
  await size_.press('ArrowRight')
  await expect(page.getByRole('toolbar', { name: '지도 도구' }).getByRole('button', { name: /^화면 640×360/ })).toBeVisible()
  const project = readFileSync(join(game, 'project.godot'), 'utf8')
  expect([/viewport_width=640/.test(project), /viewport_height=360/.test(project)]).toEqual([true, true])
})

test('W181: a grown room pushes the next one aside, doors are named by where they are, and the fire and the empty color show', async () => {
  writeFileSync(join(game, 'project.godot'), `${readFileSync(join(game, 'project.godot'), 'utf8')}\n[rendering]\nenvironment/defaults/default_clear_color=Color(0.2, 0.4, 0.6, 1)\n`)
  await launch()
  await blankRoom()
  await blankRoom()
  await page.getByRole('button', { name: '맞춤' }).click()
  await dragTo(await middle('door-room-exit_1'), await middle('door-room_2-exit_1'))
  await expect.poll(() => placement('room').exits[0].link?.room).toBe('room_2')
  const links = [placement('room').exits, placement('room_2').exits]
  // As after the first room was made wider by hand: the second one starts inside it.
  const { size: cells, tileSize } = placement('room')
  const file = join(game, 'workbench-rooms.json')
  writeFileSync(file, JSON.stringify({ version: 1, rooms: { room: [0, 0], room_2: [(cells[0] - 6) * tileSize, 0] } }))
  const map = join(game, 'art/make/room/05-map/placement.json')
  writeFileSync(map, JSON.stringify({ ...placement('room'), rest: [8 * tileSize + 8, 10 * tileSize] }))
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: '방', exact: true }).click()
  const cards = stage().locator('.gm-room')
  await expect(cards).toHaveCount(2)
  await expect.poll(async () => {
    const [a, b] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!]
    return Math.min(a.x + a.width, b.x + b.width) <= Math.max(a.x, b.x) || Math.min(a.y + a.height, b.y + b.height) <= Math.max(a.y, b.y)
  }).toBe(true)
  expect([placement('room').exits, placement('room_2').exits]).toEqual(links)
  await expect(part('door-room-exit_1')).toHaveAccessibleName(/(왼쪽|오른쪽|가운데) 문$/)
  await expect(part('room-room')).toHaveCSS('background-color', 'rgb(51, 102, 153)')
  await shot('w181-pushed')
  await part('room-room').dblclick()
  await expect(page.locator('.room-board').getByRole('img', { name: '모닥불' })).toBeVisible()
  await expect(page.locator('.room-board')).toHaveCSS('background-color', 'rgb(51, 102, 153)')
  await shot('w181-fire')
})

// W183. WB_W183_SHOTS: a folder for captures.
test('W183: the game ends at a door or with a boss, and the map, the room and one undo agree', async () => {
  const take = async (name: string) => { if (process.env.WB_W183_SHOTS) await page.screenshot({ path: join(process.env.WB_W183_SHOTS, `${name}.png`), animations: 'disabled' }) }
  await launch()
  await blankRoom()
  await blankRoom()
  actor('room', 'hero', [60, 240], 'player')
  actor('room_2', 'bat', [300, 240], 'boss')
  await page.getByRole('button', { name: '맞춤' }).click()
  await played()
  await page.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect.poll(scenes).toHaveLength(1)
  await expect(part('start')).toBeVisible()
  await dragTo(await middle('door-room-exit_1'), await middle('door-room_2-exit_1'))
  await expect.poll(() => placement('room_2').exits[0].link?.room).toBe('room')

  // On the map: what goes is shown before it is chosen.
  await part('door-room_2-exit_1').click()
  await menu().getByRole('button', { name: '여기서 게임 끝' }).click()
  await expect(menu()).toContainText('지워지는 것: 「새 방」 방과 오가는 길')
  await take('map-door-ask')
  expect(placement('room_2').exits[0]).not.toHaveProperty('end')
  await menu().getByRole('button', { name: '지우고 끝으로 정하기' }).click()
  await expect.poll(() => placement('room_2').exits[0].end).toBe(true)
  expect(placement('room').exits[0].link).toBeUndefined()
  await expect(part('door-room_2-exit_1')).toContainText('게임 끝')
  const warning = page.getByRole('alert').filter({ hasText: '시작 방에서 갈 수 없습니다' })
  await expect(warning).toContainText('「새 방 2」')
  await take('map-door-end-lost')
  await page.getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(() => placement('room').exits[0].link?.room).toBe('room_2')
  expect(placement('room_2').exits[0]).toMatchObject({ link: { room: 'room' } })
  await expect(warning).toHaveCount(0)

  // In the room: the boss, then the door whose other side is in the room before.
  await part('room-room_2').dblclick()
  const editor = page.getByRole('region', { name: '방 편집', exact: true })
  const canvas = editor.getByLabel('방 칸 편집')
  await expect(canvas).toBeVisible()
  const cell = async (x: number, y: number): Promise<[number, number]> => {
    const box = (await canvas.boundingBox())!
    return [box.x + x * box.width / 480, box.y + y * box.height / 272]
  }
  await page.mouse.click(...await cell(300, 226))
  await editor.getByRole('region', { name: '고른 것' }).getByRole('button', { name: '자세히' }).click()
  const ends = editor.getByRole('button', { name: '쓰러뜨리면 게임 끝' })
  await ends.click()
  await expect.poll(() => placement('room_2').actors[0].end).toBe(true)
  await expect(ends).toHaveAttribute('aria-pressed', 'true')
  await take('room-boss-end')
  await page.keyboard.press('Escape')
  await expect(editor.locator('.room-held-mark')).toContainText('게임 끝')

  await editor.getByRole('group', { name: '방 편집 도구' }).getByRole('button', { name: '출입구', exact: true }).click()
  const [col, row] = placement('room_2').exits[0].cell
  await page.mouse.click(...await cell(col * 16 + 8, row * 16 + 8))
  const door = editor.getByRole('button', { name: '여기서 게임 끝' })
  await door.click()
  await expect(editor.getByText('지워지는 것: 「새 방」 방과 오가는 길')).toBeVisible()
  await take('room-door-ask')
  expect(placement('room_2').exits[0].link).toBeDefined()
  await editor.getByRole('button', { name: '지우고 끝으로 정하기' }).click()
  await expect.poll(() => placement('room_2').exits[0]).toMatchObject({ end: true })
  expect(placement('room_2').exits[0].link).toBeUndefined()
  expect(placement('room').exits[0].link).toBeUndefined()
  await expect(editor.getByText('다른 방 1개의 돌아오는 길도 뗐습니다.')).toBeVisible()
  await expect(door).toHaveAttribute('aria-pressed', 'true')
  await take('room-door-end')
  await editor.getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect.poll(() => placement('room_2').exits[0].link?.room).toBe('room')
  await expect.poll(() => placement('room').exits[0].link?.room).toBe('room_2')
  expect(placement('room_2').exits[0]).not.toHaveProperty('end')
  expect(placement('room_2').actors[0].end).toBe(true)

  await page.getByRole('button', { name: '게임 지도', exact: true }).click()
  await expect(part('end-room_2-0')).toHaveText('쓰러뜨리면 게임 끝')
  await expect(warning).toHaveCount(0)
  await take('map-boss-end')

  // The words of the end screen, changed where they stand.
  await page.getByRole('button', { name: '게임 화면', exact: true }).click()
  const screen = page.getByRole('region', { name: '게임 화면', exact: true })
  const saved = () => JSON.parse(readFileSync(join(game, 'workbench-screen.json'), 'utf8'))
  await screen.getByRole('button', { name: '끝 화면' }).click()
  const words = screen.getByLabel('끝 화면의 글')
  await expect(words).toHaveValue('끝까지 왔습니다')
  await take('screen-end-default')
  await words.click()
  await words.fill('마을에 평화가 왔습니다')
  await words.press('Enter')
  await expect.poll(() => existsSync(join(game, 'workbench-screen.json')) && saved().end).toEqual({ text: '마을에 평화가 왔습니다' })
  await take('screen-end-own')
  await screen.getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect.poll(() => saved().end).toBeUndefined()
  await expect(words).toHaveValue('끝까지 왔습니다')
})

test('W199: one press of 「Godot에서 해 보기」 right after typing the end screen saves the words and starts the game', async () => {
  await launch()
  await blankRoom()
  actor('room', 'hero', [60, 240], 'player')
  await page.getByRole('button', { name: '게임 화면', exact: true }).click()
  const screen = page.getByRole('region', { name: '게임 화면', exact: true })
  const file = join(game, 'workbench-screen.json')
  const saved = () => JSON.parse(readFileSync(file, 'utf8')).end
  await played()
  await slow('wb:game-screen-save', 500)
  await screen.getByRole('button', { name: '끝 화면' }).click()
  const words = screen.getByLabel('끝 화면의 글')
  await words.fill('마을에 평화가 왔습니다')
  await screen.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect.poll(scenes).toHaveLength(1)
  expect(saved()).toEqual({ text: '마을에 평화가 왔습니다' })
  // With a step to go back to, 「되돌리기」 takes back what was just typed.
  await words.fill('끝')
  await screen.getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect(words).toHaveValue('마을에 평화가 왔습니다')
  await expect.poll(saved).toEqual({ text: '마을에 평화가 왔습니다' })
  // Words that could not be saved do not start the game.
  rmSync(file)
  mkdirSync(file)
  await words.fill('다른 끝')
  await screen.getByRole('button', { name: 'Godot에서 해 보기' }).click()
  await expect(screen.getByRole('alert')).toBeVisible()
  await expect(screen.getByRole('button', { name: 'Godot에서 해 보기' })).toBeEnabled()
  expect(await scenes()).toHaveLength(1)
})

for (const button of ['Godot에서 해 보기', '판으로 저장', /게임에 넣기$/]) {
  test(`W199: one press of ${button} right after typing a door's name in the room editor`, async () => {
    await launch()
    await blankRoom()
    actor('room', 'hero', [60, 240], 'player')
    await stage().locator('.gm-room').first().click()
    await menu().getByRole('button', { name: '방 열기' }).click()
    const room = page.getByRole('region', { name: '방 편집', exact: true })
    await played()
    await room.getByRole('button', { name: '출입구', exact: true }).click()
    await room.getByRole('region', { name: '놓을 문' }).getByRole('button', { name: /^오른쪽 문/ }).click()
    await openPickedDetail(room)
    await slow('wb:maker-room-save', 500)
    await room.getByRole('textbox', { name: '출입구 이름' }).fill('east')
    await room.getByRole('button', { name: button, exact: true }).first().click()
    await expect.poll(() => placement('room').exits[0].id, { timeout: 5000 }).toBe('east')
    if (button === 'Godot에서 해 보기') await expect.poll(scenes).toHaveLength(1)
    else if (button === '판으로 저장') {
      const version = join(game, 'art/make/room/room-versions/1.json')
      await expect.poll(() => existsSync(version)).toBe(true)
      expect(JSON.parse(readFileSync(version, 'utf8')).exits[0].id).toBe('east')
    } else await expect(page.locator('dialog[open]')).toBeVisible()
  })
}

test('W183: a door with a reward becomes the end, and undo and redo move its room and the one behind it together', async () => {
  await launch()
  await blankRoom()
  await blankRoom()
  await page.getByRole('button', { name: '맞춤' }).click()
  await dragTo(await middle('door-room-exit_1'), await middle('door-room_2-exit_1'))
  await expect.poll(() => placement('room_2').exits[0].link?.room).toBe('room')
  await part('door-room_2-exit_1').click()
  await menu().getByRole('button', { name: '문 보상 열쇠' }).click()
  await expect.poll(() => placement('room_2').exits[0].reward).toEqual({ asset: 'gold_key' })
  const doors = () => [placement('room').exits, placement('room_2').exits]
  const before = doors()
  const ended = [[{ id: 'exit_1', cell: before[0][0].cell, tall: true }], [{ id: 'exit_1', cell: before[1][0].cell, tall: true, end: true }]]

  // On the map.
  await page.keyboard.press('Escape')
  await part('door-room_2-exit_1').click()
  await menu().getByRole('button', { name: '여기서 게임 끝' }).click()
  await expect(menu()).toContainText('지워지는 것: 「새 방」 방과 오가는 길, 문 보상 열쇠')
  await menu().getByRole('button', { name: '지우고 끝으로 정하기' }).click()
  await expect.poll(doors).toEqual(ended)
  await stage().getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(doors).toEqual(before)
  await stage().getByRole('button', { name: '다시 하기' }).click()
  await expect.poll(doors).toEqual(ended)
  await stage().getByRole('button', { name: '되돌리기' }).click()
  await expect.poll(doors).toEqual(before)

  // In the room, twice around.
  await part('room-room_2').dblclick()
  const editor = page.getByRole('region', { name: '방 편집', exact: true })
  const canvas = editor.getByLabel('방 칸 편집')
  await expect(canvas).toBeVisible()
  await editor.getByRole('group', { name: '방 편집 도구' }).getByRole('button', { name: '출입구', exact: true }).click()
  const [col, row] = before[1][0].cell
  const box = (await canvas.boundingBox())!
  await page.mouse.click(box.x + (col + 0.5) * box.width / 30, box.y + (row + 0.5) * box.height / 17)
  await editor.getByRole('button', { name: '여기서 게임 끝' }).click()
  await expect(editor.getByText('지워지는 것: 「새 방」 방과 오가는 길, 문 보상 열쇠')).toBeVisible()
  await editor.getByRole('button', { name: '지우고 끝으로 정하기' }).click()
  await expect.poll(doors).toEqual(ended)
  for (let round = 0; round < 2; round++) {
    await editor.getByRole('button', { name: '되돌리기', exact: true }).click()
    await expect.poll(doors).toEqual(before)
    await expect(editor.getByText('다른 방 1개의 돌아오는 길도 되돌렸습니다.')).toBeVisible()
    await editor.getByRole('button', { name: '다시 하기', exact: true }).click()
    await expect.poll(doors).toEqual(ended)
    await expect(editor.getByText('다른 방 1개의 돌아오는 길도 뗐습니다.')).toBeVisible()
  }
})

test('W278: 두 번째 문을 놓을 때 첫 번째 문의 연결 안내가 남지 않는다', async ({}, testInfo) => {
  await launch()
  await blankRoom()
  await blankRoom()
  const first = placement('room')
  first.exits[0].link = { room: 'room_2', roomTitle: '새 방' }
  writeFileSync(join(game, 'art/make/room/05-map/placement.json'), JSON.stringify(first))
  writeFileSync(join(game, 'art/make/room_2/05-map/placement.json'), JSON.stringify({ ...placement('room_2'), exits: [] }))
  await page.getByRole('button', { name: '맞춤' }).click()
  await part('room-room_2').dblclick()
  const editor = page.getByRole('region', { name: '방 편집', exact: true })
  await editor.getByRole('button', { name: '출입구', exact: true }).click()
  const canvas = editor.getByLabel('방 칸 편집')
  const place = async (x: number) => {
    await editor.getByRole('button', { name: '새 출입구' }).click()
    const box = (await canvas.boundingBox())!
    await page.mouse.click(box.x + box.width * x, box.y + box.height / 2)
  }
  const linked = editor.getByText(/두 출입구 이어짐/)
  await place(0.35)
  await expect(linked).toBeVisible()
  await place(0.65)
  await expect.poll(() => placement('room_2').exits).toHaveLength(2)
  await page.screenshot({ path: testInfo.outputPath('second-door.png') })
  await expect(linked).toHaveCount(0)
  expect(placement('room_2').exits[0].link.room).toBe('room')
  expect(placement('room_2').exits[1].link).toBeUndefined()
})
