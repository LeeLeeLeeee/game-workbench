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
