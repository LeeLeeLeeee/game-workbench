import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
