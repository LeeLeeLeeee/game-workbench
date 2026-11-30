import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { mapCellPosition, mapTerrainName, mapTileHeight, type MapOutput, type MapSettings } from '../../src/shared/maker/map'
import { IPC } from '../../src/shared/ipc'
import type { Point } from '../../src/shared/maker/projection'
import { paintRoomTerrain } from '../../src/shared/maker/room'
import type { AppConfig } from '../../src/shared/types'
import { copyRoomExample, floor, lava, legacyRoom, placementPath, readPlacement, registeredRoomPath, roomTiles } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const appDir = join(__dirname, '../..')
const blank = 'second_cave'
const blocked = '이미 게임에 넣은 방을 고쳐 다시 넣는 것은 아직 안 됩니다'
const settings: MapSettings = { size: [8, 9], tileSize: 16, view: 'quarter', tilesets: [], props: [], description: '' }
const oldSettings: MapSettings = { ...settings, size: [16, 12] }
let root: string, game: string, userData: string, app: ElectronApplication | null, page: Page

async function launch() {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
  app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-e2e-'))
  game = join(root, 'game')
  userData = join(root, 'userData')
  copyRoomExample(appDir, game)
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'room', path: game, name: 'Room editor', godotPath: null }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'room', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  await launch()
})

test.afterEach(async () => {
  await app?.close()
  app = null
  if (root) rmSync(root, { recursive: true, force: true })
})

async function restart() {
  await app?.close()
  app = null
  await launch()
}

