import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { importRoomBackground } from '../../src/main/maker/roomBackground'
import { createBlankRoom, importRoomPicture, makeRoomScene, openRoom, saveRoom, saveRoomVersion } from '../../src/main/maker/roomEditor'
import type { MapPicture } from '../../src/shared/maker/map'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { requirePrereqs } from '../fixtures/e2e-prereqs'
import { copyRoomExample, readPlacement, registeredRoomPath } from '../fixtures/rooms'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '../..')
const godot = requirePrereqs('godot').godot ?? ''
const ASSET = '55555555-5555-4555-8555-555555555555'
const GAME = 'lantern'
const MOST = 2
let root = '', game = '', library = ''
let app: ElectronApplication | null = null

const png = (width: number, height: number, color: (x: number, y: number) => number[]): Buffer => {
  const image = new PNG({ width, height })
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) image.data.set(color(x, y), (y * width + x) * 4)
  return PNG.sync.write(image)
}

/** The library with one background, as aixel sends it. */
function sendBackground(picture = png(640, 384, (x, y) => [x % 256, 30 + y % 200, x > 320 ? 160 : 90, 255]), asset: object = { version: 1, kind: 'background' }): string {
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'lib', name: '작업실', createdAt: '2026-12-23T00:00:00.000Z' }))
  publishAixelBundle(join(library, 'exports', ASSET), 'lib', { assetId: ASSET, kind: 'background', name: '배경 1', profile: { gameId: GAME, version: 1 } }, {
    'asset.json': Buffer.from(JSON.stringify(asset)),
    'background.png': picture
  })
  return ASSET
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-pictures-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(library)
  copyRoomExample(APP_DIR, game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Pictures"\n[display]\nwindow/size/viewport_width=640\nwindow/size/viewport_height=384\n' +
    'window/dpi/allow_hidpi=false\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
})
test.afterEach(async () => {
  await app?.close()
  app = null
  rmSync(root, { recursive: true, force: true })
})

async function openApp(): Promise<Page> {
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: GAME, path: game, name: 'Pictures', godotPath: null, aixelLibrary: library }], godotPath: null,
    agents: MANUAL_AGENTS, last: { gameId: GAME, tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData, { args: [`--user-data-dir=${userData}`, '--force-color-profile=srgb'] })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.evaluate(() => localStorage.setItem('wb.room.zoom', '1'))
  return page
}

