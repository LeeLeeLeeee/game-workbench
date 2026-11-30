import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'

const app = join(__dirname, '../..')
const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const GROUND = [90, 100, 110, 255]
const BOX = [180, 100, 60, 255]
const HERO = [145, 180, 100, 255]

function savePng(file: string, width: number, height: number, color: number[]) {
  const image = new PNG({ width, height })
  for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i)
  writeFileSync(file, PNG.sync.write(image))
}

/**
 * A 16×12 room of 16px cells. At (5, 7) stands a 16×40 occluder in front of a 12×24 hero whose right 2 columns stick
 * out: a high wall piece (drawn by the wall layer) or a box prop of the same size and place.
 */
async function capture({ preview = [] as string[], occluder = 'wall' as 'wall' | 'box', wallColor = BOX, lateActor = false, boxInFront = false } = {}): Promise<PNG> {
  const game = mkdtempSync(join(tmpdir(), 'wb-room-silhouette-'))
  try {
    writeFileSync(join(game, 'project.godot'), [
      '[application]', 'config/name="Room silhouette"', '[display]', 'window/size/viewport_width=224',
      'window/size/viewport_height=112', 'window/dpi/allow_hidpi=false', '[rendering]',
      'renderer/rendering_method="gl_compatibility"'
    ].join('\n') + '\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
    const folder = join(game, 'assets/characters/box')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'prop.json'), JSON.stringify({ anchor: [8, 40], footprint: [1, 1] }))
    const walls = join(game, 'assets/characters/wall')
    mkdirSync(walls, { recursive: true })
    writeFileSync(join(walls, 'wall.json'), JSON.stringify({
      version: 1, tileSize: 16, view: 'quarter', tileWidth: 16, tileHeight: 8, columns: 6,
      high: { file: 'walls.png', height: 32 }, low: { file: 'walls-low.png', height: 8 },
      pieces: [68, 17, 20, 65, 64, 1].map((mask, index) => ({ index, role: 'piece', mask, atlas: [index, 0] })), fallback: 3
    }))
    savePng(join(walls, 'walls.png'), 96, 40, wallColor)
    savePng(join(walls, 'walls-low.png'), 96, 16, wallColor)
    savePng(join(game, 'map-ground.png'), 224, 112, GROUND)
    savePng(join(folder, 'box.png'), 16, 40, BOX)
    savePng(join(game, 'hero.png'), 12, 24, HERO)
    writeFileSync(join(game, 'map.json'), JSON.stringify({
      version: 2, view: 'quarter', tileSize: 16, size: [16, 12],
      ground: { file: 'map-ground.png', size: [224, 112] }, preview: { size: [224, 112], origin: [0, 0] },
      props: occluder === 'box' ? [{ name: 'box', x: 5, y: 7, order: 1 }] : boxInFront ? [{ name: 'box', x: 6, y: 8, order: 1 }] : [],
      actors: [{ asset: 'hero', at: [84, 48], scale: 1, tag: 'npc', order: 0 }],
      actorAssets: { hero: { file: 'res://hero.png', size: [12, 24], anchor: [6, 24] } },
      shadowPalette: [], terrain: [], terrains: [], missingTilesets: [], junctions: 0, tilesets: [],
      wallSets: [{ name: 'wall', height: 32, lowHeight: 8 }],
      walls: Array.from({ length: 12 }, (_, y) => Array.from({ length: 16 }, (_, x) => occluder === 'wall' && x === 5 && y === 7 ? 'wall' : null)),
      wallPieces: Array.from({ length: 12 }, (_, y) => Array.from({ length: 16 }, (_, x) => occluder === 'wall' && x === 5 && y === 7 ? 3 : -1)),
      exits: [], feet: {}, passEdits: [], pass: Array(12).fill('.'.repeat(16)), seed: 1
    }))
    // A game-style actor: a bare Node2D added first, whose Sprite2D (no owner) is attached in code a frame later.
    writeFileSync(join(game, 'late.gd'), [
      'extends Node2D', 'const MapLoader = preload("res://addons/workbench_play/map.gd")',
      'var camera_mode := 0', 'var player: Node2D', 'var exit_label: Label',
      'func _ready() -> void:', '\tvar room := MapLoader.new()', '\tadd_child(room)', '\troom.open("res://")',
      '\tvar actor := Node2D.new()', '\tactor.position = Vector2(84, 48)', '\troom.add_actor(actor, 0)',
      '\tvar camera := Camera2D.new()', '\tcamera.position = Vector2(112, 56)', '\tadd_child(camera)', '\tcamera.make_current()',
      '\tawait get_tree().process_frame', '\tvar sprite := Sprite2D.new()', '\tsprite.centered = false',
      '\tsprite.texture = ImageTexture.create_from_image(Image.load_from_file("res://hero.png"))', '\tsprite.offset = Vector2(-6, -24)',
      '\tactor.add_child(sprite)'
    ].join('\n') + '\n')
    writeFileSync(join(game, 'room.tscn'), [
      '[gd_scene load_steps=2 format=3]',
      `[ext_resource type="Script" path="${lateActor ? 'res://late.gd' : 'res://addons/workbench_play/room_preview.gd'}" id="1"]`,
      '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', ...preview
    ].join('\n') + '\n')
    const file = join(game, 'capture.png')
    const output = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', '224x112',
      '--script', 'res://room-capture.gd', '--', 'res://room.tscn', file], { timeout: 30_000 })
    expect(output.stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
    return PNG.sync.read(readFileSync(file))
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}

