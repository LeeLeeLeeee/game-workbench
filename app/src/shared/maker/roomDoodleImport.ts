import { mapCellAt, mapCellKey } from './map'
import type { Point } from './projection'
import type { RoomPlacement } from './room'
import { ROOM_DOODLE_STRUCTURES, type RoomDoodleCell, type RoomDoodleSnapshot } from './roomDoodle'

export type RoomDoodleImport = { snapshot: RoomDoodleSnapshot; manifestSha256: string } |
  { reason: string; revision?: number }

export const DOODLE_CELL_LABELS = {
  available: '적용 가능',
  review: '확인 필요',
  kept: '기존 값 유지'
} as const

export interface RoomDoodleImportCell extends RoomDoodleCell {
  status: keyof typeof DOODLE_CELL_LABELS
  reason: string
  name: string
  color: string
  meaning?: string
  terrain: string
}

export const quarterDoodleNotice = '쿼터뷰 방은 낙서를 그림과 배치 초안의 참고로만 씁니다. 벽 세트로 옮기는 기능은 다음 단계입니다.'

export function roomDoodleCoordinateProblem(map: RoomPlacement, { doodle }: RoomDoodleSnapshot): string | undefined {
  if (map.view === 'quarter') return quarterDoodleNotice
  if (map.view !== doodle.view) return '보낸 낙서의 시점과 현재 방의 시점이 다릅니다.'
  if (map.size[0] !== doodle.size[0] || map.size[1] !== doodle.size[1]) return '보낸 낙서의 칸 수와 현재 방의 칸 수가 다릅니다.'
  if (map.tileSize !== doodle.tileSize) return '보낸 낙서와 현재 방에서 한 칸의 픽셀 크기가 다릅니다.'
}

function roomDoodleProtectedCells(map: RoomPlacement, footprints: Readonly<Record<string, Point>>): Map<string, string> {
  const protectedCells = new Map<string, string>()
  for (const prop of map.props) {
    const [cols, rows] = Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : [1, 1]
    for (let y = prop.y; y < Math.min(map.size[1], prop.y + rows); y++) {
      for (let x = prop.x; x < Math.min(map.size[0], prop.x + cols); x++) {
        protectedCells.set(mapCellKey({ x, y }), '프롭 발판')
      }
    }
  }
  for (const cell of map.terrainEdits ?? []) protectedCells.set(mapCellKey(cell), '05 또는 방 편집에서 고친 지형')
  for (const cell of map.passEdits) protectedCells.set(mapCellKey(cell), '직접 지정한 통행')
  map.walls.forEach((row, y) => row.forEach((wall, x) => {
    if (wall !== null) protectedCells.set(mapCellKey({ x, y }), '벽이 이미 있음')
  }))
  for (const { cell: [x, y] } of map.exits) protectedCells.set(mapCellKey({ x, y }), '출구가 이미 있음')
  for (const { at } of map.actors) {
    const cell = mapCellAt(map, at[0], at[1] - (map.view === 'side' ? 0.5 : 0))
    if (cell) protectedCells.set(mapCellKey({ x: cell[0], y: cell[1] }), '캐릭터 자리')
  }
  return protectedCells
}

export function roomDoodleImportCells(map: RoomPlacement, snapshot: RoomDoodleSnapshot,
  footprints: Readonly<Record<string, Point>>): RoomDoodleImportCell[] {
  if (roomDoodleCoordinateProblem(map, snapshot)) return []
  const { doodle } = snapshot
  const protectedCells = roomDoodleProtectedCells(map, footprints)
  const materials = new Map(map.terrains.map(({ id, name }) => [id, name]))
  const palette = new Map([
    ...ROOM_DOODLE_STRUCTURES,
    ...doodle.terrains.map(({ id, name, color }) => ({ key: id, name, color }))
  ].map(({ key, name, color }) => [key, { name, color }]))
  return doodle.cells.map((cell) => {
    const { x, y, key } = cell
    const { name, color } = palette.get(key) ?? { name: key, color: '#cccccc' }
    const entry = { ...cell, name, color, meaning: doodle.meanings[key], terrain: materials.get(map.terrain[y][x]) ?? map.terrain[y][x] }
    const protection = protectedCells.get(mapCellKey(cell))
    if (protection) return { ...entry, status: 'kept', reason: protection }
    if (key === 'structure:entrance') return { ...entry, status: 'review', reason: map.pass[y][x] === '.' ? '출구를 놓을 위치' : '현재 통행이 열려 있지 않은 출입구' }
    if (key === 'structure:hole' && map.view === 'side') return { ...entry, status: 'review', reason: '옆모습 구멍의 통행 방식 확인' }
    if (key === 'structure:wall' || key === 'structure:hole') {
      return map.pass[y][x] === '.' ? { ...entry, status: 'available', reason: '통행을 막을 수 있는 빈 칸' }
        : { ...entry, status: 'kept', reason: map.pass[y][x] === '=' ? '기존 발판' : '통행이 이미 막힘' }
    }
    return { ...entry, status: 'review', reason: materials.has(key) ? '보낸 재질과 현재 재질 비교' : '현재 재질 없음' }
  })
}
