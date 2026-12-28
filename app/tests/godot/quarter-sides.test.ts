import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { unprojectHeight } from '../../src/shared/maker/heightGeometry'
import type { MapV3 } from '../../src/shared/maker/map'
import { roomFrame, roomPreview, roomSprites, roomWallSprites, type RoomSnapshot } from '../../src/shared/maker/room'
import { renderRoomGround, type RoomImage } from '../../src/shared/maker/roomGround'
import { curvedQuarterTiles, input, picture, quarterRoom } from '../fixtures/quarter-sides'
import { stepEdge } from '../fixtures/step-edge'
import composition from '../fixtures/quarter-sides/composition.json'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

function rgba(rows: string[], width = rows[0].length, height = rows.length, left = 0) {
  const png = new PNG({ width, height })
  for (const [y, row] of rows.entries()) {
    for (const [x, pixel] of Array.from(row).entries()) {
      png.data.set(composition.palette[pixel as keyof typeof composition.palette], (y * width + left + x) * 4)
    }
  }
  return png
}

const cases = [{ label: 'thin', thickness: 2, bands: [4], expected: composition.thin },
  { label: 'thick', thickness: 6, color: '#805040', bands: [2, 4], expected: composition.thick }]

// The 24×30 fixture starts at map y = -12. Its rows specify pixels by the geometry and colors of this scene.
function expectComposition(image: RoomImage, label: string, expected: string[], top = 0) {
  const fixture = rgba(expected, 24, 30, 8)
  expect(image.width, label).toBe(fixture.width)
  expect(top + image.height, label).toBeLessThanOrEqual(fixture.height)
  expect(top, label).toBeGreaterThanOrEqual(0)
  const stride = fixture.width * 4
  const transparent = Buffer.alloc(stride)
  for (let y = 0; y < fixture.height; y++) {
    const row = y - top
    const pixels = row >= 0 && row < image.height ? Buffer.from(image.data.subarray(row * stride, (row + 1) * stride)) : transparent
    expect(pixels, label + ' y=' + (y - 12)).toEqual(fixture.data.subarray(y * stride, (y + 1) * stride))
  }
}

function roomMap(thickness: number, color?: string): MapV3 {
  const { size, tileSize, view, terrain, terrains, quarterSides } = input
  return {
    version: 3, size, tileSize, view, terrain, terrains, heights: ['200', '000', '000'], heightStep: 4, heightFaces: 'stone', stairs: [],
    walls: [[null, null, null], [null, null, null], [null, null, 'stone']],
    wallPieces: [[-1, -1, -1], [-1, -1, -1], [-1, -1, 0]], wallSets: [{ name: 'stone', height: 4, lowHeight: 4 }],
    pass: ['...', '.#.', '..#'],
    props: [], preview: { size: [24, 12], origin: [0, 0] }, missingTilesets: [], junctions: 0, tilesets: [],
    exits: [], actors: [], feet: {}, passEdits: [], seed: 1,
    ground: { file: 'map-ground.png', size: [24, 12 + thickness], floor: { thickness, styles: { rock: { ...quarterSides, color } } } }
  }
}

it('composites the editor pixels for transparent raised floors and walls at the same depth as an actor', () => {
  const wall = rgba(composition.wall)
  const walls = { stone: { height: 4, lowHeight: 4, masks: { 65: 0 }, fallback: 0, high: { 0: wall }, low: { 0: wall } } }
  const actors: RoomSnapshot['actors'] = {
    actor: { image: rgba(composition.actor), anchor: [2, 4], file: '', visibleBounds: null },
    raised: { image: rgba(composition.raisedActor), anchor: [0, 4], file: '', visibleBounds: null }
  }
  for (const { label, thickness, color, expected } of cases) {
    const map = roomMap(thickness, color)
    map.actors = [
      { asset: 'actor', at: [12, 10], scale: 1, tag: '', order: 0 },
      { asset: 'raised', at: [12, 2], scale: 1, tag: '', order: 1 }
    ]
    const { width, height, data } = rgba(composition.ground, ...map.ground.size, 8)
    const ground: RoomImage = { width, height, data: new Uint8Array(data), floor: map.ground.floor }
    const sprites = roomSprites(map, {}, actors, undefined, roomWallSprites(map, walls, ground.floor))
    const frame = roomFrame(ground, map, sprites, walls)
    const preview = roomPreview(frame.ground, frame.sprites)
    expect(sprites.filter(({ index, kind }) => kind === 'wall' || (kind === 'actor' && index === 0))
      .map(({ sortY }) => sortY)).toEqual([10, 10])
    expect(preview.geometry.origin[0]).toBe(0)
    expectComposition(preview.image, label, expected, 12 - preview.geometry.origin[1])
  }
})

