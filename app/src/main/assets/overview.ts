// 에셋 목록 of one game: the made assets by the rules of 할 일, the assets in the game, and their sounds. main/index.ts
// hands this to the agent orchestrator, so todo.ts and agents/ read no asset folders themselves.
import type { AssetOverview, MakeOverviewRow, RegisteredOverviewRow } from '../../shared/overview'
import { makeEntries } from '../maker/agentTarget'
import type { QueuedOf, RunOf } from '../todoItems'
import { animationTodoItems } from './animationTarget'
import { registeredAssets } from './scan'
import { listSounds } from './sounds'

/**
 * 에셋 목록: every made asset by the same rules as 할 일 (its group there, or 작성 중), and the assets in the game with
 * the new animations waiting on 할 일. Reads no pictures.
 */
export function assetOverview(gameId: string, game: string, runOf: RunOf, now = new Date().toISOString(), auto = false, queued: QueuedOf = () => null): AssetOverview {
  const found = registeredAssets(game)
  const inGame = new Set(found.assets.map((asset) => asset.name))
  const entries = makeEntries(gameId, game, runOf, now, auto, queued)
  // Registered from a make of this game: its make page opens from the asset (제작 화면 열기).
  const madeHere = new Set(entries.filter((entry) => entry.place === 'registered').map((entry) => entry.char))
  const updatedRooms = new Set(entries.filter((entry) => entry.roomUpdatePending).map((entry) => entry.char))
  const makes = entries.flatMap((entry): MakeOverviewRow[] => {
    if (entry.place === 'registered' && (entry.kind !== 'map' || inGame.has(entry.char))) return []
    const base = { char: entry.char, title: entry.title, kind: entry.kind, stage: entry.stage, updatedAt: entry.updatedAt, inGame: inGame.has(entry.char) }
    if (entry.place === 'registered') return [{ ...base, state: 'review', task: '등록본이 게임에서 빠졌습니다', queued: null }]
    if (entry.item === null) return [{ ...base, state: 'draft', task: '요청을 아직 저장하지 않았습니다', queued: null }]
    if (entry.item.group === 'notice') return []
    const state = entry.item.queued !== undefined ? 'queued' : entry.waitsForRun ? 'idle' : entry.item.group
    return [{ ...base, state, task: entry.item.task, queued: entry.item.queued ?? null }]
  })
  const reviews = new Map<string, number>()
  const working = new Map<string, number>()
  for (const todo of animationTodoItems(gameId, game, runOf, queued)) {
    if (todo.target.kind !== 'animation') continue
    if (todo.group === 'review') reviews.set(todo.target.asset, (reviews.get(todo.target.asset) ?? 0) + 1)
    if (todo.group === 'running' && todo.queued === undefined) working.set(todo.target.asset, (working.get(todo.target.asset) ?? 0) + 1)
  }
  // One asset, one card: a made asset that is still listed (unfinished, damaged record, name taken) carries the
  // registered one of its name (inGame) instead of a second card.
  const made = new Set(makes.map((row) => row.char))
  const registered = found.assets.filter((asset) => !made.has(asset.name)).map((asset): RegisteredOverviewRow => ({
    ...asset, reviews: reviews.get(asset.name) ?? 0, working: working.get(asset.name) ?? 0, made: madeHere.has(asset.name),
    ...(updatedRooms.has(asset.name) ? { roomUpdatePending: true } : {})
  }))
  const sounds = listSounds(game)
  return { gameId, makes, registered, ...(sounds.length ? { sounds } : {}), characterDir: found.characterDir, dirExists: found.dirExists }
}

export type AssetOverviewOf = typeof assetOverview
