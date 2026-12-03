import { parseManifest } from '../../shared/maker/files'
import { mapCellKey, writeMapOutput } from '../../shared/maker/map'
import type { Point } from '../../shared/maker/projection'
import type { RoomPlacement } from '../../shared/maker/room'
import { roomDoodleApplied, roomDoodleCoordinateProblem, roomDoodleImportCells, roomDoodleSourceID, type RoomDoodleImport, type RoomDoodleProtection } from '../../shared/maker/roomDoodleImport'
import { roomDoodleInBounds } from '../../shared/maker/roomDoodle'
import { isRecord } from '../../shared/validators'
import { registrationBytes } from '../assets/registrationOutput'
import { sha256 } from '../infra/jsonStore'
import { readRoomDoodleRequestFiles } from './roomDoodle'
import type { MakeStore } from './ports'

export function readRoomDoodleImport(game: string, store: MakeStore, name: string, maker: string): RoomDoodleImport | undefined {
  try {
    const bytes = registrationBytes(game, `${maker}/requests/manifest.json`)
    if (!bytes) return
    const raw: unknown = JSON.parse(bytes.toString('utf8'))
    if (isRecord(raw) && !Object.hasOwn(raw, 'roomDoodle')) return
    const parsed = parseManifest(raw)
    if (!parsed.ok) return { reason: '보낸 낙서 판을 확인할 수 없습니다. 요청 목록 파일을 확인하세요.' }
    const manifest = parsed.value
    const attachment = manifest.roomDoodle
    if (!attachment) return
    const revision = attachment.revision
    const status = store.readStatus(name)
    const manifestSha256 = sha256(bytes)
    if (manifest.char !== name || status?.char !== name || status.manifestSha256 !== manifestSha256) {
      return { revision, reason: '요청 목록이 05 배치 초안에 쓰인 요청과 다릅니다.' }
    }
    if (status.steps['05-map']?.state !== 'done') {
      return { revision, reason: '05 배치 초안을 확정한 뒤 보낸 판을 가져올 수 있습니다.' }
    }
    try {
      const { snapshot } = readRoomDoodleRequestFiles(store, name, attachment)
      return { snapshot, manifestSha256, ...readPixelEdits(game, maker, snapshot.doodle.size) }
    } catch {
      return { revision, reason: '보낸 낙서나 배치 참고 그림 파일이 없거나 저장한 내용과 다릅니다.' }
    }
  } catch {
    return { reason: '보낸 낙서 판을 확인할 수 없습니다. 요청 목록과 진행 기록을 확인하세요.' }
  }
}

function readPixelEdits(game: string, maker: string, size: Point): RoomDoodleProtection {
  try {
    const bytes = registrationBytes(game, `${maker}/02-pixel/terrain.json`)
    if (!bytes) return {}
    const value: unknown = JSON.parse(bytes.toString('utf8'))
    if (!isRecord(value) || value.version !== 1 || (value.edits !== undefined && !Array.isArray(value.edits))) throw new Error()
    const pixelEdits: NonNullable<RoomDoodleProtection['pixelEdits']> = []
    for (const cell of value.edits ?? []) {
      if (!isRecord(cell) || typeof cell.x !== 'number' || typeof cell.y !== 'number' ||
          typeof cell.terrain !== 'string' || !roomDoodleInBounds({ x: cell.x, y: cell.y }, size)) throw new Error()
      pixelEdits.push({ x: cell.x, y: cell.y })
    }
    return { pixelEdits }
  } catch {
    return { protectionProblem: '02에서 고친 지형을 확인할 수 없습니다. 02 칸 색상표를 확인하세요.' }
  }
}

/** Check every new contribution immediately before writing the working placement. */
export function checkRoomDoodleApplication(game: string, store: MakeStore, name: string, maker: string,
  previous: RoomPlacement, next: RoomPlacement, readFootprints: () => Readonly<Record<string, Point>>, resized = false,
  restorePass: RoomPlacement['passEdits'] = []): boolean {
  const applied = next.doodleApplied
  if (!applied) return false
  const old = previous.doodleApplied
  const sameSource = roomDoodleSourceID(old) === roomDoodleSourceID(applied)
  const oldPass = new Set(sameSource ? old?.pass.map(mapCellKey) : [])
  const oldExits = new Map(sameSource ? old?.exits.map(({ id, cell }) => [id, cell.join()]) : [])
  const pass = applied.pass.filter((cell) => !oldPass.has(mapCellKey(cell)))
  const oldExitCells = new Set(oldExits.values())
  const exits = applied.exits.filter(({ cell }) => !oldExitCells.has(cell.join()))
  if (!pass.length && !exits.length) return false

  const source = readRoomDoodleImport(game, store, name, maker)
  const changed = '보낸 낙서 또는 적용할 칸이 달라졌습니다. 방을 다시 열어 확인하세요.'
  if (!source || !('snapshot' in source) || roomDoodleSourceID(roomDoodleApplied(source)) !== roomDoodleSourceID(applied) ||
      roomDoodleCoordinateProblem(resized ? next : previous, source.snapshot)) throw new Error(changed)
  const footprints = readFootprints()
  const expected = new Map(restorePass.map((cell) => [mapCellKey(cell), cell.pass]))
  const saved = new Map(previous.passEdits.map((cell) => [mapCellKey(cell), cell.pass]))
  const restored = new Set<string>()
  for (const cell of pass) {
    const at = mapCellKey(cell)
    if (!expected.has(at)) continue
    if (saved.get(at) !== expected.get(at)) throw new Error(changed)
    restored.add(at)
  }
  // Only the explicit paint being undone is ignored when checking for protected cells.
  const candidate = restored.size
    ? { ...previous, passEdits: previous.passEdits.filter((cell) => !restored.has(mapCellKey(cell))) }
    : previous
  const cells = new Map(roomDoodleImportCells(writeMapOutput(candidate, footprints), source.snapshot, footprints, source).map((cell) => [mapCellKey(cell), cell]))
  const marks = new Map(source.snapshot.doodle.cells.map((cell) => [mapCellKey(cell), cell.key]))
  // A history entry can restore the attribution of a block the user repainted.
  let addedBlock = false
  for (const cell of pass) {
    const at = mapCellKey(cell)
    const key = marks.get(at)
    if (resized || saved.get(at) === 'block') {
      if (key !== 'structure:wall' && !(key === 'structure:hole' && next.view === 'top-down')) throw new Error(changed)
    } else {
      if (cells.get(at)?.status !== 'available') throw new Error(changed)
      addedBlock = true
    }
  }
  for (const { cell: [x, y] } of exits) {
    const at = mapCellKey({ x, y })
    if (resized ? marks.get(at) !== 'structure:entrance' : cells.get(at)?.action !== 'exit') throw new Error(changed)
  }
  return addedBlock
}
