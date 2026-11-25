import { existsSync } from 'node:fs'
import type { McpToolName } from '../../../shared/mcpCatalog'
import type { ToolArgs } from '../../../shared/mcpSchemas'
import type { AppControlCommand, AppControlReply, GameEntry } from '../../../shared/types'
import type { GymService } from '../../gym/service'
import type { ToolOutcome } from '../bridge'

export interface OpsDeps {
  games: () => GameEntry[]
  /** Repository root (tools/gym/gym.py lives here). */
  repo: string
  python: string
  appVersion: string
  renderer: (command: AppControlCommand, timeoutMs?: number) => Promise<AppControlReply>
  /** Shows the app window without stealing focus (restores it when minimized). */
  reveal: () => void
  /** The whole window as PNG base64; null when it cannot be captured (minimized, hidden). */
  captureWindow: () => Promise<string | null>
  gym?: GymService
  gymGodot?: (game: GameEntry) => string | null
}

export class Refusal extends Error {
  constructor(readonly code: string, message: string, readonly hint?: string) {
    super(message)
  }
}

export const ok = (result: unknown, image?: string | null): ToolOutcome => image ? { ok: true, result, image: { data: image, mimeType: 'image/png' } } : { ok: true, result }

export function gameOf(deps: OpsDeps, gameId: string): GameEntry {
  const game = deps.games().find((entry) => entry.id === gameId)
  if (!game) throw new Refusal('unknown-game', `등록되지 않은 게임 ID입니다: ${gameId}`, 'workbench_status의 games[].id를 쓰세요. 새 게임은 앱의 게임 추가로 등록합니다.')
  if (!existsSync(game.path)) throw new Refusal('missing-game', `게임 폴더가 없습니다: ${game.path}`, '앱의 게임 설정에서 폴더를 다시 고르세요.')
  return game
}

export type Handlers = { [T in McpToolName]: (args: ToolArgs<T>) => Promise<ToolOutcome> }
