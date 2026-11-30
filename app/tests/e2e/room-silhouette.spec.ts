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

/** A 16×12 room of 16px cells: a 16×40 box at (5, 7) stands in front of a 12×24 hero whose right 2 columns stick out. */
async function capture(preview: string[] = []): Promise<PNG> {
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
    savePng(join(game, 'map-ground.png'), 224, 112, GROUND)
    savePng(join(folder, 'box.png'), 16, 40, BOX)
    savePng(join(game, 'hero.png'), 12, 24, HERO)
    writeFileSync(join(game, 'map.json'), JSON.stringify({
      version: 2, view: 'quarter', tileSize: 16, size: [16, 12],
      ground: { file: 'map-ground.png', size: [224, 112] }, preview: { size: [224, 112], origin: [0, 0] },
      props: [{ name: 'box', x: 5, y: 7, order: 1 }],
      actors: [{ asset: 'hero', at: [84, 48], scale: 1, tag: 'npc', order: 0 }],
      actorAssets: { hero: { file: 'res://hero.png', size: [12, 24], anchor: [6, 24] } },
      shadowPalette: [], terrain: [], terrains: [], missingTilesets: [], junctions: 0, tilesets: [], wallSets: [],
      walls: [], wallPieces: [], exits: [], feet: {}, passEdits: [], pass: Array(12).fill('.'.repeat(16)), seed: 1
    }))
    writeFileSync(join(game, 'room.tscn'), [
      '[gd_scene load_steps=2 format=3]',
      '[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]',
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

test('the loader shows the hidden part of an actor as a silhouette and leaves the rest alone', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const image = await capture()
  // Behind the box: 60% silhouette tint over the box color.
  const tint = [0.78, 0.82, 0.91].map((value) => value * 255)
  const hidden = BOX.slice(0, 3).map((value, i) => Math.round(tint[i] * 0.6 + value * 0.4))
  expect(near(pixel(image, 80, 36), [...hidden, 255]), `hidden ${pixel(image, 80, 36)} ≈ ${hidden}`).toBe(true)
  // The two hero columns right of the box, the box above the hero and the ground stay as drawn.
  expect(pixel(image, 88, 36)).toEqual(HERO)
  expect(pixel(image, 80, 18)).toEqual(BOX)
  expect(pixel(image, 120, 60)).toEqual(GROUND)
})

test('a room can turn the silhouette off', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const image = await capture(['silhouettes = false'])
  expect(pixel(image, 80, 36)).toEqual(BOX)
})
