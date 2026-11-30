import { isRecord } from '../validators'
import { validTileSize } from './kinds'
import rules from './wallRules.json'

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
  if (!isRecord(value) || value.version !== 1 || value.view !== view || value.tileSize !== tileSize ||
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
