// 「저장한 방 N판」: 방 편집기가 판마다 남기는 방 모습.
// 파일은 방 작업 폴더의 room-versions/index.json과 room-versions/<판>.json이며,
// room-checks.json처럼 방 작업 내용(revision)에 들어가지 않습니다.
import { isRecord } from '../validators'
import type { RoomPlayCheck } from './roomChecks'
import type { RoomPictureImage, RoomPlacement, RoomScene } from './room'

export interface RoomVersionRecord {
  /** 판 번호(1부터). 한 번 쓴 번호는 다시 쓰지 않습니다. */
  version: number
  /** ISO 시각 */
  savedAt: string
  /** 그때의 방 그림: 이름(id)마다 파일의 sha256. 그림은 room-versions/pictures/<sha256>.png에 있습니다. 그림을 남기기 전의 판에는 없습니다. */
  pictures?: Record<string, string>
}

export interface RoomVersionsFile {
  schemaVersion: 1
  versions: RoomVersionRecord[]
  /** 게임에 들어 있는 판. 판 번호를 매기기 전에 넣은 방이면 없습니다. */
  inGame?: number
}

export interface RoomVersionEntry extends RoomVersionRecord {
  check?: RoomPlayCheck
}

/** 편집기가 보는 판 목록. `versions`는 새 판이 앞입니다. */
export interface RoomVersions {
  versions: RoomVersionEntry[]
  inGame?: number
  /** 가장 새 판의 방 모습. 작업 파일과 견줍니다. */
  latest?: RoomPlacement
  /** 가장 새 판을 저장한 뒤 파일이 바뀐 방 그림의 그때 모습. 남긴 그림을 읽을 수 없으면 null입니다. */
  oldPictures?: Record<string, RoomPictureImage | null>
  /** 다음에 저장하면 붙을 판 번호 */
  next: number
}

export type RoomVersionSave = { ok: true; versions: RoomVersions } | { ok: false; message: string }
export type RoomVersionTry = {
  ok: true; scene: RoomScene; version: number; versions: RoomVersions
  /** The game had no main scene: this room's scene became it (Godot's ▶ opens it). */
  mainSceneSet?: true
} | { ok: false; message: string }
/** 게임 시작 방: the game's main scene (Godot's ▶, the exported game) is this room. */
export interface RoomStartState {
  /** The game starts in this room's published scene. */
  start: boolean
  /** The game starts in an older 「Godot에서 해 보기」 scene of this room: its version. */
  tried?: number
  /** Why 「게임 시작 방으로 정하기」 cannot be used for this room. */
  blocked?: string
}
export type RoomStartSet = { ok: true; state: RoomStartState } | { ok: false; message: string; chosen?: string }
export type RoomCheckMark = { opened: true } | { tried: 'ok' } | { tried: 'problem'; note: string }

export const roomVersionsFolder = (room: string): string => `art/make/${room}/room-versions`
export const emptyRoomVersions: RoomVersionsFile = { schemaVersion: 1, versions: [] }
/** 판의 방 모습은 새 판부터 이만큼만 남깁니다. 게임에 든 판은 늘 남깁니다. */
export const ROOM_VERSION_SNAPSHOTS = 20
export const ROOM_TRY_NOTE_MAX = 200

const versionNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1

/** 읽을 수 없는 파일이나 항목은 버립니다. */
export function parseRoomVersions(raw: unknown): RoomVersionsFile {
  if (!isRecord(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.versions)) return emptyRoomVersions
  const byVersion = new Map<number, RoomVersionRecord>()
  for (const item of raw.versions as unknown[]) {
    if (!isRecord(item) || !versionNumber(item.version) || typeof item.savedAt !== 'string') continue
    const pictures = isRecord(item.pictures) ? Object.entries(item.pictures)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && /^[a-f0-9]{64}$/.test(entry[1])) : []
    byVersion.set(item.version, { version: item.version, savedAt: item.savedAt, ...(pictures.length && { pictures: Object.fromEntries(pictures) }) })
  }
  const versions = [...byVersion.values()].sort((a, b) => a.version - b.version)
  return versionNumber(raw.inGame) && byVersion.has(raw.inGame)
    ? { schemaVersion: 1, versions, inGame: raw.inGame } : { schemaVersion: 1, versions }
}

/** 판을 견줄 때 보지 않는 값: 저장할 때마다 다시 계산하거나 게임에 넣으면서 지우는 기록. */
function comparable(map: RoomPlacement): unknown {
  const { wallPieceOverrides, nextOrder, resizeChanges, propPassageMigrated, terrainMigratedFrom, terrainMigrationCount,
    passCheck, ...rest } = map
  return rest
}

/** Key order differs between the editor's room and the one read back from a file. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => key === 'singleBackground' || value[key] === undefined ? [] : [[key, sorted(value[key])]]))
}

export function sameRoomVersion(a: RoomPlacement, b: RoomPlacement): boolean {
  return JSON.stringify(sorted(comparable(a))) === JSON.stringify(sorted(comparable(b)))
}

function gridChanges(a: readonly (readonly unknown[])[] | readonly string[], b: readonly (readonly unknown[])[] | readonly string[]): number {
  let count = 0
  const rows = Math.max(a.length, b.length)
  for (let y = 0; y < rows; y++) {
    const left = a[y] ?? [], right = b[y] ?? []
    const columns = Math.max(left.length, right.length)
    for (let x = 0; x < columns; x++) if (left[x] !== right[x]) count++
  }
  return count
}

/** How many entries of a list changed: entries of one side with no equal entry left on the other, the larger side counted,
 * so a removal, an addition or an edit is one each wherever in the list it is. */
