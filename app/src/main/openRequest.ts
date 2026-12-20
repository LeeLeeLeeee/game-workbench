import { realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { aixelEdition, aixelUuid } from './assets/aixelBundle'
import type { GameEntry } from '../shared/contracts/shell'
import type { OpenDelivery } from '../shared/openRequest'

export interface OpenRequest {
  screen: 'aixel-import'
  library: string
  gameId?: string
  assetId: string
  exportVersion: number
}

export function parseOpenRequest(value: unknown): OpenRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { screen, library, gameId, assetId, exportVersion } = value as Record<string, unknown>
  if (screen !== 'aixel-import' || typeof library !== 'string' || !isAbsolute(library)
    || !aixelUuid(assetId) || !aixelEdition(exportVersion)) return null
  if (gameId !== undefined && (typeof gameId !== 'string' || !gameId.trim())) return null
  return { screen, library, gameId, assetId, exportVersion }
}

export function readOpenRequest(raw: string | undefined): OpenRequest | null {
  if (!raw) return null
  try { return parseOpenRequest(JSON.parse(raw)) } catch { return null }
}

function realPath(path: string): string | null {
  try { return realpathSync(path) } catch { return null }
}

export function resolveOpenRequest(request: OpenRequest, games: GameEntry[], current: string | null): OpenDelivery {
  const library = realPath(request.library)
  const candidates = library ? games.filter(game => game.aixelLibrary && realPath(game.aixelLibrary) === library) : []
  const game = request.gameId
    ? candidates.find(candidate => candidate.id === request.gameId)
    : candidates.find(candidate => candidate.id === current) ?? candidates[0]
  if (!game) return { problem: '이 라이브러리를 이은 게임이 없습니다 · 설정 › aixel' }
  return { gameId: game.id, assetId: request.assetId, exportVersion: request.exportVersion }
}