function stepPreviews(root: string) {
  const wall = new PNG({ width: 32, height: 24 })
  for (let i = 0; i < wall.data.length; i += 4) wall.data.set([255, 0, 255, 255], i)
  const art = { file: 'wall.png', height: 8 }
  mkdirSync(join(root, 'assets/edge'))
  writeFileSync(join(root, 'assets/edge/wall.png'), PNG.sync.write(wall))
  writeFileSync(join(root, 'assets/edge/wall.json'), JSON.stringify({
    tileWidth: 32, tileHeight: 16, high: art, low: art, pieces: [{ index: 0, mask: 65, atlas: [0, 0] }]
  }))
  const walls = { edge: { height: 8, lowHeight: 8, masks: { 65: 0 }, fallback: 0, high: { 0: wall }, low: { 0: wall } } }
  return ['along', 'cross', 'lip', 'mixed', 'soil', 'tint'].map(label => {
    const { settings, map, sets } = stepEdge(label === 'cross' ? 3 : 5)
    const smooth = label === 'soil' || label === 'tint'
    if (smooth) {
      delete settings.floorThickness
      map.heightFaces = ''
      for (const set of sets) delete set.quarterSides
    }
    if (label === 'mixed') delete sets[0].quarterSides
    if (label === 'lip') for (const set of sets) set.quarterSides = { left: 70, right: 45, drop: 1 }
    const { image } = renderRoomGround(settings, map, sets)
    map.ground = { file: 'map-ground.png', size: [image.width, image.height], floor: image.floor }
    if (smooth) {
      image.display = map.ground.display = 'smooth'
      image.smoothCliff = map.ground.smoothCliff = { left: 86, right: 66, drop: 1, ...(label === 'soil' && { color: '#d5ad6f' }) }
    }
    mkdirSync(join(root, label))
    writeFileSync(join(root, label, 'map.json'), JSON.stringify(map))
    const ground = new PNG({ width: image.width, height: image.height })
    ground.data.set(image.data)
    writeFileSync(join(root, label, map.ground.file), PNG.sync.write(ground))
    const frame = roomFrame(image, map, [], walls)
    const { image: preview, geometry } = roomPreview(frame.ground, frame.sprites)
    expect(geometry).toEqual({ size: [256, smooth ? 128 : 136], origin: [0, 0] })
    const pixel = (x: number, y: number) => Array.from(preview.data.slice((y * preview.width + x) * 4, (y * preview.width + x + 1) * 4))
    if (smooth) {
      expect(pixel(111, 53)).toEqual([183, 149, 95, 255])
      expect(pixel(176, 53)).toEqual(label === 'soil' ? [141, 114, 73, 255] : [69, 102, 57, 255])
      return { label, preview }
    }
    if (label === 'mixed') {
      expect(pixel(111, 53)).toEqual([255, 0, 255, 255])
      expect(pixel(176, 53)).toEqual([47, 70, 39, 255])
      return { label, preview }
    }
    // The curved hole has two shaded sides and an empty column between them.
    expect(pixel(119, 92)).toEqual(label === 'cross' ? [73, 109, 61, 255] : [149, 121, 78, 255])
    expect(pixel(125, 92)).toEqual([0, 0, 0, 0])
    expect(pixel(138, 92)).toEqual([47, 70, 39, 255])
    // North and west stairs have opposite lit faces. Count the lip from each tread.
    expect(preview.data.some((r, i, data) => i % 4 === 0 && r === 255 && data[i + 2] === 255)).toBe(false)
    if (label !== 'cross') {
      for (const y of [52, 58, 64, 70]) {
        expect(pixel(111, y)).toEqual(label === 'lip' ? [213, 173, 111, 255] : [149, 121, 78, 255])
        expect(pixel(111, y + 1)).toEqual([149, 121, 78, 255])
        expect(pixel(176, y)).toEqual(label === 'lip' ? [104, 155, 87, 255] : [47, 70, 39, 255])
        expect(pixel(176, y + 1)).toEqual([47, 70, 39, 255])
      }
      expect(pixel(126, 63)).toEqual([96, 78, 50, 255])
      expect(pixel(161, 63)).toEqual([73, 109, 61, 255])
      let cliff = 0, landing = 0
      for (let y = 0; y < preview.height; y++) for (let x = 0; x < preview.width; x++) {
        if (preview.data[(y * preview.width + x) * 4] !== 104) continue
        const [u, v] = unprojectHeight(map, [x + 0.5, y + 0.5 + map.heightStep])
        if (u < 4 || u >= 5 || v < 1 || v >= 4) continue
        if (v >= 2 && v < 3) landing++
        else cliff++
      }
      expect({ cliff, landing }).toEqual({ cliff: 0, landing: 19 })
    }
    return { label, preview }
  })
}

