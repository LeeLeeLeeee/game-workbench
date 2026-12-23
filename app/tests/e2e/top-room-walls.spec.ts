// W93 ③: a top-down wall set from aixel goes into a room: import, wall tool, surround (with the base floor question),
// partitions and L rooms drawn by the contract, door frames picked by the wall, and the new-room perimeter copy.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { openPickedDetail, pickFrom } from './room-picks'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { aixelAssetName } from '../../src/main/assets/aixelIdentity'
import { createRoom } from '../../src/main/maker/roomEditor'
import { mapCellPosition, mapTileHeight, writeMapOutput, type MapSettings } from '../../src/shared/maker/map'
import type { Point } from '../../src/shared/maker/projection'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { topWallGrid } from '../../src/shared/maker/roomWalls'
import { TOP_WALL_REQUIRED, topWallPieces } from '../../src/shared/maker/topWalls'
import type { AppConfig } from '../../src/shared/types'
import { publishTileBundle, TILE_ASSETS, TILE_LIBRARY, tileJson } from '../fixtures/aixel-tiles'
import { copyRoomExample, placementPath, readPlacement, registeredRoomPath } from '../fixtures/rooms'
import { TOP_DOOR_STATES, topDoorFiles, topDoorName, topWallSetFiles, TOP_WALL_SET, TOP_WALL_TILE } from '../fixtures/top-wall'
import { BOX_DOOR_STATES, BOX_WALL_SET, boxDoorFiles, boxDoorName, boxWallSetFiles, type BoxDoorState } from '../fixtures/box-wall'
import type { ExitSide } from '../../src/shared/maker/topWalls'
import { MANUAL_AGENTS } from './agents-off'
import { captureDir } from '../fixtures/test-run'

const appDir = join(__dirname, '../..')
const SHOTS = captureDir('TOP_WALL_SHOTS', 'top-wall-shots', appDir)
const wall = aixelAssetName(TILE_ASSETS.wall.id)
const doorSides: readonly ExitSide[] = ['up', 'side', 'down']
const doorId = (side: ExitSide, state: string) =>
  `5a0d0000-0000-4000-8000-${String(doorSides.indexOf(side) * 3 + TOP_DOOR_STATES.indexOf(state as 'closed')).padStart(12, '0')}`
/** The game's name for a door frame imported from aixel (W93 review 8): `aixel_<ID>`, its set still `top_door`. */
const door = (side: ExitSide, state: string) => aixelAssetName(doorId(side, state))
const rightDoorId = (state: BoxDoorState) => `5a0d0000-0000-4000-8000-00000000001${BOX_DOOR_STATES.indexOf(state)}`
const size: Point = [10, 8]
const setting: Pick<MapSettings, 'size' | 'tileSize' | 'view'> = { size, tileSize: TOP_WALL_TILE, view: 'top-down' }
let root: string, game: string, library: string, app: ElectronApplication | null, page: Page