const pixel = (image: PNG, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]
const near = (actual: number[], expected: number[]) => actual.every((value, i) => Math.abs(value - expected[i]) <= 2)

const silhouetteOver = (color: number[]) => [0.78, 0.82, 0.91].map((tint, i) => Math.round(tint * 255 * 0.6 + color[i] * 0.4)).concat(255)

test('the loader shows the part of an actor hidden by a wall as a silhouette and leaves the rest alone', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const image = await capture()
  // Behind the wall piece: 60% silhouette tint over the wall color.
  expect(near(pixel(image, 80, 36), silhouetteOver(BOX)), `hidden ${pixel(image, 80, 36)} ≈ ${silhouetteOver(BOX)}`).toBe(true)
  // The two hero columns right of the wall, the wall above the hero and the ground stay as drawn.
  expect(pixel(image, 88, 36)).toEqual(HERO)
  expect(pixel(image, 80, 18)).toEqual(BOX)
  expect(pixel(image, 120, 60)).toEqual(GROUND)
})

test('a wall in the actor\'s own colors still shows the silhouette', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const image = await capture({ wallColor: HERO })
  // The actor's green is pale (luma 0.65), so the silhouette over it is the dark tint.
  const dark = [0.11, 0.13, 0.2].map((tint, i) => Math.round(tint * 255 * 0.6 + HERO[i] * 0.4)).concat(255)
  expect(near(pixel(image, 80, 36), dark), `hidden ${pixel(image, 80, 36)}`).toBe(true)
})

test('a pale wall in the silhouette\'s own pale color gets a dark silhouette instead', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const pale = [199, 210, 232, 255]
  const image = await capture({ wallColor: pale })
  const dark = [0.11, 0.13, 0.2].map((tint, i) => Math.round(tint * 255 * 0.6 + pale[i] * 0.4)).concat(255)
  expect(near(pixel(image, 80, 36), dark), `hidden ${pixel(image, 80, 36)} ≈ ${dark}`).toBe(true)
})

test('props, door frames and other actors in front do not reveal the actor behind them', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const image = await capture({ occluder: 'box' })
  expect(pixel(image, 80, 36)).toEqual(BOX)
})

test('a room can turn the silhouette off', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const image = await capture({ preview: ['silhouettes = false'] })
  expect(pixel(image, 80, 36)).toEqual(BOX)
})

test('an actor whose picture is attached in code after add_actor still gets the silhouette', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const image = await capture({ lateActor: true })
  expect(near(pixel(image, 80, 36), silhouetteOver(BOX)), `hidden ${pixel(image, 80, 36)}`).toBe(true)
  expect(pixel(image, 88, 36)).toEqual(HERO)
})

test('a prop standing in front of the wall covers the silhouette drawn on that wall', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  // Hero → wall piece (5, 7) → box at (6, 8) cover the same pixel; the box is drawn last and stays as drawn.
  const image = await capture({ wallColor: [60, 60, 140, 255], boxInFront: true })
  expect(pixel(image, 80, 36)).toEqual(BOX)
})
