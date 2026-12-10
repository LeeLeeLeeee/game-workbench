// One rule table is read by the renderer, request reference and Python assembler.
import { ASSET_NAME, isRecord } from '../validators'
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
export const TILESET_MATERIAL_LABELS = { upper: '위 재질(땅)', lower: '아래 재질(빈 곳)' } as const
export const TILESET_SIDE_47_WARNING = '옆모습 게임에서는 47장 타일셋이 경계 검사를 통과하지 못해 확정할 수 없습니다.'

const TILESET_MATERIAL_DESCRIPTION_LIMIT = 200

export const tilesetMaterialDescriptionRemaining = (description: string): number => TILESET_MATERIAL_DESCRIPTION_LIMIT - [...description].length

export function limitTilesetMaterialDescription(description: string, caret: number): { value: string; caret: number; overflow: number } {
  const suffix = description.slice(caret)
  const prefix = [...description.slice(0, caret)]
  // The caret follows the inserted text. Keep the existing suffix before budgeting for the insertion.
  const available = Math.max(0, tilesetMaterialDescriptionRemaining(suffix))
  if (prefix.length <= available) return { value: description, caret, overflow: 0 }
  const accepted = prefix.slice(0, available).join('')
  return { value: accepted + suffix, caret: accepted.length, overflow: prefix.length - available }
}

export type TilesetMaterial = { source: 'words'; description: string } | { source: 'asset'; name: string }
export interface TilesetSettings { tileSize: number; view: CameraView; layout: TilesetLayout; upper: TilesetMaterial; lower: TilesetMaterial; variantPatch?: true }
export interface FinishedMaterial { name: string; displayName: string; tileSize: number; colors: string[]; image: string }
export interface TileTransform { tile: number; rotate: 0 | 90 | 180 | 270; flipX: boolean; flipY: boolean }
export interface TilesetFix { tiles: number[]; transforms?: [TileTransform]; atlasSha256?: string; lowerSha256?: string }
export interface TilesetInspection {
  atlas: string
  lower?: string
  atlasSha256: string
  lowerSha256?: string
  editable: boolean
  pairs: Record<NeighbourMismatch['direction'], [number, number][]>
  edges: Record<NeighbourMismatch['direction'], [number, number][]>
  mismatches: NeighbourMismatch[]
  masksOk: boolean
  maskFailures: { tile: number; spans: TileMaskSpan[] }[]
  maskProblem?: string
  maskTransforms?: Record<string, TileMaskSpan[]>
}
export type TileMaskSpan = [number, number, number]
export const TILESET_MASK_UNDECIDABLE = '위·아래 재질의 색을 구별할 수 없어 판정할 수 없습니다'
export interface TileEntry { index: number; bitmask: number; atlas: Point; source: Point }
export interface NeighbourMismatch { a: number; b: number; direction: 'right' | 'bottom'; pixels: number }
export type TilesetSide = 'upper' | 'lower'
export interface TilesetVariants {
  file: 'variants.png'
  upper: number
  lower: number
  weights: Record<TilesetSide, number[]>
}
export interface TilesetOutput { version: 1; layout: TilesetLayout; tileSize: number; view: CameraView; tileWidth: number; tileHeight: number; columns: number; tiles: TileEntry[]; mismatches: NeighbourMismatch[]; pairs: number; variants?: TilesetVariants; harmonized?: { changedPixels: number } }

/** M41: baked water cuts sent beside the first-cut pictures. Each file stacks cut k as the k-th band from the top. */
export const TILESET_MOTION_FILES = { tiles: 'motion/tiles.png', lower: 'motion/lower.png', variants: 'motion/variants.png' } as const
export const isTilesetMotionPath = (path: string): boolean => Object.values<string>(TILESET_MOTION_FILES).includes(path)
export interface TilesetMotion {
  version: 1
  side: TilesetSide
  cuts: 4 | 8 | 16
  durations: number[]
  files: { tiles: 'motion/tiles.png'; lower: 'motion/lower.png'; variants?: 'motion/variants.png' }
}
/** undefined = a still tileset, null = a motion field that breaks the M41 contract. */
export function readTilesetMotion(metadata: unknown): TilesetMotion | null | undefined {
  if (!isRecord(metadata) || !Object.hasOwn(metadata, 'motion')) return undefined
  const v = metadata.motion
  if (!isRecord(v) || Object.keys(v).some((key) => !['version', 'side', 'cuts', 'durations', 'files'].includes(key)) ||
      v.version !== 1 || (v.side !== 'upper' && v.side !== 'lower') || (v.cuts !== 4 && v.cuts !== 8 && v.cuts !== 16) ||
      !Array.isArray(v.durations) || v.durations.length !== v.cuts ||
      !v.durations.every((ms: unknown) => Number.isInteger(ms) && Number(ms) >= 20 && Number(ms) <= 10_000) || !isRecord(v.files)) return null
  const { files } = v
  const variants = Object.hasOwn(metadata, 'variants')
  if (Object.keys(files).length !== (variants ? 3 : 2) || files.tiles !== TILESET_MOTION_FILES.tiles || files.lower !== TILESET_MOTION_FILES.lower ||
      (variants ? files.variants !== TILESET_MOTION_FILES.variants : Object.hasOwn(files, 'variants'))) return null
  return v as unknown as TilesetMotion // Every field is checked above.
}

