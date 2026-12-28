// W96 qgw: a quarter box wall set and its door frames from aixel go into quarter rooms. The editor surrounds a room high
// on all four sides, frames doors by side and height, lowers the front walls per room (「앞벽 낮게」) and turns the view
// by 90° with a right-button drag, still editing the right cells. Set QUARTER_WALL_ART to a folder with a real
// walls.png (T=32, four variants) to capture the rooms with real pictures.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { pickFrom } from './room-picks'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { aixelAssetName } from '../../src/main/assets/aixelIdentity'
import { createRoom } from '../../src/main/maker/roomEditor'
import { mapCellPosition, mapTileHeight, writeMapOutput } from '../../src/shared/maker/map'
import type { Point } from '../../src/shared/maker/projection'
import { quarterViewCell, quarterViewSize, type QuarterTurn } from '../../src/shared/maker/quarterBoxWalls'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { quarterRoomWallPieces, reframeExits } from '../../src/shared/maker/roomWalls'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { publishTileBundle, TILE_ASSETS, TILE_LIBRARY, tileImage, tileJson } from '../fixtures/aixel-tiles'
import wallRules from '../../src/shared/maker/wallRules.json'
import { fixturePng } from '../fixtures/png'
import { quarterBoxWallFiles } from '../fixtures/quarter-box-wall'
import { cases, wall as wallJson } from '../fixtures/quarter-box-wall.json'
import { copyRoomExample, placementPath, readPlacement, registeredRoomPath } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'
import { captureDir } from '../fixtures/test-run'

const appDir = join(__dirname, '../..')
const SHOTS = captureDir('QUARTER_WALL_SHOTS', 'quarter-wall-shots', appDir)
const ART = process.env.QUARTER_WALL_ART
const T = wallJson.tileSize, H = wallJson.highHeight
const wall = aixelAssetName(TILE_ASSETS.wall.id)
const SIDES = ['up', 'side-right', 'down', 'side'] as const
const HEIGHTS = ['high', 'low'] as const
const STATES = ['closed', 'open', 'locked'] as const
const DOOR_SET = 'quarter_door'
const doorId = (i: number) => `5a0d9600-0000-4000-8000-${String(i).padStart(12, '0')}`
const doors = SIDES.flatMap((side) => HEIGHTS.flatMap((height) => STATES.map((state) => ({ side, height, state }))))
const door = (side: string, height: string, state = 'closed') =>
  aixelAssetName(doorId(doors.findIndex((d) => d.side === side && d.height === height && d.state === state)))
let root: string, game: string, library: string, app: ElectronApplication | null, page: Page

const room = () => page.getByRole('region', { name: '방 편집', exact: true })
const roomButton = (name: string) => room().getByRole('button', { name, exact: true })
const choose = (name: string) => room().getByRole('group', { name, exact: true })
const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) })
const turnStatus = () => room().getByRole('status', { name: '방향', exact: true })

