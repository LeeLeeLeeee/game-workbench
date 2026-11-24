import { CAMERA_VIEW_IDS, hasOddQuarterTileSize, validTileSize, type CameraView } from './kinds'
import type { Point } from './projection'
import type { TilesetSettings } from './tileset'

export interface MapSettings { size: Point; tileSize: number; view: CameraView; tilesets: string[]; props: string[]; description: string }
export interface MapAssets { tilesets: { name: string; settings: TilesetSettings; description: string; upperDescription: string; lowerDescription: string; terrains?: MapTerrain[] }[]; props: { name: string; description: string; tileSize: number; view: CameraView }[] }
export interface MapTerrain { id: string; name: string; color: string }
export interface MapProp { name: string; x: number; y: number }
export interface MapFix { terrain: { x: number; y: number; terrain: string }[]; props: { index: number; x: number; y: number }[] }
export interface MapOutput {
  version: 1; size: Point; tileSize: number; view: CameraView; terrain: string[][]; props: MapProp[]; terrains: MapTerrain[]
  missingTilesets: { a: string; b: string }[]; junctions: number
  preview: { size: Point; origin: Point }
}

/** Bresenham in map coordinates, including both ends of a pointer stroke. */
export function mapLine(from: Point, to: Point): Point[] {
  let [x, y] = from
  const dx = Math.abs(to[0] - x), dy = -Math.abs(to[1] - y)
  const sx = x < to[0] ? 1 : -1, sy = y < to[1] ? 1 : -1
  let error = dx + dy
  const cells: Point[] = []
  for (;;) {
    cells.push([x, y])
    if (x === to[0] && y === to[1]) return cells
    const twice = 2 * error
    if (twice >= dy) { error += dy; x += sx }
    if (twice <= dx) { error += dx; y += sy }
  }
}

export const mapTerrainName = (terrain: MapTerrain, index: number): string => terrain.id.startsWith('color:') ? `색 ${index + 1}` : terrain.name

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const name = (v: unknown): v is string => typeof v === 'string' && /^[a-z][a-z0-9_]{1,31}$/.test(v)
const names = (v: unknown): v is string[] => Array.isArray(v) && v.every(name) && new Set(v).size === v.length
const point = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every(integer)
export const mapSizeProblem = (s: Pick<MapSettings, 'tileSize' | 'view'>): string | null => hasOddQuarterTileSize(s.view, s.tileSize) ? '쿼터뷰는 짝수 크기가 필요합니다. 게임 시점 옆의 한 칸 크기를 짝수로 바꿔 주세요.' : null
export const isMapSettings = (v: unknown): v is MapSettings => object(v) && point(v.size) && v.size.every((n) => n >= 8 && n <= 128) && validTileSize(v.tileSize) && CAMERA_VIEW_IDS.some((view) => view === v.view) && !hasOddQuarterTileSize(v.view, v.tileSize) && names(v.tilesets) && names(v.props) && typeof v.description === 'string' && v.description.length <= 2000
export function isMapFix(v: unknown): v is MapFix {
  if (!object(v) || Object.keys(v).length !== 2 || !Array.isArray(v.terrain) || !Array.isArray(v.props) || v.terrain.length > 128 * 128 || v.props.length > 1024 || v.terrain.length + v.props.length === 0) return false
  return v.terrain.every((t: unknown) => object(t) && integer(t.x) && integer(t.y) && t.x >= 0 && t.y >= 0 && typeof t.terrain === 'string' && t.terrain.length > 0)
    && v.props.every((p: unknown) => object(p) && integer(p.index) && p.index >= 0 && integer(p.x) && integer(p.y) && p.x >= 0 && p.y >= 0)
    && new Set(v.terrain.map((t) => `${t.x},${t.y}`)).size === v.terrain.length && new Set(v.props.map((p) => p.index)).size === v.props.length
}

