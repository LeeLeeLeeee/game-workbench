import { placedFootprint } from './propFootprint'
import { isRecord } from '../validators'
import { mapCellAt, mapCellKey } from './map'
import type { Point } from './projection'
import type { RoomPlacement } from './room'
import { isRoomDoodleRef, isRoomDoodleStructure, ROOM_DOODLE_STRUCTURES, roomDoodleInBounds, type RoomDoodleCell, type RoomDoodleRef, type RoomDoodleSnapshot } from './roomDoodle'

type DoodlePoint = Pick<RoomDoodleCell, 'x' | 'y'>

export interface RoomDoodleProtection {
  pixelEdits?: DoodlePoint[]
  protectionProblem?: string
}

export interface RoomDoodleImportSource extends RoomDoodleProtection {
  snapshot: RoomDoodleSnapshot
  manifestSha256: string
}

export type RoomDoodleImport = RoomDoodleImportSource | { reason: string; revision?: number }

export interface RoomDoodleApplied {
  ref: RoomDoodleRef
  manifestSha256: string
  pass: DoodlePoint[]
  exits: { id: string; cell: Point }[]
}

export function roomDoodleSourceID(source: Pick<RoomDoodleApplied, 'ref' | 'manifestSha256'> | undefined): string | undefined {
  return source && `${source.ref.revision}:${source.ref.sha256}:${source.manifestSha256}`
}

export function roomDoodleApplied(source: RoomDoodleImportSource, previous?: RoomDoodleApplied): RoomDoodleApplied {
  const next = { ref: source.snapshot.ref, manifestSha256: source.manifestSha256, pass: [], exits: [] }
  return previous && roomDoodleSourceID(previous) === roomDoodleSourceID(next) ? previous : next
}

export function cleanRoomDoodleApplied(map: RoomPlacement, value: unknown): RoomDoodleApplied | undefined {
  if (!isRecord(value) || !isRoomDoodleRef(value.ref) || typeof value.manifestSha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(value.manifestSha256) || !Array.isArray(value.pass) || !Array.isArray(value.exits)) return
  const blocked = new Set(map.passEdits.filter(({ pass }) => pass === 'block').map(mapCellKey))
  const exits = new Map(map.exits.map((exit) => [exit.id, exit.cell]))
  const pass = new Map<string, DoodlePoint>()
  const appliedExits = new Map<string, RoomDoodleApplied['exits'][number]>()
  for (const entry of value.pass) {
    if (!isRecord(entry) || typeof entry.x !== 'number' || typeof entry.y !== 'number') continue
    const cell = { x: entry.x, y: entry.y }
    const key = mapCellKey(cell)
    if (roomDoodleInBounds(cell, map.size) && blocked.has(key) && map.pass[cell.y]?.[cell.x] === '#' &&
        map.walls[cell.y][cell.x] === null) pass.set(key, cell)
  }
  for (const entry of value.exits) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !Array.isArray(entry.cell) || entry.cell.length !== 2) continue
    const cell = exits.get(entry.id)
    if (cell && cell[0] === entry.cell[0] && cell[1] === entry.cell[1]) appliedExits.set(entry.id, { id: entry.id, cell })
  }
  return { ref: value.ref, manifestSha256: value.manifestSha256, pass: [...pass.values()], exits: [...appliedExits.values()] }
}

export const DOODLE_CELL_LABELS = {
  available: '적용 가능',
  review: '확인 필요',
  kept: '기존 값 유지',
  applied: '낙서에서 적용함',
  reference: '재질 참고'
} as const

export interface RoomDoodleImportCell extends RoomDoodleCell {
  status: keyof typeof DOODLE_CELL_LABELS
  reason: string
  name: string
  color: string
  meaning?: string
  terrain: string
  action?: 'exit' | 'side-pass'
}

export const quarterDoodleNotice = '쿼터뷰 방은 낙서를 그림과 배치 초안의 참고로만 씁니다. 벽 세트로 옮기는 기능은 다음 단계입니다.'

export function roomDoodleCoordinateProblem(map: RoomPlacement, { doodle }: RoomDoodleSnapshot): string | undefined {
  if (map.view === 'quarter') return quarterDoodleNotice
  if (map.view !== doodle.view) return '보낸 낙서의 시점과 현재 방의 시점이 다릅니다.'
  if (map.size[0] !== doodle.size[0] || map.size[1] !== doodle.size[1]) return '보낸 낙서의 칸 수와 현재 방의 칸 수가 다릅니다.'
  if (map.resizeChanges?.length) return '방 크기를 바꾼 기록이 있어 보낸 낙서의 칸과 맞출 수 없습니다.'
  if (map.tileSize !== doodle.tileSize) return '보낸 낙서와 현재 방에서 한 칸의 픽셀 크기가 다릅니다.'
}

