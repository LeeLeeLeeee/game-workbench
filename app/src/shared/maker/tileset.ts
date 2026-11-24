// One rule table is read by the renderer, request reference and Python assembler.
import rules from './tilesetRules.json'
import { CAMERA_VIEW_IDS, hasOddQuarterTileSize, validTileSize, type CameraView } from './kinds'
import type { Point } from './projection'
import type { ReferenceFigure } from './stickFigure'

export type TilesetLayout = 16 | 47
/**
 * 경계 타일 수, said the same on 새 에셋 and 타일셋 구성 (2026-11-22): 16 matches a tile's 4 corners (maskAt's corners;
 * the island is a tile smaller, drawn on a layer shifted half a tile), 47 its 8 neighbours (for Godot's per-cell terrain).
 */
export const TILESET_LAYOUT_NOTES: Readonly<Record<TilesetLayout, string>> = {
  16: '귀퉁이 4점으로 맞추고 반 칸 옮긴 레이어로 그림',
  47: '이웃 8칸으로 맞추고 Godot에서 칸마다 칠함'
}
export type TilesetMaterial = { source: 'words'; description: string } | { source: 'asset'; name: string }
export interface TilesetSettings { tileSize: number; view: CameraView; layout: TilesetLayout; upper: TilesetMaterial; lower: TilesetMaterial }
export interface FinishedMaterial { name: string; tileSize: number; colors: string[]; image: string }
export interface TilesetFix { tiles: number[] }
export interface TileEntry { index: number; bitmask: number; atlas: Point; source: Point }
export interface NeighbourMismatch { a: number; b: number; direction: 'right' | 'bottom'; pixels: number }
export interface TilesetOutput { version: 1; layout: TilesetLayout; tileSize: number; view: CameraView; tileWidth: number; tileHeight: number; columns: number; tiles: TileEntry[]; mismatches: NeighbourMismatch[]; pairs: number; harmonized?: { changedPixels: number } }

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const material = (v: unknown): v is TilesetMaterial => object(v) && (v.source === 'words' ? typeof v.description === 'string' && v.description.length <= 200 : v.source === 'asset' && typeof v.name === 'string' && /^[a-z][a-z0-9_]{1,31}$/.test(v.name))
export const tilesetSizeProblem = (settings: Pick<TilesetSettings, 'tileSize' | 'view'>): string | null => hasOddQuarterTileSize(settings.view, settings.tileSize) ? '쿼터뷰는 반 칸씩 맞물려 짝수 크기가 필요합니다. 게임 시점 옆의 한 칸 크기를 짝수로 바꿔 주세요.' : null
export const isTilesetSettings = (v: unknown, allowLegacySize = false): v is TilesetSettings => object(v) && validTileSize(v.tileSize) && CAMERA_VIEW_IDS.some((view) => view === v.view) && (allowLegacySize || !hasOddQuarterTileSize(v.view, v.tileSize)) && (v.layout === 16 || v.layout === 47) && material(v.upper) && material(v.lower)
export const isTilesetFix = (v: unknown): v is TilesetFix => object(v) && Object.keys(v).length === 1 && Array.isArray(v.tiles) && v.tiles.length > 0 && v.tiles.length <= 48 && v.tiles.every((n) => Number.isInteger(n) && n >= -1 && n < 47) && new Set(v.tiles).size === v.tiles.length
export const tilesetMaterialProblem = ({ upper, lower }: TilesetSettings): string | null => (upper.source === 'asset' && lower.source === 'asset' && upper.name === lower.name) || (upper.source === 'words' && lower.source === 'words' && upper.description.trim() !== '' && upper.description.trim() === lower.description.trim()) ? '위와 아래에 서로 다른 재질을 고르거나 설명하세요.' : null
export const tilesetMaterialsReady = (settings: TilesetSettings): boolean => [settings.upper, settings.lower].every((m) => m.source === 'asset' || m.description.trim() !== '') && tilesetMaterialProblem(settings) === null
export const tilesetMasks = (layout: TilesetLayout): readonly number[] => rules.layouts[layout]
export const ISLAND = rules.island

export function normalizeBlob(mask: number): number {
  let result = mask & 255
  for (const diagonal of rules.diagonals) {
    if (diagonal.sides.some((side) => !(result & side))) result &= ~diagonal.bit
  }
  return result
}

export function maskAt(layout: TilesetLayout, x: number, y: number, rows: readonly string[] = ISLAND): number | null {
  const filled = (xx: number, yy: number): boolean => rows[yy]?.[xx] === '1'
  if (layout === 47 && !filled(x, y)) return null
  const bits = layout === 16 ? rules.corners : rules.neighbors
  const mask = bits.reduce((value, bit) => value | (filled(x + bit.dx, y + bit.dy) ? bit.bit : 0), 0)
  return layout === 47 ? normalizeBlob(mask) : mask
}

