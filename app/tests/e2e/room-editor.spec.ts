import { typeNumber } from './type-number'
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { openPickedDetail, pickFrom } from './room-picks'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { mapCanvas, mapCellPosition, mapTerrainName, mapTileHeight, writeMapOutput, type EditableMap, type MapOutput, type MapSettings } from '../../src/shared/maker/map'
import { projectHeight } from '../../src/shared/maker/heightGeometry'
import { mapHeight, type MapStair } from '../../src/shared/maker/roomHeight'
import { createEffect, createRoomPlayerAttack, createSkill, readMotionNameRules } from '../../src/main/assets/playAssets'
import { newSkill, TEMPLATES } from '../../src/shared/playAssets'
import { EVENTS, IPC } from '../../src/shared/ipc'
import { importAixelBundle } from '../../src/main/assets/aixelImport'
import { motionTilesetFiles, publishTileBundle, tileImage, tileJson, tilesetFiles } from '../fixtures/aixel-tiles'
import { createBlankRoom, createRoom, openRoom, publishRoom, recordRoomInGame, saveRoomVersion } from '../../src/main/maker/roomEditor'
import { sha256File } from '../../src/main/infra/jsonStore'
import { chooseTilesetVariant, diamondPixel } from '../../src/shared/maker/tileset'
import type { Point } from '../../src/shared/maker/projection'
import { paintRoomTerrain, roomCellFoot, roomPropFoot, type RoomOpen, type RoomPlacement } from '../../src/shared/maker/room'
import type { AppConfig } from '../../src/shared/types'
import { copyRoomExample, copyWallRoom, floor, lava, legacyRoom, placementPath, readPlacement, registeredRoomPath, roomTiles,
  setGamePalette, wallActorColor, wallRoom } from '../fixtures/rooms'
import { topDoorFiles, topDoorName } from '../fixtures/top-wall'
import { createRoomWithSentDoodle, sentDoodleRoom } from '../fixtures/room-doodle-room'
import { roomChecksPath } from '../../src/shared/maker/roomChecks'
import { roomVersionsFolder } from '../../src/shared/maker/roomVersions'
import { copyRegistrationSnapshot, copyV1RegistrationGame } from '../fixtures/registration-game'
import { useOwnRoomLoader } from '../fixtures/own-room-loader'
import { MANUAL_AGENTS } from './agents-off'
import { requirePrereqs } from '../fixtures/e2e-prereqs'
import { toAssetPictures } from '../fixtures/asset-pictures'
import { mapStage, newMapRoom } from '../fixtures/game-map'

const appDir = join(__dirname, '../..')
const blank = 'second_cave'
/** How many lines the element's text takes (W96 clip: a fixed card's lines stay one line). */
const textLines = (el: Element): number => {
  const range = document.createRange()
  range.selectNodeContents(el)
  const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top).sort((x, y) => x - y)
  return tops.filter((top, i) => i === 0 || top - tops[i - 1] > 4).length
}
const noRecord = '이 방의 등록 기록이 없습니다. 이 방으로 새 방을 만들면 새 이름으로 게임에 넣을 수 있습니다.'
const settings: MapSettings = { size: [8, 9], tileSize: 16, view: 'quarter', tilesets: [], props: [], description: '' }
const oldSettings: MapSettings = { ...settings, size: [16, 12] }
let root: string, game: string, userData: string, app: ElectronApplication | null, page: Page

async function launch(cwd = appDir) {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
  app = await electron.launch({ args: [`--user-data-dir=${userData}`, '.'], cwd, env: { ...env, WB_USER_DATA: userData } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // The points below are game pixels: the room is shown at 1배 instead of filling the window.
  await page.evaluate(() => localStorage.setItem('wb.room.zoom', '1'))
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

async function restart(cwd = appDir) {
  await app?.close()
  app = null
  await launch(cwd)
}

const room = () => page.getByRole('region', { name: '방 편집', exact: true })
// The 넣기 button names the saved version it puts in: 「2판으로 저장하고 게임에 넣기」 or 「저장한 방 2판을 게임에 넣기」.
// It is gone while the game already holds this room, so a test that republishes an unchanged room edits it first.
const publish = () => room().getByRole('region', { name: 'Godot에서 해 보기' })
  .getByRole('button', { name: /^(?:\d+판으로 저장하고 게임에 넣기|저장한 방 \d+판을 게임에 넣기)$/ })
const republish = publish
const republishDialog = () => room().getByRole('dialog', { name: / 방을 게임에 다시 넣을까요\?$/ })
const publishDialog = () => room().getByRole('dialog', { name: / 방을 게임에 넣을까요\?$/ })
const confirmPublish = () => publishDialog().getByRole('button', { name: '확인하고 넣기' })
const fallbackLabel = (count: number) => `블록 조각으로 대신 그린 벽 ${count}칸`
const choose = (name: string) => room().getByRole('group', { name, exact: true })
const moreToggle = () => room().getByRole('button', { name: '그 밖의 일', exact: true })
const moreMenu = () => room().getByRole('group', { name: '그 밖의 일' })
async function openMore() {
  if (await moreToggle().getAttribute('aria-expanded') !== 'true') await moreToggle().click()
  await expect(moreMenu()).toBeVisible()
}
async function closeMore() {
  if (await moreToggle().getAttribute('aria-expanded') === 'true') await room().locator('.room-more-shade').click({ position: { x: 4, y: 4 } })
  await expect(moreMenu()).toHaveCount(0)
}
/** Opens the menu and returns one of its buttons. */
async function moreButton(name: string) {
  await openMore()
  return moreMenu().getByRole('button', { name, exact: true })
}
async function clickMore(name: string) {
  await (await moreButton(name)).click()
  await closeMore()
}
/** W77 review: the new room's file name follows its screen name; a test that needs a fixed one types it under 「파일 이름 고치기」. */
async function fillRoomFile(form: Locator, name: string): Promise<void> {
  await form.getByRole('button', { name: '파일 이름 고치기' }).click()
  await form.getByLabel('파일 이름').fill(name)
}

async function copyRoom() {
  await room().getByRole('button', { name: /^이 방으로 새 방( 만들기)?$/ }).click()
  await expect(page.getByRole('dialog', { name: '새 방', exact: true })).toContainText('원본 방 ·')
}
async function toggleDoodle() {
  if (await roomButton('방 그림').getAttribute('aria-pressed') !== 'true') await roomButton('방 그림').click()
  await roomButton('낙서에서 가져오기').click()
}
const flatToggle = () => room().getByRole('button', { name: /^평면으로 보기 (켬|끔)$/ })
async function setFlat(on: boolean) {
  await openView()
  if ((await flatToggle().getAttribute('aria-pressed') === 'true') !== on) await flatToggle().click()
  await expect(flatToggle()).toHaveAttribute('aria-pressed', String(on))
}
async function setBrightness(level: string) {
  await roomButton('놓기').click()
  await setValue('방 밝기', Number(level))
}
/** Turn off the cell grid and name tags, which draw over the room, before reading its pixels. */
async function plainView() {
  await openView()
  for (const name of ['격자', '이름표']) {
    const toggle = room().getByRole('button', { name: new RegExp(`^${name} (켬|끔)$`) })
    if (await toggle.getAttribute('aria-pressed') === 'true') await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  }
}
const snapToggle = () => room().getByRole('button', { name: /^칸 맞춤 (켬|끔)$/ })
const layerDock = () => room().locator('.view-bar .room-layers')
const layerButton = (name: string) => layerDock().getByRole('button', { name, exact: true })
async function openLayers() {
  if (await layerDock().getAttribute('open') === null) await layerDock().locator('summary').click()
}
async function closeLayers() {
  await layerDock().locator('summary').press('Escape')
  await expect(layerDock().locator('.room-layer-list')).toBeHidden()
}
const palette = () => room().getByRole('region', { name: '놓을 것' })
/** 「놓을 것」 shows one kind at a time: switch tabs until the card is there. */
async function pickAsset(name: string, last = false) {
  const cards = palette().getByRole('button', { name, exact: true })
  const card = last ? cards.last() : cards.first()
  const tabs = palette().getByRole('group', { name: '놓을 것의 종류' }).getByRole('button')
  for (let i = 0; !await card.isVisible() && i < await tabs.count(); i++) await tabs.nth(i).click()
  await card.click()
}
const picked = () => room().getByRole('region', { name: '고른 것' })
const pickedRow = (term: string) => picked().locator(`dt:text-is("${term}") + dd`)
/** What to fix before trying the room, over its lower left (W163). */
const checks = () => room().getByRole('region', { name: '확인할 것', exact: true })
const godotRow = () => room().getByRole('region', { name: 'Godot에서 해 보기' })
const godotHeadline = () => godotRow().locator('.room-godot-headline')
/**
 * 「Godot에서 해 보기」 saves the room as a numbered version, writes its scene and opens Godot. The tests answer the
 * open with success instead of starting Godot; the scene itself is made by the real IPC. The room goes into the game with
 * the same press (W156 K1); `leaveOut` answers the question about a room that cannot go in yet, such as one whose 통행 is unchecked.
 */
async function tryInGodot(version: number, action = roomButton('Godot에서 해 보기'), leaveOut = false) {
  await app!.evaluate(({ ipcMain }, channel) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => ({ ok: true }))
  }, IPC.playGodotScene)
  await action.click()
  if (leaveOut) await page.getByRole('dialog', { name: '해 보기 전에 확인할 방' }).getByRole('button', { name: '이 방 빼고 해 보기' }).click()
  await expect(godotHeadline()).toHaveText(new RegExp(`^저장한 방 ${version}판 · 장면만 열었음`))
}
const tools = () => room().locator('.room-tools, .room-dock-tools')
/** One row of the 넣기 window, such as 「들어가는 것」. */
const dialogRow = (dialog: ReturnType<typeof room>, term: string) => dialog.locator(`dt:text-is("${term}") + dd`)
const passLayer = () => layerButton('통행 기호와 닫힌 경계')
const placed = () => room().locator('.room-props').getByRole('button')
const expectPlaced = (names: string[]) =>
  expect.poll(() => placed().evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))).toEqual(names)
const roomCanvas = () => room().getByLabel('방 칸 편집')
/** The cards under the room: what the brush paints with. */
const brushes = () => room().getByRole('region', { name: '칠할 것' })
const lavaBrush = () => brushes().getByRole('button', { name: 'Dark cooled lava crust with sparse warm orange fissures.', exact: true })
const card = (kind: 'registered' | 'make', name: string) =>
  page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="${kind}:${name}"]`)

async function list() {
  const back = page.getByRole('button', { name: '에셋', exact: true })
  if (!await page.getByRole('main', { name: '에셋 목록' }).isVisible()) {
    await back.first().click()
  }
}

/** A room still being read has no menu or list to open yet. Whatever it opens to is there once this line goes. */
async function roomRead() {
  await expect(room()).toBeVisible()
  await expect(room().getByRole('status').filter({ hasText: '방을 불러오는 중…' })).toHaveCount(0)
}
async function openRoomTab() {
  const tab = page.getByRole('tab', { name: '방 편집', exact: true })
  await expect(room().or(tab).first()).toBeVisible()
  if (!await room().isVisible()) await tab.click()
  await roomRead()
  await openList()
}

/** W163: 격자, 통행 보기 and the like are in the 「보기」 menu, which closes once anything else is used; what is placed is listed over 「놓은 것 N개」. */
const viewMenu = () => room().locator('details.room-view-menu')
async function openView() {
  if (await viewMenu().getAttribute('open') === null) await viewMenu().locator('summary').click()
}
async function openList(name = /^놓은 것 \d+개$/) {
  const button = room().getByRole('button', { name })
  await roomRead()
  await button.waitFor({ timeout: 3000 }).catch(() => undefined)
  if (await button.count() && await button.getAttribute('aria-expanded') !== 'true') await button.click()
}
/** What is seldom changed about the picked thing: 역할, 배율, px로 맞추기. */
async function openDetail() {
  // What was just placed is still in hand, with no bar over the room, until Esc.
  if (!await picked().count()) await roomCanvas().press('Escape')
  const button = picked().getByRole('button', { name: '자세히', exact: true })
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click()
}
async function setRole(name: string) {
  await openDetail()
  await picked().getByRole('group', { name: '역할' }).getByRole('button', { name, exact: true }).click()
}
/** A value written on the stage or in the bar: clicked, then typed. */
const stageValue = (name: string) => room().getByRole('button', { name: new RegExp(`^${name} · `) }).last()
async function setValue(name: string, value: number) {
  await stageValue(name).click()
  await room().getByRole('textbox', { name, exact: true }).fill(String(value))
  await room().getByRole('textbox', { name, exact: true }).press('Enter')
}
/** The floor cards, with 「자세히」 open: layers, tileset links and what is drawn as color blocks are in it. */
async function openTerrain() {
  await roomButton('지형').click()
  const more = room().getByRole('region', { name: '고른 지형', exact: true }).getByRole('button', { name: '자세히', exact: true })
  if (await more.getAttribute('aria-expanded') === 'false') await more.click()
}
const terrainPass = (name: string) => room().getByRole('group', { name: '지형의 통행', exact: true }).getByRole('button', { name, exact: true })
const hideTerrain = () => room().getByRole('region', { name: '고른 지형', exact: true }).getByRole('button', { name: '그리지 않음', exact: true })
const newTerrain = (title: string) => roomButton(`새 지형 · ${title}`)
const cameraToggle = () => roomButton('게임 화면으로 보기')
async function setCamera(on: boolean) {
  if ((await cameraToggle().getAttribute('aria-pressed') === 'true') !== on) await cameraToggle().click()
}

async function openLegacy() {
  await card('registered', legacyRoom).click()
  await openRoomTab()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
}

for (const view of ['quarter', 'top-down', 'side'] as const) {
  test(`composition guides fit the ${view} room without editing it`, async () => {
    const name = view === 'quarter' ? legacyRoom : sentDoodleRoom
    const viewport: Point = view === 'quarter' ? [480, 270] : view === 'side' ? [224, 112] : [224, 270]
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Room editor"\n[display]\n' +
      `window/size/viewport_width=${viewport[0]}\nwindow/size/viewport_height=${viewport[1]}\n`)
    if (view === 'quarter') await openLegacy()
    else {
      createRoomWithSentDoodle(game, view)
      await openSentDoodleRoom()
    }

    const files = [placementPath(game, name), join(registeredRoomPath(game, name), 'map.json')]
    const snapshot = () => files.map(file => existsSync(file) ? sha256File(file) : null)
    const before = snapshot()
    // The game's own color shows where the room draws nothing (W159).
    await expect(appBoard()).toHaveCSS('background-color', 'rgb(76, 76, 76)')
    if (process.env.W159_SHOTS) await room().screenshot({ path: join(process.env.W159_SHOTS, `empty-space-${view}.png`) })
    const board = (await appBoard().boundingBox())!
    const mode = (label: string) => room().getByRole('group', { name: '구도', exact: true })
      .getByRole('button', { name: label, exact: true })
    const frame = () => appBoard().locator('.room-viewport')
    const guide = () => frame().locator('svg')
    const geometry = async () => guide().locator('line').evaluateAll(lines => lines.map(line => {
      const svg = line.closest('svg')!.getBoundingClientRect()
      const bounds = line.getBoundingClientRect()
      return bounds.width === 0 ? (bounds.x - svg.x) / svg.width : (bounds.y - svg.y) / svg.height
    }).sort((a, b) => a - b))

    await openView()
    await expect(mode('끔')).toHaveAttribute('aria-pressed', 'true', { timeout: 4000 })
    await expect(frame()).toHaveCount(0)
    for (const [label, fraction] of [['삼등분', 1 / 3], ['황금비', (3 - Math.sqrt(5)) / 2]] as const) {
      await mode(label).click()
      await expect(mode(label)).toHaveAttribute('aria-pressed', 'true')
      await expect(guide()).toBeVisible()
      await expect(guide()).toHaveCSS('pointer-events', 'none')
      const width = Math.min(board.width, viewport[0]), height = Math.min(board.height, viewport[1])
      expect(await frame().boundingBox()).toEqual({ x: board.x + (board.width - width) / 2,
        y: board.y + (board.height - height) / 2, width, height })
      expect(await appBoard().boundingBox()).toEqual(board)
      const divisions = await geometry()
      expect(divisions).toHaveLength(4)
      for (const [index, position] of divisions.entries()) expect(position).toBeCloseTo(index < 2 ? fraction : 1 - fraction, 3)
    }
    expect(snapshot()).toEqual(before)

    if (view === 'quarter') {
      const [x, y] = await placementDragPoint(oldSettings, [1, 1])
      await page.mouse.click(x, y - 4)
      await expect(picked().locator('.room-picked-name')).toHaveText('draft_cave_rock')
      await dragPlacement(oldSettings, [1, 1], [2, 2])
      await expect.poll(() => readPlacement(game, name).props[0]).toMatchObject({ x: 2, y: 2 })
      expect(readPlacement(game, name)).not.toHaveProperty('composition')
      expect(sha256File(files[1])).toBe(before[1])
      await restart()
      await list()
      await openLegacy()
      await openView()
      await expect(mode('황금비')).toHaveAttribute('aria-pressed', 'true')
      await expect(guide()).toBeVisible()
      await openLayers()
      await expect(layerButton('게임 화면')).toHaveAttribute('aria-pressed', 'true')
      await expect(layerButton('게임 화면')).toBeDisabled()
      await closeLayers()
    }
    await openView()
    await mode('끔').click()
    await expect(frame()).toHaveCount(0)
    if (view === 'quarter') {
      await openLayers()
      await expect(layerButton('게임 화면')).toHaveAttribute('aria-pressed', 'false')
      await layerButton('게임 화면').click()
      await closeLayers()
      await expect(frame()).toBeVisible()
      await expect(guide()).toHaveCount(0)
    }
  })
}

test('a copied game shows its assets alongside unreadable migration records', async () => {
  expect(createRoom(game, legacyRoom, 'draft', [8, 8])).toEqual({ ok: true })
  expect(createRoom(game, legacyRoom, 'migrating', [8, 8])).toEqual({ ok: true })
  const copied = randomUUID(), malformed = randomUUID(), local = randomUUID()
  for (const [id, contents] of [
    [copied, JSON.stringify({ version: 1, planId: copied, createdAt: '2026-12-08T00:00:00Z',
      source: { root: join(root, 'original') }, entries: [] })],
    [malformed, '{'],
    [local, JSON.stringify({ version: 1, planId: local, createdAt: '2026-12-08T00:00:00Z',
      source: { root: realpathSync(game) }, entries: [{ status: { state: 'pending' }, assetId: null,
        source: { destination: { mode: 'draft', makerDir: 'art/make/migrating' } } }] })]
  ]) {
    const folder = join(game, '.workbench/aixel-migrations', id)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'plan.json'), contents)
  }
  await restart()

  const assets = page.getByRole('main', { name: '에셋 목록' })
  await expect(card('registered', legacyRoom)).toBeVisible()
  await expect(card('make', 'draft')).toBeVisible()
  await expect(card('make', 'migrating')).toHaveCount(0)
  await expect(assets.getByRole('status').filter({ hasText: copied })).toContainText('다른 게임 폴더의 이전 기록입니다.')
  await expect(assets.getByRole('status').filter({ hasText: malformed })).toContainText('이전 기록을 읽을 수 없습니다.')
})

test('lists room props as 소품 in the layers menu', async () => {
  await openLegacy()
  await openLayers()
  await expect(layerButton('소품')).toBeVisible()
  await expect(layerDock().getByRole('slider', { name: '소품 불투명도' })).toBeVisible()
})

test('keeps the selected unnamed color brush visible', async () => {
  const file = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const original = JSON.parse(readFileSync(file, 'utf8')) as MapOutput
  const before = original.terrains.length
  original.terrains.push(
    { id: 'color:112233', name: '112233', color: '#112233', pass: 'walk' },
    { id: 'color:223344', name: '223344', color: '#223344', pass: 'walk' },
  )
  writeFileSync(file, JSON.stringify(original))
  await openLegacy()
  await openTerrain()
  const unnamed = room().getByRole('button', { name: /^이름 없는 색 \d+개/ })
  await unnamed.click()
  const brush = brushes().getByRole('button', { name: `색 ${before + 1}`, exact: true })
  await brush.click()
  await unnamed.click()
  await expect(brush).toBeVisible()
  await expect(brush).toHaveAttribute('aria-pressed', 'true')
  await expect(brushes().getByRole('button', { name: `색 ${before + 2}`, exact: true })).toHaveCount(0)
})

test('Godot launches the room directly and replaces its previous preview on retry', async () => {
  const executable = join(root, 'godot')
  const log = join(game, 'preview-command.txt')
  writeFileSync(executable, '#!/bin/sh\nif [ "$4" = --import ]; then mkdir -p "$3/.godot"; exit 0; fi\nprintf \'%s\\n\' "$$" "$@" >> "$2/preview-command.txt"\nexec sleep 90\n', { mode: 0o755 })
  await page.evaluate(path => window.wb.setGodotPath('room', path), executable)
  await openLegacy()
  const lines = () => existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n') : []
  const scene = /^res:\/\/.*\.tscn$/
  try {
    await roomButton('Godot에서 해 보기').click()
    await expect.poll(() => lines().slice(1)).toEqual(['--path', game, '--scene', expect.stringMatching(scene), '--', '--workbench-live'])
    const first = Number(lines()[0])
    await roomButton('Godot에서 해 보기').click()
    await expect.poll(() => lines().slice(8)).toEqual(['--path', game, '--scene', lines()[4], '--', '--workbench-live'])
    expect(Number(lines()[7])).not.toBe(first)
    await expect.poll(() => {
      try { process.kill(first, 0); return true } catch { return false }
    }).toBe(false)
  } finally {
    const commands = lines()
    for (const pid of [Number(commands[0]), Number(commands[7])]) {
      if (!(pid > 0)) continue
      try { process.kill(pid, 'SIGTERM') } catch { /* The preview has already exited. */ }
    }
  }
})

for (const view of ['side', 'top-down'] as const) {
  test(`sent room doodle overlays the exact corners in a ${view} room without editing`, async () => {
    const fixture = createRoomWithSentDoodle(game, view)
    const paths = [fixture.workFile, fixture.installedMap, fixture.snapshotFile, fixture.layoutFile]
    const hashes = paths.map(sha256File)
    await restart()
    await card('registered', sentDoodleRoom).click()
    await openRoomTab()
    await room().getByRole('button', { name: '통행', exact: true }).click()
    const toggle = { click: () => toggleDoodle() }
    await toggle.click()
    const panel = room().getByRole('region', { name: '보낸 방 배치 낙서' })
    await expect(panel).toContainText('보낸 낙서 1판 · 5칸')
    await expect(panel).toContainText(`확인 필요 ${view === 'side' ? 2 : 1}칸`)
    await expect(panel).toContainText('재질 참고 1칸')
    const overlay = room().locator('.room-doodle-overlay')
    await expect(overlay.locator('path.reference')).toHaveAttribute('d', 'M2 242h12v12h-12z')
    await expect(overlay.locator('path.reference')).toHaveCSS('stroke-width', '1px')
    await expect(overlay.locator('path.available')).not.toHaveCSS('fill', 'none')
    const canvas = roomCanvas()
    const dims = await canvas.evaluate((node) => ({ width: node.clientWidth, height: node.clientHeight }))
    await canvas.click({ position: { x: 1.5 * dims.width / 32, y: 0.5 * dims.height / 16 } })
    await expect(panel).toContainText('(1, 0) · 벽')
    await expect(panel).toContainText('오른쪽으로 못 지나감')
    await canvas.click({ position: { x: 0.5 * dims.width / 32, y: 15.5 * dims.height / 16 } })
    await expect(panel).toContainText('(0, 15) · 옛 보라색')
    await expect(panel).toContainText('현재 재질 없음')
    await expect(panel).toContainText('희미한 빛')
    await canvas.click({ position: { x: 1.5 * dims.width / 32, y: 15.5 * dims.height / 16 } })
    await expect(panel.getByRole('status')).toHaveText('(1, 15) · 표시 없음')
    await expect(room().locator('.room-doodle-overlay')).toBeVisible()
    await toggle.click()
    await expect(room().locator('.room-doodle-overlay')).toHaveCount(0)
    expect(paths.map(sha256File)).toEqual(hashes)
  })
}

test('sent room doodle gives a quarter-view notice even with a quarter-view sent draft', async () => {
  const fixture = createRoomWithSentDoodle(game, 'quarter')
  const before = sha256File(fixture.snapshotFile)
  await openSentDoodleRoom()
  expect(sha256File(fixture.snapshotFile)).toBe(before)
  await roomButton('방 그림').click()
  await expect(room().getByText('쿼터뷰 방은 낙서를 그림과 배치 초안의 참고로만 씁니다.', { exact: false })).toBeVisible()
  await expect(room().getByRole('button', { name: '낙서에서 가져오기' })).toHaveCount(0)
})

test('shows recovery when the room loader was moved to the add-on update backup', async () => {
  createRoomWithSentDoodle(game, 'quarter')
  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [2, 3] }))
  const addon = join(game, 'addons/workbench_play')
  const backup = '.workbench/addon-backups/workbench_play-stopped'
  const before = Object.fromEntries(readdirSync(addon, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => {
      const file = join(entry.parentPath, entry.name)
      return [file.slice(addon.length + 1), sha256File(file)]
    }))
  mkdirSync(join(game, backup), { recursive: true })
  cpSync(addon, join(game, backup, 'workbench_play'), { recursive: true })
  rmSync(addon, { recursive: true })
  writeFileSync(join(game, '.workbench/addon-update.json'), JSON.stringify({
    version: 1, backup, staging: 'addons/.workbench_play-update-stopped', before
  }))
  await openSentDoodleRoom()
  const slot = room().locator('.room-addon-slot')
  await expect(slot.locator('summary')).toContainText('애드온 바꾸기 중단')
  await slot.locator('summary').click()
  await expect(slot.getByRole('button', { name: '되돌리기' })).toBeVisible()
})

test('requires the declared game loader to be attached', async () => {
  createRoomWithSentDoodle(game, 'quarter')
  rmSync(join(game, 'addons/workbench_play/map.gd'))
  useOwnRoomLoader(game, ['pictures'], false)
  await openSentDoodleRoom()
  await roomButton('방 그림').click()
  const addon = () => room().locator('.room-addon-slot')
  await expect(addon().getByRole('button', { name: '앱 것으로 바꾸기' })).toBeVisible()
  await expect(addon().locator('summary', { hasText: '게임의 방 로더 사용' })).toHaveCount(0)
})

test('uses the active game loader for room pictures even with an old add-on installed', async () => {
  createRoomWithSentDoodle(game, 'quarter')
  const file = join(game, 'addons/workbench_play/map.gd')
  const addon = () => room().locator('.room-addon-slot')
  writeFileSync(file, 'extends Node2D\n')
  useOwnRoomLoader(game, ['pictures'])
  await openSentDoodleRoom()
  await roomButton('방 그림').click()
  const ownLoader = addon().locator('summary', { hasText: '게임의 방 로더 사용' })
  await expect(ownLoader).toBeVisible()
  await ownLoader.click()
  await expect(addon().getByText(/이 게임은 방 형식 \d+을 지원합니다/)).toBeVisible()
  await expect(addon().getByRole('button', { name: /앱의 애드온 넣기|앱 것으로 바꾸기/ })).toHaveCount(0)
})

test('lists installed wall sets separately from wall sets used in the new room', async () => {
  const wallGame = mkdtempSync(join(root, 'wall-fixture-'))
  copyWallRoom(appDir, wallGame)
  const wall = registeredRoomPath(game, 'gray_wall')
  cpSync(registeredRoomPath(wallGame, 'gray_wall'), wall, { recursive: true })
  writeFileSync(join(wall, '.workbench-registration'), JSON.stringify({ version: 1, kind: 'wall', source: { type: 'asset-tool' } }))
  mkdirSync(join(game, 'art/make'), { recursive: true })
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: 32 }))
  await restart()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true }).click()
  await newMapRoom(page)
  const materials = page.locator('.room-list-panel details', { hasText: '쓸 재료' })
  await materials.locator('summary').click()
  const unusedWall = materials.getByRole('button', { name: '벽 세트 · gray_wall · 설치됨 · 이 방에서 사용 안 함', exact: true })
  await expect(unusedWall).toHaveAttribute('aria-pressed', 'false')
  await unusedWall.click()
  const usedWall = materials.getByRole('button', { name: '벽 세트 · gray_wall · 씀', exact: true })
  await expect(usedWall).toHaveAttribute('aria-pressed', 'true')
  await usedWall.click()
  await expect(unusedWall).toHaveAttribute('aria-pressed', 'false')
})

async function openSentDoodleRoom(cwd = appDir) {
  await restart(cwd)
  await list()
  await card('registered', sentDoodleRoom).click()
  await openRoomTab()
  await expect(roomCanvas()).toBeVisible()
}

type AttackMode = '쏘기' | '공격' | '동작 없음' | '프레임 정보 없음'

function prepareRoomAttack(mode: AttackMode, enemyShot?: 'no-picture' | 'unbaked') {
  const hero = registeredRoomPath(game, 'knight')
  const enemy = registeredRoomPath(game, 'room_target')
  mkdirSync(enemy)
  cpSync(join(hero, 'idle.png'), join(enemy, 'idle.png'))
  const idle = { frameWidth: 80, frameHeight: 64, frameCount: 4 }
  const attack = { ...idle, frameCount: 6 }
  writeFileSync(join(enemy, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', motions: { idle } }))
  const manifest = { version: 1, kind: 'character', displayName: '시험 주인공' }
  if (mode === '쏘기') {
    writeFileSync(join(hero, 'asset.json'), JSON.stringify({ ...manifest, motions: { idle, attack } }))
    expect(createSkill(game, newSkill('new', '쏘기', 'knight', 'attack', 6, 2, 'melee', 'top'))).toMatchObject({ ok: true })
    cpSync(join(hero, 'attack.png'), join(hero, '쏘기.png'))
    writeFileSync(join(hero, 'asset.json'), JSON.stringify({ ...manifest, motions: { idle, 쏘기: attack } }))
  } else if (mode === '공격') {
    cpSync(join(hero, 'attack.png'), join(hero, 'attack-s.png'))
    cpSync(join(hero, 'attack.png'), join(hero, 'attack-e.png'))
    const motions = { idle, 'attack-s': { ...attack, of: 'attack', dir: 's' }, 'attack-e': { ...attack, of: 'attack', dir: 'e' } }
    writeFileSync(join(hero, 'asset.json'), JSON.stringify({ ...manifest, motions, directions: { set: 'top-down', base: 'n' } }))
  } else {
    if (mode === '프레임 정보 없음') cpSync(join(hero, 'attack.png'), join(hero, '쏘기.png'))
    writeFileSync(join(hero, 'asset.json'), JSON.stringify({ ...manifest, motions: { idle } }))
  }
  rmSync(join(hero, 'attack.png'))
  if (enemyShot) {
    const skill = newSkill('new', '적의 탄', 'room_target', 'idle', 4, 1, 'projectile', 'top')
    if (enemyShot === 'unbaked') {
      const effect = createEffect(game, { version: 1, id: 'ring-1', name: '탄의 그림', description: '', ...TEMPLATES.ring })
      if (!effect.ok) throw new Error(effect.message)
      const delivery = skill.combat?.delivery
      if (delivery?.kind !== 'projectile') throw new Error('적의 날리기 스킬이 필요합니다.')
      delivery.bodyEffect = effect.id
    }
    expect(createSkill(game, skill)).toMatchObject({ ok: true })
  }
  const { workFile } = createRoomWithSentDoodle(game, 'top-down')
  const placement = readPlacement(game, sentDoodleRoom)
  writeFileSync(workFile, JSON.stringify({ ...placement, actors: [
    { asset: 'knight', at: [72, 88], scale: 1, tag: 'player', order: 0 },
    { asset: 'room_target', at: [mode === '공격' ? 96 : 168, 88], scale: 1, tag: 'enemy', order: 1 }
  ] }))
}

const attackRow = () => godotRow().locator('.room-player-start')
const attackStatus = () => attackRow().getByRole('status')
const attackButton = () => attackRow().getByRole('button')
const defaultMotionNameRules = () => readMotionNameRules(join(appDir, 'src/shared/motionNames.json'))
const attackTextPosition = () => attackStatus().evaluate((element) => {
  const range = element.ownerDocument.createRange()
  range.selectNodeContents(element)
  const { x, y } = range.getBoundingClientRect()
  return { x, y }
})

for (const mode of ['쏘기', '공격', '동작 없음', '프레임 정보 없음'] as const) {
  test(`creates a room player attack when available · ${mode}`, async ({}, testInfo) => {
    prepareRoomAttack(mode)
    await openSentDoodleRoom()
    await expect(attackStatus()).toHaveText(mode === '프레임 정보 없음' ? '공격 없음 · 동작 프레임 정보 없음' : '공격 없음')
    await attackRow().screenshot({ path: testInfo.outputPath('before.png') })

    if (mode === '동작 없음' || mode === '프레임 정보 없음') {
      await expect(attackButton()).toHaveCount(0)
      expect(createRoomPlayerAttack(game, 'knight', 'top', defaultMotionNameRules()).ok).toBe(false)
      expect(existsSync(join(game, 'assets/skills'))).toBe(false)
      return
    }
    await expect(attackButton()).toHaveText(mode === '쏘기' ? '쏘기로 공격 만들기' : '공격 스킬 만들기')
    const statusPosition = await attackTextPosition()
    await attackButton().click()
    await expect(attackStatus()).toHaveText('공격 있음')
    await expect(attackButton()).toHaveCount(0)
    expect(await attackTextPosition()).toEqual(statusPosition)
    await attackRow().screenshot({ path: testInfo.outputPath('after.png') })

    const id = mode === '쏘기' ? 'skill-2' : 'skill-1'
    const skill = JSON.parse(readFileSync(join(game, 'assets/skills', id, 'skill.json'), 'utf8'))
    expect(skill).toMatchObject({ version: 2, character: 'knight', motion: mode === '쏘기' ? mode : 'attack', damage: 1, cooldownMs: 600,
      name: mode === '쏘기' ? '쏘기 2' : '공격',
      combat: { delivery: { kind: mode === '쏘기' ? 'projectile' : 'melee' } } })
    expect(skill.effects).toEqual([])
    expect(skill.combat.delivery.bodyEffect).toBeUndefined()

    await openSentDoodleRoom()
    await expect(attackStatus()).toHaveText('공격 있음')
    await expect(attackButton()).toHaveCount(0)
  })
}

function copyAppWithMotionRules() {
  const cwd = join(root, 'app')
  mkdirSync(join(cwd, 'resources'), { recursive: true })
  for (const entry of ['package.json', 'out']) cpSync(join(appDir, entry), join(cwd, entry), { recursive: true })
  cpSync(join(appDir, 'resources/icon.png'), join(cwd, 'resources/icon.png'))
  symlinkSync(join(appDir, 'node_modules'), join(cwd, 'node_modules'), 'dir')
  const main = join(cwd, 'out/main')
  const bundled = readdirSync(main, { recursive: true, encoding: 'utf8' }).find((file) => /^motionNames[-\w]*\.json$/.test(basename(file)))
  if (!bundled) throw new Error('빌드에서 동작 이름 규칙 파일을 찾을 수 없습니다.')
  return { cwd, file: join(main, bundled) }
}

test('room player attack explains unavailable name rules', async ({}, testInfo) => {
  prepareRoomAttack('쏘기')
  const { cwd, file } = copyAppWithMotionRules()
  rmSync(file)
  await openSentDoodleRoom(cwd)
  await expect(attackStatus()).toHaveText('동작 이름 규칙 파일이 없습니다.')
  await expect(attackButton()).toHaveCount(0)
  await attackRow().screenshot({ path: testInfo.outputPath('missing-motion-names.png') })

  writeFileSync(file, '{')
  await openSentDoodleRoom(cwd)
  await expect(attackStatus()).toHaveText('동작 이름 규칙 파일을 JSON으로 읽을 수 없습니다.')
  await expect(attackButton()).toHaveCount(0)
  await attackRow().screenshot({ path: testInfo.outputPath('invalid-motion-names.png') })
  expect(await page.evaluate(() => window.wb.createRoomPlayerAttack('room', 'knight', 'top'))).toEqual({
    ok: false, message: '동작 이름 규칙 파일을 JSON으로 읽을 수 없습니다.'
  })
})

test('room and asset screens share motion names and keep a saved skill when the rules break', async ({}, testInfo) => {
  prepareRoomAttack('공격')
  const { cwd, file } = copyAppWithMotionRules()
  const manifest = join(registeredRoomPath(game, 'knight'), 'asset.json')
  const asset = JSON.parse(readFileSync(manifest, 'utf8'))
  asset.role = 'player'
  asset.motions['attack-s'].of = 'STRIKE'
  asset.motions['attack-e'].of = 'STRIKE'
  writeFileSync(manifest, JSON.stringify(asset))
  const rules = { ...JSON.parse(readFileSync(file, 'utf8')), idle: ['idle'], walk: ['stride'], attack: [' sTrIkE '], shoot: ['shoot'] }
  writeFileSync(file, JSON.stringify(rules))
  await openSentDoodleRoom(cwd)
  await expect(attackButton()).toHaveText('공격 스킬 만들기')
  const openPictures = async () => {
    await list()
    await card('registered', 'knight').click()
    await toAssetPictures(page)
  }
  const summary = () => page.getByText(/^게임이 쓰는 동작 ·/)
  await openPictures()
  await expect(summary()).toHaveText('게임이 쓰는 동작 · 대기 있음, 걷기 없음, 공격 있음')

  const invalid = JSON.stringify({ ...rules, idle: [' '] })
  const reason = '동작 이름 규칙 · 대기 이름 목록에는 비어 있지 않은 이름이 필요합니다.'
  writeFileSync(file, invalid)
  await openSentDoodleRoom(cwd)
  await openPictures()
  await expect(summary()).toHaveText('게임이 쓰는 동작 · ' + reason)
  await summary().screenshot({ path: testInfo.outputPath('asset-invalid-motion-names.png') })

  writeFileSync(file, JSON.stringify(rules))
  await openSentDoodleRoom(cwd)
  await attackButton().click()
  await expect(attackStatus()).toHaveText('공격 있음')

  writeFileSync(file, invalid)
  await openSentDoodleRoom(cwd)
  await expect(attackStatus()).toHaveText(reason)
  await expect(attackButton()).toHaveCount(0)
  await attackRow().screenshot({ path: testInfo.outputPath('saved-skill-invalid-motion-names.png') })
  await openPictures()
  // Once saved, the picture buttons show the skill that actually uses each direction.
  for (const dir of ['s', 'e']) {
    await expect(page.getByRole('button', { name: '공격 · attack-' + dir + ' 6컷', exact: true })).toBeVisible()
  }
})

test('clears a room player attack lookup error after a successful reload', async () => {
  prepareRoomAttack('동작 없음')
  await openSentDoodleRoom()
  await expect(attackStatus()).toHaveText('공격 없음')
  const reload = (success: boolean) => app!.evaluate(({ BrowserWindow, ipcMain }, { lookup, changed, success }) => {
    ipcMain.removeHandler(lookup)
    ipcMain.handle(lookup, () => {
      if (!success) throw new Error('시험 조회 오류')
      return { hasSkill: false, motion: null }
    })
    BrowserWindow.getAllWindows()[0].webContents.send(changed, { gameId: 'room', scope: 'assets' })
  }, { lookup: IPC.roomPlayerAttack, changed: EVENTS.changed, success })
  await reload(false)
  await expect(attackStatus()).toContainText('시험 조회 오류')
  await reload(true)
  await expect(attackStatus()).toHaveText('공격 없음')
})

const godot = requirePrereqs('godot').godot ?? ''

for (const [scenario, mode, enemyShot] of [
  ['projectile', '쏘기', undefined],
  ['melee', '공격', undefined],
  ['enemy without a picture', '쏘기', 'no-picture'],
  ['enemy with an unbaked picture', '쏘기', 'unbaked']
] as const) {
  test(`runs the room player attack in Godot · ${scenario}`, async ({}, testInfo) => {

    prepareRoomAttack(mode, enemyShot)
    const created = createRoomPlayerAttack(game, 'knight', 'top', defaultMotionNameRules())
    if (!created.ok) throw new Error(created.message)
    await openSentDoodleRoom()
    await tryInGodot(1)

    cpSync(join(appDir, 'tests/fixtures/room-player-shot.gd'), join(game, 'room-player-shot.gd'))
    const args = ['--path', game, '--fixed-fps', '60', '--script', 'res://room-player-shot.gd', '--',
      `res://generated/rooms/${sentDoodleRoom}/1/room.tscn`, created.id, enemyShot ? 'enemy' : scenario]
    const go = promisify(execFile)
    if (!enemyShot) {
      const headless = await go(godot, ['--headless', ...args], { timeout: 30_000 })
      expect(headless.stderr).not.toMatch(/SCRIPT ERROR|Parse Error/)
      expect(headless.stdout).toContain('ATTACK_HIT 3 2')
    }
    if (scenario === 'melee') return

    const capture = testInfo.outputPath('godot-projectile.png')
    const rendered = await go(godot, ['--rendering-method', 'gl_compatibility', '--resolution', '512x256', ...args, capture], { timeout: 30_000 })
    expect(rendered.stderr).not.toMatch(/SCRIPT ERROR|Parse Error/)
    const { x, y } = /PROJECTILE_PIXEL (?<x>\d+) (?<y>\d+)/.exec(rendered.stdout)?.groups ?? {}
    const image = PNG.sync.read(readFileSync(capture))
    const point = (Number(y) * image.width + Number(x)) * 4
    expect([...image.data.subarray(point, point + 4)]).toEqual([212, 212, 213, 255])
  })
}

async function sentDoodleCell(x: number, y: number) {
  const canvas = roomCanvas()
  const dims = await canvas.evaluate((node) => ({ width: node.clientWidth, height: node.clientHeight }))
  await canvas.click({ position: { x: (x + 0.5) * dims.width / 32, y: (y + 0.5) * dims.height / 16 } })
}

test('replaces the tileset for two painted terrains and restores it with a single undo', async () => {
  const { workFile } = createRoomWithSentDoodle(game, 'top-down')
  const oldName = 'grass_path', newName = 'sand_path'
  const upper = 'aixel:tile-library/11111111-1111-4111-8111-111111111111'
  const lower = 'aixel:tile-library/22222222-2222-4222-8222-222222222222'
  const files = tilesetFiles({ layout: 16 })
  const metadata = JSON.parse(files['tileset.json'].toString())
  const install = (name: string, displayName: string, hue: number) => {
    const dir = registeredRoomPath(game, name)
    mkdirSync(dir)
    writeFileSync(join(dir, 'asset.json'), tileJson({ version: 1, kind: 'tileset', displayName }))
    writeFileSync(join(dir, 'tileset.json'), tileJson({ ...metadata, materials: { upper, lower } }))
    writeFileSync(join(dir, 'tiles.png'), tileImage(128, 32, hue))
    return join(dir, 'tiles.png')
  }
  const originalAtlas = install(oldName, '잔디길', 0)
  install(newName, '모래길', 60)
  const originalBytes = readFileSync(originalAtlas)
  const saved = () => readPlacement(game, sentDoodleRoom)
  const base = saved()
  const terrain = base.terrain.map((row) => row.map((_, x) => x < base.size[0] / 2 ? upper : lower))
  writeFileSync(workFile, tileJson({ ...base, terrain,
    terrains: [
      { id: upper, name: '모래', color: '#c2a671', pass: 'walk' },
      { id: lower, name: '풀밭', color: '#709050', pass: 'walk' }
    ],
    tilesets: [{ name: oldName, upper, lower }], unusedTilesets: [newName]
  }))
  await openSentDoodleRoom()
  await openTerrain()
  const before = saved()
  const floorCanvas = appBoard().locator('.room-floor canvas')
  const floorImage = () => floorCanvas.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  const originalFloor = await floorImage()
  const add = newTerrain('모래길')
  const fixedBounds = () => Promise.all([add.boundingBox(), roomCanvas().boundingBox()])
  const bounds = await fixedBounds()
  await add.click()
  const alerts = room().getByRole('region', { name: '알림', exact: true })
  await expect(alerts.getByRole('alert')).toContainText('「잔디길」 타일셋이 이미 「모래」, 「풀밭」 두 지형 사이를 칠합니다.')
  expect(await fixedBounds()).toEqual(bounds)
  const replace = alerts.getByRole('button', { name: '잔디길 대신 이걸로 바꾸기', exact: true })
  page.once('dialog', (dialog) => void dialog.dismiss())
  await replace.click()
  expect(saved().tilesets).toEqual(before.tilesets)
  expect(await floorImage()).toBe(originalFloor)
  const confirmation = page.waitForEvent('dialog').then(async (dialog) => {
    const message = dialog.message()
    await dialog.accept()
    return message
  })
  await replace.click()
  expect(await confirmation).toContain('「잔디길」 대신 「모래길」 타일셋으로 바꿀까요?')
  await expect.poll(() => saved().tilesets).toEqual([{ name: newName, upper, lower }])
  await expect.poll(floorImage).not.toBe(originalFloor)
  expect(saved()).toMatchObject({ terrain: before.terrain, terrains: before.terrains, pass: before.pass, unusedTilesets: [oldName] })
  expect(readFileSync(originalAtlas)).toEqual(originalBytes)

  await roomButton('되돌리기').click()
  await expect.poll(() => saved().tilesets).toEqual(before.tilesets)
  await expect.poll(floorImage).toBe(originalFloor)
  expect(saved().unusedTilesets).toEqual(before.unusedTilesets)
})

test('places a registered base-picture character and replaces the old room player in place', async () => {
  const fixture = createRoomWithSentDoodle(game, 'top-down')
  const installed = sha256File(fixture.installedMap)
  const oldPlayerFolder = registeredRoomPath(game, 'knight')
  const oldPlayerManifest = join(oldPlayerFolder, 'asset.json')
  writeFileSync(oldPlayerManifest, JSON.stringify({ ...JSON.parse(readFileSync(oldPlayerManifest, 'utf8')), displayName: '마당지기' }))
  const nextPlayer = registeredRoomPath(game, 'yard_keeper')
  mkdirSync(nextPlayer)
  writeFileSync(join(nextPlayer, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', role: 'player',
    displayName: '마당지기', motions: { 기준그림: { frameWidth: 80, frameHeight: 64, frameCount: 1, anchor: { x: 31, y: 51 } } } }))
  cpSync(join(oldPlayerFolder, 'idle.png'), join(nextPlayer, '기준그림.png'))

  const oldPlayer: RoomPlacement['actors'][number] = { asset: 'knight', at: [39, 57], scale: 0.75, tag: 'player', order: 0 }
  const guard: RoomPlacement['actors'][number] = { asset: 'knight', at: [88, 72], scale: 1, tag: 'enemy', order: 1 }
  const before = readPlacement(game, sentDoodleRoom)
  writeFileSync(fixture.workFile, JSON.stringify({ ...before, actors: [oldPlayer, guard] }))

  await openSentDoodleRoom()
  const replace = roomButton('새 주인공으로 바꾸기')
  const notice = room().getByRole('status').filter({ hasText: '이 방의 시작 캐릭터' })
  await expect(notice).toContainText('‘마당지기’에서 새로 넣은 ‘마당지기’로')
  await expect(notice).toContainText('새 주인공 동작 없음')
  expect(readPlacement(game, sentDoodleRoom).actors).toEqual([oldPlayer, guard])
  await replace.click()
  const replaced = [{ ...oldPlayer, asset: 'yard_keeper' }, guard]
  await expect.poll(() => readPlacement(game, sentDoodleRoom).actors).toEqual(replaced)
  await expect(roomButton('마당지기 · 주인공 시작 · 칸 (2, 3)')).toBeVisible()
  await expect(replace).toHaveCount(0)

  await roomButton('되돌리기').click()
  await expect.poll(() => readPlacement(game, sentDoodleRoom).actors).toEqual([oldPlayer, guard])
  await expect(replace).toBeVisible()
  await roomButton('다시 하기').click()
  await expect.poll(() => readPlacement(game, sentDoodleRoom).actors).toEqual(replaced)

  await pickAsset('마당지기', true) // The list sorts knight before yard_keeper by asset ID.
  await sentDoodleCell(8, 5)
  await expect.poll(() => readPlacement(game, sentDoodleRoom).actors).toEqual([...replaced, {
    asset: 'yard_keeper', at: roomCellFoot(before, [8, 5]), tag: '', scale: 1, order: 2
  }])
  expect(sha256File(fixture.installedMap)).toBe(installed)
})

test('a click on the hero offers every hero of the game, and one undo takes back all rooms and the values', async () => {
  const fixture = createRoomWithSentDoodle(game, 'top-down')
  const manifest = (name: string) => join(registeredRoomPath(game, name), 'asset.json')
  const old = JSON.parse(readFileSync(manifest('knight'), 'utf8'))
  writeFileSync(manifest('knight'), JSON.stringify({ ...old, role: 'player', displayName: '옛 기사' }))
  // Drawn all over, as a click takes a character by its drawn pixels.
  const idle = join(registeredRoomPath(game, 'knight'), 'idle.png')
  const picture = PNG.sync.read(readFileSync(idle))
  picture.data.fill(255)
  writeFileSync(idle, PNG.sync.write(picture))
  cpSync(registeredRoomPath(game, 'knight'), registeredRoomPath(game, 'yard_keeper'), { recursive: true })
  writeFileSync(manifest('yard_keeper'), JSON.stringify({ ...old, role: 'player', displayName: '새 기사' }))
  const values = join(game, 'workbench-characters.json')
  writeFileSync(values, JSON.stringify({ version: 1, characters: { knight: { hp: 12, speed: 100 } } }))
  const settings = () => JSON.parse(readFileSync(values, 'utf8')).characters
  const heroes = (name: string) => readPlacement(game, name).actors.filter(({ tag }) => tag === 'player').map(({ asset }) => asset)
  const stand = (name: string) => {
    const file = placementPath(game, name)
    writeFileSync(file, JSON.stringify({ ...readPlacement(game, name), actors: [{ asset: 'knight', at: [39, 57], scale: 1, tag: 'player', order: 0 }] }))
  }
  stand(sentDoodleRoom)
  const made = createRoom(game, sentDoodleRoom, 'other_room', [32, 16], '다른 방')
  expect(made).toMatchObject({ ok: true })
  stand('other_room')
  const installed = sha256File(fixture.installedMap)

  await openSentDoodleRoom()
  await expect(roomButton('새 주인공으로 바꾸기')).toHaveCount(0)
  const hero = room().locator('.room-actor-body')
  const pickHero = async () => {
    const [box, stage] = [await hero.boundingBox(), await roomCanvas().boundingBox()]
    await roomCanvas().click({ position: { x: box!.x + box!.width / 2 - stage!.x, y: box!.y + box!.height / 2 - stage!.y } })
  }
  await pickHero()
  await openDetail()
  const picked = room().getByRole('region', { name: '고른 것', exact: true })
  const choices = picked.getByRole('group', { name: '주인공', exact: true })
  await expect(choices.getByRole('button', { name: '옛 기사' })).toHaveAttribute('aria-pressed', 'true')
  await expect(picked.getByRole('button', { name: '모든 방' })).toHaveAttribute('aria-pressed', 'true')
  await pickFrom(choices, { label: '새 기사' })
  await expect.poll(() => heroes(sentDoodleRoom)).toEqual(['yard_keeper'])
  expect(heroes('other_room')).toEqual(['yard_keeper'])
  expect(settings()).toEqual({ knight: { hp: 12, speed: 100 }, yard_keeper: { hp: 12, speed: 100 } })
  await expect(room().getByRole('status').filter({ hasText: '다른 방 1개도 함께 바꿨습니다.' })).toBeVisible()
  await expect(choices.getByRole('button', { name: '새 기사' })).toHaveAttribute('aria-pressed', 'true')

  await roomButton('되돌리기').click()
  await expect.poll(() => heroes(sentDoodleRoom)).toEqual(['knight'])
  expect(heroes('other_room')).toEqual(['knight'])
  expect(settings()).toEqual({ knight: { hp: 12, speed: 100 } })
  await roomButton('다시 하기').click()
  await expect.poll(() => heroes(sentDoodleRoom)).toEqual(['yard_keeper'])
  expect(heroes('other_room')).toEqual(['yard_keeper'])
  expect(settings().yard_keeper).toEqual({ hp: 12, speed: 100 })
  await roomButton('되돌리기').click()
  await expect.poll(() => heroes(sentDoodleRoom)).toEqual(['knight'])

  await pickHero()
  await openDetail()
  await picked.getByRole('button', { name: '이 방만' }).click()
  await pickFrom(choices, { label: '새 기사' })
  await expect.poll(() => heroes(sentDoodleRoom)).toEqual(['yard_keeper'])
  expect(heroes('other_room')).toEqual(['knight'])
  expect(sha256File(fixture.installedMap)).toBe(installed)
})

test('quarter room marks a blocked entrance on a color-block floor and opens only its inner cell', async () => {
  const fixture = createRoomWithSentDoodle(game, 'quarter')
  const edited = readPlacement(game, sentDoodleRoom)
  const blocked = [[0, 2], [0, 4], [1, 2], [1, 3], [1, 4]]
    .map(([x, y]) => ({ x, y, pass: 'block' as const }))
  const placement = writeMapOutput({ ...edited, exits: [{ id: 'west', cell: [0, 3] }], passEdits: blocked }, {})
  writeFileSync(fixture.workFile, JSON.stringify(placement))
  const installed = sha256File(fixture.installedMap)
  await openSentDoodleRoom()
  const marks = room().locator('.room-blocked-entry-mark')
  const callout = room().locator('.room-blocked-entry')
  await expect(room().getByText('바닥 전체 · 색 블록', { exact: true }).first()).toBeVisible()
  await expect(roomButton('층으로 겹쳐 그리기')).toHaveCount(0)
  await expect(callout).toContainText('안쪽 칸 (1, 3)')
  await expect(marks).toHaveCount(2)
  const shots = process.env.WB_W2_SHOTS
  if (shots) await page.screenshot({ path: join(shots, 'g2-blocked-entrance.png'), animations: 'disabled' })
  await callout.getByRole('button', { name: '안쪽 칸 보기', exact: true }).click()
  await expect(marks).toHaveCount(2)
  await callout.getByRole('button', { name: '안쪽 한 칸 열기', exact: true }).click()
  await expect(marks).toHaveCount(0)
  const pass = () => readPlacement(game, sentDoodleRoom).pass
  const opened = placement.pass.map((row, y) => y === 3 ? row.slice(0, 1) + '.' + row.slice(2) : row)
  await expect.poll(pass).toEqual(opened)
  if (shots) await page.screenshot({ path: join(shots, 'g2-open-entrance.png'), animations: 'disabled' })
  await roomButton('되돌리기').click()
  await expect.poll(pass).toEqual(placement.pass)
  await expect(marks).toHaveCount(2)
  expect(sha256File(fixture.installedMap)).toBe(installed)
})

for (const obstacle of ['wall', 'height'] as const) {
  test(`quarter room marks an entrance whose inner cell is blocked by ${obstacle}`, async () => {
    const fixture = createRoomWithSentDoodle(game, 'quarter')
    const edited = readPlacement(game, sentDoodleRoom)
    const blocked = [[0, 2], [0, 4], [1, 2], [1, 4]]
      .map(([x, y]) => ({ x, y, pass: 'block' as const }))
    const passEdits = obstacle === 'height'
      ? blocked.map(edit => edit.x === 0 && edit.y === 2 ? { ...edit, pass: 'walk' as const } : edit)
      : blocked
    const base = { ...edited, exits: [{ id: 'west', cell: [0, 3] as Point }], passEdits }
    const walls = base.walls.map((row, y) => row.map((wall, x) => x === 1 && y === 3 ? 'gray_wall' : wall))
    const wallPieces = base.wallPieces.map((row, y) => row.map((piece, x) => x === 1 && y === 3 ? 0 : piece))
    const heights = base.terrain.map((row, y) => row.map((_, x) => x === 1 && y === 3 ? '1' : '0').join(''))
    const placement = writeMapOutput(obstacle === 'wall'
      ? { ...base, walls, wallPieces, wallSets: [{ name: 'gray_wall', height: 32, lowHeight: 8 }] }
      : { ...base, version: 3, heights, stairs: [], heightStep: base.tileSize / 2, heightFaces: 'gray_wall' }, {})
    writeFileSync(fixture.workFile, JSON.stringify(placement))
    if (obstacle === 'height') writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [2, 3] }))
    await openSentDoodleRoom()
    const callout = room().locator('.room-blocked-entry')
    const marks = room().locator('.room-blocked-entry-mark')
    await expect(callout).toContainText('안쪽 칸 (1, 3)')
    if (obstacle === 'height') {
      await expect(callout).toContainText('높이를 맞추거나 계단을 놓으세요')
      await expect(roomButton('판으로 저장')).toBeDisabled()
      await expect(roomButton('Godot에서 해 보기')).toBeDisabled()
      await expect(republish()).toBeDisabled()
      await expect(room().getByText('작업 파일 저장됨', { exact: true })).toBeVisible()
    }
    await expect(marks).toHaveCount(2)
    await callout.getByRole('button', { name: '안쪽 칸 보기', exact: true }).click()
    if (obstacle === 'height') await expect(roomButton('높이')).toHaveAttribute('aria-pressed', 'true')
    await expect(marks).toHaveCount(2)
    await expect(callout.getByRole('button', { name: '안쪽 한 칸 열기', exact: true })).toHaveCount(0)
    expect(readPlacement(game, sentDoodleRoom).pass).toEqual(placement.pass)
  })
}

test('counts side-view props separately from pictures in the room republish dialog', async () => {
  createRoomWithSentDoodle(game, 'side')
  await openSentDoodleRoom()
  await pickAsset('extra_rock')
  await sentDoodleCell(4, 4)
  await sentDoodleCell(7, 4)
  await expect.poll(() => readPlacement(game, sentDoodleRoom).props).toHaveLength(2)

  await republish().click()
  await expect(dialogRow(republishDialog(), '들어가는 것')).toContainText('소품 2개')
  await expect(dialogRow(republishDialog(), '들어가는 것')).toContainText('그림 0장')
})

test('sent room doodle applies only the selected top-down blocks, then undoes and redoes the group', async () => {
  const fixture = createRoomWithSentDoodle(game, 'top-down')
  const initial = sha256File(fixture.installedMap)
  await openSentDoodleRoom()
  await openLayers()
  const opacity = layerDock().getByRole('slider', { name: '통행 기호와 닫힌 경계 불투명도' })
  if (await passLayer().getAttribute('aria-pressed') === 'false') await passLayer().click()
  await opacity.press('Home')
  await expect(opacity).toHaveValue('0')
  await passLayer().click()
  await closeLayers()

  await toggleDoodle()
  const panel = room().getByRole('region', { name: '보낸 방 배치 낙서' })
  await expect(panel.getByRole('button', { name: '통행 초안 적용 · 2칸' })).toBeVisible()
  await sentDoodleCell(30, 15)
  await panel.getByRole('checkbox', { name: '통행 초안에 포함' }).uncheck()
  await expect(room().locator('.room-doodle-overlay path.excluded')).toBeVisible()
  await panel.getByRole('button', { name: '통행 초안 적용 · 1칸' }).click()

  const edits = () => readPlacement(game, sentDoodleRoom).passEdits
  const applied = [{ x: 1, y: 0, pass: 'block' }]
  await expect.poll(edits).toEqual(applied)
  await openLayers()
  await expect(passLayer()).toHaveAttribute('aria-pressed', 'true')
  await closeLayers()
  await expect(room().locator('.room-doodle-overlay path.applied')).toBeVisible()
  await expect(room().getByText('주인공 시작과 출입구 없음', { exact: false })).toBeVisible()
  await expect(room().getByRole('button', { name: '통행 확인', exact: true })).toBeVisible()
  await expect(room().getByRole('status').filter({ hasText: '통행 초안 1칸 적용' })).toBeVisible()
  await expect(roomButton('최신 방 다시 읽기')).toHaveCount(0)
  expect(sha256File(fixture.installedMap)).toBe(initial)

  await room().getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect.poll(edits).toEqual([])
  expect(readPlacement(game, sentDoodleRoom).doodleApplied).toBeUndefined()
  await room().getByRole('button', { name: '다시 하기', exact: true }).click()
  await expect.poll(edits).toEqual(applied)
  await expect(room().locator('.room-doodle-overlay path.applied')).toBeVisible()
  await room().getByRole('button', { name: '통행 확인', exact: true }).click()
  await expect.poll(() => readPlacement(game, sentDoodleRoom).passCheck).toBeUndefined()
  // Repainting the same pass value should keep the value and retire the old attribution.
  await room().getByRole('button', { name: '막힘', exact: true }).click()
  await sentDoodleCell(1, 0)
  await expect.poll(() => readPlacement(game, sentDoodleRoom).doodleApplied?.pass).toEqual([])
  await room().getByRole('button', { name: '되돌리기', exact: true }).click()
  await expect.poll(() => readPlacement(game, sentDoodleRoom).doodleApplied?.pass).toEqual([{ x: 1, y: 0 }])
  expect(edits()).toEqual(applied)

  await openSentDoodleRoom()
  await toggleDoodle()
  const reopened = room().getByRole('region', { name: '보낸 방 배치 낙서' })
  await expect(reopened).toContainText('가져온 낙서 1판')
  await expect(reopened).toContainText('낙서에서 적용함 1칸')
  await toggleDoodle()
  await room().getByRole('button', { name: '통행', exact: true }).click()
  await room().getByRole('button', { name: '막힘', exact: true }).click()
  await sentDoodleCell(2, 0)
  await expect.poll(edits).toContainEqual({ x: 2, y: 0, pass: 'block' })
  await republish().click()
  await expect(dialogRow(republishDialog(), '들어가는 것')).toContainText('낙서로 막은 통행 1칸')
  await expect(dialogRow(republishDialog(), '들어가는 것')).toContainText('벽 0칸')
  await republishDialog().getByRole('button', { name: '취소', exact: true }).click()
  expect(sha256File(fixture.installedMap)).toBe(initial)
})

test('sent room doodle hands a side-view hole and an entrance to their own tools', async () => {
  const fixture = createRoomWithSentDoodle(game, 'side')
  const before = sha256File(fixture.workFile)
  await openSentDoodleRoom()
  const toggle = { click: () => toggleDoodle() }
  await toggle.click()
  await sentDoodleCell(30, 15)
  await room().getByRole('button', { name: '통행 도구에서 확인' }).click()
  await expect(room().getByText('낙서 구멍', { exact: false })).toBeVisible()
  await expect(room().locator('.room-doodle-overlay rect.selected')).toBeVisible()
  await expect(room().getByText('주인공 시작과 출입구 없음', { exact: false })).toHaveCount(0)
  expect(sha256File(fixture.workFile)).toBe(before)

  await toggle.click()
  await sentDoodleCell(31, 0)
  await room().getByRole('button', { name: '이 칸에 출입구 준비' }).click()
  await expect(room().getByText('· 이름 확인', { exact: false })).toBeVisible()
  await sentDoodleCell(25, 5)
  expect(sha256File(fixture.workFile)).toBe(before)
  await setField('출입구 이름', 'east')
  await room().getByRole('button', { name: '출입구 놓기', exact: true }).click()
  await expect.poll(() => readPlacement(game, sentDoodleRoom).exits).toEqual([{ id: 'east', cell: [31, 0], tall: true }])
  await expect.poll(() => readPlacement(game, sentDoodleRoom).doodleApplied?.exits).toEqual([{ id: 'east', cell: [31, 0] }])
  await setField('출입구 이름', 'north_east')
  await expect.poll(() => readPlacement(game, sentDoodleRoom).doodleApplied?.exits).toEqual([{ id: 'north_east', cell: [31, 0] }])
  await room().getByRole('button', { name: '출입구 옮기기', exact: true }).click()
  await sentDoodleCell(25, 5)
  await expect.poll(() => readPlacement(game, sentDoodleRoom).doodleApplied?.exits).toEqual([])
  expect(readPlacement(game, sentDoodleRoom).exits).toEqual([{ id: 'north_east', cell: [25, 5], tall: true }])
})

test('review: undoing a walk brush restores the sent doodle block and keeps saving', async () => {
  createRoomWithSentDoodle(game, 'top-down')
  await openSentDoodleRoom()
  await toggleDoodle()
  await roomButton('통행 초안 적용 · 2칸').click()
  const saved = () => readPlacement(game, sentDoodleRoom)
  const wall = { x: 1, y: 0 }, hole = { x: 30, y: 15 }
  await expect.poll(() => saved().doodleApplied?.pass).toEqual([wall, hole])

  await tools().getByRole('button', { name: '다닐 수 있음', exact: true }).click()
  await sentDoodleCell(wall.x, wall.y)
  await expect.poll(() => saved().pass[0][1]).toBe('.')
  expect(saved().doodleApplied?.pass).toEqual([hole])

  await roomButton('되돌리기').click()
  await expect.poll(() => saved().pass[0][1]).toBe('#')
  expect(saved().doodleApplied?.pass).toEqual([wall, hole])
  await roomButton('다시 하기').click()
  await expect.poll(() => saved().pass[0][1]).toBe('.')
  expect(saved().doodleApplied?.pass).toEqual([hole])
  await roomButton('되돌리기').click()
  await sentDoodleCell(hole.x, hole.y)
  await expect.poll(() => [saved().pass[0][1], saved().pass[15][30]]).toEqual(['#', '.'])
  expect(saved().doodleApplied?.pass).toEqual([wall])
})

test('review: undoing a resize keeps matching confirmed doodle pass', async () => {
  createRoomWithSentDoodle(game, 'top-down')
  await openSentDoodleRoom()
  await toggleDoodle()
  await roomButton('통행 초안 적용 · 2칸').click()
  await roomButton('통행 확인').click()
  const saved = () => readPlacement(game, sentDoodleRoom)
  await expect.poll(() => ({ check: saved().passCheck, wall: saved().pass[0][1] })).toEqual({ check: undefined, wall: '#' })
  const confirmed = saved()

  await clickMore('방 크기 바꾸기')
  const resize = room().getByRole('dialog', { name: '방 크기 바꾸기' })
  await typeNumber(resize, '가로 칸 수', 34)
  await pickFrom(resize.getByLabel('크기를 바꾸는 방식'), 'edge')
  await pickFrom(resize.getByLabel('기준점'), { label: '위' })
  await resize.getByRole('button', { name: '크기 바꾸기', exact: true }).click()
  await expect.poll(() => saved().size).toEqual([34, 16])
  expect(saved().pass[0][2]).toBe('#')
  await expect(roomButton('통행 확인')).toBeVisible()

  await roomButton('되돌리기').click()
  await expect.poll(() => saved().size).toEqual([32, 16])
  expect(saved().pass).toEqual(confirmed.pass)
  expect(saved().doodleApplied).toEqual(confirmed.doodleApplied)
  expect(saved().passCheck).toBeUndefined()
  await expect(roomButton('통행 확인')).toBeHidden()
})

test('review: the top-down unreachable layer can be hidden and dimmed', async () => {
  createRoomWithSentDoodle(game, 'top-down')
  await openSentDoodleRoom()
  await openLayers()
  const hatch = layerButton('갈 수 없는 칸')
  const opacity = layerDock().getByRole('slider', { name: '갈 수 없는 칸 불투명도' })
  await expect(hatch).toHaveAttribute('aria-pressed', 'true')
  await opacity.press('Home')
  await expect(opacity).toHaveValue('0')
  await hatch.click()
  await expect(hatch).toHaveAttribute('aria-pressed', 'false')
  await expect(opacity).toBeDisabled()
})

async function cell(setting: Pick<MapSettings, 'size' | 'tileSize' | 'view'>, point: Point): Promise<Point> {
  const box = await room().getByLabel('방 칸 편집').boundingBox()
  if (!box) throw new Error('The room canvas is missing')
  const [left, top] = mapCellPosition(setting, ...point)
  return [box.x + left + setting.tileSize / 2, box.y + top + mapTileHeight(setting) / 2]
}

async function placementDragPoint(setting: MapSettings, point: Point): Promise<Point> {
  const board = await appBoard().boundingBox()
  if (!board) throw new Error('The room board is missing')
  const [left, top] = mapCellPosition(setting, ...point)
  return [board.x + left + setting.tileSize / 2, board.y + top + mapTileHeight(setting) / 2]
}

async function dragPlacement(setting: MapSettings, from: Point, to: Point) {
  const [x, y] = await placementDragPoint(setting, from)
  const [endX, endY] = await placementDragPoint(setting, to)
  await page.mouse.move(x, y - 4)
  await page.mouse.down()
  await page.mouse.move(endX, endY - 4, { steps: 6 })
  await page.mouse.up()
}

/** The foot X/Y fields sit under 「px로 맞추기」 in 「고른 것」, closed until asked for. */
async function openFine() {
  await openDetail()
  const fine = picked().locator('details.room-picked-fine')
  if (await fine.count() && await fine.getAttribute('open') === null) await fine.locator('summary').click()
}

async function setField(name: string, value: string | number) {
  if (name.startsWith('발밑')) {
    await openFine()
    return setValue(name, Number(value))
  }
  if (name === '출입구 이름') await openPickedDetail(room())
  const input = room().getByLabel(name, { exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}

test('opens a version 4 room in read-only mode without rewriting the game map', async () => {
  const mapPath = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const map = { ...JSON.parse(readFileSync(mapPath, 'utf8')), version: 4, heights: [[1]] }
  const bytes = Buffer.from(JSON.stringify(map, null, 4) + '\n')
  writeFileSync(mapPath, bytes)

  await card('registered', legacyRoom).click()
  await openRoomTab()
  await expect(room().getByRole('status')).toContainText('지원하지 않는 맵 형식(4판)')
  await expect(room().getByRole('status')).toContainText('이 Workbench가 읽을 수 있는 형식보다 새롭습니다.')
  await expect(room().getByRole('status')).toContainText('이 방 형식을 지원하는 최신 Workbench로 업데이트한 뒤 방을 다시 여세요.')
  await expect(room().getByRole('img', { name: '저장된 방 미리보기' })).toBeVisible()
  await expect(roomCanvas()).toHaveCount(0)
  await expect(republish()).toHaveCount(0)
  const saved = await page.evaluate(({ name, session, map }) => window.wb.makerRoomSave('room', name, session, '', map, false),
    { name: legacyRoom, session: randomUUID(), map: map as RoomPlacement })
  expect(saved).toMatchObject({ ok: false, message: expect.stringContaining('지원하지 않는 맵 형식(4판)'), draft: '' })
  expect(readFileSync(mapPath)).toEqual(bytes)
  expect(existsSync(placementPath(game, legacyRoom))).toBe(false)
})

test('reports a failed room compatibility check and retries it', async () => {
  await openLegacy()
  await app!.evaluate(({ ipcMain }, channel) => {
    let attempts = 0
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => {
      if (++attempts === 1) throw new Error('compatibility unavailable')
      return { maps: [] }
    })
  }, IPC.makerMapCompatibility)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const alert = room().getByRole('alert').filter({ hasText: '방 호환성 읽기 실패' })
  await expect(alert).toContainText('compatibility unavailable')
  await room().getByRole('button', { name: '호환성 다시 확인' }).click()
  await expect(alert).toHaveCount(0)
})

test('compares a placed character with the game height and shows its saved scale', async ({}, testInfo) => {
  const make = join(game, 'art/make')
  mkdirSync(make, { recursive: true })
  writeFileSync(join(make, '_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: 16, characterHeightRatio: 2 }))
  await openLegacy()
  await pickAsset('knight')
  await page.mouse.click(...await cell(oldSettings, [7, 5]))
  await expect.poll(() => readPlacement(game, legacyRoom).actors[0]?.scale).toBe(1)

  // The single height guide shows only while placing or dragging; 「크기 보기」 shows every placed character's height.
  const guide = () => room().locator('.room-height-guide')
  const meta = () => room().locator('.screen-head-meta')
  const warning = () => room().locator('.room-hints').getByRole('status').filter({ hasText: /기준 키의 1.5배 넘음/ })
  await expect(meta()).toContainText('캐릭터 기준 키 32px')
  // Still in hand, for the next one, until Esc.
  await expect(guide()).toHaveCount(1)
  await roomCanvas().press('Escape')
  await expect(guide()).toHaveCount(0)
  await expect(warning()).toHaveText('knight · 52px · 기준 키의 1.5배 넘음')
  await openDetail()
  await expect(pickedRow('크기')).toHaveText('키 52px 기준의 1.63배')
  const sizeView = room().getByRole('button', { name: /^크기 보기 (켬|끔)$/ })
  await openView()
  await sizeView.click()
  await expect(sizeView).toHaveAttribute('aria-pressed', 'true')
  const size = room().locator('.room-size-mark')
  await expect(size.locator('.room-size-label')).toHaveText('키 52px · 기준의 1.63배')
  await expect(size.locator('.room-size-reference')).toHaveText('기준 32px')
  await expect(size).toHaveCSS('height', '52px')
  await page.screenshot({ path: testInfo.outputPath('placed-character.png') })
  await openView()
  await sizeView.click()
  await expect(size).toBeHidden()
  await openDetail()
  await expect(pickedRow('배치 배율')).toContainText('1배')

  await room().getByRole('button', { name: '지형', exact: true }).click()
  await expect(guide()).toHaveCount(0)
  await expect(warning()).toHaveCount(0)
  await room().getByRole('button', { name: '놓기', exact: true }).click()
  await pickAsset('knight')
  await expect(room().getByRole('spinbutton', { name: '놓을 배율' })).toHaveCount(0)
  await roomCanvas().press('ArrowDown')
  await expect(guide()).toHaveCSS('height', '32px')
  await expect(guide()).toHaveText('기준 키 32px')
  const first = await guide().boundingBox()
  expect(first).not.toBeNull()
  await roomCanvas().press('ArrowRight')
  await expect.poll(async () => (await guide().boundingBox())?.x).not.toBe(first?.x)
  await roomCanvas().press('Enter')
  await expect.poll(() => readPlacement(game, legacyRoom).actors[1]?.scale).toBe(1)
  await expect(warning()).toContainText('knight · 52px')

  rmSync(join(make, '_game.json'))
  const saved = readPlacement(game, legacyRoom)
  saved.actors[0].scale = 1.25
  writeFileSync(placementPath(game, legacyRoom), JSON.stringify(saved))
  await restart()
  await expect(roomCanvas()).toBeVisible()
  await openList()
  await room().getByRole('button', { name: 'knight · 칸 (7, 5)', exact: true }).click()
  await openDetail()
  await expect(pickedRow('배치 배율')).toContainText('1.25배')
  expect(readPlacement(game, legacyRoom).actors[0].scale).toBe(1.25)
  await expect(meta()).toContainText('캐릭터 기준 키 64px')
  await expect(warning()).toHaveCount(0)
  await pickAsset('knight')
  await roomCanvas().press('ArrowDown')
  await expect(guide()).toHaveCSS('height', '64px')
  await expect(guide()).toHaveText('기준 키 64px')
})

for (const role of ['enemy', 'boss'] as const) {
  test(`W138: shows the height of a tall ${role} without advising to shrink it`, async ({}, testInfo) => {
    const make = join(game, 'art/make')
    mkdirSync(make, { recursive: true })
    writeFileSync(join(make, '_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: 16, characterHeightRatio: 2 }))
    const manifest = join(registeredRoomPath(game, 'knight'), 'asset.json')
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), role }))
    await restart()
    await openLegacy()
    await pickAsset('knight')
    await page.mouse.click(...await cell(oldSettings, [7, 5]))
    await roomCanvas().press('Escape')
    await openDetail()
    await expect(pickedRow('크기')).toHaveText('키 52px 기준의 1.63배')
    await expect(room().getByText(/기준 키의 1.5배 넘음/)).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath(`tall-${role}.png`) })
  })
}

test('keeps nearby character labels apart when selecting characters and toggling views', async () => {
  await openLegacy()
  for (const point of [[7, 5], [8, 5]] as const) {
    await pickAsset('knight')
    await page.mouse.click(...await cell(oldSettings, [...point]))
  }
  await roomCanvas().press('Escape')
  await roomButton('이름표 끔').click()
  const names = room().locator('.room-name-tag[data-actor-label]')
  const sizes = room().locator('.room-size-label')
  const allLabels = room().locator('[data-actor-label]')
  const positions = () => allLabels.evaluateAll(labels => labels.map(label => {
    const { left, top, right, bottom } = label.getBoundingClientRect()
    return { left, top, right, bottom }
  }))
  await expect(names).toHaveCount(2)
  await expect(names.last()).toBeVisible()
  const original = await positions()

  const sizeView = room().getByRole('button', { name: /^크기 보기 (켬|끔)$/ })
  await openView()
  await sizeView.click()
  await expect(sizes.last()).toBeVisible()
  expect(await positions()).toEqual(original)
  expect(original).toHaveLength(6)
  for (const [i, rect] of original.entries()) {
    for (const other of original.slice(i + 1)) {
      expect(rect.left >= other.right || rect.right <= other.left ||
        rect.top >= other.bottom || rect.bottom <= other.top).toBe(true)
    }
  }

  await room().getByRole('button', { name: 'knight · 칸 (7, 5)', exact: true }).click()
  expect(await positions()).toEqual(original)
  const nameView = room().getByRole('button', { name: /^이름표 (켬|끔)$/ })
  await nameView.click()
  await expect(names.last()).toBeHidden()
  expect(await positions()).toEqual(original)
  await nameView.click()
  await openView()
  await sizeView.click()
  await expect(sizes.last()).toBeHidden()
  expect(await positions()).toEqual(original)
})

test('offers a wall set awaiting approval in a quarter-view map request', async ({}, testInfo) => {
  copyWallRoom(appDir, game)
  const make = join(game, 'art', 'make')
  const wall = join(make, 'hall_wall')
  cpSync(registeredRoomPath(game, 'gray_wall'), wall, { recursive: true })
  writeFileSync(join(wall, 'spec.json'), JSON.stringify({ kind: 'wall', criteria: { description: '서고 벽 세트' } }))
  writeFileSync(join(wall, 'status.json'), JSON.stringify({ steps: { '05-wall': { state: 'needs_review' } } }))
  writeFileSync(join(make, '_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: 32 }))
  await restart()
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true }).click()
  await newMapRoom(page)
  await page.getByLabel('방 이름', { exact: true }).fill('서고 입구')
  await page.getByLabel('어떤 방인가요?').fill('책장이 늘어선 서고')
  await typeNumber(page.locator('.room-list-panel'), '가로 칸 수', 16)
  await typeNumber(page.locator('.room-list-panel'), '세로 칸 수', 12)
  await page.getByRole('button', { name: '자세히 정하기', exact: true }).click()
  const form = page.getByRole('main', { name: '새 방 만들기' })
  await expect(form.getByLabel('보이는 이름')).toHaveValue('서고 입구')
  await expect(form.getByLabel('설명', { exact: true })).toHaveValue('책장이 늘어선 서고')
  await form.getByRole('button', { name: '세부 설정', exact: true }).click()
  await expect(form.getByRole('button', { name: '가로와 세로 16×12칸' })).toBeVisible()
  const walls = form.getByRole('group', { name: '쓸 벽 세트' })
  const choice = walls.getByRole('checkbox', { name: 'hall_wall', exact: true })
  await expect(walls.getByText('확정 전', { exact: true })).toBeVisible()
  await choice.check()
  await expect(choice).toBeChecked()
  await expect(form.getByText(/배치 초안을 확정하려면 먼저 재료를 확정하세요/)).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('pending-map-material.png') })
})

test('할 일 opens a saved room request that is waiting for manual execution', async () => {
  setGamePalette(game)
  await restart()
  const nav = page.getByRole('navigation', { name: '주 메뉴' })
  await nav.getByRole('button', { name: '방', exact: true }).click()
  await newMapRoom(page)
  await page.getByLabel('방 이름', { exact: true }).fill('기다리는 방')
  await page.getByLabel('어떤 방인가요?').fill('책장이 늘어선 서고')
  await page.getByRole('button', { name: '방 콘셉트 요청하기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '기다리는 방', exact: true })).toBeVisible()
  await nav.getByRole('button', { name: /^할 일/ }).click()
  const waiting = page.getByRole('region', { name: '실행을 기다리는 제작 작업' })
  await expect(page.getByRole('button', { name: 'aixel에서 가져오기', exact: true })).toBeVisible()
  await waiting.getByRole('button', { name: '기다리는 방 제작 열기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '기다리는 방', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '실행', exact: true })).toBeVisible()
})

test('makes three walled rooms in a copy of a registered game and lists the rooms that use a changed wall set', async ({}, testInfo) => {
  test.setTimeout(90_000)
  copyRegistrationSnapshot('quarter', game, ['assets/characters', 'palettes', '.workbench/settings.json', 'project.godot'])
  const v4 = 'hall_wall'
  const wallDir = registeredRoomPath(game, v4)
  mkdirSync(wallDir)
  for (const file of ['wall.json', 'walls.png', 'walls-low.png']) {
    cpSync(join(appDir, '../docs/design/app-update/notes/W5-B8-exp/v4-wall', file), join(wallDir, file))
  }
  writeFileSync(join(wallDir, 'asset.json'), JSON.stringify({ version: 1, kind: 'wall', displayName: '서고 벽',
    motions: { walls: { frameWidth: 32, frameHeight: 64, frameCount: 6 } } }))
  const original = join(registeredRoomPath(game, 'hall_room'), 'map.json')
  const userFile = join(registeredRoomPath(game, 'hall_room'), 'room-notes.txt')
  const originalBytes = readFileSync(original)
  writeFileSync(userFile, 'User notes')
  const quarter = { ...wallSettings, size: [16, 12] as Point }
  await restart()
  const openSource = async () => {
    await list()
    await card('registered', 'hall_room').click()
    await openRoomTab()
    await expect(roomCanvas()).toBeVisible()
  }
  await openSource()
  await roomButton('벽').click()
  await pickFrom(choose('벽 세트'), v4)
  await roomButton('방 둘레에 벽 두르기').click()
  await expect.poll(() => readPlacement(game, 'hall_room').walls[11][15]).toBe(`${v4}:low`)

  const sourceMap: MapOutput = JSON.parse(originalBytes.toString('utf8'))
  const [upper, lower] = sourceMap.terrains.map(({ id }) => id)
  const names = ['hall_north', 'hall_east', 'hall_south']
  for (const [index, name] of names.entries()) {
    if (index > 0) await openSource()
    await copyRoom()
    const form = page.getByRole('form', { name: '이 방으로 새 방' })
    await form.getByLabel('화면 이름').fill(name)
    await expect(form.getByLabel('화면 이름')).toHaveValue(name)
    await fillRoomFile(form, name)
    await expect(form.getByLabel('파일 이름')).toHaveValue(name)
    if (index === 0) {
      await form.getByRole('checkbox', { name: '둘레 벽도 이어받기' }).check()
      await page.screenshot({ path: testInfo.outputPath('copy-perimeter.png') })
    }
    await form.getByRole('button', { name: '새 방 만들기' }).click()
    await expect(room().getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(roomCanvas()).toBeVisible()
    await expect.poll(() => readPlacement(game, name).walls[11][15]).toBe(index === 0 ? `${v4}:low` : null)
    await roomButton('벽').click()
    await expect(choose('벽 세트')).toHaveAttribute('data-value', v4)
    if (index > 0) await roomButton('방 둘레에 벽 두르기').click()
    await openTerrain()
    await pickFrom(choose('타일셋'), 'hall_tiles')
    await pickFrom(choose('위 지형'), upper)
    await pickFrom(choose('아래 지형'), lower)
    await roomButton('연결').click()
    await roomButton('출입구').click()
    // W60e: a new exit is placed first and its frame is chosen in 「고른 것」.
    await page.mouse.click(...await cell(quarter, [3 + index, 0]))
    await openPickedDetail(room())
    await pickFrom(choose('닫힌 문틀'), 'crate_stack')
    await roomButton('놓기').click()
    await pickAsset('나무 상자')
    await page.mouse.click(...await cell(quarter, [4, 3]))
    await pickAsset('탐험가')
    await page.mouse.click(...await cell(quarter, [5, 4]))
    await setRole('주인공 시작')
    await roomButton('통행 확인').click()
    await expect(publish()).toBeEnabled()
    await publish().click()
    await expect(dialogRow(publishDialog(), '들어가는 것')).toContainText('캐릭터 1(주인공 시작 1)')
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
    await confirmPublish().click()
    await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
    const map: MapOutput = JSON.parse(readFileSync(join(registeredRoomPath(game, name), 'map.json'), 'utf8'))
    expect(map).toMatchObject({
      version: 2, wallSets: [{ name: v4 }], exits: [{ cell: [3 + index, 0], frame: 'crate_stack' }],
      props: [{ name: 'crate_stack', x: 4, y: 3 }], actors: [{ asset: 'hall_hero', tag: 'player' }]
    })
    if (map.version !== 2) throw new Error('expected a published room with walls')
    expect(map.walls[11][15]).toBe(`${v4}:low`)
    expect(map.pass[0][3 + index]).toBe('.')
  }

  expect(readFileSync(original)).toEqual(originalBytes)
  expect(readFileSync(userFile, 'utf8')).toBe('User notes')
  const atlas = join(wallDir, 'walls.png')
  const image = PNG.sync.read(readFileSync(atlas))
  const painted = image.data.findIndex((value, offset) => offset % 4 === 3 && value > 0)
  expect(painted).toBeGreaterThan(0)
  image.data[painted - 3] ^= 1
  writeFileSync(atlas, PNG.sync.write(image))
  await restart()
  await list()
  const changedNotice = '재료가 바뀜 · 서고 벽'
  for (const name of names) await expect(card('make', name)).toContainText(changedNotice)
  await expect(card('registered', 'hall_room')).not.toContainText('재료가 바뀜')
  await page.screenshot({ path: testInfo.outputPath('changed-wall-list.png') })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  const todo = page.getByRole('region', { name: '내가 확인할 것', exact: true })
  for (const name of names) await expect(todo.getByRole('button', { name: new RegExp(name) })).toContainText(changedNotice)
  await page.screenshot({ path: testInfo.outputPath('changed-wall-todo.png') })
  await todo.getByRole('button', { name: new RegExp(names[0]) }).click()
  await expect(page.getByText('재료가 바뀌어 방을 다시 그려야 합니다.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '방 편집에서 다시 넣기', exact: true }).click()
  await expect(room().getByText(changedNotice, { exact: true })).toBeVisible()
  await openList(/^알아 둘 것$/)
  const info = room().getByRole('region', { name: '알아 둘 것' })
  await expect(info.getByText('재료 바뀜 · 다시 넣기 전', { exact: true })).toBeVisible()
  await republish().click()
  await expect(dialogRow(republishDialog(), '게임에서 바뀌는 것')).toContainText('바뀐 재료: 서고 벽(벽 세트)')
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  await expect(room().getByText('게임에 다시 넣었습니다', { exact: true })).toBeVisible()
  await expect(info.getByText('재료 바뀜 · 다시 넣기 전', { exact: true })).toHaveCount(0)
  await expect(godotRow().getByText(/^게임에 \d+판 · 최신$/)).toBeVisible()
  await list()
  await expect(card('registered', names[0])).not.toContainText('재료가 바뀜')
  for (const name of names.slice(1)) await expect(card('make', name)).toContainText(changedNotice)
  // W96 clip review 5: the card's task stays one line and starts with the next step, so a long material list is what gets cut.
  for (const name of names.slice(1)) {
    const task = card('make', name).locator('.ah-task').first()
    await expect(task).toHaveText(/^방 편집에서 게임에 다시 넣으세요 · 재료가 바뀜 · /)
    expect(await task.evaluate(textLines)).toBe(1)
  }
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await expect(todo.getByRole('button', { name: new RegExp(names[0]) })).toHaveCount(0)
  for (const name of names.slice(1)) await expect(todo.getByRole('button', { name: new RegExp(name) })).toBeVisible()
})

test('creates a blank room, previews and saves a stroke, reopens from the maker list, and registers the room', async ({}, testInfo) => {
  const source = join(registeredRoomPath(game, legacyRoom), 'asset.json')
  writeFileSync(source, JSON.stringify({ ...JSON.parse(readFileSync(source, 'utf8')), displayName: '서고 첫 방' }))
  await restart()
  await openLegacy()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
  const original = openRoom(game, legacyRoom).settings.description
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  const description = form.getByLabel('새 방 설명')
  await expect(description).toHaveValue(original)
  await expect(form.getByText(/게임 한 화면/)).toBeVisible()
  await expect(form.getByText(/^문 · /)).toBeVisible()
  await expect(form.getByText(/^목표 · /)).toBeVisible()
  await description.fill('책을 골라 사는 가게')
  await expect(form.getByRole('checkbox', { name: '둘레 벽도 이어받기' })).not.toBeChecked()
  await expect(form.getByRole('button', { name: `가로와 세로 ${oldSettings.size.join('×')}칸` })).toBeVisible()
  await expect(form.getByText('비우면 원래 이름 뒤에 빈 번호')).toBeVisible()
  await expect(form.getByText('이어받음 지형 종류·재료 · 배치 비움(캐릭터·소품·아이템·출입구)')).toBeVisible()
  await expect(form.getByText('새 바닥 · 「draft_cave_stone」 한 가지 지형으로 채움')).toBeVisible()
  await expect(form.getByText(/^자동 파일 이름 draft_cave_arena_2\b/u)).toBeVisible()
  await form.getByLabel('화면 이름').fill('Cellar Copy')
  await expect(form.getByText(/^자동 파일 이름 cellar_copy\b/u)).toBeVisible()
  await form.getByLabel('화면 이름').clear()
  await fillRoomFile(form, '서고 둘째 방')
  const id = form.getByLabel('파일 이름')
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await expect(form.getByRole('alert')).toContainText('영어 소문자로 시작')
  await expect(id).toBeFocused()
  await page.screenshot({ path: testInfo.outputPath('after-form.png') })
  await id.fill(blank)
  await form.getByLabel('화면 이름').fill('서고 둘째 방')
  await typeNumber(form, '가로 칸 수', 8)
  await typeNumber(form, '세로 칸 수', 9)
  await expect(form.getByText(`새 방 ${mapCanvas({ ...oldSettings, size: [8, 9] }).join('×')}px`)).toBeVisible()
  expect(await form.evaluate(el => {
    const dialog = el.closest('dialog')!
    return dialog.scrollHeight <= dialog.clientHeight && dialog.scrollWidth <= dialog.clientWidth
  })).toBe(true)
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await openList()
  expect(openRoom(game, blank).settings.description).toBe('책을 골라 사는 가게')
  expect(openRoom(game, legacyRoom).settings.description).toBe(original)
  await expect(room().getByText('놓은 것 없음')).toBeVisible()
  await expect(publish()).toBeDisabled()
  await expect(room().getByText('통행 확인 전', { exact: true }).first()).toBeVisible()
  await expect(publish()).toHaveAccessibleDescription(/^통행 확인 전/)
  await expect(roomButton('놓기')).toHaveAttribute('aria-pressed', 'true')
  await openLayers()
  await expect(passLayer()).toHaveAttribute('aria-pressed', 'true')
  await closeLayers()
  await expect(roomButton('통행 확인')).toBeEnabled()
  await page.screenshot({ path: testInfo.outputPath('after-pass.png') })
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  const task = page.getByRole('region', { name: '내가 확인할 것', exact: true }).getByRole('button', { name: /서고 둘째 방/ })
  await expect(task).toContainText('아직 게임에 넣지 않음 · 방 편집에서 게임에 넣으세요')
  await task.click()
  await page.getByRole('button', { name: '방 편집기에서 열기', exact: true }).click()
  await expect(room().getByText('통행 확인 전', { exact: true }).first()).toBeVisible()
  await openTerrain()
  await room().getByRole('button', { name: /^새 지형 · / }).first().click()
  await expect.poll(() => readPlacement(game, blank).tilesets[0]?.name).toBe(roomTiles)
  const terrainNames = room().getByRole('region', { name: '칠할 것' }).getByRole('button', { name: / · (위|아래) 지형$/ })
  await expect(terrainNames).toHaveCount(2)
  const added = readPlacement(game, blank)
  const { upper, lower } = added.tilesets[0]
  expect(added.terrains.filter(({ id }) => id === upper || id === lower).map(({ label }) => label)).toEqual([
    expect.stringMatching(/위 지형$/), expect.stringMatching(/아래 지형$/),
  ])
  await roomButton('되돌리기').click()
  await expect.poll(() => readPlacement(game, blank).tilesets).toEqual([])
  await pickFrom(choose('타일셋'), roomTiles)
  await pickFrom(choose('위 지형'), floor)
  await pickFrom(choose('아래 지형'), lava)
  await room().getByRole('button', { name: '연결', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).tilesets).toEqual([{ name: roomTiles, upper: floor, lower: lava }])
  const bounds = await room().getByLabel('방 칸 편집').boundingBox()
  await lavaBrush().click()
  await page.mouse.move(...await cell(settings, [2, 2]))
  await page.mouse.down()
  await expect(room().getByText(/^칸 \(2, 2\) · Dark cooled lava crust/)).toBeVisible()
  await page.mouse.move(...await cell(settings, [4, 2]))
  await page.mouse.up()
  await expect.poll(() => readPlacement(game, blank).terrain[2].slice(2, 5)).toEqual([lava, lava, lava])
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
  await openTerrain()
  await expect(choose('위 지형')).toHaveAttribute('data-value', floor)
  await expect(choose('아래 지형')).toHaveAttribute('data-value', lava)
  await pickFrom(choose('위 지형'), lava)
  await pickFrom(choose('아래 지형'), floor)
  await room().getByRole('button', { name: '연결 저장', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).tilesets).toEqual([{ name: roomTiles, upper: lava, lower: floor }])
  await room().getByRole('button', { name: '연결 해제', exact: true }).click()
  await expect.poll(() => readPlacement(game, blank).tilesets).toEqual([])
  await pickFrom(choose('위 지형'), lava)
  await pickFrom(choose('아래 지형'), floor)
  await room().getByRole('button', { name: '연결', exact: true }).click()
  await roomButton('놓기').click()
  await roomButton('통행 확인').click()
  await expect(publish()).toBeEnabled()
  await pickAsset('knight')
  await page.mouse.click(...await cell(settings, [4, 4]))
  await openList()
  await expect(roomButton('knight · 칸 (4, 4)')).toBeVisible()
  await setRole('주인공 시작')
  await expect(publish()).toBeEnabled()
  await publish().click()
  await expect(publishDialog()).toBeVisible()
  await expect(publishDialog().getByText('출입구 없음')).toHaveClass('room-publish-warning')
  await expect(dialogRow(publishDialog(), '들어가는 것')).toContainText('캐릭터 1(주인공 시작 1)')
  await expect(dialogRow(publishDialog(), '들어가는 것')).toContainText('벽 0칸')
  expect(existsSync(registeredRoomPath(game, blank))).toBe(false)
  await page.screenshot({ path: testInfo.outputPath('before-published.png') })
  await publishDialog().getByRole('button', { name: '취소' }).press('Escape')
  await expect(publishDialog()).toHaveCount(0)
  await expect(publish()).toBeFocused()
  expect(existsSync(registeredRoomPath(game, blank))).toBe(false)
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  await expect(roomButton('knight · 주인공 시작 · 칸 (4, 4)')).toBeVisible()
  await copyRoom()
  await expect(page.getByRole('form', { name: '이 방으로 새 방' }).getByLabel('둘레 벽도 이어받기')).toBeVisible()
  await page.getByRole('dialog', { name: '새 방' }).getByRole('button', { name: '취소' }).click()
  await page.screenshot({ path: testInfo.outputPath('after-published.png') })
  await expect.poll(() => existsSync(join(registeredRoomPath(game, blank), 'map-preview.png'))).toBe(true)
  const exported = JSON.parse(readFileSync(join(registeredRoomPath(game, blank), 'map.json'), 'utf8'))
  expect(exported).toMatchObject({ version: 2, pass: readPlacement(game, blank).pass, terrain: readPlacement(game, blank).terrain })
  expect(existsSync(join(registeredRoomPath(game, blank), 'map-ground.png'))).toBe(true)
  expect(JSON.parse(readFileSync(join(registeredRoomPath(game, blank), 'asset.json'), 'utf8')).displayName).toBe('서고 둘째 방')

  await list()
  await expect(card('registered', blank)).toContainText('서고 둘째 방')
  await page.screenshot({ path: testInfo.outputPath('after-card.png') })
  await card('registered', blank).click()
  await expect(page.getByRole('tab', { name: '그림', exact: true })).toHaveCount(0)
  await openMore()
  await page.getByRole('tab', { name: '그림', exact: true }).click()
  const sheet = page.getByRole('region', { name: '게임에 넣은 에셋', exact: true })
  await expect(sheet.getByRole('img', { name: '배치 초안 전체 그림', exact: true })).toBeVisible()
  await expect(sheet.getByRole('button', { name: /다시 만들기/ })).toHaveCount(0)
  await sheet.getByRole('tab', { name: '방 편집', exact: true }).click()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
  await expect(room().getByRole('button', { name: /다시 만들기/ })).toHaveCount(0)
  await expect(roomButton('이 방으로 새 방')).toBeVisible()
  const gameDir = registeredRoomPath(game, blank)
  const notes = join(gameDir, 'player-notes.txt')
  writeFileSync(notes, 'Player notes')
  const before = readFileSync(join(gameDir, 'map.json'))
  await roomButton('통행').click()
  await page.mouse.click(...await cell(settings, [5, 4]))
  await expect.poll(() => readPlacement(game, blank).pass[4][5]).toBe('#')
  expect(readFileSync(join(gameDir, 'map.json'))).toEqual(before)
  await republish().click()
  const again = republishDialog()
  await expect(dialogRow(again, '들어가는 것')).toContainText('캐릭터 1(주인공 시작 1)')
  await page.screenshot({ path: testInfo.outputPath('before-republished.png') })
  await again.getByRole('button', { name: '확인하고 다시 넣기' }).click()
  await expect(room().getByText('게임에 다시 넣었습니다', { exact: true })).toBeVisible()
  expect(JSON.parse(readFileSync(join(gameDir, 'map.json'), 'utf8')).pass[4][5]).toBe('#')
  expect(readFileSync(notes, 'utf8')).toBe('Player notes')
  await page.screenshot({ path: testInfo.outputPath('after-republished.png') })
})

test('opens the latest layout from a republish conflict', async () => {
  copyWallRoom(appDir, game)
  await restart()
  await openWallRoom()
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await fillRoomFile(form, blank)
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await expect(publish()).toBeEnabled()
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  // The game holds this room now, so there is no 넣기 button until the room changes: paint a cell and save it as 2판.
  await expect(republish()).toHaveCount(0)
  await roomButton('통행').click()
  await wallClick([1, 1])
  await expect.poll(() => readPlacement(game, blank).pass[1][1]).toBe('#')
  await roomButton('판으로 저장').click()
  await expect(republish()).toHaveText('저장한 방 2판을 게임에 넣기')

  const pending = readPlacement(game, blank)
  pending.props.push({ name: 'test_prop', x: 2, y: 2 })
  writeFileSync(placementPath(game, blank), JSON.stringify(pending))
  await republish().click()
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  const result = room().getByRole('region', { name: '등록 미리보기', exact: true })
  await expect(result).toContainText('다른 창이나 파일에서 방이 바뀌었습니다.')
  const reload = result.getByRole('button', { name: '최신 방 다시 읽기', exact: true })
  await expect(reload).toHaveAccessibleDescription('다른 창에서 저장했거나 방 파일을 고친 뒤')
  await reload.click()
  await openList()
  await expect(roomButton('test_prop · 칸 (2, 2)')).toBeVisible()
  await republish().click()
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  await expect(room().getByText('게임에 다시 넣었습니다', { exact: true })).toBeVisible()
  const map = JSON.parse(readFileSync(join(registeredRoomPath(game, blank), 'map.json'), 'utf8'))
  expect(map.props).toContainEqual(expect.objectContaining({ name: 'test_prop', x: 2, y: 2 }))
})

test('highlights only the approval when a room registration needs repair', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'room_needing_repair'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  expect(publishRoom(game, name, openRoom(game, name).revision)).toMatchObject({ ok: true })
  const installedMap = join(registeredRoomPath(game, name), 'map.json')
  rmSync(installedMap)

  await restart()
  await card('make', name).or(card('registered', name)).click()
  const roomTab = page.getByRole('tab', { name: '방 편집', exact: true })
  await expect(roomTab.or(roomCanvas()).first()).toBeVisible()
  if (await roomTab.isVisible()) await roomTab.click()
  const tryButton = roomButton('Godot에서 해 보기')
  const orange = 'rgb(255, 175, 98)'
  await expect(tryButton).toHaveCSS('background-color', orange)
  await republish().click()
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  const preview = room().getByRole('region', { name: '등록 미리보기' })
  const approve = preview.getByRole('button', { name: '누락 파일 복구', exact: true })
  await expect(approve).toHaveCSS('background-color', orange)
  await expect(tryButton).toBeEnabled()
  await expect(tryButton).not.toHaveCSS('background-color', orange, { timeout: 1000 })
  await approve.click()
  await expect.poll(() => existsSync(installedMap)).toBe(true)
  await expect(approve).toHaveCount(0)
  await expect(tryButton).toHaveCSS('background-color', orange)
})

test('keeps or backs up a room map edited in the game before republishing', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'edited_game_room'
  const sourcePath = join(registeredRoomPath(game, wallRoom), 'map.json')
  const source = JSON.parse(readFileSync(sourcePath, 'utf8')) as EditableMap
  source.terrains.push({ id: 'moss', name: '이끼', color: '#537638', pass: 'walk' })
  writeFileSync(sourcePath, JSON.stringify(source))
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  await restart()
  await card('make', name).click()
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()

  const installed = registeredRoomPath(game, name)
  const mapPath = join(installed, 'map.json')
  const external = JSON.parse(readFileSync(mapPath, 'utf8')) as EditableMap
  external.exits.push({ id: 'external_door', cell: [4, 4] })
  const editedBytes = JSON.stringify(external, null, 4) + '\n'
  writeFileSync(mapPath, editedBytes)
  const gameFiles = ['map.json', 'map-ground.png', 'map-preview.png'].map(file => join(installed, file))
  const record = join(game, 'art/make', name, 'registered-v2.json')
  const installedBefore = [...gameFiles, record].map(path => readFileSync(path))
  const mapInode = statSync(mapPath).ino

  await list()
  await card('make', name).or(card('registered', name)).click()
  const roomTab = page.getByRole('tab', { name: '방 편집', exact: true })
  await expect(roomTab.or(roomCanvas()).first()).toBeVisible()
  if (await roomTab.isVisible()) await roomTab.click()
  await openTerrain()
  await roomButton('이끼').click()
  await wallClick([3, 2])
  await expect.poll(() => readPlacement(game, name).terrain[2][3]).toBe('moss')
  await roomButton('통행').click()
  await roomButton('막힘').click()
  await wallClick([2, 2])
  await expect.poll(() => readPlacement(game, name).pass[2][2]).toBe('#')
  const working = readFileSync(placementPath(game, name))
  const preview = room().getByRole('region', { name: '등록 미리보기' })
  await republish().click()
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  await expect(preview).toContainText('map.json')
  const choice = preview.getByRole('combobox', { name: 'map.json', exact: true })
  const approve = preview.getByRole('button', { name: '선택대로 게임에 다시 넣기', exact: true })
  await expect(approve).toBeDisabled()
  expect([...gameFiles, record].map(path => readFileSync(path))).toEqual(installedBefore)
  await choice.selectOption('keep')
  await expect(approve).toHaveCSS('background-color', 'rgb(255, 175, 98)')
  await expect(godotRow().locator('.btn-primary')).toHaveCount(0, { timeout: 1000 })
  await approve.click()
  await expect(preview).toHaveCount(0)
  expect(readFileSync(mapPath, 'utf8')).toBe(editedBytes)
  expect(statSync(mapPath).ino).toBe(mapInode)
  expect(readFileSync(join(installed, 'map-ground.png'))).not.toEqual(installedBefore[1])
  expect(readFileSync(record)).not.toEqual(installedBefore.at(-1))
  expect(readFileSync(placementPath(game, name))).toEqual(working)

  external.exits.push({ id: 'another_door', cell: [5, 5] })
  const editedAgain = JSON.stringify(external) + '\n'
  writeFileSync(mapPath, editedAgain)
  await republish().click()
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  await preview.getByRole('button', { name: '최신 방 다시 읽기' }).click()
  await republish().click()
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  await choice.selectOption('replace')
  await approve.click()
  await expect(room().getByText('게임에 다시 넣었습니다', { exact: true })).toBeVisible()
  const published = JSON.parse(readFileSync(mapPath, 'utf8')) as EditableMap
  expect(published.pass[2][2]).toBe('#')
  expect(published.exits).toEqual([])
  const backups = room().getByRole('region', { name: '게임 원본 보관본' })
  const backup = await backups.locator('code').filter({ hasText: /^\.workbench\// }).innerText()
  expect(readFileSync(join(game, backup), 'utf8')).toBe(editedAgain)
})

test('requires approval for the path of a room picture before deleting it from the game', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'room_with_removed_picture'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  const draft = placementPath(game, name)
  const picture = 'pictures/old-sign.png'
  const bytes = PNG.sync.write(new PNG({ width: 8, height: 8 }))
  mkdirSync(join(draft, '../pictures'), { recursive: true })
  writeFileSync(join(draft, '..', picture), bytes)
  const placement = readPlacement(game, name)
  writeFileSync(draft, JSON.stringify({ ...placement, pictures: [{ id: 'old-sign', file: picture, at: [0, 0], layer: 'front', order: 0 }] }))
  expect(publishRoom(game, name, openRoom(game, name).revision)).toMatchObject({ ok: true })

  writeFileSync(draft, JSON.stringify(placement))
  const installed = registeredRoomPath(game, name)
  const mapPath = join(installed, 'map.json')
  const external = JSON.parse(readFileSync(mapPath, 'utf8')) as EditableMap
  external.exits.push({ id: 'external_door', cell: [4, 4] })
  writeFileSync(mapPath, JSON.stringify({ ...external, pictures: [] }))
  const mapBefore = readFileSync(mapPath)
  await restart()
  await card('make', name).or(card('registered', name)).click()
  const roomTab = page.getByRole('tab', { name: '방 편집', exact: true })
  await expect(roomTab.or(roomCanvas()).first()).toBeVisible()
  if (await roomTab.isVisible()) await roomTab.click()
  await republish().click()
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()

  const preview = room().getByRole('region', { name: '등록 미리보기' })
  await expect(preview).toContainText(picture + ' · 게임 파일 유지 또는 보관 후 삭제')
  const approve = preview.getByRole('button', { name: '선택대로 게임에 다시 넣기', exact: true })
  await preview.getByRole('combobox', { name: 'map.json', exact: true }).selectOption('keep')
  await expect(approve).toBeDisabled()
  expect(readFileSync(join(installed, picture))).toEqual(bytes)
  await preview.getByRole('combobox', { name: picture, exact: true }).selectOption({ label: '게임 파일 보관 후 삭제' })
  await approve.click()
  const backups = room().getByRole('region', { name: '게임 원본 보관본' })
  await expect(backups.getByRole('button', { name: picture + ' 보관본 열기', exact: true })).toBeVisible()
  expect(readFileSync(mapPath)).toEqual(mapBefore)
  expect(existsSync(join(installed, picture))).toBe(false)
  const backup = await backups.locator('code').filter({ hasText: /^\.workbench\// }).innerText()
  expect(readFileSync(join(game, backup))).toEqual(bytes)
})

test('keeps a game map and replaces its finished ground picture from Todo', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'room_for_todo'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  expect(publishRoom(game, name, openRoom(game, name).revision)).toMatchObject({ ok: true })

  const installed = registeredRoomPath(game, name)
  const mapPath = join(installed, 'map.json')
  const groundPath = join(installed, 'map-ground.png')
  const external = JSON.parse(readFileSync(mapPath, 'utf8')) as EditableMap
  external.exits.push({ id: 'external_door', cell: [4, 4] })
  const edited = JSON.stringify(external, null, 4) + '\n'
  writeFileSync(mapPath, edited)
  const inode = statSync(mapPath).ino
  const oldGround = readFileSync(groundPath)
  const image = PNG.sync.read(oldGround)
  image.data[0] ^= 1
  const newGround = PNG.sync.write(image)
  writeFileSync(join(game, 'art/make', name, 'map-ground.png'), newGround)

  await restart()
  // Its name ends in how many things wait, once they are counted.
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: /^할 일/ }).click()
  await page.getByRole('region', { name: '내가 확인할 것', exact: true }).getByRole('button', { name: /제작본이 게임보다 새로움/ }).click()
  const preview = page.getByRole('region', { name: '등록 미리보기' })
  await expect(preview).toContainText('assets/characters/' + name)
  const approve = preview.getByRole('button', { name: '선택대로 게임에 다시 넣기', exact: true })
  await expect(approve).toBeDisabled()
  expect(readFileSync(groundPath)).toEqual(oldGround)
  await preview.getByRole('combobox', { name: 'map.json', exact: true }).selectOption('keep')
  await approve.click()
  await expect.poll(() => readFileSync(groundPath)).toEqual(newGround)
  expect(readFileSync(mapPath, 'utf8')).toBe(edited)
  expect(statSync(mapPath).ino).toBe(inode)
})

test('migrates a room registration without upgrading the working layout until editing', async () => {
  const name = 'hall_room'
  const maker = join(game, 'art/make', name)
  const installed = registeredRoomPath(game, name)
  copyV1RegistrationGame('quarter', game, name,
    [`art/make/${name}`, 'art/make/hall_tiles', 'assets/characters', 'palettes', '.workbench/settings.json'])
  const placement = join(maker, '05-map/placement.json')
  const before = readFileSync(placement)
  expect(JSON.parse(before.toString()).version ?? 1).toBe(1)
  const originals = ['map.json', 'map-preview.png', '05-map/placement.json'].map(path => [join(installed, path), readFileSync(join(installed, path))] as const)

  await restart()
  await card('make', name).click()
  await roomButton('등록 기록 이전만').click()
  await expect(room().getByRole('status')).toContainText('등록 기록 옮김')
  expect(existsSync(join(maker, 'registered-v2.json'))).toBe(true)
  expect(readFileSync(placement)).toEqual(before)
  for (const [path, bytes] of originals) expect(readFileSync(path), path).toEqual(bytes)

  await list()
  await expect(card('registered', name)).toContainText('작업 파일 있음')
  await card('registered', name).click()
  await expect(roomButton('방 편집 열기')).toBeVisible()
  expect(readFileSync(placement)).toEqual(before)

  await restart()
  await list()
  await card('registered', name).click()
  await expect(roomButton('방 편집 열기')).toBeVisible()
  expect(readFileSync(placement)).toEqual(before)

  await roomButton('방 편집 열기').click()
  await expect(roomCanvas()).toBeVisible()
  expect(readPlacement(game, name).version).toBe(2)
  for (const [path, bytes] of originals) expect(readFileSync(path), path).toEqual(bytes)
})

test('keeps the legacy room preview and protects rooms without a registration record', async () => {
  await openLegacy()
  await expect(republish()).toBeDisabled()
  await room().getByRole('button', { name: 'draft_cave_rock · 칸 (1, 1)', exact: true }).click()
  await openList(/^알아 둘 것$/)
  await expect(room().getByRole('img', { name: '등록된 방 그림' })).toBeVisible()
  await dragPlacement(oldSettings, [1, 1], [2, 2])
  await expect.poll(() => readPlacement(game, legacyRoom).props[0]).toMatchObject({ x: 2, y: 2 })
  await expect(room().getByRole('img', { name: '등록된 방 그림' })).toBeVisible()
  expect(readPlacement(game, legacyRoom).passCheck).toBe('needed')

  await restart()
  await list()
  await expect(card('registered', legacyRoom)).toContainText('작업 파일 있음')
  await expect(card('registered', legacyRoom)).not.toContainText(noRecord)
  await expect(card('make', legacyRoom)).toHaveCount(0)
  await openLegacy()
  await expect(room().getByRole('button', { name: 'draft_cave_rock · 칸 (2, 2)', exact: true })).toBeVisible()
  await openList(/^알아 둘 것$/)
  await expect(room().getByRole('img', { name: '등록된 방 그림' })).toBeVisible()
  await expect(republish()).toBeDisabled()
  await openTerrain()
  await room().getByRole('button', { name: '통행 확인', exact: true }).click()
  await expect.poll(() => readPlacement(game, legacyRoom).passCheck).toBeUndefined()

  await restart()
  await list()
  await openLegacy()
  await republish().click()
  await expect(republishDialog()).toContainText('출입구 없음')
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  await expect(room().getByText(noRecord, { exact: true })).toBeVisible()
})

test('keeps edit history and the Godot scene current when publishing the same room layout', async () => {
  copyWallRoom(appDir, game)
  await restart()
  await openWallRoom()
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await fillRoomFile(form, blank)
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await roomButton('벽').click()
  await roomButton('방 둘레에 벽 두르기').click()
  await roomButton('출입구').click()
  await roomCanvas().focus()
  await roomCanvas().press('Enter')
  await roomButton('되돌리기').click()
  await expect(roomButton('다시 하기')).toBeEnabled()
  await tryInGodot(1)
  const opened = '저장한 방 1판 · 장면만 열었음 · 결과 남기기 전'
  await expect(godotRow()).toContainText('게임에 1판 · 최신')
  await expect(godotHeadline()).toHaveText(opened)
  await expect(roomButton('되돌리기')).toBeEnabled()
  await roomButton('다시 하기').click()
  await expect.poll(() => readPlacement(game, blank).exits).toHaveLength(1)
  await expect(godotHeadline()).toHaveText('확인 전 · 변경 2건 · 열면 2판으로 저장')
  await roomButton('되돌리기').click()
  await expect.poll(() => readPlacement(game, blank).exits).toHaveLength(0)
  await expect(godotHeadline()).toHaveText(opened)
  await restart()
  await list()
  await card('registered', blank).click()
  await openRoomTab()
  await expect(godotHeadline()).toHaveText(opened)
  const wall = join(registeredRoomPath(game, 'gray_wall'), 'walls.png')
  const image = PNG.sync.read(readFileSync(wall))
  image.data[0] ^= 255
  writeFileSync(wall, PNG.sync.write(image))
  await restart()
  await list()
  const changedRoom = card('make', blank)
  await expect(changedRoom).toContainText('재료가 바뀜')
  await expect(changedRoom).not.toContainText('게임에 같은 이름의 에셋이 있습니다')
  await changedRoom.click()
  await expect(godotHeadline()).toHaveText('저장한 방 1판 · 재료나 애드온이 바뀜 · 다시 해 보기')
})

test('uses an existing one-cell registered prop as an exit frame and publishes it', async () => {
  const prop = join(registeredRoomPath(game, 'extra_rock'), 'prop.json')
  const before = readFileSync(prop)
  const wide = registeredRoomPath(game, 'wide_rock')
  mkdirSync(wide)
  cpSync(join(registeredRoomPath(game, 'extra_rock'), 'extra_rock.png'), join(wide, 'wide_rock.png'))
  writeFileSync(join(wide, 'prop.json'), JSON.stringify({ ...JSON.parse(before.toString()), footprint: [2, 1] }))
  await openLegacy()
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await fillRoomFile(form, blank)
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await openTerrain()
  await pickFrom(choose('타일셋'), roomTiles)
  await pickFrom(choose('위 지형'), lava)
  await pickFrom(choose('아래 지형'), floor)
  await roomButton('연결').click()
  await roomButton('통행 확인').click()
  await roomButton('출입구').click()
  // W60e: a new exit is placed first and its frames are chosen in 「고른 것」.
  await roomCanvas().focus()
  await roomCanvas().press('Enter')
  await openPickedDetail(room())
  await expect(choose('닫힌 문틀').locator('[data-pick="wide_rock"]')).toHaveCount(0)
  await expect(choose('닫힌 문틀').getByRole('button', { name: 'extra_rock', exact: true })).toBeAttached()
  await openPickedDetail(room())
  await pickFrom(choose('닫힌 문틀'), 'extra_rock')
  await openPickedDetail(room())
  await pickFrom(choose('열린 문틀'), 'draft_cave_rock')
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  const map = JSON.parse(readFileSync(join(registeredRoomPath(game, blank), 'map.json'), 'utf8'))
  expect(map.exits).toEqual([{ id: 'exit_1', cell: [0, 0], frame: 'extra_rock', openFrame: 'draft_cave_rock' }])
  expect(map.pass[0][0]).toBe('.')
  expect(readFileSync(prop)).toEqual(before)
})

test('guides placement and keeps the list, keyboard edits, and scene actions in view', async ({}, testInfo) => {
  await openLegacy()
  await expect(room().locator('.screen-head').getByText('게임에 넣은 것과 다름')).toBeVisible()
  await expect(roomButton('놓기')).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: testInfo.outputPath('after-registered.png') })
  await pickAsset('knight')
  await expect(roomCanvas()).toHaveAccessibleDescription(/칸을 누를 때마다 하나씩 놓임/)
  await page.screenshot({ path: testInfo.outputPath('after-picked.png') })
  await page.mouse.click(...await cell(oldSettings, [7, 5]))
  await expect(roomButton('knight · 칸 (7, 5)')).toHaveAttribute('aria-pressed', 'true')
  await setRole('적')
  await expect(roomButton('knight · 적 · 칸 (7, 5)')).toBeVisible()
  await setRole('직접 적기')
  const tag = room().getByLabel('직접 적는 역할')
  await expect(tag).toBeFocused()
  await tag.fill('guard1')
  await tag.press('Backspace')
  await tag.press('Enter')
  await expect(roomButton('knight · guard · 칸 (7, 5)')).toBeVisible()
  await setRole('주인공 시작')
  await expect.poll(() => readPlacement(game, legacyRoom).actors[0]?.tag).toBe('player')
  const before = readPlacement(game, legacyRoom).actors[0].at
  await page.mouse.click(...await cell(oldSettings, [12, 8]))
  const namedRow = roomButton('knight · 주인공 시작 · 칸 (7, 5)')
  await expect(namedRow).toHaveAttribute('aria-pressed', 'false')
  await expect(namedRow.locator('.room-placed-role')).toHaveText('주인공 시작')
  await expect(namedRow.locator('.room-position')).toHaveText('칸 (7, 5)')
  await expect.poll(() => placed().first().locator('..').evaluate((list) => list.scrollWidth - list.clientWidth)).toBe(0)
  await openMore()
  await expect(moreMenu().getByText(/Delete 빼기/)).toBeVisible()
  await closeMore()
  await expect.poll(() => room().locator('.read-bar').evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBe(0)
  expect(readPlacement(game, legacyRoom).actors[0].at).toEqual(before)
  await page.screenshot({ path: testInfo.outputPath('after-deselected.png') })

  await pickAsset('extra_rock')
  await page.mouse.click(...await cell(oldSettings, [11, 9]))
  const savedProp = () => readPlacement(game, legacyRoom).props.find(({ name }) => name === 'extra_rock')
  await roomCanvas().press('Escape')
  await openDetail()
  await setValue('배치 배율', 1.25)
  await expect.poll(() => savedProp()?.scale).toBe(1.25)
  await roomCanvas().press('Escape')
  await dragPlacement(oldSettings, [7, 5], [13, 10])
  const existing = ['draft_cave_rock · 칸 (1, 1)', 'draft_cave_rock · 칸 (14, 1)',
    'draft_cave_rock · 칸 (1, 10)', 'draft_cave_rock · 칸 (14, 10)']
  const knight = 'knight · 주인공 시작 · 칸 (13, 10)'
  const prop = 'extra_rock · 칸 (11, 9)'
  const order = [...existing, knight, prop]
  await expectPlaced(order)
  await openFine()
  await expect(room().getByLabel('발밑 X')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('after-tag-order.png') })

  const undo = process.platform === 'darwin' ? 'Meta+z' : 'Control+z'
  await roomButton(knight).press('Delete')
  await expectPlaced([...existing, prop])
  await page.keyboard.press(undo)
  await expectPlaced(order)
  await page.keyboard.press(`Shift+${undo}`)
  await expectPlaced([...existing, prop])
  await page.keyboard.press(undo)
  await roomButton(knight).click()
  await roomButton(knight).press('Backspace')
  await expectPlaced([...existing, prop])
  await page.keyboard.press(undo)
  await expectPlaced(order)
  await page.screenshot({ path: testInfo.outputPath('after-keyboard.png') })

  await restart()
  await list()
  await card('registered', legacyRoom).click()
  await expect(room()).toBeVisible()
  await openList()
  await expectPlaced(order)
  await page.screenshot({ path: testInfo.outputPath('after-reopened.png') })

  await expect(room().getByRole('button', { name: 'Godot 장면 폴더 열기' })).toBeDisabled()
  if (!app) throw new Error('The app is missing')
  // Keep the editor window in the foreground for the screenshot. Scene creation still uses the real IPC.
  await app.evaluate(({ ipcMain }, channel) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async () => {
      const gate = globalThis as typeof globalThis & { finishOpeningGodot?: () => void }
      await new Promise<void>((resolve) => { gate.finishOpeningGodot = resolve })
      return { ok: true }
    })
  }, IPC.playGodotScene)
  const tryButton = roomButton('Godot에서 해 보기')
  await tryButton.click()
  await expect(godotHeadline()).toHaveText('Godot을 여는 중…')
  await expect(tryButton).toBeDisabled()
  await page.screenshot({ path: testInfo.outputPath('after-godot.png') })
  await expect.poll(() => app!.evaluate(() => {
    const gate = globalThis as typeof globalThis & { finishOpeningGodot?: () => void }
    return typeof gate.finishOpeningGodot === 'function'
  })).toBe(true)
  await app.evaluate(() => {
    const gate = globalThis as typeof globalThis & { finishOpeningGodot?: () => void }
    gate.finishOpeningGodot?.()
    delete gate.finishOpeningGodot
  })
  await expect(godotHeadline()).toHaveText(/^저장한 방 1판 · 장면만 열었음/)
  await expect(roomButton('Godot에서 해 보기')).toBeEnabled()
  expect(existsSync(join(game, 'generated/rooms', legacyRoom, '1/room.tscn'))).toBe(true)
  await expect(room().getByRole('button', { name: 'Godot 장면 폴더 열기' })).toBeEnabled()
})

test('opens a working room with legacy exits in the same cell and lets the user keep either one', async () => {
  await openLegacy()
  const before = readPlacement(game, legacyRoom)
  const exits = [{ id: 'north', cell: [2, 2] }, { id: 'east', cell: [2, 2] }, { id: 'west', cell: [3, 3] }]
  const path = placementPath(game, legacyRoom)
  writeFileSync(path, JSON.stringify({ ...before, exits }))
  const bytes = readFileSync(path)
  await restart()
  await list()
  await openLegacy()
  const repairs = room().getByRole('region', { name: '같은 칸에 있는 출입구' })
  const apply = repairs.getByRole('button', { name: '고른 출입구 남기기' })
  await expect(apply).toBeDisabled()
  await expect(room().locator('.room-cell.exit-conflict')).toHaveCount(1)
  expect(readFileSync(path)).toEqual(bytes)
  await pickFrom(repairs.getByLabel('칸 2, 2에서 남길 출입구'), 'east')
  await apply.click()
  await expect(repairs).toHaveCount(0)
  await expect.poll(() => readPlacement(game, legacyRoom).exits).toEqual(exits.slice(1))
  expect(readPlacement(game, legacyRoom).props).toEqual(before.props)
})

test('offers both exits when a stale window picks a different exit from the same cell', async () => {
  await openLegacy()
  const path = placementPath(game, legacyRoom)
  const north = { id: 'north', cell: [2, 2] }
  const east = { id: 'east', cell: [2, 2] }
  const base = { ...readPlacement(game, legacyRoom), exits: [north, east] }
  writeFileSync(path, JSON.stringify(base))
  await restart()
  await list()
  await openLegacy()
  writeFileSync(path, JSON.stringify({ ...base, exits: [north] }))

  const repairs = room().getByRole('region', { name: '같은 칸에 있는 출입구' })
  await pickFrom(repairs.getByLabel('칸 2, 2에서 남길 출입구'), 'east')
  await repairs.getByRole('button', { name: '고른 출입구 남기기' }).click()
  await expect(room().getByRole('alert')).toContainText('다른 창이나 파일에서 방이 바뀌었습니다')
  // Reopen the latest saved room to recover the stale window's draft.
  const reload = room().getByRole('button', { name: '최신 방 다시 읽기' })
  await expect(reload).toHaveAccessibleDescription('다른 창에서 저장했거나 방 파일을 고친 뒤')
  await reload.click()
  await roomButton('작업 초안 복구').click()
  const panel = room().getByRole('region', { name: '작업 초안 충돌' })
  const choice = panel.getByRole('listitem').filter({ hasText: '겹친 출입구 · 2, 2' })
  await expect(choice).toContainText('저장된 값 · north')
  await expect(choice).toContainText('내 값 · east')
  expect(readPlacement(game, legacyRoom).exits).toEqual([north])
  await choice.getByRole('button', { name: '내 값 적용' }).click()
  await expect(panel).toHaveCount(0)
  expect(readPlacement(game, legacyRoom).exits).toEqual([east])
})

test('cancels a prop drag before deleting or undoing', async () => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openLegacy()
  const undo = process.platform === 'darwin' ? 'Meta+z' : 'Control+z'
  const before = readPlacement(game, legacyRoom).props
  const drag = async (from: Point) => {
    const [x, y] = await placementDragPoint(oldSettings, from)
    const [toX, toY] = await placementDragPoint(oldSettings, [10, 8])
    await page.mouse.move(x, y - 4)
    await page.mouse.down()
    await page.mouse.move(toX, toY - 4, { steps: 6 })
  }
  await drag([14, 10])
  await page.keyboard.press('Delete')
  await expect(placed()).toHaveCount(before.length - 1)
  await page.mouse.up()
  await expect.poll(() => readPlacement(game, legacyRoom).props.map(({ x, y }) => [x, y]))
    .toEqual(before.slice(0, -1).map(({ x, y }) => [x, y]))

  await pickAsset('extra_rock')
  await page.mouse.click(...await cell(oldSettings, [7, 5]))
  await roomButton('extra_rock · 칸 (7, 5)').click()
  await drag([7, 5])
  await page.keyboard.press(undo)
  await page.mouse.up()
  await expect(placed()).toHaveCount(before.length - 1)
  expect(errors).toEqual([])

})

test('ignores editing keys while focus is in the new room form', async () => {
  await openLegacy()
  const undo = process.platform === 'darwin' ? 'Meta+z' : 'Control+z'
  const before = readPlacement(game, legacyRoom).props
  const removed = roomButton('draft_cave_rock · 칸 (14, 10)')
  await removed.click()
  await removed.press('Delete')
  await expect(placed()).toHaveCount(before.length - 1)
  const keep = roomButton('draft_cave_rock · 칸 (1, 1)')
  await keep.click()
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await form.getByLabel('화면 이름').focus()
  const cancel = form.getByRole('button', { name: '취소' })
  for (let step = 0; step < 12 && !await cancel.evaluate((button) => button === document.activeElement); step++) {
    await page.keyboard.press('Tab')
  }
  await expect(cancel).toBeFocused()
  for (const key of ['Delete', 'Backspace', undo]) await page.keyboard.press(key)
  await expect(keep).toBeVisible()
  await expect(placed()).toHaveCount(before.length - 1)
  await roomCanvas().press(undo)
  await expect(placed()).toHaveCount(before.length - 1)
  await cancel.click()
  await roomCanvas().press(undo)
  await expect(placed()).toHaveCount(before.length)
})

test('does not show a removed legacy prop in terrain or pass tools after reopening', async () => {
  await openLegacy()
  await openTerrain()
  await expect(appBoard().locator('.room-original')).toBeVisible()
  const prop = roomButton('draft_cave_rock · 칸 (1, 1)')
  await prop.click()
  await prop.press('Delete')
  await expect.poll(() => readPlacement(game, legacyRoom).props.some(({ x, y }) => x === 1 && y === 1)).toBe(false)
  await restart()
  await list()
  await openLegacy()
  for (const tool of ['지형', '통행']) {
    await roomButton(tool).click()
    await expect(appBoard().locator('.room-original')).toHaveCount(0)
    await openList(/^알아 둘 것$/)
    await expect(room().locator('.room-reference')).toBeVisible()
  }
})

test('recovers a refused stroke on top of a concurrent room edit and continues painting', async () => {
  await openLegacy()
  const external = readPlacement(game, legacyRoom)
  external.props[0].x = 4
  writeFileSync(placementPath(game, legacyRoom), JSON.stringify(external))
  await openTerrain()
  await lavaBrush().click()
  await page.mouse.click(...await cell(oldSettings, [1, 0]))
  await expect(room().getByRole('alert')).toContainText('다른 창이나 파일에서 방이 바뀌었습니다')
  await room().getByRole('button', { name: '작업 초안 복구', exact: true }).click()
  await openList()
  await expect(room().getByRole('button', { name: 'draft_cave_rock · 칸 (4, 1)', exact: true })).toBeVisible()
  expect(readPlacement(game, legacyRoom).terrain[0][1]).toBe(lava)
  await openTerrain()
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
  await openTerrain()
  await expect(choose('타일셋')).toHaveAttribute('data-value', roomTiles)
  await openList(/^알아 둘 것$/)
  await expect(room().getByText(`${roomTiles} · 제작 쪽은 재검수 중`)).toBeVisible()
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  // W93: this room has no walls on its edge, so there is nothing to carry over (top-room-walls copies a perimeter).
  await expect(form.getByRole('checkbox', { name: /둘레 벽도 이어받기/ })).toBeDisabled()
  await expect(form.getByRole('checkbox', { name: /둘레 벽도 이어받기/ })).not.toBeChecked()
  await expect(form.getByText('· 둘레 벽 없음')).toBeVisible()
  await fillRoomFile(form, blank)
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await expect(room().getByText(`${legacyRoom} 2`, { exact: true })).toBeVisible()
  await openList()
  await expect(room().getByText('놓은 것 없음')).toBeVisible()
  await openTerrain()
  await expect(room().getByRole('button', { name: '연결', exact: true })).toBeDisabled()
  await room().getByRole('button', { name: '쓰지 않음', exact: true }).click()
  await expect(room().getByText('쓰지 않음', { exact: true })).toBeVisible()
  await room().getByRole('button', { name: '통행 확인', exact: true }).click()
  await publish().click()
  await confirmPublish().click()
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

  await openTerrain()
  await lavaBrush().click()
  await page.mouse.click(...await cell(oldSettings, [1, 0]))
  await expect.poll(() => readPlacement(game, legacyRoom).terrain[0][1]).toBe(lava)
  await page.mouse.click(...await cell(oldSettings, [2, 0]))
  await expect(room().locator('.read-bar').getByText('작업 파일 저장 중…', { exact: true })).toBeVisible()
  expect(readPlacement(game, legacyRoom).terrain[0][2]).toBe(floor)

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await expect.poll(() => readPlacement(game, legacyRoom).terrain[0].slice(1, 3)).toEqual([lava, lava])
})

test('keeps foot depth and placement order in the app, reopened room and numbered Godot scenes', async () => {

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
    // The bar of what is picked stands beside this point, and its shadow darkens it.
    return PNG.sync.read(await board().screenshot({ scale: 'css', style: '.room-popup { visibility: hidden !important }' }))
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
    await tryInGodot(number)
  }
  const place = async (name: string) => {
    await pickAsset(name)
    await page.mouse.click(...await cell(oldSettings, [7, 5]))
  }
  const footY = async (y: number) => {
    await openFine()
    await setValue('발밑 Y', y)
  }
  const placing = () => room().getByRole('button', { name: '놓기', exact: true }).click()

  await openLegacy()
  await plainView()
  await placing()
  await place('extra_rock')
  await place('knight')
  await expect(room().locator('.read-bar').getByText('작업 파일 저장됨', { exact: true })).toBeVisible()
  await setRole('주인공 시작')
  // The rock spans Y 48–56. Its centre at 52 divides the front and back.
  await footY(50)
  near(pixel(await screenshot()), rock)
  await makeScene(1)
  // The rock is a prop, so Godot draws no silhouette over it (only walls show one).
  expect(pixel(await capture(1))).toEqual(rock)

  await footY(58)
  near(pixel(await screenshot()), knight)
  await makeScene(2)
  expect(pixel(await capture(2))).toEqual(knight)

  await footY(56)
  near(pixel(await screenshot()), knight)
  // Offset the first knight so the second is distinguishable at equal depth.
  await setValue('발밑 X', 114)
  await place('draft_cave_rock')
  near(pixel(await screenshot()), [59, 66, 82, 255])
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
  await expect(room().locator('.read-bar').getByText('작업 파일 저장 중…', { exact: true })).toBeVisible()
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
  await plainView()
  await placing()
  near(pixel(await screenshot()), knight)
  const items = room().getByRole('region', { name: '방에 놓은 것' })
  await openList()
  await items.getByRole('button', { name: 'draft_cave_rock · 칸 (7, 5)', exact: true }).click()
  const [x, y] = roomPropFoot(readPlacement(game, legacyRoom), [9, 5], [1, 1])
  await setField('발밑 X', x)
  await setField('발밑 Y', y)
  await expect.poll(() => readPlacement(game, legacyRoom).props.at(-1)).toMatchObject({ x: 9, y: 5 })
  near(pixel(await screenshot(), 125, 54), rock)
  await makeScene(4)
  expect(pixel(await capture(4), 125, 54)).toEqual(rock)
  expect(pixel(await capture(3), 125, 54)).not.toEqual(rock)
  expect(readFileSync(scene, 'utf8')).toBe(handEdited)
  expect(readFileSync(originalMap)).toEqual(original)
})

function createSideRoom(name: string) {
  const folder = registeredRoomPath(game, 'side_source')
  mkdirSync(folder)
  const size: Point = [8, 8]
  const source = writeMapOutput({
    version: 1, size, tileSize: 16, view: 'side',
    terrain: Array.from({ length: 8 }, () => Array<string>(8).fill('air')),
    terrains: [{ id: 'air', name: '빈 땅', color: '#284668' }, { id: 'floor', name: '바닥', color: '#7c5236' }],
    props: [], missingTilesets: [], junctions: 0, preview: { size: [128, 128], origin: [0, 0] }
  }, {})
  writeFileSync(join(folder, 'map.json'), JSON.stringify(source))
  writeFileSync(join(folder, 'asset.json'), JSON.stringify({
    version: 1, kind: 'map', motions: { 'map-preview': { frameWidth: 128, frameHeight: 128, frameCount: 1 } }
  }))
  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [2] }))
  expect(createRoom(game, 'side_source', name, size)).toEqual({ ok: true })
}

const wallSettings: MapSettings = { ...settings, size: [8, 8], tileSize: 32 }
const roomButton = (name: string) => room().getByRole('button', { name, exact: true })
const appBoard = () => room().locator('.room-board')
const addonSummary = () => room().locator('.room-addon-details > summary')
const wallDraft = () => readPlacement(game, wallRoom)
const wallClick = async (point: Point) => page.mouse.click(...await cell(wallSettings, point))
const rgba = ({ width, data }: PNG, x: number, y: number) =>
  [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]
/** map.gd's silhouette: 60% of a tint over the wall hiding the actor, dark on pale walls (luma > 0.55) and pale on dark ones. */
const silhouetteOver = (color: number[]) => {
  const pale = (0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2]) / 255 > 0.55
  return (pale ? [0.11, 0.13, 0.2] : [0.78, 0.82, 0.91]).map((tint, i) => Math.round(tint * 255 * 0.6 + color[i] * 0.4)).concat(255)
}
const expectColor = (got: number[], want: number[]) => {
  expect(got.map((value, i) => Math.abs(value - want[i]) <= 3)).toEqual(want.map(() => true))
}

test('warns about missing footing when checking and publishing a side room without blocking it', async () => {
  const name = 'side_no_footing'
  createSideRoom(name)
  const map = readPlacement(game, name)
  map.terrain[7].fill('floor')
  writeFileSync(placementPath(game, name), JSON.stringify({ ...map, passCheck: 'needed' }))
  await restart()
  await card('make', name).click()
  const warning = '발 디딜 곳 없음 · 바닥 지형 「바닥」 기본 통행을 「막힘」이나 「발판」으로'
  await expect(roomButton('통행 확인')).toHaveAccessibleDescription(warning)
  await expect(publish()).toHaveAccessibleDescription(warning)
  await roomButton('통행 확인').click()
  await publish().click()
  await expect(confirmPublish()).toHaveAccessibleDescription(warning)
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  const installed = JSON.parse(readFileSync(join(registeredRoomPath(game, name), 'map.json'), 'utf8'))
  expect(installed.pass).toEqual(Array<string>(8).fill('........'))

  await roomButton('통행').click()
  const board = await appBoard().boundingBox()
  await roomButton('기본 통행 바꾸기').click()
  await expect(roomButton('바닥')).toHaveAttribute('aria-pressed', 'true')
  await expect(terrainPass('막힘')).toBeFocused()
  expect(await appBoard().boundingBox()).toEqual(board)
  await terrainPass('발판').click()
  await expect(republish()).not.toHaveAccessibleDescription(warning)
  await terrainPass('다닐 수 있음').click()
  // Back to the room in the game: nothing to put in, so the warning stays in the Godot row without a publish button.
  await expect(checks().getByText(warning, { exact: true })).toBeVisible()
  await expect(republish()).toHaveCount(0)
  await terrainPass('막힘').click()
  await expect(republish()).not.toHaveAccessibleDescription(warning)

  await roomButton('통행').click()
  await tools().getByRole('button', { name: '다닐 수 있음', exact: true }).click()
  await page.mouse.move(...await cell(map, [0, 7]))
  await page.mouse.down()
  await page.mouse.move(...await cell(map, [7, 7]), { steps: 7 })
  await page.mouse.up()
  const overridden = '발 디딜 곳 없음 · 통행에서 바닥 칸을 「막힘」이나 「발판」으로'
  await expect(republish()).toHaveAccessibleDescription(overridden)
  await roomButton('통행 붓 열기').click()
  await expect(roomButton('막힘')).toBeFocused()
  await page.mouse.click(...await cell(map, [0, 7]))
  await expect(republish()).not.toHaveAccessibleDescription(overridden)
})

test('a side room put in the game becomes the start room, named in its header, menu and the room list', async () => {
  const name = 'side_start'
  createSideRoom(name)
  const map = readPlacement(game, name)
  map.terrain[7].fill('floor')
  writeFileSync(placementPath(game, name), JSON.stringify(map))
  await restart()
  await card('make', name).click()
  // Not in the game yet: the button beside 「게임에 넣기」 says why it cannot be the start room (W65d: no longer in 그 밖의 일).
  await expect(room().getByRole('button', { name: '게임 시작 방으로 정하기', exact: true })).toBeDisabled()
  await expect(room().getByText('게임에 넣은 방만 시작 방으로 정할 수 있습니다. 먼저 게임에 넣으세요.', { exact: true })).toBeVisible()
  await openMore()
  await expect(moreMenu().getByRole('button', { name: '게임 시작 방으로 정하기', exact: true })).toHaveCount(0)
  await closeMore()

  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  await expect(room().getByText('게임 시작 방으로 정함 · Godot ▶와 내보낸 게임이 이 방에서 시작', { exact: true })).toBeVisible()
  expect(readFileSync(join(game, 'project.godot'), 'utf8')).toContain(`run/main_scene="res://generated/rooms/${name}/published.tscn"`)
  await expect(room().getByText(/^시작 방 · 옆모습/)).toBeVisible()

  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '방', exact: true }).click()
  // createRoom titles the copy after its source.
  const flag = mapStage(page).getByRole('button', { name: '시작 자리, 「side_source 2」', exact: true })
  await expect(flag).toBeVisible()

  const project = join(game, 'project.godot')
  writeFileSync(project, readFileSync(project, 'utf8').replace(/^run\/main_scene=.*$/m, ''))
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  const settings = page.getByRole('dialog')
  await settings.getByRole('button', { name: '내보내기', exact: true }).click()
  const exportPanel = settings.getByRole('region', { name: '게임 내보내기' })
  await expect(exportPanel).toContainText('시작 방을 정하지 않았습니다')
  await exportPanel.getByLabel('편집할 방').selectOption(name)
  await roomButton('게임 시작 방으로 정하기').click()
  await expect(room().getByText(/^게임 시작 방으로 정함/)).toBeVisible()
  await roomButton('내보내기로 돌아가기').click()
  await expect(exportPanel).toContainText('시작 방 side_source 2')
  expect(readFileSync(project, 'utf8')).toContain(`run/main_scene="res://generated/rooms/${name}/published.tscn"`)
  await settings.getByTitle('닫기 (Esc)').click()
  await expect(flag).toBeVisible()
})

test('hides a side terrain in the editor, Godot review scene, and published ground', async () => {
  const name = 'side_hidden_terrain'
  createSideRoom(name)
  const map = readPlacement(game, name)
  map.terrain[7].fill('floor')
  writeFileSync(placementPath(game, name), JSON.stringify(map))
  await restart()
  await card('make', name).click()
  await openTerrain()
  const hide = hideTerrain()
  const pixels = () => room().locator('canvas.room-bitmap[style*="left: 0px"][style*="top: 0px"]').first()
    .evaluate((element: HTMLCanvasElement) => {
      const ctx = element.getContext('2d')!
      return [ctx.getImageData(8, 8, 1, 1).data[3], ctx.getImageData(8, 120, 1, 1).data[3]]
    })
  const groundAlpha = (dir: string) => {
    const png = PNG.sync.read(readFileSync(join(dir, 'map-ground.png')))
    return [rgba(png, 8, 8)[3], rgba(png, 8, 120)[3]]
  }
  await expect.poll(pixels).toEqual([255, 255])
  await roomButton('빈 땅').click()
  await hide.click()
  await expect.poll(pixels).toEqual([0, 255])
  await expect.poll(() => readPlacement(game, name).terrains.find(({ id }) => id === 'air')?.draw).toBe(false)
  await tryInGodot(1)
  expect(groundAlpha(join(game, 'generated/rooms', name, '1'))).toEqual([0, 255])

  await expect(godotRow()).toContainText('게임에 1판 · 최신')
  const installed = registeredRoomPath(game, name)
  expect(groundAlpha(installed)).toEqual([0, 255])
  const published = JSON.parse(readFileSync(join(installed, 'map.json'), 'utf8')) as RoomPlacement
  expect(published.terrains.find(({ id }) => id === 'air')?.draw).toBe(false)
  expect(published.pass).toEqual(map.pass)

  await list()
  await card('registered', name).click()
  await openRoomTab()
  await openTerrain()
  await room().getByRole('button', { name: /^빈 땅/ }).click()
  await expect(hide).toHaveAttribute('aria-pressed', 'true')
  await hide.click()
  await expect.poll(pixels).toEqual([255, 255])
  await expect.poll(() => readPlacement(game, name).terrains.find(({ id }) => id === 'air')?.draw).toBe(true)

  await list()
  await openLegacy()
  await openTerrain()
  await expect(hideTerrain()).toHaveCount(0)
})

test('skips hidden terrain when suggesting where to add side-room footing', async () => {
  const name = 'side_hidden_footing'
  createSideRoom(name)
  const map = readPlacement(game, name)
  map.terrain[6].fill('floor')
  map.terrains = map.terrains.map((terrain) => terrain.id === 'air' ? { ...terrain, name: '하늘', draw: false } : terrain)
  writeFileSync(placementPath(game, name), JSON.stringify(map))
  await restart()
  await card('make', name).click()

  await expect(publish()).toHaveAccessibleDescription(/^발 디딜 곳 없음 · 바닥 지형 「바닥」 기본 통행을/)
  await roomButton('기본 통행 바꾸기').click()
  await expect(terrainPass('막힘')).toBeFocused()
  await terrainPass('막힘').click()
  await expect.poll(() => readPlacement(game, name).pass.slice(6)).toEqual(['########', '........'])

  await terrainPass('다닐 수 있음').click()
  await roomButton('바닥').click()
  await hideTerrain().click()
  await expect(publish()).toHaveAccessibleDescription('발 디딜 곳 없음 · 통행에서 바닥 칸을 「막힘」이나 「발판」으로')
  await expect(roomButton('기본 통행 바꾸기')).toHaveCount(0)
  await roomButton('통행 붓 열기').click()
  await expect(roomButton('막힘')).toBeFocused()
})

async function openWallRoom() {
  await list()
  await card('registered', wallRoom).click()
  await openRoomTab()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
}

async function raisedPoint([x, y]: Point, rise = 0): Promise<Point> {
  const board = await appBoard().boundingBox()
  if (!board) throw new Error('The room board is missing')
  const [left, top] = projectHeight(wallSettings, [x, y], rise)
  return [board.x + left, board.y + top]
}

test('chooses a whole room after a height conflict and shows where the other room is kept', async () => {
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  const base = wallDraft()
  const exit = { id: 'door', cell: [4, 4] as Point }
  const saved = { ...base, exits: [exit] }
  const draft = await page.evaluate(({ base, name, session }) => {
    const mine = { ...base, version: 3 as const, heightStep: base.tileSize / 2, heightFaces: 'gray_wall', stairs: [],
      heights: base.terrain.map((row, y) => row.map((_, x) => x === 4 && y === 4 ? '1' : '0').join('')) }
    return window.wb.makerRoomDraft('room', name, session, mine, base)
  }, { base, name: wallRoom, session: randomUUID() })
  if (!draft.ok) throw new Error(draft.message)
  writeFileSync(placementPath(game, wallRoom), JSON.stringify(saved))
  await openWallRoom()
  await roomButton('작업 초안 복구').click()
  const panel = room().getByRole('region', { name: '작업 초안 충돌' })
  await expect(panel).toContainText('이어갈 판 고르기')
  await expect(panel.getByRole('button')).toHaveText(['저장된 판', '내 판'])
  await panel.getByRole('button', { name: '내 판', exact: true }).click()
  await expect(panel).toHaveCount(0)
  const notice = room().getByRole('status').filter({ hasText: '다른 판 보관 위치' })
  await openList(/^알아 둘 것$/)
  await expect(notice).toBeVisible()
  const path = (await notice.innerText()).split(' · ')[1]
  expect(path.replaceAll('\\', '/')).toMatch(/^art\/make\/.+\/05-map\/placement-recovery-.+\.json$/)
  expect(JSON.parse(readFileSync(join(game, path), 'utf8'))).toEqual(saved)
  expect(mapHeight(wallDraft())?.heights[4][4]).toBe('1')
  expect(wallDraft().exits).toEqual(base.exits)
})

test('paints only the visible cells crossed by a stroke onto a three-level top', async () => {
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  await roomButton('높이').click()
  await roomButton('3층').click()
  await page.mouse.click(...await raisedPoint([6.5, 6.5]))
  await expect.poll(() => mapHeight(wallDraft())?.heights[6][6]).toBe('3')
  await roomButton('통행').click()
  const [x, y] = await raisedPoint([6, 6], 48)
  await page.mouse.move(x, y - 1)
  await page.mouse.down()
  await page.mouse.move(x, y + 1)
  await page.mouse.up()
  await expect.poll(() => wallDraft().passEdits.map(({ x, y }) => [x, y])).toEqual([[2, 2], [6, 6]])
})

test('makes a Godot scene from a room with only terrain and painted passage', async () => {
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  const placement = readPlacement(game, wallRoom)
  expect(placement.props).toEqual([])
  expect(placement.actors).toEqual([])
  expect(placement.exits).toEqual([])
  await roomButton('통행').click()
  await roomButton('막힘').click()
  await wallClick([2, 2])
  await tryInGodot(1)
  const sceneMap = JSON.parse(readFileSync(join(game, 'generated/rooms', wallRoom, '1/map.json'), 'utf8')) as RoomPlacement
  expect(sceneMap.pass[2][2]).toBe('#')
})

test('copies the room connection instructions when the game lacks map support before republishing', async () => {
  const name = 'side_connection_guide'
  createSideRoom(name)
  await restart()
  await card('make', name).click()
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()

  const copyInstructions = (scope: ReturnType<typeof room>) => scope.locator('.room-publish-compatibility').getByRole('button', { name: '복사', exact: true })
  await expect(copyInstructions(room())).toHaveCount(0)
  const installed = join(registeredRoomPath(game, name), 'map.json')
  const initial = readFileSync(installed)
  // W60d: a game with the app's add-on and no marker needs no handoff; this one says it reads no app room.
  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [] }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))

  const guidance = /게임 코드 연결 필요/
  const clipboardText = () => app!.evaluate(({ clipboard }) => clipboard.readText())
  // The game holds this room, so the 넣기 button comes back only after a change.
  await roomButton('통행').click()
  await page.mouse.click(...await cell({ size: [8, 8], tileSize: 16, view: 'side' }, [3, 3]))
  await expect.poll(() => readPlacement(game, name).pass[3][3]).not.toBe('.')
  await expect(republish()).toHaveAccessibleDescription(guidance)
  await copyInstructions(room()).click()
  await expect.poll(clipboardText).toContain(`이번에 연결할 방 ${name}`)

  await republish().click()
  const dialog = republishDialog()
  await expect(dialog.getByRole('button', { name: '확인하고 다시 넣기' })).toHaveAccessibleDescription(guidance)
  await app!.evaluate(({ clipboard }) => clipboard.clear())
  await copyInstructions(dialog).click()
  await expect(dialog.getByRole('status')).toHaveText('복사했습니다.')
  await expect.poll(clipboardText).toContain(`이번에 연결할 방 ${name}`)
  expect(await clipboardText()).not.toContain('facings(tag)')
  expect(readFileSync(installed)).toEqual(initial)
})

test('offers the left-facing character handoff in both room panels with map support', async () => {
  const name = 'facing_connection_guide'
  createSideRoom(name)
  const placement = readPlacement(game, name)
  placement.actors.push({ asset: 'knight', at: [64, 80], scale: 1, tag: 'enemy', order: 0 })
  writeFileSync(placementPath(game, name), JSON.stringify(placement))
  await restart()
  await card('make', name).click()

  const info = checks()
  const copy = (scope: ReturnType<typeof room>) => scope.getByRole('button', { name: '복사', exact: true })
  const clipboardText = () => app!.evaluate(({ clipboard }) => clipboard.readText())
  await expect(copy(info)).toHaveCount(0)
  await publish().click()
  await expect(copy(publishDialog())).toHaveCount(0)
  await publishDialog().getByRole('button', { name: '취소', exact: true }).click()

  await openList()
  await placed().filter({ hasText: 'knight' }).click()
  await picked().getByRole('group', { name: '보는 쪽' }).getByRole('button', { name: '왼쪽', exact: true }).click()
  await expect.poll(() => readPlacement(game, name).actors[0]?.facing).toBe('left')
  // W60d: the app's add-on turns characters itself; a game without it gets the handoff.
  await expect(copy(info)).toHaveCount(0)
  rmSync(join(game, 'addons/workbench_play'), { recursive: true })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await copy(info).click()
  await expect.poll(clipboardText).toContain('map.gd의 facings(tag)')

  await publish().click()
  await app!.evaluate(({ clipboard }) => clipboard.clear())
  await copy(publishDialog()).click()
  await expect.poll(clipboardText).toContain('map.gd의 facings(tag)')
  await expect.poll(clipboardText).toContain('"facing":"left"')
})

for (const scale of ['맞춤', '0.5배', '1배', '2배']) {
  test(`높이 붓은 두 줄을 칠하고 되돌려도 바닥을 고정한다 · ${scale}`, async () => {
    const format: MapSettings = { ...wallSettings, size: [32, 24] }
    const made = createBlankRoom(game, format, null, '눈꽃전망대')
    if (!made.ok) throw new Error(made.message)
    await page.reload()
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 928))
    await card('make', made.room).click()
    await room().getByRole('group', { name: '방 배율' }).getByRole('button', { name: scale, exact: true }).click()
    await room().locator('.room-stage').evaluate(el => {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2
    })
    const before = await appBoard().boundingBox()
    await roomButton('높이').click()
    const box = await appBoard().boundingBox()
    if (!box) throw new Error('Missing board')
    if (scale !== '맞춤') expect(box).toEqual(before)
    const zoom = box.width / mapCanvas(format)[0]
    const point = (x: number, y: number): Point => {
      const [cx, cy] = roomCellFoot(format, [x, y])
      return [box.x + cx * zoom, box.y + cy * zoom]
    }
    // Aim both strokes using only the original board, as someone painting adjacent rows would.
    for (const x of [12, 13]) {
      await page.mouse.move(...point(x, 8))
      await page.mouse.down()
      expect(await appBoard().boundingBox()).toEqual(box)
      await page.mouse.move(...point(x, 12), { steps: 4 })
      await page.mouse.up()
      expect(await appBoard().boundingBox()).toEqual(box)
    }
    const saved = () => mapHeight(readPlacement(game, made.room))?.heights
    const expected = Array.from({ length: 24 }, (_, y) => '0'.repeat(12) + (y >= 8 && y <= 12 ? '11' : '00') + '0'.repeat(18))
    await expect.poll(saved).toEqual(expected)
    await roomButton('되돌리기').click()
    await roomButton('되돌리기').click()
    await expect.poll(saved).toBeUndefined()
    await roomButton('지형').click()
    expect(await appBoard().boundingBox()).toEqual(box)
    await roomButton('높이').click()
    expect(await appBoard().boundingBox()).toEqual(box)

    if (scale !== '맞춤') return
    const [x, y] = point(12, 8)
    await page.mouse.click(x, y)
    await roomButton('0층 · 높이 지우기').click()
    await page.mouse.click(x, y - 16 * zoom)
    await expect.poll(saved).toBeUndefined()
    expect(await appBoard().boundingBox()).toEqual(box)

    await roomButton('1층').click()
    await page.mouse.click(x, y)
    await expect.poll(() => saved()?.[8][12]).toBe('1')
    await page.mouse.move(...point(13, 8))
    await page.mouse.down()
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 820))
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(820)
    await page.mouse.move(...point(13, 12), { steps: 4 })
    expect(await appBoard().boundingBox()).toEqual(box)
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
    await page.mouse.up()
    await expect.poll(saved).toBeUndefined()
    await expect.poll(async () => (await appBoard().boundingBox())?.width).toBeLessThan(box.width)
  })
}

test('맨 위 캐릭터 밑을 세 층 올려도 바닥을 고정한다', async () => {
  copyWallRoom(appDir, game, true)
  const made = createBlankRoom(game, wallSettings, null)
  if (!made.ok) throw new Error(made.message)
  await page.reload()
  await card('make', made.room).click()
  await roomButton('놓기').click()
  await pickAsset('wall_actor')
  await wallClick([0, 0])
  await expect.poll(() => readPlacement(game, made.room).actors[0]?.at).toEqual(roomCellFoot(wallSettings, [0, 0]))
  const before = await appBoard().boundingBox()
  await roomButton('높이').click()
  await roomButton('3층').click()
  await wallClick([0, 0])
  await expect.poll(() => mapHeight(readPlacement(game, made.room))?.heights[0][0]).toBe('3')
  expect(await appBoard().boundingBox()).toEqual(before)
})

test('2배에서 쿼터뷰 방을 열면 바닥이 다 보이고, 맨 윗줄에 캐릭터를 놓아도 바닥을 고정한다', async () => {
  copyWallRoom(appDir, game, true)
  const format: MapSettings = { ...wallSettings, tileSize: 16, size: [32, 32] }
  const made = createBlankRoom(game, format, null)
  if (!made.ok) throw new Error(made.message)
  await page.evaluate(() => localStorage.setItem('wb.room.zoom', '2'))
  await page.reload()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 928))
  await card('make', made.room).click()
  await roomButton('놓기').click()
  await pickAsset('wall_actor')
  const before = await appBoard().boundingBox()
  const stage = await room().locator('.room-stage').boundingBox()
  if (!before || !stage) throw new Error('Missing board')
  expect(before.height).toBe(512)
  expect(before.y + before.height).toBeLessThanOrEqual(stage.y + stage.height)
  const [x, y] = roomCellFoot(format, [0, 0])
  await page.mouse.click(before.x + x * 2, before.y + y * 2)
  await expect.poll(() => readPlacement(game, made.room).actors.length).toBe(1)
  expect(await appBoard().boundingBox()).toEqual(before)
})

test('바닥 전체 채우기는 벽과 높이를 두고 한 번에 되돌린다', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'whole_floor'
  expect(createRoom(game, wallRoom, name, [32, 24])).toMatchObject({ ok: true })
  const read = () => readPlacement(game, name)
  const base = read()
  const floor = { id: 'color:#328877', name: '청록', label: '청록', color: '#328877', pass: 'walk' as const }
  base.walls[1][1] = 'gray_wall'
  base.wallPieces[1][1] = 0
  const heights = base.terrain.map((row, y) => row.map((_, x) => x === 4 && y === 4 ? '1' : '0').join(''))
  const before = writeMapOutput({ ...base, version: 3, heights, heightStep: 16, stairs: [], heightFaces: 'gray_wall',
    terrains: [...base.terrains, floor], wallSets: [{ name: 'gray_wall', height: 32, lowHeight: 8 }] }, {})
  writeFileSync(placementPath(game, name), JSON.stringify(before))
  await restart()
  await card('make', name).click()
  await roomButton('지형').click()
  await roomButton('청록').click()
  await roomButton('바닥 전체 채우기').click()
  await expect.poll(() => read().terrain.flat().filter(id => id === floor.id).length).toBe(768)
  expect(read()).toMatchObject({ walls: before.walls, wallPieces: before.wallPieces, heights })
  await roomButton('바닥 전체 채우기').click()
  await roomButton('되돌리기').click()
  await expect.poll(() => read().terrain).toEqual(before.terrain)
})

test('publishes changed height when the game opts into map version 3', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'raised_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  const installed = join(registeredRoomPath(game, name), 'map.json')
  await restart()
  await card('make', name).click()
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  const initial = readFileSync(installed)
  await roomButton('높이').click()
  await page.mouse.click(...await raisedPoint([6.5, 6.5]))
  await expect.poll(() => mapHeight(readPlacement(game, name))?.heights[6][6]).toBe('1')
  await expect(republish()).toBeDisabled()
  await expect(republish()).toHaveAccessibleDescription(/높이가 있는 방\(맵 3판\)/)
  expect(readFileSync(installed)).toEqual(initial)

  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [2, 3] }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(republish()).toBeEnabled()
  await republish().click()
  const confirm = republishDialog().getByRole('button', { name: '확인하고 다시 넣기' })
  rmSync(join(game, 'workbench-map.json'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(confirm).toBeDisabled()
  await expect(confirm).toHaveAccessibleDescription(/^벽·빛·통행이 나오지 않습니다.*workbench-map.json이 없습니다/, { timeout: 3000 })
  expect(readFileSync(installed)).toEqual(initial)
  writeFileSync(join(game, 'workbench-map.json'), '{')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(confirm).toBeDisabled()
  await expect(confirm).toHaveAccessibleDescription(/높이가 있는 방.*workbench-map.json을 JSON으로 읽을 수 없습니다/)
  expect(readFileSync(installed)).toEqual(initial)
  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [2, 3] }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(confirm).toBeEnabled()
  await confirm.click()
  await expect.poll(() => mapHeight(JSON.parse(readFileSync(installed, 'utf8')))?.heights[6][6]).toBe('1')
  await expect(room().getByRole('status').getByText('게임에 다시 넣었습니다', { exact: true })).toBeVisible()
  await restart()
  await list()
  await card('registered', name).click()
  await openRoomTab()
  await expect(room().locator('.screen-head-status')).toHaveText('저장한 방 2판 · 게임에는 2판')
})

test('keeps the stage in place while painting height in a game without map version 3 support', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'unsupported_height'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  writeFileSync(placementPath(game, name), JSON.stringify({ ...readPlacement(game, name), passCheck: 'needed' }))
  await restart()
  await app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 780))
  await card('make', name).click()
  await expect(roomButton('통행 확인')).toBeVisible()
  await roomButton('높이').click()
  const header = room().locator('.screen-head')
  const stage = room().locator('.room-stage')
  const headerBefore = await header.boundingBox()
  const stageBefore = await stage.boundingBox()
  const second = await raisedPoint([3.5, 3.5])
  await page.mouse.click(...await raisedPoint([6.5, 6.5]))
  await expect.poll(() => mapHeight(readPlacement(game, name))?.heights[6][6]).toBe('1')
  await expect(publish()).toHaveAccessibleDescription(/높이가 있는 방\(맵 3판\)/)
  await expect(publish()).toHaveAccessibleDescription(/통행 확인 전/)
  expect(await header.boundingBox()).toEqual(headerBefore)
  expect(await stage.boundingBox()).toEqual(stageBefore)
  await page.mouse.click(...second)
  await expect.poll(() => mapHeight(readPlacement(game, name))?.heights[3][3]).toBe('1')
})

// W99 g3 review 1: a room keeps its own level when its side-face set has another low height; the editor says so and the
// person changes it, never a stroke.
test('keeps a room\'s level when the side-face set differs, says so, and changes it only on request', async () => {
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  await roomButton('높이').click()
  await page.mouse.click(...await raisedPoint([3.5, 2.5]))
  await expect.poll(() => mapHeight(wallDraft())?.heights[2][3]).toBe('1')
  // An older room: its level is 8px while the side-face set's low piece is 16px.
  const saved = wallDraft()
  const heights = saved.terrain.map((row, y) => row.map((_, x) => y === 2 && (x === 3 || x === 4) ? '1' : '0').join(''))
  writeFileSync(placementPath(game, wallRoom), JSON.stringify({ ...saved, heightStep: 8, heights }))
  await restart()
  await openWallRoom()
  await roomButton('높이').click()
  const mismatch = room().getByText('한 단 8px · 옆면 「gray_wall」 낮은 조각 16px · 다름', { exact: true })
  await expect(mismatch).toBeVisible()
  await roomButton('0층 · 높이 지우기').click()
  await page.mouse.click(...await raisedPoint([4.5, 2.5], 8))
  await expect.poll(() => mapHeight(wallDraft())?.heights[2][4]).toBe('0')
  expect(mapHeight(wallDraft())).toMatchObject({ heightStep: 8 })
  expect(mapHeight(wallDraft())?.heights[2][3]).toBe('1')
  await expect(mismatch).toBeVisible()
  await roomButton('한 단 16px로 바꾸기').click()
  await expect.poll(() => mapHeight(wallDraft())?.heightStep).toBe(16)
  await expect(mismatch).toHaveCount(0)
  expect(mapHeight(wallDraft())?.heights[2][3]).toBe('1')
})

test('paints room height and stairs and validates the whole room in either edit order', async ({}, testInfo) => {
  copyWallRoom(appDir, game, true)
  const installed = join(registeredRoomPath(game, wallRoom), 'map.json')
  const original = readFileSync(installed)
  await restart()
  await openWallRoom()
  await roomButton('높이').click()
  await expect(room().locator('.room-tool-hint[role="status"]')).toContainText('주인공 시작과 출입구 없음')
  await expect(choose('옆면 벽 세트')).toHaveAttribute('data-value', 'gray_wall')
  await expect(choose('옆면 벽 세트').locator('[aria-pressed="true"]')).toHaveAccessibleName(/ · 한 단 16px$/)
  const flat = { check: () => setFlat(true), uncheck: () => setFlat(false) }
  const click = async (point: Point, rise = 0) => page.mouse.click(...await raisedPoint(point, rise))
  await click([3.5, 2.5])
  await expect.poll(() => mapHeight(wallDraft())?.heights[2][3]).toBe('1')
  await expect(republish()).toBeDisabled()
  await expect(republish()).toHaveAccessibleDescription(/높이가 있는 방\(맵 3판\)/)
  await flat.check()
  await click([2.5, 3.5])
  await expect.poll(() => mapHeight(wallDraft())?.heights[3][2]).toBe('1')
  await roomButton('계단').click()
  const notice = room().locator('.room-hints .room-height-notice, .room-hints .room-wall-skipped')
  await click([2.5, 2.5])
  await expect(notice.getByText(/\(2, 2\).*뒤쪽\(북, 서\)/)).toBeVisible()
  expect(mapHeight(wallDraft())?.stairs).toEqual([])
  await click([3.5, 3.5])
  const stair = (up: MapStair['up']) => [{ cell: [3, 3], up }]
  await expect.poll(() => mapHeight(wallDraft())?.stairs).toEqual(stair('N'))
  await flat.uncheck()
  const flatLabels = await page.evaluate(async () => {
    const labels: string[] = []
    const draw = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (this.canvas.classList.contains('room-overlay')) labels.push(args[0])
      draw.call(this, ...args)
    }
    const flat = [...document.querySelectorAll<HTMLButtonElement>('.view-bar button')].find((button) => button.textContent?.startsWith('평면으로 보기'))
    flat?.click()
    await new Promise(requestAnimationFrame)
    CanvasRenderingContext2D.prototype.fillText = draw
    return labels
  })
  expect(flatLabels).toContain('1')
  expect(flatLabels).toContain('0↗')
  const directions = await room().getByRole('group', { name: /계단 방향/ }).boundingBox()
  const board = await room().getByLabel('방 칸 편집').boundingBox()
  expect(directions && board && (directions.x + directions.width <= board.x || directions.x >= board.x + board.width ||
    directions.y + directions.height <= board.y || directions.y >= board.y + board.height)).toBe(true)
  await expect(roomButton('↗ 북향')).toHaveAttribute('aria-pressed', 'true')
  await roomButton('↖ 서향').click()
  await expect.poll(() => mapHeight(wallDraft())?.stairs).toEqual(stair('W'))
  await flat.uncheck()
  await tryInGodot(1)
  const sceneMap = join(game, 'generated/rooms', wallRoom, '1/map.json')
  await expect.poll(() => existsSync(sceneMap)).toBe(true)
  expect(mapHeight(JSON.parse(readFileSync(sceneMap, 'utf8')))?.stairs).toEqual(stair('W'))

  await roomButton('벽').click()
  // Use the front half of the raised face to keep this point clear of the adjacent stair.
  await click([3.75, 2.5], 16)
  await expect(notice.getByText(/\(3, 2\).*벽/)).toBeVisible()
  expect(wallDraft().walls[2][3]).toBeNull()
  await roomButton('출입구').click()
  await click([3.75, 2.5], 16)
  await expect(notice.getByText(/\(3, 2\).*출입구/)).toBeVisible()
  expect(wallDraft().exits).toEqual([])
  const screenshot = async () => {
    await page.mouse.move(0, 0)
    return PNG.sync.read(await appBoard().screenshot({ scale: 'css' }))
  }
  const floorPixels = (image: PNG, cell: Point, rise = 0) => {
    const [x, y] = projectHeight(wallSettings, cell, rise)
    const start = (y * image.width + x - 4) * 4
    return [...image.data.subarray(start, start + 8 * 4)]
  }
  const beforeRaised = await screenshot()
  await flat.check()
  const beforeFlat = await screenshot()
  await flat.uncheck()
  await click([1.5, 1.5])
  await expect.poll(() => wallDraft().exits[0]?.cell).toEqual([1, 1])
  const unreachable = /출입구에서 갈 수 없는 칸 1칸 · \(3, 2\)/
  await roomButton('높이').click()
  await expect(room().locator('.room-tool-hint').getByText(unreachable)).toBeVisible()
  await roomButton('통행').click()
  await expect(room().locator('.room-tool-hint').getByText(unreachable)).toBeVisible()

  expect(wallDraft().passCheck).toBeUndefined()
  await list()
  await openWallRoom()
  await expect(roomButton('놓기')).toHaveAttribute('aria-pressed', 'true')
  await expect(checks().getByText(unreachable)).toBeVisible()
  await expect(republish()).toHaveAccessibleDescription(unreachable)
  await expect(checks().getByRole('button', { name: '칸 보기', exact: true })).toBeVisible()
  await openLayers()
  await expect(passLayer()).toHaveAttribute('aria-pressed', 'false')
  await closeLayers()
  await expect(room().getByRole('group', { name: '방 배율' }).getByRole('button', { name: '1배', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const afterRaised = await screenshot()
  expect(floorPixels(afterRaised, [3.5, 2.5], 16)).not.toEqual(floorPixels(beforeRaised, [3.5, 2.5], 16))
  expect(floorPixels(afterRaised, [1.5, 2.5])).toEqual(floorPixels(beforeRaised, [1.5, 2.5]))
  await flat.check()
  expect(floorPixels(await screenshot(), [3.5, 2.5])).not.toEqual(floorPixels(beforeFlat, [3.5, 2.5]))

  await roomButton('벽').click()
  await click([6.5, 5.5])
  await expect.poll(() => wallDraft().walls[5][6]).toBe('gray_wall')
  await roomButton('높이').click()
  await roomButton('1층').click()
  await click([6.5, 5.5])
  await expect(notice.getByText(/\(6, 5\).*벽/)).toBeVisible()
  expect(mapHeight(wallDraft())?.heights[5][6]).toBe('0')
  await flat.uncheck()
  await openLayers()
  await passLayer().click()
  await expect(passLayer()).toHaveAttribute('aria-pressed', 'true')
  await closeLayers()
  await page.screenshot({ path: testInfo.outputPath('room-height-and-stairs.png') })
  await restart()
  await openWallRoom()
  expect(mapHeight(wallDraft())?.stairs).toEqual(stair('W'))
  expect(readFileSync(installed)).toEqual(original)
})

test('drags a character and a prop onto a raised tile and saves their unsnapped ground coordinates', async () => {
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  await roomButton('놓기').click()
  await pickAsset('test_prop')
  await page.mouse.click(...await raisedPoint([2.5, 5.5]))
  await expect.poll(() => wallDraft().props[0]?.x).toBe(2)
  await pickAsset('wall_actor')
  const [fromX, fromY] = await raisedPoint([5.5, 4.5])
  await page.mouse.click(fromX, fromY)
  await expect.poll(() => wallDraft().actors[0]?.at).toEqual(roomCellFoot(wallSettings, [5, 4]))
  await roomButton('높이').click()
  await page.mouse.click(...await raisedPoint([5.5, 5.5]))
  await expect.poll(() => mapHeight(wallDraft())?.heights[5][5]).toBe('1')
  await page.mouse.click(...await raisedPoint([2.5, 6.5]))
  await expect.poll(() => mapHeight(wallDraft())?.heights[6][2]).toBe('1')
  await roomButton('놓기').click()
  await snapToggle().click()
  await expect(snapToggle()).toHaveText('칸 맞춤 끔')
  const [x, y] = await raisedPoint([5.5, 4.5])
  const [endX, endY] = await raisedPoint([5.5, 5.5], 16)
  await page.mouse.move(x, y - 5)
  await page.mouse.down()
  await page.mouse.move(endX + 3, endY - 5, { steps: 8 })
  const [groundX, groundY] = roomCellFoot(wallSettings, [5, 5])
  const ground = [groundX + 3, groundY]
  const dot = appBoard().locator('.room-foot')
  await expect(dot).toHaveCSS('left', `${ground[0]}px`)
  await expect(dot).toHaveCSS('top', `${ground[1] - 16}px`)
  expect(wallDraft().actors[0]?.at).toEqual(roomCellFoot(wallSettings, [5, 4]))
  await page.mouse.up()
  await expect.poll(() => wallDraft().actors[0]?.at).toEqual(ground)

  const [propX, propY] = await raisedPoint([2.5, 5.5])
  const [propEndX, propEndY] = await raisedPoint([2.5, 6.5], 16)
  await page.mouse.move(propX, propY - 3)
  await page.mouse.down()
  await page.mouse.move(propEndX + 3, propEndY - 3, { steps: 8 })
  const [propGroundX, propGroundY] = roomPropFoot(wallDraft(), [2, 6], [1, 1])
  await expect(dot).toHaveCSS('left', `${propGroundX + 3}px`)
  await expect(dot).toHaveCSS('top', `${propGroundY - 16}px`)
  expect(wallDraft().props[0]).toMatchObject({ x: 2, y: 5 })
  await page.mouse.up()
  const propPlacement = { x: 2, y: 6, offset: [3, 0] }
  await expect.poll(() => wallDraft().props[0]).toMatchObject(propPlacement)

  await restart()
  await openWallRoom()
  expect(wallDraft().actors[0]?.at).toEqual(ground)
  expect(wallDraft().props[0]).toMatchObject(propPlacement)
  await roomButton('높이').click()
  await roomButton('0층 · 높이 지우기').click()
  await page.mouse.click(...await raisedPoint([5.5, 5.5], 16))
  await expect.poll(() => mapHeight(wallDraft())?.heights[5][5]).toBe('0')
  await page.mouse.click(...await raisedPoint([2.5, 6.5], 16))
  await expect.poll(() => wallDraft().version).toBe(2)
  expect(wallDraft().actors[0]?.at).toEqual(ground)
  expect(mapHeight(wallDraft())).toBeNull()
})

test('skips props and characters while painting or surrounding with walls', async () => {
  copyWallRoom(appDir, game)
  for (const [name, displayName] of [['test_prop', '책 더미'], ['wall_actor', '기사']]) {
    const file = join(registeredRoomPath(game, name), 'asset.json')
    const meta = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { version: 1, kind: 'prop' }
    writeFileSync(file, JSON.stringify({ ...meta, displayName }))
  }
  const propFile = join(registeredRoomPath(game, 'test_prop'), 'prop.json')
  writeFileSync(propFile, JSON.stringify({ ...JSON.parse(readFileSync(propFile, 'utf8')), footprint: [2, 1] }))
  await restart()
  await openWallRoom()
  await roomButton('놓기').click()
  await pickAsset('책 더미')
  await wallClick([2, 0])
  await pickAsset('기사')
  await wallClick([4, 0])
  await expect.poll(() => wallDraft().actors).toHaveLength(1)
  await expect.poll(() => wallDraft().props).toHaveLength(1)

  await roomButton('벽').click()
  await page.mouse.move(...await cell(wallSettings, [1, 0]))
  await page.mouse.down()
  await page.mouse.move(...await cell(wallSettings, [5, 0]), { steps: 8 })
  await page.mouse.up()
  const read = room().locator('.room-hints').getByRole('status')
  await expect(read.filter({ hasText: '책 더미가 있는 칸 건너뜀' })).toBeVisible()
  await expect(read.filter({ hasText: '기사가 있는 칸 건너뜀' })).toBeVisible()
  await expect.poll(() => wallDraft().walls[0].slice(1, 6)).toEqual(['gray_wall', null, null, null, 'gray_wall'])

  await roomButton('방 둘레에 벽 두르기').click()
  await expect(read.filter({ hasText: '책 더미가 있는 칸 건너뜀' })).toBeVisible()
  await expect(read.filter({ hasText: '기사가 있는 칸 건너뜀' })).toBeVisible()
  await expect.poll(() => wallDraft().walls[0]).toEqual(['gray_wall', 'gray_wall', null, null, null, 'gray_wall', 'gray_wall', 'gray_wall'])
  expect(wallDraft().props).toMatchObject([{ name: 'test_prop', x: 2, y: 0 }])
  expect(wallDraft().actors).toMatchObject([{ asset: 'wall_actor', at: roomCellFoot(wallSettings, [4, 0]) }])
})

async function holdFirstWallSave(failSecond = false) {
  await app!.evaluate(({ ipcMain }, { channel, failSecond }) => {
    type Handler = (...args: unknown[]) => unknown
    const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const save = handlers.get(channel)!
    ipcMain.removeHandler(channel)
    ipcMain.handleOnce(channel, async (...args) => {
      if (failSecond) ipcMain.handleOnce(channel, () => ({ ok: false, message: '벽 저장 시험 오류' }))
      else ipcMain.handle(channel, save)
      const result = await save(...args)
      await new Promise<void>((resolve) => ipcMain.once('release-wall-save', () => resolve()))
      return result
    })
  }, { channel: IPC.makerRoomSave, failSecond })
  return () => app!.evaluate(({ ipcMain }) => { ipcMain.emit('release-wall-save') })
}

for (const fail of [false, true]) test(`roomedit waits for the last perimeter save before copying (failure: ${fail})`, async () => {
  copyWallRoom(appDir, game)
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  const release = await holdFirstWallSave(fail)
  try {
    await wallClick([1, 0])
    await expect.poll(() => wallDraft().walls[0][1]).toBe('gray_wall')
    await wallClick([2, 0])
    await copyRoom()
    await fillRoomFile(form, 'edge_copy')
    await form.getByLabel('둘레 벽도 이어받기').check()
    await form.getByRole('button', { name: '새 방 만들기' }).click()
    await expect(form.getByRole('button', { name: '새 방 만들기' })).toBeDisabled()
    await expect(form.getByRole('button', { name: '취소' })).toBeEnabled()
    expect(existsSync(placementPath(game, 'edge_copy'))).toBe(false)
  } finally {
    await release()
  }
  if (fail) {
    await expect(form.getByRole('alert')).toContainText('벽 저장 시험 오류', { timeout: 3000 })
    await form.getByRole('button', { name: '취소' }).click()
    await expect(form).toHaveCount(0)
    expect(existsSync(placementPath(game, 'edge_copy'))).toBe(false)
    return
  }
  await expect.poll(() => existsSync(placementPath(game, 'edge_copy'))).toBe(true)
  expect(readPlacement(game, 'edge_copy').walls[0].slice(1, 3)).toEqual(['gray_wall', 'gray_wall'])
})

test('roomedit reloads changed wall art without losing the placement or undo', async () => {
  copyWallRoom(appDir, game)
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  const release = await holdFirstWallSave()
  try {
    await wallClick([3, 3])
    await expect.poll(() => wallDraft().walls[3][3]).toBe('gray_wall')
    await wallClick([4, 3])
    const path = join(registeredRoomPath(game, 'gray_wall'), 'walls.png')
    const image = PNG.sync.read(readFileSync(path))
    for (let i = 0; i < image.data.length; i += 4) image.data.set([245, 9, 168], i)
    writeFileSync(path, PNG.sync.write(image))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(roomButton('벽 세트 다시 읽기')).toBeVisible({ timeout: 3000 })
    await roomButton('벽 세트 다시 읽기').click()
    await expect.poll(() => appBoard().locator('canvas.room-bitmap').evaluateAll((canvases: HTMLCanvasElement[]) => canvases.some((canvas) => {
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      return data.some((red, i) => !(i % 4) && red === 245 && data[i + 1] === 9 && data[i + 2] === 168)
    }))).toBe(true)
  } finally {
    await release()
  }
  await expect.poll(() => wallDraft().walls[3][4]).toBe('gray_wall')
  await roomButton('되돌리기').click()
  await expect.poll(() => wallDraft().walls[3][4]).toBeNull()
  expect(wallDraft().walls[3][3]).toBe('gray_wall')
  await roomButton('되돌리기').click()
  await expect.poll(() => wallDraft().walls[3][3]).toBeNull()
})

test('roomedit keeps the last good wall set if a used bank can no longer be read', async () => {
  copyWallRoom(appDir, game)
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  await wallClick([3, 3])
  await expect.poll(() => wallDraft().walls[3][3]).toBe('gray_wall')
  const file = join(registeredRoomPath(game, 'gray_wall'), 'walls.png')
  const saved = readFileSync(file)
  writeFileSync(file, 'broken')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await roomButton('벽 세트 다시 읽기').click({ timeout: 3000 })
  await expect(room().getByText(/gray_wall.*칸 .*기존 그림 유지/)).toBeVisible()
  expect(wallDraft().walls[3][3]).toBe('gray_wall')
  writeFileSync(file, saved)
  await roomButton('벽 세트 다시 읽기').click()
  await expect(roomButton('벽 세트 다시 읽기')).toHaveCount(0)
  await roomButton('되돌리기').click()
  await expect.poll(() => wallDraft().walls[3][3]).toBeNull()
})

function linkFromOtherRoom(to: string) {
  const file = placementPath(game, 'other_room')
  const map = readPlacement(game, 'other_room')
  map.exits = [{ id: 'gate', cell: [2, 1], link: { room: wallRoom, exit: to } }]
  writeFileSync(file, JSON.stringify(map))
}

for (const check of ['reserve', 'delete']) test(`roomedit reads new incoming links before exit ${check}`, async () => {
  copyWallRoom(appDir, game)
  expect(createRoom(game, wallRoom, 'other_room', [8, 8], '옆 방')).toEqual({ ok: true })
  await restart()
  await openWallRoom()
  await roomButton('출입구').click()
  if (check === 'reserve') linkFromOtherRoom('exit_1')
  await wallClick([2, 0])
  await expect.poll(() => wallDraft().exits.length).toBe(1)
  if (check === 'reserve') {
    expect(wallDraft().exits[0].id).toBe('exit_2')
    return
  }
  linkFromOtherRoom('exit_1')
  await roomButton('출입구 빼기').click()
  await expect.poll(() => wallDraft().exits.length).toBe(0)
  await expect(room().getByText(/「옆 방」에서 오던 길 끊김/)).toBeVisible({ timeout: 3000 })
})

test('roomedit checks a queued new exit again at save time and keeps its draft', async () => {
  copyWallRoom(appDir, game)
  expect(createRoom(game, wallRoom, 'other_room', [8, 8], '옆 방')).toEqual({ ok: true })
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  const release = await holdFirstWallSave()
  try {
    await wallClick([3, 3])
    await expect.poll(() => wallDraft().walls[3][3]).toBe('gray_wall')
    await roomButton('출입구').click()
    await wallClick([2, 0])
    await expect(roomButton('출입구 빼기')).toBeVisible()
    linkFromOtherRoom('exit_1')
  } finally {
    await release()
  }
  await expect(room().getByText(/exit_1.*다른 방 연결이 쓰는 이름/)).toBeVisible({ timeout: 3000 })
  expect(wallDraft().exits).toHaveLength(0)
  const drafts = join(game, '.workbench/room-drafts')
  const file = readdirSync(drafts).find(file => file.startsWith(wallRoom + '--'))!
  expect(JSON.parse(readFileSync(join(drafts, file), 'utf8')).placement.exits[0].id).toBe('exit_1')
})

test('previews wall strokes and saves on release, undoes them, and keeps existing walls and exits when surrounding a room', async ({}, testInfo) => {
  copyWallRoom(appDir, game)
  await restart()
  await openWallRoom()
  const originalMap = join(registeredRoomPath(game, wallRoom), 'map.json')
  const original = readFileSync(originalMap)
  await roomButton('벽').click()
  await expect(choose('벽 세트')).toHaveAttribute('data-value', 'gray_wall')
  await page.mouse.move(...await cell(wallSettings, [3, 3]))
  await page.mouse.down()
  // Read the saved cell to check the fallback after the stroke.
  await expect.poll(() => wallDraft().wallPieces[3][3]).toBe(-1)
  await page.mouse.move(...await cell(wallSettings, [5, 3]))
  await page.mouse.up()
  await expect.poll(() => wallDraft().wallPieces[3].slice(3, 6)).toEqual([0, 0, 4])
  await roomButton('되돌리기').click()
  await expect.poll(() => wallDraft().walls[3].slice(3, 6)).toEqual([null, null, null])
  await roomButton('다시 하기').click()
  await expect.poll(() => wallDraft().walls[3].slice(3, 6)).toEqual(['gray_wall', 'gray_wall', 'gray_wall'])
  await roomButton('낮은 벽').click()
  await wallClick([1, 0])
  await roomButton('출입구').click()
  await wallClick([2, 0])
  await expect.poll(() => wallDraft().exits[0]?.cell).toEqual([2, 0])
  await roomButton('벽').click()
  await roomButton('방 둘레에 벽 두르기').click()
  await expect.poll(() => wallDraft().walls[7][7]).toBe('gray_wall:low')
  expect(wallDraft().walls[0]).toEqual(['gray_wall', 'gray_wall:low', null, ...Array(5).fill('gray_wall')])
  for (const row of wallDraft().walls.slice(1, 7)) {
    expect([row[0], row[7]]).toEqual(['gray_wall', 'gray_wall:low'])
  }
  expect(wallDraft().walls[7]).toEqual(['gray_wall', ...Array(7).fill('gray_wall:low')])
  expect(wallDraft().pass[0][2]).toBe('.')
  await roomButton('벽 지우기').click()
  await wallClick([4, 3])
  await expect.poll(() => wallDraft().wallPieces[3].slice(3, 6)).toEqual([3, -1, 3])
  const saved = wallDraft()

  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  expect(wallDraft()).toEqual(saved)
  await expect(room().getByRole('button', { name: /블록 조각으로 대신 그린 벽 \d+칸/ })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('quarter-wall-regression.png') })
  expect(readFileSync(originalMap)).toEqual(original)

  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await form.getByLabel('둘레 벽도 이어받기').check()
  await fillRoomFile(form, 'wall_room_copy')
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await expect(room().getByText(`${wallRoom} 2`, { exact: true })).toBeVisible()
  const copy = readPlacement(game, 'wall_room_copy')
  expect(copy.walls[0][2]).toBe('gray_wall:low')
  expect(copy.exits).toEqual([])
  expect(wallDraft().exits[0]?.cell).toEqual([2, 0])
})

test('shows saved walls in terrain and pass tools when a v1 room has only a registered preview', async () => {
  copyWallRoom(appDir, game)
  const wall = registeredRoomPath(game, 'gray_wall')
  const metadata = join(wall, 'wall.json')
  const original = JSON.parse(readFileSync(metadata, 'utf8'))
  writeFileSync(metadata, JSON.stringify({
    ...original, tileSize: 16, tileWidth: 16, tileHeight: 8,
    high: { ...original.high, height: 32 }, low: { ...original.low, height: 4 }
  }))
  for (const [name, height] of [['walls.png', 40], ['walls-low.png', 12]] as const) {
    const png = new PNG({ width: 96, height })
    for (let i = 0; i < png.data.length; i += 4) png.data.set([137, 77, 71, 255], i)
    writeFileSync(join(wall, name), PNG.sync.write(png))
  }
  await restart()
  await openLegacy()
  await openTerrain()
  await expect(appBoard().locator('.room-original')).toBeVisible()
  await roomButton('통행').click()
  await expect(appBoard().locator('.room-original')).toBeVisible()
  await openLayers()
  await passLayer().click()
  await expect(room().getByText('통행 기호와 닫힌 경계 레이어 숨김')).toBeVisible()
  await expect(layerDock().locator('summary')).toHaveText('레이어')
  await passLayer().click()
  await closeLayers()
  await roomButton('벽').click()
  await expect(choose('벽 세트')).toHaveAttribute('data-value', 'gray_wall')
  const wallPixel = async () => {
    const [x, y] = await placementDragPoint(oldSettings, [4, 4])
    // The blocked rock at [1, 1] draws a passage mark over the wall's centerline.
    const clip = { x: Math.floor(x + 5), y: Math.floor(y - 26), width: 1, height: 1 }
    return rgba(PNG.sync.read(await page.screenshot({ clip, scale: 'css' })), 0, 0)
  }
  const unpainted = await wallPixel()
  await page.mouse.click(...await cell(oldSettings, [4, 4]))
  await expect.poll(() => readPlacement(game, legacyRoom).walls[4][4]).toBe('gray_wall')
  expect(readPlacement(game, legacyRoom).pass[1][1]).toBe('#')
  const painted = await wallPixel()
  expect(painted).not.toEqual(unpainted)

  await restart()
  await list()
  await openLegacy()
  await openList(/^알아 둘 것$/)
  for (const tool of ['지형', '통행']) {
    await roomButton(tool).click()
    await expect(appBoard().locator('.room-original')).toHaveCount(0)
    await expect(room().locator('.room-reference')).toBeVisible()
    if (tool === '통행') {
      await openLayers()
      await expect(passLayer()).toHaveAttribute('aria-pressed', 'true')
      await closeLayers()
    }
    // The tool overlays can tint the wall. Its red channel still stands out from the other channels.
    const [red, green, blue, alpha] = await wallPixel()
    expect(red - Math.max(green, blue)).toBeGreaterThan(25)
    expect(alpha).toBe(255)
  }
})

test('names registered wall sets excluded by tile size or view', async () => {
  copyWallRoom(appDir, game)
  const source = registeredRoomPath(game, 'gray_wall')
  for (const [name, mismatch] of [['small_wall', { tileSize: 16 }], ['side_wall', { view: 'side' }]] as const) {
    const folder = registeredRoomPath(game, name)
    cpSync(source, folder, { recursive: true })
    const metadata = join(folder, 'wall.json')
    writeFileSync(metadata, JSON.stringify({ ...JSON.parse(readFileSync(metadata, 'utf8')), ...mismatch }))
  }
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  await expect(choose('벽 세트')).toHaveAttribute('data-value', 'gray_wall')
  await expect(room().getByText('small_wall · 한 칸 크기가 방과 다릅니다.', { exact: true })).toBeVisible()
  await expect(room().getByText('side_wall · 시점이 방과 다릅니다.', { exact: true })).toBeVisible()
})

test('recovers a wall and its neighbor after the app is killed before saving', async () => {
  copyWallRoom(appDir, game)
  const registered = join(registeredRoomPath(game, wallRoom), 'map.json')
  const original = readFileSync(registered)
  await restart()
  await openWallRoom()
  await pickAsset('test_prop')
  await wallClick([2, 2])
  await expect.poll(() => wallDraft().props[0]?.name).toBe('test_prop')
  await roomButton('벽').click()
  await wallClick([3, 3])
  await expect.poll(() => wallDraft().wallPieces[3].slice(3, 5)).toEqual([3, -1])
  const fallback = room().getByRole('button', { name: fallbackLabel(1), exact: true })
  await fallback.click()
  await expect(fallback).toHaveAttribute('aria-pressed', 'true')
  await expect(room().locator('.room-cell.fallback')).toHaveCount(1)
  await fallback.click()
  await expect(room().locator('.room-cell.fallback')).toHaveCount(0)
  if (!app) throw new Error('Electron is not running')
  await app.evaluate(({ ipcMain }, channel) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => new Promise(() => {}))
  }, IPC.makerRoomSave)
  await wallClick([4, 3])
  await expect(room().locator('.read-bar').getByText('작업 파일 저장 중…', { exact: true })).toBeVisible()
  await expect(fallback).toHaveCount(0)
  expect(wallDraft().wallPieces[3].slice(3, 5)).toEqual([3, -1])
  const process = app.process()
  const exited = once(process, 'exit')
  process.kill('SIGKILL')
  await exited
  app = null

  await launch()
  await openWallRoom()
  await roomButton('작업 초안 복구').click()
  await expect.poll(() => wallDraft().wallPieces[3].slice(3, 5)).toEqual([0, 4])
  expect(wallDraft().walls[3].slice(3, 5)).toEqual(['gray_wall', 'gray_wall'])
  expect(wallDraft().props).toMatchObject([{ name: 'test_prop', x: 2, y: 2 }])
  expect(readFileSync(registered)).toEqual(original)
})

for (const [tool, importLabel] of [['출입구', '문틀 소품 가져오기'], ['벽', '벽 세트 가져오기']] as const) {
  test(`opens aixel import from the ${tool} tool and returns to the same room`, async () => {
    await openLegacy()
    await roomButton(tool).click()
    await roomButton(importLabel).click()
    await expect(page.getByText('aixel에서 가져오기', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '방 편집으로 돌아가기' }).click()
    await expect(roomButton(tool)).toHaveAttribute('aria-pressed', 'true')
    await expect(room().getByRole('heading', { name: legacyRoom, exact: true })).toBeVisible()
  })
}

test('explains disabled wall and exit tools and edits cells with the keyboard', async ({}, testInfo) => {
  for (const name of ['extra_rock', 'draft_cave_rock']) {
    const file = join(registeredRoomPath(game, name), 'prop.json')
    const meta = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify({ ...meta, footprint: [2, 1] }))
  }
  await openLegacy()
  await roomButton('벽').click()
  await expect(roomButton('높은 벽')).toBeDisabled()
  await expect(roomButton('방 둘레에 벽 두르기')).toBeDisabled()
  await expect(room().getByText('벽 세트 없음 · 기존 벽 지우기만')).toBeVisible()
  await expect(roomButton('벽 지우기')).toBeEnabled()
  await page.screenshot({ path: testInfo.outputPath('after-wall-disabled.png') })
  await roomButton('출입구').click()
  // No exit picked: no empty exit fields, only the way to bring in a frame (W60e).
  await expect(room().getByRole('group', { name: '문 그림' })).toHaveCount(0)
  await expect(choose('닫힌 문틀')).toHaveCount(0)
  await expect(roomButton('문틀 소품 가져오기')).toBeEnabled()

  copyWallRoom(appDir, game)
  const keyDir = registeredRoomPath(game, 'brass_key')
  mkdirSync(keyDir)
  writeFileSync(join(keyDir, 'item.json'), '{}')
  const key = new PNG({ width: 8, height: 8 })
  key.data.fill(255)
  writeFileSync(join(keyDir, 'brass_key.png'), PNG.sync.write(key))
  const names = { gray_wall: '서고의 오래된 회색 벽 세트', gray_door: '서고의 오래된 회색 나무 문 닫힘',
    gray_door_open: '서고의 오래된 회색 나무 문 열림' }
  for (const [id, displayName] of Object.entries(names)) {
    const file = join(registeredRoomPath(game, id), 'asset.json')
    const manifest = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { version: 1 }
    writeFileSync(file, JSON.stringify({ ...manifest, displayName }))
  }
  await restart()
  await openWallRoom()
  await roomButton('벽').press('Enter')
  await expect(choose('벽 세트').locator('[aria-pressed="true"]')).toHaveAccessibleName(names.gray_wall)
  await expect(roomCanvas()).toHaveAccessibleDescription(/벽 칠하기 · 칸을 누르거나 끌기/)
  await roomCanvas().focus()
  await roomCanvas().press('ArrowRight')
  await roomCanvas().press('ArrowDown')
  await roomCanvas().press('Enter')
  await expect.poll(() => wallDraft().walls[1][1]).toBe('gray_wall')
  await page.screenshot({ path: testInfo.outputPath('after-wall.png') })

  await roomButton('출입구').press('Enter')
  await expect(roomCanvas()).toHaveAccessibleDescription(/벽이나 길의 칸을 누르면 문이 놓임/)
  await roomCanvas().focus()
  await roomCanvas().press('Enter')
  await expect(roomButton('왼쪽 위 문 · 출입구 · 칸 (0, 0)')).toBeVisible()
  await roomCanvas().press('ArrowDown')
  await roomCanvas().press('Enter')
  await expectPlaced(['왼쪽 위 문 · 출입구 · 칸 (0, 0)'])
  await roomButton('새 출입구').press('Enter')
  await roomCanvas().focus()
  await roomCanvas().press('ArrowDown')
  await roomCanvas().press('Enter')
  await expectPlaced(['왼쪽 위 문 1 · 출입구 · 칸 (0, 0)', '왼쪽 위 문 2 · 출입구 · 칸 (0, 1)'])
  // 「보기」 lies over the stage: it goes as soon as anything else is used, by key or by pointer.
  await openView()
  await roomButton('왼쪽 위 문 1 · 출입구 · 칸 (0, 0)').press('Enter')
  await expect(viewMenu()).not.toHaveAttribute('open')
  await expect(room().getByRole('button', { name: '문틀 소품 가져오기' })).toBeVisible()
  await openPickedDetail(room())
  expect(await choose('닫힌 문틀').locator('[title$=" · 출입구 문틀"]').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))).toEqual([names.gray_door, names.gray_door_open])
  for (const [field, id] of [['닫힌 문틀', 'gray_door'], ['열린 문틀', 'gray_door_open']] as const) {
    await openPickedDetail(room())
    await pickFrom(choose(field), id)
    await expect(choose(field).locator('[aria-pressed="true"]')).toHaveAccessibleName(names[id])
    await expect(choose(field)).toHaveAttribute('data-value', id)
  }
  await expect(room().getByRole('group', { name: '문 그림' }).getByRole('button', { name: '열림', exact: true })).toBeEnabled()
  await roomButton('출입구 옮기기').press('Enter')
  await expect(roomCanvas()).toHaveAccessibleDescription(/출입구 옮기기 · 빈 칸 고르기/)
  await roomCanvas().press('Escape')
  await expect(roomButton('출입구 옮기기')).toHaveAttribute('aria-pressed', 'false')
  await roomButton('출입구 옮기기').press('Enter')
  await roomCanvas().focus()
  await roomCanvas().press('ArrowRight')
  await roomCanvas().press('Enter')
  await expectPlaced(['오른쪽 위 문 · 출입구 · 칸 (1, 0)', '왼쪽 위 문 · 출입구 · 칸 (0, 1)'])
  await expect.poll(() => wallDraft().exits).toEqual([
    { id: 'exit_1', cell: [1, 0], frame: 'gray_door', openFrame: 'gray_door_open' },
    { id: 'exit_2', cell: [0, 1] }
  ])
  await room().getByRole('group', { name: '문 그림' }).getByRole('button', { name: '열림', exact: true }).click()
  await pickFrom(choose('열리는 때'), 'key')
  const pictures = room().getByRole('group', { name: '문 그림' })
  await expect(pictures.getByRole('button', { name: '잠김' })).toBeEnabled()
  await expect(choose('잠긴 문틀').locator('[aria-pressed="true"]')).toHaveAccessibleName('그림 없음')
  await pictures.getByRole('button', { name: '잠김' }).click()
  await expect(pictures.getByRole('button', { name: '잠김' })).toHaveAttribute('aria-pressed', 'true')
  await openPickedDetail(room())
  await pickFrom(choose('잠긴 문틀'), 'gray_door')
  await expect.poll(() => wallDraft().exits).toEqual([
    { id: 'exit_1', cell: [1, 0], frame: 'gray_door', openFrame: 'gray_door_open', lockedFrame: 'gray_door', opens: 'key' },
    { id: 'exit_2', cell: [0, 1] }
  ])
  await page.screenshot({ path: testInfo.outputPath('after-exit.png') })
  await openView()
  await pictures.getByRole('button', { name: '열림', exact: true }).click()
  await expect(pictures.getByRole('button', { name: '열림', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(viewMenu()).not.toHaveAttribute('open')
  await roomButton('출입구 빼기').click()
  await expect.poll(() => wallDraft().exits.map(({ id }) => id)).toEqual(['exit_2'])
  await roomButton('새 출입구').click()
  await wallClick([3, 0])
  // A new door must not inherit the deleted door's incoming links.
  await expect.poll(() => wallDraft().exits).toEqual([
    { id: 'exit_2', cell: [0, 1] },
    { id: 'exit_3', cell: [3, 0] }
  ])
  await expect(pictures.getByRole('button', { name: '닫힘', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await roomButton('놓기').click()
  await pickAsset('brass_key')
  await wallClick([3, 3])
  await roomCanvas().press('Escape')
  const keyRole = picked().getByRole('button', { name: '열쇠', exact: true })
  await keyRole.click()
  await expect.poll(() => wallDraft().items?.[0]?.role).toBe('key')
  await keyRole.click()
  await expect.poll(() => wallDraft().items?.[0]).toMatchObject({ asset: 'brass_key' })
  await expect.poll(() => wallDraft().items?.[0]?.role).toBeUndefined()
})

test('reselects quarter-view door frames when moving an exit across walls', async () => {
  copyWallRoom(appDir, game)
  for (const [path, bytes] of Object.entries(topDoorFiles(1, wallSettings.tileSize))) {
    const [, name, file] = path.split('/')
    const destination = registeredRoomPath(game, name)
    mkdirSync(destination, { recursive: true })
    writeFileSync(join(destination, file), bytes)
  }
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  await roomButton('방 둘레에 벽 두르기').click()
  await expect.poll(() => wallDraft().walls[0][3]).toBe('gray_wall')
  await roomButton('출입구').click()
  await wallClick([3, 0])

  const frames = (side: 'up' | 'down') => ({
    frame: topDoorName(side, 'closed'), openFrame: topDoorName(side, 'open'), lockedFrame: topDoorName(side, 'locked'),
  })
  const expectExit = (point: Point, side: 'up' | 'down', open = topDoorName(side, 'open'), flipped?: boolean) =>
    expect.poll(() => wallDraft().exits).toEqual([
      { id: 'exit_1', cell: point, ...frames(side), openFrame: open, ...(flipped ? { frameFlip: true } : {}) },
    ])
  const move = async (point: Point) => {
    await roomButton('출입구 옮기기').click()
    await wallClick(point)
  }
  await expectExit([3, 0], 'up')
  const manualOpen = topDoorName('down', 'open')
  await openPickedDetail(room())
  await pickFrom(choose('열린 문틀'), manualOpen)
  await move([5, 0])
  await expectExit([5, 0], 'up', manualOpen)
  await move([7, 3])
  await expectExit([7, 3], 'down', undefined, true)
  await move([1, 0])
  await expectExit([1, 0], 'up')
})

test('explains the missing lock picture and lets the user pick the older frame', async () => {
  copyWallRoom(appDir, game)
  for (const [path, bytes] of Object.entries(topDoorFiles(1, wallSettings.tileSize))) {
    const [, name, file] = path.split('/')
    const destination = registeredRoomPath(game, name)
    mkdirSync(destination, { recursive: true })
    writeFileSync(join(destination, file), bytes)
  }
  const cells = Array.from({ length: 12 }, (_, index) => `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`)
  const closed = topDoorName('up', 'closed')
  const locked = topDoorName('up', 'locked')
  for (const [name, index, exportVersion] of [[closed, 0, 2], [locked, 1, 1]] as const) {
    writeFileSync(join(registeredRoomPath(game, name), '.workbench-registration'), JSON.stringify({
      kind: 'prop', source: { type: 'asset-tool', libraryId: 'door-library', assetId: cells[index], exportVersion },
      ...(name === closed ? { aixelDoorSet: { hasLocked: false, cells } } : {})
    }))
  }
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  await roomButton('방 둘레에 벽 두르기').click()
  await expect.poll(() => wallDraft().walls[0][3]).toBe('gray_wall')
  await roomButton('출입구').click()
  await wallClick([3, 0])
  await pickFrom(choose('열리는 때'), 'key')
  const note = room().getByText('이 벌에 잠김 그림 없음 · 직접 고르기')
  await openPickedDetail(room())
  await expect(choose('잠긴 문틀')).toHaveAttribute('data-value', closed)
  await expect(note).toBeVisible()
  await openPickedDetail(room())
  await pickFrom(choose('잠긴 문틀'), locked)
  await expect.poll(() => wallDraft().exits[0].lockedFrame).toBe(locked)
  await expect(note).toHaveCount(0)
})

test('keeps the placed list still and stays in the room when its save fails while 「그 방 열기」 waits (W60e reviews 3, 7)', async () => {
  copyWallRoom(appDir, game)
  // A second registered room without exits: a link to it waits for an exit placed there.
  const other = registeredRoomPath(game, 'quiet_hall')
  cpSync(registeredRoomPath(game, wallRoom), other, { recursive: true })
  const info = join(other, 'asset.json')
  writeFileSync(info, JSON.stringify({ ...JSON.parse(readFileSync(info, 'utf8')), displayName: '조용한 복도' }))
  await restart()
  await openWallRoom()
  await roomButton('출입구').press('Enter')
  await roomCanvas().focus()
  await roomCanvas().press('Enter')
  const placedCard = () => room().getByRole('region', { name: '방에 놓은 것', exact: true }).boundingBox()
  const placedBefore = await placedCard()
  await roomButton('왼쪽 위 문 · 출입구 · 칸 (0, 0)').press('Enter')
  await expect(room().locator('.read-bar').getByText('작업 파일 저장됨', { exact: true })).toBeVisible()
  if (!app) throw new Error('The app is missing')
  type Held = typeof globalThis & { failSave?: () => void }
  await app.evaluate(({ ipcMain }, channel) => {
    // Hold the next save until the button is pressed, then answer that it failed.
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => new Promise((resolve) => {
      (globalThis as Held).failSave = () => resolve({ ok: false, message: '시험용 저장 실패' })
    }))
  }, IPC.makerRoomSave)
  await openPickedDetail(room())
  await pickFrom(choose('이어지는 방'), { label: '조용한 복도' })
  // The picked card grows with the link fields; the list above it stays where it was (W60e review 7).
  expect(await placedCard()).toEqual(placedBefore)
  await roomButton('그 방 열기').click()
  await expect.poll(() => app?.evaluate(() => typeof (globalThis as Held).failSave)).toBe('function')
  // W96 clip review 1: the save status fits in the fixed bar.
  const saving = room().locator('.read-bar').getByText('작업 파일 저장 중…', { exact: true })
  await expect(saving).toBeInViewport({ ratio: 1 })
  expect(await saving.evaluate(textLines)).toBe(1)
  await app.evaluate(() => (globalThis as Held).failSave?.())
  await expect(room().getByText('시험용 저장 실패')).toBeVisible()
  await expect(roomButton('왼쪽 위 문 · 출입구 → 조용한 복도 · 칸 (0, 0)')).toBeVisible()
})

test('matches wall occlusion in the app and Godot and walks a player through a framed exit', async ({}, testInfo) => {
  test.setTimeout(120_000)

  copyWallRoom(appDir, game)
  cpSync(join(appDir, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  await wallClick([4, 4])
  await expect.poll(() => wallDraft().wallPieces[4][4]).toBe(3)

  const appCapture = async (name: string) => {
    await page.mouse.move(0, 0)
    // The room's pixels, without the bars and marks that lie over it.
    return PNG.sync.read(await appBoard().screenshot({ scale: 'css', style: '.room-stage-overlays, .room-sun, .room-corner, .room-hints { visibility: hidden !important }', path: testInfo.outputPath(`app-${name}.png`) }))
  }
  let version = 0
  const godotCapture = async (name: string, exit?: string) => {
    version++
    await tryInGodot(version)
    const image = testInfo.outputPath(`godot-${name}.png`)
    const output = await promisify(execFile)(godot, ['--path', game, '--resolution', '256x128', '--script', 'res://room-capture.gd', '--',
      `res://generated/rooms/${wallRoom}/${version}/room.tscn`, image, ...(exit ? [exit] : [])], { timeout: 30_000 })
    expect(output.stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
    return PNG.sync.read(readFileSync(image))
  }
  const point: Point = [128, 44]
  const before = await appCapture('wall')
  const wallColor = rgba(before, ...point)
  expect(wallColor[0]).toBeGreaterThan(100)
  expect(wallColor[0]).toBeLessThan(190)
  await roomButton('놓기').click()
  await pickAsset('test_prop')
  await wallClick([2, 5])
  await expect.poll(() => wallDraft().props[0]?.name).toBe('test_prop')
  const foot = roomPropFoot(wallDraft(), [2, 5], [1, 1])
  const floorPixel: Point = [foot[0], foot[1] + 2]
  const unchangedFloor = rgba(before, ...floorPixel)
  expectColor(rgba(await appCapture('prop-floor'), ...floorPixel), unchangedFloor)
  expectColor(rgba(await godotCapture('prop-floor'), ...floorPixel), unchangedFloor)
  const previewMap = JSON.parse(readFileSync(join(game, 'generated/rooms', wallRoom, String(version), 'map.json'), 'utf8'))
  expect(previewMap).not.toHaveProperty('shadowPalette')
  await pickAsset('wall_actor')
  await wallClick([4, 3])
  await expect.poll(() => wallDraft().actors[0]?.at).toEqual(roomCellFoot(wallSettings, [4, 3]))
  const moveActor = async (at: Point) => {
    const [x, y] = roomCellFoot(wallSettings, at)
    await setField('발밑 X', x)
    await setField('발밑 Y', y)
    await expect.poll(() => wallDraft().actors[0]?.at).toEqual([x, y])
  }
  const cases: { name: string; at: Point; ahead: boolean }[] = [
    { name: 'north', at: [4, 3], ahead: false },
    { name: 'east', at: [5, 4], ahead: true },
    { name: 'south', at: [4, 5], ahead: true },
    { name: 'west', at: [3, 4], ahead: false },
    { name: 'left', at: [3, 5], ahead: true },
    { name: 'right', at: [5, 3], ahead: true }
  ]
  for (const { name, at, ahead } of cases) {
    await moveActor(at)
    const appPixel = rgba(await appCapture(name), ...point)
    const godotPixel = rgba(await godotCapture(name), ...point)
    expectColor(appPixel, ahead ? wallActorColor : wallColor)
    expectColor(godotPixel, ahead ? wallActorColor : silhouetteOver(wallColor))
  }

  await moveActor([5, 5])
  await setRole('주인공 시작')
  await roomButton('벽').click()
  await wallClick([6, 4])
  await wallClick([6, 3])
  await roomButton('출입구').click()
  await wallClick([6, 4])
  await openPickedDetail(room())
  await pickFrom(choose('닫힌 문틀'), 'gray_door')
  await openPickedDetail(room())
  await pickFrom(choose('열린 문틀'), 'gray_door_open')
  await expect.poll(() => wallDraft().exits[0]).toEqual({ id: 'exit_1', cell: [6, 4], frame: 'gray_door', openFrame: 'gray_door_open' })
  expect(wallDraft().walls[4][6]).toBeNull()
  expect(wallDraft().wallPieces[3][6]).toBe(1)
  expect(wallDraft().pass[4][6]).toBe('.')
  const doorPixel: Point = [164, 55]
  const shut = await appCapture('door-closed')
  const [red, green, blue] = rgba(shut, ...doorPixel)
  expect(red).toBeGreaterThan(green)
  expect(green).toBeGreaterThan(blue)
  // Play text calls an exit the editor named exit_1 plain 「문」 (room_links.gd door_name, W60f review 8).
  const scene = await godotCapture('door-closed', '문')
  // An exit with no condition starts open in play in every view (W60g), so the doorway shows the player as it is.
  // A door frame is a prop: no silhouette covers the player through it or tints the frame in front of it.
  expect(rgba(scene, ...doorPixel)).toEqual(wallActorColor)
  expect(rgba(scene, 146, 55)).toEqual([238, 183, 77, 255])
  await room().getByRole('group', { name: '문 그림' }).getByRole('button', { name: '열림', exact: true }).click()
  expect(rgba(await appCapture('door-open'), ...doorPixel)).not.toEqual(rgba(shut, ...doorPixel))
  await openPickedDetail(room())
  await pickFrom(choose('닫힌 문틀'), '')
  await openPickedDetail(room())
  await pickFrom(choose('열린 문틀'), '')
  await expect.poll(() => wallDraft().exits[0]).toEqual({ id: 'exit_1', cell: [6, 4] })
  expect(wallDraft().wallPieces[3][6]).toBe(3)
  expect(wallDraft().pass[4][6]).toBe('.')
  // A dimmer room is saved with the map and darkens the stage the same way Godot's CanvasModulate does.
  const bright = rgba(await appCapture('bright'), ...doorPixel)
  await setBrightness('50')
  await expect.poll(() => wallDraft().brightness).toBe(50)
  const dim = rgba(await appCapture('dim'), ...doorPixel)
  for (let c = 0; c < 3; c++) expect(Math.abs(dim[c] - Math.round(bright[c] / 2))).toBeLessThanOrEqual(1)
  await setBrightness('100')
  await expect.poll(() => wallDraft().brightness).toBeUndefined()
})

test('keeps the light prop details within its button in a crowded placed list', async () => {
  copyWallRoom(appDir, game)
  const propFile = join(registeredRoomPath(game, 'test_prop'), 'prop.json')
  const mapFile = join(registeredRoomPath(game, wallRoom), 'map.json')
  writeFileSync(propFile, JSON.stringify({ ...JSON.parse(readFileSync(propFile, 'utf8')),
    light: { color: '#ffc773', radius: 96, at: [12, 8] } }))
  const map = JSON.parse(readFileSync(mapFile, 'utf8')) as MapOutput
  map.props = Array.from({ length: 20 }, (_, order) => ({ name: 'test_prop', x: order % 6 + 1, y: 1 + Math.floor(order / 6), order }))
  writeFileSync(mapFile, JSON.stringify(map))

  await restart()
  await card('registered', wallRoom).click()
  await openRoomTab()
  await page.addStyleTag({ content: '.room-props { width: 120px; flex: 0 0 120px }' })
  const item = placed().filter({ hasText: '빛' }).first()
  await expect(item).toBeVisible()
  expect(await item.evaluate((button) => {
    const detail = button.querySelector('.room-position')!.getBoundingClientRect()
    const border = button.getBoundingClientRect()
    return detail.top >= border.top && detail.bottom <= border.bottom
  })).toBe(true)
})

test('scatters registered floor variants and matches the saved room and Godot', async ({}, testInfo) => {
  test.setTimeout(120_000)

  copyRegistrationSnapshot('quarter', game, ['assets/characters', 'palettes', '.workbench/settings.json'])
  writeFileSync(join(game, 'project.godot'), [
    '[application]', 'config/name="Floor test"', '[display]', 'window/size/viewport_width=448',
    'window/size/viewport_height=224', 'window/dpi/allow_hidpi=false', '[rendering]',
    'renderer/rendering_method="gl_compatibility"'
  ].join('\n') + '\n')
  cpSync(join(appDir, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
  const name = 'stone_floor_variants'
  const openRoomFloor = async (id: string, kind: 'make' | 'registered') => {
    await list()
    await card(kind, id).click()
    if (kind === 'registered') await openRoomTab()
    await openTerrain()
  }
  const floorImage = async (file: string) => {
    // The room floor is the bitmap at the board origin; the outside-floor margin canvas comes before it.
    const url = await room().locator('canvas.room-bitmap[style*="left: 0px"][style*="top: 0px"]').first()
      .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
    const bytes = Buffer.from(url.split(',')[1], 'base64')
    writeFileSync(testInfo.outputPath(file), bytes)
    return PNG.sync.read(bytes)
  }

  await restart()
  await openRoomFloor('hall_room', 'registered')
  await copyRoom()
  const copy = page.getByRole('form', { name: '이 방으로 새 방' })
  await fillRoomFile(copy, name)
  await copy.getByLabel('화면 이름').fill(name)
  await copy.getByRole('button', { name: '새 방 만들기' }).click()
  await openTerrain()
  const [upper, lower] = readPlacement(game, name).terrains.map(({ id }) => id)
  await pickFrom(choose('타일셋'), 'hall_tiles')
  await pickFrom(choose('위 지형'), upper)
  await pickFrom(choose('아래 지형'), lower)
  await roomButton('연결').click()
  await expect.poll(() => readPlacement(game, name).tilesets).toEqual([{ name: 'hall_tiles', upper, lower }])
  await expect(roomButton('바닥 무늬 다시 섞기')).toHaveCount(0)
  const before = await floorImage('floor-before.png')

  const original = registeredRoomPath(game, 'hall_tiles')
  await expect(room().getByText('바닥 변형 없음', { exact: true })).toBeVisible()
  await roomButton('돌 바닥 타일 열기').click()
  await expect(page.getByRole('heading', { name: '돌 바닥 타일', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'aixel로 옮기기', exact: true })).toBeEnabled()

  const weights = { upper: [6, 1, 1, 1, 1], lower: [6, 1, 1, 1, 1] }
  const metadata = JSON.parse(readFileSync(join(original, 'tileset.json'), 'utf8'))
  const variants = { file: 'variants.png', upper: 4, lower: 4, weights }
  const bytes = tileImage(metadata.tileWidth * 8, metadata.tileHeight)
  const bundle = publishTileBundle(testInfo.outputPath('library'), 'tileset', 1, {
    'tiles.png': readFileSync(join(original, 'tiles.png')),
    'lower.png': metadata.lower ? readFileSync(join(original, metadata.lower)) : tileImage(metadata.tileWidth, metadata.tileHeight),
    'tileset.json': tileJson({ ...metadata, variants }),
    'variants.png': bytes
  }, { materials: { upper: { source: 'words', description: '서고 바닥' }, lower: { source: 'words', description: '흙' } } })
  const imported = importAixelBundle(bundle, game)
  expect(imported.status).toBe('installed')
  expect(readFileSync(join(game, imported.dir, variants.file))).toEqual(bytes)
  await restart()
  await openRoomFloor(name, 'make')
  await pickFrom(choose('타일셋'), 'hall_tiles')
  await roomButton('쓰지 않음').click()
  const tileset = basename(imported.dir)
  await pickFrom(choose('타일셋'), tileset)
  await pickFrom(choose('위 지형'), upper)
  await pickFrom(choose('아래 지형'), lower)
  await roomButton('연결').click()
  await expect.poll(() => readPlacement(game, name).tilesets).toEqual([{ name: tileset, upper, lower }])

  const run = promisify(execFile)
  const seed = readPlacement(game, name).seed
  const seeded = await floorImage('floor-seed-start.png')
  await roomButton('바닥 무늬 다시 섞기').click()
  await expect.poll(() => readPlacement(game, name).seed).toBe((seed + 1) >>> 0)
  const shuffled = await floorImage('floor-seed-next.png')
  await roomButton('바닥 무늬 다시 섞기').click()
  await expect.poll(() => readPlacement(game, name).seed).toBe((seed + 2) >>> 0)
  const after = await floorImage('floor-after.png')
  expect(shuffled.data.equals(seeded.data)).toBe(false)
  expect(after.data.equals(seeded.data)).toBe(false)
  expect(after.data.equals(shuffled.data)).toBe(false)
  expect(after.data.equals(before.data)).toBe(false)
  await openRoomFloor(name, 'make')
  expect((await floorImage('floor-reopened.png')).data.equals(after.data)).toBe(true)

  // A locked room (the 작업 초안 충돌 panel waits) saves nothing, 바닥 무늬 다시 섞기 included: a save there would move the
  // revision the panel's choices send, and main would refuse them.
  const unlocked = readPlacement(game, name)
  const shuffledDraft = await page.evaluate(({ base, name, session }) =>
    window.wb.makerRoomDraft('room', name, session, { ...base, exits: [{ id: 'mine', cell: [2, 2] }] }, base),
  { base: unlocked, name, session: randomUUID() })
  if (!shuffledDraft.ok) throw new Error(shuffledDraft.message)
  writeFileSync(placementPath(game, name), JSON.stringify({ ...unlocked, exits: [{ id: 'saved', cell: [2, 2] }] }))
  await openRoomFloor(name, 'make')
  await roomButton('작업 초안 복구').click()
  const conflict = room().getByRole('region', { name: '작업 초안 충돌' })
  await expect(conflict).toBeVisible()
  await openTerrain()
  await expect(roomButton('바닥 무늬 다시 섞기')).toBeDisabled()
  await conflict.getByRole('button', { name: /^저장된/ }).first().click()
  await expect(conflict).toHaveCount(0)
  writeFileSync(placementPath(game, name), JSON.stringify(unlocked))
  await openRoomFloor(name, 'make')

  const placement = readPlacement(game, name)
  const pure = new Map<string, { side: 'upper' | 'lower'; index: number }>()
  let pairs = 0, repeated = 0
  for (let y = 1; y < placement.size[1]; y++) {
    for (let x = 1; x < placement.size[0]; x++) {
      const id = placement.terrain[y][x]
      if (![placement.terrain[y - 1][x - 1], placement.terrain[y - 1][x], placement.terrain[y][x - 1]].every((neighbor) => neighbor === id)) continue
      const side = id === upper ? 'upper' : 'lower'
      const index = chooseTilesetVariant(placement.seed, x, y, variants.weights[side])
      for (const prior of [pure.get(`${x - 1},${y}`), pure.get(`${x},${y - 1}`)]) {
        if (prior?.side !== side) continue
        pairs++
        if (prior.index === index) repeated++
      }
      pure.set(`${x},${y}`, { side, index })
    }
  }
  expect(pairs).toBeGreaterThan(0)
  expect(repeated / pairs).toBeLessThanOrEqual(0.5)
  console.log(`Pure neighbor repeats: ${pairs}/${pairs} → ${repeated}/${pairs}, seed ${placement.seed}`)

  await roomButton('출입구').click()
  const quarter: MapSettings = { ...oldSettings, tileSize: 32 }
  await page.mouse.click(...await cell(quarter, [0, 0]))
  await expect.poll(() => readPlacement(game, name).exits.length).toBe(1)
  await tryInGodot(1, undefined, true)
  const scene = `generated/rooms/${name}/1`
  const sceneGround = PNG.sync.read(readFileSync(join(game, scene, 'map-ground.png')))
  // The saved ground leaves the outside of the room transparent; the stage and Godot draw the darker outside floor there
  // (docs/design/light-height/design.md 3-3), so only the room's own pixels must match.
  let outside = 0, groundMismatched = 0
  for (let i = 0; i < after.data.length; i += 4) {
    if (sceneGround.data[i + 3] === 0) outside++
    else if (!sceneGround.data.subarray(i, i + 4).equals(after.data.subarray(i, i + 4))) groundMismatched++
  }
  expect(outside).toBeGreaterThan(0)
  expect(groundMismatched).toBe(0)
  const capture = testInfo.outputPath('floor-godot.png')
  const output = await run(godot, ['--path', game, '--resolution', '448x224', '--script', 'res://room-capture.gd', '--',
    `res://${scene}/room.tscn`, capture], { timeout: 30_000 })
  expect(output.stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
  const godotImage = PNG.sync.read(readFileSync(capture))
  expect([godotImage.width, godotImage.height]).toEqual([after.width, after.height])
  let compared = 0, mismatched = 0
  for (let i = 0; i < after.data.length; i += 4) {
    if (after.data[i + 3] !== 255) continue
    compared++
    if (!godotImage.data.subarray(i, i + 4).equals(after.data.subarray(i, i + 4))) mismatched++
  }
  console.log(`Godot ground: ${mismatched}/${compared} mismatched pixels`)
  expect(mismatched).toBe(0)

  await roomButton('통행 확인').click()
  await publish().click()
  await confirmPublish().click()
  const registered = registeredRoomPath(game, name)
  const previewFile = join(registered, 'map-preview.png')
  await expect.poll(() => existsSync(previewFile)).toBe(true)
  const savedGround = PNG.sync.read(readFileSync(join(registered, 'map-ground.png')))
  expect([savedGround.width, savedGround.height]).toEqual([sceneGround.width, sceneGround.height])
  expect(savedGround.data.equals(sceneGround.data)).toBe(true)
  // The preview fills the transparent margin with the outside floor.
  const preview = PNG.sync.read(readFileSync(previewFile))
  expect([preview.width, preview.height]).toEqual([after.width, after.height])
  let previewMismatched = 0
  for (let i = 0; i < after.data.length; i += 4) {
    if (after.data[i + 3] === 255 && !preview.data.subarray(i, i + 4).equals(after.data.subarray(i, i + 4))) previewMismatched++
  }
  expect(previewMismatched).toBe(0)
})

test('replaces an old game add-on beside the refusal and puts the dimmed room in', async () => {
  copyWallRoom(appDir, game)
  // The game's map.gd is the first app version: no LIGHT_API, so a dimmed room is refused (W6 flow check 4, block 2).
  const source = join(appDir, '../godot/addons/workbench_play')
  const loader = join(game, 'addons/workbench_play/map.gd')
  const first = (await promisify(execFile)('git', ['-C', source, 'log', '--format=%H', '--', 'map.gd'])).stdout.trim().split('\n').at(-1)
  const old = (await promisify(execFile)('git', ['-C', source, 'show', `${first}:./map.gd`])).stdout
  writeFileSync(loader, old)
  await restart()
  await openWallRoom()
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await fillRoomFile(form, blank)
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await setBrightness('50')
  await expect.poll(() => readPlacement(game, blank).brightness).toBe(50)
  await publish().click()
  await confirmPublish().click()
  const review = room().getByRole('region', { name: '등록 미리보기' })
  // Setting the brightness also keeps the empty space's colour (W159 I3), which this add-on cannot read either.
  await expect(review).toContainText('이 방에 정한 값(빈 곳의 색')
  await expect(review).toContainText('바꿀 파일 1개map.gd')
  await review.getByRole('button', { name: '앱 것으로 바꾸기', exact: true }).click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  expect(readFileSync(loader, 'utf8')).toBe(readFileSync(join(source, 'map.gd'), 'utf8'))
  const backups = join(game, '.workbench/addon-backups')
  expect(readdirSync(backups)).toHaveLength(1)
  const backup = readdirSync(backups)[0]
  expect(readFileSync(join(backups, backup, 'workbench_play/map.gd'), 'utf8')).toBe(old)
  // The header says the add-on changed, where the old one is and how to put it back (Opus review P2-1).
  await expect(room().locator('.screen-head')).toContainText(`애드온을 앱 것으로 바꿈 · 바꾸기 전 애드온 · .workbench/addon-backups/${backup}/workbench_play · 되돌리려면`)
  expect(JSON.parse(readFileSync(join(registeredRoomPath(game, blank), 'map.json'), 'utf8')).brightness).toBe(50)
})

test('imports, drags and previews a smooth room picture as the camera moves', async () => {
  await openLegacy()
  const path = join(root, 'Far Shelves.png')
  const pictureImage = new PNG({ width: 80, height: 40 })
  pictureImage.data.fill(180)
  const bytes = PNG.sync.write(pictureImage)
  writeFileSync(path, bytes)
  await app?.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, path)

  await room().getByRole('button', { name: '방 그림', exact: true }).click()
  await room().getByRole('button', { name: '그림 가져오기' }).click()
  await openDetail()
  await expect(stageValue('가로 크기')).toHaveText('80×40px')
  await setValue('가로 크기', 32)
  await expect(picked().getByRole('button', { name: '매끄럽게', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await setValue('움직이는 빠르기', 0.5)
  await setValue('왼쪽 X', 16)
  await setValue('위쪽 Y', 8)
  await expect(stageValue('가로 크기')).toHaveText('32×16px')

  const handle = room().locator('.room-picture-handle')
  const box = await handle.boundingBox()
  if (!box) throw new Error('The room picture handle is missing')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 6, box.y + box.height / 2 - 3, { steps: 4 })
  await page.mouse.up()
  await expect(stageValue('왼쪽 X')).toHaveText('X 22')
  await expect(stageValue('위쪽 Y')).toHaveText('Y 5')
  const bitmap = room().locator('canvas[data-picture="far-shelves"]')
  await expect(bitmap).toHaveCSS('left', '22px')
  await expect(bitmap).toHaveCSS('width', '32px')

  await setCamera(true)
  await setValue('화면 X', 6)
  await setValue('화면 Y', -4)
  await expect(bitmap).toHaveCSS('left', '19px')
  await expect(bitmap).toHaveCSS('top', '7px')
  expect(await bitmap.evaluate((canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getImageData(16, 8, 1, 1).data[3])).toBe(180)
  await setCamera(false)
  await picked().getByRole('button', { name: '앞에 두기', exact: true }).click()
  // A picture in front keeps its speed, up to 2.5 times the room's (W159 I4).
  await setValue('움직이는 빠르기', 3)
  await setCamera(true)
  await expect(bitmap).toHaveCSS('left', '7px')
  await expect.poll(() => readPlacement(game, legacyRoom).pictures).toEqual([{
    id: 'far-shelves', file: 'pictures/far-shelves.png', at: [22, 5], display: 'smooth', resolution: 2.5, layer: 'front', order: 0, parallax: 2.5, lit: true
  }])
  expect(readFileSync(join(placementPath(game, legacyRoom), '../pictures/far-shelves.png'))).toEqual(bytes)
})

test('a large room picture gets a resolution suggestion and is counted before registration', async () => {
  rmSync(join(game, 'addons/workbench_play'), { recursive: true })
  await openLegacy()
  const [width, height] = mapCanvas(readPlacement(game, legacyRoom))
  const path = join(root, 'Wide Background.png')
  const image = new PNG({ width: width * 2, height: height * 2 })
  image.data.fill(180)
  writeFileSync(path, PNG.sync.write(image))
  await app?.evaluate(({ dialog }, file) => {
    const show = dialog.showOpenDialog
    dialog.showOpenDialog = (() => {
      dialog.showOpenDialog = show
      return Promise.resolve({ canceled: false, filePaths: [file] })
    }) as typeof dialog.showOpenDialog
  }, path)
  await room().getByRole('button', { name: '방 그림', exact: true }).click()
  await expect(room().getByRole('button', { name: '앱의 애드온 넣기' })).toBeVisible()
  await addonSummary().click()
  await expect(room().getByText(/방 그림을 게임에서 쓰려면 실행 애드온 필요/)).toBeVisible()
  await addonSummary().click()
  await room().getByRole('button', { name: '그림 가져오기' }).click()
  await openDetail()
  await expect(stageValue('가로 크기')).toHaveText(`${width}×${height}px`)
  await expect.poll(() => readPlacement(game, legacyRoom).pictures?.[0]).toMatchObject({ display: 'smooth', resolution: 2 })
  await roomButton('통행 확인').click()
  await republish().click()
  await expect(republishDialog()).toContainText('그림 1장')
})

test('drags the selected background through an overlapping foreground', async () => {
  await openLegacy()
  const tools = room().getByRole('group', { name: '방 편집 도구' })
  await tools.getByRole('button', { name: '통행', exact: true }).click()
  const brush = room().getByRole('heading', { name: '통행 붓' })
  await expect(brush).toBeVisible()
  await tools.getByRole('button', { name: '방 그림' }).click()
  await expect(brush).toHaveCount(0)

  const picture = new PNG({ width: 40, height: 24 })
  picture.data.fill(255)
  // W65d (c0493fe2): imported pictures are named 「그림 1」, 「그림 2」 by order, never by their file id.
  for (const [name, label] of [['background', '그림 1'], ['foreground', '그림 2']]) {
    const path = join(root, name + '.png')
    writeFileSync(path, PNG.sync.write(picture))
    await app?.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    }, path)
    await room().getByRole('button', { name: '그림 가져오기' }).click()
    await expect(room().getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-pressed', 'true')
  }
  await picked().getByRole('button', { name: '앞에 두기', exact: true }).click()

  await room().getByRole('button', { name: '그림 1', exact: true }).click()
  const box = await room().locator('.room-picture-handle[title="그림 2"]').boundingBox()
  if (!box) throw new Error('The foreground handle is missing')
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 8, y, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => readPlacement(game, legacyRoom).pictures?.map(({ id, at }) => ({ id, at })))
    .toEqual([{ id: 'background', at: [8, 0] }, { id: 'foreground', at: [0, 0] }])
})

test('keeps the layer dock view-only and the room tools reachable at 1100px', async () => {
  copyWallRoom(appDir, game, true)
  const installed = join(registeredRoomPath(game, wallRoom), 'map.json')
  const original = JSON.parse(readFileSync(installed, 'utf8')) as MapOutput
  writeFileSync(installed, JSON.stringify({ ...original,
    terrains: [...original.terrains, { id: 'ocher', name: '황토', color: '#a57942', pass: 'walk' }] }))
  await restart()
  await openWallRoom()
  await setBrightness('50')
  await expect.poll(() => wallDraft().brightness).toBe(50)
  await tryInGodot(1)
  const watched = [placementPath(game, wallRoom), join(game, 'generated/rooms', wallRoom, '1/room.tscn'),
    ...['asset.json', 'map.json', 'map-ground.png', 'map-preview.png'].map((file) => join(registeredRoomPath(game, wallRoom), file))]
  const before = watched.map(sha256File)
  const floor = appBoard().locator('.room-floor')
  const pixels = async () => [
    await floor.evaluate((element) => getComputedStyle(element).opacity),
    await floor.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL()),
  ]
  const defaultPixels = await pixels()
  await openLayers()
  await expect(layerDock().locator('summary')).toHaveText('레이어')
  await expect(layerDock().getByRole('slider', { name: '조명 미리보기 불투명도' })).toHaveValue('100')
  const light = layerDock().getByRole('slider', { name: '조명 미리보기 불투명도' })
  await light.press('Home')
  await expect.poll(pixels).not.toEqual(defaultPixels)
  await light.press('End')
  await expect.poll(pixels).toEqual(defaultPixels)
  await layerButton('지형 바닥').click()
  await expect.poll(pixels).not.toEqual(defaultPixels)
  await closeLayers()
  await openTerrain()
  await expect(room().getByText('지형 바닥 레이어 숨김')).toBeVisible()
  await openLayers()
  await expect(layerDock().locator('summary')).toHaveText('레이어 · 1개 숨김')
  await layerButton('지형 바닥').click()
  await expect(layerDock().locator('summary')).toHaveText('레이어')
  await expect.poll(pixels).toEqual(defaultPixels)
  await closeLayers()
  await app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 900))
  await expect.poll(() => page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([1100, 1100])
  await roomButton('통행').click()
  await expect(room().getByRole('heading', { name: '통행 붓' })).toBeVisible()
  await openLayers()
  await expect(layerDock().locator('summary')).toBeInViewport()
  await closeLayers()
  expect(watched.map(sha256File)).toEqual(before)
  for (const [width, point] of [[1100, [2, 2]], [1440, [3, 2]]] as const) {
    await app?.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 900), width)
    await expect.poll(() => page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([width, width])
    await openTerrain()
    const brush = roomButton('황토')
    const layer = layerButton('지형 바닥')
    const canvas = await roomCanvas().boundingBox()
    await openLayers()
    await layer.click()
    await layer.click()
    await closeLayers()
    expect(await roomCanvas().boundingBox()).toEqual(canvas)
    await brush.click()
    const oldTerrain = wallDraft().terrain[point[1]][point[0]]
    await wallClick([...point])
    await expect.poll(() => wallDraft().terrain[point[1]][point[0]]).not.toBe(oldTerrain)
    expect(await roomCanvas().boundingBox()).toEqual(canvas)
  }
})

test('selects a character behind a wall when the wall layer is hidden in a version 3 room', async () => {
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  await roomButton('높이').click()
  await page.mouse.click(...await raisedPoint([6.5, 2.5]))
  await expect.poll(() => mapHeight(wallDraft())?.heights[2][6]).toBe('1')
  await roomButton('벽').click()
  await page.mouse.click(...await raisedPoint([4.5, 4.5]))
  await expect.poll(() => wallDraft().walls[4][4]).not.toBeNull()
  await roomButton('놓기').click()
  await pickAsset('wall_actor')
  await page.mouse.click(...await raisedPoint([4.5, 3.5]))
  await expect.poll(() => wallDraft().actors[0]?.at).toEqual(roomCellFoot(wallSettings, [4, 3]))
  await roomCanvas().press('Escape')
  const footX = room().getByRole('button', { name: /^발밑 X · / })
  await expect(footX).toHaveCount(0)
  const board = await appBoard().boundingBox()
  if (!board) throw new Error('The room board is missing')
  const at: Point = [board.x + 128, board.y + 44]
  await page.mouse.click(...at)
  await expect(footX).toHaveCount(0)
  await openLayers()
  await layerButton('벽').click()
  await closeLayers()
  await page.mouse.click(...at)
  await openFine()
  await expect(footX).toHaveText(`X ${roomCellFoot(wallSettings, [4, 3])[0]}px`)
  await openLayers()
  const height = layerDock().getByRole('slider', { name: '높은 바닥·계단 불투명도' })
  const flatHint = room().getByText('높은 바닥은 「평면으로 보기」에서', { exact: true })
  await height.press('Home')
  await expect(flatHint).toBeVisible()
  await height.press('End')
  await expect(flatHint).toHaveCount(0)
})

test('selects every part of a visible game pixel on a half-scale character', async () => {
  copyWallRoom(appDir, game, true)
  const actor = registeredRoomPath(game, 'wall_actor')
  writeFileSync(join(actor, 'asset.json'), JSON.stringify({ version: 1, kind: 'character', gameScale: 0.5,
    motions: { idle: { frameWidth: 2, frameHeight: 2, frameCount: 1, anchor: [2, 2] } } }))
  const idle = new PNG({ width: 2, height: 2 })
  idle.data.set(wallActorColor, 12)
  writeFileSync(join(actor, 'idle.png'), PNG.sync.write(idle))

  await restart()
  await openWallRoom()
  await roomButton('놓기').click()
  await pickAsset('wall_actor')
  await page.mouse.click(...await raisedPoint([4.5, 3.5]))
  await expect.poll(() => wallDraft().actors[0]?.scale).toBe(0.5)
  await roomCanvas().press('Escape')
  await room().getByRole('group', { name: '방 배율' }).getByRole('button', { name: '4배', exact: true }).click()

  const sprite = appBoard().locator('canvas.room-bitmap[width="1"][height="1"]')
  await expect(sprite).toHaveCSS('width', '4px')
  expect(await sprite.evaluate((canvas: HTMLCanvasElement) =>
    [...canvas.getContext('2d')!.getImageData(0, 0, 1, 1).data])).toEqual(wallActorColor)
  const footX = room().getByRole('button', { name: /^발밑 X · / })
  for (const offset of [1, 3]) {
    await expect(footX).toHaveCount(0)
    await sprite.scrollIntoViewIfNeeded()
    const box = await sprite.boundingBox()
    if (!box) throw new Error('The half-scale actor is missing')
    await page.mouse.click(box.x + offset, box.y + offset)
    await openFine()
    await expect(footX).toHaveText(`X ${wallDraft().actors[0].at[0]}px`)
    await roomCanvas().press('Escape')
  }
})

test('resizes a room draft with undo, a deletion review and an edge anchor', async () => {
  // Cells may be written in a game's own code; without any there is nothing to move (W181).
  writeFileSync(join(game, 'game.gd'), 'extends Node\n')
  await openLegacy()
  const resize = { click: () => clickMore('방 크기 바꾸기') }
  const dialog = room().getByRole('dialog', { name: '방 크기 바꾸기' })
  const mode = dialog.getByLabel('크기를 바꾸는 방식')
  const apply = dialog.getByRole('button', { name: '크기 바꾸기', exact: true })
  const foldedMoves = () => room().locator('.room-resize-folded')
  const savedSize = () => expect.poll(() => readPlacement(game, legacyRoom).size)

  await openTerrain()
  await roomButton('통행 확인').click()
  await expect.poll(() => readPlacement(game, legacyRoom).passCheck).toBeUndefined()
  const confirmedPass = readPlacement(game, legacyRoom).pass

  await resize.click()
  await expect(mode).toHaveAttribute('data-value', 'middle')
  await typeNumber(dialog, '가로 칸 수', 24)
  await typeNumber(dialog, '세로 칸 수', 18)
  await expect(dialog.getByText('24×18칸 / 336×168px')).toBeVisible()
  await apply.click()
  await expect(dialog).toBeHidden()
  await savedSize().toEqual([24, 18])
  await expect(room().locator('.screen-head-meta')).toContainText(' · 24×18칸 · 336×168px · ')
  // One line until it is opened, so that it does not push the room down (W181).
  await expect(foldedMoves()).toHaveJSProperty('open', false)
  await foldedMoves().locator('summary').click()
  await expect(room().getByText('가운데 줄 · 가로 8번부터 +8칸 이동 · 세로 6번부터 +6칸 이동', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(roomButton('통행 확인')).toBeVisible()
  await roomButton('되돌리기').click()
  await savedSize().toEqual([16, 12])
  await expect(roomButton('통행 확인')).toBeHidden()
  await expect.poll(() => readPlacement(game, legacyRoom).passCheck).toBeUndefined()
  expect(readPlacement(game, legacyRoom).pass).toEqual(confirmedPass)
  await roomButton('다시 하기').click()
  await savedSize().toEqual([24, 18])
  await expect(roomButton('통행 확인')).toBeVisible()

  await resize.click()
  await typeNumber(dialog, '가로 칸 수', 16)
  await typeNumber(dialog, '세로 칸 수', 12)
  await apply.click()
  await expect(dialog.getByText(/지형 240칸 · 가로 8–15번 열과 세로 6–11번 행/)).toBeVisible()
  await expect(dialog.locator('.room-resize-removed')).not.toContainText(/(?:words|asset):/)
  await savedSize().toEqual([24, 18])
  await dialog.getByRole('button', { name: '지우고 크기 바꾸기' }).click()
  await savedSize().toEqual([16, 12])

  await resize.click()
  await pickFrom(mode, 'edge')
  await expect(dialog.getByLabel('기준점')).toHaveAttribute('data-value', '4')
  await pickFrom(dialog.getByLabel('기준점'), { label: '오른쪽 아래' })
  const edge = dialog.getByRole('button', { name: /^가로 \d+칸$/ })
  await edge.press('ArrowRight')
  await edge.press('ArrowRight')
  await expect(edge).toHaveAccessibleName('가로 18칸')
  if (process.env.WB_W232_SHOTS) await page.screenshot({ path: join(process.env.WB_W232_SHOTS, 'resize.png') })
  await apply.click()
  await savedSize().toEqual([18, 12])
  await list()
  await openLegacy()
  await foldedMoves().locator('summary').click()
  await expect(room().getByText('오른쪽 아래 · 가로 2칸 이동 · 세로 그대로', { exact: true }).filter({ visible: true })).toBeVisible()
})

test('keeps the room editable when the coordinate history cannot be read', async () => {
  const history = '.workbench/room-resizes'
  mkdirSync(join(game, history), { recursive: true })
  const file = join(history, legacyRoom + '.json')
  writeFileSync(join(game, file), '{')
  await openLegacy()
  await expect(room().getByRole('status').filter({ hasText: '좌표 이동 기록을 읽을 수 없습니다' })).toContainText(file)
  await openTerrain()
  await lavaBrush().click()
  await page.mouse.click(...await cell(oldSettings, [4, 4]))
  await expect.poll(() => readPlacement(game, legacyRoom).terrain[4][4]).toBe(lava)
  expect(readFileSync(join(game, file), 'utf8')).toBe('{')
})

test('keeps confirmed resize guidance folded across registration and reopening', async () => {
  // Cells may be written in a game's own code; without any there is nothing to move (W181).
  writeFileSync(join(game, 'game.gd'), 'extends Node\n')
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await fillRoomFile(form, blank)
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  const openBlank = async () => {
    await list()
    await card('registered', blank).click()
    await openRoomTab()
  }
  const history = () => room().getByRole('region', { name: '게임에 넣은 방의 좌표 이동' })
  const acknowledged = () => history().locator('details')
  const pending = '크기 변경 · 게임에 넣기 전'
  const growAndPublish = async (cols: string) => {
    const start = readPlacement(game, blank).size[0] / 2
    const move = `가운데 줄 · 가로 ${start}번부터 +2칸 이동 · 세로 그대로`
    await clickMore('방 크기 바꾸기')
    const resize = room().getByRole('dialog', { name: '방 크기 바꾸기' })
    await typeNumber(resize, '가로 칸 수', cols)
    await resize.getByRole('button', { name: '크기 바꾸기', exact: true }).click()
    await roomButton('통행 확인').click()
    await expect.poll(() => readPlacement(game, blank).passCheck).toBeUndefined()
    await republish().click()
    await expect(republishDialog().getByText(pending)).toBeVisible()
    await expect(republishDialog().getByText(move, { exact: true })).toBeVisible()
    await expect(republishDialog().locator('.room-resize-notice')).toHaveCSS('padding-left', '12px')
    await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
    await expect(history().getByRole('heading', { name: `${cols}×8칸 방의 좌표 이동` })).toBeVisible()
    await expect(history().getByText(move, { exact: true })).toBeVisible()
    await expect(history()).toHaveCSS('padding-left', '12px')
  }

  await growAndPublish('10')
  await tryInGodot(2)
  const watched = [placementPath(game, blank), join(game, 'generated/rooms', blank, '2/room.tscn'),
    ...['asset.json', 'map.json', 'map-ground.png', 'map-preview.png'].map((file) => join(registeredRoomPath(game, blank), file))]
  const before = watched.map(sha256File)
  await history().getByRole('button', { name: '좌표 옮김 확인' }).click()
  await expect(acknowledged()).toHaveJSProperty('open', false)
  expect(watched.map(sha256File)).toEqual(before)

  await growAndPublish('12')
  await expect(acknowledged()).toHaveJSProperty('open', false)
  await openBlank()
  await expect(acknowledged()).toHaveJSProperty('open', false)
  await expect(history().getByRole('heading', { name: '12×8칸 방의 좌표 이동' })).toBeVisible()
  await acknowledged().locator('summary').click()
  await expect(history().getByRole('heading', { name: '10×8칸 방', exact: true })).toBeVisible()
})

test('W176: Esc stops placing after a card was dragged in or only picked', async () => {
  await openLegacy()
  await roomButton('놓기').click()
  await palette().getByRole('button', { name: /^소품 \d+$/ }).click()
  const prop = palette().getByRole('button', { name: 'extra_rock', exact: true })
  const [x, y] = await cell(oldSettings, [3, 2])
  const box = (await prop.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(x - 5, y, { steps: 5 })
  await page.mouse.move(x, y, { steps: 3 })
  await page.mouse.up()
  for (let round = 0; round < 2; round++) {
    await expect(prop).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(prop).toHaveAttribute('aria-pressed', 'false')
    if (round === 0) await prop.click()
  }
})

test('keeps a wide prop until it moves inside the new boundary', async () => {
  const name = 'extra_rock'
  const propFile = join(registeredRoomPath(game, name), 'prop.json')
  writeFileSync(propFile, JSON.stringify({ ...JSON.parse(readFileSync(propFile, 'utf8')), footprint: [2, 1] }))
  await openLegacy()
  await roomButton('놓기').click()
  const props = () => palette().getByRole('button', { name: /^소품 \d+$/ }).click()
  const prop = palette().getByRole('button', { name, exact: true })
  await props()
  await prop.click()
  for (const at of [[3, 2], [9, 2]] as Point[]) {
    await page.mouse.click(...await cell(oldSettings, at))
    await expect(prop).toHaveAttribute('aria-pressed', 'true')
  }
  await roomCanvas().press('Escape')
  await expect(prop).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.click(...await cell(oldSettings, [5, 2]))
  const placedProps = () => readPlacement(game, legacyRoom).props.filter((entry) => entry.name === name)
    .map(({ x, y }) => [x, y])
  await expect.poll(placedProps).toEqual([[3, 2], [9, 2]])
  await prop.click()
  await openTerrain()
  await roomButton('놓기').click()
  await props()
  await expect(prop).toHaveAttribute('aria-pressed', 'false')

  const resize = { click: () => clickMore('방 크기 바꾸기') }
  const dialog = room().getByRole('dialog', { name: '방 크기 바꾸기' })
  const applyEdge = async (cols: string) => {
    await resize.click()
    await pickFrom(dialog.getByLabel('크기를 바꾸는 방식'), 'edge')
    await pickFrom(dialog.getByLabel('기준점'), { label: '왼쪽 위' })
    await typeNumber(dialog, '가로 칸 수', cols)
    await dialog.getByRole('button', { name: '크기 바꾸기', exact: true }).click()
  }
  await applyEdge('10')
  await expect(dialog.getByText('먼저 옮길 소품', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/\(9, 2\)/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: '지우고 크기 바꾸기' })).toBeDisabled()
  expect(readPlacement(game, legacyRoom).size).toEqual([16, 12])
  expect(placedProps()).toEqual([[3, 2], [9, 2]])
  await dialog.getByRole('button', { name: '방 편집으로 돌아가기' }).click()
  await placed().filter({ hasText: '칸 (9, 2)' }).click()
  const [x, y] = roomPropFoot(readPlacement(game, legacyRoom), [8, 2], [2, 1])
  await setField('발밑 X', x)
  await setField('발밑 Y', y)
  await expect.poll(placedProps).toEqual([[3, 2], [8, 2]])

  await applyEdge('10')
  await dialog.getByRole('button', { name: '지우고 크기 바꾸기' }).click()
  await expect.poll(() => readPlacement(game, legacyRoom).size).toEqual([10, 12])
  expect(placedProps()).toEqual([[3, 2], [8, 2]])

  await resize.click()
  await typeNumber(dialog, '가로 칸 수', 8)
  await dialog.getByRole('button', { name: '크기 바꾸기', exact: true }).click()
  await dialog.getByText('남는 소품 1개', { exact: true }).click()
  await expect(dialog.getByText(/\(3, 2\)/)).toBeVisible()
  await dialog.getByRole('button', { name: '지우고 크기 바꾸기' }).click()
  const kept = room().getByRole('status').filter({ hasText: '지운 칸 위 소품 1개 남음' })
  await openList(/^알아 둘 것$/)
  await expect(kept).toBeVisible()
  await expect.poll(placedProps).toEqual([[3, 2], [6, 2]])
  await roomButton('되돌리기').click()
  await expect(kept).toHaveCount(0)
  await expect.poll(() => readPlacement(game, legacyRoom).size).toEqual([10, 12])
  expect(placedProps()).toEqual([[3, 2], [8, 2]])
  await roomButton('다시 하기').click()
  await expect(kept).toBeVisible()
  await expect.poll(() => readPlacement(game, legacyRoom).size).toEqual([8, 12])
  expect(placedProps()).toEqual([[3, 2], [6, 2]])
})

function prepareLayeredRoomProp() {
  const prop = registeredRoomPath(game, 'draft_cave_rock')
  const meta = join(prop, 'prop.json')
  writeFileSync(meta, JSON.stringify({ ...JSON.parse(readFileSync(meta, 'utf8')), layers: 1 }))
  writeFileSync(join(prop, 'asset.json'), JSON.stringify({ version: 1, kind: 'prop', displayName: '폭포' }))
  const image = readFileSync(join(prop, 'draft_cave_rock.png'))
  const { width, height } = PNG.sync.read(image)
  mkdirSync(join(prop, 'layers'))
  writeFileSync(join(prop, 'layers/water.png'), image)
  writeFileSync(join(prop, 'layers/layers.json'), JSON.stringify({ version: 1, canvas: { width, height }, layers: [
    { id: 'water', name: '물줄기', file: 'layers/water.png', cellWidth: width, cellHeight: height,
      frameCount: 1, columns: 1, durations: [100], x: 0, y: 0, blend: 'normal', order: 0 }
  ] }))
}

test('W176: an item can be brought over a moving prop', async () => {
  prepareLayeredRoomProp()
  const item = registeredRoomPath(game, 'gold_key')
  mkdirSync(item, { recursive: true })
  const picture = new PNG({ width: 16, height: 16 })
  picture.data.fill(255)
  writeFileSync(join(item, 'gold_key.png'), PNG.sync.write(picture))
  writeFileSync(join(item, 'item.json'), JSON.stringify({ version: 1, grip: [8, 14] }))
  writeFileSync(join(item, 'asset.json'), JSON.stringify({ version: 1, kind: 'item', displayName: '열쇠', motions: {} }))
  await openLegacy()
  await roomButton('놓기').click()
  await palette().getByRole('button', { name: /^아이템 \d+$/ }).click()
  await palette().getByRole('button', { name: '열쇠', exact: true }).click()
  const prop = (await appBoard().locator('.room-layered-prop').first().boundingBox())!
  await page.mouse.move(prop.x + prop.width / 2, prop.y + prop.height / 2, { steps: 4 })
  await expect(palette()).toBeVisible()
  await page.mouse.click(prop.x + prop.width / 2, prop.y + prop.height / 2)
  await expect.poll(() => readPlacement(game, legacyRoom).items?.length).toBe(1)
})

test('plays the cuts of a placed item, holds the last one and shows the icon on pause', async () => {
  const item = registeredRoomPath(game, 'gold_key')
  mkdirSync(item, { recursive: true })
  const colors = [[200, 10, 10, 255], [10, 200, 10, 255], [10, 10, 200, 255]]
  const picture = (cuts: number[][]) => {
    const image = new PNG({ width: 16 * cuts.length, height: 16 })
    for (let i = 0; i < image.width * 16; i++) image.data.set(cuts[Math.floor((i % image.width) / 16)], i * 4)
    return PNG.sync.write(image)
  }
  writeFileSync(join(item, 'gold_key.png'), picture([[250, 250, 250, 255]]))
  writeFileSync(join(item, 'gold_key.animation.png'), picture(colors))
  writeFileSync(join(item, 'item.json'), JSON.stringify({ size: 16, grip: null,
    animation: { sheet: 'gold_key.animation.png', frameCount: 3, durations: [100, 150, 100], loop: false } }))
  writeFileSync(join(item, 'asset.json'), JSON.stringify({ version: 1, kind: 'item', displayName: '열쇠', motions: {} }))
  const start = Date.UTC(2026, 0, 1)
  await page.clock.install({ time: start })
  await page.clock.pauseAt(start + 10_000)
  await openLegacy()
  await roomButton('놓기').click()
  await palette().getByRole('button', { name: /^아이템 \d+$/ }).click()
  const card = palette().getByRole('button', { name: '열쇠', exact: true })
  await expect(card).toHaveAttribute('title', '움직임 있음')
  await card.click()
  await page.mouse.click(...await cell(oldSettings, [5, 2]))
  await expect.poll(() => readPlacement(game, legacyRoom).items?.length).toBe(1)
  const canvas = appBoard().locator('.room-layered-prop')
  await expect(canvas).toHaveCount(1)
  const pixel = () => canvas.evaluate((node: HTMLCanvasElement) => [...node.getContext('2d')!.getImageData(8, 8, 1, 1).data])
  await page.clock.runFor(1000)
  expect(await pixel()).toEqual(colors[2])
  const motion = room().getByRole('button', { name: /^움직임 보기 / })
  await openView()
  await motion.click()
  await expect(motion).toHaveText('움직임 보기 끔')
  expect(await pixel()).toEqual([250, 250, 250, 255])
  await openView()
  await motion.click()
  await expect(motion).toHaveText('움직임 보기 켬')
  expect(await pixel()).toEqual(colors[0])
  await page.clock.runFor(160)
  expect(await pixel()).toEqual(colors[1])
  await page.clock.runFor(1000)
  expect(await pixel()).toEqual(colors[2])
})

test('labels a layered prop in the room palette and offers the Godot add-on update', async () => {
  prepareLayeredRoomProp()
  const loader = join(game, 'addons/workbench_play/map.gd')
  const original = readFileSync(loader, 'utf8')
  writeFileSync(loader, original.replace(/^const PROP_LAYER_API := .*\n/m, ''))

  await openLegacy()
  await roomButton('놓기').click()
  const palette = room().getByRole('region', { name: '놓을 것' })
  await palette.getByRole('button', { name: /^소품 / }).click()
  await expect(palette.getByRole('button', { name: '폭포', exact: true })).toHaveAttribute('title', /바닥 1×1칸 · 그림 \d+×\d+px · 움직임 있음/)
  await expect(palette.getByRole('button', { name: 'extra_rock', exact: true })).toHaveAttribute('title', /바닥 1×1칸 · 그림 \d+×\d+px/)
  await expect(palette.getByRole('button', { name: 'extra_rock', exact: true })).not.toHaveAttribute('title', /움직임 있음/)
  const warning = room().getByText('Godot에서는 지금 정지 그림', { exact: true })
  await expect(warning).toBeHidden()
  await expect(roomButton('앱 것으로 바꾸기')).toBeVisible()
  await addonSummary().click()
  await expect(warning).toBeVisible()
  await roomButton('앱 것으로 바꾸기').click()
  await expect(warning).toHaveCount(0)
  expect(readFileSync(loader, 'utf8')).toBe(original)
})

test('plays layered room props, keeps their baked picture on pause, and saves a moved prop', async () => {
  const name = 'draft_cave_rock'
  const prop = registeredRoomPath(game, name)
  const meta = join(prop, 'prop.json')
  writeFileSync(meta, JSON.stringify({ ...JSON.parse(readFileSync(meta, 'utf8')), layers: 1 }))
  const baked = PNG.sync.read(readFileSync(join(prop, name + '.png')))
  const behind = new PNG({ width: baked.width, height: baked.height })
  behind.data.set([255, 255, 255, 255])
  writeFileSync(join(registeredRoomPath(game, 'extra_rock'), 'extra_rock.png'), PNG.sync.write(behind))
  const registered = registeredRoomPath(game, legacyRoom)
  for (const file of ['map.json', '05-map/placement.json']) {
    const path = join(registered, file)
    const map = JSON.parse(readFileSync(path, 'utf8')) as MapOutput
    writeFileSync(path, JSON.stringify({ ...map, props: [{ name: 'extra_rock', x: 1, y: 1, offset: [-1, 0] }, ...map.props] }))
  }
  mkdirSync(join(prop, 'layers'))
  const sheet = (name: string, colors: number[][]) => {
    const image = new PNG({ width: colors.length, height: 1 })
    image.data.set(colors.flat())
    writeFileSync(join(prop, 'layers', name + '.png'), PNG.sync.write(image))
  }
  sheet('water', [[20, 40, 60, 255], [120, 40, 60, 255], [0, 0, 0, 0]])
  sheet('spray', [[12, 0, 4, 255], [24, 0, 8, 255], [0, 0, 0, 0]])
  const layer = { cellWidth: 1, cellHeight: 1, frameCount: 3, columns: 3, x: -1, y: 0 }
  const manifest = join(prop, 'layers/layers.json')
  writeFileSync(manifest, JSON.stringify({ version: 1, canvas: { width: baked.width, height: baked.height }, layers: [
    { ...layer, id: 'spray', name: '물방울', file: 'layers/spray.png', durations: [60, 140, 100], blend: 'add', order: 1 },
    { ...layer, id: 'water', name: '물줄기', file: 'layers/water.png', durations: [90, 110, 100], blend: 'normal', order: 0 }
  ] }))

  const start = Date.UTC(2026, 0, 1)
  await page.clock.install({ time: start })
  await page.clock.pauseAt(start + 10_000)
  await openLegacy()
  const motion = room().getByRole('button', { name: /^움직임 보기 / })
  await openView()
  await expect(motion).toHaveText('움직임 보기 켬')
  const canvas = appBoard().locator('.room-layered-prop').first()
  const picture = () => canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL())
  const pixel = () => canvas.evaluate((node: HTMLCanvasElement) =>
    [...node.getContext('2d')!.getImageData(0, 0, 1, 1).data])
  const geometry = () => room().locator('.room-stage').evaluate((node) =>
    [node.scrollWidth, node.scrollHeight, node.scrollLeft, node.scrollTop])
  const before = await geometry()
  const first = await picture()
  expect(await pixel()).toEqual([32, 40, 64, 255])
  await page.clock.runFor(80)
  expect(await pixel()).toEqual([44, 40, 68, 255])
  await page.clock.runFor(32)
  expect(await pixel()).toEqual([144, 40, 68, 255])
  expect(await picture()).not.toBe(first)
  await roomButton('놓기').click()
  const selected = picked().locator('.room-picked-name')
  const animatedPixel = await canvas.boundingBox()
  if (!animatedPixel) throw new Error('The layered prop is missing')
  const clickLayer = () => page.mouse.click(animatedPixel.x + 0.5, animatedPixel.y + 0.5)
  await clickLayer()
  await expect(selected).toHaveText(name, { timeout: 3000 })
  await page.clock.runFor(112)
  expect(await pixel()).toEqual([0, 0, 0, 0])
  await clickLayer()
  await expect(selected).toHaveText('extra_rock')
  await openView()
  await motion.click()
  await expect(motion).toHaveText('움직임 보기 끔')
  const bakedPixels = await canvas.evaluate((node: HTMLCanvasElement) => {
    const ctx = node.getContext('2d')!
    return [...ctx.getImageData(1, 0, node.width - 1, node.height).data]
  })
  // Canvas conversion can clear RGB in fully transparent pixels.
  for (let i = 0; i < baked.data.length; i += 4) {
    if (baked.data[i + 3] === 0) baked.data.fill(0, i, i + 3)
  }
  expect(bakedPixels).toEqual([...baked.data])
  const paused = await picture()
  await page.clock.runFor(300)
  expect(await picture()).toBe(paused)
  expect(await geometry()).toEqual(before)
  await clickLayer()
  await expect(selected).toHaveText('extra_rock')

  await page.clock.resume()
  const [x, y] = await placementDragPoint(oldSettings, [1, 1])
  await page.mouse.click(x, y - 4)
  await expect(selected).toHaveText(name)
  await dragPlacement(oldSettings, [1, 1], [2, 2])
  await expect.poll(() => readPlacement(game, legacyRoom).props.some((entry) => entry.name === name && entry.x === 2 && entry.y === 2)).toBe(true)

  rmSync(join(prop, 'layers/spray.png'))
  await restart()
  await list()
  await openLegacy()
  await roomButton('놓기').click()
  await expect(appBoard().locator('.room-layered-prop')).toHaveCount(0)
  await expect(roomButton(name + ' · 칸 (2, 2)')).toBeVisible()
})

test('refreshes the outside floor and flags an old Godot scene after updating the add-on', async () => {
  const source = readFileSync(join(appDir, '../godot/addons/workbench_play/map.gd'), 'utf8')
  const previous = source.replace(/^const OUTSIDE_API := .*\n/m, '')
  expect(previous).not.toBe(source)
  const loader = join(game, 'addons/workbench_play/map.gd')
  writeFileSync(loader, previous)
  await openLegacy()
  const reasons = /쿼터뷰 방 밖 바닥을 게임에서 쓰려면 새 실행 애드온 필요/
  const warning = room().getByText(reasons)
  await expect(warning).toHaveCount(1)
  await expect(warning).not.toContainText('방 그림')
  await roomButton('통행').click()
  await expect(warning).toHaveCount(1)

  const path = join(root, 'Backdrop.png')
  const picture = new PNG({ width: 8, height: 8 })
  picture.data.fill(180)
  writeFileSync(path, PNG.sync.write(picture))
  await app?.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, path)
  await roomButton('방 그림').click()
  await expect(warning).toHaveCount(1)
  await roomButton('그림 가져오기').click()
  await openDetail()
  await setValue('왼쪽 X', 25)
  await expect.poll(() => readPlacement(game, legacyRoom).pictures?.[0]?.at[0]).toBe(25)

  const sceneFile = (index: number) => join(game, 'generated/rooms', legacyRoom, String(index), 'room.tscn')
  await tryInGodot(1)
  expect(readFileSync(sceneFile(1), 'utf8')).toContain('outside_floor_copies = true')

  const outside = (container: string) =>
    room().locator(`${container} canvas.room-bitmap`).first().evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  const board = await outside('.room-stage-pad')
  await setCamera(true)
  await setValue('화면 X', -12)
  await expect(room().locator('.screen-head-meta')).toContainText(' · 16×12칸 · 224×112px · ')
  const camera = await outside('.room-camera-preview')

  await roomButton('앱 것으로 바꾸기').click()
  await expect(addonSummary()).toContainText('애드온을 앱 것으로 바꿈')
  await expect(godotHeadline()).toHaveText('저장한 방 1판 · 재료나 애드온이 바뀜 · 다시 해 보기')
  expect(readFileSync(loader, 'utf8')).toBe(source)
  await expect(warning).toHaveCount(0)
  await expect(stageValue('화면 X')).toHaveText('X -12')
  await expect.poll(() => outside('.room-camera-preview')).not.toBe(camera)
  await setCamera(false)
  await expect.poll(() => outside('.room-stage-pad')).not.toBe(board)

  await tryInGodot(2)
  expect(readFileSync(sceneFile(2), 'utf8')).not.toContain('outside_floor_copies = true')

  writeFileSync(loader, previous)
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  await menu.getByRole('button', { name: '검사', exact: true }).click()
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  const settings = page.getByRole('dialog')
  const connectionDetails = settings.locator('details').filter({ hasText: '게임 폴더' }).getByText('자세히', { exact: true })
  await connectionDetails.click()
  const connection = settings.getByRole('region', { name: '게임 연결' })
  const runtime = connection.locator('.sk-row').filter({ has: page.getByText('실행 애드온', { exact: true }) })
  await expect(runtime.getByText('넣음 · 옛 판', { exact: true })).toBeVisible()
  await settings.getByTitle('닫기 (Esc)', { exact: true }).click()
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  await openLegacy()
  await addonSummary().click()
  await expect(warning).toBeVisible()
  await roomButton('앱 것으로 바꾸기').click()
  await expect(addonSummary()).toContainText('애드온을 앱 것으로 바꿈')
  expect(readFileSync(loader, 'utf8')).toBe(source)
  await expect(warning).toHaveCount(0)
  await expect.poll(() => outside('.room-stage-pad')).not.toBe(board)
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  if (!(await connection.isVisible())) await connectionDetails.click()
  await expect(runtime.getByText('넣음', { exact: true })).toBeVisible()
  await settings.getByTitle('닫기 (Esc)', { exact: true }).click()
})

test('layers a room where three terrains meet: order, drag, arrow keys, undo and turning layers off', async () => {
  const name = 'layer_room'
  expect(createRoom(game, legacyRoom, name, [8, 8])).toEqual({ ok: true })
  const grass = 'color:#40a040', sky = 'color:#101828'
  const base = readPlacement(game, name)
  const terrains = [
    { id: floor, name: 'draft_cave_stone', label: '돌바닥', color: '#2f3644', pass: 'walk' as const },
    { id: lava, name: 'lava', label: '용암', color: '#321f15', pass: 'walk' as const },
    { id: grass, name: grass, label: '풀밭', color: '#40a040', pass: 'walk' as const },
    { id: sky, name: sky, label: '하늘', color: '#101828', pass: 'walk' as const, draw: false }
  ]
  let placement: RoomPlacement = { ...base, terrains, tilesets: [{ name: roomTiles, upper: lava, lower: floor }] }
  placement = paintRoomTerrain(placement, [[3, 3]], lava)
  placement = paintRoomTerrain(placement, [[4, 3]], grass)
  placement = paintRoomTerrain(placement, [[6, 6]], sky)
  writeFileSync(placementPath(game, name), JSON.stringify(writeMapOutput(placement, {})))
  const saved = () => readPlacement(game, name)
  const shots = process.env.ROOMUI_SHOTS
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()

  const turnOn = roomButton('층으로 겹쳐 그리기')
  // W84 써 보기: the offer sits over the stage, not at the bottom of the tool panel.
  const offer = room().locator('.room-stage-shell .room-stage-offer')
  await expect(offer.getByText(/^세 지형 이상이 만나는 곳 \d+칸 · 색 블록$/)).toBeInViewport()
  await expect(offer.getByRole('button', { name: '층으로 겹쳐 그리기' })).toBeInViewport()
  await expect(tools().getByRole('button', { name: '층으로 겹쳐 그리기' })).toHaveCount(0)
  if (shots) await room().locator('.room-stage-shell').screenshot({ path: join(shots, '01-offer.png') })
  await turnOn.click()
  const initialOrder = [sky, floor, lava, grass]
  await expect.poll(() => saved().terrainOrder).toEqual(initialOrder)
  await expect(turnOn).toHaveCount(0)
  const layers = () => tools().getByRole('list', { name: '층 순서 · 위가 위층' })
  const rows = () => layers().getByRole('listitem').evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')))
  const handle = (label: string) => layers().getByRole('button', { name: `${label} 층 옮기기 · 끌기 또는 위아래 화살표` })
  const row = (label: string) => layers().getByRole('listitem', { name: label, exact: true })
  const dragBelow = async (from: string, to: string) => {
    const box = await row(to).boundingBox()
    await handle(from).dragTo(row(to), { targetPosition: { x: 40, y: box!.height - 3 } })
  }
  await expect.poll(rows).toEqual(['풀밭', '용암', '돌바닥', '하늘'])
  await expect(row('하늘').getByRole('button', { name: /층 옮기기/ })).toHaveCount(0)
  await expect(row('하늘')).toContainText('맨 아래 고정')
  // 풀밭 has no overlay tileset yet, so the ground names the one it needs.
  await expect(tools().getByText('「돌바닥」 위에 「풀밭」 덮개를 그리려면 풀밭 / 빈 곳 타일셋이 필요합니다', { exact: true })).toBeVisible()
  if (shots) await tools().screenshot({ path: join(shots, '02-layers.png') })

  // Drag 풀밭 under 돌바닥: it lands right above the hidden 하늘.
  const listBox = await layers().boundingBox()
  await dragBelow('풀밭', '돌바닥')
  await expect.poll(() => saved().terrainOrder).toEqual([sky, grass, floor, lava])
  await expect.poll(rows).toEqual(['용암', '돌바닥', '풀밭', '하늘'])
  expect(await layers().boundingBox()).toEqual(listBox)
  // Above the hidden row is a place, its lower half is not: the drop line goes away there and the drop does nothing.
  const marked = () => layers().locator('[data-drop]').evaluateAll((items) => items.map((item) => [item.getAttribute('aria-label'), item.getAttribute('data-drop')]))
  const skyBox = (await row('하늘').boundingBox())!
  const lavaHandle = (await handle('용암').boundingBox())!
  // A few small moves on the spot, so the row gets its own dragover after the enter.
  const dragOverAt = async (x: number, y: number) => {
    for (const dy of [0, 1, 0]) {
      await page.mouse.move(x, y + dy)
      await page.waitForTimeout(60)
    }
  }
  await page.mouse.move(lavaHandle.x + lavaHandle.width / 2, lavaHandle.y + lavaHandle.height / 2)
  await page.mouse.down()
  await page.mouse.move(skyBox.x + 40, skyBox.y + 3, { steps: 4 })
  await dragOverAt(skyBox.x + 40, skyBox.y + 3)
  await expect.poll(marked).toEqual([['하늘', 'above']])
  await dragOverAt(skyBox.x + 40, skyBox.y + skyBox.height - 4)
  await expect.poll(marked).toEqual([])
  await page.mouse.up()
  await expect.poll(rows).toEqual(['용암', '돌바닥', '풀밭', '하늘'])
  expect(saved().terrainOrder).toEqual([sky, grass, floor, lava])
  // Nothing goes below the hidden terrain.
  await dragBelow('용암', '하늘')
  await expect.poll(rows).toEqual(['용암', '돌바닥', '풀밭', '하늘'])
  // Arrow keys move one layer at a time and keep the handle focused.
  await handle('풀밭').focus()
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => saved().terrainOrder).toEqual([sky, floor, grass, lava])
  await expect(handle('풀밭')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => saved().terrainOrder).toEqual([sky, grass, floor, lava])
  await page.keyboard.press('ArrowDown')
  await expect.poll(rows).toEqual(['용암', '돌바닥', '풀밭', '하늘'])
  if (shots) {
    await handle('풀밭').blur()
    await page.screenshot({ path: join(shots, '03-layers-moved.png') })
  }

  // One undo per move, and one more takes layers off again.
  await roomButton('되돌리기').click()
  await expect.poll(() => saved().terrainOrder).toEqual([sky, floor, grass, lava])
  await roomButton('되돌리기').click()
  await roomButton('되돌리기').click()
  await expect.poll(() => saved().terrainOrder).toEqual(initialOrder)
  await roomButton('되돌리기').click()
  await expect.poll(() => saved().terrainOrder).toBeUndefined()
  await expect(turnOn).toBeVisible()

  await turnOn.click()
  await expect.poll(() => saved().terrainOrder).toEqual(initialOrder)
  await roomButton('층 끄기').click()
  await expect.poll(() => saved().terrainOrder).toBeUndefined()
  await expect(layers()).toHaveCount(0)
  await expect(turnOn).toBeVisible()

  // W84 써 보기: turning layers on again brings back the order they were turned off with, not a new one.
  await turnOn.click()
  await expect.poll(() => saved().terrainOrder).toEqual(initialOrder)
  await handle('풀밭').focus()
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => saved().terrainOrder).toEqual([sky, floor, grass, lava])
  await roomButton('층 끄기').click()
  await expect.poll(() => saved().terrainOrder).toBeUndefined()
  await turnOn.click()
  await expect.poll(() => saved().terrainOrder).toEqual([sky, floor, grass, lava])
  await expect.poll(rows).toEqual(['용암', '풀밭', '돌바닥', '하늘'])
})

test('lets pointers through the layer offer around its button and keeps it apart from the pass counts (W84 리뷰)', async () => {
  const name = 'offer_room'
  expect(createRoom(game, legacyRoom, name, [24, 24])).toEqual({ ok: true })
  const grass = 'color:#40a040'
  const base = readPlacement(game, name)
  let placement: RoomPlacement = { ...base, tilesets: [{ name: roomTiles, upper: lava, lower: floor }],
    terrains: [...base.terrains, { id: grass, name: grass, label: '풀밭', color: '#40a040', pass: 'walk' }] }
  placement = paintRoomTerrain(placement, [[3, 3]], lava)
  placement = paintRoomTerrain(placement, [[4, 3]], grass)
  writeFileSync(placementPath(game, name), JSON.stringify(writeMapOutput(placement, {})))
  const saved = () => readPlacement(game, name)
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()
  const offer = room().locator('.room-stage-shell .room-stage-offer')
  const offerText = offer.getByRole('status')
  await expect(offerText).toHaveText(/^세 지형 이상이 만나는 곳 \d+칸 · 색 블록$/)

  // Around its button the offer lets pointers through: brought under it, a cell can be painted.
  const textBox = (await offerText.boundingBox())!
  const under: Point = [textBox.x + 6, textBox.y + textBox.height / 2]
  await roomButton('4배').click()
  const canvasBox = (await roomCanvas().boundingBox())!
  await room().locator('.room-stage').evaluate((stage, [dx, dy]) => { stage.scrollLeft += dx; stage.scrollTop += dy },
    [canvasBox.x + canvasBox.width / 2 - under[0], canvasBox.y + canvasBox.height / 2 - under[1]])
  await expect.poll(() => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute('aria-label'), under)).toBe('방 칸 편집')
  if (process.env.RFROOM_SHOTS) await room().locator('.room-stage-shell').screenshot({ path: join(process.env.RFROOM_SHOTS, '03-offer-over-cells.png') })
  const before = JSON.stringify(saved().terrain)
  await brushes().getByRole('button', { name: '풀밭', exact: true }).click()
  await page.mouse.click(...under)
  await expect.poll(() => JSON.stringify(saved().terrain)).not.toBe(before)
  await expect(offer.getByRole('button', { name: '층으로 겹쳐 그리기' })).toBeEnabled()

  // With no tool note (통행) the pass counts show too; on a narrow window the two wrap into rows instead of covering each other.
  await roomButton('1배').click()
  await roomButton('통행').click()
  const passOff = room().getByRole('button', { name: '통행 보기 끔', exact: true })
  await openView()
  if (await passOff.isVisible()) await passOff.click()
  const passNote = room().locator('.room-stage-note-right')
  const apart = async () => {
    const [a, b] = [(await offer.boundingBox())!, (await passNote.boundingBox())!]
    return a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
  }
  for (const width of [1440, 1100]) {
    await app?.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 900), width)
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
    await expect(passNote).toBeVisible()
    await expect(offer).toBeVisible()
    await expect.poll(apart).toBe(true)
    if (process.env.RFROOM_SHOTS) await room().locator('.room-stage-shell').screenshot({ path: join(process.env.RFROOM_SHOTS, `03-offer-${width}.png`) })
  }
})

test('keeps an overlay link (lower: null) until another lower terrain is picked', async () => {
  const name = 'overlay_link_room'
  expect(createRoom(game, legacyRoom, name, [8, 8])).toEqual({ ok: true })
  const grass = 'color:#40a040', cover = 'grass_cover'
  // A 16-piece tileset whose lower picture (the bitmask-0 tile) is fully transparent: 「아래가 빈 곳」.
  const files = tilesetFiles({ layout: 16, view: 'quarter' })
  const metadata = JSON.parse(files['tileset.json'].toString())
  const atlas = PNG.sync.read(files['tiles.png'])
  const [ax, ay] = metadata.tiles.find(({ bitmask }: { bitmask: number }) => bitmask === 0).atlas
  const [tw, th] = [metadata.tileWidth, metadata.tileHeight]
  for (let y = 0; y < th; y++) atlas.data.fill(0, ((ay * th + y) * atlas.width + ax * tw) * 4, ((ay * th + y) * atlas.width + ax * tw + tw) * 4)
  const dir = registeredRoomPath(game, cover)
  mkdirSync(dir)
  writeFileSync(join(dir, 'asset.json'), tileJson({ version: 1, kind: 'tileset', displayName: '풀 덮개' }))
  writeFileSync(join(dir, 'tileset.json'), tileJson(metadata))
  writeFileSync(join(dir, 'tiles.png'), PNG.sync.write(atlas))
  const base = readPlacement(game, name)
  const placement = paintRoomTerrain({ ...base,
    terrains: [...base.terrains, { id: grass, name: grass, label: '풀밭', color: '#40a040', pass: 'walk' }],
    tilesets: [{ name: cover, upper: grass, lower: null }] }, [[3, 3]], grass)
  writeFileSync(placementPath(game, name), JSON.stringify(writeMapOutput(placement, {})))
  const link = () => readPlacement(game, name).tilesets.find((entry) => entry.name === cover)
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()
  // W84 써 보기: without layers the overlay draws nothing, and the stage says so with the cells it leaves as blocks.
  await expect(room().locator('.room-stage-offer').getByText(/^덮개 타일셋은 층으로 겹쳐 그릴 때만 쓰임 · 덮개 지형 1칸 색 블록( · 세 지형 이상이 만나는 곳 \d+칸)?$/)).toBeInViewport()
  if (process.env.WROOM_SHOTS) await room().locator('.room-stage-shell').screenshot({ path: join(process.env.WROOM_SHOTS, '04-overlay-only.png') })

  await pickFrom(choose('타일셋'), cover)
  await expect(choose('아래 지형')).toHaveAttribute('data-value', '')
  await expect(choose('아래 지형').locator('[aria-pressed="true"]')).toHaveAccessibleName('빈 곳 · 덮개')
  await pickFrom(choose('위 지형'), lava)
  await roomButton('연결 저장').click()
  await expect.poll(link).toEqual({ name: cover, upper: lava, lower: null })
  await pickFrom(choose('위 지형'), grass)
  await pickFrom(choose('아래 지형'), floor)
  await roomButton('연결 저장').click()
  await expect.poll(link).toEqual({ name: cover, upper: grass, lower: floor })
  // The tileset's lower side is empty, so it can go back to being an overlay after a terrain link.
  await expect(choose('아래 지형')).toHaveAttribute('data-value', floor)
  await pickFrom(choose('아래 지형'), { label: '빈 곳 · 덮개' })
  await roomButton('연결 저장').click()
  await expect.poll(link).toEqual({ name: cover, upper: grass, lower: null })
  // W84 리뷰: 풀밭 still has a cell, so 연결 해제 only unlinks and leaves 쓰지 않음 to the person.
  // The fields start again from the link just undone (only that link knew 풀밭 stands for the cover's material).
  await roomButton('연결 해제').click()
  await expect.poll(link).toBeUndefined()
  await expect.poll(() => readPlacement(game, name).unusedTilesets ?? []).toEqual([])
  await expect(tools().getByRole('button', { name: '쓰지 않음', exact: true })).toBeVisible()
  await expect(choose('위 지형')).toHaveAttribute('data-value', grass)
  await expect(choose('아래 지형').locator('[aria-pressed="true"]')).toHaveAccessibleName('빈 곳 · 덮개')
  await roomButton('연결').click()
  await expect.poll(link).toEqual({ name: cover, upper: grass, lower: null })
  await expect.poll(() => readPlacement(game, name).unusedTilesets ?? []).toEqual([])
  // A tileset with a drawn lower side offers no overlay.
  await pickFrom(choose('타일셋'), roomTiles)
  await expect(choose('아래 지형').getByRole('button', { name: '빈 곳 · 덮개' })).toHaveCount(0)
})

test('names an unlinked tileset beside 게임에 넣기, sets it aside there, and says the layers turned on when it goes in again', async () => {
  const name = 'unlinked_room'
  expect(createRoom(game, legacyRoom, name, [8, 8])).toEqual({ ok: true })
  const grass = 'color:#40a040'
  const { passCheck: _passCheck, ...base } = readPlacement(game, name)
  let placement: RoomPlacement = { ...base, tilesets: [], unusedTilesets: undefined,
    terrains: [...base.terrains, { id: grass, name: grass, label: '풀밭', color: '#40a040', pass: 'walk' }] }
  placement = paintRoomTerrain(placement, [[3, 3]], lava)
  placement = paintRoomTerrain(placement, [[4, 3]], grass)
  writeFileSync(placementPath(game, name), JSON.stringify(writeMapOutput(placement, {})))
  const saved = () => readPlacement(game, name)
  const shots = process.env.WROOM_SHOTS
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await expect(roomCanvas()).toBeVisible()
  const toolBar = room().getByRole('group', { name: '방 편집 도구' })
  const barBox = await toolBar.boundingBox()

  // The room's tileset is neither linked nor set aside: the Godot row names it, and 게임에 넣기 stops with its name
  // in a box over the stage that leaves the tool bar where it was.
  const tileName = openRoom(game, name).tiles[roomTiles].displayName || roomTiles
  const alert = checks().getByText(`타일셋 「${tileName}」 연결 안 됨 · 「쓰지 않음」으로 빼거나 위·아래 지형을 연결`, { exact: true })
  await expect(alert).toBeVisible()
  if (shots) await page.screenshot({ path: join(shots, '01-unlinked-alert.png') })
  await publish().click()
  await confirmPublish().click()
  const review = room().locator('.room-stage-shell').getByRole('region', { name: '등록 미리보기' })
  await expect(review).toContainText(`연결 안 된 타일셋 「${tileName}」 · 「타일셋 연결」에서 「쓰지 않음」으로 빼거나 위·아래 지형을 연결하세요.`)
  expect(await toolBar.boundingBox()).toEqual(barBox)
  if (shots) await page.screenshot({ path: join(shots, '01b-unlinked-blocked.png') })
  // 「연결하기」 opens the link fields on that tileset.
  await checks().getByRole('button', { name: '연결하기', exact: true }).click()
  await expect(roomButton('지형')).toHaveAttribute('aria-pressed', 'true')
  await expect(choose('타일셋')).toHaveAttribute('data-value', roomTiles)
  await expect(choose('타일셋').locator('[aria-pressed="true"]')).toBeFocused()
  await checks().getByRole('button', { name: '쓰지 않음', exact: true }).click()
  await expect.poll(() => saved().unusedTilesets).toEqual([roomTiles])
  await expect(alert).toHaveCount(0)
  await expect(review).toHaveCount(0)
  expect(await toolBar.boundingBox()).toEqual(barBox)
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  expect(await toolBar.boundingBox()).toEqual(barBox)

  // A quarter room with only color blocks offers layers once the tileset is linked again.
  const offer = room().locator('.room-stage-offer')
  const turnOn = offer.getByRole('button', { name: '층으로 겹쳐 그리기' })
  await expect(offer.getByRole('status')).toHaveText('바닥 전체 · 색 블록')
  await expect(turnOn).toHaveCount(0)
  await pickFrom(choose('타일셋'), roomTiles)
  await pickFrom(choose('위 지형'), lava)
  await pickFrom(choose('아래 지형'), floor)
  await roomButton('연결').click()
  await expect.poll(() => saved().tilesets).toEqual([{ name: roomTiles, upper: lava, lower: floor }])
  await turnOn.click()
  await expect.poll(() => saved().terrainOrder?.length).toBe(saved().terrains.length)
  await republish().click()
  await expect(dialogRow(republishDialog(), '게임에서 바뀌는 것')).toContainText('층으로 겹쳐 그리기 켬')
  if (shots) await page.screenshot({ path: join(shots, '02-republish-layers.png') })
  await republishDialog().getByRole('button', { name: '취소' }).click()
})

for (const installedVersion of [1, 2]) {
  test(`summarizes layers and new covers when replacing an unnumbered room with map format ${installedVersion}`, async () => {
    const name = 'unnumbered_side_room'
    createSideRoom(name)
    const map = readPlacement(game, name)
    const tilesets = [
      { layout: 16, name: 'snow_cover', upper: 'snow', lower: null, displayName: '눈 덮개', color: '#e3f3ff' },
      { layout: 16, name: 'grass_cover', upper: 'grass', lower: 'air', displayName: '풀 덮개', color: '#408040' },
      { layout: 47, name: 'sand_blob', upper: 'sand', lower: null, displayName: '모래 타일셋', color: '#ccaf73' }
    ] as const
    const links = installedVersion === 1 ? tilesets.slice(0, 2) : tilesets
    for (const { layout, name: asset, upper, lower, color, displayName } of links) {
      const files = tilesetFiles({ layout, view: 'side' })
      const dir = registeredRoomPath(game, asset)
      mkdirSync(dir)
      writeFileSync(join(dir, 'asset.json'), tileJson({ version: 1, kind: 'tileset', displayName }))
      writeFileSync(join(dir, 'tileset.json'), files['tileset.json'])
      const atlas = PNG.sync.read(files['tiles.png'])
      if (layout === 47) {
        writeFileSync(join(dir, 'lower.png'), PNG.sync.write(new PNG({ width: 16, height: 16 })))
      } else {
        const metadata = JSON.parse(files['tileset.json'].toString())
        const [ax, ay] = metadata.tiles.find(({ bitmask }: { bitmask: number }) => bitmask === 0).atlas
        for (let y = 0; y < 16; y++) {
          const start = ((ay * 16 + y) * atlas.width + ax * 16) * 4
          atlas.data.fill(0, start, start + 16 * 4)
        }
      }
      writeFileSync(join(dir, 'tiles.png'), PNG.sync.write(atlas))
      map.terrains.push({ id: upper, name: upper, color, pass: 'walk' })
      map.tilesets.push({ name: asset, upper, lower })
    }

    const placement = placementPath(game, name)
    // The 16-tile links are already present in the legacy room's working copy.
    if (installedVersion === 1) writeFileSync(placement, JSON.stringify(map))
    expect(publishRoom(game, name, openRoom(game, name).revision)).toMatchObject({ ok: true })
    expect(openRoom(game, name).versions?.inGame).toBeUndefined()
    if (installedVersion === 1) {
      const installedPath = join(registeredRoomPath(game, name), 'map.json')
      const { size, tileSize, view, terrain, terrains, props, missingTilesets, junctions, preview } =
        JSON.parse(readFileSync(installedPath, 'utf8')) as EditableMap
      writeFileSync(installedPath, JSON.stringify({
        version: 1, size, tileSize, view, terrain, terrains, props, missingTilesets, junctions, preview
      }))
    }
    map.terrainOrder = map.terrains.map(({ id }) => id)
    writeFileSync(placement, JSON.stringify(map))

    await restart()
    await card('make', name).or(card('registered', name)).first().click()
    await openRoomTab()
    await republish().click()
    const newCovers = installedVersion === 2 ? ' · 새 덮개 타일셋 「눈 덮개」, 「풀 덮개」' : ''
    await expect(dialogRow(republishDialog(), '게임에서 바뀌는 것'))
      .toHaveText(`게임에 든 방을 바꿈 · 층으로 겹쳐 그리기 켬${newCovers}`)
    if (installedVersion === 2 && process.env.W85GW_SHOTS) {
      await page.screenshot({ path: join(process.env.W85GW_SHOTS, '03-unnumbered-republish.png') })
    }
    await republishDialog().getByRole('button', { name: '취소' }).click()
  })
}

test('연결 해제 sets a tileset aside only when no cell is drawn with it; with cells left 게임에 넣기 names it, also after undo and reopening', async () => {
  const name = 'unlink_room'
  expect(createRoom(game, legacyRoom, name, [8, 8])).toEqual({ ok: true })
  const grass = 'color:#40a040', sand = 'color:#c0a060', cover = 'sand_cover'
  // An overlay tileset (lower side empty) whose material no terrain id names.
  const files = tilesetFiles({ layout: 16, view: 'quarter' })
  const metadata = JSON.parse(files['tileset.json'].toString())
  const atlas = PNG.sync.read(files['tiles.png'])
  const [ax, ay] = metadata.tiles.find(({ bitmask }: { bitmask: number }) => bitmask === 0).atlas
  const [tw, th] = [metadata.tileWidth, metadata.tileHeight]
  for (let y = 0; y < th; y++) atlas.data.fill(0, ((ay * th + y) * atlas.width + ax * tw) * 4, ((ay * th + y) * atlas.width + ax * tw + tw) * 4)
  const dir = registeredRoomPath(game, cover)
  mkdirSync(dir)
  writeFileSync(join(dir, 'asset.json'), tileJson({ version: 1, kind: 'tileset', displayName: '모래 덮개' }))
  writeFileSync(join(dir, 'tileset.json'), tileJson(metadata))
  writeFileSync(join(dir, 'tiles.png'), PNG.sync.write(atlas))
  const { passCheck: _passCheck, ...base } = readPlacement(game, name)
  let placement: RoomPlacement = { ...base, unusedTilesets: [cover], tilesets: [{ name: roomTiles, upper: lava, lower: floor }],
    terrains: [...base.terrains, { id: grass, name: grass, label: '풀밭', color: '#40a040', pass: 'walk' },
      { id: sand, name: sand, label: '모래', color: '#c0a060', pass: 'walk' }] }
  placement = paintRoomTerrain(placement, [[3, 3]], lava)
  writeFileSync(placementPath(game, name), JSON.stringify(writeMapOutput(placement, {})))
  const saved = () => readPlacement(game, name)
  const tileName = openRoom(game, name).tiles[roomTiles].displayName || roomTiles
  const alert = () => checks().getByText(`타일셋 「${tileName}」 연결 안 됨 · 「쓰지 않음」으로 빼거나 위·아래 지형을 연결`, { exact: true })
  const linked = saved().tilesets
  expect(linked).toEqual([{ name: roomTiles, upper: lava, lower: floor }])
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()
  await pickFrom(choose('타일셋'), roomTiles)

  // 용암 and 돌바닥 have cells: 연결 해제 leaves the tileset unlinked, not set aside.
  await roomButton('연결 해제').click()
  await expect.poll(() => saved().tilesets).toEqual([])
  expect(saved().unusedTilesets).toEqual([cover])
  await expect(alert()).toBeVisible()
  await roomButton('되돌리기').click()
  await expect.poll(() => saved().tilesets).toEqual(linked)
  await expect(alert()).toHaveCount(0)
  await roomButton('다시 하기').click()
  await expect.poll(() => saved().tilesets).toEqual([])
  expect(saved().unusedTilesets).toEqual([cover])

  // Reopened, it is still unlinked, and 게임에 넣기 stops on it by name until the person picks 쓰지 않음.
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await expect(alert()).toBeVisible()
  expect(saved().unusedTilesets).toEqual([cover])
  await publish().click()
  await confirmPublish().click()
  const review = room().locator('.room-stage-shell').getByRole('region', { name: '등록 미리보기' })
  await expect(review).toContainText(`연결 안 된 타일셋 「${tileName}」 · 「타일셋 연결」에서 「쓰지 않음」으로 빼거나 위·아래 지형을 연결하세요.`)
  if (process.env.RFROOM_SHOTS) await page.screenshot({ path: join(process.env.RFROOM_SHOTS, '01-unlink-blocked.png') })
  await review.getByRole('button', { name: '닫기' }).click()

  // A tileset whose terrains have no cells (풀밭, 모래 unpainted) goes aside with 연결 해제, as before.
  await openTerrain()
  await pickFrom(choose('타일셋'), roomTiles)
  await pickFrom(choose('위 지형'), grass)
  await pickFrom(choose('아래 지형'), sand)
  await roomButton('연결').click()
  await expect.poll(() => saved().tilesets).toEqual([{ name: roomTiles, upper: grass, lower: sand }])
  await roomButton('연결 해제').click()
  await expect.poll(() => saved().unusedTilesets).toEqual([cover, roomTiles])
  await expect(alert()).toHaveCount(0)

  // W84 리뷰: reopened, the overlay's link is forgotten and nothing names its upper terrain, so its fields wait for a pick.
  await pickFrom(choose('타일셋'), cover)
  await expect(choose('위 지형').locator('[aria-pressed="true"]')).toHaveCount(0)
  await expect(choose('아래 지형').locator('[aria-pressed="true"]')).toHaveAccessibleName('빈 곳 · 덮개')
  await expect(roomButton('연결')).toBeDisabled()
  await pickFrom(choose('위 지형'), sand)
  await expect(roomButton('연결')).toBeEnabled()
})

test('names the 47-piece tileset that keeps its edge out of the layers and the overlay that would draw it', async () => {
  const name = 'blob_layers'
  expect(createRoom(game, legacyRoom, name, [8, 8])).toEqual({ ok: true })
  const grass = 'color:#40a040', way = 'grass_way'
  const files = tilesetFiles({ layout: 47, view: 'quarter' })
  const dir = registeredRoomPath(game, way)
  mkdirSync(dir)
  writeFileSync(join(dir, 'asset.json'), tileJson({ version: 1, kind: 'tileset', displayName: '잔디길' }))
  for (const [file, data] of Object.entries(files)) if (file !== 'asset.json') writeFileSync(join(dir, file), data)
  const base = readPlacement(game, name)
  let placement: RoomPlacement = { ...base,
    terrains: [...base.terrains, { id: grass, name: grass, label: '풀밭', color: '#40a040', pass: 'walk' }],
    tilesets: [{ name: roomTiles, upper: lava, lower: floor }, { name: way, upper: grass, lower: floor }] }
  placement = paintRoomTerrain(placement, [[3, 3]], lava)
  placement = paintRoomTerrain(placement, [[4, 3]], grass)
  writeFileSync(placementPath(game, name), JSON.stringify({ ...writeMapOutput(placement, {}), terrainOrder: [floor, lava, grass] }))
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()
  await expect(tools().getByText('「잔디길」(47장)은 층으로 겹치지 않음 · 풀밭 덮개 타일셋을 연결하면 그 경계는 덮개로 그림', { exact: true })).toBeVisible()
  if (process.env.WROOM_SHOTS) await tools().screenshot({ path: join(process.env.WROOM_SHOTS, '03-47-notice.png') })
  // W84 리뷰: with 돌바닥 above 풀밭 the edge needs an overlay of 돌바닥, the side above now.
  const layers = () => tools().getByRole('list', { name: '층 순서 · 위가 위층' })
  await layers().getByRole('button', { name: '풀밭 층 옮기기 · 끌기 또는 위아래 화살표' }).focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => readPlacement(game, name).terrainOrder).toEqual([grass, floor, lava])
  const floorName = mapTerrainName(base.terrains.find(({ id }) => id === floor)!, base.terrains.findIndex(({ id }) => id === floor))
  await expect(tools().getByText(`「잔디길」(47장)은 층으로 겹치지 않음 · ${floorName} 덮개 타일셋을 연결하면 그 경계는 덮개로 그림`, { exact: true })).toBeVisible()
  // A long terrain name stays on one line with the whole name in its title, so every row has one height.
  const lavaName = layers().locator('.room-terrain-name', { hasText: /^Dark cooled lava/ })
  await expect(lavaName).toHaveAttribute('title', 'Dark cooled lava crust with sparse warm orange fissures.')
  const heights = await layers().getByRole('listitem').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))
  expect(new Set(heights).size).toBe(1)
  if (process.env.RFROOM_SHOTS) await tools().screenshot({ path: join(process.env.RFROOM_SHOTS, '02-47-notice-order.png') })
})

test('hiding or drawing a terrain in a layered side room keeps hidden terrains at the bottom of the order', async () => {
  const name = 'side_layers'
  const sky = 'A long background terrain name that needs to stay on one line'
  createSideRoom(name)
  const map = readPlacement(game, name)
  map.terrain[7].fill('floor')
  map.terrain[6][3] = 'grass'
  map.terrains = [
    ...map.terrains.map((terrain) => terrain.id === 'air' ? { ...terrain, name: sky, draw: false } : terrain),
    { id: 'grass', name: '풀밭', color: '#40a040', pass: 'walk' }
  ]
  writeFileSync(placementPath(game, name), JSON.stringify({ ...map, terrainOrder: ['air', 'floor', 'grass'] }))
  const order = () => readPlacement(game, name).terrainOrder
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()
  const layers = () => tools().getByRole('list', { name: '층 순서 · 위가 위층' })
  const rows = () => layers().getByRole('listitem').evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')))
  await expect.poll(rows).toEqual(['풀밭', '바닥', sky])

  const skyRow = layers().getByRole('listitem', { name: sky, exact: true })
  const skyName = skyRow.getByText(sky, { exact: true })
  const skyNote = skyRow.getByText('그리지 않음 · 맨 아래 고정', { exact: true })
  await expect(skyName).toHaveAttribute('title', sky)
  await expect(skyName).toHaveCSS('white-space', 'nowrap')
  await expect(skyName).toHaveCSS('text-overflow', 'ellipsis')
  expect(await skyName.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
  const nameBox = await skyName.boundingBox()
  const noteBox = await skyNote.boundingBox()
  const rowBox = await skyRow.boundingBox()
  expect(noteBox!.y).toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height)
  expect(noteBox!.x + noteBox!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 1)
  expect(await skyNote.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  if (process.env.W85GW_SHOTS) await page.screenshot({ path: join(process.env.W85GW_SHOTS, '04-hidden-row-long-name.png') })

  await brushes().getByRole('button', { name: '풀밭', exact: true }).click()
  const hide = hideTerrain()
  await hide.click()
  await expect.poll(order).toEqual(['air', 'grass', 'floor'])
  await expect.poll(rows).toEqual(['바닥', '풀밭', sky])
  await expect(layers().getByRole('listitem', { name: '풀밭', exact: true })).toContainText('그리지 않음 · 맨 아래 고정')
  await expect(layers().getByRole('button', { name: /^풀밭 층 옮기기/ })).toHaveCount(0)
  await hide.click()
  await expect.poll(() => readPlacement(game, name).terrains.find(({ id }) => id === 'grass')?.draw).toBe(true)
  await expect.poll(order).toEqual(['air', 'grass', 'floor'])
  await expect(layers().getByRole('button', { name: /^풀밭 층 옮기기/ })).toHaveCount(1)
})

test('offers layers in a room without tilesets and keeps a long layer list from pushing the tools away', async () => {
  const name = 'many_layers'
  createSideRoom(name)
  const map = readPlacement(game, name)
  const colors = Array.from({ length: 18 }, (_, i) => `#${(0x203040 + i * 0x060a04).toString(16)}`)
  map.terrains = [...map.terrains, ...colors.map((color) => ({ id: `color:${color}`, name: `color:${color}`, color, pass: 'walk' as const }))]
  map.terrain[7].fill('floor')
  colors.forEach((color, i) => { map.terrain[Math.floor(i / 8)][i % 8] = `color:${color}` })
  // 빈 땅, 바닥 and one color meet at a corner.
  map.terrain[6][3] = `color:${colors[0]}`
  writeFileSync(placementPath(game, name), JSON.stringify(map))
  const saved = () => readPlacement(game, name)
  expect(saved().tilesets).toEqual([])
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()

  await roomButton('층으로 겹쳐 그리기').click()
  await expect.poll(() => saved().terrainOrder?.length).toBe(20)
  const layers = () => tools().getByRole('list', { name: '층 순서 · 위가 위층' })
  const rows = () => layers().getByRole('listitem').evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')!))
  const handle = (label: string) => layers().getByRole('button', { name: `${label} 층 옮기기 · 끌기 또는 위아래 화살표` })
  const row = (label: string) => layers().getByRole('listitem', { name: label, exact: true })
  await expect.poll(async () => (await rows()).length).toBe(20)
  // The list scrolls inside a capped box instead of growing the tool panel.
  const size = await layers().evaluate((list) => [list.clientHeight, list.scrollHeight])
  expect(size[0]).toBeLessThanOrEqual(300)
  expect(size[1]).toBeGreaterThan(size[0])

  // Drag inside the scrolled list: the bottom layer goes above the fourth one from the bottom.
  const before = await rows()
  await layers().evaluate((list) => { list.scrollTop = list.scrollHeight })
  const [bottom, target] = [before.at(-1)!, before.at(-4)!]
  const from = (await handle(bottom).boundingBox())!
  const to = (await row(target).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 3, { steps: 6 })
  await page.mouse.up()
  await expect.poll(rows).toEqual([...before.slice(0, -4), bottom, ...before.slice(-4, -1)])
  // Arrow keys carry a layer up past the visible rows; the list scrolls to keep its handle in view.
  const moved = before.at(-2)!
  const start = (await rows()).indexOf(moved)
  await handle(moved).focus()
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await rows()).indexOf(moved)).toBe(start - 10)
  await expect(handle(moved)).toBeFocused()
  await expect(handle(moved)).toBeInViewport()
})

function movingLayerRoom(overlap: boolean) {
  const name = 'layer_ground_room'
  expect(createRoom(game, legacyRoom, name, [8, 8])).toEqual({ ok: true })
  const grass = 'color:#40a040', cover = 'moving_cover', cuts = 4
  // A moving 16-piece overlay: the bitmask-0 tile of every cut and the lower strip are transparent (「아래가 빈 곳」).
  const files = motionTilesetFiles({ cuts, layout: 16, view: 'quarter' })
  const metadata = JSON.parse(files['tileset.json'].toString())
  const [tw, th] = [metadata.tileWidth, metadata.tileHeight]
  const [ax, ay] = metadata.tiles.find(({ bitmask }: { bitmask: number }) => bitmask === 0).atlas
  const clearLower = (bytes: Buffer, count: number) => {
    const atlas = PNG.sync.read(bytes)
    for (let k = 0; k < count; k++) for (let y = 0; y < th; y++) {
      const start = ((k * atlas.height / count + ay * th + y) * atlas.width + ax * tw) * 4
      atlas.data.fill(0, start, start + tw * 4)
    }
    if (overlap) {
      for (let i = 3; i < atlas.data.length; i += 4) if (atlas.data[i]) atlas.data[i] = 128
    }
    return PNG.sync.write(atlas)
  }
  const transparent = (bytes: Buffer) => {
    const image = PNG.sync.read(bytes)
    image.data.fill(0)
    return PNG.sync.write(image)
  }
  const dir = registeredRoomPath(game, cover)
  mkdirSync(join(dir, 'motion'), { recursive: true })
  writeFileSync(join(dir, 'asset.json'), tileJson({ version: 1, kind: 'tileset', displayName: '움직이는 풀 덮개' }))
  writeFileSync(join(dir, 'tileset.json'), tileJson({ ...metadata, motion: { ...metadata.motion, side: 'upper' } }))
  writeFileSync(join(dir, 'tiles.png'), clearLower(files['tiles.png'], 1))
  writeFileSync(join(dir, 'motion/tiles.png'), clearLower(files['motion/tiles.png'], cuts))
  writeFileSync(join(dir, 'motion/lower.png'), transparent(files['motion/lower.png']))
  if (overlap) {
    const pair = registeredRoomPath(game, roomTiles)
    mkdirSync(join(pair, 'motion'), { recursive: true })
    for (const [file, data] of Object.entries(files)) writeFileSync(join(pair, file), data)
  }
  const base = readPlacement(game, name)
  let placement: RoomPlacement = { ...base,
    terrains: [...base.terrains, { id: grass, name: grass, label: '풀밭', color: '#40a040', pass: 'walk' }],
    tilesets: [{ name: roomTiles, upper: lava, lower: floor }, { name: cover, upper: grass, lower: null }] }
  placement = paintRoomTerrain(placement, [[2, 2], [3, 2], [2, 3], [3, 3]], lava)
  placement = paintRoomTerrain(placement, [[4, 2], [4, 3], [3, 4]], grass)
  writeFileSync(placementPath(game, name), JSON.stringify({ ...writeMapOutput(placement, {}), terrainOrder: [floor, lava, grass] }))
  return { name, cuts, cover, grass }
}

test('warns about overlapping motion without blocking room saves', async () => {
  const { name, cover } = movingLayerRoom(true)
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()
  await expect(room().locator('.room-motion-status')).toContainText(/움직임 겹침 [1-9]\d*픽셀/)
  const detail = tools().locator('details').filter({ hasText: '움직임 겹침' })
  await detail.locator('summary').click()
  await expect(detail).toContainText(/칸 \(\d+, \d+\)/)
  await expect(detail).toContainText(roomTiles)
  await expect(detail).toContainText(cover)
  await expect(detail).toContainText('그대로 저장할 수 있습니다')
  await tryInGodot(1, undefined, true)
  expect(existsSync(join(game, 'generated/rooms', name, '1', 'map.json'))).toBe(true)
})

test('draws reordered layers in the editor exactly like the saved ground and its moving cuts', async () => {
  const { name, cuts, grass } = movingLayerRoom(false)
  const saved = () => readPlacement(game, name)
  await restart()
  await card('make', name).click()
  await openRoomTab()
  await openTerrain()
  const overlay = appBoard().locator('.room-ground-motion')
  const ready = room().locator('.room-hints').getByText('물결 준비됨', { exact: true })
  // The still floor with the moving cut drawn over it, as one picture at game-pixel size.
  const editorFrame = async () => PNG.sync.read(Buffer.from((await overlay.evaluate((node: HTMLCanvasElement) => {
    const still = node.previousElementSibling as HTMLCanvasElement
    const image = document.createElement('canvas')
    image.width = still.width
    image.height = still.height
    const context = image.getContext('2d')!
    context.drawImage(still, 0, 0)
    context.drawImage(node, 0, 0)
    return image.toDataURL()
  })).split(',')[1], 'base64'))
  await expect(ready).toBeVisible()
  const before = await editorFrame()

  const handle = tools().getByRole('button', { name: '풀밭 층 옮기기 · 끌기 또는 위아래 화살표' })
  await handle.focus()
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => saved().terrainOrder).toEqual([floor, grass, lava])
  await expect(ready).toBeVisible()
  await expect.poll(async () => (await editorFrame()).data.equals(before.data)).toBe(false)
  await tryInGodot(1, undefined, true)

  const scene = join(game, 'generated/rooms', name, '1')
  const ground = PNG.sync.read(readFileSync(join(scene, 'map-ground.png')))
  const strip = PNG.sync.read(readFileSync(join(scene, 'map-ground-motion.png')))
  const motion = (JSON.parse(readFileSync(join(scene, 'map.json'), 'utf8')) as EditableMap & { ground: { motion: { block: Point; groups: { rows: Point; places: [number, number, number][] }[] } } }).ground.motion
  const [w, h] = motion.block
  // Saved cut k: map-ground.png with every moving block of column k drawn at its place.
  const savedFrames = Array.from({ length: cuts }, (_, k) => {
    const frame = new PNG({ width: ground.width, height: ground.height })
    ground.data.copy(frame.data)
    for (const { rows: [first], places } of motion.groups) {
      for (const [x, y, block] of places) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const from = (((first + block) * h + j) * strip.width + k * w + i) * 4
        if (strip.data[from + 3]) strip.data.copy(frame.data, ((y + j) * frame.width + x + i) * 4, from, from + 4)
      }
    }
    return frame
  })
  expect(motion.groups.length).toBeGreaterThan(0)
  expect(savedFrames[1].data.equals(savedFrames[0].data)).toBe(false)
  // The room's own pixels: the stage fills the outside of the room with the outside floor, the saved ground leaves it clear.
  const sameCut = (editor: PNG, frame: PNG) => {
    if (editor.width !== frame.width || editor.height !== frame.height) return false
    let compared = 0
    for (let i = 0; i < frame.data.length; i += 4) {
      if (ground.data[i + 3] === 0) continue
      compared++
      if (!editor.data.subarray(i, i + 4).equals(frame.data.subarray(i, i + 4))) return false
    }
    return compared > 1000
  }
  // Each picture the editor shows is one saved cut, and the cuts change as it plays.
  const seen = new Set<number>()
  await expect.poll(async () => {
    const editor = await editorFrame()
    const k = savedFrames.findIndex((frame) => sameCut(editor, frame))
    expect(k).not.toBe(-1)
    seen.add(k)
    return seen.size
  }, { timeout: 10_000 }).toBeGreaterThan(1)
})

test('offers the add-on update for quarter floor sides and layered props and still allows publishing', async ({}, testInfo) => {
  const loader = join(game, 'addons/workbench_play/map.gd')
  const source = readFileSync(loader, 'utf8')
  writeFileSync(loader, source.replace(/^const (QUARTER_FLOOR_API|PROP_LAYER_API) := .*\n/gm, ''))
  const make = join(game, 'art/make')
  mkdirSync(make, { recursive: true })
  writeFileSync(join(make, '_game.json'), JSON.stringify({ version: 1, view: 'quarter', tileSize: 16, floorThickness: 6 }))
  expect(createRoom(game, legacyRoom, blank, [8, 8])).toEqual({ ok: true })
  const placement = readPlacement(game, blank)
  const withVoid = paintRoomTerrain({ ...placement, terrains: placement.terrains.map(terrain =>
    terrain.id === lava ? { ...terrain, draw: false } : terrain), tilesets: [{ name: roomTiles, upper: lava, lower: floor }] },
  [[3, 3], [4, 3], [3, 4]], lava)
  writeFileSync(placementPath(game, blank), JSON.stringify(writeMapOutput(withVoid, {})))
  const warning = () => room().getByText(/높은 바닥의 옆면과 벽 밑단이 편집 화면과 다르게/)
  const update = () => roomButton('앱 것으로 바꾸기')
  await restart()
  await card('make', blank).click()
  await openRoomTab()
  await expect(room().getByLabel('방 칸 편집')).toBeVisible()
  // An old add-on is said from the start (W156 B4); what this room would lose joins it later.
  await expect(warning()).toHaveCount(0)
  await expect(update()).toBeVisible()

  const tile = join(registeredRoomPath(game, roomTiles), 'tileset.json')
  const quarterSides = { left: 80, right: 45, drop: 1, color: '#a47854' }
  writeFileSync(tile, JSON.stringify({ ...JSON.parse(readFileSync(tile, 'utf8')), quarterSides }))
  await list()
  await card('make', blank).click()
  await openRoomTab()
  await expect(addonSummary()).toContainText('애드온 업데이트 필요 · 안내 2')
  await expect(warning()).toBeHidden()
  await expect(update()).toBeVisible()

  prepareLayeredRoomProp()
  const withProp = { ...withVoid, props: [...withVoid.props, { name: 'draft_cave_rock', x: 2, y: 2 }] }
  writeFileSync(placementPath(game, blank), JSON.stringify(writeMapOutput(withProp, {})))
  await list()
  await card('make', blank).click()
  await openRoomTab()
  const motionWarning = room().getByText('Godot에서는 지금 정지 그림', { exact: true })
  await expect(addonSummary()).toContainText('애드온 업데이트 필요 · 안내 3')
  await expect(motionWarning).toBeHidden()
  await expect(update()).toBeVisible()
  await plainView()
  const board = await appBoard().boundingBox()
  expect(board).not.toBeNull()
  await addonSummary().click()
  await expect(warning()).toBeVisible()
  await expect(motionWarning).toBeVisible()
  const panel = room().locator('.room-addon-panel')
  await expect(panel).toContainText('쿼터뷰 바닥 두께')
  const detail = await panel.boundingBox()
  const stage = await room().locator('.room-stage').boundingBox()
  if (!detail || !stage) throw new Error('The expanded notice or board stage is missing')
  // It opens right under the tool bar, a border's width over the stage.
  expect(Math.abs(detail.y - stage.y)).toBeLessThanOrEqual(1)
  expect(detail.x + detail.width).toBeGreaterThan(stage.x)
  await expect.poll(() => appBoard().boundingBox()).toEqual(board)
  await page.screenshot({ path: testInfo.outputPath('room-addon-details.png') })
  await addonSummary().click()
  await expect(panel).toBeHidden()
  await expect.poll(() => appBoard().boundingBox()).toEqual(board)
  await roomButton('통행 확인').click()
  await expect(publish()).toBeEnabled()
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  const installed = JSON.parse(readFileSync(join(registeredRoomPath(game, blank), 'map.json'), 'utf8'))
  expect(installed.ground.floor).toMatchObject({ thickness: 6, styles: { [floor]: quarterSides } })
  expect(installed.ground.size).toEqual([128, 70])
  await expect(addonSummary()).toContainText('애드온 업데이트 필요')
  await update().click()
  await expect(warning()).toHaveCount(0)
  await expect(update()).toHaveCount(0)
  expect(readFileSync(loader, 'utf8')).toBe(source)
  await roomButton('4배').click()
  await openLayers()
  const outside = layerDock().getByRole('slider', { name: '방 밖 바닥 불투명도' })
  await outside.press('Home')
  await expect(outside).toHaveValue('0')
  await closeLayers()
  const passage = room().getByRole('button', { name: '통행 보기 켬', exact: true })
  await openView()
  if (await passage.isVisible()) await passage.click()
  await room().locator('.room-stage').evaluate(stage => { stage.scrollTop += 120 })
  await page.mouse.move(0, 0)
  await page.screenshot({ path: testInfo.outputPath('game-workbench-quarter-6px.png') })
})

test('updates the registered outside floor after only the add-on changes', async () => {
  copyWallRoom(appDir, game)
  const loader = join(game, 'addons/workbench_play/map.gd')
  const script = readFileSync(loader, 'utf8')
  writeFileSync(loader, script.replace(/^const OUTSIDE_API := .*\n/m, ''))
  await restart()
  await openWallRoom()
  await copyRoom()
  const form = page.getByRole('form', { name: '이 방으로 새 방' })
  await fillRoomFile(form, blank)
  await form.getByRole('button', { name: '새 방 만들기' }).click()
  await setBrightness('50')
  await expect.poll(() => readPlacement(game, blank).brightness).toBe(50)
  await publish().click()
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  const dir = registeredRoomPath(game, blank)
  const placement = readPlacement(game, blank)
  const oldPreview = sha256File(join(dir, 'map-preview.png'))
  await roomButton('앱 것으로 바꾸기').click()
  await expect(room().getByText(/애드온을 앱 것으로 바꿈/)).toBeVisible()
  const layers = room().locator('.room-stage-pad canvas.room-bitmap')
  await expect(layers).toHaveCount(3) // The empty space's colour is under both (W159 I3).
  const stage = await layers.evaluateAll(([, outside, ground]: HTMLCanvasElement[]) => {
    const image = document.createElement('canvas')
    image.width = ground.width
    image.height = ground.height
    const ctx = image.getContext('2d')!
    const zoom = parseFloat(ground.style.width) / ground.width
    ctx.drawImage(outside, (parseFloat(outside.style.left) - parseFloat(ground.style.left)) / zoom,
      (parseFloat(outside.style.top) - parseFloat(ground.style.top)) / zoom)
    ctx.drawImage(ground, 0, 0)
    return image.toDataURL().split(',')[1]
  })

  await republish().click()
  await republishDialog().getByRole('button', { name: '확인하고 다시 넣기' }).click()
  await expect(room().getByText('게임에 다시 넣었습니다', { exact: true })).toBeVisible()
  expect(readPlacement(game, blank)).toEqual(placement)
  expect(sha256File(join(dir, 'map-preview.png'))).not.toBe(oldPreview)
  const preview = PNG.sync.read(readFileSync(join(dir, 'map-preview.png')))
  const stageImage = PNG.sync.read(Buffer.from(stage, 'base64'))
  const ground = PNG.sync.read(readFileSync(join(dir, 'map-ground.png')))
  expect([preview.width, preview.height]).toEqual([stageImage.width, stageImage.height])
  let outsidePixels = 0, different = 0
  for (let i = 0; i < ground.data.length; i += 4) {
    if (ground.data[i + 3] !== 0 || stageImage.data[i + 3] !== 255) continue
    outsidePixels++
    if (!stageImage.data.subarray(i, i + 4).equals(preview.data.subarray(i, i + 4))) different++
  }
  expect(outsidePixels).toBeGreaterThan(1000)
  expect(different).toBe(0)
})

async function addStagePicture(name: string, color: number[], layer: 'back' | 'front', [x, y]: Point) {
  const file = join(root, name + '.png')
  const picture = new PNG({ width: 40, height: 24 })
  for (let i = 0; i < picture.data.length; i += 4) picture.data.set(color, i)
  writeFileSync(file, PNG.sync.write(picture))
  await app?.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  await roomButton('방 그림').click()
  await roomButton('그림 가져오기').click()
  // W65d (c0493fe2): the new picture is selected under its order name (「그림 1」); its fields keep the picture's id.
  await expect(room().getByRole('button', { name: /^그림 \d+$/, pressed: true })).toBeVisible()
  await openDetail()
  await picked().getByRole('button', { name: layer === 'back' ? '뒤에 두기' : '앞에 두기', exact: true }).click()
  await setValue('왼쪽 X', x)
  await setValue('위쪽 Y', y)
  await expect(appBoard().locator(`canvas[data-picture="${name}"]`)).toBeAttached()
}

// Read the finished art in DOM paint order at game-pixel resolution. Editor guides and chrome are separate.
async function compositeStage(selector: string, [x, y, width, height]: [number, number, number, number]) {
  const encoded = await room().locator(selector).evaluate((container, [x, y, width, height]) => {
    const layers = [...container.querySelectorAll<HTMLCanvasElement>('canvas.room-bitmap')]
    const scale = parseFloat(layers[0].style.width) / layers[0].width
    const image = document.createElement('canvas')
    image.width = width
    image.height = height
    const context = image.getContext('2d')!
    context.imageSmoothingEnabled = false
    for (const layer of layers) {
      const style = getComputedStyle(layer)
      context.globalAlpha = Number(style.opacity)
      context.drawImage(layer, parseFloat(style.left) / scale - x, parseFloat(style.top) / scale - y,
        parseFloat(layer.style.width) / scale, parseFloat(layer.style.height) / scale)
    }
    return image.toDataURL().split(',')[1]
  }, [x, y, width, height])
  return PNG.sync.read(Buffer.from(encoded, 'base64'))
}

// Captured with the same room fixtures on Phase 3 commit e22b8adf.
function stageGolden(name: string) {
  return PNG.sync.read(readFileSync(join(__dirname, '../fixtures/room-stage', name + '.png')))
}

function matchesRoomArt(actual: PNG, expected: PNG) {
  return actual.width === expected.width && actual.height === expected.height && actual.data.equals(expected.data)
}

async function expectStageGolden(name: string, actual: PNG) {
  if (matchesRoomArt(actual, stageGolden(name))) return
  await test.info().attach(name, { body: PNG.sync.write(actual), contentType: 'image/png' })
  expect(matchesRoomArt(actual, stageGolden(name)), name).toBe(true)
}

test('matches Phase 3 finished room art on the stage and in the camera', async () => {
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  await roomButton('높이').click()
  await page.mouse.click(...await raisedPoint([6.5, 2.5]))
  await expect.poll(() => mapHeight(wallDraft())?.heights[2][6]).toBe('1')
  await roomButton('놓기').click()
  await pickAsset('wall_actor')
  await page.mouse.click(...await raisedPoint([4.5, 3.5]))
  await expect.poll(() => wallDraft().actors[0]?.at).toEqual(roomCellFoot(wallSettings, [4, 3]))
  await addStagePicture('backdrop', [50, 90, 160, 255], 'back', [113, -20])
  const board = () => compositeStage('.room-board', [-16, -28, 288, 156])
  await expectStageGolden('raised-stage', await board())

  await setCamera(true)
  await setValue('화면 X', -12)
  await setValue('화면 Y', -28)
  const camera = () => compositeStage('.room-camera-preview', [0, 0, 256, 128])
  await expectStageGolden('raised-camera', await camera())

  for (const name of ['캐릭터·아이템·이펙트', '높은 바닥·계단', '방 그림 뒤']) {
    await openLayers()
    await layerButton(name).click()
    await closeLayers()
    expect(matchesRoomArt(await camera(), stageGolden('raised-camera')), name).toBe(false)
    await setCamera(false)
    expect(matchesRoomArt(await board(), stageGolden('raised-stage')), name).toBe(false)
    await openLayers()
    await layerButton(name).click()
    await closeLayers()
    await expectStageGolden('raised-stage', await board())
    await setCamera(true)
    await expectStageGolden('raised-camera', await camera())
  }
})

test('composites the old outside floor once on both sides of the ground canvas', async () => {
  const loader = join(game, 'addons/workbench_play/map.gd')
  const source = readFileSync(loader, 'utf8')
  writeFileSync(loader, source.replace(/^const OUTSIDE_API := .*\n/m, ''))
  await openLegacy()
  // A front picture enables the camera without switching the legacy ground to the back-picture path.
  await addStagePicture('marker', [50, 90, 160, 255], 'front', [112, 28])
  const board = () => compositeStage('.room-board', [-16, 0, 256, 112])
  await expectStageGolden('old-addon-stage', await board())
  await setCamera(true)
  await setValue('화면 X', -12)
  const camera = () => compositeStage('.room-camera-preview', [0, 0, 480, 270])
  await expectStageGolden('old-addon-camera', await camera())
  await openLayers()
  const outside = layerDock().getByRole('slider', { name: '방 밖 바닥 불투명도' })
  await outside.press('Home')
  for (let i = 0; i < 5; i++) await outside.press('PageUp')
  await expect(outside).toHaveValue('50')
  await closeLayers()
  const cameraArt = await camera()
  expect([rgba(cameraArt, 11, 56)[3], rgba(cameraArt, 12, 56)[3]]).toEqual([128, 128])
  await setCamera(false)
  const stageArt = await board()
  expect([rgba(stageArt, 15, 56)[3], rgba(stageArt, 16, 56)[3]]).toEqual([128, 128])
})

test('turns a character left, saves numbered versions and compares the newest with the room', async () => {
  copyWallRoom(appDir, game, true)
  await restart()
  await openWallRoom()
  await roomButton('놓기').click()
  await pickAsset('wall_actor')
  // A tab shows another kind while a character is still picked to place.
  const tabs = palette().getByRole('group', { name: '놓을 것의 종류' })
  const actorCard = palette().getByRole('button', { name: 'wall_actor', exact: true })
  await expect(actorCard).toHaveAttribute('aria-pressed', 'true')
  await tabs.getByRole('button', { name: /^소품 / }).click()
  await expect(tabs.getByRole('button', { name: /^소품 / })).toHaveAttribute('aria-pressed', 'true')
  await expect(actorCard).toHaveCount(0)
  await tabs.getByRole('button', { name: /^캐릭터 / }).click()
  await expect(actorCard).toHaveAttribute('aria-pressed', 'true')
  await wallClick([4, 3])
  await expect.poll(() => wallDraft().actors[0]?.at).toEqual(roomCellFoot(wallSettings, [4, 3]))
  await godotRow().getByRole('button', { name: '이 방의 주인공 시작 정하기' }).click()
  await pickFrom(godotRow().getByLabel('주인공 시작 캐릭터'), '0')
  await expect.poll(() => wallDraft().actors[0]?.tag).toBe('player')
  await expect(checks().getByText('주인공 시작 없음 · 통행은 출입구에서 셈', { exact: true })).toHaveCount(0)
  const facing = picked().getByRole('group', { name: '보는 쪽' })
  await expect(facing.getByRole('button', { name: '오른쪽', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await facing.getByRole('button', { name: '왼쪽', exact: true }).click()
  await expect.poll(() => wallDraft().actors[0]?.facing).toBe('left')
  // Only 「왼쪽」 is written: a room from before 보는 쪽 reads as drawn.
  await facing.getByRole('button', { name: '오른쪽', exact: true }).click()
  await expect.poll(() => Object.hasOwn(wallDraft().actors[0], 'facing')).toBe(false)
  await facing.getByRole('button', { name: '왼쪽', exact: true }).click()
  await expect.poll(() => wallDraft().actors[0]?.facing).toBe('left')

  const saved = room().getByRole('region', { name: '저장한 방' })
  const save = roomButton('판으로 저장')
  const footer = room().locator('.read-bar')
  const compare = footer.getByRole('button', { name: /판과 견주기$|^견주기 닫기$/ })
  await expect(compare).toBeDisabled()
  await openList(/^저장한 방$/)
  await expect(saved.getByRole('listitem')).toHaveText(['저장한 판 없음'])
  await save.click()
  await expect(saved.getByRole('listitem').first()).toContainText('1판')
  await expect(save).toBeDisabled()
  await expect.soft(footer.getByText('저장할 변경 없음', { exact: true })).toBeInViewport({ ratio: 1, timeout: 2000 })
  await expect(compare).toBeDisabled()
  await expect.soft(footer.getByText('1판과 같음', { exact: true })).toBeInViewport({ ratio: 1, timeout: 2000 })
  await expect(room().locator('.screen-head-status')).toContainText('저장한 방 1판')
  expect(JSON.parse(readFileSync(join(game, roomVersionsFolder(wallRoom), '1.json'), 'utf8')).actors[0].facing).toBe('left')

  await openFine()
  await picked().getByRole('button', { name: '오른쪽 아래 칸으로' }).click()
  await expect.poll(() => wallDraft().actors[0]?.at).toEqual(roomCellFoot(wallSettings, [5, 3]))
  await expect(room().locator('.screen-head-status')).toContainText('저장한 방 1판 뒤로 1건 고침')
  await expect(compare).toHaveText('1판과 견주기')
  await expect(footer.getByText('저장할 변경 없음', { exact: true })).toHaveCount(0)
  await expect(footer.getByText('1판과 같음', { exact: true })).toHaveCount(0)
  await compare.click()
  const view = room().getByRole('group', { name: '1판과 지금 방 견주기' })
  await expect(view).toBeVisible()
  await view.getByRole('button', { name: '겹쳐 보기' }).click()
  const opacity = view.getByRole('slider', { name: '지금 방 불투명도' })
  await opacity.press('Home')
  await expect(view.locator('.room-compare-layer').last()).toHaveCSS('opacity', '0')
  await opacity.press('End')
  await expect(view.locator('.room-compare-layer').last()).toHaveCSS('opacity', '1')
  await view.getByRole('button', { name: '밀어 보기' }).click()
  await expect(opacity).toHaveCount(0)
  await expect(compare).toHaveText('견주기 닫기')
  await expect(compare).toHaveAttribute('aria-pressed', 'true')
  await compare.click()
  await expect(view).toHaveCount(0)
  await save.click()
  await expect(saved.getByRole('listitem')).toHaveCount(2)
  await expect(saved.getByRole('listitem').first()).toContainText('2판')
})

test('B14 shows a motion-only character import newer than the saved room', async () => {
  copyWallRoom(appDir, game, true)
  const bundle = join(root, 'bundle')
  cpSync(join(appDir, 'tests/fixtures/aixel-bundle'), bundle, { recursive: true })
  const initial = importAixelBundle(bundle, game)
  expect(initial.status).toBe('installed')
  const asset = basename(initial.dir)
  const name = 'aixel 용암 슬라임'
  await restart()
  await openWallRoom()
  await roomButton('놓기').click()
  await pickAsset(name)
  const actorCard = () => palette().getByRole('button', { name, exact: true })
  await expect(actorCard()).toHaveAttribute('title', /aixel 1번째 묶음/)
  await wallClick([4, 3])
  await expect.poll(() => wallDraft().actors.some(actor => actor.asset === asset)).toBe(true)
  const save = roomButton('판으로 저장')
  await save.click()
  const version = (number: number) => join(game, roomVersionsFolder(wallRoom), number + '.json')
  await expect.poll(() => existsSync(version(1))).toBe(true)
  await expect(godotRow().getByText(/새로 가져옴/)).toHaveCount(0)

  const manifestPath = join(bundle, 'export.json')
  const layoutPath = join(bundle, 'asset.json')
  const walking = join(bundle, '걷기.png')
  cpSync(join(bundle, '기준그림.png'), walking)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
  writeFileSync(layoutPath, JSON.stringify({
    ...layout, motions: { ...layout.motions, 걷기: layout.motions.기준그림 }
  }))
  writeFileSync(manifestPath, JSON.stringify({
    ...manifest, exportVersion: 2,
    motions: { ...manifest.motions, 걷기: { motionId: randomUUID() } },
    files: { ...manifest.files, 'asset.json': sha256File(layoutPath), '걷기.png': sha256File(walking) }
  }))
  expect(importAixelBundle(bundle, game).status).toBe('updated')
  await openWallRoom()
  await expect(godotRow().getByText(/새로 가져옴 · aixel 2번째 묶음.*이동 걷기/)).toBeVisible()
  await expect(save).toBeDisabled()
  await roomButton('놓기').click()
  await pickAsset(name)
  await expect(actorCard()).toHaveAttribute('title', /aixel 2번째 묶음/)
  await expect(actorCard().getByText('새로 가져옴', { exact: true })).toBeVisible()
  const placement = wallDraft()
  await godotRow().getByRole('button', { name: '확인', exact: true }).click()
  await expect(save).toBeDisabled()
  expect(existsSync(version(2))).toBe(false)
  expect(wallDraft()).toEqual(placement)
  await expect(godotRow().getByText(/새로 가져옴/)).toHaveCount(0)
  await expect(actorCard()).toHaveAttribute('title', /aixel 2번째 묶음/)
  await expect(actorCard().getByText('새로 가져옴', { exact: true })).toHaveCount(0)
  await openWallRoom()
  await expect(godotRow().getByText(/새로 가져옴/)).toHaveCount(0)
})

test('keeps what was tried in Godot for each version and warns before putting in a failed one', async () => {
  copyWallRoom(appDir, game, true)
  // A game that says it reads no app room still gets the code-AI note (W60d: the add-on alone no longer asks for it).
  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({ version: 1, maps: [] }))
  const name = 'tried_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  // A room whose 통행 is unchecked can be tried but not put in yet.
  writeFileSync(placementPath(game, name), JSON.stringify({ ...readPlacement(game, name), passCheck: 'needed' }))
  await restart()
  await card('make', name).click()
  await expect(roomCanvas()).toBeVisible()
  const checks = () => JSON.parse(readFileSync(join(game, roomChecksPath(name)), 'utf8')).checks

  // Opening Godot can fail: the version is saved and its scene made, but nothing says it was opened.
  await app!.evaluate(({ ipcMain }, channel) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => ({ ok: false, message: 'Godot 실행 파일을 찾을 수 없습니다.' }))
  }, IPC.playGodotScene)
  await roomButton('Godot에서 해 보기').click()
  await page.getByRole('dialog', { name: '해 보기 전에 확인할 방' }).getByRole('button', { name: '이 방 빼고 해 보기' }).click()
  await expect(godotRow().getByRole('alert')).toContainText('Godot 실행 파일을 찾을 수 없습니다.')
  await expect(godotHeadline()).toHaveText('저장한 방 1판 · 확인 전')
  expect(existsSync(join(game, 'generated/rooms', name, '1/room.tscn'))).toBe(true)
  expect(existsSync(join(game, roomChecksPath(name)))).toBe(false)
  await expect(godotRow().getByRole('button', { name: '문제 없음', exact: true })).toHaveCount(0)

  await tryInGodot(1, undefined, true)
  expect(checks()).toEqual([{ version: 1, sceneOpenedAt: expect.any(String) }])
  await godotRow().getByRole('button', { name: '문제 있음', exact: true }).click()
  const memo = godotRow().getByRole('textbox', { name: '문제 메모' })
  await expect(memo).toBeFocused()
  await memo.fill('문이 안 열림')
  await godotRow().getByRole('button', { name: '남기기', exact: true }).click()
  await expect(godotHeadline()).toHaveText('저장한 방 1판 · 직접 해 봄 · 문제 있음 · 문이 안 열림')
  await expect(godotRow().getByRole('button', { name: '문제 있음', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await openList(/^저장한 방$/)
  await expect(room().getByRole('region', { name: '저장한 방' }).getByRole('listitem').first())
    .toContainText('장면 열었음 · 직접 해 봄 · 문제 있음 · 문이 안 열림')
  await room().getByRole('region', { name: '확인할 것' }).getByRole('button', { name: '통행 확인', exact: true }).click()
  await publish().click()
  await expect(publishDialog().locator('.room-publish-caution'))
    .toHaveText('주의 1판은 「문제 있음」으로 남긴 판(문이 안 열림) · 그래도 넣을까요?')
  // The code-AI note and 「복사」 share one line, above a separate line of 취소 and 넣기.
  const handoff = await publishDialog().locator('.room-publish-handoff').boundingBox()
  const note = await publishDialog().getByText('게임 코드 연결 필요 · 복사한 글을 코드 AI에게 보내세요.').boundingBox()
  const copy = await publishDialog().locator('.room-publish-handoff').getByRole('button', { name: '복사', exact: true }).boundingBox()
  const cancel = await publishDialog().getByRole('button', { name: '취소', exact: true }).boundingBox()
  expect(Math.abs((copy!.y + copy!.height / 2) - (note!.y + note!.height / 2))).toBeLessThan(4)
  expect(copy!.x).toBeGreaterThan(note!.x + note!.width)
  expect(cancel!.y).toBeGreaterThanOrEqual(handoff!.y + handoff!.height)
  await publishDialog().getByRole('button', { name: '취소', exact: true }).click()

  await godotRow().getByRole('button', { name: '문제 없음', exact: true }).click()
  await expect(godotHeadline()).toHaveText('저장한 방 1판 · 직접 해 봄 · 문제 없음')
  expect(checks()).toMatchObject([{ version: 1, tried: { result: 'ok' } }])
  await expect(publish()).toHaveClass(/btn-primary/)
  await expect(godotRow().locator('.btn-primary')).toHaveCount(1)
  await expect(publish()).toHaveCSS('background-color', 'rgb(255, 175, 98)')
  await publish().click()
  await expect(publishDialog().locator('.room-publish-caution')).toHaveCount(0)
  await expect(dialogRow(publishDialog(), '넣을 것')).toContainText('저장한 방 1판')
  await expect(dialogRow(publishDialog(), '직접 해 봄')).toHaveText('1판 · 장면 열었음 · 직접 해 봄 · 문제 없음')
  await confirmPublish().click()
  await expect(room().getByText('게임에 넣었습니다', { exact: true })).toBeVisible()
  // The version number travels through the real 넣기 IPC into the version record.
  await expect.poll(() => JSON.parse(readFileSync(join(game, roomVersionsFolder(name), 'index.json'), 'utf8')).inGame).toBe(1)
  await expect(room().getByRole('region', { name: '저장한 방' }).getByText('게임에 들어 있음', { exact: true })).toBeVisible()
  await expect(godotRow()).toContainText('게임에 1판 · 최신')
})

test('warns before putting in a version nobody tried, and a try from there puts it in', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'untried_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  expect(createRoom(game, wallRoom, 'other_untried_room', [8, 8], '모래 언덕')).toMatchObject({ ok: true })
  await restart()
  await card('make', name).click()
  await expect(roomCanvas()).toBeVisible()
  await publish().click()
  await expect(publishDialog().locator('.room-publish-caution')).toHaveText('주의 1판은 직접 해 본 기록 없음 · 그래도 넣을까요?')
  // W65d: without a record only the caution says so; the 「직접 해 봄」 row is left out.
  await expect(dialogRow(publishDialog(), '직접 해 봄')).toHaveCount(0)
  await expect(publishDialog()).toContainText('「모래 언덕」')
  await tryInGodot(1, publishDialog().getByRole('button', { name: '게임에 넣고 Godot에서 해 보기' }))
  await expect(publishDialog()).toHaveCount(0)
  await expect(godotRow()).toContainText('게임에 1판 · 최신')
})

test('keeps the pass check reachable after an earlier version was tried and the newest scene is open', async () => {
  copyWallRoom(appDir, game, true)
  const name = 'pass_after_try'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  await restart()
  await card('make', name).click()
  await expect(roomCanvas()).toBeVisible()
  await tryInGodot(1)
  await godotRow().getByRole('button', { name: '문제 없음', exact: true }).click()
  await expect(godotHeadline()).toHaveText('저장한 방 1판 · 직접 해 봄 · 문제 없음')
  // A resize asks for a pass check before the room goes in.
  await clickMore('방 크기 바꾸기')
  const resize = room().getByRole('dialog', { name: '방 크기 바꾸기' })
  await typeNumber(resize, '가로 칸 수', 9)
  await resize.getByRole('button', { name: '크기 바꾸기', exact: true }).click()
  await expect.poll(() => readPlacement(game, name).size).toEqual([9, 8])
  await tryInGodot(2, undefined, true)
  await expect(godotRow().getByRole('button', { name: '문제 없음', exact: true })).toBeVisible()
  // The earlier version keeps its own record in the version list.
  await openList(/^저장한 방$/)
  await expect(room().getByRole('region', { name: '저장한 방' }).getByRole('listitem').nth(1)).toContainText('1판')
  await expect(room().getByRole('region', { name: '저장한 방' }).getByRole('listitem').nth(1)).toContainText('직접 해 봄 · 문제 없음')
  const check = checks().getByRole('button', { name: '통행 확인', exact: true })
  await expect(check).toBeVisible()
  await expect(publish()).toBeDisabled()
  await check.click()
  await expect(publish()).toBeEnabled()
})

test('plays ground motion under room lights, reuses it during a drag, and rebakes it after a terrain stroke', async () => {
  const rock = 'draft_cave_rock'
  const material = 'draft_cave_stone'
  const loader = join(game, 'addons/workbench_play/map.gd')
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const (?:PROP_LAYER|GROUND_MOTION)_API := .*\n/gm, ''))
  if (!app) throw new Error('The app is missing')
  const pixels = Array.from({ length: 16 * 8 }, (_, i) => diamondPixel(i % 16, Math.floor(i / 16), 16, 8))
  await app.evaluate(({ ipcMain }, { channel, tileset, upper, lower, rock, material, pixels }) => {
    type Handler = (...args: unknown[]) => Promise<RoomOpen>
    const handlers = (ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, Handler> })._invokeHandlers
    const open = handlers.get(channel)!
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (...args) => {
      const result = await open(...args)
      if (!('placement' in result)) return result
      const cuts = [100, 160, 200, 240].map(tone => {
        const image = { width: 16, height: 8, data: Uint8Array.from(pixels.flatMap(opaque =>
          opaque ? [tone, tone, tone, 255] : [0, 0, 0, 0])) }
        return { tiles: Object.fromEntries(Array.from({ length: 16 }, (_, mask) => [mask, image])), lowerImage: image }
      })
      const prop = result.props[rock]
      const passEdits = [
        ...result.placement.passEdits, ...[4, 5, 6].flatMap(y => [7, 8, 9].flatMap(x =>
          x === 8 && y === 5 ? [] : [{ x, y, pass: 'block' as const }]))
      ]
      const pass = result.placement.pass.map((row, y) =>
        [...row].map((mark, x) => passEdits.some(edit => edit.x === x && edit.y === y) ? '#' : mark).join(''))
      return {
        ...result,
        placement: { ...result.placement, brightness: 30, tilesets: [{ name: tileset, upper, lower }],
          exits: [{ id: 'return', cell: [2, 2] }], pass, passEdits,
          terrains: result.placement.terrains.map((terrain) => terrain.id === lower ? { ...terrain, material } : terrain) },
        tiles: { ...result.tiles, [tileset]: { ...cuts[0], upper, lower, layout: 16, motion: { durations: [200, 200, 200, 200], cuts } } },
        props: { ...result.props, [rock]: { ...prop, animated: true,
          light: { color: '#ffffff', radius: 32, at: [prop.anchor[0] + 40, prop.anchor[1]] }, layers: [
          { sheet: prop.image, durations: [100], cellWidth: prop.image.width,
            cellHeight: prop.image.height, columns: 1, x: 0, y: 0, blend: 'normal' }
        ] } }
      }
    })
  }, { channel: IPC.makerRoomOpen, tileset: roomTiles, upper: floor, lower: lava, rock, material, pixels })

  const start = Date.UTC(2026, 0, 1)
  await page.clock.install({ time: start })
  await page.clock.pauseAt(start + 10_000)
  await openLegacy()
  const overlay = appBoard().locator('.room-ground-motion')
  const addonPrompt = room().getByText(/움직이는 소품, 움직이는 바닥을 게임에서 쓰려면/)
  // W95: the add-on notice is one fixed line (「… · 자세히」); its sentence shows once it is opened, over the board.
  const addonSummary = room().locator('.room-addon-details > summary')
  await page.clock.runFor(32)
  await expect(overlay).toBeVisible()
  await expect(room().locator('.room-hints').getByText('물결 준비됨', { exact: true })).toBeVisible()
  await expect(room().locator('.view-bar').getByText('물결 준비됨', { exact: true })).toHaveCount(0)
  await expect(addonSummary).toContainText('애드온')
  await expect(addonPrompt).toBeHidden()
  await addonSummary.click()
  await expect(addonPrompt).toBeVisible()
  await addonSummary.click()
  await expect(addonPrompt).toBeHidden()
  const first = await overlay.evaluate((node: HTMLCanvasElement) => {
    const { width, height } = node
    const base = node.previousElementSibling as HTMLCanvasElement
    const still = base.getContext('2d')!.getImageData(0, 0, width, height).data
    const moving = node.getContext('2d')!.getImageData(0, 0, width, height).data
    let dark = 0, lit = 0, shadow = 0, hatch = 0, different = 0
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (moving[i + 3]) {
        if (moving[i] === 30) dark++
        if (moving[i] > 30) lit++
        if (moving.slice(i, i + 4).some((value, j) => value !== still[i + j])) different++
      } else if (still[i + 3] === 255 && still[i] === 5 && still[i + 1] === 10 && still[i + 2] === 14) {
        shadow++
      } else if (still[i + 3] === 255 && still[i] === 67 && still[i + 1] === 60 && still[i + 2] === 38) {
        hatch++
      }
    }
    return { dark, lit, shadow, hatch, different, picture: node.toDataURL(), staticPicture: base.toDataURL() }
  })
  expect(first.dark).toBeGreaterThan(0)
  expect(first.lit).toBeGreaterThan(0)
  expect(first.shadow).toBe(0)
  expect(first.hatch).toBeGreaterThan(0)
  expect(first.different).toBe(0)
  await page.clock.runFor(210)
  const picture = () => overlay.evaluate((node: HTMLCanvasElement) => node.toDataURL())
  expect(await picture()).not.toBe(first.picture)
  const toggle = room().getByRole('button', { name: /^움직임 보기 / })
  await openView()
  await toggle.click()
  await expect(overlay).toHaveCount(0)
  await page.clock.runFor(210)
  const staticFloor = appBoard().locator('.room-floor canvas')
  expect(await staticFloor.evaluate((node: HTMLCanvasElement) => node.toDataURL())).toBe(first.staticPicture)
  await openView()
  await toggle.click()
  await expect(overlay).toBeVisible()
  const strips = await page.evaluateHandle(() => {
    const ctx = CanvasRenderingContext2D.prototype
    const original = ctx.putImageData
    let count = 0
    ctx.putImageData = function (this: CanvasRenderingContext2D, ...args: [ImageData, number, number] | Parameters<typeof original>) {
      if (args[0].width === 64 && args[0].height === 8) count++
      Reflect.apply(original, this, args)
    }
    return { count: () => count, restore: () => { ctx.putImageData = original } }
  })
  await roomButton('놓기').click()
  const [fromX, fromY] = await placementDragPoint(oldSettings, [1, 1])
  const targets = await Promise.all(([2, 3, 4, 5] as const).map(x => placementDragPoint(oldSettings, [x, 2])))
  await page.mouse.move(fromX, fromY - 4)
  const started = performance.now()
  await page.mouse.down()
  for (let sample = 0; sample < 10; sample++) {
    for (const [x, y] of targets) {
      await page.mouse.move(x, y - 4)
      await page.evaluate(() => document.body.getBoundingClientRect().width)
    }
  }
  const elapsed = performance.now() - started
  await expect(room().getByText(/끄는 중 · 칸/)).toBeVisible()
  const duringDrag = await picture()
  await page.clock.runFor(210)
  expect(await picture()).not.toBe(duringDrag)
  const dragStrips = await strips.evaluate((probe) => probe.count())
  if (process.env.M46_BENCHMARK) console.log(`40 drag moves: ${elapsed.toFixed(1)} ms, ${dragStrips} ground-motion strips`)
  await page.mouse.up()
  expect(dragStrips).toBe(0)
  expect(await strips.evaluate((probe) => probe.count())).toBeGreaterThan(dragStrips)
  await expect.poll(() => readPlacement(game, legacyRoom).props[0]).toMatchObject({ x: 5, y: 2 })

  await openTerrain()
  await expect(room().getByText('움직임 있음', { exact: true })).toHaveCount(2)
  const repeatNotice = room().getByText('반복 재질 · 물결 없음', { exact: true })
  await expect(repeatNotice).toBeVisible()
  await expect(room().getByText('끊으면 칸 4개를 타일셋으로 다시 그림', { exact: true })).toBeVisible()
  await roomButton('재질 연결 끊기').click()
  await expect(repeatNotice).toHaveCount(0)
  await roomButton('되돌리기').click()
  await expect(repeatNotice).toBeVisible()
  await roomButton('재질 연결 끊기').click()
  await page.clock.runFor(32)
  await expect(overlay).toBeVisible()
  const beforeStroke = await strips.evaluate((probe) => probe.count())
  await lavaBrush().click()
  await page.mouse.move(...await cell(oldSettings, [4, 4]))
  const boardBeforeStroke = await appBoard().boundingBox()
  await page.mouse.down()
  await expect(overlay).toHaveCount(0)
  await expect(addonSummary).toContainText('애드온')
  expect(await appBoard().boundingBox()).toEqual(boardBeforeStroke)
  await page.mouse.move(...await cell(oldSettings, [5, 4]))
  await page.mouse.up()
  await expect(room().getByText('물결 다시 굽는 중', { exact: true })).toBeVisible()
  await page.clock.runFor(32)
  await expect(overlay).toBeVisible()
  expect(await strips.evaluate((probe) => probe.count())).toBeGreaterThan(beforeStroke)
  await strips.evaluate((probe) => probe.restore())
  await strips.dispose()
  await page.clock.resume()
  await expect.poll(() => readPlacement(game, legacyRoom).terrain[4].slice(4, 6)).toEqual([lava, lava])
  rmSync(loader)
  useOwnRoomLoader(game, ['pictures'])
  await list()
  await openLegacy()
  await expect(overlay).toBeVisible()
  await expect(addonSummary).toContainText('게임의 방 로더 사용')
  await addonSummary.click()
  const stoppedMotion = room().getByText('게임에서는 지금 멈춘 물(Godot에서 해 보기에서는 움직임)', { exact: true })
  await expect(stoppedMotion).toBeVisible()
  useOwnRoomLoader(game, ['pictures', 'groundMotion'])
  await list()
  await openLegacy()
  await expect(overlay).toBeVisible()
  await expect(addonSummary).toContainText('게임의 방 로더 사용')
  await addonSummary.click()
  await expect(stoppedMotion).toHaveCount(0)
})

test('shows an urgent alert under the fixed cards without moving them and points to it from the Godot row', async () => {
  // The alert lies over the stage: the room, the bars and the cards stay where they are (W60d review 8).
  await openLegacy()
  const fixed = () => Promise.all([appBoard(), godotRow(), brushes(), room().getByRole('region', { name: '고른 지형', exact: true }), room().getByRole('button', { name: '저장한 방', exact: true })]
    .map((locator) => locator.boundingBox()))
  await openTerrain()
  await lavaBrush().click()
  const before = await fixed()
  // Another window saves the room, so this window's next stroke cannot be saved.
  writeFileSync(placementPath(game, legacyRoom), JSON.stringify({ ...readPlacement(game, legacyRoom), brightness: 50 }))
  await page.mouse.click(...await cell(oldSettings, [4, 4]))
  const alerts = room().getByRole('region', { name: '알림', exact: true })
  await expect(alerts.getByRole('alert')).toContainText('다른 창이나 파일에서 방이 바뀌었습니다')
  expect(await fixed()).toEqual(before)
  // The stroke also asks for a pass check: that button stays, and 「알림 보기」 sits beside it.
  await expect(checks().getByRole('button', { name: '통행 확인', exact: true })).toBeVisible()
  // The error and the fixed version buttons remain visible while the side cards keep their positions.
  const footer = room().locator('.read-bar')
  await expect(footer.getByText('작업 파일 저장 실패', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(footer.getByRole('button', { name: '판과 견주기', exact: true })).toBeInViewport({ ratio: 1 })
  await checks().getByRole('button', { name: '알림 보기', exact: true }).click()
  await expect(alerts).toBeFocused()

  await app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 900))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1100)
  await expect(roomButton('Godot에서 해 보기')).toBeVisible()
  expect(await godotRow().evaluate((row) => {
    const status = row.querySelector('.room-godot-status')!.getBoundingClientRect()
    const actions = row.querySelector('.room-godot-actions')!.getBoundingClientRect()
    // One line now (W163): beside the status or below it, never over it.
    return (actions.top >= status.bottom || actions.left >= status.right) && actions.right <= row.getBoundingClientRect().right
  })).toBe(true)
  await expect(room().getByRole('button', { name: /^이름표 / })).toBeVisible()
})


test('g5 keeps room version actions and layer controls within reach above and below the canvas', async ({}, testInfo) => {
  copyWallRoom(appDir, game, true)
  await restart()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 760))
  await openWallRoom()
  const footer = room().locator('.read-bar')
  const save = footer.getByRole('button', { name: '판으로 저장', exact: true })
  const compare = footer.getByRole('button', { name: '1판과 견주기', exact: true })
  const run = roomButton('Godot에서 해 보기')
  const layers = room().locator('.view-bar .room-layers')
  const toggle = layers.locator('summary')
  const viewport = { ratio: 1, timeout: 2000 }
  const shot = (name: string) => page.screenshot({ scale: 'css', path: testInfo.outputPath(`${name}.png`) })
  await shot('room-workspace')
  await expect.soft(save).toBeInViewport(viewport)
  await expect.soft(run).toHaveCount(1, { timeout: 2000 })
  await expect.soft(room().locator('.screen-head').getByRole('button', { name: 'Godot에서 해 보기' })).toBeInViewport(viewport)
  await expect.soft(toggle).toBeInViewport(viewport)
  expect(testInfo.errors).toHaveLength(0)

  await save.click()
  // On a low window the list lies over the sun: close it.
  await room().getByRole('button', { name: /^놓은 것 \d+개$/ }).click()
  await setBrightness('50')
  await expect(footer.getByText('작업 파일 저장됨', { exact: true })).toBeVisible()
  await expect(compare).toBeInViewport(viewport)
  await shot('room-numbered')
  await compare.click()
  await expect(room().getByRole('group', { name: '1판과 지금 방 견주기' })).toBeVisible()
  await footer.getByRole('button', { name: '견주기 닫기', exact: true }).click()

  const before = await roomCanvas().boundingBox()
  await toggle.click()
  const ground = layers.getByRole('slider', { name: '지형 바닥 불투명도', exact: true })
  const outside = layers.getByRole('slider', { name: '방 밖 바닥 불투명도', exact: true })
  await ground.press('ArrowLeft')
  await outside.press('PageDown')
  await expect(ground).toHaveValue('99')
  await expect(outside).toHaveValue('90')
  await layers.getByRole('button', { name: '지형 바닥', exact: true }).click()
  await expect(ground).toBeDisabled()
  await expect(outside).toHaveValue('90')
  await expect(toggle).toContainText('1개 숨김')
  await shot('room-layers')
  await toggle.press('Escape')
  await expect(ground).toBeHidden()
  expect(await roomCanvas().boundingBox()).toEqual(before)
})

test('g5 keeps the layer opacity slider accessible by mouse at 200% zoom', async ({}, testInfo) => {
  copyWallRoom(appDir, game, true)
  await restart()
  await app!.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    window.setContentSize(1280, 760)
    window.webContents.setZoomFactor(2)
  })
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(640)
  await openWallRoom()
  await openLayers()
  const opacity = layerDock().getByRole('slider', { name: '지형 바닥 불투명도', exact: true })
  await expect(opacity).toBeInViewport({ ratio: 1, timeout: 2000 })
  const screenshot = await app!.evaluate(async ({ BrowserWindow }) => {
    const capture = await BrowserWindow.getAllWindows()[0].capturePage()
    return capture.toPNG().toString('base64')
  })
  writeFileSync(testInfo.outputPath('room-layers-200-percent.png'), Buffer.from(screenshot, 'base64'))
  await opacity.click()
  await expect(opacity).not.toHaveValue('100')
})

test('g5 shows why a damaged saved room cannot be compared', async ({}, testInfo) => {
  copyWallRoom(appDir, game, true)
  await restart()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 760))
  await openWallRoom()
  const footer = room().locator('.read-bar')
  await footer.getByRole('button', { name: '판으로 저장', exact: true }).click()
  await expect(footer.getByRole('button', { name: '1판과 견주기', exact: true })).toBeDisabled()
  await page.screenshot({ scale: 'css', path: testInfo.outputPath('room-version-same.png') })
  writeFileSync(join(game, roomVersionsFolder(wallRoom), '1.json'), '{')
  await restart()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 760))
  await openWallRoom()
  const reopenedFooter = room().locator('.read-bar')
  await expect(reopenedFooter.getByRole('button', { name: '1판과 견주기', exact: true })).toBeDisabled()
  await page.screenshot({ scale: 'css', path: testInfo.outputPath('room-version-damaged.png') })
  await expect(reopenedFooter.getByText('1판 읽기 실패', { exact: true })).toBeInViewport({ ratio: 1, timeout: 2000 })
})

for (const active of [false, true]) test(`roomedit review 3 keeps walls in ${active ? 'an unfinished stroke' : 'undo history'}`, async () => {
  copyWallRoom(appDir, game)
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  if (!active) {
    await wallClick([3, 3])
    await expect.poll(() => wallDraft().walls[3][3]).toBe('gray_wall')
    await roomButton('벽 지우기').click()
    await wallClick([3, 3])
    await expect.poll(() => wallDraft().walls[3][3]).toBeNull()
  }
  writeFileSync(join(registeredRoomPath(game, 'gray_wall'), 'walls.png'), 'broken')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const reload = roomButton('벽 세트 다시 읽기')
  await expect(reload).toBeVisible()
  if (active) {
    await page.mouse.move(...await cell(wallSettings, [3, 3]))
    await page.mouse.down()
  }
  try {
    await reload.evaluate((button: HTMLButtonElement) => button.click())
    await expect(room().getByText(/gray_wall.*기존 그림 유지/)).toBeVisible({ timeout: 2000 })
  } finally { if (active) await page.mouse.up() }
  if (!active) await roomButton('되돌리기').click()
  await expect(room().getByText(/gray_wall 벽 세트가 바뀌어 저장하지 못했습니다/)).toBeVisible()
  expect(wallDraft().walls[3][3]).toBeNull()
})

test('roomedit review 7 keeps a deletion warning across a paired exit in the same save', async () => {
  copyWallRoom(appDir, game)
  expect(createRoom(game, wallRoom, 'other_room', [8, 8], '옆 방')).toEqual({ ok: true })
  await restart()
  await openWallRoom()
  await roomButton('출입구').click()
  await wallClick([2, 0])
  await expect.poll(() => wallDraft().exits.length).toBe(1)
  // The save goes on after the file is written: it would find the other room's link below and save once more,
  // and that save, not the wall's, would be the one held.
  await expect(room().locator('.read-bar').getByText('작업 파일 저장됨', { exact: true })).toBeVisible()
  const other = readPlacement(game, 'other_room')
  other.exits = [{ id: 'gate', cell: [2, 1], link: { room: wallRoom, exit: 'exit_1' } },
    { id: 'second', cell: [3, 1], link: { room: wallRoom } }]
  writeFileSync(placementPath(game, 'other_room'), JSON.stringify(other))
  const release = await holdFirstWallSave()
  try {
    await roomButton('벽').click()
    await wallClick([3, 3])
    await expect.poll(() => wallDraft().walls[3][3]).toBe('gray_wall')
    await roomButton('출입구').click()
    await wallClick([2, 0])
    await roomButton('출입구 빼기').click()
    await roomButton('새 출입구').click()
    await wallClick([3, 0])
    await expect(roomButton('출입구 빼기')).toBeVisible()
  } finally { await release() }
  await expect.poll(() => wallDraft().exits[0]?.link?.exit).toBe('second')
  await expect(room().getByText(/「옆 방」에서 오던 길 끊김/)).toBeVisible({ timeout: 2000 })
})

for (const cancel of [true, false]) test(`roomedit review 8 ${cancel ? 'cancels a pending copy' : 'ignores another room save'}`, async () => {
  copyWallRoom(appDir, game)
  if (!cancel) cpSync(registeredRoomPath(game, wallRoom), registeredRoomPath(game, 'other_room'), { recursive: true })
  await restart()
  await openWallRoom()
  await roomButton('벽').click()
  const release = await holdFirstWallSave()
  try {
    await wallClick([1, 0])
    await expect.poll(() => wallDraft().walls[0][1]).toBe('gray_wall')
    if (!cancel) {
      await list()
      await card('registered', 'other_room').click({ timeout: 3000 })
      await openRoomTab()
    }
    await copyRoom()
    const form = page.getByRole('form', { name: '이 방으로 새 방' })
    await fillRoomFile(form, 'edge_copy')
    await form.getByRole('button', { name: '새 방 만들기' }).click()
    if (!cancel) {
      await expect.poll(() => existsSync(placementPath(game, 'edge_copy')), { timeout: 2500 }).toBe(true)
      return
    }
    await form.getByRole('button', { name: '취소' }).click({ timeout: 2000 })
    await expect(form).toHaveCount(0)
  } finally { await release() }
  await page.evaluate(() => window.wbFlushSaves?.())
  expect(existsSync(placementPath(game, 'edge_copy'))).toBe(false)
})

test('roomedit review 9 uses async lookup and reports a corrupt other room', async () => {
  copyWallRoom(appDir, game)
  expect(createRoom(game, wallRoom, 'other_room', [8, 8])).toEqual({ ok: true })
  await restart()
  await openWallRoom()
  await roomButton('출입구').click()
  expect(await app!.evaluate(({ ipcMain }, channel) => ipcMain.listenerCount(channel), IPC.makerRoomLinkedIds)).toBe(0)
  writeFileSync(placementPath(game, 'other_room'), '{')
  await wallClick([2, 0])
  await expect(room().getByText(/other_room.*연결/)).toBeVisible({ timeout: 3000 })
  expect(wallDraft().exits).toHaveLength(0)
})

const settingsTab = (name: string) => page.getByRole('dialog').getByRole('group', { name: '설정 탭' })
  .getByRole('button', { name, exact: true })

async function prepareExportRooms(openFirst = false) {
  copyWallRoom(appDir, game, true)
  for (const name of ['export_a', 'export_b']) {
    expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
    expect(saveRoomVersion(game, name, openRoom(game, name).revision)).toMatchObject({ ok: true })
    expect(publishRoom(game, name, openRoom(game, name).revision, undefined, undefined, join(appDir, '../godot/addons/workbench_play'))).toMatchObject({ ok: true })
    recordRoomInGame(game, name, 1)
  }
  await restart()
  if (!openFirst) return
  await card('make', 'export_a').or(card('registered', 'export_a')).first().click()
  await openRoomTab()
}

async function openExportSettings() {
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  await settingsTab('내보내기').click()
}

async function returnFromExportRoom() {
  await roomButton('내보내기로 돌아가기').click()
  await page.getByRole('dialog').getByTitle('닫기 (Esc)').click()
}

test('내보내기 왕복 · 같은 방을 다시 고쳐도 두 번의 변경 모두 저장한다', async () => {
  await prepareExportRooms(true)
  await openExportSettings()
  await page.getByLabel('편집할 방').selectOption('export_a')
  await expect(room()).toHaveCount(1)
  await roomButton('벽').click()
  await wallClick([2, 2])
  const walls = () => readPlacement(game, 'export_a').walls
  await expect.poll(() => walls()[2][2]).toBe('gray_wall')
  await returnFromExportRoom()
  await roomButton('벽').click()
  await wallClick([3, 3])
  await expect.poll(() => [walls()[2][2], walls()[3][3]]).toEqual(['gray_wall', 'gray_wall'])
})

test('내보내기 왕복 · B를 시작 방으로 정하면 원래 A에서 다시 정할 수 있다', async () => {
  await prepareExportRooms(true)
  await roomButton('게임 시작 방으로 정하기').click()
  await expect(room().getByText(/^게임 시작 방으로 정함/)).toBeVisible()
  await openExportSettings()
  await page.getByLabel('편집할 방').selectOption('export_b')
  await roomButton('게임 시작 방으로 정하기').click()
  await expect(room().getByText(/^게임 시작 방으로 정함/)).toBeVisible()
  await returnFromExportRoom()
  await expect(roomButton('게임 시작 방으로 정하기')).toBeEnabled()
})

test('내보내기 왕복 · 방 칸에서 방향키와 Enter를 쓴다', async () => {
  await prepareExportRooms()
  await openExportSettings()
  await page.getByLabel('편집할 방').selectOption('export_a')
  await roomButton('벽').click()
  await roomCanvas().focus()
  await roomCanvas().press('ArrowRight')
  await roomCanvas().press('ArrowDown')
  await roomCanvas().press('Enter')
  await expect.poll(() => readPlacement(game, 'export_a').walls[1][1]).toBe('gray_wall')
})

test('내보내기 왕복 · 방 복제와 재료 가져오기를 쓴다', async () => {
  await prepareExportRooms(true)
  await roomButton('벽').click()
  await wallClick([2, 2])
  await expect.poll(() => readPlacement(game, 'export_a').walls[2][2]).toBe('gray_wall')
  await roomButton('판으로 저장').click()
  await expect(republish()).toHaveText('저장한 방 2판을 게임에 넣기')
  await openExportSettings()
  await page.getByRole('button', { name: '저장한 2판 열기', exact: true }).click()
  await expect(room().getByRole('button', { name: /^이 방으로 새 방( 만들기)?$/ })).toBeEnabled()
  await roomButton('출입구').click()
  await roomButton('문틀 소품 가져오기').click()
  await page.getByRole('button', { name: '방 편집으로 돌아가기' }).click()
  await expect(roomButton('출입구')).toHaveAttribute('aria-pressed', 'true')
  await returnFromExportRoom()
})

test('내보내기 왕복 · 저장하지 못한 모델 이름과 오류를 보존한다', async () => {
  await prepareExportRooms()
  await page.getByRole('button', { name: '게임 설정', exact: true }).click()
  await settingsTab('에이전트').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('details').filter({ hasText: '모델 목록 새로 받기' }).getByText('자세히', { exact: true }).click()
  await dialog.getByLabel('Claude Code 모델', { exact: true }).selectOption('직접 입력')
  const typed = dialog.getByLabel('Claude Code 모델 직접 입력', { exact: true })
  await typed.fill('bad model')
  await typed.blur()
  const error = dialog.getByText('모델 이름에는 띄어쓰기나 줄바꿈을 넣을 수 없습니다.')
  await expect(error).toBeVisible()
  await settingsTab('내보내기').click()
  await dialog.getByLabel('편집할 방').selectOption('export_a')
  await roomButton('내보내기로 돌아가기').click()
  await settingsTab('에이전트').click()
  await expect(typed).toHaveValue('bad model')
  await expect(error).toBeVisible()
})

test('내보내기 왕복 · 설정 탭을 바꿔도 내보내기 확인을 이어 간다', async () => {
  await app!.evaluate(({ ipcMain }, channel) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => ({ kind: 'review', approval: { enableEtc2: true, withoutJson: true } }))
  }, IPC.exportGame)
  await openExportSettings()
  await page.getByRole('button', { name: '게임 내보내기', exact: true }).click()
  const proceed = page.getByRole('button', { name: '설정을 켜고 계속' })
  await expect(proceed).toBeVisible()
  await settingsTab('게임').click()
  await expect(proceed).toBeHidden()
  await settingsTab('내보내기').click()
  await expect(proceed).toBeVisible()
})

test('내보내기 왕복 · 캐릭터에서 보던 효과 탭을 유지한다', async () => {
  await prepareExportRooms()
  await card('registered', 'wall_actor').click()
  await toAssetPictures(page)
  const effects = page.getByRole('tab', { name: '효과', exact: true })
  await effects.click()
  await openExportSettings()
  await page.getByLabel('편집할 방').selectOption('export_b')
  await returnFromExportRoom()
  await expect(effects).toHaveAttribute('aria-selected', 'true', { timeout: 5000 })
})

test('paints and reopens temporary height without a wall asset', async () => {
  copyWallRoom(appDir, game, true)
  rmSync(registeredRoomPath(game, 'gray_wall'), { recursive: true })
  await restart()
  await openWallRoom()
  await roomButton('높이').click()
  await expect(choose('옆면 벽 세트')).toHaveAttribute('data-value', '')
  await page.mouse.click(...await raisedPoint([3.5, 2.5]))
  await expect.poll(() => mapHeight(wallDraft())?.heights[2][3]).toBe('1')
  await restart()
  await openWallRoom()
  await roomButton('높이').click()
  await expect(choose('옆면 벽 세트').locator('[aria-pressed="true"]')).toHaveAccessibleName('임시 옆면 · 색 블록 · 한 단 16px')
  expect(mapHeight(wallDraft())).toMatchObject({ heightFaces: '', heightStep: 16 })
})