function roomDoodleProtectedCells(map: RoomPlacement, footprints: Readonly<Record<string, Point>>, pixelEdits: DoodlePoint[]): Map<string, string> {
  const protectedCells = new Map<string, string>()
  for (const prop of map.props) {
    const [cols, rows] = placedFootprint(prop, Object.hasOwn(footprints, prop.name) ? footprints[prop.name] : undefined)
    for (let y = prop.y; y < Math.min(map.size[1], prop.y + rows); y++) {
      for (let x = prop.x; x < Math.min(map.size[0], prop.x + cols); x++) {
        protectedCells.set(mapCellKey({ x, y }), '소품 발판')
      }
    }
  }
  for (const cell of pixelEdits) protectedCells.set(mapCellKey(cell), '02에서 고친 지형')
  for (const cell of map.terrainEdits ?? []) protectedCells.set(mapCellKey(cell), '05 또는 방 편집에서 고친 지형')
  for (const cell of map.passEdits) protectedCells.set(mapCellKey(cell), '직접 지정한 통행')
  map.walls.forEach((row, y) => row.forEach((wall, x) => {
    if (wall !== null) protectedCells.set(mapCellKey({ x, y }), '벽이 이미 있음')
  }))
  for (const { cell: [x, y] } of map.exits) protectedCells.set(mapCellKey({ x, y }), '출입구가 이미 있음')
  for (const { at } of map.actors) {
    const cell = mapCellAt(map, at[0], at[1] - (map.view === 'side' ? 0.5 : 0))
    if (cell) protectedCells.set(mapCellKey({ x: cell[0], y: cell[1] }), '캐릭터 자리')
  }
  return protectedCells
}

export function roomDoodleImportCells(map: RoomPlacement, snapshot: RoomDoodleSnapshot,
  footprints: Readonly<Record<string, Point>>,
  protection: RoomDoodleProtection & { manifestSha256?: string } = {}): RoomDoodleImportCell[] {
  if (roomDoodleCoordinateProblem(map, snapshot)) return []
  const { doodle } = snapshot
  const protectedCells = roomDoodleProtectedCells(map, footprints, protection.pixelEdits ?? [])
  const unknownProp = map.props.some(({ name }) => !Object.hasOwn(footprints, name))
  const applied = map.doodleApplied
  const isSameDoodle = applied?.ref.sha256 === snapshot.ref.sha256 && applied.ref.revision === snapshot.ref.revision &&
    (protection.manifestSha256 === undefined || applied.manifestSha256 === protection.manifestSha256)
  const appliedPass = new Set(isSameDoodle ? applied.pass.map(mapCellKey) : [])
  const appliedExits = new Set(isSameDoodle ? applied.exits.map(({ cell }) => cell.join()) : [])
  const materials = new Map(map.terrains.map(({ id, name }) => [id, name]))
  const palette = new Map([
    ...ROOM_DOODLE_STRUCTURES,
    ...doodle.terrains.map(({ id, name, color }) => ({ key: id, name, color }))
  ].map(({ key, name, color }) => [key, { name, color }]))
  const marked = doodle.cells.filter(({ x, y, key }) => isRoomDoodleStructure(key) || key !== map.terrain[y][x])
  return marked.map((cell) => {
    const { x, y, key } = cell
    const { name, color } = palette.get(key) ?? { name: key, color: '#cccccc' }
    const entry = { ...cell, name, color, meaning: doodle.meanings[key], terrain: materials.get(map.terrain[y][x]) ?? map.terrain[y][x] }
    if (!isRoomDoodleStructure(key)) return { ...entry, status: 'reference',
      reason: materials.has(key) ? '보낸 재질과 현재 재질이 다릅니다.' : '현재 재질 없음' }
    const at = mapCellKey(cell)
    const kept = protectedCells.get(at)
    if (appliedPass.has(at) || appliedExits.has(at)) return { ...entry, status: 'applied', reason: '이 판에서 가져온 칸' }
    if (kept) return { ...entry, status: 'kept', reason: kept }
    const problem = protection.protectionProblem ?? (unknownProp ? '배치한 소품의 발판 크기를 확인할 수 없음' : undefined)
    if (problem) return { ...entry, status: 'review', reason: problem }
    if (key === 'structure:entrance') return map.pass[y][x] === '.'
      ? { ...entry, status: 'review', reason: '출입구를 놓을 위치', action: 'exit' }
      : { ...entry, status: 'review', reason: '현재 통행이 열려 있지 않은 출입구' }
    if (key === 'structure:hole' && map.view === 'side') return { ...entry, status: 'review', reason: '옆모습 구멍의 통행 방식 확인', action: 'side-pass' }
    return map.pass[y][x] === '.' ? { ...entry, status: 'available', reason: '통행을 막을 수 있는 빈 칸' }
      : { ...entry, status: 'kept', reason: map.pass[y][x] === '=' ? '기존 발판' : '통행이 이미 막힘' }
  })
}
