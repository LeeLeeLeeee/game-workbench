import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { roomPreview, roomSprites, type RoomPlacement, type RoomSnapshot } from '../../src/shared/maker/room'
import { roomImage, type RoomImage } from '../../src/shared/maker/roomGround'
import { shadeRoomGround } from '../../src/shared/maker/shadow'

const app = join(__dirname, '../..')

function filled(width: number, height: number, color: number[]): RoomImage {
  const image = roomImage(width, height)
  for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i)
  return image
}

function saveImage(file: string, { width, height, data }: RoomImage) {
  const image = new PNG({ width, height })
  image.data.set(data)
  writeFileSync(file, PNG.sync.write(image))
}

test('the room preview compositor and Godot render identical palette shadows', async () => {
  const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const game = mkdtempSync(join(tmpdir(), 'wb-room-shadow-'))
  try {
    writeFileSync(join(game, 'project.godot'), [
      '[application]', 'config/name="Room shadow"', '[display]', 'window/size/viewport_width=224',
      'window/size/viewport_height=112', 'window/dpi/allow_hidpi=false', '[rendering]',
      'renderer/rendering_method="gl_compatibility"'
    ].join('\n') + '\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
    const folder = join(game, 'assets/characters/book')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'prop.json'), JSON.stringify({ anchor: [8, 20], footprint: [2, 1] }))
    const ground = filled(224, 112, [90, 100, 110, 255])
    const prop = filled(16, 20, [180, 100, 60, 255])
    const actor = filled(12, 24, [145, 180, 100, 255])
    saveImage(join(game, 'map-ground.png'), ground)
    saveImage(join(folder, 'book.png'), prop)
    saveImage(join(game, 'hero.png'), actor)
    const map: RoomPlacement = {
      version: 2, view: 'quarter', tileSize: 16, size: [16, 12],
      ground: { file: 'map-ground.png', size: [224, 112] }, preview: { size: [224, 112], origin: [0, 0] },
      props: [{ name: 'book', x: 8, y: 4, offset: [1, -1], order: 1 }],
      actors: [{ asset: 'hero', at: [80, 48], scale: 1, tag: 'player', order: 0 }],
      shadowPalette: ['#101820', '#2b323a', '#5a646e', '#b4643c', '#91b464'],
      terrain: [], terrains: [], missingTilesets: [], junctions: 0, tilesets: [], wallSets: [], walls: [],
      wallPieces: [], exits: [], feet: {}, passEdits: [], pass: Array(12).fill('.'.repeat(16)), seed: 1
    }
    const props: RoomSnapshot['props'] = { book: { image: prop, footprint: [2, 1], anchor: [8, 20] } }
    const hero = { anchor: [6, 24] as [number, number], file: 'res://hero.png' }
    const actors: RoomSnapshot['actors'] = { hero: { ...hero, image: actor, visibleBounds: { left: 0, top: 0, right: 12, bottom: 24 } } }
    writeFileSync(join(game, 'map.json'), JSON.stringify({ ...map, actorAssets: { hero: { ...hero, size: [12, 24] } } }))
    writeFileSync(join(game, 'room.tscn'), [
      '[gd_scene load_steps=2 format=3]',
      '[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]',
      '[node name="Room" type="Node2D"]', 'script = ExtResource("1")'
    ].join('\n') + '\n')
    const sprites = roomSprites(map, props, actors)
    const preview = roomPreview(shadeRoomGround(ground, map, props, sprites), sprites).image
    const unshaded = roomPreview(ground, sprites).image
    const pixel = (image: RoomImage, x: number, y: number) =>
      [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]
    for (const { at: [x, y] } of sprites) {
      expect(pixel(preview, x, y)).toEqual([43, 50, 58, 255])
      expect(pixel(unshaded, x, y)).toEqual([90, 100, 110, 255])
    }
    const file = join(game, 'capture.png')
    const output = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', '224x112',
      '--script', 'res://room-capture.gd', '--', 'res://room.tscn', file], { timeout: 30_000 })
    expect(output.stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
    const actual = PNG.sync.read(readFileSync(file))
    expect([actual.width, actual.height]).toEqual([preview.width, preview.height])
    expect(Buffer.compare(actual.data, Buffer.from(preview.data))).toBe(0)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
