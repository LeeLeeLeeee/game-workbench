import type { AgentId, AgentLocation, AgentModelList } from '../../../shared/agents'
import type { LineEvent } from '../activity'
import type { AgentLaunch, ModelChoice } from '../launch'
import type { ReviewJob } from '../review'

/** 설정's model and thinking depth for one run (config modelChoice); null = the program's default. */
export type AgentModelChoice = ModelChoice

export interface PreparedRun {
  args: string[]
  cleanup?: () => void
}

interface RunContext { executable: string; env: NodeJS.ProcessEnv }

type RunPreparation = {
  buildRunArgs(launch: AgentLaunch, choice: AgentModelChoice): string[]
  prepareRun?: never
} | {
  buildRunArgs?: never
  prepareRun(launch: AgentLaunch, choice: AgentModelChoice, context: RunContext): Promise<PreparedRun>
}

/** The parts of a launch that depend on the CLI. */
export type AgentProvider = RunPreparation & {
  readonly id: AgentId
  readonly label: string
  readonly program: string
  readonly efforts: readonly string[]
  /** The second-opinion model a picture review asks for (gym skillLook). */
  readonly reviewModel?: { model: string; effort: string | null }
  /** Why this program cannot run the launch headless within its folders; null when it can. */
  runProblem(launch: AgentLaunch): string | null
  /** Whether a successful exit must also include a result event. */
  readonly requiresResult?: boolean
  /** The terminal command a person copies. */
  buildManualCommand(launch: AgentLaunch, choice: AgentModelChoice): string
  /** Files the review program reads besides its arguments (written into job.dir). */
  prepareReview?(job: ReviewJob): void
  buildReviewArgs?(job: ReviewJob): string[]
  /** The answer text of a finished review: from stdout or a file the program wrote. */
  readReviewOutput?(job: ReviewJob, stdout: string): string
  createActivityParser(): (line: string) => LineEvent[]
  listModels(found: AgentLocation): Promise<AgentModelList>
}

export type ReviewProvider = AgentProvider & Required<Pick<AgentProvider,
  'reviewModel' | 'prepareReview' | 'buildReviewArgs' | 'readReviewOutput'>>
