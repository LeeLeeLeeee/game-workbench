import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseSpec, type TilesetSpecFile } from '../../src/shared/maker/files'
import type { CameraView } from '../../src/shared/maker/kinds'
import { newSpec, replaceTileset, sendProblems, setCriteria } from '../../src/shared/maker/spec'
import { diamondPixel, islandSize, isTilesetFix, isTilesetSettings, maskAt, normalizeBlob, readTilesetOutput, tileDimensions, tileEntries, tilePosition, tilesetCanvas, tilesetConnectionLabel, tilesetMasks, tilesetReference, tilesetScale, tilesetSizeProblem, type TilesetOutput, type TilesetSettings } from '../../src/shared/maker/tileset'

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'grass_dirt'
const SETTINGS: TilesetSettings = { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: 'soft green grass' }, lower: { source: 'words', description: 'warm brown dirt' } }
function spec(settings = SETTINGS): TilesetSpecFile {
  const result = newSpec(CHAR, { kind: 'tileset', tileset: settings }, NOW, [])
  if (!result.ok) throw new Error('tileset spec')
  return { ...result.value, criteria: { ...result.value.criteria, description: 'Grass on dirt', palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null } }
}
const output = (settings = SETTINGS): TilesetOutput => ({ version: 1, layout: settings.layout, view: settings.view, tileSize: settings.tileSize, tileWidth: tileDimensions(settings)[0], tileHeight: tileDimensions(settings)[1], columns: 8, tiles: tileEntries(settings), pairs: 128, mismatches: [] })