async function list() {
  if (!await page.getByRole('main', { name: '에셋 목록' }).isVisible()) await page.getByRole('button', { name: '에셋', exact: true }).first().click()
}
async function openRoom(name: string) {
  await list()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${name}"]`).click()
  const tab = page.getByRole('tab', { name: '방 편집', exact: true })
  await expect(room().or(tab).first()).toBeVisible()
  if (!await room().isVisible()) await tab.click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
}
/** The screen point of saved cell `point` on the board turned `r` times. */
async function cell(size: Point, point: Point, r: QuarterTurn = 0): Promise<Point> {
  const box = await room().locator('.room-board').boundingBox()
  if (!box) throw new Error('The room board is missing')
  const view = { size: quarterViewSize(size, r), tileSize: T, view: 'quarter' as const }
  const [left, top] = mapCellPosition(view, ...quarterViewCell(point, size, r))
  return [box.x + left + T / 2, box.y + top + mapTileHeight(view) / 2]
}
async function turnBy(steps: number) {
  const box = await room().locator('.room-board').boundingBox()
  if (!box) throw new Error('The room board is missing')
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(x + steps * 52, y, { steps: 6 })
  await page.mouse.up({ button: 'right' })
}
async function setTurn(r: QuarterTurn) {
  const now = Number((await turnStatus().textContent())?.match(/(\d+)°/)?.[1]) / 90
  if (now !== r) await turnBy(r - now)
  await expect(turnStatus()).toHaveText(`방향 ${r * 90}°`)
}
async function setLowFront(on: boolean) {
  // In the 「보기」 menu, closed again so it does not lie over the board.
  const menu = room().locator('details.room-view-menu')
  await menu.locator('summary').click()
  const toggle = menu.getByRole('button', { name: /^앞벽 낮게 [켬끔]$/ })
  await expect(toggle).toBeVisible({ timeout: 3000 })
  if ((await toggle.getAttribute('aria-pressed') === 'true') !== on) await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', String(on))
  await menu.locator('summary').click()
  await expect.poll(() => !!readPlacement(game, current).lowFrontWalls).toBe(on)
}
let current = ''
const padded = (rows: readonly string[]) => [...rows, ...Array.from({ length: Math.max(0, 8 - rows.length) }, () => ' '.repeat(rows[0].length))]

/** An old quarter set (version 1, six pieces) of the room's tile size, registered in the game. */
function registerOldWall(name: string) {
  const folder = registeredRoomPath(game, name)
  mkdirSync(folder, { recursive: true })
  const pieces = wallRules.pieces.slice(0, 6).map(([role, mask], index) => ({ role, mask, index, atlas: [index, 0] }))
  writeFileSync(join(folder, 'wall.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: T, tileWidth: T, tileHeight: T / 2, columns: 6,
    high: { file: 'walls.png', height: 2 * T }, low: { file: 'walls-low.png', height: T / 2 }, pieces, fallback: wallRules.fallback }))
  writeFileSync(join(folder, 'walls.png'), tileImage(6 * T, T / 2 + 2 * T, 200))
  writeFileSync(join(folder, 'walls-low.png'), tileImage(6 * T, T, 200))
}

/** A one-cell prop of the room's tile size, filled so a click anywhere on it picks it. */
function registerCrate(name: string) {
  const folder = registeredRoomPath(game, name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'prop.json'), JSON.stringify({ footprint: [1, 1], tileSize: T, anchor: [T / 2, T], collision: { x: 0, y: 0, width: T, height: T } }))
  writeFileSync(join(folder, `${name}.png`), fixturePng(T, T, (data) => { for (let i = 0; i < data.length; i += 4) data.set([200, 60, 60, 255], i) }))
}

/** A registered quarter room with plain floor, the source of the new rooms. */
function registerSource(size: Point) {
  const folder = registeredRoomPath(game, 'quarter_source')
  mkdirSync(folder, { recursive: true })
  const map = writeMapOutput({
    version: 1, size, tileSize: T, view: 'quarter',
    terrain: Array.from({ length: size[1] }, () => Array.from({ length: size[0] }, () => 'floor')),
    terrains: [{ id: 'floor', name: '바닥', color: '#7c5236' }],
    props: [], missingTilesets: [], junctions: 0, preview: { size: [(size[0] + size[1]) * T / 2, (size[0] + size[1]) * T / 4], origin: [0, 0] }
  }, {})
  writeFileSync(join(folder, 'map.json'), JSON.stringify(map))
  writeFileSync(join(folder, 'asset.json'), JSON.stringify({ version: 1, kind: 'map', motions: {
    'map-preview': { frameWidth: map.preview.size[0], frameHeight: map.preview.size[1], frameCount: 1 } } }))
}

