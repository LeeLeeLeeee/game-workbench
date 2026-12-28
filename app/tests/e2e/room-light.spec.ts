import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { roomPreview, roomSprites, type RoomPlacement, type RoomSnapshot } from '../../src/shared/maker/room'
import { roomImage, type RoomImage } from '../../src/shared/maker/roomGround'
import { lightRoomImage, lightRoomSprite, roomLights, roomOutsideFloor } from '../../src/shared/maker/roomLight'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

const app = join(__dirname, '../..')
const godot = requirePrereqs('godot').godot ?? ''

function saveImage(file: string, { width, height, data }: RoomImage) {
  const image = new PNG({ width, height })
  image.data.set(data)
  writeFileSync(file, PNG.sync.write(image))
}

/** A 16×12 room of 16px cells: a diamond floor with a stripe pattern, transparent outside the diamond. */
function diamondGround(): RoomImage {
  const image = roomImage(224, 112)
  for (let y = 0; y < 112; y++) for (let x = 0; x < 224; x++) {
    // Inside the room diamond: top (96, 0), right (224, 64), bottom (128, 112), left (0, 48).
    const inside = 2 * y >= 96 - x && 2 * y >= x - 96 && 2 * y <= x + 96 && 2 * y <= 352 - x
    if (inside) image.data.set([60 + (x % 7) * 20, 90 + (y % 5) * 25, 200 - (x + y) % 11 * 9, 255], (y * 224 + x) * 4)
  }
  return image
}

async function capture(game: string): Promise<PNG> {
  const file = join(game, 'capture.png')
  const output = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', '224x112',
    '--script', 'res://room-capture.gd', '--', 'res://room.tscn', file], { timeout: 30_000 })
  expect(output.stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
  return PNG.sync.read(readFileSync(file))
}

function filled(width: number, height: number, color: number[]): RoomImage {
  const image = roomImage(width, height)
  for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i)
  return image
}

