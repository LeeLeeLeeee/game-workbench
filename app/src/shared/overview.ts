import type { QueuePosition } from './agents'
// 에셋 목록 (2026-11-14): every made asset by where it is, read with the same rules as 할 일, and the
// assets already in the game. No pictures here: cards load their thumbnail one by one (assetThumb).
import type { MapSettings } from './maker/map'
import type { RoomPlayCheck } from './maker/roomChecks'
import type { ReadyAssetKind } from './maker/kinds'
import { numberedRoomName } from './maker/room'

/**
 * 작성 중 is a request not saved yet. The other states follow 할 일, with queued runs shown as 대기
 * and stopped runs shown as 문제 있음.
 */
export type MakeOverviewState = 'review' | 'running' | 'queued' | 'idle' | 'stopped' | 'draft' | 'moved'

export const MAKE_OVERVIEW_STATES: readonly { id: MakeOverviewState; label: string; section: string }[] = [
  { id: 'review', label: '내 차례', section: '내 차례' },
  { id: 'running', label: '작업 중', section: '작업 중' },
  { id: 'queued', label: '대기', section: '작업 중' },
  { id: 'idle', label: '실행 기다림', section: '실행 기다림' },
  { id: 'stopped', label: '문제 있음', section: '문제 있음' },
  { id: 'draft', label: '작성 중', section: '작성 중' },
  { id: 'moved', label: 'aixel로 옮김', section: 'aixel로 옮김' }
]

export interface RoomOverview {
  setup: Pick<MapSettings, 'view' | 'size'> | null
  check: RoomPlayCheck | null
  /** The saved version in the game and its own check, when the game has a numbered version. */
  inGame?: { version: number; check: RoomPlayCheck | null }
  /** The newest saved version, newer than `inGame` when one was saved after putting the room in the game. */
  latest?: number
  /** Unpublished edits, as shown on 할 일. */
  pending?: number
  /** The game starts in this room (its main scene); `tried` when that is an older 「Godot에서 해 보기」 scene of it. */
  start?: { tried?: number }
  /** The room in the game still has a stand-in character or item (standin.ts). */
  standin?: true
}

export function roomPendingNote(changes?: number, latest?: number, inGame?: number): string | null {
  if (changes) return `바뀐 ${changes}건 · 게임에 넣기 전`
  return latest !== undefined && inGame !== undefined && latest > inGame ? `방 판 ${latest} · 게임 반영 전` : null
}

export interface MakeOverviewRow {
  char: string
  title: string
  /** null when spec.json cannot be read. */
  kind: ReadyAssetKind | null
  /** The stage it is at (디자인, 픽셀 그림 …), or null. */
  stage: string | null
  state: MakeOverviewState
  /** The same line as on 할 일 (what to decide, what the agent does, why it stopped). */
  task: string
  /** TodoItem.next: the step the task ends with, shown first on the card. */
  next?: string
  updatedAt: string
  /** 대기: queue positions within this game and overall, or null. */
  queued: QueuePosition | null
  /** A registered asset of the same name exists: shown on this one card, not as a second one. */
  inGame: boolean
  registeredRoom?: boolean
  room?: RoomOverview
}

export interface RegisteredOverviewRow {
  name: string
  title: string
  kind: ReadyAssetKind
  /** 동작 3개 · 96×84 … */
  detail: string
  rigLabel?: string
  /** New animations waiting on 할 일 for this asset. */
  reviews: number
  /** New animations an agent is making now (할 일's 작업 중, not 대기). */
  working: number
  /** Put in the game by a make of this game, whose make page (관절·부위 다시 요청) opens from the asset. */
  made: boolean
  aixelManaged?: true
  /** The map maker has a design stage that can be opened from the picture tab. */
  mapDesign?: true
  room?: RoomOverview
  /** Motions still played with their 모형 (W201), a direction counted as its motion. */
  models?: string[]
}

export interface AssetOverview {
  gameId: string
  makes: MakeOverviewRow[]
  registered: RegisteredOverviewRow[]
  sounds?: import('./sounds').SoundEntry[]
  migrationWarnings?: { id: string; reason: string }[]
  /** null: no registered asset folder set; made assets still work. */
  characterDir: string | null
  dirExists: boolean
}

/** What 실행 파일로 내보내기 takes, from the asset list: the start room, how many rooms are in the game, and the rooms
 * with a saved version newer than the one in the game (the export leaves that version out). */
export interface ExportRooms {
  start: { name: string; title: string; tried?: number } | null
  count: number
  behind: { name: string; title: string; inGame: number; latest: number }[]
  /** Rooms that go out with a stand-in character. */
  standins: { name: string; title: string }[]
}

export function exportRoomChoices(overview: Pick<AssetOverview, 'makes' | 'registered'>) {
  return [
    ...overview.registered.filter((row) => row.kind === 'map').map((row) => ({ name: row.name, registered: true, title: row.title, room: row.room })),
    ...overview.makes.filter((row) => row.kind === 'map' && row.inGame).map((row) => ({ name: row.char, registered: false, title: row.title, room: row.room }))
  ]
}

export function exportRooms(overview: Pick<AssetOverview, 'makes' | 'registered'>): ExportRooms {
  const rooms = exportRoomChoices(overview)
  const start = rooms.find(({ room }) => room?.start)
  return {
    start: start ? { name: start.name, title: start.title, ...(start.room?.start?.tried !== undefined ? { tried: start.room.start.tried } : {}) } : null,
    count: rooms.length,
    standins: rooms.flatMap(({ name, title, room }) => room?.standin ? [{ name, title }] : []),
    behind: rooms.flatMap(({ name, title, room }) => room?.inGame && room.latest !== undefined && room.latest > room.inGame.version
      ? [{ name, title, inGame: room.inGame.version, latest: room.latest }] : [])
  }
}

/** Characters that would go into the exported game with 모형 motions. */
export const exportModels = (overview: Pick<AssetOverview, 'registered'>) =>
  overview.registered.flatMap(({ name, title, models }) => models ? [{ name, title, motions: models }] : [])

/** 「큰 종 아래 2」 when a listed room already has this name, else null. `except`: the room being edited itself. */
export function roomNameSuggestion(title: string, overview: Pick<AssetOverview, 'makes' | 'registered'>, except?: string): string | null {
  const name = title.trim()
  const titles = new Set([
    ...overview.makes.filter((row) => row.kind === 'map' && row.char !== except).map((row) => row.title),
    ...overview.registered.filter((row) => row.kind === 'map' && row.name !== except).map((row) => row.title)
  ])
  return name && titles.has(name) ? numberedRoomName(name, titles) : null
}