export const islandSize = (layout: TilesetLayout): Point => [ISLAND[0].length - (layout === 16 ? 1 : 0), ISLAND.length - (layout === 16 ? 1 : 0)]
export const tileDimensions = (settings: TilesetSettings): Point => [settings.tileSize, settings.view === 'quarter' ? Math.ceil(settings.tileSize / 2) : settings.tileSize]
export function tilesetCanvas(settings: TilesetSettings): Point {
  const [cols, rows] = islandSize(settings.layout)
  const [w, h] = tileDimensions(settings)
  return settings.view === 'quarter' ? [Math.ceil((cols + rows) * w / 2), Math.ceil((cols + rows) * h / 2)] : [cols * w, rows * h]
}
export const tilesetScale = (settings: TilesetSettings): number => Math.max(1, Math.min(16, Math.floor(Math.sqrt(1_572_864 / tilesetCanvas(settings).reduce((a, b) => a * b, 1)))))
export function tilePosition(settings: TilesetSettings, x: number, y: number): Point {
  const [, rows] = islandSize(settings.layout)
  const [w, h] = tileDimensions(settings)
  return settings.view === 'quarter' ? [Math.round((x - y + rows - 1) * w / 2), Math.round((x + y) * h / 2)] : [x * w, y * h]
}
export const diamondPixel = (x: number, y: number, w: number, h: number): boolean => Math.abs((x + 0.5) * 2 / w - 1) + Math.abs((y + 0.5) * 2 / h - 1) <= 1

export function tileEntries(settings: TilesetSettings): TileEntry[] {
  const [cols, rows] = islandSize(settings.layout)
  return tilesetMasks(settings.layout).map((bitmask, index) => {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (maskAt(settings.layout, x, y) === bitmask) return { index, bitmask, atlas: [index % 8, Math.floor(index / 8)], source: [x, y] }
      }
    }
    throw new Error('참조 섬에 필요한 경계가 없습니다.')
  })
}

/** A neutral upper/lower island guide. Grid lines are guides only, never part of generated art. */
export function tilesetReference(settings: TilesetSettings): ReferenceFigure {
  const [width, height] = tilesetCanvas(settings)
  const [w, h] = tileDimensions(settings)
  const [cols, rows] = islandSize(settings.layout)
  const pixels = new Map<number, ReferenceFigure['pixels'][number]>()
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const mask = maskAt(settings.layout, gx, gy)
      const [px, py] = tilePosition(settings, gx, gy)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (settings.view === 'quarter' && !diamondPixel(x, y, w, h)) continue
          const u = settings.view === 'quarter' ? (x + 0.5) / w + (y + 0.5) / h - 0.5 : (x + 0.5) / w
          const v = settings.view === 'quarter' ? (y + 0.5) / h - (x + 0.5) / w + 0.5 : (y + 0.5) / h
          const dx = u < 0.25 ? -1 : u > 0.75 ? 1 : 0
          const dy = v < 0.25 ? -1 : v > 0.75 ? 1 : 0
          const upper = settings.layout === 16
            ? ((mask! & 1 ? (1 - u) * (1 - v) : 0) + (mask! & 2 ? u * (1 - v) : 0) + (mask! & 4 ? u * v : 0) + (mask! & 8 ? (1 - u) * v : 0)) >= 0.5
            : mask !== null && (dx === 0 && dy === 0 || rules.neighbors.some((bit) => bit.dx === dx && bit.dy === dy && (mask & bit.bit)))
          const grid = settings.view === 'quarter' ? Math.min(u, v, 1 - u, 1 - v) <= 0.5 / h : x === 0 || y === 0
          const tone = grid ? 'bone_near' : upper ? 'weapon' : 'flesh_near'
          pixels.set((py + y) * width + px + x, { x: px + x, y: py + y, tone })
        }
      }
    }
  }
  return { width, height, pixels: [...pixels.values()].sort((a, b) => a.y - b.y || a.x - b.x) }
}

export function readTilesetOutput(v: unknown, settings: TilesetSettings): TilesetOutput | null {
  if (!object(v) || v.version !== 1 || v.layout !== settings.layout || v.tileSize !== settings.tileSize || v.view !== settings.view || v.columns !== 8) return null
  const [w, h] = tileDimensions(settings)
  if (v.tileWidth !== w || v.tileHeight !== h || !Number.isInteger(v.pairs) || Number(v.pairs) < 0 || !Array.isArray(v.tiles) || !Array.isArray(v.mismatches)) return null
  const point = (p: unknown): p is Point => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n) && n >= 0)
  const expected = tileEntries(settings)
  if (v.tiles.length !== expected.length || !v.tiles.every((t: unknown, i) => object(t) && t.index === i && t.bitmask === expected[i].bitmask && point(t.atlas) && point(t.source) && t.atlas.join() === expected[i].atlas.join() && t.source.join() === expected[i].source.join())) return null
  if (!v.mismatches.every((m: unknown) => object(m) && Number.isInteger(m.a) && Number(m.a) >= -1 && Number(m.a) < settings.layout && Number.isInteger(m.b) && Number(m.b) >= -1 && Number(m.b) < settings.layout && (m.direction === 'right' || m.direction === 'bottom') && Number.isInteger(m.pixels) && Number(m.pixels) > 0)) return null
  if (v.harmonized !== undefined && (!object(v.harmonized) || !Number.isInteger(v.harmonized.changedPixels) || Number(v.harmonized.changedPixels) < 0)) return null
  return v as unknown as TilesetOutput // All output fields consumed by the renderer are checked above.
}
