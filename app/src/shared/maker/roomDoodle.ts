import { ASSET_NAME, HEX_COLOR, isRecord } from '../validators'
import { CAMERA_VIEW_IDS, hasOddQuarterTileSize, validTileSize, type CameraView } from './kinds'
import { isRoomSize, mapCellKey, type MapAssets, type MapSettings, type MapTerrain } from './map'
import type { Point } from './projection'
import { tilesetMaterialDescriptionRemaining } from './tileset'

export const ROOM_DOODLE_STRUCTURES = [
  { key: 'structure:wall', name: '벽', color: '#b4755b' },
  { key: 'structure:hole', name: '구멍', color: '#7e639f' },
  { key: 'structure:entrance', name: '출입구', color: '#64a7a5' }
] as const

export type RoomDoodleStructure = typeof ROOM_DOODLE_STRUCTURES[number]['key']
export type RoomDoodleView = CameraView
export type RoomDoodleTerrain = Pick<MapTerrain, 'id' | 'name' | 'color'>

export interface RoomDoodleCell { x: number; y: number; key: string }

export interface RoomDoodleDraft {
  size: Point
  view: RoomDoodleView
  tileSize: number
  tilesets: string[]
  /** Representative colours recorded with this draft, including retained materials that are now unavailable. */
  terrains: RoomDoodleTerrain[]
  cells: RoomDoodleCell[]
  meanings: Record<string, string>
}

export interface RoomDoodleRevision extends RoomDoodleDraft {
  version: 1
  revision: number
  /** Fingerprints of the tileset material sources, when recorded for this revision. */
  tilesetSha256?: Record<string, string>
}

export interface RoomDoodleRef { revision: number; sha256: string }
export interface RoomDoodleSummary extends RoomDoodleRef { usable: boolean }
export interface RoomDoodleSnapshot {
  ref: RoomDoodleRef
  doodle: RoomDoodleRevision
  /** On request reads, the cells and terrain used for the 01 design reference. */
  design?: RoomDoodleDraft | null
}
export type RoomDoodleSource = 'draft' | 'request'

export const ROOM_DOODLE_MEANING_LIMIT = 200

export const roomDoodleRevisionPath = (revision: number): string => `.room-doodle/rev-${revision}.json`

export function normalizeRoomDoodleMeaning(meaning: string): string {
  const line = meaning.replace(/[\r\n\u2028\u2029]+/g, ' ').trim()
  return [...line].slice(0, ROOM_DOODLE_MEANING_LIMIT).join('').trimEnd()
}

export const isRoomDoodleStructure = (key: string): key is RoomDoodleStructure =>
  ROOM_DOODLE_STRUCTURES.some((structure) => structure.key === key)

function isTerrainKey(key: string): boolean {
  if (key.startsWith('asset:')) return ASSET_NAME.test(key.slice(6))
  if (/^aixel:.+\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key)) return true
  if (key.startsWith('color:')) return HEX_COLOR.test(key.slice(6))
  if (!key.startsWith('words:')) return false
  const description = key.slice(6)
  return description.length > 0 && description === description.trim() && tilesetMaterialDescriptionRemaining(description) >= 0
}

const isRevision = (value: unknown): value is number => typeof value === 'number' && value > 0 && Number.isSafeInteger(value)
const isSha256 = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)

export function isRoomDoodleRef(value: unknown): value is RoomDoodleRef {
  return isRecord(value) && Object.keys(value).length === 2 && isRevision(value.revision) && isSha256(value.sha256)
}

export function roomDoodleInBounds({ x, y }: Pick<RoomDoodleCell, 'x' | 'y'>, [width, height]: Point): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < width && y >= 0 && y < height
}

function isCell(value: unknown, size: Point): value is RoomDoodleCell {
  return isRecord(value) && Object.keys(value).length === 3 &&
    typeof value.x === 'number' && typeof value.y === 'number' && roomDoodleInBounds({ x: value.x, y: value.y }, size) &&
    typeof value.key === 'string' && (isRoomDoodleStructure(value.key) || isTerrainKey(value.key))
}

function isTerrain(value: unknown): value is RoomDoodleTerrain {
  return isRecord(value) && typeof value.id === 'string' && isTerrainKey(value.id) &&
    typeof value.name === 'string' && !!value.name.trim() && typeof value.color === 'string' && HEX_COLOR.test(value.color)
}

export function isRoomDoodleDraft(value: unknown): value is RoomDoodleDraft {
  if (!isRecord(value) || !isRoomSize(value.size) || !validTileSize(value.tileSize) ||
      !CAMERA_VIEW_IDS.some((view) => view === value.view) || hasOddQuarterTileSize(value.view, value.tileSize) ||
      !Array.isArray(value.tilesets) || !value.tilesets.every((name: unknown) => typeof name === 'string' && ASSET_NAME.test(name)) ||
      new Set(value.tilesets).size !== value.tilesets.length ||
      !Array.isArray(value.terrains) || !value.terrains.every(isTerrain) ||
      new Set(value.terrains.map(({ id }) => id)).size !== value.terrains.length ||
      !Array.isArray(value.cells) || value.cells.length > value.size[0] * value.size[1] || !isRecord(value.meanings)) return false
  const { size, cells, meanings } = value
  return cells.every((cell: unknown) => isCell(cell, size)) && new Set(cells.map(mapCellKey)).size === cells.length &&
    Object.entries(meanings).every(([key, meaning]) => (isRoomDoodleStructure(key) || isTerrainKey(key)) &&
      typeof meaning === 'string' && meaning === normalizeRoomDoodleMeaning(meaning))
}

