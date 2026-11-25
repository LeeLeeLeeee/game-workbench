import type { McpToolName } from '../../shared/mcpCatalog'
import { parseToolArgs, type ToolArgs } from '../../shared/mcpSchemas'
import { CheckConflict } from '../gym/checks'
import { createGymService, type GymGame } from '../gym/service'
import { readSettings } from '../workbench'
import type { ToolOutcome } from './bridge'
import { assetsHandlers } from './handlers/assets'
import { gameOf, Refusal, type Handlers, type OpsDeps } from './handlers/context'
import { experimentsHandlers } from './handlers/experiments'
import { gymHandlers } from './handlers/gym'
import { skillsHandlers } from './handlers/skills'
import { statusHandlers } from './handlers/status'

export type { OpsDeps } from './handlers/context'

// Parse tool inputs before dispatching to the same domain functions as IPC. Applying results to skills and
// registering assets stay the user's actions in the app.
export function createToolHandler(deps: OpsDeps): (tool: McpToolName, raw: unknown) => Promise<ToolOutcome> {
  const gym = deps.gym ?? createGymService({ emit: () => {} })
  const gymGame = (id: string): GymGame => {
    const game = gameOf(deps, id)
    return { id, name: game.name, path: game.path, godot: deps.gymGodot?.(game) ?? null, view: readSettings(game.path).view }
  }
  const handlers: Handlers = {
    ...statusHandlers(deps),
    ...assetsHandlers(deps),
    ...skillsHandlers(deps, gym, gymGame),
    ...gymHandlers(deps, gym, gymGame),
    ...experimentsHandlers(deps)
  }

  const run = async (tool: McpToolName, raw: unknown): Promise<ToolOutcome> => {
    const parsed = parseToolArgs(tool, raw)
    if (!parsed.ok) return { ok: false, code: 'bad-arguments', message: `입력이 올바르지 않습니다: ${parsed.problems.join(' · ')}`, hint: '도구 설명의 형식과 범위를 확인하세요. 아무것도 바꾸지 않았습니다.' }
    try {
      // Each handler takes its own tool's arguments; the record type pairs them, TS cannot narrow T here.
      const handler = handlers[tool] as (args: ToolArgs<typeof tool>) => Promise<ToolOutcome>
      return await handler(parsed.value)
    } catch (error) {
      if (error instanceof Refusal) return { ok: false, code: error.code, message: error.message, hint: error.hint }
      if (error instanceof CheckConflict) return { ok: false, code: 'conflict', message: error.message }
      return { ok: false, code: 'internal', message: error instanceof Error ? error.message : String(error) }
    }
  }

  // One tool call at a time, start to finish: a window screenshot cannot pick up the next call's screen, and a result's
  // "no result yet" check and its gym.py write cannot interleave with another call. A failed call releases the queue;
  // everything a call waits on (renderer, gym.py, window capture) has its own time limit.
  let queue: Promise<unknown> = Promise.resolve()
  return (tool, raw) => {
    const result = queue.then(() => run(tool, raw), () => run(tool, raw))
    queue = result.catch(() => undefined)
    return result
  }
}