const room = () => page.getByRole('region', { name: '방 편집', exact: true })
const publish = () => room().getByRole('button', { name: '게임에 넣기', exact: true })
const choose = (name: string) => room().getByRole('combobox', { name, exact: true })
const lavaBrush = () => room().getByRole('button', { name: 'Dark cooled lava crust with sparse warm orange fissures.', exact: true })
const card = (kind: 'registered' | 'make', name: string) =>
  page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="${kind}:${name}"]`)

async function list() {
  const back = page.getByRole('button', { name: '에셋', exact: true })
  if (!await page.getByRole('main', { name: '에셋 목록' }).isVisible()) {
    await back.first().click()
  }
}

async function openLegacy() {
  await card('registered', legacyRoom).click()
  await page.getByRole('tab', { name: '방 편집', exact: true }).click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
}

async function cell(setting: MapSettings, point: Point): Promise<Point> {
  const box = await room().getByLabel('방 칸 편집').boundingBox()
  if (!box) throw new Error('The room canvas is missing')
  const [left, top] = mapCellPosition(setting, ...point)
  return [box.x + left + setting.tileSize / 2, box.y + top + mapTileHeight(setting) / 2]
}

test('creates a blank room, saves a live stroke, reopens from the maker list, and registers the room', async () => {
  await openLegacy()
  await room().getByRole('button', { name: '이 방으로 새 방', exact: true }).click()
  const form = room().getByRole('form', { name: '이 방으로 새 방' })
  await expect(form.getByLabel('가로 칸 수')).toHaveValue(String(oldSettings.size[0]))
  await expect(form.getByLabel('세로 칸 수')).toHaveValue(String(oldSettings.size[1]))
  await form.getByLabel('방 이름').fill(blank)
  await form.getByLabel('가로 칸 수').fill('8')
  await form.getByLabel('세로 칸 수').fill('9')
  await form.getByRole('button', { name: '빈 방 만들기' }).click()
  await expect(room().getByText('놓은 프롭 없음')).toBeVisible()
  await expect(publish()).toBeDisabled()
  await expect(room().getByText('옛 형식에서 온 방 · 지형 통행 확인 필요')).toBeVisible()
  await choose('타일셋').selectOption(roomTiles)
  await choose('위 지형').selectOption(floor)
  await choose('아래 지형').selectOption(lava)
  await room().getByRole('button', { name: '연결', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).tilesets).toEqual([{ name: roomTiles, upper: floor, lower: lava }])
  const bounds = await room().getByLabel('방 칸 편집').boundingBox()
  await lavaBrush().click()
  await page.mouse.move(...await cell(settings, [2, 2]))
  await page.mouse.down()
  await expect.poll(() => readPlacement(game, blank).terrain[2][2]).toBe(lava)
  await page.mouse.move(...await cell(settings, [4, 2]))
  await expect.poll(() => readPlacement(game, blank).terrain[2].slice(2, 5)).toEqual([lava, lava, lava])
  await page.mouse.up()
  expect(await room().getByLabel('방 칸 편집').boundingBox()).toEqual(bounds)
  await room().getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).terrain[2].slice(2, 5)).toEqual([floor, floor, floor])
  await room().getByRole('button', { name: '다시 하기', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).terrain[2].slice(2, 5)).toEqual([lava, lava, lava])
  await room().getByRole('button', { name: '통행', exact: true }).click()
  await page.mouse.click(...await cell(settings, [3, 3]))
  expect(existsSync(registeredRoomPath(game, blank))).toBe(false)

  await restart()
  await list()
  await card('make', blank).click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
  expect(readPlacement(game, blank).pass[3][3]).toBe('#')
  await expect(choose('위 지형')).toHaveValue(floor)
  await expect(choose('아래 지형')).toHaveValue(lava)
  await choose('위 지형').selectOption(lava)
  await choose('아래 지형').selectOption(floor)
  await room().getByRole('button', { name: '연결 저장', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).tilesets).toEqual([{ name: roomTiles, upper: lava, lower: floor }])
  await room().getByRole('button', { name: '연결 해제', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).tilesets).toEqual([])
  await choose('위 지형').selectOption(lava)
  await choose('아래 지형').selectOption(floor)
  await room().getByRole('button', { name: '연결', exact: true }).click()
  await room().getByRole('button', { name: '통행 확인', exact: true }).click()
  await expect(page.getByText('아직 게임에 넣지 않음')).toBeVisible()
  await publish().click()
  await expect.poll(() => existsSync(join(registeredRoomPath(game, blank), 'map-preview.png'))).toBe(true)
  const exported = JSON.parse(readFileSync(join(registeredRoomPath(game, blank), 'map.json'), 'utf8'))
  expect(exported).toMatchObject({ version: 2, pass: readPlacement(game, blank).pass, terrain: readPlacement(game, blank).terrain })
  expect(existsSync(join(registeredRoomPath(game, blank), 'map-ground.png'))).toBe(true)
  const sheet = page.getByRole('region', { name: '게임에 넣은 에셋', exact: true })
  await expect(sheet.getByText('인물·벽·출구 배치는 방 편집 탭에서 고칩니다.', { exact: true })).toBeVisible()
  await expect(sheet.getByRole('button', { name: /다시 만들기/ })).toHaveCount(0)
  await sheet.getByRole('tab', { name: '방 편집', exact: true }).click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
  await expect(room().getByRole('button', { name: /다시 만들기/ })).toHaveCount(0)
  await expect(room().getByRole('button', { name: '이 방으로 새 방', exact: true })).toBeVisible()
})

test('keeps the registered v1 card, preview and registration block after moving a prop and restarting', async () => {
  await openLegacy()
  await expect(publish()).toBeDisabled()
  await room().getByRole('button', { name: 'draft_cave_rock · 1, 1', exact: true }).click()
  await expect(room().getByRole('img', { name: '등록된 방 그림' })).toBeVisible()
  await page.mouse.click(...await cell(oldSettings, [2, 2]))
  await expect.poll(() => readPlacement(game, legacyRoom).props[0]).toMatchObject({ x: 2, y: 2 })
  await expect(room().getByRole('img', { name: '등록된 방 그림' })).toBeVisible()
  expect(readPlacement(game, legacyRoom).passCheck).toBe('needed')

  await restart()
  await list()
  await expect(card('registered', legacyRoom)).toContainText('작업 파일 있음')
  await expect(card('registered', legacyRoom)).not.toContainText(blocked)
  await expect(card('make', legacyRoom)).toHaveCount(0)
  await openLegacy()
  await expect(room().getByText('옛 형식에서 온 방 · 지형 통행 확인 필요')).toBeVisible()
  await expect(room().getByRole('button', { name: 'draft_cave_rock · 2, 2', exact: true })).toBeVisible()
  await expect(room().getByRole('img', { name: '등록된 방 그림' })).toBeVisible()
  await expect(publish()).toBeDisabled()
  await room().getByRole('button', { name: '통행 확인', exact: true }).click()
  await expect.poll(() => readPlacement(game, legacyRoom).passCheck).toBeUndefined()

  await restart()
  await list()
  await openLegacy()
  await expect(publish()).toBeDisabled()
  await expect(room().getByText('출구 없음')).toBeVisible()
  await expect(room().getByText(blocked, { exact: true })).toBeVisible()
})

test('recovers a refused stroke on top of a concurrent room edit and continues painting', async () => {
  await openLegacy()
  const external = readPlacement(game, legacyRoom)
  external.props[0].x = 4
  writeFileSync(placementPath(game, legacyRoom), JSON.stringify(external))
  await lavaBrush().click()
  await page.mouse.click(...await cell(oldSettings, [1, 0]))
  await expect(room().getByRole('alert')).toContainText('다른 창이나 파일에서 방이 바뀌었습니다')
  await room().getByRole('button', { name: '작업 초안 복구', exact: true }).click()
  await expect(room().getByRole('button', { name: 'draft_cave_rock · 4, 1', exact: true })).toBeVisible()
  expect(readPlacement(game, legacyRoom).terrain[0][1]).toBe(lava)
  await lavaBrush().click()
  await page.mouse.click(...await cell(oldSettings, [2, 0]))
  await expect.poll(() => readPlacement(game, legacyRoom).terrain[0].slice(1, 3)).toEqual([lava, lava])
})

test('shows both values for each draft conflict and keeps the draft until both choices are saved', async () => {
  await openLegacy()
  const base = readPlacement(game, legacyRoom)
  const draft = await page.evaluate(({ base, name, session, color }) => {
    const mine = structuredClone(base)
    mine.terrainEdits = [1, 2, 3].map((x) => ({ x, y: 0, terrain: color }))
    return window.wb.makerRoomDraft('room', name, session, mine, base)
  }, { base, name: legacyRoom, session: randomUUID(), color: floor })
  if (!draft.ok) throw new Error(draft.message)
  writeFileSync(placementPath(game, legacyRoom), JSON.stringify(paintRoomTerrain(base, [[1, 0], [2, 0]], lava)))
  await list()
  await openLegacy()
  await room().getByRole('button', { name: '작업 초안 복구', exact: true }).click()
  const panel = room().getByRole('region', { name: '작업 초안 충돌' })
  const first = panel.getByRole('listitem').filter({ hasText: '지형 · 1, 0' })
  const second = panel.getByRole('listitem').filter({ hasText: '지형 · 2, 0' })
  const terrainName = (id: string) => {
    const index = base.terrains.findIndex((terrain) => terrain.id === id)
    return mapTerrainName(base.terrains[index], index)
  }
  await expect(first).toContainText(`저장된 값 · ${terrainName(lava)}`)
  await expect(first).toContainText(`내 값 · ${terrainName(floor)}`)
  expect(readPlacement(game, legacyRoom).terrainEdits).toContainEqual({ x: 3, y: 0, terrain: floor })
  expect(readPlacement(game, legacyRoom).terrain[0].slice(1, 3)).toEqual([lava, lava])
  await first.getByRole('button', { name: '저장된 값 유지' }).click()
  await expect(panel.getByRole('listitem')).toHaveCount(1)
  expect(existsSync(join(game, draft.path))).toBe(true)
  await second.getByRole('button', { name: '내 값 적용' }).click()
  await expect(panel).toHaveCount(0)
  expect(readPlacement(game, legacyRoom).terrain[0].slice(1, 3)).toEqual([lava, floor])
  expect(existsSync(join(game, draft.path))).toBe(false)
})

test('shows the registered tileset under review and lets a one-terrain room skip it', async () => {
  const file = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const old = JSON.parse(readFileSync(file, 'utf8')) as MapOutput
  writeFileSync(file, JSON.stringify({ ...old, terrains: old.terrains.filter((terrain) => terrain.id === floor),
    terrain: old.terrain.map((row) => row.map(() => floor)), missingTilesets: [] }))
  const maker = join(game, 'art/make', roomTiles)
  cpSync(join(appDir, '../examples/sprite-lab/art/make', roomTiles), maker, { recursive: true })
  const statusFile = join(maker, 'status.json')
  const state = JSON.parse(readFileSync(statusFile, 'utf8')) as { steps: { '05-tileset': { state: string } } }
  state.steps['05-tileset'].state = 'needs_review'
  writeFileSync(statusFile, JSON.stringify(state))

  await openLegacy()
  await expect(choose('타일셋')).toHaveValue(roomTiles)
  await expect(room().getByText(`${roomTiles} · 제작 쪽은 재검수 중`)).toBeVisible()
  await room().getByRole('button', { name: '이 방으로 새 방', exact: true }).click()
  const form = room().getByRole('form', { name: '이 방으로 새 방' })
  await form.getByLabel('방 이름').fill(blank)
  await form.getByRole('button', { name: '빈 방 만들기' }).click()
  await expect(room().getByText('놓은 프롭 없음')).toBeVisible()
  await expect(room().getByRole('button', { name: '연결', exact: true })).toBeDisabled()
  await room().getByRole('button', { name: '쓰지 않음', exact: true }).click()
  await expect(room().getByText('쓰지 않음', { exact: true })).toBeVisible()
  await room().getByRole('button', { name: '통행 확인', exact: true }).click()
  await publish().click()
  await expect.poll(() => existsSync(join(registeredRoomPath(game, blank), 'map.json'))).toBe(true)
})

test('finishes queued strokes on window close while the first save reply is pending', async () => {
  await openLegacy()
  if (!app) throw new Error('The app is missing')
  await app.evaluate(({ ipcMain, BrowserWindow }, channel) => {
    // Gate the first real reply until the window starts closing. The save itself still writes normally.
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const save = handlers.get(channel)
    if (!save) throw new Error('The room save handler is missing')
    ipcMain.removeHandler(channel)
    ipcMain.handleOnce(channel, async (...args) => {
      ipcMain.handle(channel, save)
      const result = await save(...args)
      const window = BrowserWindow.getAllWindows()[0]
      await new Promise<void>((resolve) => window.once('close', () => resolve()))
      return result
    })
  }, IPC.makerRoomSave)

  await lavaBrush().click()
  await page.mouse.click(...await cell(oldSettings, [1, 0]))
  await expect.poll(() => readPlacement(game, legacyRoom).terrain[0][1]).toBe(lava)
  await page.mouse.click(...await cell(oldSettings, [2, 0]))
  await expect(room().getByRole('status')).toHaveText('저장 중…')
  expect(readPlacement(game, legacyRoom).terrain[0][2]).toBe(floor)

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await expect.poll(() => readPlacement(game, legacyRoom).terrain[0].slice(1, 3)).toEqual([lava, lava])
})

test('keeps foot depth and placement order in the app, reopened room and numbered Godot scenes', async () => {
  const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
  test.skip(!existsSync(godot), 'Godot executable is missing')
  writeFileSync(join(game, 'project.godot'), [
    '[application]', 'config/name="Room editor"', '[display]', 'window/size/viewport_width=224',
    'window/size/viewport_height=112', 'window/dpi/allow_hidpi=false', '[rendering]',
    'renderer/rendering_method="gl_compatibility"'
  ].join('\n') + '\n')
  cpSync(join(appDir, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
  const originalMap = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const original = readFileSync(originalMap)
  const go = promisify(execFile)
  const board = () => room().locator('.room-board')
  const screenshot = async () => {
    await page.mouse.move(0, 0)
    return PNG.sync.read(await board().screenshot({ scale: 'css' }))
  }
  const pixel = ({ width, data }: PNG, x = 109, y = 46) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]
  // This point is opaque in both the example knight and rock, including the two-pixel shifts.
  const rock = [20, 18, 26, 255]
  const knight = [107, 115, 133, 255]
  // App screenshots go through the display colour profile and can drift by one step per channel.
  const near = (got: number[], want: number[]) => expect(got.map((v, i) => Math.abs(v - want[i]) <= 3)).toEqual(want.map(() => true))
  const sceneFile = (number: number) => `generated/rooms/${legacyRoom}/${number}/room.tscn`
  const capture = async (number: number) => {
    const file = join(root, `scene-${number}.png`)
    const output = await go(godot, ['--path', game, '--resolution', '224x112', '--script', 'res://room-capture.gd',
      '--', `res://${sceneFile(number)}`, file], { timeout: 30_000 })
    expect(output.stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
    const image = PNG.sync.read(readFileSync(file))
    expect([image.width, image.height]).toEqual([224, 112])
    return image
  }
  const makeScene = async (number: number) => {
    await room().getByRole('button', { name: 'Godot 장면 만들기', exact: true }).click()
    await expect(room().getByRole('heading', { name: `Godot 장면 ${number}`, exact: true })).toBeVisible()
  }
  const place = async (name: string) => {
    await room().getByRole('button', { name, exact: true }).click()
    await page.mouse.click(...await cell(oldSettings, [7, 5]))
  }
  const footY = async (y: number) => {
    const field = room().getByLabel('발밑 Y', { exact: true })
    await field.fill(String(y))
    await field.press('Enter')
  }
  const placing = () => room().getByRole('button', { name: '놓기', exact: true }).click()

  await openLegacy()
  await placing()
  await place('extra_rock')
  await place('knight')
  await room().getByText('저장 중…', { exact: true }).waitFor({ state: 'hidden' })
  await room().getByLabel('꼬리표', { exact: true }).fill('player')
  await room().getByLabel('꼬리표', { exact: true }).press('Enter')
  await footY(54)
  near(pixel(await screenshot()), rock)
  await makeScene(1)
  expect(pixel(await capture(1))).toEqual(rock)

  await footY(58)
  near(pixel(await screenshot()), knight)
  await makeScene(2)
  expect(pixel(await capture(2))).toEqual(knight)

  await footY(56)
  near(pixel(await screenshot()), knight)
  await place('draft_cave_rock')
  near(pixel(await screenshot()), rock)
  await place('knight')
  await expect.poll(() => readPlacement(game, legacyRoom).actors[1]?.at).toEqual([112, 52])

  if (!app) throw new Error('The app is missing')
  await app.evaluate(({ ipcMain }, channel) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const save = handlers.get(channel)
    if (!save) throw new Error('The room save handler is missing')
    ipcMain.removeHandler(channel)
    ipcMain.handleOnce(channel, async (...args) => {
      ipcMain.handle(channel, save)
      const gate = globalThis as typeof globalThis & { releaseRoomSave?: () => void }
      await new Promise<void>((resolve) => { gate.releaseRoomSave = resolve })
      return save(...args)
    })
  }, IPC.makerRoomSave)
  await footY(56)
  await expect(room().getByRole('status')).toHaveText('저장 중…')
  expect(readPlacement(game, legacyRoom).actors[1].at).toEqual([112, 52])
  near(pixel(await screenshot()), knight)
  await app.evaluate(() => {
    const gate = globalThis as typeof globalThis & { releaseRoomSave?: () => void }
    if (!gate.releaseRoomSave) throw new Error('The room save has not reached the gate')
    gate.releaseRoomSave()
    delete gate.releaseRoomSave
  })
  await makeScene(3)
  expect(pixel(await capture(3))).toEqual(knight)
  const scene = join(game, sceneFile(3))
  const handEdited = readFileSync(scene, 'utf8') + '\nwalk_speed = 120.0\n'
  writeFileSync(scene, handEdited)

  await restart()
  await list()
  await openLegacy()
  await placing()
  near(pixel(await screenshot()), knight)
  const items = room().getByRole('complementary', { name: '방 정보' })
  await items.getByRole('button', { name: 'draft_cave_rock · 7, 5', exact: true }).click()
  await page.mouse.click(...await cell(oldSettings, [9, 5]))
  await expect.poll(() => readPlacement(game, legacyRoom).props.at(-1)).toMatchObject({ x: 9, y: 5 })
  near(pixel(await screenshot(), 125, 54), rock)
  await makeScene(4)
  expect(pixel(await capture(4), 125, 54)).toEqual(rock)
  expect(pixel(await capture(3), 125, 54)).not.toEqual(rock)
  expect(readFileSync(scene, 'utf8')).toBe(handEdited)
  expect(readFileSync(originalMap)).toEqual(original)
})
