// 방 판마다 Godot에서 확인한 기록(「장면 열었음」, 「직접 해 봄」).
// 방 편집기가 쓰고, 방 목록이 읽습니다. 파일은 방 작업 폴더의 room-checks.json이며
// 방 작업 내용(revision)에 들어가지 않아 기록을 남겨도 편집 충돌이 나지 않습니다.
import { isRecord } from '../validators'

export type RoomTryResult = 'ok' | 'problem'

export interface RoomTry {
  result: RoomTryResult
  /** 문제 있음일 때 한 줄 메모. 문제 없음이면 빈 문자열. */
  note: string
  /** ISO 시각 */
  at: string
}

export interface RoomPlayCheck {
  /** 저장한 방의 판 번호(1부터). 방 편집기의 「저장한 방 N판」과 같은 수. */
  version: number
  /** 앱이 Godot에서 이 판의 장면을 연 마지막 ISO 시각 */
  sceneOpenedAt?: string
  /** 사용자가 남긴 마지막 「직접 해 봄」 */
  tried?: RoomTry
}

export interface RoomChecksFile {
  schemaVersion: 1
  checks: RoomPlayCheck[]
}

export const roomChecksFileName = 'room-checks.json'

/** 게임 폴더 기준 상대 경로 */
export function roomChecksPath(room: string): string {
  return `art/make/${room}/${roomChecksFileName}`
}

export const emptyRoomChecks: RoomChecksFile = { schemaVersion: 1, checks: [] }

function parseTry(value: unknown): RoomTry | undefined {
  if (!isRecord(value)) return undefined
  if (value.result !== 'ok' && value.result !== 'problem') return undefined
  if (typeof value.at !== 'string') return undefined
  return { result: value.result, note: typeof value.note === 'string' ? value.note : '', at: value.at }
}

function parseCheck(value: unknown): RoomPlayCheck | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.version !== 'number' || !Number.isSafeInteger(value.version) || value.version < 1) return undefined
  const check: RoomPlayCheck = { version: value.version }
  if (typeof value.sceneOpenedAt === 'string') check.sceneOpenedAt = value.sceneOpenedAt
  const tried = parseTry(value.tried)
  if (tried) check.tried = tried
  return check
}

/** 읽을 수 없는 파일이나 항목은 버리고 빈 기록으로 봅니다. */
export function parseRoomChecks(raw: unknown): RoomChecksFile {
  if (!isRecord(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.checks)) return emptyRoomChecks
  const byVersion = new Map<number, RoomPlayCheck>()
  for (const item of raw.checks) {
    const check = parseCheck(item)
    if (check) byVersion.set(check.version, check)
  }
  return { schemaVersion: 1, checks: [...byVersion.values()].sort((a, b) => a.version - b.version) }
}

/** 방 목록 「Godot에서 확인한 판」 열: 기록이 있는 가장 높은 판. 없으면 null. */
export function latestRoomCheck(file: RoomChecksFile): RoomPlayCheck | null {
  for (let i = file.checks.length - 1; i >= 0; i -= 1) {
    const check = file.checks[i]
    if (check.sceneOpenedAt || check.tried) return check
  }
  return null
}
