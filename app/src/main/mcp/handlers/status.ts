import { existsSync } from 'node:fs'
import { ok, type Handlers, type OpsDeps } from './context'

export function statusHandlers(deps: OpsDeps): Pick<Handlers, 'workbench_status'> {
  return {
    workbench_status: async () => {
      const reply = await deps.renderer({ kind: 'state' }, 5000)
      return ok({
        app: { running: true, version: deps.appVersion },
        games: deps.games().map((game) => ({ id: game.id, name: game.name, path: game.path, folderExists: existsSync(game.path) })),
        screen: reply.ok ? reply.screen : null,
        screenProblem: reply.ok ? null : reply.message,
        next: '게임을 고른 뒤 list_characters·list_effects_skills·list_experiments로 먼저 조회하세요. 채택·스킬 반영·등록은 사용자가 앱에서 합니다.'
      })
    }
  }
}
