import type { AgentId, AgentLocation, AgentModelList } from '../../../shared/agents'
import type { LineEvent } from '../activity'
import type { AgentLaunch, ModelChoice } from '../launch'
import type { ReviewJob } from '../review'

/** 설정's model and thinking depth for one run (config modelChoice); null = the program's default. */
export type AgentModelChoice = ModelChoice

/**
 * Everything that differs between Claude Code and Codex. The rest of main asks the provider of an AgentId
 * (providers/index providerOf) instead of comparing ids.
 */
export interface AgentProvider {
  readonly id: AgentId
  readonly label: string
  readonly program: string
  readonly efforts: readonly string[]
  /** The second-opinion model a picture review asks for (gym skillLook). */
  readonly reviewModel: { model: string; effort: string | null }
  /** Why this program cannot run the launch headless within its folders; null when it can. */
  runProblem(launch: AgentLaunch): string | null
  /** The headless run the app spawns. */
  buildRunArgs(launch: AgentLaunch, choice: AgentModelChoice): string[]
  /** The terminal command a person copies. */
  buildManualCommand(launch: AgentLaunch, choice: AgentModelChoice): string
  /** Files the review program reads besides its arguments (written into job.dir). */
  prepareReview(job: ReviewJob): void
  buildReviewArgs(job: ReviewJob): string[]
  /** The answer text of a finished review: from stdout or a file the program wrote. */
  readReviewOutput(job: ReviewJob, stdout: string): string
  createActivityParser(): (line: string) => LineEvent[]
  listModels(found: AgentLocation): Promise<AgentModelList>
}