export function isRoomDoodleRevision(value: unknown): value is RoomDoodleRevision {
  if (!isRecord(value) || value.version !== 1 || !isRevision(value.revision)) return false
  const { tilesetSha256 } = value
  if (!isRoomDoodleDraft(value)) return false
  return tilesetSha256 === undefined || (isRecord(tilesetSha256) &&
    Object.entries(tilesetSha256).every(([name, hash]) => value.tilesets.includes(name) && isSha256(hash)))
}

/** Same first occurrence of each terrain ID as tools/make/map.py's resources and palette_terrains. */
export function roomDoodleTerrains(selected: readonly string[], tilesets: readonly Pick<MapAssets['tilesets'][number], 'name' | 'terrains'>[],
  palette: readonly string[]): RoomDoodleTerrain[] {
  if (selected.length === 0) {
    // The criteria editor also trims and lowercases colours before the palette is used for 02.
    const colors = [...new Set(palette.map((color) => color.trim().toLowerCase()).filter((color) => HEX_COLOR.test(color)))]
    return colors.map((color, index) => ({ id: `color:${color}`, name: `색 ${index + 1}`, color }))
  }
  const unique = new Map<string, RoomDoodleTerrain>()
  for (const name of selected) {
    for (const { id, name: label, color } of tilesets.find((tileset) => tileset.name === name)?.terrains ?? []) {
      if (!unique.has(id)) unique.set(id, { id, name: label, color })
    }
  }
  return [...unique.values()]
}

/** Keep unavailable paints in the draft so a returning terrain ID recovers its cells. */
export function reconcileRoomDoodle(draft: RoomDoodleDraft, settings: Pick<MapSettings, 'size' | 'view' | 'tileSize' | 'tilesets'>,
  terrains: readonly RoomDoodleTerrain[]): {
    draft: RoomDoodleDraft; request: RoomDoodleDraft | null; clipped: number; missing: number; quarter: boolean
  } {
  const { size, view, tileSize, tilesets } = settings

  const ids = new Set(terrains.map(({ id }) => id))
  const available = (key: string): boolean => isRoomDoodleStructure(key) || ids.has(key)
  const cells = draft.cells.filter((cell) => roomDoodleInBounds(cell, size))
  const usableCells = cells.filter(({ key }) => available(key))
  const retained = new Set([...cells.map(({ key }) => key), ...Object.keys(draft.meanings)])
  const revised: RoomDoodleDraft = {
    size, view, tileSize, tilesets,
    terrains: [...terrains, ...draft.terrains.filter(({ id }) => !ids.has(id) && retained.has(id))],
    cells, meanings: draft.meanings
  }
  const request: RoomDoodleDraft | null = usableCells.length ? {
    ...revised, terrains: [...terrains], cells: usableCells,
    meanings: Object.fromEntries(Object.entries(draft.meanings).filter(([key]) => available(key)))
  } : null
  return { draft: revised, request, clipped: draft.cells.length - cells.length, missing: cells.length - usableCells.length, quarter: view === 'quarter' }
}

/** A 2:1 projection with integer half-widths and quarter-widths, capped at 2048px across. */
export function roomDoodleQuarterReferenceTileSize({ size: [w, h], tileSize }: Pick<RoomDoodleDraft, 'size' | 'tileSize'>): number {
  return Math.min(Math.max(16, Math.floor(tileSize / 4) * 4), Math.floor(1024 / (w + h)) * 4)
}

/** A frozen request can outlive its draft. Both files are addressed by the sent JSON's digest. */
export interface RoomDoodleAttachment extends RoomDoodleRef {
  path: string
  layoutPath: string
  layoutSha256: string
}

export function roomDoodleAttachmentPaths({ revision, sha256 }: RoomDoodleRef): Pick<RoomDoodleAttachment, 'path' | 'layoutPath'> {
  const folder = `requests/room-doodle/rev-${revision}-${sha256}`
  return { path: `${folder}/doodle.json`, layoutPath: `${folder}/layout-ref.png` }
}

export function isRoomDoodleAttachment(value: unknown): value is RoomDoodleAttachment {
  if (!isRecord(value) || !isRevision(value.revision) || !isSha256(value.sha256) || !isSha256(value.layoutSha256)) return false
  const paths = roomDoodleAttachmentPaths({ revision: value.revision, sha256: value.sha256 })
  return value.path === paths.path && value.layoutPath === paths.layoutPath
}

export interface RoomDoodleLegend {
  paints: { color: string; name: string; meaning?: string }[]
  structures: { color: string; name: string; meaning?: string }[]
  blank: string
}