/** A draft room drawn as a fixture case: walls of the W96 set, its doors framed by side and height (as the editor picks). */
function caseRoom(name: string, rows: readonly string[]) {
  const size: Point = [rows[0].length, rows.length]
  expect(createRoom(game, 'quarter_source', name, size)).toEqual({ ok: true })
  const placement = readPlacement(game, name)
  placement.walls = rows.map((row) => [...row].map((char) => char === '#' ? wall : null))
  placement.wallSets = [{ name: wall, shape: 'box', height: H, lowHeight: wallJson.lowHeight }]
  placement.exits = rows.flatMap((row, y) => [...row].flatMap((char, x) => char === 'D' ? [{ id: `문${x}-${y}`, cell: [x, y] as Point }] : []))
  const { pieces } = quarterRoomWallPieces(placement, {})
  placement.wallPieces = pieces
  const props = Object.fromEntries(doors.map((d) => [door(d.side, d.height, d.state),
    { exitSet: DOOR_SET, exitSide: d.side, exitState: d.state, exitWallHeight: d.height, folder: 'x' }]))
  writeFileSync(placementPath(game, name), JSON.stringify(reframeExits(placement, { ...placement, exits: [] }, props, {})))
  return size
}

/** A plain test frame, T × (H + T/2) like a wall piece: a tall or short door, filled when closed, a dot when locked. */
function doorPicture(side: string, height: string, state: string) {
  const width = T, tall = H + T / 2
  const colour = [[150, 90, 50], [60, 120, 160], [90, 150, 70], [160, 80, 140]][SIDES.indexOf(side as 'up')]
  return fixturePng(width, tall, (data) => {
    const put = (x: number, y: number, rgba: number[]) => data.set(rgba, 4 * (y * width + x))
    const top = height === 'high' ? 14 : tall - 12
    for (let y = top; y < tall - 6; y++) for (let x = 8; x < 24; x++) {
      const edge = x < 10 || x > 21 || y < top + 2
      if (edge) put(x, y, [40, 28, 20, 255])
      else if (state !== 'open') put(x, y, [...colour, 255])
    }
    if (state === 'locked') for (let y = tall - 16; y < tall - 12; y++) for (let x = 14; x < 18; x++) put(x, y, [240, 210, 60, 255])
  })
}

function publishDoor(index: number, { side, height, state }: typeof doors[number]) {
  const id = doorId(index)
  const folder = join(library, 'exports', id)
  const prop = { footprint: [1, 1], tileSize: T, anchor: [T / 2, H + T / 4], collision: { x: 0, y: 0, width: T, height: T / 2 },
    exitFrame: true, exitSide: side, exitState: state, exitSet: DOOR_SET, exitWallHeight: height }
  const files = { 'asset.json': tileJson({ version: 1, kind: 'prop', palette: { file: null, colors: ['#5f8a4f', '#2e648a'] } }),
    'prop.json': Buffer.from(JSON.stringify(prop)), 'prop.png': doorPicture(side, height, state) }
  mkdirSync(folder, { recursive: true })
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(folder, file), bytes)
  writeFileSync(join(folder, 'export.json'), tileJson({
    version: 2, libraryId: TILE_LIBRARY, assetId: id, exportVersion: 1, kind: 'prop', name: `쿼터 문틀 ${side} ${height} ${state}`,
    profile: null, motions: {}, exportedAt: '2026-12-19T08:00:00.000Z', rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([file, bytes]) => [file, createHash('sha256').update(bytes).digest('hex')]))
  }))
}

