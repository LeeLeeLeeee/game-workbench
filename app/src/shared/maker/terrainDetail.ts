import { ASSET_NAME, isRecord } from '../validators'
import type { Point } from './projection'
import type { TilesetSide } from './tileset'

export const TERRAIN_DETAIL_PNG = 'detail.png'
export type DetailPlace = 'inside' | 'top' | 'bottom'
export type DetailRect = [x: number, y: number, width: number, height: number]

export interface DepthPicture { rect: DetailRect; weight: number }
export interface DetailPiece { id: string; place: DetailPlace; cells: Point; rect: DetailRect; offset: Point; chance: number; depth?: 'deep' }
export interface DetailSide {
  baseWeights?: number[]
  depth?: { near?: DepthPicture[]; deep?: DepthPicture[] }
  pieces?: DetailPiece[]
}
export type TerrainDetail = { version: 1 } & Partial<Record<TilesetSide, DetailSide>>
export interface DetailSite { tileset: string; terrain: string; place: DetailPlace; at: Point }
export type PinnedDetail = Omit<DetailSite, 'place'> & { piece: string }
/** `moved`: the drawing was dragged away, so continuous ground closes the cell. Without it the cell was cleared on purpose. */
export type HiddenDetail = DetailSite & { moved?: true }
export interface TerrainDetailEdits { hidden?: HiddenDetail[]; pinned?: PinnedDetail[] }

const whole = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
const pair = (v: unknown, min: number, max: number): v is Point =>
  Array.isArray(v) && v.length === 2 && v.every((n: unknown) => whole(n, min, max))
const rect = (v: unknown): v is DetailRect => Array.isArray(v) && v.length === 4 &&
  whole(v[0], 0, 8191) && whole(v[1], 0, 8191) && whole(v[2], 1, 8192) && whole(v[3], 1, 8192)
const pieceId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/
const place = (v: unknown): v is DetailPlace => v === 'inside' || v === 'top' || v === 'bottom'

export function detailRects(detail: TerrainDetail): DetailRect[] {
  return [detail.upper, detail.lower].flatMap((side) => [
    ...(side?.depth?.near ?? []), ...(side?.depth?.deep ?? []), ...(side?.pieces ?? [])
  ].map(({ rect }) => rect))
}

export function readTerrainDetail(raw: Record<string, unknown>, size: Point, counts: Record<TilesetSide, number>,
  lowerEmpty: boolean): TerrainDetail | undefined | null {
  const detail = raw.terrainDetail
  if (detail === undefined) return undefined
  if (!isRecord(detail) || detail.version !== 1 || (!detail.upper && !detail.lower) || (lowerEmpty && detail.lower !== undefined)) return null
  for (const side of ['upper', 'lower'] as const) {
    const rule = detail[side]
    if (rule === undefined) continue
    if (!isRecord(rule)) return null
    const weights: unknown = rule.baseWeights
    if (weights !== undefined && (!Array.isArray(weights) || weights.length !== counts[side] + 1 ||
      !weights.every((weight: unknown) => whole(weight, 0, 100)) || weights.reduce((sum, weight) => sum + weight, 0) !== 100)) return null
    if (rule.depth !== undefined) {
      if (!isRecord(rule.depth)) return null
      for (const depth of [rule.depth.near, rule.depth.deep]) {
        if (depth !== undefined && (!Array.isArray(depth) || !depth.every((p: unknown) => isRecord(p) &&
          p.depth === undefined && rect(p.rect) && p.rect[2] === size[0] && p.rect[3] === size[1] && whole(p.weight, 1, 10000)))) return null
      }
    }
    if (rule.pieces !== undefined) {
      if (!Array.isArray(rule.pieces) || !rule.pieces.every((p: unknown) => isRecord(p) && typeof p.id === 'string' &&
        pieceId.test(p.id) && place(p.place) && pair(p.cells, 1, 128) && rect(p.rect) &&
        p.rect[2] <= Math.floor(p.cells[0] * size[0] * 1.15) && p.rect[3] <= Math.floor(p.cells[1] * size[1] * 1.15) &&
        pair(p.offset, -8192, 8192) && whole(p.chance, 0, 100) &&
        (p.depth === undefined || (p.depth === 'deep' && p.place === 'inside' &&
          p.cells[0] <= 3 && p.cells[1] === 1 && p.offset[0] === 0 && p.offset[1] === 0 &&
          p.rect[2] === p.cells[0] * size[0] && p.rect[3] === size[1])))) return null
      if (new Set(rule.pieces.map((p) => p.id)).size !== rule.pieces.length) return null
    }
  }
  return detail as unknown as TerrainDetail
}

export function fitsDetailImage(rects: readonly DetailRect[], size: { width: number; height: number }): boolean {
  return rects.every(([x, y, w, h]) => x + w <= size.width && y + h <= size.height)
}

export function readTerrainDetailEdits(value: unknown, [cols, rows]: Point): TerrainDetailEdits | null | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) return null
  const site = (entry: unknown): entry is Record<string, unknown> =>
    isRecord(entry) && typeof entry.tileset === 'string' && ASSET_NAME.test(entry.tileset) &&
    typeof entry.terrain === 'string' && !!entry.terrain && pair(entry.at, 0, Math.max(cols, rows)) &&
    entry.at[0] < cols && entry.at[1] < rows
  const { hidden, pinned } = value
  if (hidden !== undefined && (!Array.isArray(hidden) || !hidden.every((entry: unknown) => site(entry) && place(entry.place)))) return null
  if (pinned !== undefined && (!Array.isArray(pinned) || !pinned.every((entry: unknown) =>
    site(entry) && typeof entry.piece === 'string' && pieceId.test(entry.piece)))) return null
  if (!hidden?.length && !pinned?.length) return undefined
  return { ...(hidden?.length && { hidden: hidden as HiddenDetail[] }), ...(pinned?.length && { pinned: pinned as PinnedDetail[] }) }
}
