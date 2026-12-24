import { GAME_GENRES, isGameGenre, type GameGenre } from './gameGenre'
import type { CameraView } from './maker/kinds'
import type { Point } from './maker/projection'
import { isRecord } from './validators'

/** 기획판이 보낸 「새 게임」. 만드는 것은 사람이 확인 화면에서 누른다. */
export interface NewGameRequest {
  screen: 'new-game'
  /** 아직 없는 폴더의 전체 경로. */
  folder: string
  name: string
  size: [number, number]
  view: keyof typeof PLAN_VIEWS
  genre?: GameGenre
  plan: { id: string }
}

/** 기획판이 보낸 「빈 방」. `piece`는 기획의 조각이고, 문의 양 끝은 `rooms`의 piece. */
export interface NewRoomsRequest {
  screen: 'new-rooms'
  folder: string
  plan: { id: string }
  rooms: {
    piece: string; name: string; size?: [number, number]; start?: boolean
    /** 게임 지도에서 방의 왼쪽 위(픽셀). */
    at?: [number, number]
    /** 이미 있는 방의 폴더: 만들지 않고 문만 잇는다. */
    room?: string
  }[]
  doors: { a: string; b: string }[]
}

/** What a 「빈 방」 request comes to in this game, for the person to confirm. Names, not folders. */
export interface PlannedRooms {
  screen: 'new-rooms'
  gameId: string
  game: string
  request: NewRoomsRequest
  make: { piece: string; name: string; size: Point; start?: true }[]
  /** Rooms the game has already: only doors are added. */
  join: { piece: string; name: string; room: string }[]
  doors: { a: string; b: string }[]
  /** Doors that find no place in the rooms as they are: the person puts these in the room. */
  byHand: { a: string; b: string }[]
  /** Doors asked for between rooms that already lead to each other. */
  joined: number
}

/** `notes`: what could not be done as asked. */
export type PlannedRoomsResult = { made: number; doors: number; notes: string[] } | { problem: string }

export type OpenDelivery =
  | { gameId: string; assetId: string; exportVersion: number }
  | { screen: 'game'; gameId: string; room?: { name: string; registered: boolean } }
  | NewGameRequest
  | PlannedRooms
  | { problem: string }

/** Both closing the app and opening an external request wait this long for outstanding saves. */
export const FLUSH_SAVES_MS = 3000

export const PLAN_VIEWS = { side: 'side', top: 'top-down', angled: 'quarter' } as const satisfies Record<string, CameraView>

export const SCREEN_SIZE = { min: 64, max: 4096 }
export const isScreenSize = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 &&
  value.every((side) => Number.isInteger(side) && side >= SCREEN_SIZE.min && side <= SCREEN_SIZE.max)

/** 한 줄 글, 앞뒤 빈칸 없이 1~max자. */
export const isLine = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value === value.trim() && value.length > 0 && value.length <= max && !/\p{Cc}/u.test(value)

export const isPlan = (value: unknown): value is { id: string } => isRecord(value) && isLine(value.id, 100)

/** 폴더 이름까지 적힌 전체 경로. */
export const isFolder = (value: unknown): value is string => typeof value === 'string' && /^\/.*[^/]/.test(value) && !/\p{Cc}/u.test(value)

/** 받을 수 없는 까닭, 또는 받을 수 있으면 null. */
export function newGameProblem(value: Record<string, unknown>): string | null {
  const { folder, name, size, view, genre, plan } = value
  if (!isFolder(folder)) return '새 게임을 만들 폴더의 전체 경로가 없습니다.'
  if (!isLine(name, 80)) return '새 게임의 이름은 한 줄, 1~80자여야 합니다.'
  if (!isScreenSize(size)) return `새 게임의 화면 크기는 가로와 세로 모두 ${SCREEN_SIZE.min}~${SCREEN_SIZE.max}의 정수여야 합니다.`
  if (typeof view !== 'string' || !Object.hasOwn(PLAN_VIEWS, view)) return '새 게임의 시점은 옆, 위, 비스듬히 가운데 하나여야 합니다.'
  if (genre !== undefined && !isGameGenre(genre)) return '새 게임의 장르를 알 수 없습니다.'
  if (genre !== undefined && GAME_GENRES[genre].view !== PLAN_VIEWS[view as NewGameRequest['view']]) return '새 게임의 장르와 시점이 서로 맞지 않습니다.'
  if (!isPlan(plan)) return '어느 기획에서 온 요청인지 적혀 있지 않습니다.'
  return null
}

const isPoint = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(Number.isSafeInteger)

export function newRoomsProblem(value: Record<string, unknown>): string | null {
  const { folder, plan, rooms, doors } = value
  if (!isFolder(folder)) return '방을 만들 게임 폴더의 전체 경로가 없습니다.'
  if (!isPlan(plan)) return '어느 기획에서 온 요청인지 적혀 있지 않습니다.'
  if (!Array.isArray(rooms) || rooms.length < 1 || rooms.length > 100 || !rooms.every(isRecord)) return '만들 방은 1~100개여야 합니다.'
  for (const { piece, name, size, at, start, room } of rooms) {
    if (!isLine(piece, 100)) return '기획의 어느 조각인지 적히지 않은 방이 있습니다.'
    if (!isLine(name, 80)) return '방의 이름은 한 줄, 1~80자여야 합니다.'
    if (size !== undefined && !isScreenSize(size)) return `「${name}」의 크기는 가로와 세로 모두 ${SCREEN_SIZE.min}~${SCREEN_SIZE.max}의 정수여야 합니다.`
    if (at !== undefined && !isPoint(at)) return `「${name}」의 자리는 정수 둘이어야 합니다.`
    if (start !== undefined && typeof start !== 'boolean') return `「${name}」이 시작하는 방인지 읽을 수 없습니다.`
    if (room !== undefined && !isLine(room, 100)) return `「${name}」에 이은 방의 폴더 이름을 읽을 수 없습니다.`
  }
  const pieces = new Set(rooms.map(({ piece }) => piece))
  if (pieces.size !== rooms.length) return '같은 조각의 방이 두 번 들어 있습니다.'
  if (rooms.filter(({ start }) => start).length > 1) return '시작하는 방이 둘 이상입니다.'
  if (!Array.isArray(doors) || doors.length > 500 || !doors.every(isRecord)) return '이을 문을 읽을 수 없습니다.'
  if (doors.some(({ a, b }) => a === b || !pieces.has(a) || !pieces.has(b))) return '문의 양 끝이 요청에 든 서로 다른 두 방이 아닙니다.'
  return null
}
