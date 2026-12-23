// An experiment attempt as an agent target: how its run starts and its line on 할 일.
import type { AgentTarget } from '../../shared/agents'
import { queuePositionLabel } from '../../shared/agents'
import type { ExperimentRow } from '../../shared/contracts/gym'
import { experimentShowsInTodo, type TodoItem } from '../../shared/todo'
import type { AgentTargetAdapter } from '../agents/targetRegistry'
import { item, messageOf, runReason, stopped, type QueuedOf, type RunOf } from '../todoItems'
import { getGame, godotPathFor } from '../config'
import { readSettings } from '../workbench'
import { checkWiring } from './wiring'
import { attemptRunLaunch, getExperiment, listExperiments } from './experiments'

/** Only an experiment's latest attempt, as its own state is (experimentState): an older result was replaced by it. */
function experiments(gameId: string, game: string, repo: string, runOf: RunOf, queued: QueuedOf): TodoItem[] {
  let rows: ExperimentRow[]
  try { rows = listExperiments(game) } catch (error) {
    const target: AgentTarget = { kind: 'experiment', gameId, experiment: '', attempt: '' }
    return [{ ...stopped(target, '실험', `실험 폴더를 읽을 수 없습니다: ${messageOf(error)}`, 'gym/experiments를 확인하세요', null, ''), short: '읽을 수 없음' }]
  }
  return rows.filter((row) => !row.archived && (row.problem !== null || experimentShowsInTodo(row.state))).flatMap((row): TodoItem[] => {
    const title = `실험 · ${row.displayName ?? row.name}`
    let attempts
    try {
      if (row.problem !== null) throw new Error(row.problem)
      attempts = getExperiment(game, repo, row.id).attempts
    } catch (error) {
      const target: AgentTarget = { kind: 'experiment', gameId, experiment: row.id, attempt: '' }
      return [{ ...stopped(target, title, `실험 기록(experiment.json)을 읽을 수 없습니다: ${messageOf(error)}`, `gym/experiments/${row.id}을 확인하세요`, runOf(target), row.updatedAt), short: '읽을 수 없음' }]
    }
    const attempt = attempts.at(-1)
    if (!attempt) return []
    const target: AgentTarget = { kind: 'experiment', gameId, experiment: row.id, attempt: attempt.record.id }
    const run = runOf(target)
    const previous = attempts.at(-2)
    const previousAttempt = previous && { n: previous.record.n, state: previous.state }
    const n = `결과 ${attempt.record.n}`
    // The list row's second words are short (design-notes-r2: `결과 1`, `실패`, `실행 전`); `task` stays whole for its title and notices.
    if (run?.state === 'running') return [{ ...item(target, 'running', title, `${n} · ${run.activity}`, run, row.updatedAt), short: n, previousAttempt }]
    const waiting = queued(target)
    if (waiting !== null) return [{ ...item(target, 'running', title, `${n} · 대기 · ${queuePositionLabel(waiting)}`, run, row.updatedAt), queued: waiting, short: '대기', previousAttempt }]
    if (attempt.state === 'review') return [{ ...item(target, 'review', title, `${n} 결과를 재생해 보고 확정하세요`, run, row.updatedAt), short: n, previousAttempt }]
    // The app's run of a working attempt ended without a result: the agent is not working on it any more.
    if (attempt.state === 'working' && run === null) return [{ ...item(target, 'running', title, `${n} · 에이전트가 작업 중입니다`, run, row.updatedAt), short: n, previousAttempt }]
    if (attempt.state === 'working') return [{ ...stopped(target, title, `${n} · ${runReason(run) ?? '작업이 멈췄습니다'}`, '작업 기록을 확인하고 다시 실행하세요', run, row.updatedAt), short: '멈춤', previousAttempt }]
    if (attempt.state === 'failed') return [{ ...stopped(target, title, `${n} · ${attempt.agent?.reason || '에이전트가 실패했습니다'}`, '고칠 점을 적어 다시 요청하세요', run, row.updatedAt), short: '실패', previousAttempt }]
    if (attempt.state === 'invalid') return [{ ...stopped(target, title, `${n} · ${attempt.resultProblem ?? '결과를 읽을 수 없습니다'}`, '고칠 점을 적어 다시 요청하세요', run, row.updatedAt), short: '읽을 수 없음', previousAttempt }]
    if (run === null) return [{ ...item(target, 'idle', title, `${n} · 실행 전입니다 · 실행하세요`, run, row.updatedAt), enqueueable: attempt.state === 'waiting', short: '실행 전', previousAttempt }]
    return [{ ...stopped(target, title, `${n} · ${runReason(run) ?? '작업이 멈췄습니다'}`, '실행하세요', run, row.updatedAt), short: run.state === 'failed' ? '실패' : '멈춤', previousAttempt }]
  })
}

export const experimentTarget: AgentTargetAdapter<'experiment'> = {
  kind: 'experiment',
  buildLaunch: (target, gamePath, repoDir) => attemptRunLaunch(gamePath, repoDir, target.experiment, target.attempt),
  wantsAgent: () => true,
  // A decision on an attempt makes a new attempt (a new target), so a run never continues after one.
  isStillAgentTurn: () => false,
  afterRun: (target, repo) => {
    const game = getGame(target.gameId)
    const view = getExperiment(game.path, repo, target.experiment)
    if (view.experiment.kind !== 'wiring') return
    const attempt = view.attempts.find((row) => row.record.id === target.attempt)
    if (!attempt?.result?.scene || attempt.resultProblem || attempt.wiringCheck) return
    return checkWiring({ ...game, godot: godotPathFor(game), view: readSettings(game.path).view }, repo, target.experiment, target.attempt).then(() => {})
  },
  collectTodoItems: (gameId, gamePath, q) => experiments(gameId, gamePath, q.repo, q.runOf, q.queued)
}
