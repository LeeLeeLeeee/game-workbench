import { expect, test } from '@playwright/test'
import { execFile, execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { gameClearColor } from '../../src/main/maker/projectScreen'
import type { CameraView } from '../../src/shared/maker/kinds'
import { mapCanvas } from '../../src/shared/maker/map'
import { roomLitPreview, roomBackdrop, roomLights } from '../../src/shared/maker/roomLight'
import { roomSprites, type RoomPlacement, type RoomSnapshot } from '../../src/shared/maker/room'
import { compositeRoomImage, type RoomImage } from '../../src/shared/maker/roomGround'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

const APP_DIR = join(__dirname, '../..')
const godot = requirePrereqs('godot').godot ?? ''
/** The add-on before W159: a room without its values must keep looking as this one draws it. */
const BEFORE = '18ba1bc1'
const SCREEN = [224, 160] as const
let root = ''
test.beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'wb-room-values-')) })
test.afterAll(() => rmSync(root, { recursive: true, force: true }))

function paint(file: string, width: number, height: number, color: (x: number, y: number) => number[]): void {
  const image = new PNG({ width, height })
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) image.data.set(color(x, y), (y * width + x) * 4)
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, PNG.sync.write(image))
}

/** A room whose ground covers only its middle, so a picture and the empty space show around it. */
function makeGame(name: string, view: CameraView, extra: object, { addon = 'now', rendering = '', screen = SCREEN as readonly [number, number], cells = undefined as [number, number] | undefined } = {}): string {
  const game = join(root, name)
  mkdirSync(join(game, 'addons'), { recursive: true })
  if (addon === 'now') cpSync(join(APP_DIR, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  else {
    const tar = execFileSync('git', ['-C', join(APP_DIR, '..'), 'archive', addon, 'godot/addons/workbench_play'], { maxBuffer: 1 << 26 })
    execFileSync('tar', ['-x', '--strip-components=1', '-C', game], { input: tar })
  }
  for (const file of ['room-capture.gd', 'room-pictures.gd']) cpSync(join(APP_DIR, 'tests/fixtures', file), join(game, file))
  writeFileSync(join(game, 'project.godot'), `[application]\nconfig/name="Room values"\n[display]\nwindow/size/viewport_width=${screen[0]}\n` +
    `window/size/viewport_height=${screen[1]}\nwindow/dpi/allow_hidpi=false\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n${rendering}`)
  const size: [number, number] = cells ?? (view === 'quarter' ? [16, 12] : [14, 10])
  const canvas = mapCanvas({ view, size, tileSize: 16 })
  const [width, height] = canvas
  paint(join(game, 'map-ground.png'), width, height, (x, y) =>
    Math.abs(x - width / 2) < 50 && y > height / 2 - 20 && y < height / 2 + 40 ? [70 + x % 7 * 18, 90 + y % 5 * 20, 160, 255] : [0, 0, 0, 0])
  paint(join(game, 'pictures/hill.png'), 90, 60, (x, y) => [40 + x, 120, 60 + y, 255])
  paint(join(game, 'pictures/leaf.png'), 30, 30, (x, y) => [30, 160 + x, 70, y > 15 ? 128 : 255])
  paint(join(game, 'hero.png'), 12, 24, () => [145, 180, 100, 255])
  const lamp = join(game, 'assets/characters/lamp')
  paint(join(lamp, 'lamp.png'), 16, 40, () => [180, 100, 60, 255])
  writeFileSync(join(lamp, 'prop.json'), JSON.stringify({ anchor: [8, 40], footprint: [1, 1], light: { color: '#ffc773', radius: 48, at: [8, 6] } }))
  writeFileSync(join(game, 'map.json'), JSON.stringify({
    version: 2, view, tileSize: 16, size, ground: { file: 'map-ground.png', size: canvas }, preview: { size: canvas, origin: [0, 0] },
    props: [{ name: 'lamp', x: 6, y: 5, order: 1 }], actors: [{ asset: 'hero', at: [Math.round(width / 2) - 20, Math.round(height / 2) + 10], scale: 1, tag: 'npc', order: 0 }],
    actorAssets: { hero: { file: 'res://hero.png', size: [12, 24], anchor: [6, 24] } },
    terrain: [], terrains: [], missingTilesets: [], junctions: 0, tilesets: [], wallSets: [], walls: [], wallPieces: [], exits: [], feet: {},
    passEdits: [], pass: Array(size[1]).fill('.'.repeat(size[0])), seed: 1,
    pictures: [{ id: 'hill', file: 'pictures/hill.png', at: [10, 30], layer: 'back', order: 0, parallax: 0.5 },
      { id: 'leaf', file: 'pictures/leaf.png', at: [100, 70], layer: 'front', order: 1 }],
    ...extra
  }))
  writeFileSync(join(game, 'room.tscn'), '[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]\n' +
    '[node name="Room" type="Node2D"]\nscript = ExtResource("1")\n')
  return game
}

async function capture(game: string): Promise<PNG> {
  const file = join(game, 'capture.png')
  const { stderr } = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', SCREEN.join('x'),
    '--script', 'res://room-capture.gd', '--', 'res://room.tscn', file], { timeout: 30_000 })
  expect(stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
  return PNG.sync.read(readFileSync(file))
}

const hexAt = ({ data, width }: PNG, x: number, y: number): string => `#${data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3).toString('hex')}`

for (const view of ['side', 'top-down', 'quarter'] as const) {
  test(`W159: 새 값이 없는 ${view} 방은 고치기 전과 픽셀까지 같다`, async () => {
    for (const brightness of [undefined, 60]) {
      // A top-down room had no brightness of its own before W159.
      if (view === 'top-down' && brightness) continue
      const name = `${view}-${brightness}`
      const [before, now] = [await capture(makeGame(`${name}-before`, view, { brightness }, { addon: BEFORE })),
        await capture(makeGame(`${name}-now`, view, { brightness }))]
      expect(new Set(Array.from({ length: SCREEN[0] }, (_, x) => hexAt(now, x, 80))).size).toBeGreaterThan(5)
      expect(now.data.equals(before.data), name).toBe(true)
    }
  })
}

test('W159: 편집 화면이 쓰는 빈 곳의 색이 게임과 같다', async () => {
  const plain = makeGame('clear-plain', 'side', {})
  const own = makeGame('clear-own', 'side', {}, { rendering: 'environment/defaults/default_clear_color=Color(0.1, 0.15, 0.27, 1)\n' })
  expect(hexAt(await capture(plain), 200, 8)).toBe(gameClearColor(plain))
  const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))
  const shown = channels(hexAt(await capture(own), 200, 8))
  for (const [index, value] of channels(gameClearColor(own)).entries()) expect(Math.abs(value - shown[index])).toBeLessThanOrEqual(1)
  expect(gameClearColor(own)).not.toBe(gameClearColor(plain))
})