test('W159: aixel에서 보낸 배경을 방에 놓고 이어 그리면 편집 화면과 게임이 같다', async () => {
  test.setTimeout(120_000)
  const asset = sendBackground()
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [80, 24] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const name = made.room
  const placed = importRoomBackground({ id: GAME, path: game, aixelLibrary: library }, name, asset)
  if (!placed.ok) throw new Error(placed.message)
  expect(placed.picture).toMatchObject({ id: 'background', layer: 'back', lit: true })
  // A light mist from a prop with flowing layers, passing in front faster than the room.
  const mist = registeredRoomPath(game, 'mist')
  cpSync(registeredRoomPath(game, 'extra_rock'), mist, { recursive: true })
  mkdirSync(join(mist, 'layers'))
  rmSync(join(mist, 'extra_rock.png'))
  writeFileSync(join(mist, 'mist.png'), png(100, 40, () => [0, 0, 0, 0]))
  writeFileSync(join(mist, 'prop.json'), JSON.stringify({ footprint: [1, 1], tileSize: 16, anchor: [50, 40], layers: 1 }))
  writeFileSync(join(mist, 'layers/flow.png'), png(200, 40, (x) => [x % 100 < 50 ? 40 : 0, x % 100 < 50 ? 40 : 0, 0, 255]))
  writeFileSync(join(mist, 'layers/layers.json'), JSON.stringify({ version: 1, canvas: { width: 100, height: 40 }, layers: [
    { id: 'flow', name: '안개', file: 'layers/flow.png', cellWidth: 100, cellHeight: 40, columns: 2, frameCount: 2, durations: [60000, 60000], x: 0, y: 0, blend: 'add', order: 0 }] }))
  const fog = importRoomPicture(game, name, { prop: 'mist' })
  if (!fog.ok) throw new Error(fog.message)
  expect(fog.picture).toMatchObject({ id: 'mist', prop: 'mist' })
  // The still picture lets the room through where the light is added on black.
  expect([0, 70].map((x) => [...fog.image.image.data.subarray(x * 4, x * 4 + 4)])).toEqual([[255, 255, 0, 40], [0, 0, 0, 0]])
  // One color, shrunk to a width that ends inside a pixel: a gap at a seam would show.
  writeFileSync(join(game, 'art/make', name, '05-map/pictures/low.png'), png(301, 290, () => [181, 214, 208, 255]))
  const opened = openRoom(game, name)
  const pictures: MapPicture[] = [{ ...placed.picture, repeat: 'x' },
    { ...placed.picture, id: 'low', file: 'pictures/low.png', at: [7, 200], order: 1, repeat: 'x', display: 'smooth', resolution: 2.9 },
    { ...fog.picture, at: [20, 60], layer: 'front', repeat: 'x', parallax: 1.3 }]
  const saved = saveRoom(game, name, randomUUID(), opened.revision, { ...opened.placement, pictures }, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(readPlacement(game, name).pictures).toEqual(pictures)
  const scene = makeRoomScene(game, name, saved.revision, join(APP_DIR, '../godot/addons/workbench_play'))
  if (!scene.ok) throw new Error(scene.message)

  cpSync(join(APP_DIR, 'tests/fixtures/room-pictures.gd'), join(game, 'room-pictures.gd'))
  await promisify(execFile)(godot, ['--headless', '--path', game, '--import'], { timeout: 60_000 })
  const { stderr } = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', '640x384',
    '--script', 'res://room-pictures.gd', '--', `res://${scene.scene.path}`, join(root, 'at-'), '0,500'], { timeout: 60_000 })
  expect(stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)

  const page = await openApp()
  expect(await page.evaluate((id) => window.wb.makerRoomBackgrounds(id), GAME)).toMatchObject([{ assetId: asset, name: '배경 1' }])
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${name}"]`).click()
  const room = page.getByRole('region', { name: '방 편집', exact: true })
  await room.getByRole('button', { name: '방 그림', exact: true }).click()
  await room.getByRole('button', { name: '게임 화면으로 보기', exact: true }).click()
  for (const [index, corner] of [0, 500].entries()) {
    if (corner) {
      await room.getByRole('button', { name: /^화면 X · / }).click()
      await room.getByRole('textbox', { name: '화면 X' }).fill(String(corner))
      await room.getByRole('textbox', { name: '화면 X' }).press('Enter')
    }
    const file = join(root, `app-${index}.png`)
    await room.getByRole('img', { name: /^게임 화면 · / }).screenshot({ path: file, scale: 'css' })
    if (process.env.W159_SHOTS) {
      cpSync(file, join(process.env.W159_SHOTS, `background-app-${index}.png`))
      cpSync(join(root, `at-${index}.png`), join(process.env.W159_SHOTS, `background-game-${index}.png`))
    }
    const [shown, played] = [file, join(root, `at-${index}.png`)].map((path) => PNG.sync.read(readFileSync(path)))
    expect([shown.width, shown.height]).toEqual([played.width, played.height])
    let worst = 0
    for (let i = 0; i < shown.data.length; i++) worst = Math.max(worst, Math.abs(shown.data[i] - played.data[i]))
    expect(worst, `camera ${corner}`).toBeLessThanOrEqual(MOST)
  }
})

