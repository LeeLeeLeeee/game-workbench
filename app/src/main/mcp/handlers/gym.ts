import { saveAgentInput } from '../../gym/inputs'
import type { GymGame, GymService } from '../../gym/service'
import { gameOf, ok, Refusal, type Handlers, type OpsDeps } from './context'

function gymOutcome(result: { ok: true; value: unknown } | { ok: false; message: string }) {
  if (!result.ok) throw new Refusal('internal', result.message)
  return ok(result.value)
}

export function gymHandlers(deps: OpsDeps, gym: GymService, gymGame: (id: string) => GymGame): Pick<Handlers, 'save_input' | 'run_gym' | 'capture_gym_frames'> {
  return {
    save_input: async ({ gameId, ...args }) => {
      const result = await saveAgentInput(gameOf(deps, gameId).path, args)
      gym.notifyAgentChange(gameId)
      return ok(result)
    },

    run_gym: async ({ gameId, item, input }) => gymOutcome(await gym.runAgent(gymGame(gameId), item, input)),

    capture_gym_frames: async ({ gameId, item, runId, frames }) =>
      gymOutcome(await gym.captureAgentFrames(gymGame(gameId), item, runId, frames))
  }
}