const readImage = (file: string): RoomImage => {
  const { width, height, data } = PNG.sync.read(readFileSync(file))
  return { width, height, data: new Uint8Array(data) }
}

/** The room as the app draws it over its empty space, from the same files the game reads. */
function appRoom(game: string): RoomImage {
  const map = JSON.parse(readFileSync(join(game, 'map.json'), 'utf8')) as RoomPlacement
  const ground = readImage(join(game, 'map-ground.png')), lamp = readImage(join(game, 'assets/characters/lamp/lamp.png'))
  const props = { lamp: { image: lamp, footprint: [1, 1], anchor: [8, 40], light: { color: '#ffc773', radius: 48, at: [8, 6] } } } as unknown as RoomSnapshot['props'] // Only what the stage draws from.
  const actors: RoomSnapshot['actors'] = { hero: { anchor: [6, 24], file: 'res://hero.png', image: readImage(join(game, 'hero.png')), visibleBounds: { left: 0, right: 12, height: 24 } } }
  const sprites = roomSprites(map, props, actors)
  const pictures = Object.fromEntries((map.pictures ?? []).map(({ id, file }) => [id, { image: readImage(join(game, file)), hash: '' }]))
  const room = roomLitPreview(ground, ground, map, sprites, pictures)
  expect(room.geometry.origin).toEqual([0, 0])
  const image = roomBackdrop(map, 0, 0, ground.width, ground.height, roomLights(sprites, map.view))!
  compositeRoomImage(image, room.image, 0, 0)
  return image
}