test('W175: 도트로 그린 1280×360 배경은 640×360 방에서도 줄지 않고 게임에 1배로 나온다', async () => {
  test.setTimeout(120_000)
  // W175_PICTURE: a picture really drawn in aixel, to look at.
  const picture = process.env.W175_PICTURE ? readFileSync(process.env.W175_PICTURE)
    : png(1280, 360, (x, y) => [(x * 7) % 256, (y * 5) % 256, (x + y) % 2 ? 200 : 40, 255])
  const source = PNG.sync.read(picture)
  writeFileSync(join(game, 'project.godot'), readFileSync(join(game, 'project.godot'), 'utf8').replace('viewport_height=384', 'viewport_height=360'))
  cpSync(join(APP_DIR, 'tests/fixtures/room-pictures.gd'), join(game, 'room-pictures.gd'))
  for (const pixel of [true, false]) {
    const asset = sendBackground(picture, { version: 1, kind: 'background', ...(pixel && { pixel }) })
    const made = createBlankRoom(game, { view: 'side', tileSize: 40, size: [16, 9] }, 'right')
    if (!made.ok) throw new Error(made.message)
    const placed = importRoomBackground({ id: GAME, path: game, aixelLibrary: library }, made.room, asset)
    if (!placed.ok) throw new Error(placed.message)
    const opened = openRoom(game, made.room)
    const saved = saveRoom(game, made.room, randomUUID(), opened.revision, { ...opened.placement, pictures: [{ ...placed.picture, lit: false }] }, false)
    if (!saved.ok) throw new Error(saved.message)
    const scene = makeRoomScene(game, made.room, saved.revision, join(APP_DIR, '../godot/addons/workbench_play'))
    if (!scene.ok) throw new Error(scene.message)
    await promisify(execFile)(godot, ['--headless', '--path', game, '--import'], { timeout: 60_000 })
    const shot = join(root, pixel ? 'dots-' : 'plain-')
    const { stderr } = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', '640x360',
      '--script', 'res://room-pictures.gd', '--', `res://${scene.scene.path}`, shot, '0'], { timeout: 60_000 })
    expect(stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
    if (process.env.W175_SHOTS) cpSync(`${shot}0.png`, join(process.env.W175_SHOTS, pixel ? 'godot-dots.png' : 'godot-no-mark.png'))
    const played = PNG.sync.read(readFileSync(`${shot}0.png`))
    expect([played.width, played.height]).toEqual([640, 360])
    // The sky part, over the floor and the player.
    let same = 0
    for (let y = 60; y < 160; y++) for (let x = 0; x < 640; x++) {
      const at = (y * 640 + x) * 4, from = (y * 1280 + x) * 4
      if ([0, 1, 2].every((i) => Math.abs(played.data[at + i] - source.data[from + i]) <= MOST)) same++
    }
    if (pixel) expect(same / 64_000).toBeGreaterThan(0.99)
    else if (!process.env.W175_PICTURE) expect(same / 64_000).toBeLessThan(0.5)
  }
})

test('W199: 「1판과 견주기」에 방 그림이 나오고, 옛 판에만 있는 그림도 보인다', async () => {
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [40, 24] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const name = made.room
  const flat = (width: number, height: number, color: number[]) => ({ bytes: png(width, height, () => color) })
  const place = (source: { bytes: Buffer }, look: Partial<MapPicture>): MapPicture => {
    const made = importRoomPicture(game, name, source)
    if (!made.ok) throw new Error(made.message)
    const { display: _, resolution: __, ...picture } = made.picture
    return { ...picture, ...look }
  }
  const sky = place(flat(640, 384, [200, 90, 60, 255]), {})
  const gone = place(flat(100, 100, [20, 160, 40, 255]), { at: [40, 60], layer: 'front' })
  const added = place(flat(100, 100, [40, 60, 200, 255]), { at: [500, 60], layer: 'front' })
  const save = (pictures: MapPicture[]) => {
    const opened = openRoom(game, name)
    const saved = saveRoom(game, name, randomUUID(), opened.revision, { ...opened.placement, pictures }, false)
    if (!saved.ok) throw new Error(saved.message)
    return saved.revision
  }
  expect(saveRoomVersion(game, name, save([sky, gone]))).toMatchObject({ ok: true })
  save([sky, added])

  const page = await openApp()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${name}"]`).click()
  const room = page.getByRole('region', { name: '방 편집', exact: true })
  await room.getByRole('button', { name: '1판과 견주기', exact: true }).click()
  const view = room.getByRole('group', { name: '1판과 지금 방 견주기' })
  const colors = async () => {
    const shot = PNG.sync.read(await view.locator('.room-compare-box').screenshot({ scale: 'css' }))
    return [[90, 110], [200, 110], [440, 110], [550, 110]].map(([x, y]) => [...shot.data.subarray((y * shot.width + x) * 4, (y * shot.width + x) * 4 + 3)])
  }
  // The left half is version 1, the right half the room as it is now.
  expect(await colors()).toEqual([[20, 160, 40], [200, 90, 60], [200, 90, 60], [40, 60, 200]])
  await view.getByRole('button', { name: '겹쳐 보기' }).click()
  const opacity = view.getByRole('slider', { name: '지금 방 불투명도' })
  await opacity.press('Home')
  expect(await colors()).toEqual([[20, 160, 40], [200, 90, 60], [200, 90, 60], [200, 90, 60]])
  await opacity.press('End')
  expect(await colors()).toEqual([[200, 90, 60], [200, 90, 60], [200, 90, 60], [40, 60, 200]])
})