function entryChanges(a: readonly unknown[], b: readonly unknown[]): number {
  const left = new Map<string, number>()
  for (const entry of a) {
    const key = JSON.stringify(sorted(entry))
    left.set(key, (left.get(key) ?? 0) + 1)
  }
  let added = 0
  for (const entry of b) {
    const key = JSON.stringify(sorted(entry))
    const count = left.get(key) ?? 0
    if (count > 0) left.set(key, count - 1)
    else added++
  }
  const removed = [...left.values()].reduce((sum, count) => sum + count, 0)
  return Math.max(removed, added)
}

/** The room's own settings, counted as 「방 설정」 apart from what is placed and painted. */
const ROOM_SETTINGS = ['size', 'tileSize', 'view', 'brightness', 'brightOutside', 'footShadows', 'shadowLift', 'touchPickup', 'flatShadows', 'hazard', 'backdrop', 'rest', 'music', 'ambience', 'pickupSound', 'wallSets', 'seed', 'designBackground',
  'terrainReviewSettings', 'heightStep'] as const

/** W84 layer mode: turned on or off, or the terrains both versions have in a different order (a new terrain alone is not). */
type LayerOrder = Pick<RoomPlacement, 'terrainOrder'>

export function roomLayerChange(before: LayerOrder, after: LayerOrder): string | undefined {
  if (!before.terrainOrder || !after.terrainOrder) {
    return before.terrainOrder ? '층으로 겹쳐 그리기 끔' : after.terrainOrder ? '층으로 겹쳐 그리기 켬' : undefined
  }
  const both = new Set(before.terrainOrder.filter((id) => after.terrainOrder!.includes(id)))
  const kept = (order: string[]) => order.filter((id) => both.has(id)).join('\n')
  return kept(before.terrainOrder) !== kept(after.terrainOrder) ? '층 순서 바뀜' : undefined
}

// A room without heights is all ground level, so raising a few cells counts only those.
const levels = (map: RoomPlacement): string[][] => map.version === 3
  ? map.heights.map((row) => [...row]) : map.terrain.map((row) => [...row].map(() => '0'))

/** 판 뒤로 고친 곳을 종류별로: 놓은 것 하나, 칸 하나를 한 건으로, 방 설정이 바뀌었으면 한 건을 따로 셉니다. */
export function roomChanges(before: RoomPlacement, after: RoomPlacement): { kind: string; count: number; text?: string }[] {
  if (sameRoomVersion(before, after)) return []
  const v3 = before.version === 3 || after.version === 3
  const field = (map: RoomPlacement, key: typeof ROOM_SETTINGS[number]) => JSON.stringify(sorted((map as unknown as Record<string, unknown>)[key]) ?? null)
  const layers = roomLayerChange(before, after)
  const changes: { kind: string; count: number; text?: string }[] = [
    { kind: '캐릭터', count: entryChanges(before.actors, after.actors) },
    { kind: '소품', count: entryChanges(before.props, after.props) },
    { kind: '아이템', count: entryChanges(before.items ?? [], after.items ?? []) },
    { kind: '이펙트', count: entryChanges(before.effects ?? [], after.effects ?? []) },
    { kind: '목표', count: JSON.stringify(sorted([before.goal, before.task, before.waveWaitMs])) === JSON.stringify(sorted([after.goal, after.task, after.waveWaitMs])) ? 0 : 1 },
    { kind: '출입구', count: entryChanges(before.exits, after.exits) },
    { kind: '방 그림', count: entryChanges(before.pictures ?? [], after.pictures ?? []) },
    { kind: '통행 칸', count: entryChanges(before.passEdits, after.passEdits) },
    { kind: '지형 종류', count: entryChanges(before.terrains, after.terrains) },
    { kind: '타일셋', count: entryChanges(before.tilesets, after.tilesets) },
    { kind: '지형 칸', count: gridChanges(before.terrain, after.terrain) },
    { kind: '벽 칸', count: gridChanges(before.walls, after.walls) },
    { kind: '높이 칸', count: v3 ? gridChanges(levels(before), levels(after)) : 0 },
    { kind: '계단', count: v3 ? entryChanges(before.version === 3 ? before.stairs : [], after.version === 3 ? after.stairs : []) : 0 },
    { kind: '방 설정', count: ROOM_SETTINGS.some((key) => field(before, key) !== field(after, key)) ? 1 : 0 },
    { kind: '층', count: layers ? 1 : 0, text: layers }
  ].filter(({ count }) => count > 0)
  // Anything the lists, grids and settings above did not explain still makes the version differ.
  return changes.length ? changes : [{ kind: '방 설정', count: 1 }]
}

/** 판 뒤로 고친 곳의 수: 놓은 것 하나, 칸 하나, 방 설정 하나를 한 건으로 셉니다. */
export function roomChangeCount(before: RoomPlacement, after: RoomPlacement): number {
  return roomChanges(before, after).reduce((sum, { count }) => sum + count, 0)
}

/** 「캐릭터 1 · 출입구 1 · 지형 칸 4」 */
export function roomChangeSummary(before: RoomPlacement, after: RoomPlacement): string {
  return roomChanges(before, after).map(({ kind, count, text }) => text ?? `${kind} ${count}`).join(' · ')
}
