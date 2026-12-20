import { isRecord } from '../validators'
import { validTileSize } from './kinds'
import rules from './wallRules.json'
import boxRules from './boxWallRules.json'
import { BOX_SHADE_ROLES, BOX_WALL_ROLES, BOX_WALL_VARIANT_MAX, BOX_WALL_VARIANT_PICK } from './boxWalls'
import { QUARTER_BOX_WALL, quarterBoxGeometry } from './quarterBoxWalls'
import { TOP_WALL_REQUIRED, TOP_WALL_ROLES } from './topWalls'

export interface WallSettings {
  view: 'quarter'
  tileSize: number
  height: number
  layout: 6 | 10
}

export const DEFAULT_WALL: WallSettings = { view: 'quarter', tileSize: 16, height: 2, layout: 6 }
export const WALL_SETTINGS_MESSAGE = '벽 세트는 짝수 한 칸 크기의 쿼터뷰에서 높이 1–4칸과 조각 6장 또는 10장으로 정하세요.'
export const WALL_ROLES = rules.pieces.map(([role]) => role)

export function isWallSettings(value: unknown): value is WallSettings {
  if (typeof value !== 'object' || value === null || !('view' in value) || value.view !== 'quarter') return false
  const v = value as Partial<WallSettings>
  return validTileSize(v.tileSize) && v.tileSize % 2 === 0 && typeof v.height === 'number'
    && Number.isInteger(v.height) && v.height >= 1 && v.height <= 4 && (v.layout === 6 || v.layout === 10)
}

export function wallSlots({ tileSize: size, height, layout }: WallSettings) {
  const cols = layout / 2
  const pieceHeight = height * size + size / 2
  const top = Math.floor(size * 7 / 8)
  const stride = pieceHeight + 3 * size - 2 * top
  return {
    width: (cols * 5 + 1) * size / 2,
    height: 2 * pieceHeight + 3 * size,
    boxes: Array.from({ length: layout }, (_, i) => [size + i % cols * (5 * size / 2), top + Math.floor(i / cols) * stride] as const)
  }
}

export const wallCanvas = (settings: WallSettings): [number, number] => {
  const { width, height } = wallSlots(settings)
  return [width, height]
}

export function wallOutputSizes(value: unknown, { view, tileSize, height, layout }: WallSettings) {
  const tileHeight = tileSize / 2
  if (!isRecord(value) || value.version !== 1 || value.shape !== undefined || value.view !== view || value.tileSize !== tileSize ||
      value.tileWidth !== tileSize || value.tileHeight !== tileHeight || value.columns !== layout ||
      !isRecord(value.high) || value.high.file !== 'walls.png' || value.high.height !== height * tileSize ||
      !isRecord(value.low) || value.low.file !== 'walls-low.png' || value.low.height !== tileHeight ||
      !Array.isArray(value.pieces) || value.pieces.length !== layout || value.fallback !== rules.fallback) return null
  if (!Array.from(value.pieces).every((piece, index) => {
    const [role, mask] = rules.pieces[index]
    return isRecord(piece) && piece.index === index && piece.role === role && piece.mask === mask &&
      Array.isArray(piece.atlas) && piece.atlas.length === 2 && piece.atlas[0] === index && piece.atlas[1] === 0
  })) return null
  const width = layout * tileSize
  return {
    walls: { width, height: tileHeight + value.high.height },
    'walls-low': { width, height: tileHeight + value.low.height }
  }
}

/**
 * The quarter version 1 set (`wall.json`) as the import reads it: its settings and picture sizes, or null when the bundle
 * contract refuses it. The 가져오기 list's height line reads it too (W99 g3 review 3).
 */
export function readQuarterWallOutput(raw: unknown) {
  if (!isRecord(raw) || !isRecord(raw.high) || typeof raw.high.height !== 'number' || typeof raw.tileSize !== 'number') return null
  const settings = { view: raw.view, tileSize: raw.tileSize, height: raw.high.height / raw.tileSize, layout: raw.columns }
  if (!isWallSettings(settings)) return null
  const sizes = wallOutputSizes(raw, settings)
  // The contract's low piece: half a cell (wallOutputSizes checks `low.height`).
  return sizes && { settings, sizes, lowHeight: settings.tileSize / 2 }
}

/** W93 top-down wall set, `wall.json` `version: 2` (export-bundle-spec.md 「위에서 본 벽 세트」). */
export interface TopWallPieceOutput { index: number; atlas: readonly [number, number]; flipX: boolean }
export interface TopWallOutput { tileSize: number; frontHeight: 1 | 2; columns: number; pieces: TopWallPieceOutput[]; fallback: number }

export const isTopWallJson = (value: unknown): boolean => isRecord(value) && value.version === 2