async function launch() {
  const userData = join(root, 'userData')
  mkdirSync(userData, { recursive: true })
  const config: AppConfig = { games: [{ id: 'quarter', path: game, name: 'Quarter walls', godotPath: null }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: 'quarter', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData, { args: [`--user-data-dir=${userData}`], env: { QUIET_WINDOW: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // The points below are game pixels: the room is shown at 1배 instead of filling the window.
  await page.evaluate(() => localStorage.setItem('wb.room.zoom', '1'))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
}

async function importAll() {
  await list()
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await app!.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, library)
  await page.getByRole('button', { name: 'aixel 라이브러리 고르기' }).click()
  await page.getByRole('button', { name: new RegExp(TILE_ASSETS.wall.name) }).click()
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: `새로 ${doors.length}개 한꺼번에 가져오기` }).click()
  // Each install flushes its files to the disk (fsync), about half a second for each of the 24 doors and more on a busy disk.
  await expect.poll(() => doors.every((d) => existsSync(join(game, 'assets/characters', door(d.side, d.height, d.state), 'prop.json'))),
    { timeout: 60_000 }).toBe(true)
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-quarter-wall-e2e-'))
  game = join(root, 'game')
  library = join(root, 'library')
  copyRoomExample(appDir, game)
  mkdirSync(join(library, 'exports'), { recursive: true })
  writeFileSync(join(library, 'library.json'), tileJson({ schemaVersion: 1, libraryId: TILE_LIBRARY, name: '벽 작업실' }))
  const files = quarterBoxWallFiles()
  if (ART) files.set('walls.png', readFileSync(join(ART, 'walls.png')))
  const { shade, ...currentWall } = wallJson
  files.delete(shade.file)
  files.set('wall.json', tileJson(currentWall))
  publishTileBundle(library, 'wall', 1, Object.fromEntries(files))
  doors.forEach((d, index) => publishDoor(index, d))
  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [2] }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: T }))
  mkdirSync(SHOTS, { recursive: true })
})

test.afterEach(async () => {
  await app?.close()
  app = null
  if (root) rmSync(root, { recursive: true, force: true })
})