for (const view of ['side', 'top-down', 'quarter'] as const) {
  test(`W159: ${view} 방의 빈 곳과 방 그림이 편집 화면과 게임에서 같은 빛을 받는다`, async () => {
    const picture = (id: string, extra: object) => ({ id, file: `pictures/${id}.png`, layer: 'back', order: 0, ...extra })
    const pictures = [picture('hill', { at: [60, 24], lit: true, brightness: 70 }), picture('leaf', { at: [84, 40], layer: 'front', lit: false }),
      picture('old', { at: [150, 40] }), picture('fine', { at: [40, 60], layer: 'front', lit: true, display: 'smooth', resolution: 2 })]
    const game = makeGame(`lit-${view}`, view, { brightness: 40, backdrop: '#8090c0', pictures })
    paint(join(game, 'pictures/old.png'), 30, 30, () => [200, 200, 200, 255])
    // One color: how each side shrinks a smooth picture is not what this test compares.
    paint(join(game, 'pictures/fine.png'), 60, 40, () => [220, 180, 160, 255])
    const actual = await capture(game), app = appRoom(game)
    if (process.env.W159_SHOTS) writeFileSync(join(process.env.W159_SHOTS, `lit-${view}.png`), PNG.sync.write(actual))
    // The camera centers a room lower than the screen.
    const down = (SCREEN[1] - app.height) / 2
    let worst = 0, at = ''
    for (let y = 0; y < app.height; y++) for (let x = 0; x < app.width; x++) for (let c = 0; c < 3; c++) {
      const gap = Math.abs(app.data[(y * app.width + x) * 4 + c] - actual.data[((y + down) * app.width + x) * 4 + c])
      if (gap > worst) [worst, at] = [gap, `${x},${y} channel ${c}`]
    }
    // Translucent pixels round once more in the app's 8-bit layers.
    expect(worst, at).toBeLessThanOrEqual(2)
    // Unlit stays as drawn in the dark; without a value it only darkens; the empty space darkens too.
    expect(hexAt(actual, 86, 42 + down)).toBe('#1ea246')
    expect(hexAt(actual, 170, 60 + down)).toBe('#505050')
    expect(hexAt(actual, 220, 4)).not.toBe('#8090c0')
  })
}

test('W279: 빛 안 받기를 켠 배경만 어둡게 해도 땅과 인물, 등불과 전경은 그대로다', async () => {
  const shots: { actual: PNG; app: RoomImage }[] = []
  for (const brightness of [100, 50]) {
    const game = makeGame('dusk-' + brightness, 'side', { brightness: 100, backdrop: '#8090c0', pictures: [
      { id: 'hill', file: 'pictures/hill.png', at: [10, 30], layer: 'back', order: 0, lit: false, brightness },
      { id: 'leaf', file: 'pictures/leaf.png', at: [100, 70], layer: 'front', order: 1 },
    ] })
    const actual = await capture(game), app = appRoom(game)
    if (process.env.W159_SHOTS) writeFileSync(join(process.env.W159_SHOTS, 'dusk-' + brightness + '.png'), PNG.sync.write(actual))
    const down = (SCREEN[1] - app.height) / 2
    const pixel = (40 * app.width + 20) * 4
    expect([...app.data.slice(pixel, pixel + 4)]).toEqual(brightness === 50 ? [25, 60, 35, 255] : [50, 120, 70, 255])
    expect(hexAt(actual, 20, 40 + down)).toBe(brightness === 50 ? '#193c23' : '#327846')
    shots.push({ actual, app })
  }
  const [before, after] = shots
  // The ground and lamp hide part of the hill. Only its visible pixels may change.
  let changed = 0, mismatch = 0
  for (let i = 0; i < before.actual.data.length; i += 4) {
    const gameChanged = before.actual.data[i] !== after.actual.data[i]
    const editorChanged = before.app.data[i] !== after.app.data[i]
    if (gameChanged) changed++
    if (gameChanged !== editorChanged) mismatch++
  }
  expect(changed).toBe(90 * 60 - 37 * 29 - 4 * 5)
  expect(mismatch).toBe(0)
})

test('W159: 위에서 본 옛 방은 등불과 방 밝기 값이 있어도 어두워지지 않는다', async () => {
  const before = await capture(makeGame('top-old-before', 'top-down', { brightness: 40 }, { addon: BEFORE }))
  const now = await capture(makeGame('top-old-now', 'top-down', { brightness: 40 }))
  expect(now.data.equals(before.data)).toBe(true)
})

