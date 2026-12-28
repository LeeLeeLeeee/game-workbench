import { libraryPaths } from './aixel/links'
import { realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { aixelEdition, aixelUuid } from './assets/aixelBundle'
import type { GameEntry } from '../shared/contracts/shell'
import { isFolder, isLine, newGameProblem, newRoomsProblem, type NewGameRequest, type NewRoomsRequest, type OpenDelivery } from '../shared/openRequest'
import { isRecord } from '../shared/validators'
import { canonicalFolder } from './gameIdentity'
import { mapRooms } from './maker/roomEditor'
import { sortPlannedRooms } from './maker/plannedRooms'
import { newGameFolderTaken } from './planned'

interface ImportRequest {
  screen: 'aixel-import'
  library: string
  gameId?: string
  assetId: string
  exportVersion: number
}

interface OpenGameRequest { screen: 'game'; folder: string; room?: string }
export type OpenRequest = ImportRequest | OpenGameRequest | NewGameRequest | NewRoomsRequest | { problem: string }

function parseImportRequest({ library, gameId, assetId, exportVersion }: Record<string, unknown>): ImportRequest | null {
  if (typeof library !== 'string' || !isAbsolute(library) || !aixelUuid(assetId) || !aixelEdition(exportVersion)) return null
  if (gameId !== undefined && (typeof gameId !== 'string' || !gameId.trim())) return null
  return { screen: 'aixel-import', library, gameId, assetId, exportVersion }
}

function parseGameRequest({ folder, room }: Record<string, unknown>): OpenGameRequest | { problem: string } {
  if (!isFolder(folder)) return { problem: '열 게임 폴더의 전체 경로가 없습니다.' }
  if (room !== undefined && !isLine(room, 100)) return { problem: '열 방의 이름을 읽을 수 없습니다.' }
  return { screen: 'game', folder, room }
}

/** 받을 수 있는 요청, 기획판의 요청이 틀렸으면 그 까닭, 이 앱의 요청이 아니면 null. */
export function parseOpenRequest(value: unknown): OpenRequest | null {
  if (!isRecord(value)) return null
  if (value.screen === 'aixel-import') return parseImportRequest(value)
  if (value.screen === 'game') return parseGameRequest(value)
  if (value.screen === 'new-rooms') {
    const problem = newRoomsProblem(value)
    return problem === null ? value as unknown as NewRoomsRequest : { problem } // Checked by newRoomsProblem.
  }
  if (value.screen !== 'new-game') return null
  const problem = newGameProblem(value)
  return problem === null ? value as unknown as NewGameRequest : { problem } // Checked by newGameProblem.
}

/** GW_OPEN as it was sent: the window that takes it checks it itself. */
export function readOpenValue(raw: string | undefined): unknown {
  if (!raw) return null
  try { return JSON.parse(raw) } catch { return null }
}

function realPath(path: string): string | null {
  try { return realpathSync(path) } catch { return null }
}

export function listedGame(folder: string, games: GameEntry[]): GameEntry | { problem: string } {
  const canonical = canonicalFolder(folder)
  return games.find(({ path }) => canonicalFolder(path) === canonical)
    ?? { problem: `Workbench 목록에 없는 게임입니다. 「게임 추가」로 먼저 넣으세요 · ${folder}` }
}

function resolveGame({ folder, room }: OpenGameRequest, games: GameEntry[]): OpenDelivery {
  const game = listedGame(folder, games)
  if ('problem' in game) return game
  if (room === undefined) return { screen: 'game', gameId: game.id }
  const found = mapRooms(game.path).find(({ name }) => name === room)
  return found ? { screen: 'game', gameId: game.id, room: { name: room, registered: found.inGame } }
    : { problem: `「${game.displayName ?? game.name}」에 없는 방입니다 · ${room}` }
}

export function resolveOpenRequest(request: OpenRequest, games: GameEntry[], current: string | null): OpenDelivery {
  if ('problem' in request) return request
  if (request.screen === 'new-game') return newGameFolderTaken(request.folder) ?? request
  if (request.screen === 'game') return resolveGame(request, games)
  if (request.screen === 'new-rooms') {
    const game = listedGame(request.folder, games)
    return 'problem' in game ? game : sortPlannedRooms(game, request)
  }
  const library = realPath(request.library)
  const candidates = library ? games.filter(game => libraryPaths(game).some(path => realPath(path) === library)) : []
  const game = request.gameId
    ? candidates.find(candidate => candidate.id === request.gameId)
    : candidates.find(candidate => candidate.id === current) ?? candidates[0]
  if (!game) return { problem: '이 라이브러리를 이은 게임이 없습니다 · 설정 › aixel' }
  return { ...(libraryPaths(game).length > 1 && { library: libraryPaths(game).find(path => realPath(path) === library) }), gameId: game.id, assetId: request.assetId, exportVersion: request.exportVersion }
}