const room = () => page.getByRole('region', { name: '방 편집', exact: true })
const roomButton = (name: string) => room().getByRole('button', { name, exact: true })
const choose = (name: string) => room().getByRole('group', { name, exact: true })
const card = (kind: 'registered' | 'make', name: string) =>
  page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="${kind}:${name}"]`)
const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) })

async function list() {
  if (!await page.getByRole('main', { name: '에셋 목록' }).isVisible()) await page.getByRole('button', { name: '에셋', exact: true }).first().click()
}
async function openRoom(kind: 'registered' | 'make', name: string) {
  await list()
  await card(kind, name).click()
  const tab = page.getByRole('tab', { name: '방 편집', exact: true })
  await expect(room().or(tab).first()).toBeVisible()
  if (!await room().isVisible()) await tab.click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
}
async function cell(point: Point): Promise<Point> {
  const box = await room().getByLabel('방 칸 편집').boundingBox()
  if (!box) throw new Error('The room canvas is missing')
  const [left, top] = mapCellPosition(setting, ...point)
  return [box.x + left + setting.tileSize / 2, box.y + top + mapTileHeight(setting) / 2]
}
async function drag(from: Point, to: Point) {
  await page.mouse.move(...await cell(from))
  await page.mouse.down()
  await page.mouse.move(...await cell(to), { steps: 8 })
  await page.mouse.up()
}
const contract = (placement: RoomPlacement) => topWallPieces(topWallGrid(placement),
  { [wall]: { present: new Set(Array.from({ length: TOP_WALL_REQUIRED }, (_, i) => i)), fallback: 0 } }).pieces

/** A registered top-down room: floor inside, a dark border (not walkable) where walls go, optional walls of `wall`. */
function registerRoom(name: string, walls: (x: number, y: number) => boolean = () => false) {
  const folder = registeredRoomPath(game, name)
  mkdirSync(folder, { recursive: true })
  const edge = (x: number, y: number) => x === 0 || y === 0 || x === size[0] - 1 || y === size[1] - 1
  const map = writeMapOutput({
    version: 1, size, tileSize: TOP_WALL_TILE, view: 'top-down',
    terrain: Array.from({ length: size[1] }, (_, y) => Array.from({ length: size[0] }, (_, x) => edge(x, y) ? 'dark' : 'floor')),
    terrains: [{ id: 'floor', name: '바닥', color: '#7c5236' }, { id: 'dark', name: '어둠', color: '#101018' }],
    props: [], missingTilesets: [], junctions: 0, preview: { size: [size[0] * TOP_WALL_TILE, size[1] * TOP_WALL_TILE], origin: [0, 0] }
  }, {})
  map.terrains = map.terrains.map((terrain) => terrain.id === 'dark' ? { ...terrain, pass: 'block' } : terrain)
  map.walls = map.walls.map((row, y) => row.map((_, x) => walls(x, y) ? wall : null))
  map.wallSets = map.walls.flat().some(Boolean) ? [{ name: wall, height: TOP_WALL_TILE, lowHeight: TOP_WALL_TILE }] : []
  map.wallPieces = contract(map)
  writeFileSync(join(folder, 'map.json'), JSON.stringify(map))
  writeFileSync(join(folder, 'asset.json'), JSON.stringify({
    version: 1, kind: 'map', motions: { 'map-preview': { frameWidth: size[0] * TOP_WALL_TILE, frameHeight: size[1] * TOP_WALL_TILE, frameCount: 1 } }
  }))
}

async function launch() {
  const userData = join(root, 'userData')
  mkdirSync(userData, { recursive: true })
  const config: AppConfig = { games: [{ id: 'top', path: game, name: 'Top walls', godotPath: null }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'top', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
  app = await electron.launch({ args: [`--user-data-dir=${userData}`, '.'], cwd: appDir,
    env: { ...env, WB_USER_DATA: userData, QUIET_WINDOW: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // The points below are game pixels: the room is shown at 1배 instead of filling the window.
  await page.evaluate(() => localStorage.setItem('wb.room.zoom', '1'))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
}

/** The wall set from the library through 「aixel에서 가져오기」; returns the screen with the import done. */
async function importWall() {
  await list()
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await app!.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, library)
  await page.getByRole('button', { name: 'aixel 라이브러리 고르기' }).click()
  await page.getByRole('button', { name: new RegExp(TILE_ASSETS.wall.name) }).click()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
}

function publishDoor(id: string, name: string, meta: Buffer, image: Buffer) {
  const folder = join(library, 'exports', id)
  const files = { 'asset.json': tileJson({ version: 1, kind: 'prop', palette: { file: null, colors: ['#5f8a4f', '#2e648a'] } }),
    'prop.json': meta, 'prop.png': image }
  mkdirSync(folder, { recursive: true })
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(folder, file), bytes)
  writeFileSync(join(folder, 'export.json'), tileJson({
    version: 2, libraryId: TILE_LIBRARY, assetId: id, exportVersion: 1, kind: 'prop', name,
    profile: null, motions: {}, exportedAt: '2026-12-08T08:00:00.000Z', rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([file, bytes]) => [file, createHash('sha256').update(bytes).digest('hex')]))
  }))
}

function publishRightDoors() {
  const frames = boxDoorFiles()
  for (const state of BOX_DOOR_STATES) {
    const name = boxDoorName('side-right', state)
    publishDoor(rightDoorId(state), name, frames[`assets/${name}/prop.json`], frames[`assets/${name}/${name}.png`])
  }
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-top-wall-e2e-'))
  game = join(root, 'game')
  library = join(root, 'library')
  copyRoomExample(appDir, game)
  mkdirSync(join(library, 'exports'), { recursive: true })
  writeFileSync(join(library, 'library.json'), tileJson({ schemaVersion: 1, libraryId: TILE_LIBRARY, name: '벽 작업실' }))
  const prefix = `assets/${TOP_WALL_SET}/`
  publishTileBundle(library, 'wall', 1, Object.fromEntries(Object.entries(topWallSetFiles())
    .map(([path, bytes]) => [path.slice(prefix.length), bytes])))
  // W93 review 8: the nine door frames are aixel prop bundles, brought in through 「aixel에서 가져오기」.
  const doors = topDoorFiles()
  for (const side of doorSides) {
    for (const state of TOP_DOOR_STATES) {
      const name = topDoorName(side, state)
      publishDoor(doorId(side, state), `문틀 ${side} ${state}`, doors[`assets/${name}/prop.json`], doors[`assets/${name}/${name}.png`])
    }
  }
  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [2] }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  mkdirSync(SHOTS, { recursive: true })
})

test.afterEach(async () => {
  await app?.close()
  app = null
  if (root) rmSync(root, { recursive: true, force: true })
})

test('imports a top-down wall set, walls a room with its pieces, picks door frames and copies the perimeter', async () => {
  test.setTimeout(120_000)
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'top-down', tileSize: TOP_WALL_TILE }))
  registerRoom('top_source')
  registerRoom('top_walled', (x, y) => x === 0 || y === 0 || x === size[0] - 1 || y === size[1] - 1)
  for (const name of ['top_room', 'top_l']) {
    expect(createRoom(game, 'top_source', name, size)).toEqual({ ok: true })
    // A new room starts with plain floor: give it the dark border the walls will stand on.
    const placement = readPlacement(game, name)
    expect(placement.terrains.map(({ id }) => id)).toContain('dark')
    placement.terrain = placement.terrain.map((row, y) => row.map((id, x) =>
      x === 0 || y === 0 || x === size[0] - 1 || y === size[1] - 1 ? 'dark' : id))
    writeFileSync(placementPath(game, name), JSON.stringify(placement))
  }
  await launch()

  await importWall()
  await expect(page.getByRole('button', { name: '방에 놓기', exact: true })).toBeVisible()
  await shot('import-place')
  await page.getByRole('button', { name: '새로 9개 한꺼번에 가져오기' }).click()
  await expect.poll(() => doorSides.flatMap((side) => TOP_DOOR_STATES.map((state) => {
    try { return JSON.parse(readFileSync(join(game, 'assets/characters', door(side, state), 'prop.json'), 'utf8')).exitSet } catch { return null }
  }))).toEqual(Array(9).fill('top_door'))

  await openRoom('make', 'top_room')
  await expect(roomButton('높이')).toHaveCount(0)
  await roomButton('벽').click()
  await pickFrom(choose('벽 세트'), wall)
  await expect(roomButton('벽 그리기')).toHaveAttribute('aria-pressed', 'true')
  await expect(roomButton('낮은 벽')).toHaveCount(0)

  // Decision 5: one question for the terrain under the new walls.
  const asked = new Promise<string>((resolve) => page.once('dialog', (dialog) => { resolve(dialog.message()); void dialog.accept() }))
  await roomButton('방 둘레에 벽 두르기').click()
  expect(await asked).toBe('새 벽 32칸 아래 지형을 기본 바닥(바닥)으로 바꿀까요?')
  await expect.poll(() => readPlacement(game, 'top_room').walls[7][9]).toBe(wall)
  const walled = readPlacement(game, 'top_room')
  expect(new Set(walled.walls.flat().filter(Boolean))).toEqual(new Set([wall]))
  expect(walled.terrain[0][0]).toBe('floor')
  expect(walled.wallPieces).toEqual(contract(walled))
  await shot('room-rectangle')

  await drag([5, 1], [5, 6])
  await expect.poll(() => readPlacement(game, 'top_room').walls[6][5]).toBe(wall)
  const parted = readPlacement(game, 'top_room')
  expect(parted.wallPieces).toEqual(contract(parted))
  await shot('room-partition')

  // Doors: north, west, east (mirrored), south; each from 「새 출입구」.
  await roomButton('출입구').click()
  const doors: [Point, string, boolean][] = [[[2, 0], 'up', false], [[0, 3], 'side', false], [[9, 3], 'side', true], [[7, 7], 'down', false]]
  for (const [index, [at, side, flip]] of doors.entries()) {
    await roomButton('새 출입구').click()
    await page.mouse.click(...await cell(at))
    await expect.poll(() => readPlacement(game, 'top_room').exits[index]).toMatchObject({
      cell: at, frame: door(side as 'up', 'closed'), openFrame: door(side as 'up', 'open'), lockedFrame: door(side as 'up', 'locked')
    })
    expect(readPlacement(game, 'top_room').exits[index].frameFlip).toBe(flip ? true : undefined)
  }
  await shot('room-doors')

  // A door at a corner is left to the person.
  await roomButton('새 출입구').click()
  await page.mouse.click(...await cell([0, 0]))
  await expect(room().getByText('문틀 방향 모름 · 직접 고르기', { exact: true })).toBeVisible()
  expect(readPlacement(game, 'top_room').exits[4].frame).toBeUndefined()
  // Review 4: the person picks the side frame and mirrors it; the set's other frames of that side come along.
  await openPickedDetail(room())
  await pickFrom(choose('닫힌 문틀'), door('side', 'closed'))
  await expect.poll(() => readPlacement(game, 'top_room').exits[4]).toMatchObject({ frame: door('side', 'closed'), openFrame: door('side', 'open') })
  await room().getByRole('group', { name: '문 그림 좌우' }).getByRole('button', { name: '뒤집기' }).click()
  await expect.poll(() => readPlacement(game, 'top_room').exits[4].frameFlip).toBe(true)
  // Review 9: 「열린 그림 없음」 has its place kept, so the fields below stay put.
  const linkBox = async () => (await choose('이어지는 방').boundingBox())?.y
  const before = await linkBox()
  await expect(room().getByText('열린 그림 없음', { exact: true })).toBeHidden()
  await openPickedDetail(room())
  await pickFrom(choose('열린 문틀'), '')
  await expect(room().getByText('열린 그림 없음', { exact: true })).toBeVisible()
  expect(await linkBox()).toBe(before)
  expect(readPlacement(game, 'top_room').exits[4].frameFlip).toBe(true)
  await shot('door-corner-flip')

  // Put in the game (the copied add-on draws top-down walls): walls, pieces and the mirrored frame reach map.json.
  await room().getByRole('region', { name: 'Godot에서 해 보기' })
    .getByRole('button', { name: /^(?:\d+판으로 저장하고 게임에 넣기|저장한 방 \d+판을 게임에 넣기)$/ }).click()
  const publishDialog = room().getByRole('dialog', { name: / 방을 게임에 넣을까요\?$/ })
  await shot('publish-dialog')
  await publishDialog.getByRole('button', { name: '확인하고 넣기' }).click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  const installed = JSON.parse(readFileSync(join(registeredRoomPath(game, 'top_room'), 'map.json'), 'utf8')) as RoomPlacement
  const saved = readPlacement(game, 'top_room')
  expect(installed).toMatchObject({ view: 'top-down', wallSets: [{ name: wall }], walls: saved.walls, wallPieces: saved.wallPieces })
  expect(installed.exits[2]).toMatchObject({ cell: [9, 3], frame: door('side', 'closed'), frameFlip: true })

  // An L room drawn by hand: the corner cut away on the upper right.
  await openRoom('make', 'top_l')
  await roomButton('벽').click()
  await pickFrom(choose('벽 세트'), wall)
  page.once('dialog', (dialog) => void dialog.dismiss())
  await roomButton('방 둘레에 벽 두르기').click()
  await expect.poll(() => readPlacement(game, 'top_l').walls[7][9]).toBe(wall)
  await drag([5, 1], [5, 3])
  await drag([6, 3], [8, 3])
  await roomButton('벽 지우기').click()
  await drag([6, 0], [9, 0])
  await drag([9, 1], [9, 2])
  await expect.poll(() => readPlacement(game, 'top_l').walls[2][9]).toBeNull()
  const bent = readPlacement(game, 'top_l')
  expect(bent.terrain[0][0]).toBe('dark')
  expect(bent.wallPieces).toEqual(contract(bent))
  await shot('room-l')

  // New room from a registered room: walls only; a room with no edge walls turns the box off with the reason.
  await openRoom('registered', 'top_source')
  await roomButton('이 방으로 새 방').click()
  const bare = page.getByRole('form', { name: '이 방으로 새 방' })
  await expect(bare.getByRole('checkbox', { name: /둘레 벽도 이어받기/ })).toBeDisabled()
  await expect(bare.getByText('· 둘레 벽 없음')).toBeVisible()
  await shot('copy-no-walls')
  await bare.getByRole('button', { name: '취소' }).click()

  await openRoom('registered', 'top_walled')
  await roomButton('이 방으로 새 방').click()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await form.getByRole('checkbox', { name: /둘레 벽도 이어받기/ }).check()
  await form.getByRole('button', { name: '파일 이름 고치기' }).click()
  await form.getByLabel('파일 이름').fill('top_copy')
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await expect.poll(() => readPlacement(game, 'top_copy').walls[7][9]).toBe(wall)
  const copy = readPlacement(game, 'top_copy')
  expect(copy.walls.flat().filter(Boolean)).toHaveLength(32)
  expect(copy.wallPieces).toEqual(contract(copy))
})

test('says why a wall set of another view cannot go in the rooms, and what to do next', async () => {
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: TOP_WALL_TILE }))
  await launch()
  await importWall()
  const reason = '이 게임의 지금 제작 설정과 다릅니다 · 시점(묶음 탑다운, 게임 쿼터뷰). 새 방에 쓰려면 aixel에서 다시 만드세요.'
  await expect(page.locator('footer.ai-bar').getByText(reason, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '방에 놓기', exact: true })).toHaveCount(0)
  await shot('import-other-view')
})

test('imports box walls and floor doors, edits the walls and reopens legacy wall data', async () => {
  test.setTimeout(90_000)
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'top-down', tileSize: TOP_WALL_TILE }))
  registerRoom('box_source')
  expect(createRoom(game, 'box_source', 'box_room', size)).toEqual({ ok: true })
  const oldLoader = join(game, 'addons/workbench_play/map.gd')
  writeFileSync(oldLoader, readFileSync(oldLoader, 'utf8').replace(/^const BOX_WALL_API .*\n/m, ''))
  const files = boxWallSetFiles()
  publishTileBundle(library, 'wall', 1, Object.fromEntries(Object.entries(files)
    .map(([path, bytes]) => [path.slice(`assets/${BOX_WALL_SET}/`.length), bytes])))
  for (const side of doorSides) {
    for (const state of TOP_DOOR_STATES) rmSync(join(library, 'exports', doorId(side, state)), { recursive: true, force: true })
  }
  publishRightDoors()
  await launch()
  await importWall()
  const assets = join(game, 'assets/characters')
  expect(readFileSync(join(assets, wall, 'shade.png'))).toEqual(files[`assets/${BOX_WALL_SET}/shade.png`])
  await shot('box-import')
  await page.getByRole('button', { name: '새로 3개 한꺼번에 가져오기' }).click()
  const prop = join(assets, aixelAssetName(rightDoorId('closed')), 'prop.json')
  await expect.poll(() => existsSync(prop)).toBe(true)
  expect(JSON.parse(readFileSync(prop, 'utf8'))).toMatchObject({ exitSide: 'side-right', exitLayer: 'floor' })
  await openRoom('make', 'box_room')
  await roomButton('벽').click()
  await pickFrom(choose('벽 세트'), wall)
  const wallStatus = room().getByRole('status', { name: '벽 상태' })
  const statusPosition = async () => {
    const [box, button] = await Promise.all([wallStatus.boundingBox(), roomButton('방 둘레에 벽 두르기').boundingBox()])
    return box && button && { offset: box.y - (button.y + button.height), height: box.height }
  }
  const emptyStatus = await statusPosition()
  expect(emptyStatus?.height).toBeGreaterThan(0)

  const saved = () => readPlacement(game, 'box_room')
  const painted = () => saved().walls.flatMap((row, y) => row.flatMap((key, x) => key === wall ? [[x, y]] : []))
  const boxPieces = (current: RoomPlacement) => topWallPieces(topWallGrid(current), { [wall]: { shape: 'box' } })
  const verifyPieces = () => {
    const current = saved()
    const expected = boxPieces(current)
    expect(current.wallPieces).toEqual(expected.pieces)
    expect(current).not.toHaveProperty("wallShades")
  }
  const addonRow = room().locator('.room-addon-slot')
  const addonSummary = addonRow.locator('summary').first()
  const addonWarning = addonRow.getByText(/상자 벽을 게임에서 쓰려면 새 실행 애드온 필요/)
  // An old add-on is said from the start (W156 B4); what the box walls would lose joins it when they are drawn.
  await expect(addonSummary).toBeVisible()
  await expect(addonWarning).toHaveCount(0)
  const rowHeight = (await addonRow.boundingBox())?.height ?? 0
  expect(rowHeight).toBeGreaterThan(0)
  expect(rowHeight).toBeLessThanOrEqual(40)
  const board = room().locator('.room-board')
  const initialBoard = await board.boundingBox()
  expect(initialBoard).not.toBeNull()
  const endpoint = await cell([4, 2])
  await page.mouse.move(...await cell([2, 2]))
  await page.mouse.down()
  await expect(wallStatus).toHaveText('닫히지 않은 벽 1칸')
  await expect(addonSummary).toHaveText('애드온 업데이트 필요 · 자세히')
  expect(await board.boundingBox()).toEqual(initialBoard)
  await page.mouse.move(...endpoint, { steps: 8 })
  await page.mouse.up()
  const openWall = [[2, 2], [3, 2], [4, 2]]
  await expect.poll(painted).toEqual(openWall)
  expect(boxPieces(saved()).unclosed).toEqual(openWall)
  await expect(wallStatus).toHaveText('닫히지 않은 벽 3칸')
  await expect(addonWarning).toBeHidden()
  await expect(roomButton('앱 것으로 바꾸기')).toBeVisible()
  await addonSummary.click()
  await expect(addonWarning).toBeVisible()
  expect(await board.boundingBox()).toEqual(initialBoard)
  expect(await statusPosition()).toEqual(emptyStatus)
  await shot('box-unclosed')
  await addonSummary.click()
  await expect(addonWarning).toBeHidden()
  expect(await board.boundingBox()).toEqual(initialBoard)
  await roomButton('벽 지우기').click()
  await drag([2, 2], [4, 2])
  await expect.poll(painted).toEqual([])
  await expect(addonWarning).toHaveCount(0)
  await expect(addonSummary).toBeVisible()
  expect(await board.boundingBox()).toEqual(initialBoard)
  await roomButton('방 둘레에 벽 두르기').click()
  await expect.poll(() => saved().walls[7][9]).toBe(wall)
  verifyPieces()
  await expect(addonSummary).toBeVisible()
  await addonSummary.click()
  await expect(addonWarning).toBeVisible()
  await addonSummary.click()
  await expect(addonWarning).toBeHidden()
  expect(await board.boundingBox()).toEqual(initialBoard)
  await shot('box-room')

  await roomButton('벽 그리기').click()
  await drag([4, 1], [4, 6])
  await expect(room().getByText(/그릴 수 없는 벽 칸 \d+칸 · 소품으로/)).toBeVisible()
  expect(await statusPosition()).toEqual(emptyStatus)
  await shot('box-unfit')
  await roomButton('벽 지우기').click()
  await drag([4, 1], [4, 6])
  await expect.poll(() => saved().walls[6][4]).toBeNull()
  await roomButton('출입구').click()
  await roomButton('새 출입구').click()
  await page.mouse.click(...await cell([9, 3]))
  await expect.poll(() => saved().exits[0]).toMatchObject({
    cell: [9, 3], frame: aixelAssetName(rightDoorId('closed')), openFrame: aixelAssetName(rightDoorId('open')),
    lockedFrame: aixelAssetName(rightDoorId('locked')), framePosition: 'cell'
  })
  expect(saved().exits[0].frameFlip).toBeUndefined()
  verifyPieces()
  await shot('box-right-door')

  await list()
  const oldPlacement = { ...saved(), wallShades: [{ at: [1, 1], set: wall, piece: 2 }] }
  const oldShade = readFileSync(join(assets, wall, 'shade.png'))
  writeFileSync(placementPath(game, 'box_room'), JSON.stringify(oldPlacement))
  await openRoom('make', 'box_room')
  await expect(roomButton('벽')).toBeVisible()
  expect(readFileSync(join(assets, wall, 'shade.png'))).toEqual(oldShade)
  expect(saved().wallPieces).toEqual(boxPieces(saved()).pieces)
  await shot('box-reopened')

  const godot = room().getByRole('region', { name: 'Godot에서 해 보기' })
  const blocked = '상자 벽, 바닥 층 문틀 · 게임에서 그리려면 새 실행 애드온이 필요합니다.'
  await godot.getByRole('button', { name: /^(?:\d+판으로 저장하고 게임에 넣기|저장한 방 \d+판을 게임에 넣기)$/ }).click()
  await room().getByRole('dialog', { name: / 방을 게임에 넣을까요\?$/ }).getByRole('button', { name: '확인하고 넣기' }).click()
  const review = room().getByRole('region', { name: '등록 미리보기' })
  await expect(review.getByText(blocked, { exact: true })).toBeVisible()
  expect(existsSync(join(registeredRoomPath(game, 'box_room'), 'map.json'))).toBe(false)
  await shot('box-publish-blocked')
  await review.getByRole('button', { name: '닫기' }).click()

  // Trying the room uses the add-on bundled with the app. Give it an old loader too.
  const scripts = join(root, 'godot/addons/workbench_play')
  cpSync(join(appDir, '../godot/addons/workbench_play'), scripts, { recursive: true })
  writeFileSync(join(scripts, 'map.gd'), readFileSync(oldLoader))
  await app!.evaluate(({ app }, appPath) => { app.getAppPath = () => appPath }, join(root, 'app'))
  await room().getByRole('button', { name: 'Godot에서 해 보기', exact: true }).click()
  await expect(room().getByRole('alert').filter({ hasText: blocked })).toHaveText(blocked)
  expect(existsSync(join(game, 'generated/rooms', 'box_room'))).toBe(false)
  await shot('box-scene-blocked')
})

test('chooses a floor frame among imported sets and leaves unclear exits for manual choice', async () => {
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'top-down', tileSize: TOP_WALL_TILE }))
  registerRoom('box_source')
  expect(createRoom(game, 'box_source', 'box_room', size)).toEqual({ ok: true })
  const prefix = `assets/${BOX_WALL_SET}/`
  publishTileBundle(library, 'wall', 1, Object.fromEntries(Object.entries(boxWallSetFiles())
    .map(([path, bytes]) => [path.slice(prefix.length), bytes])))
  publishRightDoors()

  await launch()
  await importWall()
  await page.getByRole('button', { name: '새로 12개 한꺼번에 가져오기' }).click()
  const assets = join(game, 'assets/characters')
  const [standing, floor] = [door('up', 'closed'), aixelAssetName(rightDoorId('closed'))]
  await expect.poll(() => [standing, floor].every((name) => existsSync(join(assets, name, 'prop.json')))).toBe(true)

  const saved = () => readPlacement(game, 'box_room')
  await openRoom('make', 'box_room')
  await roomButton('벽').click()
  await pickFrom(choose('벽 세트'), wall)
  await roomButton('방 둘레에 벽 두르기').click()
  await expect.poll(() => saved().walls[7][9]).toBe(wall)

  await roomButton('출입구').click()
  const placeExit = async (x: number, y: number) => {
    await roomButton('새 출입구').click()
    await room().locator('.room-board').click({ position: { x: (x + 0.5) * TOP_WALL_TILE, y: (y + 0.5) * TOP_WALL_TILE } })
  }
  await placeExit(9, 3)
  await expect.poll(() => saved().exits[0]).toMatchObject({
    cell: [9, 3], frame: floor, openFrame: aixelAssetName(rightDoorId('open')),
    lockedFrame: aixelAssetName(rightDoorId('locked')), framePosition: 'cell'
  })
  expect(saved().exits[0].frameFlip).toBeUndefined()
  await shot('door-set-floor')

  await placeExit(0, 0)
  const manualHint = room().getByText('문틀 벌 직접 고르기', { exact: true })
  await expect(manualHint).toBeVisible()
  await expect.poll(() => saved().exits[1]).toMatchObject({ cell: [0, 0] })
  expect(saved().exits[1].frame).toBeUndefined()
  await shot('door-set-manual')
  await openPickedDetail(room())
  await pickFrom(choose('닫힌 문틀'), standing)
  await expect.poll(() => saved().exits[1]).toMatchObject({ frame: standing, openFrame: door('up', 'open') })
  await expect(manualHint).toBeHidden()
})
