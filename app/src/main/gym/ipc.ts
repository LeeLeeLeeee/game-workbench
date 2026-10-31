import { shell } from 'electron'
import { getGame, godotPathFor } from '../config'
import type { MainContext } from '../context'
import { handle } from '../context'
import { createGymService, type GymGame } from './service'

/** Game entry + effective Godot path (per-game override, else global). */
function resolveGame(gameId: string): GymGame {
  const entry = getGame(gameId)
  return { id: entry.id, path: entry.path, name: entry.name, godot: godotPathFor(entry) }
}

/**
 * Gym tab methods: listGymItems, getGymItem, gymPlay, gymSaveAttempt, gymRun, gymRunAll, gymCancelRunAll,
 * gymReplay, gymDeleteInput, setGymJudgment, gymNewItem, gymLog. Emits EVENTS.gymProgress / EVENTS.gymPlayEnded.
 */
export function registerGymIpc(ctx: MainContext): void {
  const gym = createGymService(ctx)
  handle('listGymItems', (gameId) => gym.listGymItems(resolveGame(gameId)))
  handle('getGymItem', (gameId, item, runId) => gym.getGymItem(resolveGame(gameId), item, runId ?? null))
  handle('gymPlay', (gameId, item) => gym.play(resolveGame(gameId), item))
  handle('gymSaveAttempt', (gameId, item, session, attempt) => gym.saveAttempt(resolveGame(gameId), item, session, attempt))
  handle('gymRun', (gameId, item) => gym.run(resolveGame(gameId), item))
  handle('gymRunAll', (gameId) => gym.runAll(resolveGame(gameId)))
  handle('gymCancelRunAll', (gameId) => gym.cancelRunAll(gameId))
  handle('gymReplay', (gameId, item, inputName) => gym.replay(resolveGame(gameId), item, inputName))
  handle('gymDeleteInput', (gameId, item, inputName) =>
    gym.deleteInput(resolveGame(gameId), item, inputName, (path) => shell.trashItem(path))
  )
  handle('setGymJudgment', (gameId, item, session, verdict, memo) =>
    gym.setJudgment(resolveGame(gameId), item, session, verdict, memo)
  )
  handle('gymNewItem', (gameId, name) => gym.newItem(resolveGame(gameId), name))
  handle('gymLog', (gameId, item, runId) => gym.log(resolveGame(gameId), item, runId))
}