const material = (v: unknown): v is TilesetMaterial => isRecord(v) && (v.source === 'words' ? typeof v.description === 'string' && tilesetMaterialDescriptionRemaining(v.description) >= 0 : v.source === 'asset' && typeof v.name === 'string' && ASSET_NAME.test(v.name))
export const tilesetSizeProblem = (settings: Pick<TilesetSettings, 'tileSize' | 'view'>): string | null => hasOddQuarterTileSize(settings.view, settings.tileSize) ? '쿼터뷰는 반 칸씩 맞물려 짝수 크기가 필요합니다. 게임 시점 옆의 한 칸 크기를 짝수로 바꿔 주세요.' : null
export const isTilesetSettings = (v: unknown, allowLegacySize = false): v is TilesetSettings => isRecord(v) && validTileSize(v.tileSize) && CAMERA_VIEW_IDS.some((view) => view === v.view) && (allowLegacySize || !hasOddQuarterTileSize(v.view, v.tileSize)) && (v.layout === 16 || v.layout === 47) && (v.variantPatch === undefined || v.layout === 47 && v.variantPatch === true) && material(v.upper) && material(v.lower)
const isSha256 = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)

export function isTilesetFix(v: unknown, settings?: TilesetSettings): v is TilesetFix {
  if (!isRecord(v) || !Array.isArray(v.tiles) || v.tiles.length === 0 || v.tiles.length > 48 ||
      !v.tiles.every((n) => Number.isInteger(n) && n >= (settings?.layout === 16 ? 0 : -1) && n < (settings?.layout ?? 47)) ||
      new Set(v.tiles).size !== v.tiles.length) return false
  const keys = Object.keys(v).length
  if (keys === 1) return true
  if (!isSha256(v.atlasSha256) || keys !== (v.lowerSha256 === undefined ? 3 : 4) ||
      (v.lowerSha256 !== undefined && !isSha256(v.lowerSha256)) ||
      (settings !== undefined && (settings.layout === 47) !== (v.lowerSha256 !== undefined)) ||
      v.tiles.length !== 1 || !Array.isArray(v.transforms) || v.transforms.length !== 1) return false
  const t: unknown = v.transforms[0]
  return isRecord(t) && Object.keys(t).length === 4 && t.tile === v.tiles[0] &&
    (t.rotate === 0 || (settings?.view !== 'quarter' && (t.rotate === 90 || t.rotate === 180 || t.rotate === 270))) &&
    typeof t.flipX === 'boolean' && typeof t.flipY === 'boolean' && (t.rotate !== 0 || t.flipX || t.flipY)
}
export const tilesetMaterialProblem = ({ upper, lower }: TilesetSettings): string | null => (upper.source === 'asset' && lower.source === 'asset' && upper.name === lower.name) || (upper.source === 'words' && lower.source === 'words' && upper.description.trim() !== '' && upper.description.trim() === lower.description.trim()) ? '위와 아래에 서로 다른 재질을 고르거나 설명하세요.' : null
export const tilesetMaterialsReady = (settings: TilesetSettings): boolean => [settings.upper, settings.lower].every((m) => m.source === 'asset' || m.description.trim() !== '') && tilesetMaterialProblem(settings) === null
export const tilesetMasks = (layout: TilesetLayout): readonly number[] => rules.layouts[layout]
export const ISLAND = rules.island

const DIRECTION_LABELS: Readonly<Record<string, string>> = {
  N: '위', NE: '오른쪽 위', E: '오른쪽', SE: '오른쪽 아래',
  S: '아래', SW: '왼쪽 아래', W: '왼쪽', NW: '왼쪽 위'
}

const QUARTER_DIRECTION_LABELS: Readonly<Record<string, string>> = {
  TOP_CORNER: '위', TOP_RIGHT_SIDE: '오른쪽 위', RIGHT_CORNER: '오른쪽', BOTTOM_RIGHT_SIDE: '오른쪽 아래',
  BOTTOM_CORNER: '아래', BOTTOM_LEFT_SIDE: '왼쪽 아래', LEFT_CORNER: '왼쪽', TOP_LEFT_SIDE: '왼쪽 위'
}

