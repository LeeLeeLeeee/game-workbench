import { AGENT_EFFORTS, AGENT_LABELS } from '../../../shared/agents'
import { isRecord } from '../../workbench'
import { createLineReader } from '../activity'
import { claudeCommand, claudeRuleProblem, claudeRunArgs } from '../launch'
import { listClaudeModels } from '../models'
import type { ReviewProvider } from './types'

export const claudeProvider: ReviewProvider = {
  id: 'claude',
  label: AGENT_LABELS.claude,
  program: 'claude',
  efforts: AGENT_EFFORTS.claude,
  reviewModel: { model: 'claude-fable-5-2', effort: null },
  runProblem: claudeRuleProblem,
  buildRunArgs: claudeRunArgs,
  buildManualCommand: claudeCommand,
  prepareReview: () => undefined,
  /** The fixed review command of tools/make/model_review.py: Claude reading only. */
  buildReviewArgs: (job) => {
    const ask = `${job.prompt}\n\n그림: ${job.pictures.join(', ')} (Read로 엽니다). 답은 아래 모양의 JSON 하나만 씁니다.\n${JSON.stringify(job.schema)}`
    return ['-p', ask, '--model', job.model, '--output-format', 'json', '--permission-mode', 'dontAsk', '--allowedTools', 'Read', '--add-dir', job.dir,
      ...(job.picturesOnly ? ['--tools', 'Read', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
        '--no-session-persistence', '--setting-sources', '', '--disable-slash-commands'] : [])]
  },
  readReviewOutput: (_job, stdout) => {
    const parsed: unknown = JSON.parse(stdout)
    return isRecord(parsed) && typeof parsed.result === 'string' ? parsed.result : ''
  },
  createActivityParser: () => createLineReader('claude'),
  listModels: (found) => listClaudeModels(found)
}