describe('tileset masks, atlas order and reference island', () => {
  it('uses all four corner masks and exactly 47 gated neighbour masks in numeric order', () => {
    expect(tilesetMasks(16)).toEqual(Array.from({ length: 16 }, (_, i) => i))
    const all = [...new Set(Array.from({ length: 256 }, (_, i) => normalizeBlob(i)))].sort((a, b) => a - b)
    expect(all).toHaveLength(47)
    expect(tilesetMasks(47)).toEqual(all)
    expect(normalizeBlob(2 | 8 | 32 | 128)).toBe(0)
    expect(normalizeBlob(1 | 2 | 4)).toBe(7)
    expect(normalizeBlob(255)).toBe(255)
    expect(maskAt(16, 0, 0, ['10', '01'])).toBe(5)
    expect(tilesetConnectionLabel(16, 5)).toBe('왼쪽 위, 오른쪽 아래 귀퉁이가 땅')
    expect(tilesetConnectionLabel(47, 5)).toBe('위, 오른쪽에 땅')
    expect(tilesetConnectionLabel(47, 0)).toBe('이웃에 땅 없음')
    expect(tilesetConnectionLabel(47, null)).toBe('아래 재질(빈 곳)')
    expect(maskAt(47, 1, 1, ['010', '111', '010'])).toBe(85)
    expect(maskAt(47, 0, 0, ['010', '111', '010'])).toBeNull()
  })

  it('describes quarter-view corners and neighbours in screen directions', () => {
    expect(tilesetConnectionLabel(16, 5, 'quarter')).toBe('위, 아래 귀퉁이가 땅')
    expect(tilesetConnectionLabel(16, 10, 'quarter')).toBe('오른쪽, 왼쪽 귀퉁이가 땅')
    expect(tilesetConnectionLabel(47, 255, 'quarter')).toBe('오른쪽 위, 오른쪽, 오른쪽 아래, 아래, 왼쪽 아래, 왼쪽, 왼쪽 위, 위에 땅')
  })

  it.each([16, 47] as const)('covers every %i mask once in the atlas, with real source cells', (layout) => {
    const settings = { ...SETTINGS, layout }
    const entries = tileEntries(settings)
    expect(entries).toHaveLength(layout)
    expect(new Set(entries.map((e) => e.source.join())).size).toBe(layout)
    entries.forEach((e, i) => {
      expect(e).toMatchObject({ index: i, atlas: [i % 8, Math.floor(i / 8)] })
      expect(maskAt(layout, ...e.source)).toBe(e.bitmask)
    })
  })

  it.each<[16 | 47, CameraView, number]>([[16, 'side', 8], [47, 'top-down', 16], [16, 'quarter', 16], [47, 'quarter', 32]])('shares %i/%s/%ipx geometry and mask lookup with Python', (layout, view, tileSize) => {
    const settings = { ...SETTINGS, layout, view, tileSize }
    const python = spawnSync('python3', ['-c', 'import json,sys,tileset_geometry as t; s=json.load(sys.stdin); print(json.dumps([t.canvas(s), t.tile_size(s), t.entries(s), [t.position(s,x,y) for x,y in [(0,0),(3,4),(12,12)]]]))'], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(settings), encoding: 'utf8' })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toEqual([tilesetCanvas(settings), tileDimensions(settings), tileEntries(settings), [[0, 0], [3, 4], [12, 12]].map(([x, y]) => tilePosition(settings, x, y))])
    const ref = tilesetReference(settings)
    expect([ref.width, ref.height]).toEqual(tilesetCanvas(settings))
    expect(new Set(ref.pixels.map((p) => `${p.x},${p.y}`)).size).toBe(ref.pixels.length)
    expect(ref.pixels.every((p) => p.x >= 0 && p.y >= 0 && p.x < ref.width && p.y < ref.height)).toBe(true)
    expect(new Set(ref.pixels.map((p) => p.tone))).toEqual(new Set(['weapon', 'flesh_near', 'bone_near']))
    if (view !== 'quarter') expect(ref.pixels).toHaveLength(ref.width * ref.height)
    else expect(ref.pixels.length).toBeLessThan(ref.width * ref.height)
    expect(tilesetScale(settings)).toBeGreaterThanOrEqual(1)
  })

  it('clips diamond corners and keeps the derived grid and game snapshot', () => {
    expect(diamondPixel(0, 0, 16, 8)).toBe(false)
    expect(diamondPixel(7, 3, 16, 8)).toBe(true)
    const s = spec({ ...SETTINGS, view: 'quarter' })
    expect(islandSize(16)).toEqual([13, 13])
    expect(parseSpec(s)).toEqual({ ok: true, value: s })
    expect(s).not.toHaveProperty('skeleton')
    expect(replaceTileset(s, { ...SETTINGS, tileSize: 32, layout: 47 })).toMatchObject({ ok: true, value: { tileset: { tileSize: 16, view: 'quarter', layout: 47, variantPatch: true }, criteria: { grid: { cols: 304, rows: 112 } } } })
    expect(setCriteria(s, { ...s.criteria, grid: { cols: 16, rows: 16 } }).ok).toBe(false)
    expect(setCriteria(s, { ...s.criteria, outline: 'darkest' }).ok).toBe(false)
  })

  it.each<unknown>([null, {}, { ...SETTINGS, layout: 15 }, { ...SETTINGS, layout: true }, { ...SETTINGS, tileSize: 7 }, { ...SETTINGS, view: null }, { ...SETTINGS, upper: { source: 'asset', name: '../bad' } }, { ...SETTINGS, lower: { source: 'words', description: 'x'.repeat(201) } }])('rejects invalid settings in both languages: %j', (settings) => {
    expect(isTilesetSettings(settings)).toBe(false)
    expect(parseSpec({ ...spec(), tileset: settings }).ok).toBe(false)
    const python = spawnSync('python3', ['-c', 'import json,sys,tileset_geometry as t; print(json.dumps(t.valid_settings(json.load(sys.stdin))))'], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(settings), encoding: 'utf8' })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toBe(false)
  })

  it.each([16, 47] as const)('reads old odd-quarter layout %i files but refuses new requests and setup changes', (layout) => {
    const settings: TilesetSettings = { ...SETTINGS, layout, view: 'quarter', tileSize: 15 }
    const old = { ...spec(), tileset: settings }
    expect(isTilesetSettings(settings)).toBe(false)
    expect(isTilesetSettings({ ...settings, view: 'side' })).toBe(true)
    expect(isTilesetSettings({ ...settings, tileSize: 16 })).toBe(true)
    expect(parseSpec(old)).toEqual({ ok: true, value: old })
    expect(sendProblems(old)).toContainEqual({ field: 'tileset', message: tilesetSizeProblem(settings) })
    expect(newSpec(CHAR, { kind: 'tileset', tileset: settings }, NOW, []).ok).toBe(false)
    expect(replaceTileset(old, SETTINGS).ok).toBe(false)
  })

  it('reads exact masks, atlas positions, source positions and finite mismatch records', () => {
    expect(readTilesetOutput(output(), SETTINGS)).toEqual(output())
    for (const value of [{ ...output(), tiles: output().tiles.slice().reverse() }, { ...output(), tileHeight: 8 }, { ...output(), pairs: NaN }, { ...output(), mismatches: [{ a: 16, b: 0, direction: 'right', pixels: 1 }] }, { ...output(), mismatches: [{ a: 0, b: 0, direction: 'diagonal', pixels: 1 }] }]) expect(readTilesetOutput(value, SETTINGS)).toBeNull()
    expect(isTilesetFix({ tiles: [0, 46] })).toBe(true)
    expect(isTilesetFix({ tiles: [-1, 46] })).toBe(true)
    for (const fix of [{ tiles: [] }, { tiles: [0, 0] }, { tiles: [-2] }, { tiles: [47] }, { tiles: [true] }, { tiles: [0], edges: [] }]) expect(isTilesetFix(fix)).toBe(false)
    expect(readTilesetOutput({ ...output(), harmonized: { changedPixels: 24 } }, SETTINGS)?.harmonized?.changedPixels).toBe(24)
    expect(readTilesetOutput({ ...output(), harmonized: { changedPixels: -1 } }, SETTINGS)).toBeNull()
  })
})

it('counts Korean and emoji material descriptions by Unicode code point in both languages', () => {
  const cases = ['돌'.repeat(199) + '🌲', '돌'.repeat(200), '돌'.repeat(200) + '🌲']
    .map((description) => ({ ...SETTINGS, upper: { source: 'words', description } }))
  const python = spawnSync('python3', ['-c', 'import json, sys; from tileset_geometry import valid_settings; print(json.dumps([valid_settings(v) for v in json.load(sys.stdin)]))'],
    { cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(cases), encoding: 'utf8' })
  expect(python.status, python.stderr).toBe(0)
  expect(JSON.parse(python.stdout)).toEqual([true, true, false])
  expect(cases.map((settings) => isTilesetSettings(settings))).toEqual([true, true, false])
})
