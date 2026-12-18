import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { readPlayAddon, supportsTopWall } from '../../src/main/gym/playAddon'
import { TOP_WALL_ROLES, type TopWallRole } from '../../src/shared/maker/topWalls'
import { topDoorFiles, topDoorName, TOP_DOOR_STATES, TOP_WALL_SET, writeTopWallFixture } from '../fixtures/top-wall'

const godot = process.env.GODOT_BIN ?? '/Applications/Godot_mono.app/Contents/MacOS/Godot'
const addon = join(__dirname, '../../../godot/addons/workbench_play')
const ground = [9, 20, 31, 255]
const player = [251, 61, 73, 255]
const dot = [240, 200, 60, 255]
const color = (path: string, x: number, y: number) => {
  const png = PNG.sync.read(readFileSync(path))
  const pixel = (y * png.width + x) * 4
  return [...png.data.subarray(pixel, pixel + 4)]
}

function testRoom(root: string): void {
  const write = (file: string, data: string | Buffer) => {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
  }
  const flatImage = (width: number, height: number, rgba: number[]) => {
    const png = new PNG({ width, height })
    png.data.fill(Buffer.from(rgba))
    return PNG.sync.write(png)
  }
  write('project.godot', '[application]\nconfig/name="W93 Walls"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
  write('actor.png', flatImage(44, 24, player))
  copyFileSync(join(addon, 'map.gd'), join(root, 'map.gd'))
  copyFileSync(join(__dirname, 'top-walls.gd'), join(root, 'test.gd'))
  const roles: (TopWallRole | null)[][] = [
    ['outer-top-left', 'top', null, 'top', 'outer-top-right'],
    ['left', null, null, null, 'right'],
    ['left', null, null, null, null],
    ['left', null, null, null, 'right'],
    ['outer-bottom-left', 'bottom', 'bottom', 'bottom', 'outer-bottom-right']
  ]
  const sideFrames = (name: (state: typeof TOP_DOOR_STATES[number]) => string) => ({
    id: 'side', cell: [4, 2], frame: name('closed'), openFrame: name('open'), lockedFrame: name('locked'), frameFlip: true
  })
  for (const height of [1, 2]) {
    const folder = join(root, 'h' + height)
    writeTopWallFixture(folder, height)
    // Each map uses the same asset names with a different wall height.
    write(`h${height}/map.json`, JSON.stringify({
      version: 2, view: 'top-down', size: [5, 5], tileSize: 32,
      ground: { file: 'map-ground.png', size: [160, 160] },
      walls: roles.map((row, y) => row.map((role, x) => role || (x === 2 && y === 2) ? TOP_WALL_SET : null)),
      wallPieces: roles.map(row => row.map(role => role ? TOP_WALL_ROLES.indexOf(role) : -1)),
      wallSets: [{ name: TOP_WALL_SET, height: 32 * height, lowHeight: 32 * height }],
      pass: ['##.##', '#...#', '#.#..', '#...#', '#####'],
      exits: [
        { id: 'north', cell: [2, 0], frame: topDoorName('up', 'closed'), openFrame: topDoorName('up', 'open'), framePosition: 'cell' },
        { ...sideFrames(state => topDoorName('side', state)), framePosition: 'cell' }
      ]
    }))
    write(`h${height}/map-ground.png`, flatImage(160, 160, ground))
  }
  const wall = { file: 'wall.png', height: 16 }
  write('assets/quarter-wall/wall.png', flatImage(32, 32, dot))
  write('assets/quarter-wall/wall.json', JSON.stringify({
    version: 1, tileWidth: 32, tileHeight: 16, high: wall, low: wall, pieces: [{ index: 0, atlas: [0, 0] }]
  }))
  const quarterDoorFiles = topDoorFiles()
  for (const state of TOP_DOOR_STATES) {
    const name = topDoorName('side', state)
    const path = `assets/${name}/${name}.png`
    write(path, quarterDoorFiles[path])
    write(`assets/${name}/prop.json`, JSON.stringify({ anchor: [11, 32], light: { at: [5, 16], color: '#fff', radius: 3 } }))
  }
  write('quarter/map.json', JSON.stringify({
    version: 2, view: 'quarter', size: [5, 5], tileSize: 32,
    ground: { file: 'map-ground.png', size: [160, 80] },
    walls: [[null, 'quarter-wall:low']], wallPieces: [[-1, 0]], wallSets: [{ name: 'quarter-wall', height: 16, lowHeight: 16 }],
    pass: ['.#...', '.....', '.....', '.....', '.....'], exits: [sideFrames(state => topDoorName('side', state))]
  }))
  write('quarter/map-ground.png', flatImage(160, 80, ground))
}

const layerColors = {
  closed: [255, 0, 0, 255], open: [0, 255, 0, 255], locked: [0, 0, 255, 255]
}

function addDoorLayers(project: string): void {
  for (const folder of ['h1/assets', 'h2/assets', 'assets']) {
    const height = folder === 'h2/assets' ? 64 : 32
    for (const state of TOP_DOOR_STATES) {
      const asset = join(project, folder, topDoorName('side', state))
      const frameCount = state === 'open' ? 2 : 1
      const width = 6 * frameCount
      const sheet = new PNG({ width, height: 6 })
      // Mark only the left edge of each frame so a shifted but unmirrored sprite also fails.
      for (let x = 0; x < width; x += 6) sheet.data.set(layerColors[state], x * 4)
      const layers = join(asset, 'layers')
      mkdirSync(layers)
      writeFileSync(join(layers, 'door.png'), PNG.sync.write(sheet))
      writeFileSync(join(layers, 'layers.json'), JSON.stringify({
        version: 1, canvas: { width: 32, height }, layers: [
          { id: 'door', file: 'layers/door.png', order: 0, x: 2, y: 8, cellWidth: 6, cellHeight: 6,
            blend: 'normal', frameCount, columns: frameCount, durations: Array<number>(frameCount).fill(90) }
        ]
      }))
      writeFileSync(join(asset, 'prop.json'), JSON.stringify({
        footprint: [1, 1], anchor: [11, height], layers: 1, light: { at: [5, 16], color: '#fff', radius: 3 }
      }))
    }
  }
}

function runGodot(project: string, headless: boolean, ...scriptArgs: string[]): void {
  const result = spawnSync(godot, [
    ...(headless ? ['--headless'] : []), '--path', project, '--script', 'res://test.gd', '--', ...scriptArgs
  ], { encoding: 'utf8', timeout: 20_000 })
  const output = result.stdout + result.stderr
  expect(result.status, output).toBe(0)
  expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
  expect(output).toContain('TOP_WALLS_OK')
}

function copyCaptures(project: string, ...folders: string[]): void {
  const captures = process.env.WB_TOP_WALL_CAPTURES
  if (!captures) return
  for (const label of ['h1', 'h2', 'quarter']) {
    const dest = join(captures, ...folders, label)
    mkdirSync(dest, { recursive: true })
    for (const state of TOP_DOOR_STATES) copyFileSync(join(project, label, state + '.png'), join(dest, state + '.png'))
  }
}

it('reports TOP_WALL_API support and flags an installed loader without the marker for update', () => {
  const project = mkdtempSync(join(tmpdir(), 'wb-top-wall-addon-'))
  try {
    const installed = join(project, 'addons/workbench_play')
    cpSync(addon, installed, { recursive: true })
    expect(readPlayAddon(project, addon)).toMatchObject({ installed: true, topWall: true, old: [] })
    const loader = join(installed, 'map.gd')
    const old = readFileSync(loader, 'utf8').replace(/^const TOP_WALL_API.*\n/m, '')
    writeFileSync(loader, old)
    expect(supportsTopWall(old)).toBe(false)
    expect(readPlayAddon(project, addon)).toMatchObject({ installed: true, topWall: false, old: ['map.gd'] })
  } finally {
    rmSync(project, { recursive: true, force: true })
  }
})

it.skipIf(!existsSync(godot))('blocks wall cells and draws both wall heights, mirrored frames and actors in Godot', () => {
  const project = mkdtempSync(join(tmpdir(), 'wb-top-walls-'))
  try {
    testRoom(project)
    runGodot(project, true)
    runGodot(project, false, 'capture')
    copyCaptures(project)
    for (const label of ['h1', 'h2']) {
      const shot = join(project, label, 'closed.png')
      expect(color(shot, 24, 112)).toEqual(dot)
      expect(color(shot, 135, 80)).toEqual(dot)
      for (const state of TOP_DOOR_STATES) {
        const frame = join(project, label, state + '.png')
        expect(color(frame, 130, 112)).toEqual([150, 150, 160, 255])
        expect(color(frame, 157, 112)).toEqual([20, 16, 28, 255])
      }
      expect(color(shot, 48, 24)).toEqual(label === 'h2' ? [95, 85, 110, 255] : [0, 0, 0, 0])
      expect(color(shot, 48, 56)).toEqual(player)
      expect(color(shot, 112, 153)).toEqual(player)
      expect(color(shot, 112, 165)).not.toEqual(player)
      expect(color(shot, 60, 40)).toEqual(player)
      expect(color(shot, 100, 40)).toEqual(player)
    }
    expect(color(join(project, 'quarter/closed.png'), 96, 38)).toEqual(dot)
  } finally {
    rmSync(project, { recursive: true, force: true })
  }
})

it.skipIf(!existsSync(godot))('mirrors the drawn layer and light of a door as its state changes', () => {
  const project = mkdtempSync(join(tmpdir(), 'wb-layered-doors-'))
  try {
    testRoom(project)
    addDoorLayers(project)
    runGodot(project, true, 'layers')
    runGodot(project, false, 'layers', 'capture')
    copyCaptures(project, 'layered')
    for (const { label, edge, y } of [
      { label: 'h1', edge: 152, y: 104 }, { label: 'h2', edge: 152, y: 72 }, { label: 'quarter', edge: 120, y: 64 }
    ]) {
      for (const state of TOP_DOOR_STATES) {
        const frame = join(project, label, state + '.png')
        expect(color(frame, edge, y), `${label} ${state}`).toEqual(layerColors[state])
        expect(color(frame, edge - 5, y)).not.toEqual(layerColors[state])
      }
    }
  } finally {
    rmSync(project, { recursive: true, force: true })
  }
})
