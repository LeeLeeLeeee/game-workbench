import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'

const app = join(__dirname, '../..')
const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'

/**
 * An 8×8 room of 32px cells (design.md 7-3): a 1-step raised floor at x 2–4, y 2–4 whose (2, 4) is blocked, north stairs
 * at (2, 5) and (3, 5) side by side, a west stair at (5, 3), and a lone raised cell (6, 6).
 */
const heights = ['00000000', '00000000', '00111000', '00111000', '00111000', '00000000', '00000010', '00000000']
const pass = ['........', '........', '........', '........', '..#.....', '........', '........', '........']
const stairs = [{ cell: [2, 5], up: 'N' }, { cell: [3, 5], up: 'N' }, { cell: [5, 3], up: 'W' }]

function makeRoom(map: Record<string, unknown>): string {
  const game = mkdtempSync(join(tmpdir(), 'wb-room-height-'))
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Room height"\n')
  cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  cpSync(join(app, 'tests/fixtures/height-check.gd'), join(game, 'height-check.gd'))
  const room = join(game, 'room')
  mkdirSync(room)
  const ground = new PNG({ width: 256, height: 128 })
  ground.data.fill(200)
  writeFileSync(join(room, 'map-ground.png'), PNG.sync.write(ground))
  writeFileSync(join(room, 'map.json'), JSON.stringify({
    version: 3, view: 'quarter', tileSize: 32, size: [8, 8], ground: { file: 'map-ground.png', size: [256, 128] },
    preview: { size: [256, 128], origin: [0, 0] }, props: [], actors: [], terrain: [], terrains: [], missingTilesets: [],
    junctions: 0, tilesets: [], wallSets: [], walls: [], wallPieces: [], exits: [], feet: {}, passEdits: [], pass, seed: 1,
    heightStep: 16, heights, stairs, heightFaces: 'archive_wall', ...map
  }))
  return game
}

async function check(game: string, queries: unknown) {
  writeFileSync(join(game, 'queries.json'), JSON.stringify(queries))
  const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://height-check.gd', '--',
    'res://room', 'res://queries.json'], { timeout: 30_000 })
  expect(stderr).not.toMatch(/SCRIPT ERROR/)
  return JSON.parse(stdout.split('RESULT ')[1]) as { opened: boolean; heights: number[]; moves: [boolean, boolean][]; edges: number }
}