/**
 * The v2 set as the bundle spec writes it, or null. One row of pieces in `walls.png`; `frontHeight` missing is 1.
 * A `shape` belongs to version 3: with one, this is not a 「앞면만」 set and is refused, as `wallFormat` refuses it.
 */
export function readTopWallOutput(value: unknown): TopWallOutput | null {
  if (!isRecord(value) || value.version !== 2 || value.shape !== undefined || value.view !== 'top-down' || !validTileSize(value.tileSize) ||
      value.file !== 'walls.png' || !Number.isInteger(value.columns) || Number(value.columns) < 1 ||
      !Number.isInteger(value.fallback) || !Array.isArray(value.pieces)) return null
  const frontHeight = value.frontHeight ?? 1
  if (frontHeight !== 1 && frontHeight !== 2) return null
  const columns = Number(value.columns)
  const pieces: TopWallPieceOutput[] = []
  for (const piece of value.pieces as unknown[]) {
    if (!isRecord(piece) || !Number.isInteger(piece.index) || typeof piece.flipX !== 'boolean' || !Array.isArray(piece.atlas) ||
        piece.atlas.length !== 2 || !Number.isInteger(piece.atlas[0]) || piece.atlas[1] !== 0) return null
    const index = Number(piece.index), x = Number(piece.atlas[0])
    if (index < 0 || index >= TOP_WALL_ROLES.length || piece.role !== TOP_WALL_ROLES[index] || x < 0 || x >= columns ||
        (pieces.length && pieces[pieces.length - 1].index >= index)) return null
    pieces.push({ index, atlas: [x, 0], flipX: piece.flipX })
  }
  const present = new Set(pieces.map(({ index }) => index))
  if (TOP_WALL_ROLES.slice(0, TOP_WALL_REQUIRED).some((_, index) => !present.has(index)) || !present.has(Number(value.fallback))) return null
  return { tileSize: value.tileSize, frontHeight, columns, pieces, fallback: Number(value.fallback) }
}

export const topWallPictureSize = ({ tileSize, frontHeight, columns }: TopWallOutput) =>
  ({ width: columns * tileSize, height: tileSize * frontHeight })

/**
 * Which wall set a `wall.json` is, by `version`, `view` and `shape` together (W95 review 5, 7), or null for one this app
 * does not read. A reader made before a format never takes it for an older one: each checks its own `version`.
 * - `quarter`: version 1, view quarter, no `shape` (`wallOutputSizes`).
 * - `top-front`: version 2, view top-down, no `shape`: W93 「앞면만」 (`readTopWallOutput`).
 * - `top-box`: version 3, view top-down, shape box: W95 「상자 안」 (`readBoxWallOutput`).
 * - `quarter-box`: version 3, view quarter, shape box: W96 (`readQuarterBoxWallOutput`).
 * Version 3 always names a `shape`; versions 1 and 2 never do, and their readers refuse one too, so no reader takes a
 * set for another shape.
 */
export type WallFormat = 'quarter' | 'top-front' | 'top-box' | 'quarter-box'
export function wallFormat(value: unknown): WallFormat | null {
  if (!isRecord(value)) return null
  if (value.version === 1 && value.view === 'quarter' && value.shape === undefined) return 'quarter'
  if (value.version === 2 && value.view === 'top-down' && value.shape === undefined) return 'top-front'
  const { version, view, shape } = boxRules.format
  if (value.version === version && value.view === view && value.shape === shape) return 'top-box'
  const q = QUARTER_BOX_WALL.format
  return value.version === q.version && value.view === q.view && value.shape === q.shape ? 'quarter-box' : null
}

/** W95 box wall set, `wall.json` `version: 3` (export-bundle-spec.md 「위에서 본 상자 벽 세트」). */
export interface BoxWallPieceOutput { index: number; atlas: readonly [number, number] }
export interface BoxWallOutput {
  tileSize: number; columns: number; variants: number; pieces: BoxWallPieceOutput[]
  /** The four shade pieces of `shade.png` in `boxWallRules.json` `shade.roles` order, or null without a shade. */
  shade: BoxWallPieceOutput[] | null
}

/**
 * Every role once, in order, piece `index` in column `index` of the first row (`atlas: [index, 0]`), so the picture, the
 * `index` in `map.json` and the `atlas` can never name different columns. A mirrored piece (`flipX`) is refused.
 */
function boxPieces(value: unknown, roles: readonly string[]): BoxWallPieceOutput[] | null {
  if (!Array.isArray(value) || value.length !== roles.length) return null
  const pieces: BoxWallPieceOutput[] = []
  for (const [index, piece] of value.entries()) {
    if (!isRecord(piece) || piece.index !== index || piece.role !== roles[index] || piece.flipX !== undefined ||
        !Array.isArray(piece.atlas) || piece.atlas.length !== 2 || piece.atlas[0] !== index || piece.atlas[1] !== 0) return null
    pieces.push({ index, atlas: [index, 0] })
  }
  return pieces
}

