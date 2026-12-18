// Run with node godot/tests/box_walls.mjs [capture-directory] and the installed app dependencies.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const app = resolve(import.meta.dirname, '../../app')
const require = createRequire(join(app, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')))
const { PNG } = require('pngjs')
const godot = process.env.GODOT_BIN ?? (process.platform === 'darwin' ? '/Applications/Godot_mono.app/Contents/MacOS/Godot' : 'godot')
const captureDir = process.argv[2] && resolve(process.argv[2])
const project = mkdtempSync(join(tmpdir(), 'wb-box-walls-'))
const ground = [106, 102, 90, 255]
const groundCuts = [[128, 118, 96, 255], [86, 135, 160, 255], [150, 88, 94, 255], [92, 146, 108, 255]]
const actor = [249, 195, 76, 255]
const prop = [38, 180, 125, 255]
const pixel = (png, x, y) => [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x + 1) * 4)]

function write(file, bytes) {
  const path = join(project, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

const json = (file, data) => write(file, JSON.stringify(data))
const readJson = (file) => JSON.parse(readFileSync(join(project, file), 'utf8'))
const png = (file) => PNG.sync.read(readFileSync(join(project, file)))
const flat = (width, height, rgba) => {
  const image = new PNG({ width, height })
  image.data.fill(Buffer.from(rgba))
  return PNG.sync.write(image)
}

function writeRoom(name, { grid, ...map }, rows) {
  const size = map.size.map(cells => cells * map.tileSize)
  const pass = rows.map(row => row.replace(/ /g, '#').replace(/D/g, '.'))
  const groundInfo = { file: 'map-ground.png', size }
  write(`${name}/map-ground.png`, flat(...size, ground))
  json(`${name}/map.json`, { ...map, version: 2, view: 'top-down', pass, ground: groundInfo })
}

function writeActor() {
  const art = new PNG({ width: 24, height: 18 })
  const draw = (frame, x, y, width, height, rgba) => {
    for (let row = y; row < y + height; row++) {
      for (let col = x; col < x + width; col++) art.data.set(rgba, (row * art.width + frame * 12 + col) * 4)
    }
  }
  for (const frame of [0, 1]) {
    draw(frame, 3, 0, 6, 6, actor)
    draw(frame, 2, 6, 8, 8, [168, 54, 68, 255])
    draw(frame, 0, 8 + frame, 3, 4, [222, 165, 96, 255])
    draw(frame, 9, 9 - frame, 3, 4, [222, 165, 96, 255])
    draw(frame, 2 + frame, 14, 3, 4 - frame, [48, 36, 51, 255])
    draw(frame, 7 - frame, 14, 3, 3 + frame, [48, 36, 51, 255])
  }
  write('actor.png', PNG.sync.write(art))
}

function checkWallPixels(file, map, atlas, variants) {
  const image = png(file)
  const tile = map.tileSize
  const seen = new Set()
  for (const [y, row] of map.wallPieces.entries()) {
    for (const [x, piece] of row.entries()) {
      if (piece < 0) continue
      seen.add(piece)
      // Whole-cell comparison catches any flip, incorrect variant, crop or rise.
      for (let py = 0; py < tile; py++) for (let px = 0; px < tile; px++) {
        assert.deepEqual(pixel(image, x * tile + px, y * tile + py),
          pixel(atlas, piece * tile + px, ((x + y) % variants) * tile + py), `${file} wall at ${x},${y} pixel ${px},${py}`)
      }
    }
  }
  assert.equal(seen.size, 12, 'The cross covers every wall piece')
  assert.deepEqual(pixel(image, tile / 2, tile / 2), ground, 'A hidden wall leaves the floor visible')
}

function checkShadedFloor(file, map, shades, movingGround) {
  const image = png(file)
  const tile = map.tileSize
  const seenShades = new Set()
  for (const { at: [x, y], piece } of map.wallShades) {
    seenShades.add(piece)
    const base = x === 3 && y === 1 ? movingGround : ground
    for (let py = 0; py < tile; py++) for (let px = 0; px < tile; px++) {
      const rgba = pixel(image, x * tile + px, y * tile + py)
      const alpha = pixel(shades, piece * tile + px, py)[3]
      const expected = base.map((channel, i) => i === 3 ? channel : Math.round(channel * (255 - alpha) / 255))
      assert.ok(rgba.every((channel, i) => Math.abs(channel - expected[i]) <= 1), `${file} shade at ${x},${y} pixel ${px},${py}`)
    }
  }
  assert.equal(seenShades.size, 4, 'The cross covers every shade')
}

function checkDoors(map) {
  for (const [state, field] of [['closed', 'frame'], ['open', 'openFrame'], ['locked', 'lockedFrame']]) {
    const image = png(`doors-${state}.png`)
    for (const exit of map.exits) {
      const name = exit[field]
      const [x, y] = exit.cell.map(n => n * map.tileSize)
      const frame = png(`assets/${name}/${name}.png`)
      for (let py = 0; py < map.tileSize; py++) for (let px = 0; px < map.tileSize; px++) {
        const rgba = pixel(frame, px, py)
        assert.deepEqual(pixel(image, x + px, y + py), rgba[3] ? rgba : ground, `${name} pixel ${px},${py}`)
      }
    }
  }
}

function saveCaptures() {
  mkdirSync(captureDir, { recursive: true })
  for (const name of ['cross.png', 'cross-motion.png', 'doors-closed.png', 'doors-open.png', 'doors-locked.png', 'mixed.png']) {
    copyFileSync(join(project, name), join(captureDir, name))
  }
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '12', '-i', join(project, 'walk-%03d.png'),
    '-filter_complex', 'scale=iw*2:ih*2:flags=neighbor,split[a][b];[a]palettegen[p];[b][p]paletteuse',
    '-loop', '0', join(captureDir, 'walk.gif')], { timeout: 30_000 })
}