test('the loader reads raised floors and stairs: heights, walking across cell edges and cliff collision', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const game = makeRoom({})
  try {
    const result = await check(game, {
      // [cell x, cell y, room dx, room dy]: a stair climbs northwards, (+4, −2) is a quarter cell north.
      heights: [[0, 0, 0, 0], [3, 3, 0, 0], [3, 5, 0, 0], [3, 5, 4, -2], [5, 3, -4, -2]],
      moves: [
        [0, 0, 1, 0], // flat
        [1, 3, 2, 3], // ground onto the raised floor: a cliff
        [3, 6, 3, 5], // onto the stair from below
        [3, 5, 3, 4], // up the stair onto the raised floor
        [3, 6, 3, 4], // straight over the stair
        [2, 5, 3, 5], // a wide stair, side by side
        [2, 5, 2, 4], // the stair's top cell is blocked
        [4, 5, 3, 5], // the stair's side from the ground
        [6, 3, 5, 3], // up the west stair
        [5, 3, 4, 3],
        [0, 0, 1, 1], // diagonal through a corner on flat ground
        [5, 5, 6, 6] // diagonal through a corner onto a lone raised cell: closed both ways
      ]
    })
    expect(result.opened).toBe(true)
    expect(result.heights).toEqual([0, 16, 8, 12, 12])
    expect(result.moves).toEqual([
      [true, true], [false, false], [true, true], [true, true], [true, true], [true, true],
      [false, false], [false, false], [true, true], [true, true], [true, true], [false, false]
    ])
    expect(result.edges).toBeGreaterThan(0)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

test('the loader refuses a version 3 map whose heights do not match the room', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const game = makeRoom({ heights: heights.slice(1) })
  try {
    expect((await check(game, {})).opened).toBe(false)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

const GROUND = [90, 100, 110, 255]
const FACE = [40, 50, 120, 255]
const HERO = [200, 160, 60, 255]

function png(width: number, height: number, color: number[]): Buffer {
  const image = new PNG({ width, height })
  for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i)
  return PNG.sync.write(image)
}

/** An 8×8 room of 32px cells with one raised cell (3, 3) and a 12×24 hero standing at `cell` (its centre). */
async function captureRaised(cell: [number, number], preview: string[] = []): Promise<PNG> {
  const game = mkdtempSync(join(tmpdir(), 'wb-room-raised-'))
  try {
    writeFileSync(join(game, 'project.godot'), ['[application]', 'config/name="Raised"', '[display]', 'window/size/viewport_width=256',
      'window/size/viewport_height=128', 'window/dpi/allow_hidpi=false', '[rendering]', 'renderer/rendering_method="gl_compatibility"'].join('\n') + '\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
    const faces = join(game, 'assets/characters/faces')
    mkdirSync(faces, { recursive: true })
    writeFileSync(join(faces, 'wall.json'), JSON.stringify({
      version: 1, tileSize: 32, view: 'quarter', tileWidth: 32, tileHeight: 16, columns: 6,
      high: { file: 'walls.png', height: 64 }, low: { file: 'walls-low.png', height: 16 },
      pieces: [68, 17, 20, 65, 64, 1].map((mask, index) => ({ index, role: 'piece', mask, atlas: [index, 0] })), fallback: 3
    }))
    writeFileSync(join(faces, 'walls.png'), png(192, 80, FACE))
    writeFileSync(join(faces, 'walls-low.png'), png(192, 32, FACE))
    writeFileSync(join(game, 'map-ground.png'), png(256, 128, GROUND))
    writeFileSync(join(game, 'hero.png'), png(12, 24, HERO))
    const center = [(cell[0] - cell[1] + 8) * 16, (cell[0] + cell[1] + 1) * 8]
    writeFileSync(join(game, 'map.json'), JSON.stringify({
      version: 3, view: 'quarter', tileSize: 32, size: [8, 8], ground: { file: 'map-ground.png', size: [256, 128] },
      preview: { size: [256, 128], origin: [0, 0] }, props: [], terrain: [], terrains: [], missingTilesets: [], junctions: 0,
      tilesets: [], wallSets: [], walls: [], wallPieces: [], exits: [], feet: {}, passEdits: [], pass: Array(8).fill('........'), seed: 1,
      actors: [{ asset: 'hero', at: center, scale: 1, tag: 'npc', order: 0 }],
      actorAssets: { hero: { file: 'res://hero.png', size: [12, 24], anchor: [6, 24] } }, shadowPalette: [],
      heightStep: 16, heights: ['00000000', '00000000', '00000000', '00010000', '00000000', '00000000', '00000000', '00000000'],
      stairs: [], heightFaces: 'faces'
    }))
    writeFileSync(join(game, 'room.tscn'), ['[gd_scene load_steps=2 format=3]',
      '[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]',
      '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', 'outside_floor = false', ...preview].join('\n') + '\n')
    const file = join(game, 'capture.png')
    const output = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', '256x128',
      '--script', 'res://room-capture.gd', '--', 'res://room.tscn', file], { timeout: 30_000 })
    expect(output.stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
    return PNG.sync.read(readFileSync(file))
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}

const at = (image: PNG, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]

test('a raised cell draws its lifted floor and side faces, and a hero standing on it is drawn one step up', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  // Cell (3, 3): ground diamond centre (128, 56); its top is lifted 16px to centre (128, 40).
  const image = await captureRaised([3, 3], ['silhouettes = false'])
  expect(at(image, 128, 30)).toEqual(HERO) // the hero's body, 16px above where it would stand on flat ground
  expect(at(image, 128, 44)).toEqual(GROUND) // the lifted floor right below its feet
  expect(at(image, 120, 54)).toEqual(FACE) // the south side face
  expect(at(image, 60, 100)).toEqual(GROUND) // flat floor elsewhere
})

test('the raised cell hides the feet of a hero behind it and shows a silhouette there; a hero in front stays in front', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  // Behind: (3, 2), centre (144, 48). The raised cell's east face covers x 140, y 42–58.
  const behind = await captureRaised([3, 2], ['silhouettes = false'])
  expect(at(behind, 140, 46)).toEqual(FACE)
  expect(at(behind, 140, 36)).toEqual(HERO)
  const silhouette = await captureRaised([3, 2])
  const pale = [0.78, 0.82, 0.91].map((tint, i) => Math.round(tint * 255 * 0.6 + FACE[i] * 0.4))
  expect(at(silhouette, 140, 46).slice(0, 3).every((value, i) => Math.abs(value - pale[i]) <= 2), `${at(silhouette, 140, 46)}`).toBe(true)
  // In front: (3, 4), centre (112, 64), its body over the south face at (116, 50).
  const front = await captureRaised([3, 4], ['silhouettes = false'])
  expect(at(front, 116, 50)).toEqual(HERO)
})

test('the loader gives the shared height fixture\'s expected values (app/tests/fixtures/height-room)', async () => {
  test.skip(!existsSync(godot), 'Godot executable is missing')
  const fixture = join(app, 'tests/fixtures/height-room')
  const expected = JSON.parse(readFileSync(join(fixture, 'expected.json'), 'utf8'))
  const game = mkdtempSync(join(tmpdir(), 'wb-height-fixture-'))
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Height fixture"\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/height-fixture.gd'), join(game, 'height-fixture.gd'))
    cpSync(join(fixture, 'expected.json'), join(game, 'expected.json'))
    for (const [folder, file] of [['room32', 'map.json'], ['room18', 'map-18.json']]) {
      mkdirSync(join(game, folder))
      const map = JSON.parse(readFileSync(join(fixture, file), 'utf8'))
      cpSync(join(fixture, file), join(game, folder, 'map.json'))
      writeFileSync(join(game, folder, 'map-ground.png'), png(map.ground.size[0], map.ground.size[1], GROUND))
    }
    const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://height-fixture.gd'], { timeout: 30_000 })
    expect(stderr).not.toMatch(/SCRIPT ERROR/)
    const got = JSON.parse(stdout.split('RESULT ')[1])
    expect([got.opened, got.opened18]).toEqual([true, true])
    expect(got.closedEdges).toEqual(expected.closedEdges)
    expect(got.heightSamples).toEqual(expected.heightSamples)
    for (const move of got.movements) {
      const want = expected.movements.find((m: { from: number[]; to: number[] }) => m.from.join() === move.from.join() && m.to.join() === move.to.join())
      expect([move.open, move.back], `${move.from} → ${move.to}`).toEqual([want.open, want.open])
    }
    expect(got.actors32).toEqual(expected.actors32)
    expect(got.drawingOrder32).toEqual(expected.drawingOrder32)
    expect(got.treads18).toEqual(expected.treads18)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
