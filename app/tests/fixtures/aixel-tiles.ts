import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { writeMapOutput } from '../../src/shared/maker/map'
import { MATERIAL_EDGES } from '../../src/shared/maker/material'
import { tileEntries, type TilesetSettings } from '../../src/shared/maker/tileset'
import wallRules from '../../src/shared/maker/wallRules.json'
import { fixturePng } from './png'

export const TILE_LIBRARY = 'tile-library'
export const TILE_ASSETS = {
  material: { id: 'b322698c-9fe6-4fd5-b827-a51fa335366e', name: '돌바닥' },
  tileset: { id: '71a2269b-fe69-463f-9785-336921d973fd', name: '강가 타일셋' },
  wall: { id: '1f77db09-4fcd-465b-8da5-9363b2b190ff', name: '돌담 세트' }
}
export const TILE_MATERIALS = {
  upper: { source: 'asset', assetId: TILE_ASSETS.material.id, name: '돌바닥' },
  lower: { source: 'words', description: '물' }
} as const
type Kind = keyof typeof TILE_ASSETS
export const tileJson = (value: unknown) => Buffer.from(JSON.stringify(value))

export function tileImage(width: number, height: number, hue = 0) {
  return fixturePng(width, height, data => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const edge = Math.floor(x / 16) % 8
        const phase = x * 7 + Math.floor(y / 4) * 89
        const ground = x % 16 < 8 + ((edge + y) % 5)
        const palette = ground ? [95, 138, 79] : [46, 100, 138]
        data.set([...palette.map(channel => channel + (phase % 31) + hue), 255], (y * width + x) * 4)
      }
    }
  })
}

export function materialFiles() {
  const tileSize = 16, variants = 3
  const seams = Array.from({ length: variants }, () => MATERIAL_EDGES.map(edge => ({
    edge, difference: 0, inside: 0, threshold: 1, score: 0, ok: true, severity: 'pass'
  })))
  return { 'material.json': tileJson({ version: 1, tileSize, repeat: 'both', variants, seams }), 'tiles.png': tileImage(tileSize * variants, tileSize) }
}

export function tilesetFiles({ variantCount = 0, view = 'top-down', layout = 47 }: {
  variantCount?: number; view?: TilesetSettings['view']; layout?: TilesetSettings['layout']
} = {}): Record<string, Buffer> {
  const settings: TilesetSettings = { tileSize: 16, view, layout,
    upper: { source: 'words', description: '돌바닥' }, lower: { source: 'words', description: '물' } }
  const height = view === 'quarter' ? 8 : 16
  const variants = { file: 'variants.png', upper: 1, lower: variantCount - 1,
    weights: { upper: [1, 1], lower: Array.from({ length: variantCount }, () => 1) } }
  const json = { version: 1, tileSize: 16, view, layout, tileWidth: 16, tileHeight: height, columns: 8,
    tiles: tileEntries(settings), mismatches: [], pairs: layout === 47 ? 392 : 128, lower: layout === 47 ? 'lower.png' : null, godot: {},
    ...(variantCount ? { variants } : {}) }
  return {
    'tileset.json': tileJson(json), 'tiles.png': tileImage(128, Math.ceil(layout / 8) * height), 'lower.png': tileImage(16, height, 15),
    ...(variantCount ? { 'variants.png': tileImage(16 * variantCount, height, 30) } : {})
  }
}

/** Stacks cut k under cut k − 1. Cut 0 is the still picture itself, later cuts shift the hue. */
export function motionStrip(still: Buffer, cuts: number, hue = 40) {
  const first = PNG.sync.read(still)
  const strip = new PNG({ width: first.width, height: first.height * cuts })
  first.data.copy(strip.data, 0)
  for (let k = 1; k < cuts; k++) {
    PNG.sync.read(tileImage(first.width, first.height, hue + k * 3)).data.copy(strip.data, k * first.data.length)
  }
  return PNG.sync.write(strip)
}

/** M41 contract 5: a tileset bundle with water cuts beside the first-cut pictures. */
export function motionTilesetFiles({ cuts = 4, variantCount = 0, view = 'top-down' as TilesetSettings['view'], layout = 47 as TilesetSettings['layout'], hue = 40 } = {}) {
  const files = tilesetFiles({ variantCount, view, layout })
  const json = JSON.parse(files['tileset.json'].toString('utf8'))
  const motion = { version: 1, side: 'lower', cuts, durations: Array.from({ length: cuts }, () => 1600 / cuts),
    files: { tiles: 'motion/tiles.png', lower: 'motion/lower.png', ...(variantCount ? { variants: 'motion/variants.png' } : {}) } }
  return {
    ...files, 'tileset.json': tileJson({ ...json, motion }),
    'motion/tiles.png': motionStrip(files['tiles.png'], cuts, hue), 'motion/lower.png': motionStrip(files['lower.png'], cuts, hue),
    ...(variantCount ? { 'motion/variants.png': motionStrip(files['variants.png'], cuts, hue) } : {})
  } as Record<string, Buffer>
}

export function tilesetRoom(asset: string, tileSize = 16) {
  return writeMapOutput({
    version: 1, size: [8, 8], tileSize, view: 'top-down',
    terrain: Array.from({ length: 8 }, () => Array<string>(8).fill('stone')),
    terrains: [{ id: 'stone', name: '돌', color: '#5f8a4f' }, { id: 'water', name: '물', color: '#2e648a' }],
    props: [], missingTilesets: [], junctions: 0, preview: { size: [8 * tileSize, 8 * tileSize], origin: [0, 0] }
  }, {}, [{ name: asset, upper: 'stone', lower: 'water' }])
}

export function wallFiles(hue = 0) {
  const pieces = wallRules.pieces.slice(0, 6).map(([role, mask], index) => ({ role, mask, index, atlas: [index, 0] }))
  const json = { version: 1, view: 'quarter', tileSize: 16, tileWidth: 16, tileHeight: 8, columns: 6,
    high: { file: 'walls.png', height: 32 }, low: { file: 'walls-low.png', height: 8 }, pieces, fallback: wallRules.fallback }
  return { 'wall.json': tileJson(json), 'walls.png': tileImage(96, 40, hue), 'walls-low.png': tileImage(96, 16, hue) }
}

export function publishTileBundle(library: string, kind: Kind, exportVersion: number, outputs: Record<string, Buffer>,
  extra: Record<string, unknown> = {}) {
  const asset = TILE_ASSETS[kind]
  const folder = join(library, 'exports', asset.id)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const files = { 'asset.json': tileJson({ version: 1, kind, palette: { file: null, colors: ['#5f8a4f', '#2e648a'] } }), ...outputs }
  for (const [name, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), bytes)
  }
  writeFileSync(join(folder, 'export.json'), tileJson({
    version: 2, libraryId: TILE_LIBRARY, assetId: asset.id, exportVersion, kind, name: asset.name, profile: null, motions: {},
    exportedAt: '2026-12-08T09:00:00.000Z', rig: { body: null, weaponPart: false, hasPartRig: false },
    ...(kind === 'tileset' ? { materials: TILE_MATERIALS } : {}),
    files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, createHash('sha256').update(bytes).digest('hex')])), ...extra
  }))
  return folder
}
