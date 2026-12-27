import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PNG } from 'pngjs'
import { requirePrereqs } from '../fixtures/e2e-prereqs'

const app = join(__dirname, '../..')
const godot = requirePrereqs('godot').godot ?? ''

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
  const result = JSON.parse(stdout.split('RESULT ')[1]) as {
    opened: boolean; heights: number[]; moves: [boolean, boolean][]; segments: [boolean, boolean][]; edges: number
  }
  return { ...result, stderr }
}

test('the loader reads raised floors and stairs: heights, walking across cell edges and cliff collision', async () => {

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
      ],
      // W6-B review P2-2, P2-3: the diagonal through (5, 5) needs both paths around the corner open.
      // The raised floor at (4, 4) makes the path from (4, 5) through (4, 4) to (5, 4) a cliff.
      segments: [
        [4.5, 5.5, 5.5, 4.5], // in one move
        [4.5, 5.5, 5, 5], // the same line, stopping at the corner …
        [5.5, 4.5, 5, 5], // … or coming from the other side
        [4.99999, 2.5, 5.00001, 2.5], // a hair's breadth off the raised floor (4, 2) onto the flat (5, 2)
        [4.5, 5, 5.5, 5] // along the cell edge right below the raised floor, through the same corner
      ]
    })
    expect(result.opened).toBe(true)
    expect(result.heights).toEqual([0, 16, 8, 12, 12])
    expect(result.moves).toEqual([
      [true, true], [false, false], [true, true], [true, true], [true, true], [true, true],
      [false, false], [false, false], [true, true], [true, true], [true, true], [false, false]
    ])
    expect(result.segments).toEqual([[false, false], [false, false], [false, false], [false, false], [true, true]])
    expect(result.edges).toBeGreaterThan(0)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

