import { GAME_GENRES, isGameGenre, type GameGenre } from './gameGenre'
import type { CameraView } from './maker/kinds'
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

export type OpenDelivery =
  | { gameId: string; assetId: string; exportVersion: number }
  | { screen: 'game'; gameId: string; room?: { name: string; registered: boolean } }
  | NewGameRequest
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