test('walls a quarter room high, lowers its front walls, frames its doors and edits it turned', async () => {
  test.setTimeout(180_000)
  const size: Point = [8, 8]
  registerSource(size)
  expect(createRoom(game, 'quarter_source', 'q_room', size)).toEqual({ ok: true })
  current = 'q_room'
  await launch()
  await importAll()
  expect(JSON.parse(readFileSync(join(game, 'assets/characters', door('side-right', 'low'), 'prop.json'), 'utf8')).exitWallHeight).toBe('low')

  await openRoom('q_room')
  await expect(turnStatus()).toHaveCount(0)
  await roomButton('벽').click()
  await pickFrom(choose('벽 세트'), wall)
  await expect(roomButton('낮은 벽')).toBeDisabled()
  await roomButton('방 둘레에 벽 두르기').click()
  await expect.poll(() => readPlacement(game, 'q_room').walls.flat().filter(Boolean).length).toBe(28)
  let saved = readPlacement(game, 'q_room')
  expect(saved.walls.flat().every((key) => key === null || key === wall)).toBe(true)
  expect(saved.wallSets).toEqual([{ name: wall, shape: 'box', height: H, lowHeight: wallJson.lowHeight }])
  expect(saved.wallPieces).toEqual(quarterRoomWallPieces(saved, {}).pieces)

  await setLowFront(false)
  // Four doors, one in the middle of each wall: frames by side, all high.
  await roomButton('출입구').click()
  const doorCells: Point[] = [[4, 0], [7, 4], [4, 7], [0, 3]]
  for (const at of doorCells) {
    await roomButton('새 출입구').click()
    await page.mouse.click(...await cell(size, at))
  }
  await expect.poll(() => readPlacement(game, 'q_room').exits.map(({ frame }) => frame)).toEqual(
    [door('up', 'high'), door('side-right', 'high'), door('down', 'high'), door('side', 'high')])
  await expect(turnStatus()).toHaveText('방향 0°')
  await shot('room-high')

  // 「앞벽 낮게」: the right and bottom doors take the low frames; turned back off they are high again.
  await setLowFront(true)
  await expect.poll(() => readPlacement(game, 'q_room').exits.map(({ frame }) => frame)).toEqual(
    [door('up', 'high'), door('side-right', 'low'), door('down', 'low'), door('side', 'high')])
  await shot('room-low')

  // Turn once to the right: the view only. A wall painted and a door placed land on the saved cells under the pointer.
  await turnBy(1)
  await expect(turnStatus()).toHaveText('방향 90°')
  await shot('room-low-90')
  // W99 g3 B15: 방 그림 shows the turned room at 0° for now, says so, and the wall tool turns it back.
  await roomButton('방 그림').click()
  await expect(turnStatus()).toHaveText('방향 0° · 방 그림 편집 중 · 다른 도구에서 90°')
  await shot('room-picture-held-turn')
  await roomButton('벽').click()
  await expect(turnStatus()).toHaveText('방향 90°')
  saved = readPlacement(game, 'q_room')
  expect(saved.lowFrontWalls).toBe(true)
  await roomButton('벽').click()
  await page.mouse.click(...await cell(size, [2, 2], 1))
  await expect.poll(() => readPlacement(game, 'q_room').walls[2][2]).toBe(wall)
  await roomButton('출입구').click()
  await roomButton('새 출입구').click()
  await page.mouse.click(...await cell(size, [2, 7], 1))
  await expect.poll(() => readPlacement(game, 'q_room').exits.map(({ cell }) => cell.join())).toContain('2,7')
  saved = readPlacement(game, 'q_room')
  expect(saved.wallPieces).toEqual(quarterRoomWallPieces(saved, {}).pieces)
  expect(saved.exits.find(({ cell }) => cell.join() === '2,7')?.frame).toBe(door('down', 'low'))
  await turnBy(-1)
  await expect(turnStatus()).toHaveText('방향 0°')

  // An older loader recognizes W96 but can skip a set without the obsolete shade image.
  // Publishing requires the new loader before it writes the room to the game.
  const loader = join(game, 'addons/workbench_play/map.gd')
  const appLoader = readFileSync(join(appDir, '../godot/addons/workbench_play/map.gd'), 'utf8')
  expect(appLoader).toMatch(/^const BOX_WALL_API := 2$/m)
  expect(appLoader).toMatch(/^const SHADOW_FREE_ROOM_API := 1$/m)
  expect(existsSync(join(registeredRoomPath(game, wall), 'shade.png'))).toBe(false)
  writeFileSync(loader, appLoader.replace(/^const SHADOW_FREE_ROOM_API := 1$/m, ''))
  await openRoom('q_room')
  await room().getByRole('region', { name: 'Godot에서 해 보기' })
    .getByRole('button', { name: /^(?:\d+판으로 저장하고 게임에 넣기|저장한 방 \d+판을 게임에 넣기)$/ }).click()
  await room().getByRole('dialog', { name: / 방을 게임에 넣을까요\?$/ }).getByRole('button', { name: '확인하고 넣기' }).click()
  const review = room().getByRole('region', { name: '등록 미리보기' })
  await expect(review.getByText('그림자 없는 방을 그리려면 새 실행 애드온이 필요합니다.', { exact: true })).toBeVisible()
  expect(existsSync(join(registeredRoomPath(game, 'q_room'), 'map.json'))).toBe(false)
  await review.getByRole('button', { name: '앱 것으로 바꾸기' }).click()
  await expect.poll(() => readFileSync(loader, 'utf8')).toBe(appLoader)
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  const installed = JSON.parse(readFileSync(join(registeredRoomPath(game, 'q_room'), 'map.json'), 'utf8')) as RoomPlacement
  saved = readPlacement(game, 'q_room')
  expect(installed).toMatchObject({ view: 'quarter', lowFrontWalls: true, wallSets: saved.wallSets, walls: saved.walls,
    wallPieces: saved.wallPieces })
  expect(installed.exits.map(({ frame }) => frame)).toEqual(saved.exits.map(({ frame }) => frame))
  await shot('published')
})