function makeGame(map: RoomPlacement, ground: RoomImage, actor: RoomImage, props: Record<string, { image: RoomImage; meta: object }> = {}): string {
  const game = mkdtempSync(join(tmpdir(), 'wb-room-light-'))
  writeFileSync(join(game, 'project.godot'), [
    '[application]', 'config/name="Room light"', '[display]', 'window/size/viewport_width=224',
    'window/size/viewport_height=112', 'window/dpi/allow_hidpi=false', '[rendering]',
    'renderer/rendering_method="gl_compatibility"'
  ].join('\n') + '\n')
  cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  cpSync(join(app, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
  saveImage(join(game, 'map-ground.png'), ground)
  saveImage(join(game, 'hero.png'), actor)
  for (const [name, { image, meta }] of Object.entries(props)) {
    mkdirSync(join(game, 'assets/characters', name), { recursive: true })
    saveImage(join(game, 'assets/characters', name, `${name}.png`), image)
    writeFileSync(join(game, 'assets/characters', name, 'prop.json'), JSON.stringify(meta))
  }
  writeFileSync(join(game, 'map.json'), JSON.stringify({
    ...map, actorAssets: { hero: { file: 'res://hero.png', size: [actor.width, actor.height], anchor: [6, 24] } }
  }))
  writeFileSync(join(game, 'room.tscn'), [
    '[gd_scene load_steps=2 format=3]',
    '[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]',
    '[node name="Room" type="Node2D"]', 'script = ExtResource("1")'
  ].join('\n') + '\n')
  return game
}

const baseMap: RoomPlacement = {
  version: 2, view: 'quarter', tileSize: 16, size: [16, 12],
  ground: { file: 'map-ground.png', size: [224, 112] }, preview: { size: [224, 112], origin: [0, 0] },
  props: [], actors: [{ asset: 'hero', at: [112, 60], scale: 1, tag: 'npc', order: 0 }],
  terrain: [], terrains: [], missingTilesets: [], junctions: 0, tilesets: [], wallSets: [], walls: [],
  wallPieces: [], exits: [], feet: {}, passEdits: [], pass: Array(12).fill('.'.repeat(16)), seed: 1
}

for (const brightOutside of [false, true]) {
  test(`the room stage and Godot repeat the ground alike (brightOutside=${brightOutside})`, async () => {
    const map = { ...baseMap, brightOutside }
    const ground = diamondGround()
    const actor = roomImage(12, 24)
    for (let i = 0; i < actor.data.length; i += 4) actor.data.set([145, 180, 100, 255], i)
    const game = makeGame(map, ground, actor)
    try {
      const actors: RoomSnapshot['actors'] = { hero: { anchor: [6, 24], file: 'res://hero.png', image: actor, visibleBounds: { left: 0, right: 12, height: 24 } } }
      const sprites = roomSprites(map, {}, actors)
      const stage = roomPreview(roomOutsideFloor(ground, map), sprites).image
      // Outside the diamond the stage is no longer empty.
      expect([...stage.data.subarray(0, 4)]).not.toEqual([0, 0, 0, 0])
      const actual = await capture(game)
      expect([actual.width, actual.height]).toEqual([stage.width, stage.height])
      const diffs: string[] = []
      for (let i = 0; i < stage.data.length; i += 4) {
        const a = [...actual.data.subarray(i, i + 4)], b = [...stage.data.subarray(i, i + 4)]
        if (a.join() !== b.join()) diffs.push(`${(i / 4) % 224},${Math.floor(i / 4 / 224)} godot ${a} app ${b}`)
      }
      expect(diffs.slice(0, 12), `${diffs.length} pixels differ`).toEqual([])
    } finally {
      rmSync(game, { recursive: true, force: true })
    }
  })
}

test('the room stage and Godot light a dim room around a light prop alike', async () => {

  const ground = diamondGround()
  const actor = filled(12, 24, [145, 180, 100, 255])
  // A 16×40 lamp post at (6, 6) with its light near the top, in front of the hero whose right 2 columns stick out.
  const lamp = filled(16, 40, [180, 100, 60, 255])
  const meta = { anchor: [8, 40], footprint: [1, 1], light: { color: '#ffc773', radius: 48, at: [8, 6] } }
  const map: RoomPlacement = { ...baseMap, brightness: 50, props: [{ name: 'lamp', x: 6, y: 6, order: 1 }],
    actors: [{ asset: 'hero', at: [92, 48], scale: 1, tag: 'npc', order: 0 }] }
  const game = makeGame(map, ground, actor, { lamp: { image: lamp, meta } })
  try {
    const actors: RoomSnapshot['actors'] = { hero: { anchor: [6, 24], file: 'res://hero.png', image: actor, visibleBounds: { left: 0, right: 12, height: 24 } } }
    const props: RoomSnapshot['props'] = { lamp: { image: lamp, footprint: [1, 1], anchor: [8, 40], light: meta.light as never } }
    const sprites = roomSprites(map, props, actors)
    const lights = roomLights(sprites)
    expect(lights).toHaveLength(1)
    const lit = sprites.map((sprite) => ({ ...sprite, prop: { ...sprite.prop, image: lightRoomSprite(sprite.prop.image, sprite.x, sprite.y, sprite.width, sprite.height, lights, 50) } }))
    const stage = roomPreview(lightRoomImage(roomOutsideFloor(ground, map), 0, 0, lights, 50), lit).image
    const actual = await capture(game)
    expect([actual.width, actual.height]).toEqual([stage.width, stage.height])
    let worst = 0, differ = 0
    const hero = sprites.find((sprite) => sprite.kind === 'actor')!
    const lampSprite = sprites.find((sprite) => sprite.kind === 'prop')!
    const hidden = (x: number, y: number) => x >= hero.x && x < hero.x + 12 && y >= hero.y && y < hero.y + 24 &&
      x >= lampSprite.x && x < lampSprite.x + 16 && y >= lampSprite.y && y < lampSprite.y + 40
    // The hero behind the lamp gets no silhouette (props never show one), so every pixel compares.
    for (let y = 0; y < stage.height; y++) for (let x = 0; x < stage.width; x++) {
      const i = (y * stage.width + x) * 4
      const gap = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(actual.data[i + c] - stage.data[i + c])))
      worst = Math.max(worst, gap)
      if (gap > 0) differ++
    }
    // Godot's GPU light matches the app's formula within 1/255 (docs/asset-light-preview.md).
    expect(worst, `${differ} pixels differ`).toBeLessThanOrEqual(1)
    // The light reaches: the floor near the lamp is brighter than the dim floor far away.
    const at = (image: { data: ArrayLike<number>; width: number }, x: number, y: number) => image.data[(y * image.width + x) * 4]
    const dim = lightRoomImage(ground, 0, 0, [], 50)
    const [fx, fy] = [Math.round(lights[0].x - 20), Math.round(lights[0].y + 8)]
    expect(hidden(fx, fy) || (fx >= lampSprite.x && fx < lampSprite.x + 16)).toBe(false)
    expect(at(stage, fx, fy)).toBeGreaterThan(at(dim, fx, fy) + 10)
    expect(hidden(hero.x + 2, hero.y + 12)).toBe(true)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

test('a lamp placed at twice its size and a lit door frame light the room the same in the stage and Godot', async () => {

  const ground = diamondGround()
  const actor = filled(12, 24, [145, 180, 100, 255])
  const lamp = filled(16, 40, [180, 100, 60, 255])
  const meta = { anchor: [8, 40], footprint: [1, 1], light: { color: '#ffc773', radius: 32, at: [8, 6] } }
  const map: RoomPlacement = { ...baseMap, brightness: 40, props: [{ name: 'lamp', x: 9, y: 10, order: 1, scale: 2 }],
    exits: [{ id: 'door', cell: [12, 2], frame: 'lamp' }] }
  const game = makeGame(map, ground, actor, { lamp: { image: lamp, meta } })
  try {
    const actors: RoomSnapshot['actors'] = { hero: { anchor: [6, 24], file: 'res://hero.png', image: actor, visibleBounds: { left: 0, right: 12, height: 24 } } }
    const props: RoomSnapshot['props'] = { lamp: { image: lamp, footprint: [1, 1], anchor: [8, 40], light: meta.light as never } }
    const sprites = roomSprites(map, props, actors)
    const lights = roomLights(sprites)
    expect(lights).toHaveLength(2)
    const lit = sprites.map((sprite) => ({ ...sprite, prop: { ...sprite.prop, image: lightRoomSprite(sprite.prop.image, sprite.x, sprite.y, sprite.width, sprite.height, lights, 40) } }))
    const stage = roomPreview(lightRoomImage(roomOutsideFloor(ground, map), 0, 0, lights, 40), lit).image
    const actual = await capture(game)
    expect([actual.width, actual.height]).toEqual([stage.width, stage.height])
    let worst = 0, differ = 0
    for (let i = 0; i < stage.data.length; i++) {
      const gap = Math.abs(actual.data[i] - stage.data[i])
      worst = Math.max(worst, gap)
      if (gap > 0) differ++
    }
    expect(worst, `${differ} channels differ`).toBeLessThanOrEqual(1)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

for (const [columns, rows, tile, walls, brightOutside, smooth] of [[16, 12, 16, false, false, false], [24, 18, 32, true, false, false], [24, 18, 32, true, true, false], [24, 17, 32, true, true, true]] as const) {
  test(`the ${columns}×${rows} room extends its floor pixel for pixel with Godot (brightOutside=${brightOutside}, smooth=${smooth})`, async () => {

    const width = (columns + rows) * tile / 2, height = (columns + rows) * tile / 4
    const ground = roomImage(width, height)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const u = 2 * x + 4 * y + 3 - rows * tile, v = 4 * y - 2 * x + 1 + rows * tile
      if (u < 0 || v < 0 || u >= 2 * tile * columns || v >= 2 * tile * rows) continue
      const alpha = (x + y) % 11 === 0 ? 128 : 255
      ground.data.set([60 + x % 19, 90 + y % 83, 200 - (x + y) % 53, alpha], (y * width + x) * 4)
    }
    const grid = <T>(at: (x: number, y: number) => T) => Array.from({ length: rows }, (_, y) =>
      Array.from({ length: columns }, (_, x) => at(x, y)))
    const rim = (x: number, y: number) => x === 0 || x === columns - 1 || y === 0 || y === rows - 1
    const map: RoomPlacement = {
      ...baseMap, size: [columns, rows], tileSize: tile, actors: [], ...(brightOutside && { brightOutside }),
      ground: { file: 'map-ground.png', size: [width, height], ...(smooth && { display: 'smooth', smoothOutside: true }) }, preview: { size: [width, height], origin: [0, 0] },
      terrain: grid((x, y) => walls && rim(x, y) ? 'rim' : 'floor'),
      terrains: [{ id: 'floor', name: 'Floor', color: '#777777', pass: 'walk' },
        { id: 'rim', name: 'Rim', color: '#333333', pass: 'block' }],
      pass: Array.from({ length: rows }, (_, y) => Array.from({ length: columns }, (_, x) => walls && rim(x, y) ? '#' : '.').join('')),
      walls: grid((x, y) => walls && rim(x, y) ? 'stone_wall' : null),
      wallPieces: grid((x, y) => walls && rim(x, y) ? 0 : -1),
      wallSets: walls ? [{ name: 'stone_wall', height: 32, lowHeight: 16 }] : []
    }
    const game = makeGame(map, ground, roomImage(1, 1))
    try {
      cpSync(join(app, 'tests/fixtures/outside-floor.gd'), join(game, 'outside-floor.gd'))
      if (walls) {
        const wallFolder = join(game, 'none/stone_wall')
        mkdirSync(wallFolder, { recursive: true })
        saveImage(join(wallFolder, 'high.png'), filled(tile, tile / 2 + 32, [50, 70, 80, 255]))
        saveImage(join(wallFolder, 'low.png'), filled(tile, tile / 2 + 16, [50, 70, 80, 255]))
        writeFileSync(join(wallFolder, 'wall.json'), JSON.stringify({
          tileWidth: tile, tileHeight: tile / 2, high: { file: 'high.png', height: 32 },
          low: { file: 'low.png', height: 16 }, pieces: [{ index: 0, atlas: [0, 0] }]
        }))
      }
      const file = join(game, 'outside.png')
      const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script',
        'res://outside-floor.gd', '--', 'res://', file], { timeout: 30_000 })
      expect(stderr).not.toMatch(/(?:ERROR|WARNING):/)
      const table = JSON.parse(stdout.split('\n').find((line) => line.startsWith('{'))!) as {
        origin: [number, number]; size: [number, number]; pieces: number; rule: string; cells: number
      }
      expect(table).toMatchObject({ rule: 'ground', pieces: 1, cells: walls ? (columns - 4) * (rows - 4) : 140 })
      if (walls) expect(table.origin[1]).toBeLessThan(-tile)
      const actual = PNG.sync.read(readFileSync(file))
      const expected = roomOutsideFloor(roomImage(1, 1), map, smooth ? { ...ground, display: 'smooth' } : ground, ...table.origin, ...table.size, true)
      expect([actual.width, actual.height]).toEqual(table.size)
      let colored = 0, diffs = 0
      let first = ''
      for (let y = 0; y < actual.height; y++) for (let x = 0; x < actual.width; x++) {
        const px = x + table.origin[0], py = y + table.origin[1]
        if (px >= 0 && py >= 0 && px < width && py < height && ground.data[(py * width + px) * 4 + 3] === 255) continue
        const index = (y * actual.width + x) * 4
        if (actual.data[index + 3]) colored++
        if (actual.data.subarray(index, index + 4).equals(expected.data.subarray(index, index + 4))) continue
        if (!diffs++) first = `${px},${py}: Godot ${[...actual.data.subarray(index, index + 4)]}, app ${[...expected.data.subarray(index, index + 4)]}`
      }
      expect(colored).toBeGreaterThan(1_000)
      expect(diffs, first).toBe(0)
    } finally {
      rmSync(game, { recursive: true, force: true })
    }
  })
}

test('the new outside floor preserves the old composite inside a room with translucent edges', async () => {

  const { size: [columns, rows], tileSize: tile } = baseMap
  const ground = diamondGround()
  const inside = (x: number, y: number) => {
    const u = 2 * x + 4 * y + 3 - rows * tile, v = 4 * y - 2 * x + 1 + rows * tile
    return u >= 0 && v >= 0 && u < 2 * tile * columns && v < 2 * tile * rows
  }
  for (let y = 0; y < ground.height; y++) for (let x = 0; x < ground.width; x++) {
    const at = (y * ground.width + x) * 4
    if (inside(x, y)) {
      if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) ground.data[at + 3] = 128
    } else if (inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1)) {
      ground.data.set([63, 91, 154, 100], at)
    }
  }
  const map: RoomPlacement = {
    ...baseMap, actors: [], terrain: Array.from({ length: rows }, () => Array(columns).fill('floor')),
    terrains: [{ id: 'floor', name: 'Floor', color: '#777777', pass: 'walk' }]
  }
  const previous = roomOutsideFloor(ground, map)
  const modern = roomOutsideFloor(ground, map, ground, 0, 0, ground.width, ground.height, true)
  let retained = 0, changedInside = 0, changedOutside = 0
  for (let y = 0; y < ground.height; y++) for (let x = 0; x < ground.width; x++) {
    const at = (y * ground.width + x) * 4
    const same = modern.data.subarray(at, at + 4).every((value, channel) => value === previous.data[at + channel])
    if (inside(x, y)) {
      if (!same) changedInside++
      if (previous.data[at + 3] > ground.data[at + 3]) retained++
    } else if (!same) changedOutside++
  }
  expect(retained).toBeGreaterThan(0)
  expect(changedInside).toBe(0)
  expect(changedOutside).toBeGreaterThan(0)

  const game = makeGame(map, ground, roomImage(1, 1))
  try {
    const run = promisify(execFile)
    const { stdout: oldLoader } = await run('git', ['-C', app, 'show', '2c78bea6:godot/addons/workbench_play/map.gd'])
    writeFileSync(join(game, 'old-map.gd'), oldLoader)
    cpSync(join(app, 'tests/fixtures/room-inside.gd'), join(game, 'room-inside.gd'))
    const { stdout, stderr } = await run(godot, ['--headless', '--path', game, '--script', 'res://room-inside.gd',
      '--', 'res://', 'res://old-map.gd'], { timeout: 30_000 })
    expect(stderr).not.toMatch(/(?:ERROR|WARNING):/)
    const table = JSON.parse(stdout.split('\n').find((line) => line.startsWith('{'))!)
    expect(table).toMatchObject({ same: columns * rows * tile * tile / 4, differ: 0, examples: [] })
    expect(table.outsideChanged).toBeGreaterThan(0)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