test('W199: 이름은 그대로 두고 파일만 바꾼 방 그림도 「1판과 견주기」 왼쪽에는 옛 그림이 나온다', async () => {
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [40, 24] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const name = made.room
  const flat = (color: number[]) => png(640, 384, () => color)
  const imported = importRoomPicture(game, name, { bytes: flat([200, 90, 60, 255]) })
  if (!imported.ok) throw new Error(imported.message)
  const { display: _, resolution: __, ...sky } = imported.picture
  const opened = openRoom(game, name)
  const saved = saveRoom(game, name, randomUUID(), opened.revision, { ...opened.placement, pictures: [sky] }, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(saveRoomVersion(game, name, saved.revision)).toMatchObject({ ok: true })
  writeFileSync(join(game, 'art/make', name, '05-map', sky.file), flat([40, 60, 200, 255]))

  const page = await openApp()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="make:${name}"]`).click()
  const room = page.getByRole('region', { name: '방 편집', exact: true })
  await room.getByRole('button', { name: '1판과 견주기', exact: true }).click()
  const view = room.getByRole('group', { name: '1판과 지금 방 견주기' })
  const colors = async () => {
    const shot = PNG.sync.read(await view.locator('.room-compare-box').screenshot({ scale: 'css' }))
    return [200, 440].map((x) => [...shot.data.subarray((110 * shot.width + x) * 4, (110 * shot.width + x) * 4 + 3)])
  }
  expect(await colors()).toEqual([[200, 90, 60], [40, 60, 200]])
  // The new picture is a change to save; the next version keeps it as its own.
  await room.getByRole('button', { name: '견주기 닫기' }).click()
  await room.getByRole('button', { name: '판으로 저장', exact: true }).click()
  await expect(room.getByRole('button', { name: '2판과 견주기', exact: true })).toBeDisabled()
})

test('aixel에서 배경을 고르면 지정한 방 그림 목록만 열고 아직 놓지 않는다', async () => {
  sendBackground()
  const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [40, 24] }, 'right', '달빛 정원')
  if (!made.ok) throw new Error(made.message)
  const page = await openApp()
  await page.getByRole('button', { name: /aixel에서 가져오기/ }).first().click()
  await expect(page.getByText('배경 〈배경 1〉은 방 그림에서 씁니다.')).toBeVisible()
  await page.getByLabel('배경을 쓸 방').selectOption(made.room)
  await page.getByRole('button', { name: '방 그림에서 열기' }).click()
  const card = page.getByRole('button', { name: /배경 1.*고른 배경/ })
  await expect(card).toBeVisible()
  await expect(card).toHaveAttribute('aria-current', 'true')
  expect(readPlacement(game, made.room).pictures ?? []).toEqual([])
})