test('shows the fixture rooms in four turns with the front walls high and low', async () => {
  test.setTimeout(240_000)
  registerSource([15, 9])
  const names = ['rect', 'L', 'cross']
  // Rooms have at least 8×8 cells: a short case gets blank rows below.
  const sizes = Object.fromEntries(names.map((name) => [name, caseRoom(`q_${name.toLowerCase()}`, padded(cases.find((c) => c.name === name)!.rows))]))
  await launch()
  await importAll()
  for (const name of names) {
    current = `q_${name.toLowerCase()}`
    await openRoom(current)
    await roomButton('벽').click()
    // With nothing to say it has no words, but its lines are kept so the brushes beside it do not move.
    const wallStatus = room().getByRole('status', { name: '벽 상태' })
    await expect(wallStatus).toBeAttached()
    expect((await wallStatus.boundingBox())?.height).toBeGreaterThan(0)
    for (const low of [false, true]) {
      await setLowFront(low)
      for (const r of [0, 1, 2, 3] as const) {
        await setTurn(r)
        // The turned view has the size of the turned room and nothing saved changes.
        expect(readPlacement(game, current).size).toEqual(sizes[name])
        await room().locator('.room-stage-pad').screenshot({ path: join(SHOTS, `${name}-r${r}-${low ? 'low' : 'high'}.png`) })
      }
    }
    await setTurn(0)
  }

  // Painting while turned: each stroke lands on the saved cells under the pointer (frames for the GIF).
  current = 'q_rect'
  await openRoom(current)
  await roomButton('벽').click()
  let frame = 0
  const still = () => room().locator('.room-stage-pad').screenshot({ path: join(SHOTS, `paint-${String(frame++).padStart(2, '0')}.png`) })
  const strokes: [QuarterTurn, Point[]][] = [[1, [[4, 3], [4, 4], [4, 5]]], [2, [[9, 3], [10, 3], [11, 3]]], [3, [[9, 5], [9, 6]]]]
  await still()
  for (const [r, cells] of strokes) {
    await setTurn(r)
    await still()
    await page.mouse.move(...await cell(sizes.rect, cells[0], r))
    await page.mouse.down()
    for (const at of cells.slice(1)) await page.mouse.move(...await cell(sizes.rect, at, r), { steps: 4 })
    await page.mouse.up()
    await expect.poll(() => cells.every(([x, y]) => readPlacement(game, current).walls[y][x] === wall)).toBe(true)
    await page.mouse.move(0, 0)
    await still()
  }
  await setTurn(0)
  await still()
})