export const mapTileHeight = (s: Pick<MapSettings, 'view' | 'tileSize'>): number => s.view === 'quarter' ? s.tileSize / 2 : s.tileSize
export function mapCanvas(s: MapSettings): Point {
  const [cols, rows] = s.size
  const h = mapTileHeight(s)
  return s.view === 'quarter' ? [Math.ceil((cols + rows) * s.tileSize / 2), Math.ceil((cols + rows) * h / 2)] : [cols * s.tileSize, rows * h]
}
/** Top-left of the tile's bounding box; quarter view uses the same diamond as tilesets. */
export const mapCellPosition = (s: MapSettings, x: number, y: number): Point => s.view === 'quarter' ? [Math.round((x - y + s.size[1] - 1) * s.tileSize / 2), Math.round((x + y) * mapTileHeight(s) / 2)] : [x * s.tileSize, y * s.tileSize]
export function mapCellAt(s: MapSettings, px: number, py: number): Point | null {
  const h = mapTileHeight(s)
  const u = s.view === 'quarter' ? px / s.tileSize - s.size[1] / 2 + py / h : px / s.tileSize
  const v = s.view === 'quarter' ? py / h - px / s.tileSize + s.size[1] / 2 : py / h
  const x = Math.floor(u), y = Math.floor(v)
  return x >= 0 && y >= 0 && x < s.size[0] && y < s.size[1] ? [x, y] : null
}

export function readMapOutput(v: unknown, s: MapSettings): MapOutput | null {
  if (!object(v) || v.version !== 1 || !point(v.size) || v.size.join() !== s.size.join() || v.tileSize !== s.tileSize || v.view !== s.view || !Array.isArray(v.terrains) || !v.terrains.length) return null
  if (!v.terrains.every((t: unknown) => object(t) && typeof t.id === 'string' && t.id.length > 0 && typeof t.name === 'string' && typeof t.color === 'string' && /^#[0-9a-f]{6}$/.test(t.color))) return null
  const ids = new Set(v.terrains.map((t) => t.id as string))
  if (ids.size !== v.terrains.length || !Array.isArray(v.terrain) || v.terrain.length !== s.size[1] || !v.terrain.every((row: unknown) => Array.isArray(row) && row.length === s.size[0] && row.every((id) => typeof id === 'string' && ids.has(id)))) return null
  if (!Array.isArray(v.props) || v.props.length > 1024 || !v.props.every((p: unknown) => object(p) && typeof p.name === 'string' && s.props.includes(p.name) && integer(p.x) && integer(p.y) && p.x >= 0 && p.y >= 0 && p.x < s.size[0] && p.y < s.size[1])) return null
  if (!Array.isArray(v.missingTilesets) || !v.missingTilesets.every((p: unknown) => object(p) && typeof p.a === 'string' && ids.has(p.a) && typeof p.b === 'string' && ids.has(p.b)) || !integer(v.junctions) || v.junctions < 0) return null
  if (!object(v.preview) || !point(v.preview.size) || !v.preview.size.every((n) => n > 0) || !point(v.preview.origin) || !v.preview.origin.every((n) => n >= 0)) return null
  return v as unknown as MapOutput // Every field used by the editor is checked above.
}

export function mapFixProblem(s: MapSettings, output: MapOutput | null, fix: MapFix): string | null {
  if (!output) return '배치 초안을 다시 읽어 주세요.'
  if (fix.terrain.some((t) => t.x >= s.size[0] || t.y >= s.size[1] || !output.terrains.some((terrain) => terrain.id === t.terrain))) return '맵 안의 칸과 지형을 고르세요.'
  if (fix.props.some((p) => p.index >= output.props.length || p.x >= s.size[0] || p.y >= s.size[1])) return '프롭을 맵 안으로 옮기세요.'
  return null
}

export function fitsMap(asset: Pick<MapSettings, 'tileSize' | 'view'>, map: MapSettings): boolean {
  return asset.tileSize === map.tileSize && asset.view === map.view
}
