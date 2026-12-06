import { makeDidNotAdvance, runProgressed, runReason, type AgentRunView } from './agents'
import type { JobStep } from './maker/job'

export function latestStepCompletion(steps: readonly JobStep[]): string | null {
  const times = steps.filter((step) => step.state === 'done' || step.state === 'needs_review' || step.state === 'failed')
    .map((step) => step.endedAt).filter((at): at is string => !!at)
  return times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null
}

/** Match the step to the run even when an older run record missed the failure. */
export function makerStepFailure(run: AgentRunView | null, step: JobStep | null): string | null {
  if (run?.endedAt == null || step?.state !== 'failed' || !step.endedAt) return null
  const at = Date.parse(step.endedAt)
  if (!(at >= Date.parse(run.startedAt) && at <= Date.parse(run.endedAt))) return null
  return step.message ?? '제작 단계가 실패했습니다.'
}

/** Why the run after the current decision ended, ignoring a blocker that subsequent work cleared. */
export function makerRunOutcome(run: AgentRunView | null, completedAt: string | null) {
  if (run === null || run.state === 'running') return null
  const completedLater = completedAt !== null && run.endedAt !== null && Date.parse(completedAt) > Date.parse(run.endedAt)
  if (run.reason === run.blockedReason && (completedLater || runProgressed(run, completedAt))) return null
  if (makeDidNotAdvance(run)) return completedLater ? null : { state: 'failed' as const, reason: runReason(run) }
  return { state: run.state, reason: runReason(run) }
}