/**
 * The v3 box set as the bundle spec writes it, or null. `walls.png` has one column per piece and one row per variant:
 * variant `v` of a piece is the tile `[atlas[0], v]`. All twelve pieces are there and none is mirrored, so `columns`
 * is twelve and nothing else.
 */
export function readBoxWallOutput(value: unknown, ignoreShade = false): BoxWallOutput | null {
  return wallFormat(value) === 'top-box' ? readBoxFields(value, ignoreShade) : null
}

function readBoxFields(value: unknown, ignoreShade = false): BoxWallOutput | null {
  if (!isRecord(value) || !validTileSize(value.tileSize) || value.file !== 'walls.png' ||
      value.columns !== BOX_WALL_ROLES.length || !isRecord(value.variants) || !Number.isInteger(value.variants.count) ||
      value.variants.pick !== BOX_WALL_VARIANT_PICK) return null
  const columns = BOX_WALL_ROLES.length, variants = Number(value.variants.count)
  if (variants < 1 || variants > BOX_WALL_VARIANT_MAX) return null
  const pieces = boxPieces(value.pieces, BOX_WALL_ROLES)
  if (!pieces) return null
  if (ignoreShade || value.shade === undefined) return { tileSize: value.tileSize, columns, variants, pieces, shade: null }
  const shade = isRecord(value.shade) && value.shade.file === 'shade.png' ? boxPieces(value.shade.pieces, BOX_SHADE_ROLES) : null
  return shade && { tileSize: value.tileSize, columns, variants, pieces, shade }
}

/** Pixel sizes of the set's pictures: `walls.png`, and `shade.png` (one row of four cells) when it has a shade. */
export const boxWallPictureSizes = ({ tileSize, columns, variants, shade }: BoxWallOutput) => ({
  walls: { width: columns * tileSize, height: variants * tileSize },
  shade: shade && { width: BOX_SHADE_ROLES.length * tileSize, height: tileSize }
})

/** W96 requires both banks and a separate strip of four diamond shades. */
export function readQuarterBoxWallOutput(value: unknown) {
  const box = readQuarterBoxWallFields(value, false)
  return box?.shade ? { ...box, shade: box.shade } : null
}

export function readRoomQuarterBoxWallOutput(value: unknown) {
  return readQuarterBoxWallFields(value, true)
}

function readQuarterBoxWallFields(value: unknown, ignoreShade: boolean) {
  if (!isRecord(value) || wallFormat(value) !== 'quarter-box' || value.fallback !== undefined ||
      value.high !== undefined || value.low !== undefined || value.frontHeight !== undefined) return null
  const box = readBoxFields(value, ignoreShade)
  if (!box || box.tileSize % 2) return null
  const geometry = quarterBoxGeometry(box.tileSize)
  if (value.tileWidth !== geometry.tileWidth || value.tileHeight !== geometry.tileHeight ||
      value.highHeight !== geometry.highHeight || value.lowHeight !== geometry.lowHeight ||
      !Array.isArray(value.anchor) || value.anchor.length !== 2 ||
      value.anchor[0] !== geometry.anchor[0] || value.anchor[1] !== geometry.anchor[1]) return null
  return { ...box, ...geometry }
}

export type QuarterBoxWallOutput = NonNullable<ReturnType<typeof readQuarterBoxWallOutput>>

export const quarterBoxWallPictureSizes = ({ tileSize, tileHeight, highHeight, columns, variants }: Pick<QuarterBoxWallOutput, 'tileSize' | 'tileHeight' | 'highHeight' | 'columns' | 'variants'>) => ({
  walls: { width: columns * tileSize, height: QUARTER_BOX_WALL.banks.length * variants * (highHeight + tileHeight) },
  shade: { width: BOX_SHADE_ROLES.length * tileSize, height: tileHeight }
})

/**
 * W99 g3 (s2-F11): a box wall's `shade.png` is a half-transparent shade (export-bundle-spec 그늘 `shade`): its size, or null
 * unless `wall.json` is a box set the readers accept with a shade (review 4: a broken one names no shade).
 */
export const WALL_SHADE_FILE = 'shade.png'
export function wallShadeSize(value: unknown): { width: number; height: number } | null {
  const quarter = readQuarterBoxWallOutput(value)
  if (quarter) return quarterBoxWallPictureSizes(quarter).shade
  const top = readBoxWallOutput(value)
  return top ? boxWallPictureSizes(top).shade : null
}
