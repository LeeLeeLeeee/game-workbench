import { expect, test } from '@playwright/test'
import { execFile, execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { gameClearColor } from '../../src/main/maker/roomEditor'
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
function makeGame(name: string, view: CameraView, extra: object, { addon = 'now', rendering = '' } = {}): string {
  const game = join(root, name)
  mkdirSync(join(game, 'addons'), { recursive: true })
  if (addon === 'now') cpSync(join(APP_DIR, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  else {
    const tar = execFileSync('git', ['-C', join(APP_DIR, '..'), 'archive', addon, 'godot/addons/workbench_play'], { maxBuffer: 1 << 26 })
    execFileSync('tar', ['-x', '--strip-components=1', '-C', game], { input: tar })
  }
  cpSync(join(APP_DIR, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
  writeFileSync(join(game, 'project.godot'), `[application]\nconfig/name="Room values"\n[display]\nwindow/size/viewport_width=${SCREEN[0]}\n` +
    `window/size/viewport_height=${SCREEN[1]}\nwindow/dpi/allow_hidpi=false\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n${rendering}`)
  const size: [number, number] = view === 'quarter' ? [16, 12] : [14, 10]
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
    const pictures = [picture('hill', { at: [60, 24], lit: true }), picture('leaf', { at: [84, 40], layer: 'front', lit: false }),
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

test('W159: 위에서 본 옛 방은 등불과 방 밝기 값이 있어도 어두워지지 않는다', async () => {
  const before = await capture(makeGame('top-old-before', 'top-down', { brightness: 40 }, { addon: BEFORE }))
  const now = await capture(makeGame('top-old-now', 'top-down', { brightness: 40 }))
  expect(now.data.equals(before.data)).toBe(true)
})
