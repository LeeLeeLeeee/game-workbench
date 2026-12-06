// 할 일: what waits for the user, what an agent is working on and what stopped, for one game, read from the same files
// and rules as the asset, animation and experiment screens. One unreadable target never hides another: it is listed
// under 멈춘 것 with its reason. Each kind of target lists its own lines (agents/targetRegistry).
import { resolve } from 'node:path'
import { hasSavedSkill } from './assets/playAssets'
import { registeredAssets } from './assets/scan'
import { readJsonOptional } from './infra/jsonStore'
import { isRecord } from './workbench'
import type { AgentTarget } from '../shared/agents'
import type { TodoGroup, TodoView } from '../shared/todo'
import type { TargetRegistry } from './agents/targetRegistry'
import type { QueuedOf, RunOf } from './todoItems'

export type { QueuedOf, RunOf } from './todoItems'

const ORDER: Record<TodoGroup, number> = { review: 0, running: 1, idle: 2, stopped: 3, notice: 4 }

function productionProgress(game: string): TodoView['production'] {
  try {
    const { characterDir, assets } = registeredAssets(game)
    const withPictures = assets.filter((asset) => asset.hasPictures)
    const player = characterDir !== null && withPictures.some(({ kind, name }) => {
      if (kind !== 'character') return false
      try {
        const manifest = readJsonOptional(resolve(game, characterDir, name, 'asset.json'))
        return !isRecord(manifest) || manifest.role === undefined || manifest.role === 'player'
      } catch {
        return false
      }
    })
    return { player, tileset: withPictures.some(({ kind }) => kind === 'tileset'),
      room: withPictures.some(({ kind }) => kind === 'map'), skill: hasSavedSkill(game) }
  } catch {
    return undefined
  }
}

export function createTodo(targets: TargetRegistry) {
  /** `auto`: 확정하면 자동으로 이어서 실행 is on, so a waiting job's next action is the app's 실행. */
  function todoList(gameId: string, game: string, repo: string, runOf: RunOf, now = new Date().toISOString(), auto = false, queued: QueuedOf = () => null,
    starting: (target: AgentTarget) => boolean = () => false): TodoView {
    const query = { runOf, now, auto, queued, repo }
    const items = targets.all().flatMap((adapter) => adapter.collectTodoItems(gameId, game, query)).map((item) => {
      if (item.group === 'running' || !starting(item.target)) return item
      return { ...item, group: 'running' as const, task: '에이전트가 작업 중입니다',
        queued: undefined, enqueueable: undefined, short: undefined, blockedReason: undefined }
    })
    items.sort((a, b) => ORDER[a.group] - ORDER[b.group] || a.updatedAt.localeCompare(b.updatedAt))
    return { gameId, items, production: productionProgress(game) }
  }
  return { todoList }
}
