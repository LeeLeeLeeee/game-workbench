// Run with node godot/tests/quarter_box_walls.mjs [capture-directory] [art-directory] [actor.png].
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const app = resolve(import.meta.dirname, '../../app')
const require = createRequire(join(app, 'package.json'))
const { PNG } = require('pngjs')
const { createServer } = await import(pathToFileURL(require.resolve('vite')))
const { wall, cases, positions } = require(join(app, 'tests/fixtures/quarter-box-wall.json'))
const [captureDir, artDir, actorFile] = process.argv.slice(2).map(path => resolve(path))
const godot = process.env.GODOT_BIN ?? (process.platform === 'darwin' ? '/Applications/Godot_mono.app/Contents/MacOS/Godot' : 'godot')
const project = mkdtempSync(join(tmpdir(), 'wb-quarter-box-walls-'))
const set = 'stone_box'

function write(file, bytes) {
  const path = join(project, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

const json = (file, data) => write(file, JSON.stringify(data))
const point = (x, y, rows, t) => [(x - y + rows - 1) * t / 2, Math.round((x + y) * t / 4)]

function png(file, width, height, pixel) {
  const image = new PNG({ width, height })
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const rgba = pixel(x, y)
    if (rgba) image.data.set(rgba, (y * width + x) * 4)
  }
  write(file, PNG.sync.write(image))
}

function doorArt(t, folder) {
  const anchor = [t / 2, 1.5 * t + Math.round(t / 4)]
  for (const height of ['high', 'low']) for (const [state, colour] of [
    ['closed', [132, 75, 41, 255]], ['open', [92, 120, 132, 255]], ['locked', [168, 113, 55, 255]]
  ]) {
    const name = `door-${height}-${state}`
    const file = `${folder}/${name}/${name}`
    const top = height === 'high' ? Math.round(t / 3) : Math.round(1.25 * t)
    json(`${folder}/${name}/prop.json`, { anchor, footprint: [1, 1], exitFrame: true, exitWallHeight: height })
    png(`${file}.png`, t, 2 * t, (x, y) => {
      const slope = x < t / 2 ? x : t - x
      if (x <= 2 || x >= t - 2 || y < top + slope / 2 || y >= anchor[1] + slope / 2) return
      if (x < 6 || x >= t - 6 || y < top + slope / 2 + 3) return [109, 113, 131, 255]
      if (state !== 'open') return x % 4 === 0 ? [98, 58, 39, 255] : colour
    })
  }
}

function writeRoom({ name, rows }, { lowFrontWalls, table }) {
  const { tileSize: t, highHeight, lowHeight } = wall
  const size = [rows[0].length, rows.length]
  const pixels = [(size[0] + size[1]) * t / 2, (size[0] + size[1]) * t / 4]
  const art = new PNG({ width: pixels[0], height: pixels[1] })
  const walls = []
  const wallPieces = []
  const wallShades = []
  const exits = []
  for (const [y, row] of rows.entries()) {
    walls.push([])
    wallPieces.push([])
    for (const [x, cell] of [...row].entries()) {
      const code = table[y].slice(x * 2, x * 2 + 2)
      walls[y].push(cell === '#' ? set : null)
      wallPieces[y].push(cell === '#' ? Number.parseInt(code[0], 16) : -1)
      if (code[0] === 's') wallShades.push({ at: [x, y], set, piece: Number(code[1]) })
      if (cell === 'D') {
        const height = lowFrontWalls && (x === size[0] - 1 || y === size[1] - 1) ? 'low' : 'high'
        exits.push({ id: `gate-${x}-${y}`, cell: [x, y], frame: `door-${height}-closed`,
          openFrame: `door-${height}-open`, lockedFrame: `door-${height}-locked`, frameFlip: true })
      }
      if (cell === ' ') continue
      const [left, top] = point(x, y, size[1], t)
      for (let py = 0; py < t / 2; py++) for (let px = 0; px < t; px++) {
        if (Math.abs(px + 0.5 - t / 2) + 2 * Math.abs(py + 0.5 - t / 4) > t / 2) continue
        const rgb = 100 + (x * 7 + y * 3) % 13 - (px + py) % 3
        art.data.set([rgb, rgb + 6, rgb + 9, 255], 4 * ((top + py) * art.width + left + px))
      }
    }
  }
  const folder = `${name.toLowerCase()}-${lowFrontWalls ? 'low' : 'high'}`
  const player = folder === 'rect-low' ? {
    actors: [{ asset: 'walker', tag: 'player', at: [(7 + size[1]) * t / 2, 8 * t / 4], scale: 1, order: 0 }],
    actorAssets: { walker: { file: 'res://actor.png', size: [32, 40], anchor: [16, 39] } }
  } : {}
  write(`${folder}/map-ground.png`, PNG.sync.write(art))
  json(`${folder}/map.json`, {
    version: 2, view: 'quarter', size, tileSize: t, pass: rows.map(row => row.replace(/ /g, '#').replace(/D/g, '.')),
    ground: { file: 'map-ground.png', size: pixels }, assetRoot: 'res://assets',
    walls, wallPieces, wallShades, exits, lowFrontWalls, wallSets: [{ name: set, shape: 'box', height: highHeight, lowHeight }],
    ...player
  })
  return { folder, table }
}

try {
  cpSync(join(import.meta.dirname, '../addons/workbench_play'), join(project, 'addons/workbench_play'), { recursive: true })
  copyFileSync(join(import.meta.dirname, 'quarter_box_walls.gd'), join(project, 'test.gd'))
  write('project.godot', '[application]\nconfig/name="W96 Quarter Box Walls"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\ntextures/default_filters/use_nearest_mipmap_filter=false\ntextures/canvas_textures/default_texture_filter=0\nenvironment/defaults/default_clear_color=Color(0.071, 0.083, 0.11, 1)\n')
  const asset = `assets/${set}`
  json(`${asset}/wall.json`, wall)
  if (artDir) {
    copyFileSync(join(artDir, 'walls.png'), join(project, asset, 'walls.png'))
    copyFileSync(join(artDir, 'shade.png'), join(project, asset, 'shade.png'))
  } else {
    png(`${asset}/walls.png`, 384, 512, (x, y) => {
      const localY = y % 64
      const localX = x % 32
      const edge = Math.floor(Math.abs(localX + 0.5 - 16) / 2)
      if (localY >= edge + (y >= 256 ? 44 : 0) && localY < 64 - edge) {
        return [80 + Math.floor(x / 32) * 10, 75 + Math.floor(y / 64) * 10, 112 + localX % 9, 255]
      }
    })
    png(`${asset}/shade.png`, 128, 16, (x, y) => y > 4 && y < 12 && x % 32 >= 8 && x % 32 < 24
      ? [18, 22, 27, 120 + 20 * Math.floor(x / 32)] : undefined)
  }
  doorArt(32, 'assets')
  if (actorFile) copyFileSync(actorFile, join(project, 'actor.png'))
  else png('actor.png', 32, 40, (x, y) => x >= 10 && x < 22 && y >= 4 && y < 40
    ? y < 15 ? [255, 208, 145, 255] : [123, 198, 174, 255] : undefined)

  for (const t of new Set(positions.map(p => p.tileSize))) {
    const folder = `assets-${t}`
    json(`${folder}/${set}/wall.json`, { ...wall, tileSize: t, variants: { count: 1, pick: 'cell-sum' } })
    png(`${folder}/${set}/walls.png`, 12 * t, 4 * t, () => [140, 70, 90, 255])
    png(`${folder}/${set}/shade.png`, 4 * t, t / 2, () => [28, 29, 30, 120])
    png(`ground-${t}.png`, 3 * t, Math.ceil(3 * t / 2), () => [105, 107, 110, 255])
    doorArt(t, folder)
  }
  const review = 'review-assets'
  json(`${review}/${set}/wall.json`, { ...wall, variants: { count: 1, pick: 'cell-sum' } })
  png(`${review}/${set}/walls.png`, 384, 128, () => [121, 67, 84, 255])
  png(`${review}/${set}/shade.png`, 128, 16, () => [16, 128, 44, 128])
  png('review-ground.png', 160, 80, () => [96, 112, 128, 255])
  png('review-actor.png', 24, 36, () => [180, 180, 180, 255])
  json(`${review}/fore_prop/prop.json`, { anchor: [20, 24], footprint: [1, 1] })
  png(`${review}/fore_prop/fore_prop.png`, 14, 10, () => [16, 198, 62, 255])
  json(`${review}/lamp_prop/prop.json`, { anchor: [20, 24], footprint: [1, 1], light: { at: [5, 3], radius: 8, color: '#ffffff' } })
  png(`${review}/lamp_prop/lamp_prop.png`, 14, 10, () => [16, 198, 62, 255])
  json(`${review}/long_prop/prop.json`, { anchor: [32, 24], footprint: [3, 1] })
  png(`${review}/long_prop/long_prop.png`, 64, 24, () => [16, 198, 62, 255])
  json(`${review}/cliff/wall.json`, { low: { height: 16, file: 'low.png' }, pieces: [{ mask: 65, atlas: [0, 0] }] })
  png(`${review}/cliff/low.png`, 32, 32, () => [70, 73, 89, 255])
  // Leave room to pan at both zoom levels.
  const cameraSize = 128
  const cameraPixels = [cameraSize * 32, cameraSize * 16]
  png('camera-map/map-ground.png', ...cameraPixels, () => [70, 74, 81, 255])
  const blank = Array(cameraSize).fill(null)
  const pieces = Array(cameraSize).fill(-1)
  json('camera-map/map.json', {
    version: 2, view: 'quarter', size: [cameraSize, cameraSize], tileSize: 32,
    pass: Array(cameraSize).fill('.'.repeat(cameraSize)), ground: { file: 'map-ground.png', size: cameraPixels },
    assetRoot: 'res://assets', walls: [['stone_box', ...blank.slice(1)], ...Array(cameraSize - 1).fill(blank)],
    wallPieces: [[0, ...pieces.slice(1)], ...Array(cameraSize - 1).fill(pieces)], wallSets: [{ name: set }],
    actors: [{ asset: 'walker', tag: 'player', at: [1700, 1000], order: 0, scale: 1 }],
    actorAssets: { walker: { file: 'res://actor.png', size: [32, 40], anchor: [16, 39] } }
  })
  const rooms = cases.slice(0, 3).flatMap(room => room.picks.filter(pick => pick.r === 0).map(pick => writeRoom(room, pick)))
  json('cases.json', { rooms, positions })
  const vite = await createServer({ root: app, configFile: false, cacheDir: join(project, 'vite'),
    server: { middlewareMode: true, hmr: false, watch: null } })
  const { roomFrame, roomPreview } = await vite.ssrLoadModule('/src/shared/maker/room.ts')
  const { stitchGround } = await vite.ssrLoadModule('/src/shared/maker/roomStitch.ts')
  const { quietGodotEnv } = await vite.ssrLoadModule('/src/main/infra/quietGodot.ts').finally(() => vite.close())
  const quiet = { ...process.env, QUIET_WINDOW: '1' }
  for (const args of [['--headless'], ['--', 'capture', ...(captureDir ? ['walk'] : [])]]) {
    const result = spawnSync(godot, ['--path', project, '--fixed-fps', '100', '--script', 'res://test.gd', ...args],
      { encoding: 'utf8', timeout: 60_000, env: { ...quiet, ...quietGodotEnv(quiet) } })
    const output = result.stdout + result.stderr
    assert.ifError(result.error)
    assert.equal(result.status, 0, output)
    assert.doesNotMatch(output, /(?:SCRIPT )?ERROR:/)
    assert.match(output, /QUARTER_BOX_WALLS_OK/)
    console.log(output.trim())
  }
  const map = JSON.parse(readFileSync(join(project, 'wide-guide.json'), 'utf8'))
  const [width, height] = map.ground.size
  map.exits = []
  map.terrains = []
  map.terrain = map.pass.map(row => [...row])
  const ground = { width, height, data: new Uint8Array(width * height * 4).fill(255) }
  const guided = stitchGround(ground, map, { enabled: true, color: '#00ffff', width: 12 })
  const frame = roomFrame(guided, map, [], {})
  const { image, geometry } = roomPreview(frame.ground, frame.sprites)
  const game = PNG.sync.read(readFileSync(join(project, 'wide-guide.png')))
  const cyan = (data, i) => data[i] === 0 && data[i + 1] === 255 && data[i + 2] === 255
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    const j = (y - 32 + geometry.origin[1]) * image.width + x + geometry.origin[0]
    assert.equal(cyan(game.data, (y * game.width + x) * 4), cyan(image.data, j * 4), `Raised guide at ${x},${y}`)
  }
  if (captureDir) {
    mkdirSync(captureDir, { recursive: true })
    for (const name of [...rooms.map(room => room.folder), 'rect-closed', 'cross-occlusion', 'cross-silhouette']) {
      copyFileSync(join(project, `${name}.png`), join(captureDir, `${name}.png`))
    }
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '12', '-i', join(project, 'walk-%03d.png'),
      '-filter_complex', 'scale=iw*2:ih*2:flags=neighbor,split[a][b];[a]palettegen[p];[b][p]paletteuse',
      '-loop', '0', join(captureDir, 'walk.gif')], { timeout: 30_000 })
  }
} finally {
  rmSync(project, { recursive: true, force: true })
}