/** The room from several camera corners, and the zoom it opened with. */
async function captureAt(game: string, screen: readonly [number, number], corners: number[]): Promise<{ shots: PNG[]; zoom: number }> {
  const { stdout, stderr } = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', screen.join('x'),
    '--script', 'res://room-pictures.gd', '--', 'res://room.tscn', join(game, 'at-'), corners.join()], { timeout: 60_000 })
  expect(stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
  const { zoom } = JSON.parse(stdout.split('\n').find((line) => line.startsWith('{"zoom"')) ?? '{}') as { zoom: number }
  return { zoom, shots: corners.map((_, index) => PNG.sync.read(readFileSync(join(game, `at-${index}.png`)))) }
}

/** Every column of a picture has its own color. */
const column = (x: number): number[] => [x % 256, 40 + Math.floor(x / 256) * 60, 200 - x % 7 * 10, 255]
const rowOf = ({ data, width }: PNG, y: number, from = 0, to = width): number[][] =>
  Array.from({ length: to - from }, (_, x) => [...data.subarray((y * width + from + x) * 4, (y * width + from + x) * 4 + 3)])
const mod = (n: number, by: number): number => (n % by + by) % by

test('W159: 옆으로 잇는 그림이 1280 방을 틈 없이 채우고, 자른 그림도 편집 화면과 같다', async () => {
  const wide = [1280, 160] as const
  const base = { layer: 'back', lit: false, repeat: 'x' }
  const make = (name: string, picture: object) => {
    const game = makeGame(name, 'side', { props: [], actors: [], pictures: [{ id: 'far', file: 'pictures/far.png', at: [0, 0], order: 0, ...base, ...picture }] },
      { screen: wide, cells: [80, 10] })
    paint(join(game, 'pictures/far.png'), 640, 160, column)
    return game
  }
  const plain = await captureAt(make('repeat', { at: [-100, 0] }), wide, [0, 333])
  for (const [index, corner] of [0, 333].entries()) {
    expect(rowOf(plain.shots[index], 5)).toEqual(Array.from({ length: 1280 }, (_, x) => column(mod(x + corner + 100, 640)).slice(0, 3)))
  }
  const cropped = make('repeat-crop', { at: [30, 0], crop: [200, 10, 90, 150] })
  const { shots: [crop] } = await captureAt(cropped, wide, [0])
  expect(rowOf(crop, 5)).toEqual(Array.from({ length: 1280 }, (_, x) => column(200 + mod(x - 30, 90)).slice(0, 3)))
  const picture = (game: string): RoomImage => {
    const map = JSON.parse(readFileSync(join(game, 'map.json'), 'utf8')) as RoomPlacement
    const ground = { width: 1280, height: 160, data: new Uint8Array(1280 * 160 * 4) }
    return roomLitPreview(ground, ground, map, [], { far: { image: readImage(join(game, 'pictures/far.png')), hash: '' } }).image
  }
  const app = picture(cropped)
  expect(rowOf(app as unknown as PNG, 5)).toEqual(rowOf(crop, 5))
  // Shrunk copies meet inside a pixel: neither side may show what is behind.
  const smooth = make('repeat-smooth', { at: [7, 0], crop: [0, 0, 101, 160], display: 'smooth', resolution: 1.5 })
  paint(join(smooth, 'pictures/far.png'), 640, 160, () => [220, 180, 160, 255])
  const { shots: [joined] } = await captureAt(smooth, wide, [0])
  expect(new Set(rowOf(joined, 5).map(String))).toEqual(new Set(['220,180,160']))
  expect(new Set(rowOf(picture(smooth) as unknown as PNG, 5).map(String))).toEqual(new Set(['220,180,160']))
})

test('W159: 앞 그림이 방보다 빠르게 지나가고, 이어 그려도 경계가 맞는다', async () => {
  const corners = [0, 40, 401]
  const game = makeGame('fast-front', 'side', { props: [], actors: [],
    pictures: [{ id: 'near', file: 'pictures/near.png', at: [12, 0], layer: 'front', order: 0, parallax: 1.3, repeat: 'x', lit: true }] }, { cells: [80, 10] })
  paint(join(game, 'pictures/near.png'), 300, 40, column)
  const { shots } = await captureAt(game, SCREEN, corners)
  for (const [index, corner] of corners.entries()) {
    const start = Math.round(12 - 0.3 * corner) - corner
    expect(rowOf(shots[index], 5), `camera ${corner}`).toEqual(Array.from({ length: SCREEN[0] }, (_, x) => column(mod(x - start, 300)).slice(0, 3)))
  }
})