try {
  const vite = await createServer({
    root: app, configFile: false, cacheDir: join(project, 'vite'),
    server: { middlewareMode: true, hmr: false, watch: null }
  })
  const [box, top, { quietGodotEnv }] = await Promise.all([
    vite.ssrLoadModule('/tests/fixtures/box-wall.ts'),
    vite.ssrLoadModule('/tests/fixtures/top-wall.ts'),
    vite.ssrLoadModule('/src/main/infra/quietGodot.ts')
  ]).finally(() => vite.close())

  box.writeBoxWallFixture(project)
  top.writeTopWallFixture(project, 2)
  const cross = box.boxRoomFixture(box.BOX_CROSS_ROOM)
  cross.walls[0][0] = box.BOX_WALL_SET
  writeRoom('cross', cross, box.BOX_CROSS_ROOM)
  const crossMap = readJson('cross/map.json')
  crossMap.tilesets = [{ name: 'motion' }]
  crossMap.ground.motion = {
    version: 1, file: 'map-ground-motion.png', block: [32, 32],
    groups: [{ tileset: 'motion', durations: [200, 200, 200, 200], rows: [0, 1], places: [[64, 0, 0], [96, 32, 0]] }]
  }
  json('cross/map.json', crossMap)
  const motion = new PNG({ width: 128, height: 32 })
  for (let y = 0; y < motion.height; y++) {
    for (let x = 0; x < motion.width; x++) {
      motion.data.set(groundCuts[Math.floor(x / 32)], (y * motion.width + x) * 4)
    }
  }
  write('cross/map-ground-motion.png', PNG.sync.write(motion))

  const asset = `assets/${box.BOX_WALL_SET}`
  const smallCross = box.boxRoomFixture(box.BOX_CROSS_ROOM, 16)
  smallCross.walls[0][0] = box.BOX_WALL_SET
  for (const variants of [1, 2, 3]) {
    const files = box.boxWallSetFiles(smallCross.tileSize, variants)
    const meta = JSON.parse(files[`${asset}/wall.json`].toString())
    const label = `variants-${variants}`
    if (variants === 1) delete meta.shade
    json(`${label}/${asset}/wall.json`, meta)
    write(`${label}/${asset}/walls.png`, files[`${asset}/walls.png`])
    if (meta.shade) write(`${label}/${asset}/shade.png`, files[`${asset}/shade.png`])
    writeRoom(label, { ...smallCross, wallShades: meta.shade ? smallCross.wallShades : [] }, box.BOX_CROSS_ROOM)
  }
  const boxMeta = readJson(`${asset}/wall.json`)
  const boxAtlas = readFileSync(join(project, asset, 'walls.png'))
  for (const [label, override] of Object.entries({
    'wrong-v1-box': { version: 1 },
    'wrong-v2-box': { version: 2 },
    'wrong-v3-missing-shape': { shape: undefined },
    'wrong-v3-other-shape': { shape: 'front' }
  })) {
    json(`${label}/${asset}/wall.json`, { ...boxMeta, ...override })
    write(`${label}/${asset}/walls.png`, boxAtlas)
    writeRoom(label, cross, box.BOX_CROSS_ROOM)
  }

  const doors = box.boxRoomFixture(box.BOX_DOOR_ROOM)
  // The north door carries its closed frame's layer when the other states omit it.
  for (const name of [doors.exits[0].openFrame, doors.exits[0].lockedFrame]) {
    const path = `assets/${name}/prop.json`
    const meta = readJson(path)
    delete meta.exitLayer
    json(path, meta)
  }
  writeRoom('doors', doors, box.BOX_DOOR_ROOM)

  const mixed = box.boxRoomFixture(box.BOX_DOOR_ROOM)
  mixed.wallSets.push({ name: top.TOP_WALL_SET, height: 64, lowHeight: 64 })
  mixed.walls[1][2] = top.TOP_WALL_SET
  mixed.wallPieces[1][2] = 0
  mixed.exits[2].frame = top.topDoorName('side', 'closed')
  mixed.exits[2].frameFlip = true
  writeRoom('mixed', mixed, ['###D###', '#.#...#', 'D.....D', '#.....#', '###D###'])
  const mixedMap = readJson('mixed/map.json')
  mixedMap.wallShades = mixedMap.wallShades.filter(({ at: [x, y] }) => x !== 2 || y !== 1)
  mixedMap.props = [{ name: 'marker', x: 2, y: 3, offset: [0, 10] }]
  json('mixed/map.json', mixedMap)
  json('assets/marker/prop.json', { anchor: [10, 18], footprint: [1, 1] })
  write('assets/marker/marker.png', flat(20, 18, prop))
  writeActor()
  write('project.godot', '[application]\nconfig/name="W95 Box Walls"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
  copyFileSync(join(import.meta.dirname, '../addons/workbench_play/map.gd'), join(project, 'map.gd'))
  copyFileSync(join(import.meta.dirname, 'box_walls.gd'), join(project, 'test.gd'))

  const quiet = { ...process.env, QUIET_WINDOW: '1' }
  const run = (...args) => {
    const result = spawnSync(godot, ['--path', project, '--fixed-fps', '100', '--script', 'res://test.gd', ...args],
      { encoding: 'utf8', timeout: 30_000, env: { ...quiet, ...quietGodotEnv(quiet) } })
    const output = result.stdout + result.stderr
    assert.ifError(result.error)
    assert.equal(result.status, 0, output)
    assert.doesNotMatch(output, /(?:SCRIPT )?ERROR:/)
    assert.match(output, /BOX_WALLS_OK/)
  }
  run('--headless')
  run('--', 'capture', ...(captureDir ? ['walk'] : []))
  const shades = png(`${asset}/shade.png`)
  checkWallPixels('cross.png', cross, png(`${asset}/walls.png`), 4)
  checkShadedFloor('cross.png', cross, shades, groundCuts[0])
  checkShadedFloor('cross-motion.png', cross, shades, groundCuts[1])
  assert.deepEqual(pixel(png('cross/map-ground.png'), 97, 33), ground, 'The floor PNG stays unchanged')
  for (const variants of [1, 2, 3]) {
    checkWallPixels(`variants-${variants}.png`, smallCross, png(`variants-${variants}/${asset}/walls.png`), variants)
  }
  for (const { at: [x, y] } of smallCross.wallShades) {
    assert.deepEqual(pixel(png('variants-1.png'), x * smallCross.tileSize, y * smallCross.tileSize),
      ground, 'A set without shade leaves the floor visible')
  }
  checkDoors(doors)
  const image = png('mixed.png')
  assert.deepEqual(pixel(image, 80, 20), [95, 85, 110, 255], 'W93 wall rises over the box wall')
  assert.deepEqual(pixel(image, 111, 1), actor, 'Actor behind the flat north door still draws above it')
  assert.notDeepEqual(pixel(image, 207, 65), actor, 'The standing east door can cover the actor')
  assert.deepEqual(pixel(image, 80, 132), prop, 'A prop covers the southern box wall when it overlaps it')
  if (captureDir) saveCaptures()
  console.log('BOX_WALLS_OK (headless and rendered pixels)')
} finally {
  rmSync(project, { recursive: true, force: true })
}
