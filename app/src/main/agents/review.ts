import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentId } from '../../shared/agents'
import { agentSettings } from '../config'
import { isRecord } from '../workbench'
import { runAccountEnv } from './accounts'
import { agentEnv, findAgent } from './executable'

/**
 * One review the bridge was asked for (2026-11-24): a Codex run's commands have no network (workspace-write sandbox),
 * so tools/make/model_review.py leaves the review to the app. `pictures` are files in `dir`, checked by the bridge.
 */
export interface ReviewJob { by: AgentId; model: string; effort: string | null; prompt: string; schema: unknown; dir: string; pictures: string[]; picturesOnly?: boolean }
export interface ReviewOutput { text: string; log: string; returncode: number | null }
export type Reviewer = (job: ReviewJob) => Promise<ReviewOutput>

/** The fixed review commands of tools/make/model_review.py: Codex read-only with the pictures, Claude reading only. */
export function reviewArgs(job: ReviewJob): string[] {
  if (job.by === 'codex') {
    return ['exec', ...(job.picturesOnly ? ['--ephemeral', '--ignore-user-config', '--ignore-rules', '--disable', 'shell_tool', '--disable', 'shell_snapshot'] : []), '--skip-git-repo-check', '-s', 'read-only', '-C', job.dir, '-m', job.model,
      ...(job.effort ? ['-c', `model_reasoning_effort="${job.effort}"`] : []), ...job.pictures.flatMap((p) => ['-i', p]),
      '--output-schema', join(job.dir, 'schema.json'), '-o', join(job.dir, 'answer.json'), '--', job.prompt]
  }
  const ask = `${job.prompt}\n\n그림: ${job.pictures.join(', ')} (Read로 엽니다). 답은 아래 모양의 JSON 하나만 씁니다.\n${JSON.stringify(job.schema)}`
  return ['-p', ask, '--model', job.model, '--output-format', 'json', '--permission-mode', 'dontAsk', '--allowedTools', 'Read', '--add-dir', job.dir,
    ...(job.picturesOnly ? ['--tools', 'Read', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--no-session-persistence', '--setting-sources', '', '--disable-slash-commands'] : [])]
}

/** Runs the review as the account chosen in 설정, as an agent run would; the answer text, its log and exit code. */
export const runReview: Reviewer = async (job) => {
  const settings = agentSettings()
  const found = await findAgent(job.by, job.by === 'claude' ? settings.claudePath : settings.codexPath)
  const program = found.path
  if (program === null) throw new Error(found.problem ?? '실행 파일을 찾지 못했습니다.')
  const env = await runAccountEnv(job.by, settings, await agentEnv(program))
  if (job.by === 'codex') writeFileSync(join(job.dir, 'schema.json'), JSON.stringify(job.schema))
  const run = await new Promise<{ stdout: string; stderr: string; code: number | null }>((done) => {
    const child = execFile(program, reviewArgs(job), { cwd: job.dir, env, timeout: 900_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      done({ stdout: String(stdout), stderr: String(stderr), code: error === null ? 0 : typeof error.code === 'number' ? error.code : null })
    })
    // As model_review.py's stdin=DEVNULL: nothing more comes on stdin.
    child.stdin?.end()
  })
  let text = ''
  try {
    if (job.by === 'codex') text = readFileSync(join(job.dir, 'answer.json'), 'utf8')
    else {
      const parsed: unknown = JSON.parse(run.stdout)
      text = isRecord(parsed) && typeof parsed.result === 'string' ? parsed.result : ''
    }
  } catch { /* No answer: the caller says it could not read one, with the log. */ }
  return { text, log: run.stdout + run.stderr, returncode: run.code }
}
