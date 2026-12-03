import { execFile } from 'node:child_process'
import { agentPathOf, type ReviewAgentId } from '../../shared/agents'
import { agentSettings } from '../config'
import { runAccountEnv } from './accounts'
import { agentEnv, findAgent } from './executable'
import { providerOf } from './providers'

/**
 * One review the bridge was asked for (2026-11-24): a Codex run's commands have no network (workspace-write sandbox),
 * so tools/make/model_review.py leaves the review to the app. `pictures` are files in `dir`, checked by the bridge.
 */
export interface ReviewJob { by: ReviewAgentId; model: string; effort: string | null; prompt: string; schema: unknown; dir: string; pictures: string[]; picturesOnly?: boolean }
export interface ReviewOutput { text: string; log: string; returncode: number | null }
export type Reviewer = (job: ReviewJob) => Promise<ReviewOutput>

/** The fixed review commands of tools/make/model_review.py: Codex read-only with the pictures, Claude reading only. */
export const reviewArgs = (job: ReviewJob): string[] => providerOf(job.by).buildReviewArgs(job)

/** Runs the review as the account chosen in 설정, as an agent run would; the answer text, its log and exit code. */
export const runReview: Reviewer = async (job) => {
  const settings = agentSettings()
  const provider = providerOf(job.by)
  const found = await findAgent(job.by, agentPathOf(settings, job.by))
  const program = found.path
  if (program === null) throw new Error(found.problem ?? '실행 파일을 찾지 못했습니다.')
  const env = await runAccountEnv(job.by, settings, await agentEnv(program))
  provider.prepareReview(job)
  const run = await new Promise<{ stdout: string; stderr: string; code: number | null }>((done) => {
    const child = execFile(program, provider.buildReviewArgs(job), { cwd: job.dir, env, timeout: 900_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      done({ stdout: String(stdout), stderr: String(stderr), code: error === null ? 0 : typeof error.code === 'number' ? error.code : null })
    })
    // As model_review.py's stdin=DEVNULL: nothing more comes on stdin.
    child.stdin?.end()
  })
  let text = ''
  try {
    text = provider.readReviewOutput(job, run.stdout)
  } catch { /* No answer: the caller says it could not read one, with the log. */ }
  return { text, log: run.stdout + run.stderr, returncode: run.code }
}
