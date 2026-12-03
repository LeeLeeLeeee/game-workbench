import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AGENT_EFFORTS, AGENT_LABELS } from '../../../shared/agents'
import { createLineReader } from '../activity'
import { codexCommand, codexRunArgs } from '../launch'
import { listCodexModels } from '../models'
import type { ReviewProvider } from './types'

export const codexProvider: ReviewProvider = {
  id: 'codex',
  label: AGENT_LABELS.codex,
  program: 'codex',
  efforts: AGENT_EFFORTS.codex,
  reviewModel: { model: 'gpt-6.2-astra', effort: 'high' },
  // The workspace-write sandbox limits it to the launch's folders.
  runProblem: () => null,
  buildRunArgs: codexRunArgs,
  buildManualCommand: codexCommand,
  prepareReview: (job) => { writeFileSync(join(job.dir, 'schema.json'), JSON.stringify(job.schema)) },
  /** The fixed review command of tools/make/model_review.py: Codex read-only with the pictures. */
  buildReviewArgs: (job) => ['exec', ...(job.picturesOnly ? ['--ephemeral', '--ignore-user-config', '--ignore-rules', '--disable', 'shell_tool', '--disable', 'shell_snapshot'] : []), '--skip-git-repo-check', '-s', 'read-only', '-C', job.dir, '-m', job.model,
    ...(job.effort ? ['-c', `model_reasoning_effort="${job.effort}"`] : []), ...job.pictures.flatMap((p) => ['-i', p]),
    '--output-schema', join(job.dir, 'schema.json'), '-o', join(job.dir, 'answer.json'), '--', job.prompt],
  readReviewOutput: (job) => readFileSync(join(job.dir, 'answer.json'), 'utf8'),
  createActivityParser: () => createLineReader('codex'),
  listModels: (found) => listCodexModels(found)
}