export function tilesetConnectionLabel(layout: TilesetLayout, mask: number | null, view: CameraView = 'top-down'): string {
  if (mask === null) return TILESET_MATERIAL_LABELS.lower
  const directions = (layout === 16 ? rules.corners : rules.neighbors)
    .filter(({ bit }) => (mask & bit) !== 0)
    .map(({ name, godotQuarter }) => view === 'quarter' ? QUARTER_DIRECTION_LABELS[godotQuarter] : DIRECTION_LABELS[name])
  if (directions.length === 0) return layout === 16 ? '네 귀퉁이가 빈 곳' : '이웃에 땅 없음'
  return `${directions.join(', ')}${layout === 16 ? ' 귀퉁이가 땅' : '에 땅'}`
}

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
export function tilesetPatchPosition(settings: TilesetSettings, x: number, y: number): Point {
  const [width] = tilesetCanvas(settings)
  const [w, h] = tileDimensions(settings)
  const size = rules.variants.patchSize
  return settings.view === 'quarter'
    ? [width + w + Math.round((x - y + size - 1) * w / 2), Math.round((x + y) * h / 2)]
    : [width + w + x * w, y * h]
}
export function tilesetSampleCanvas(settings: TilesetSettings): Point {
  const [width, height] = tilesetCanvas(settings)
  if (!settings.variantPatch) return [width, height]
  const [w, h] = tileDimensions(settings)
  return [width + (rules.variants.patchSize + 1) * w, Math.max(height, rules.variants.patchSize * h)]
}
export const tilesetScale = (settings: TilesetSettings): number => Math.max(1, Math.min(16, Math.floor(Math.sqrt(1_572_864 / tilesetSampleCanvas(settings).reduce((a, b) => a * b, 1)))))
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
  const [width, height] = tilesetSampleCanvas(settings)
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
  if (settings.variantPatch) {
    for (let gy = 0; gy < rules.variants.patchSize; gy++) {
      for (let gx = 0; gx < rules.variants.patchSize; gx++) {
        const [px, py] = tilesetPatchPosition(settings, gx, gy)
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (settings.view === 'quarter' && !diamondPixel(x, y, w, h)) continue
            pixels.set((py + y) * width + px + x, { x: px + x, y: py + y, tone: 'weapon' })
          }
        }
      }
    }
  }
  return { width, height, pixels: [...pixels.values()].sort((a, b) => a.y - b.y || a.x - b.x) }
}

export function validTilesetWeights(weights: unknown, count: number): weights is number[] {
  if (!Array.isArray(weights) || weights.length !== count + 1 ||
      !weights.every((weight) => Number.isSafeInteger(weight) && weight >= 0)) return false
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return total > 0 && total <= rules.variants.maxWeightSum
}

export function readTilesetVariants(value: unknown): TilesetVariants | null {
  if (!isRecord(value) || value.file !== 'variants.png' || !isRecord(value.weights)) return null
  const { upper, lower, weights } = value
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= rules.variants.limit
  if (!count(upper) || !count(lower) || upper + lower === 0 ||
      !validTilesetWeights(weights.upper, upper) || !validTilesetWeights(weights.lower, lower)) return null
  return { file: 'variants.png', upper, lower, weights: { upper: weights.upper, lower: weights.lower } }
}

export function chooseTilesetVariant(seed: number, x: number, y: number, weights: readonly number[]): number {
  const { x: xFactor, y: yFactor, multipliers: [a, b], shifts: [first, second, third] } = rules.variants.hash
  let hash = seed ^ Math.imul(x, xFactor) ^ Math.imul(y, yFactor)
  hash = Math.imul(hash ^ (hash >>> first), a)
  hash = Math.imul(hash ^ (hash >>> second), b)
  hash = (hash ^ (hash >>> third)) >>> 0
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let roll = Math.floor(hash / 2 ** 32 * total)
  for (let index = 0; index < weights.length; index++) {
    roll -= weights[index]
    if (roll < 0) return index
  }
  return 0
}

export function readTilesetOutput(v: unknown, settings: TilesetSettings): TilesetOutput | null {
  if (!isRecord(v) || v.version !== 1 || v.layout !== settings.layout || v.tileSize !== settings.tileSize || v.view !== settings.view || v.columns !== 8) return null
  const [w, h] = tileDimensions(settings)
  if (v.tileWidth !== w || v.tileHeight !== h || !Number.isInteger(v.pairs) || Number(v.pairs) < 0 || !Array.isArray(v.tiles) || !Array.isArray(v.mismatches)) return null
  const point = (p: unknown): p is Point => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n) && n >= 0)
  const expected = tileEntries(settings)
  if (v.tiles.length !== expected.length || !v.tiles.every((t: unknown, i) => isRecord(t) && t.index === i && t.bitmask === expected[i].bitmask && point(t.atlas) && point(t.source) && t.atlas.join() === expected[i].atlas.join() && t.source.join() === expected[i].source.join())) return null
  if (!v.mismatches.every((m: unknown) => isRecord(m) && Number.isInteger(m.a) && Number(m.a) >= -1 && Number(m.a) < settings.layout && Number.isInteger(m.b) && Number(m.b) >= -1 && Number(m.b) < settings.layout && (m.direction === 'right' || m.direction === 'bottom') && Number.isInteger(m.pixels) && Number(m.pixels) > 0)) return null
  if (v.harmonized !== undefined && (!isRecord(v.harmonized) || !Number.isInteger(v.harmonized.changedPixels) || Number(v.harmonized.changedPixels) < 0)) return null
  if ('variants' in v && !readTilesetVariants(v.variants)) return null
  return v as unknown as TilesetOutput // All output fields consumed by the renderer are checked above.
}