it('renders the baked curved floor and composites raised floors, walls and actors', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-quarter-sides-'))
  const png = (file: string, image: PNG) => writeFileSync(join(root, file), PNG.sync.write(image))
  try {
    writeFileSync(join(root, 'project.godot'), '[application]\nconfig/name="Quarter sides"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n')
    copyFileSync(join(__dirname, '../../../godot/addons/workbench_play/map.gd'), join(root, 'map.gd'))
    copyFileSync(join(__dirname, '../fixtures/quarter-sides.gd'), join(root, 'test.gd'))
    mkdirSync(join(root, 'assets/stone'), { recursive: true })
    png('assets/stone/wall.png', rgba(composition.wall))
    png('actor.png', rgba(composition.actor))
    png('raised-actor.png', rgba(composition.raisedActor))
    const art = { file: 'wall.png', height: 4 }
    writeFileSync(join(root, 'assets/stone/wall.json'), JSON.stringify({
      tileWidth: 8, tileHeight: 4, high: art, low: art, pieces: [{ index: 0, mask: 65, atlas: [0, 0] }]
    }))
    for (const { label, thickness, color } of cases) {
      mkdirSync(join(root, label))
      const map = roomMap(thickness, color)
      writeFileSync(join(root, label, 'map.json'), JSON.stringify(map))
      png(label + '/map-ground.png', rgba(composition.ground, ...map.ground.size, 8))
    }
    mkdirSync(join(root, 'curved'))
    const { settings, map, set } = quarterRoom()
    const curved = { ...map, walls: [], wallPieces: [], wallSets: [] }
    const { image } = renderRoomGround(settings, curved, [curvedQuarterTiles(set)])
    curved.ground = { file: 'map-ground.png', size: [image.width, image.height], floor: image.floor }
    writeFileSync(join(root, 'curved/map.json'), JSON.stringify(curved))
    const groundPng = new PNG({ width: image.width, height: image.height })
    groundPng.data.set(image.data)
    png('curved/map-ground.png', groundPng)
    const steps = stepPreviews(root)
    const result = spawnSync(godot, ['--path', root, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 20_000 })
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stderr).not.toContain('SCRIPT ERROR')
    for (const { label, preview } of steps) {
      const actual = PNG.sync.read(readFileSync(join(root, label, 'composition.png')))
      expect([actual.width, actual.height]).toEqual([preview.width, preview.height])
      const mismatch = actual.data.findIndex((byte, i) => byte !== preview.data[i])
      expect(mismatch, label + ' byte ' + mismatch).toBe(-1)
    }
    const line = result.stdout.split('\n').find(s => s.startsWith('QUARTER_SIDES:'))
    expect(line).toBeDefined()
    const output = JSON.parse(line!.slice('QUARTER_SIDES:'.length))
    const { width, height, data } = PNG.sync.read(readFileSync(join(root, 'curved/composition.png')))
    expect({ width, height, data: new Uint8Array(data) }).toEqual(picture('curved-expected'))
    for (const { label, bands, expected } of cases) {
      expect(output[label]).toEqual({ actor: 10, wall: 10, bands })
      const pic = PNG.sync.read(readFileSync(join(root, label, 'composition.png')))
      expect(pic.height, label).toBe(30)
      expectComposition(pic, label, expected)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