test('keeps the turn through a stroke and picks, selects and drags on the turned board (review 2, 3, 4)', async () => {
  test.setTimeout(240_000)
  registerSource([15, 9])
  registerOldWall('old_wall')
  registerCrate('q_crate')
  current = 'q_rect'
  const size = caseRoom(current, padded(cases.find((c) => c.name === 'rect')!.rows))
  const placement = readPlacement(game, current)
  writeFileSync(placementPath(game, current), JSON.stringify({ ...placement, props: [{ name: 'q_crate', x: 3, y: 6 }] }))
  await launch()
  await importAll()
  await openRoom(current)
  const canvas = room().getByLabel('방 칸 편집')

  // Review 2: a prop dragged on the turned board is saved on the cell where its foot shows.
  await roomButton('놓기').click()
  await setTurn(1)
  await page.mouse.move(...await cell(size, [3, 6], 1))
  await page.mouse.down()
  await page.mouse.move(...await cell(size, [5, 4], 1), { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => readPlacement(game, current).props.map(({ x, y }) => [x, y])).toEqual([[5, 4]])

  // Review 4: Enter picks what the turned board shows on the cell, and Delete removes that and nothing else.
  await page.mouse.click(10, 10)
  await canvas.focus()
  await page.mouse.move(...await cell(size, [4, 4], 1))
  await canvas.press('ArrowRight')
  await canvas.press('Enter')
  await expect(room().getByRole('region', { name: '고른 것' }).locator('.room-picked-name')).toHaveText('q_crate')
  await canvas.press('Delete')
  await expect.poll(() => readPlacement(game, current).props).toEqual([])

  // Review 3: a stroke of an old set keeps the turn it started with, so the line lands where it was drawn;
  // the room stops turning only after the stroke ends.
  await roomButton('벽').click()
  await pickFrom(choose('벽 세트'), 'old_wall')
  await expect(turnStatus()).toHaveText('방향 90°')
  const line: Point[] = [[4, 3], [4, 4], [4, 5], [4, 6]]
  await page.mouse.move(...await cell(size, line[0], 1))
  await page.mouse.down()
  for (const at of line.slice(1)) {
    await page.mouse.move(...await cell(size, at, 1), { steps: 4 })
    await expect(turnStatus()).toHaveText('방향 90°')
  }
  await page.mouse.up()
  const old = () => readPlacement(game, current).walls.flatMap((row, y) => row.flatMap((key, x) => key === 'old_wall' ? [[x, y]] : []))
  await expect.poll(old).toEqual(line.map(([x, y]) => [x, y]).sort((a, b) => a[1] - b[1] || a[0] - b[0]))
  await expect(turnStatus()).toHaveCount(0)
  // Review 10: a W96 wall next to an old one is counted on the wall status line.
  await expect(room().getByRole('status', { name: '벽 상태' })).not.toContainText('다른 벽과 맞닿음')
  await page.mouse.click(...await cell(size, [4, 1]))
  await expect(room().getByRole('status', { name: '벽 상태' })).toContainText(/다른 벽과 맞닿음 \d+칸 · 그림 이음 없음/)
})

test('snaps a free stroke to one floor axis and erases a raised line from its original surface', async () => {
  const size: Point = [14, 12]
  registerSource(size)
  current = 'q_line'
  expect(createRoom(game, 'quarter_source', current, size)).toEqual({ ok: true })
  await launch()
  await openRoom(current)
  const saved = () => readPlacement(game, current)
  const guide = room().locator('.room-brush-guide')
  await roomButton('통행').click()
  await roomButton('막힘').click()
  // Screen-horizontal in quarter view crosses both floor axes by the same amount.
  const start = await cell(size, [3, 6]), end = await cell(size, [8, 1])
  const passage = () => saved().passEdits.map(({ x, y }) => [x, y])
  await page.mouse.move(...start)
  await page.mouse.down()
  await page.mouse.move(...end)
  await page.mouse.up()
  await expect.poll(passage).toEqual([[3, 6], [4, 5], [5, 4], [6, 3], [7, 2], [8, 1]])
  await roomButton('되돌리기').click()
  await expect.poll(passage).toEqual([])

  await page.mouse.move(...start)
  await page.mouse.down()
  await page.mouse.move(...await cell(size, [4, 10]))
  await expect(guide).toBeVisible()
  await page.keyboard.down('Shift')
  await page.mouse.move(...await cell(size, [11, 6]))
  await page.mouse.move(...end)
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(guide).toHaveCount(0)
  await expect.poll(passage).toEqual([[3, 6], [4, 6], [5, 6], [6, 6], [7, 6], [8, 6]])
  await roomButton('되돌리기').click()
  await expect.poll(passage).toEqual([])

  await roomButton('높이').click()
  await roomButton('3층').click()
  const heights = () => {
    const map = saved()
    return map.version === 3 ? map.heights.map(row => row[6]).join('') : ''
  }
  await page.keyboard.down('Shift')
  await page.mouse.move(...await cell(size, [6, 3]))
  await page.mouse.down()
  await page.mouse.move(...await cell(size, [7, 9]), { steps: 12 })
  await page.mouse.up()
  await expect.poll(heights).toBe('000333333300')
  await roomButton('0층 · 높이 지우기').click()
  const rise = 3 * T / 2
  const [x, y] = await cell(size, [6, 3])
  const [u, v] = await cell(size, [6, 7])
  await page.mouse.move(x, y - rise)
  await page.mouse.down()
  await page.mouse.move(u, v - rise, { steps: 12 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect.poll(heights).toBe('000000003300')
  await list()
})

/** A character of one colour that says a line in a bubble. */
function talkingNpc(name: string, at: Point, size: Point) {
  const folder = registeredRoomPath(game, 'npc')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'idle.png'), fixturePng(24, 32, (data) => { for (let i = 0; i < data.length; i += 4) data.set([240, 90, 40, 255], i) }))
  writeFileSync(join(folder, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', motions: { idle: { frameWidth: 24, frameHeight: 32, frameCount: 1 } } }))
  const map = readPlacement(game, name)
  const [left, top] = mapCellPosition({ size, tileSize: T, view: 'quarter' }, ...at)
  const line = '저 별까지 이어 볼래?'
  map.actors = [{ asset: 'npc', at: [left + T / 2, top + T / 4], scale: 1, tag: 'npc', order: 0, talk: { lines: [line], lineMotions: [{ line, motion: null, bubble: true }] } }]
  writeFileSync(placementPath(game, name), JSON.stringify(map))
}
/** The bubble stands right over the speaker the talk screen shows. */
async function expectBubbleOverNpc() {
  await room().getByRole('region', { name: '고른 것' }).getByRole('button', { name: '말하기', exact: true }).click()
  await expect(page.locator('.pt-bubble')).toBeVisible()
  const place = () => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pt-screen canvas')!
    const { data, width } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let [left, top, right] = [Infinity, Infinity, -1]
    for (let i = 0; i < data.length; i += 4) if (data[i] === 240 && data[i + 1] === 90 && data[i + 2] === 40) {
      left = Math.min(left, i / 4 % width)
      right = Math.max(right, i / 4 % width + 1)
      top = Math.min(top, Math.floor(i / 4 / width))
    }
    const bubble = document.querySelector<HTMLElement>('.pt-bubble')!
    return { gap: top - bubble.offsetTop - bubble.offsetHeight, aside: (left + right) / 2 - bubble.offsetLeft - bubble.offsetWidth / 2 }
  })
  await expect.poll(place).toEqual({ gap: 11, aside: 0 })
  await page.locator('.pt-dialog').getByRole('button', { name: '닫기', exact: true }).click()
}

test('W284: 말풍선이 높은 단에 선 인물을 덮지 않는다', async () => {
  const size: Point = [14, 12]
  registerSource(size)
  current = 'q_talk'
  expect(createRoom(game, 'quarter_source', current, size)).toEqual({ ok: true })
  talkingNpc(current, [6, 6], size)
  await launch()
  await openRoom(current)
  const [x, y] = await cell(size, [6, 6])
  await roomButton('놓기').click()
  await page.mouse.click(x, y - 12)
  await expectBubbleOverNpc()
  await roomButton('높이').click()
  await roomButton('3층').click()
  await page.mouse.move(...await cell(size, [5, 5]))
  await page.mouse.down()
  await page.mouse.move(...await cell(size, [7, 7]), { steps: 12 })
  await page.mouse.up()
  await expect.poll(() => { const map = readPlacement(game, current); return map.version === 3 && map.heights[6][6] }).toBe('3')
  await roomButton('놓기').click()
  await page.mouse.click(x, y - 3 * T / 2 - 12)
  await expectBubbleOverNpc()
})

test('W284: 돌려 본 방에서도 말풍선이 말하는 인물을 가리킨다', async () => {
  test.setTimeout(180_000)
  registerSource([15, 9])
  current = 'q_talk'
  const size = caseRoom(current, ['##########', ...Array<string>(6).fill('#........#'), '##########'])
  talkingNpc(current, [2, 2], size)
  await launch()
  await importAll()
  await openRoom(current)
  await setTurn(1)
  await roomButton('놓기').click()
  const [x, y] = await cell(size, [2, 2], 1)
  await page.mouse.click(x, y - 12)
  await expectBubbleOverNpc()
})
