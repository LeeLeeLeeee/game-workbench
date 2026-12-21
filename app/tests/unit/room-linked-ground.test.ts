import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { roomResources } from '../../src/main/maker/roomResources'
import type { MapSettings, MapV2 } from '../../src/shared/maker/map'
import { renderRoomGround } from '../../src/shared/maker/roomGround'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const map: Pick<MapV2, 'terrain' | 'terrains' | 'tilesets' | 'props'> = {
  terrain: [['stone', 'stone', 'grass'], ['air', 'stone', 'grass'], ['stone', 'grass', 'stone']],
  terrains: [
    { id: 'stone', name: '돌', color: '#444444', material: 'stone_texture' },
    { id: 'grass', name: '풀', color: '#338833' },
    { id: 'air', name: '공기', color: '#222222', draw: false }
  ],
  tilesets: [],
  props: []
}
const settings: MapSettings = { size: [3, 3], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' }
let game: string

beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-linked-ground-')) })
afterEach(() => rmSync(game, { recursive: true, force: true }))

function registerTexture(tileSize: number) {
  const dir = join(game, 'assets/characters/stone_texture')
  mkdirSync(dir, { recursive: true })
  const strip = new PNG({ width: tileSize * 2, height: tileSize })
  for (let y = 0; y < strip.height; y++) {
    for (let x = 0; x < strip.width; x++) {
      strip.data.set([x * 7, y * 9, 180, 255], (y * strip.width + x) * 4)
    }
  }
  writeFileSync(join(dir, 'tiles.png'), PNG.sync.write(strip))
  writeFileSync(join(dir, 'material.json'), JSON.stringify({ version: 1, tileSize, repeat: 'both', variants: 2 }))
}

function pythonGround(settings: MapSettings) {
  return execFileSync('python3', ['-c', [
    'import json, sys',
    'from pathlib import Path',
    'from map import registered_materials',
    'from map_geometry import render_ground',
    's, m = json.load(sys.stdin)',
    'try:',
    '    materials, _ = registered_materials(Path(sys.argv[1]), s, m["terrains"])',
    'except ValueError as error:',
    '    sys.exit(str(error))',
    'image, _, _ = render_ground(s, m["terrain"], m["terrains"], [], materials=materials)',
    'image.save(sys.stdout.buffer, format="PNG")'
  ].join('\n'), join(game, 'art/make/room')], {
    input: JSON.stringify([settings, map]), env: { ...process.env, PYTHONPATH: resolve('../tools/map') },
    timeout: 30_000, killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'pipe']
  })
}

it.each(['side', 'quarter'] as const)('renders the same linked terrain pixels in the editor and Python in %s view', (view) => {
  registerTexture(16)
  const layout = { ...settings, view }
  const { materials, warnings } = roomResources(game, layout, map, [])
  expect(warnings).toEqual([])
  const { image } = renderRoomGround(layout, map, [], undefined, materials)
  const python = PNG.sync.read(pythonGround(layout))
  expect([image.width, image.height]).toEqual([python.width, python.height])
  const mismatch = image.data.findIndex((byte, offset) => byte !== python.data[offset])
  expect(mismatch, 'first differing RGBA byte').toBe(-1)
  expect(image.data.some((byte, offset) => offset % 4 === 2 && byte === 180)).toBe(true)
})

it('rejects a registered texture made for a different tile size', () => {
  registerTexture(8)
  const { materials, warnings } = roomResources(game, settings, map, [])
  expect(materials).not.toHaveProperty('stone_texture')
  expect(warnings).toContain('stone_texture 재질 그림을 읽을 수 없습니다.')
  expect(() => pythonGround(settings)).toThrow('stone_texture: 등록 재질의 정보를 읽을 수 없습니다.')
})