test('W159: 뒤에 놓은 흐르는 안개는 바탕 없이 비치고 흐른다', async () => {
  const fog = { id: 'fog', file: 'pictures/fog.png', at: [0, 0], layer: 'back', order: 1, lit: true, repeat: 'x', prop: 'mist' }
  const wall = { id: 'wall', file: 'pictures/wall.png', at: [0, 0], layer: 'back', order: 0, lit: true }
  const make = (name: string, pictures: object[]) => {
    const game = makeGame(name, 'side', { props: [], actors: [], pictures })
    paint(join(game, 'pictures/wall.png'), 224, 160, () => [40, 60, 90, 255])
    paint(join(game, 'pictures/fog.png'), 50, 30, () => [255, 0, 0, 255])
    const folder = join(game, 'assets/characters/mist')
    paint(join(folder, 'mist.png'), 50, 30, () => [255, 0, 0, 255])
    // Two frames: a light bar that moves on black.
    paint(join(folder, 'layers/flow.png'), 100, 30, (x) => x >= 10 && x < 20 || x >= 80 && x < 90 ? [50, 50, 50, 255] : [0, 0, 0, 255])
    writeFileSync(join(folder, 'prop.json'), JSON.stringify({ anchor: [25, 30], footprint: [1, 1], layers: 1 }))
    writeFileSync(join(folder, 'layers/layers.json'), JSON.stringify({ version: 1, canvas: { width: 50, height: 30 }, layers: [
      { id: 'flow', name: '안개', file: 'layers/flow.png', cellWidth: 50, cellHeight: 30, columns: 2, frameCount: 2, durations: [60000, 60000], x: 0, y: 0, blend: 'add', order: 0 }] }))
    return game
  }
  const { shots: [shown] } = await captureAt(make('fog', [wall, fog]), SCREEN, [0])
  expect(rowOf(shown, 5)).toEqual(Array.from({ length: SCREEN[0] }, (_, x) => mod(x, 50) >= 10 && mod(x, 50) < 20 ? [90, 110, 140] : [40, 60, 90]))
  // Without its prop the still picture stands in.
  const { shots: [still] } = await captureAt(make('fog-still', [wall, { ...fog, prop: 'gone' }]), SCREEN, [0])
  expect(new Set(rowOf(still, 5).map(String))).toEqual(new Set(['255,0,0']))
})

test('W159: 1920×1080 배경의 1px 선이 그대로 보이고, 쿼터뷰는 큰 화면에서만 1배가 된다', async () => {
  const large = [1920, 1080] as const
  const game = makeGame('lines', 'side', { props: [], actors: [],
    pictures: [{ id: 'lines', file: 'pictures/lines.png', at: [0, 0], layer: 'back', order: 0, lit: true }] }, { screen: large, cells: [120, 68] })
  const line = (x: number, y: number) => x % 40 === 0 || y % 40 === 0 ? [250, 240, 200, 255] : [30, 40, 60, 255]
  paint(join(game, 'pictures/lines.png'), 1920, 1080, line)
  // The window cannot be wider than this computer's screen, so the camera goes over the picture in two steps.
  const { shots } = await captureAt(game, large, [0, 960])
  for (const [index, corner] of [0, 960].entries()) {
    expect(shots[index].width).toBeGreaterThanOrEqual(960)
    expect(rowOf(shots[index], 5, 0, 960)).toEqual(Array.from({ length: 960 }, (_, x) => line(x + corner, 5).slice(0, 3)))
  }
  const zoom = async (name: string, screen: readonly [number, number], cells: [number, number]) =>
    (await captureAt(makeGame(`zoom-${name}`, 'quarter',
      { actors: [{ asset: 'hero', at: [60, 60], scale: 1, tag: 'player', role: 'player', order: 0 }] }, { screen, cells }), screen, [0])).zoom
  expect(await zoom('large', large, [64, 64])).toBe(1)
  expect(await zoom('large-small-room', large, [16, 12])).toBe(2)
  expect(await zoom('usual', [1152, 648], [64, 64])).toBe(2)
})