test('the loader refuses a version 3 map whose heights do not match the room', async () => {

  const game = makeRoom({ heights: heights.slice(1) })
  try {
    expect((await check(game, {})).opened).toBe(false)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

test('the loader refuses stairs that are not one whole cell between levels k and k + 1, naming the cell (review P2-4)', async () => {

  const cases: [Record<string, unknown>, string][] = [
    [{ stairs: [...stairs, { cell: [2.5, 5], up: 'N' }] }, '(2.5, 5)'],
    [{ stairs: [...stairs, { cell: [3, 5], up: 'N' }] }, '(3, 5)'],
    // (4, 6) faces west onto the flat (3, 6): no higher landing.
    [{ stairs: [...stairs, { cell: [4, 6], up: 'W' }] }, '(4, 6)'],
    // The north stair (3, 5) with its lower landing (3, 6) raised as well.
    [{ heights: heights.map((row, y) => (y === 6 ? '00010010' : row)) }, '(3, 5)'],
    // A stair on a 3-step cell cannot go higher.
    [{ heights: heights.map((row, y) => (y === 6 ? '00000030' : y === 5 ? '00000030' : row)), stairs: [...stairs, { cell: [6, 6], up: 'N' }] }, '(6, 6)']
  ]
  for (const [map, cell] of cases) {
    const game = makeRoom(map)
    try {
      const result = await check(game, {})
      expect(result.opened, JSON.stringify(map.stairs ?? map.heights)).toBe(false)
      expect(result.stderr).toContain(cell)
    } finally {
      rmSync(game, { recursive: true, force: true })
    }
  }
})

test('a lifted picture follows its root\'s scale, the room it is in now, and is the one the silhouette uses (review P2-5–P2-7)', async () => {

  const game = makeRoom({})
  try {
    cpSync(join(app, 'tests/fixtures/height-actors.gd'), join(game, 'height-actors.gd'))
    const flat = join(game, 'flat')
    mkdirSync(flat)
    cpSync(join(game, 'room/map-ground.png'), join(flat, 'map-ground.png'))
    const map = JSON.parse(readFileSync(join(game, 'room/map.json'), 'utf8'))
    for (const key of ['heightStep', 'heights', 'stairs', 'heightFaces']) delete map[key]
    writeFileSync(join(flat, 'map.json'), JSON.stringify({ ...map, version: 2 }))
    const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://height-actors.gd', '--',
      'res://room', 'res://flat'], { timeout: 30_000 })
    expect(stderr).not.toMatch(/SCRIPT ERROR/)
    const got = JSON.parse(stdout.split('RESULT ')[1])
    const [x, y] = got.ground
    expect([got.opened, got.openedFlat, got.reopened]).toEqual([true, true, true])
    // On the 16px raised cell (3, 3): the foot is drawn 16px up and the picture sorts 8px down, whatever the root's scale.
    expect(got.scaled).toEqual({ foot: [x, y - 16], sortY: y + 8 })
    expect(got.flat).toEqual({ foot: [x, y], sortY: y })
    expect(got.flatAfterFrame).toEqual({ foot: [x, y], sortY: y })
    expect(got.raisedAgain).toEqual({ foot: [x, y - 16], sortY: y + 8 })
    expect(got.silhouetteSource).toBe(true)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

/** The preview's info line, with its label's right edge, the screen width and the number of drawn lines. */
async function previewInfo(map: Record<string, unknown>, at: [number, number], key: 'right' | 'none', tiny = false): Promise<{ text: string; right: number; screen: number; lines: number }> {
  const game = makeRoom({
    actors: [{ asset: 'hero', at: [(at[0] - at[1] + 8) * 16, (at[0] + at[1]) * 8], scale: 1, tag: 'player', order: 0 }],
    actorAssets: { hero: { file: 'res://hero.png', size: [4, 8], anchor: [2, 8] } }, ...map
  })
  try {
    const hero = new PNG({ width: 4, height: 8 })
    hero.data.fill(255)
    writeFileSync(join(game, 'hero.png'), PNG.sync.write(hero))
    cpSync(join(app, 'tests/fixtures/preview-text.gd'), join(game, 'preview-text.gd'))
    writeFileSync(join(game, 'room/room.tscn'), ['[gd_scene load_steps=2 format=3]',
      '[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]',
      '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', 'camera_mode = 0'].join('\n') + '\n')
    const { stdout } = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', '256x128',
      '--script', 'res://preview-text.gd', '--', 'res://room/room.tscn', key, ...(tiny ? ['tiny'] : [])], { timeout: 30_000 })
    return JSON.parse(stdout.split('RESULT ')[1])
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}

test('the player still walks to the cliff when frames come 0.05 ms apart (W68a review)', async () => {

  // Each frame walks 0.004 px: the steps add up to the raised floor's west edge (2, 3), where the cliff stops it.
  const info = (await previewInfo({}, [1.5, 3.7], 'right', true)).text
  expect(info.split('\n')[0]).toBe('칸 (1, 3) · 0층 · 막힘: 절벽')
})

test('the preview scene says in Korean where the player stands, why it stopped and what the loader could not use (Opus review P3-1)', async () => {

  // Walking right from (1.5, 3.7) reaches the raised floor's west edge (2, 3) first. The room names a side-face wall set
  // that is not in the game.
  const stopped = (await previewInfo({}, [1.5, 3.7], 'right')).text
  expect(stopped.split('\n')[0]).toBe('칸 (1, 3) · 0층 · 막힘: 절벽')
  expect(stopped).toContain('옆면 벽 세트 archive_wall에 높이 16px인 낮은 조각이 없습니다')
  expect((await previewInfo({}, [3.5, 3.5], 'none')).text.split('\n')[0]).toBe('칸 (3, 3) · 1층')
  expect((await previewInfo({}, [3.5, 5.5], 'none')).text.split('\n')[0]).toBe('칸 (3, 5) · 계단 0층→1층')
  const refused = (await previewInfo({ stairs: [...stairs, { cell: [4, 6], up: 'W' }] }, [1.5, 3.7], 'none')).text
  expect(refused).toContain('높이 정보가 맞지 않아 방을 열지 못했습니다: 계단 (4, 6)')
})

test('the preview scene wraps a long info line inside the screen (height close review P3-1)', async () => {

  // A 256px-wide screen: the missing side-face line and the refused stair line are each wider than that.
  for (const info of [await previewInfo({}, [1.5, 3.7], 'right'),
    await previewInfo({ stairs: [...stairs, { cell: [4, 6], up: 'W' }] }, [1.5, 3.7], 'none')]) {
    expect(info.screen).toBe(256)
    expect(info.right, info.text).toBeLessThanOrEqual(info.screen - 8)
    expect(info.lines).toBeGreaterThan(info.text.split('\n').length)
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

/**
 * An 8×8 room of 32px cells with one raised cell (3, 3) of `level` steps and a 12×24 hero standing at `cell` (its centre).
 * `masks` are the side-face wall set's pieces.
 */
async function captureRaised(cell: [number, number], preview: string[] = [], { level = 1, box = false, temporary = false, masks = [68, 17, 20, 65, 64, 1], log = [] as string[] } = {}): Promise<PNG> {
  const game = mkdtempSync(join(tmpdir(), 'wb-room-raised-'))
  try {
    writeFileSync(join(game, 'project.godot'), ['[application]', 'config/name="Raised"', '[display]', 'window/size/viewport_width=256',
      'window/size/viewport_height=128', 'window/dpi/allow_hidpi=false', '[rendering]', 'renderer/rendering_method="gl_compatibility"'].join('\n') + '\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/room-capture.gd'), join(game, 'room-capture.gd'))
    const faces = join(game, 'assets/characters/faces')
    if (box) {
      mkdirSync(faces, { recursive: true })
      writeFileSync(join(faces, 'wall.json'), JSON.stringify({
        version: 3, view: 'quarter', shape: 'box', tileSize: 32, variants: { count: 1, pick: 'cell-sum' }
      }))
      const atlas = new PNG({ width: 384, height: 128 })
      for (let y = 16; y < 40; y++) for (let x = 1; x < 31; x++) {
        atlas.data.set(x === 16 ? [210, 170, 140, 255] : FACE, 4 * (y * atlas.width + 8 * 32 + x))
      }
      writeFileSync(join(faces, 'walls.png'), PNG.sync.write(atlas))
    } else if (!temporary) {
      mkdirSync(faces, { recursive: true })
      writeFileSync(join(faces, 'wall.json'), JSON.stringify({
        version: 1, tileSize: 32, view: 'quarter', tileWidth: 32, tileHeight: 16, columns: 6,
        high: { file: 'walls.png', height: 64 }, low: { file: 'walls-low.png', height: 16 },
        pieces: masks.map((mask, index) => ({ index, role: 'piece', mask, atlas: [index, 0] })), fallback: 3
      }))
      writeFileSync(join(faces, 'walls.png'), png(192, 80, FACE))
      writeFileSync(join(faces, 'walls-low.png'), png(192, 32, FACE))
    }
    writeFileSync(join(game, 'map-ground.png'), png(256, 128, GROUND))
    writeFileSync(join(game, 'hero.png'), png(12, 24, HERO))
    const center = [(cell[0] - cell[1] + 8) * 16, (cell[0] + cell[1] + 1) * 8]
    writeFileSync(join(game, 'map.json'), JSON.stringify({
      version: 3, view: 'quarter', tileSize: 32, size: [8, 8], ground: { file: 'map-ground.png', size: [256, 128] },
      preview: { size: [256, 128], origin: [0, 0] }, props: [], terrain: [], terrains: [], missingTilesets: [], junctions: 0,
      tilesets: [], wallSets: [], walls: [], wallPieces: [], exits: [], feet: {}, passEdits: [], pass: Array(8).fill('........'), seed: 1,
      actors: [{ asset: 'hero', at: center, scale: 1, tag: 'npc', order: 0 }],
      actorAssets: { hero: { file: 'res://hero.png', size: [12, 24], anchor: [6, 24] } },
      heightStep: 16, heights: ['00000000', '00000000', '00000000', `000${level}0000`, '00000000', '00000000', '00000000', '00000000'],
      stairs: [], heightFaces: temporary ? '' : 'faces'
    }))
    writeFileSync(join(game, 'room.tscn'), ['[gd_scene load_steps=2 format=3]',
      '[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]',
      '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', 'outside_floor = false', ...preview].join('\n') + '\n')
    const file = join(game, 'capture.png')
    const output = await promisify(execFile)(godot, ['--path', game, '--audio-driver', 'Dummy', '--resolution', '256x128',
      '--script', 'res://room-capture.gd', '--', 'res://room.tscn', file], { timeout: 30_000 })
    expect(output.stderr).not.toMatch(/(?:SCRIPT )?ERROR:/)
    log.push(output.stderr)
    return PNG.sync.read(readFileSync(file))
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
}

const at = (image: PNG, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]

test('a raised cell draws its lifted floor and side faces, and a hero standing on it is drawn one step up', async () => {

  // Cell (3, 3): ground diamond centre (128, 56); its top is lifted 16px to centre (128, 40).
  const image = await captureRaised([3, 3], ['silhouettes = false'])
  expect(at(image, 128, 30)).toEqual(HERO) // the hero's body, 16px above where it would stand on flat ground
  expect(at(image, 128, 44)).toEqual(GROUND) // the lifted floor right below its feet
  expect(at(image, 120, 54)).toEqual(FACE) // the south side face
  expect(at(image, 60, 100)).toEqual(GROUND) // flat floor elsewhere
})

test('the raised cell hides the feet of a hero behind it and shows a silhouette there; a hero in front stays in front', async () => {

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

for (const box of [true, false]) test(`a ${box ? 'box wall' : 'temporary solid'} side hides only a hero behind the platform`, async () => {
  const log: string[] = []
  const options = { box, temporary: !box, log }
  const behind = await captureRaised([3, 2], ['silhouettes = false'], options)
  const front = await captureRaised([3, 4], ['silhouettes = false'], options)
  const color = box ? FACE : [38, 38, 38, 255]
  expect(at(behind, 140, 46)).toEqual(color)
  expect(at(behind, 128, 50)).toEqual(color) // right face begins beyond the bright middle column
  expect(at(behind, 112, 46)).toEqual(color) // outermost column, next to the transparent gutter
  expect(at(behind, 140, 36)).toEqual(HERO)
  expect(at(front, 116, 50)).toEqual(HERO)
  expect(log.join('')).not.toMatch(/Missing or incompatible height faces/)
})

test('a 3-step cliff still leaves a hero right in front of it in front, as the 1-step cell does (review P2-1)', async () => {

  // The same pixels as the 1-step test: the hero at (3, 4) over the south face, and the face over a hero behind at (3, 2).
  const front = await captureRaised([3, 4], ['silhouettes = false'], { level: 3 })
  expect(at(front, 116, 50)).toEqual(HERO)
  const behind = await captureRaised([3, 2], ['silhouettes = false'], { level: 3 })
  expect(at(behind, 140, 46)).toEqual(FACE)
})

test('a side-face wall set without its front corner piece is named in a warning (review P3-10)', async () => {

  const log: string[] = []
  await captureRaised([3, 3], ['silhouettes = false'], { masks: [68, 17, 20, 64, 1], log })
  expect(log.join('\n')).toMatch(/faces.*65/)
})

for (const source of ['explicit', 'legacy', 'game'] as const) test(`the loader gives the shared height fixture's expected values (${source} palette)`, async () => {

  const fixture = join(app, 'tests/fixtures/height-room')
  const expected = JSON.parse(readFileSync(join(fixture, 'expected.json'), 'utf8'))
  const game = mkdtempSync(join(tmpdir(), 'wb-height-fixture-'))
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Height fixture"\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/height-fixture.gd'), join(game, 'height-fixture.gd'))
    cpSync(join(fixture, 'expected.json'), join(game, 'expected.json'))
    mkdirSync(join(game, 'palettes'))
    writeFileSync(join(game, 'palettes/game.gpl'), 'GIMP Palette\n16 24 32 ink\n90 100 110 stone\n')
    for (const [folder, file] of [['room32', 'map.json'], ['room18', 'map-18.json']]) {
      mkdirSync(join(game, folder))
      const map = JSON.parse(readFileSync(join(fixture, file), 'utf8'))
      if (folder === 'room18' && source !== 'explicit') delete map.heightFaceColors
      if (folder === 'room18') {
        if (source === 'game') delete map.shadowPalette
        else map.shadowPalette = source === 'legacy' ? ['#e7cf9a', 'invalid', '#203040'] : ['#201812', '#a0937c']
      }
      writeFileSync(join(game, folder, 'map.json'), JSON.stringify(map))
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
    // The raised actor sorts just in front of its supporting tile. Only the sort key moves.
    const raised = expected.actors32.raised_actor
    expect(got.actors32.raised_actor.sortY).toBeGreaterThan(raised.sortY)
    expect(got.actors32.raised_actor.sortY).toBeLessThan(raised.sortY + 1 / 32)
    expect(got.actors32).toEqual({ ...expected.actors32, raised_actor: { ...raised, sortY: got.actors32.raised_actor.sortY } })
    expect(got.actorCalls).toEqual([true, true])
    const { heightFaceColors } = JSON.parse(readFileSync(join(fixture, 'map-18.json'), 'utf8'))
    const colors = source === 'explicit' ? heightFaceColors : source === 'legacy' ? ['#203040', '#e7cf9a'] : ['#101820', '#5a646e']
    expect(got.heightFaceColors).toEqual(expect.arrayContaining(colors))
    expect(got.drawingOrder32).toEqual(expected.drawingOrder32)
    expect(got.treads18).toEqual(expected.treads18)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

test('an actor that moves itself in its own _process gets its lift in the same frame (height close review P3-2)', async () => {

  const fixture = join(app, 'tests/fixtures/height-room')
  const game = mkdtempSync(join(tmpdir(), 'wb-height-late-'))
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Height late actor"\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/height-late-actor.gd'), join(game, 'height-late-actor.gd'))
    mkdirSync(join(game, 'room'))
    const map = JSON.parse(readFileSync(join(fixture, 'map.json'), 'utf8'))
    cpSync(join(fixture, 'map.json'), join(game, 'room/map.json'))
    writeFileSync(join(game, 'room/map-ground.png'), png(map.ground.size[0], map.ground.size[1], GROUND))
    const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://height-late-actor.gd', '--',
      'res://room'], { timeout: 30_000 })
    expect(stderr).not.toMatch(/SCRIPT ERROR/)
    const got = JSON.parse(stdout.split('RESULT ')[1])
    expect(got.opened).toBe(true)
    // The walker climbs the west stair (9, 5) from the ground (10, 5), so its lift changes along the way.
    const frames: { lift: number; height: number }[] = got.frames.slice(1)
    expect(new Set(frames.map(({ height }) => height)).size).toBeGreaterThan(1)
    for (const frame of frames) {
      expect(frame.lift + frame.height, JSON.stringify(frame)).toBe(0)
    }
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

for (const flat of [false, true]) {
  test(`an actor the game frees (an enemy that dies) leaves the loader without script errors or stale entries${flat ? ', in a flat room' : ''} (W7-B0)`, async () => {

    const fixture = join(app, 'tests/fixtures/height-room')
    const game = mkdtempSync(join(tmpdir(), 'wb-actor-freed-'))
    try {
      writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Actor freed"\n')
      cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
      cpSync(join(app, 'tests/fixtures/actor-freed.gd'), join(game, 'actor-freed.gd'))
      mkdirSync(join(game, 'room'))
      const map = JSON.parse(readFileSync(join(fixture, 'map.json'), 'utf8'))
      if (flat) {
        // The same room as version 2: no heights, so no height step tidies the actor lists either (astra P3-4).
        for (const key of ['heightStep', 'heights', 'stairs', 'heightFaces']) delete map[key]
        map.version = 2
      }
      writeFileSync(join(game, 'room/map.json'), JSON.stringify(map))
      writeFileSync(join(game, 'room/map-ground.png'), png(map.ground.size[0], map.ground.size[1], GROUND))
      const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://actor-freed.gd', '--',
        'res://room', ...(flat ? ['flat'] : [])], { timeout: 30_000 })
      expect(stderr).not.toMatch(/SCRIPT ERROR|Freed Object|previously freed|Cannot convert argument/)
      expect(JSON.parse(stdout.split('RESULT ')[1])).toEqual({ opened: true, ghosts: 0, lifted: 0, actors: 0 })
    } finally {
      rmSync(game, { recursive: true, force: true })
    }
  })
}

test('the loader lifts a picture with nodes of its own: the game\'s offset and position stay as set, and leaving the room puts it back (W7-B1 review)', async () => {

  const fixture = join(app, 'tests/fixtures/height-room')
  const game = mkdtempSync(join(tmpdir(), 'wb-actor-offset-'))
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Actor offset"\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/actor-offset.gd'), join(game, 'actor-offset.gd'))
    mkdirSync(join(game, 'room'))
    const map = JSON.parse(readFileSync(join(fixture, 'map.json'), 'utf8'))
    cpSync(join(fixture, 'map.json'), join(game, 'room/map.json'))
    writeFileSync(join(game, 'room/map-ground.png'), png(map.ground.size[0], map.ground.size[1], GROUND))
    const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://actor-offset.gd', '--',
      'res://room'], { timeout: 30_000 })
    expect(stderr).not.toMatch(/SCRIPT ERROR/)
    const got = JSON.parse(stdout.split('RESULT ')[1])
    expect(got.opened).toBe(true)
    // Cell (7, 5) is one step (16px) up: the feet are drawn 16px up and the picture sorts 8px down.
    const [first, motion, nudged, ground] = got.rows
    expect(first).toEqual([-10 - 16, 8, [0, 0], [0, -10]])
    expect(motion).toEqual([-20 - 16, 8, [0, 0], [0, -20]])
    expect(nudged).toEqual([-20 - 16, 8, [2, 0], [0, -20]])
    expect(ground).toEqual([-34, 0, [2, 0], [0, -34]])
    expect(got.backParent).toBe(true)
    expect(got.back).toEqual([[2, 0], [0, -34]])
    expect(got.loaderNodes).toBe(1)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

test('next_step walks an actor up and down the raised floor by a stair, never through a closed cell edge (W7-B5)', async () => {

  const fixture = join(app, 'tests/fixtures/height-room')
  const game = mkdtempSync(join(tmpdir(), 'wb-next-step-'))
  try {
    writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Next step"\n')
    cpSync(join(app, '../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
    cpSync(join(app, 'tests/fixtures/next-step.gd'), join(game, 'next-step.gd'))
    mkdirSync(join(game, 'room'))
    const map = JSON.parse(readFileSync(join(fixture, 'map.json'), 'utf8'))
    cpSync(join(fixture, 'map.json'), join(game, 'room/map.json'))
    writeFileSync(join(game, 'room/map-ground.png'), png(map.ground.size[0], map.ground.size[1], GROUND))
    const { stdout, stderr } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://next-step.gd', '--',
      'res://room'], { timeout: 30_000 })
    expect(stderr).not.toMatch(/SCRIPT ERROR/)
    const got = JSON.parse(stdout.split('RESULT ')[1])
    expect(got.opened).toBe(true)
    const stairs = map.stairs.map(({ cell }: { cell: number[] }) => cell.join())
    for (const way of [got.up, got.down]) {
      expect(way.reached).toBe(true)
      expect(way.open).toBe(true)
      expect(way.cells.some((cell: number[]) => stairs.includes(cell.join())), JSON.stringify(way.cells)).toBe(true)
    }
    expect(got.lone).toEqual({ next: true, open: false })
    expect(got.first).toBe(true)
    expect(got.searches).toBe(1)
    expect(got.corner.reached).toBe(true)
    expect(got.corner.open).toBe(true)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

test('a room the loader cannot open says why in Korean: a missing ground picture, or one Godot has not imported (W7-B012 close P3-1)', async () => {

  const game = makeRoom({})
  try {
    // Imported once: a .import file and its .ctex under .godot/imported.
    await promisify(execFile)(godot, ['--headless', '--editor', '--path', game, '--import'], { timeout: 60_000 })
    const imported = join(game, '.godot/imported')
    // The .ctex is gone (the game ran before Godot imported the new picture): the loader reads the PNG itself.
    for (const name of readdirSync(imported)) if (name.startsWith('map-ground.png')) rmSync(join(imported, name))
    const notImported = await check(game, { heights: [], moves: [], segments: [] })
    expect(notImported.opened).toBe(true)
    // No picture at all: the room is refused and problems says what to do.
    rmSync(join(game, 'room/map-ground.png'))
    rmSync(join(game, 'room/map-ground.png.import'), { force: true })
    writeFileSync(join(game, 'problems.gd'), [
      'extends SceneTree',
      'func _initialize() -> void:',
      '\tvar room = load("res://addons/workbench_play/map.gd").new()',
      '\troot.add_child(room)',
      '\tprint("RESULT " + JSON.stringify({"opened": room.open("res://room"), "problems": room.problems}))',
      '\tquit()',
    ].join('\n'))
    const { stdout } = await promisify(execFile)(godot, ['--headless', '--path', game, '--script', 'res://problems.gd'], { timeout: 30_000 })
    const got = JSON.parse(stdout.split('RESULT ')[1])
    expect(got.opened).toBe(false)
    expect(got.problems.join('\n')).toContain('바닥 그림')
    expect(got.problems.join('\n')).toContain('가져오기')
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})
