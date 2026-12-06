import type { ReadyAssetKind } from './maker/kinds'
import type { MakeJob } from './maker/job'
import type { AgentLiveness } from './maker/stages'

// The app can start a supported CLI for one target and show what it is doing. The user presses 실행 or copies the
// terminal command to start a run by hand.

export const REVIEW_AGENTS = ['claude', 'codex'] as const
export type ReviewAgentId = typeof REVIEW_AGENTS[number]

export const AGENT_IDS = [...REVIEW_AGENTS, 'agy'] as const
export type AgentId = typeof AGENT_IDS[number]
export type AgentCommands = Record<AgentId, string>
export const AGENT_LABELS: Record<AgentId, string> = { claude: 'Claude Code', codex: 'Codex', agy: 'agy' }

/** Agent prose without Markdown marks (**굵게**, > 인용, # 제목, `코드`, [글](주소)): the app shows plain text. */
export function plainText(value: string): string {
  return value
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, '')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replaceAll('**', '')
}

/** One thing an agent works on. At most one run per target at a time; different targets run side by side. */
export type AgentTarget =
  | { kind: 'make'; gameId: string; char: string }
  | { kind: 'animation'; gameId: string; asset: string; id: string }
  | { kind: 'experiment'; gameId: string; experiment: string; attempt: string }

export const agentTargetKey = (t: AgentTarget): string => JSON.stringify(
  t.kind === 'make' ? [t.kind, t.gameId, t.char] : t.kind === 'animation' ? [t.kind, t.gameId, t.asset, t.id] : [t.kind, t.gameId, t.experiment, t.attempt]
)

export type AgentRunState = 'running' | 'succeeded' | 'failed' | 'stopped'

export interface AgentRunView {
  id: string
  /** agentTargetKey(target). */
  key: string
  target: AgentTarget
  agent: AgentId
  state: AgentRunState
  /** 멈추기 was pressed and the process group has not exited yet. */
  stopping: boolean
  startedAt: string
  endedAt: string | null
  exitCode: number | null
  /** The latest readable activity line, e.g. `명령 실행: python3 tools/make/status.py prepare …`. */
  activity: string
  /** Latest stdout line and latest change in the activity text. */
  movedAt?: string
  activityAt?: string
  /** One Korean sentence (or the agent's own error) when failed or stopped; null otherwise. */
  reason: string | null
  /** Tool calls the agent was refused for lack of permission, e.g. `Bash: touch x`. */
  denied: string[]
  /** The final report from the agent. */
  report?: string
  /** Most recent tool error or refusal during the run. */
  warning?: string
  /** The run exited without completing or moving to another step after a refusal or unavailable tool. */
  blockedReason?: string
  /** Legacy runs recorded the time and step of a possible block before the run exited. */
  blockedAt?: string
  blockedStep?: string
  /** Whether the make step completed or changed during this run, when status could be read at exit. */
  advanced?: boolean
  stage?: string
  assetKind?: ReadyAssetKind
  typicalMinutes?: number
  /**
   * A make run's last saved decision when it started (decisions.json id and time; null: none yet), 2026-11-15: tells
   * whether a waiting decision came before the run without comparing clocks. Missing on older records and other targets.
   */
  decision?: DecisionMark | null
}

/** A decision as a run remembers it. */
export interface DecisionMark { id: string; at: string }

export interface AgentStepProgress {
  step: string
  at: string | null
  stage?: string
  assetKind?: ReadyAssetKind
  result?: { at: string; state: 'succeeded' | 'failed'; reason: string | null }
}

export interface AgentActivityLine { at: string; text: string }

export interface AgentRunLog {
  lines: AgentActivityLine[]
  /** The raw CLI output of this run (capped), for 자세히. */
  outputFile: string
}

export interface AgentSettings {
  defaultAgent: AgentId
  /** Empty → found automatically (PATH, login shell PATH, usual install folders). */
  claudePath: string | null
  codexPath: string | null
  agyPath?: string | null
  /** 확정하면 자동으로 이어서 실행: a decision or a saved request that is the agent's turn starts the default agent. */
  autoContinue: boolean
  /** An OS notification when a run ends with something to decide while the app is in the background. */
  notify: boolean
  /**
   * Model and thinking depth per agent; null = the program's own default, and no argument is passed at all. Optional:
   * a config.json from before 2026-11-15 has none.
   */
  claudeAccount?: string | null
  codexAccount?: string | null
  agyAccount?: string | null
  claudeModel?: string | null
  claudeEffort?: string | null
  codexModel?: string | null
  codexEffort?: string | null
  agyModel?: string | null
  agyEffort?: string | null
}

export const DEFAULT_AGENT_SETTINGS: AgentSettings = { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: true, notify: true,
  agyPath: null, claudeModel: null, claudeEffort: null, codexModel: null, codexEffort: null, agyModel: null, agyEffort: null }

/**
 * The thinking depths each CLI takes. Claude Code 2.1.325 `--effort <level>` lists these; Codex 0.168 takes any value
 * through `-c model_reasoning_effort=…`, and these are the ones every model in its catalog offers.
 */
export const AGENT_EFFORTS: Record<AgentId, readonly string[]> = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['low', 'medium', 'high', 'xhigh', 'max'],
  agy: ['low', 'medium', 'high', 'xhigh', 'max']
}

/** A typed model name as one CLI argument: trimmed, empty = the program's default (null), or why it cannot be used. */
export function readModel(text: string | null | undefined): { model: string | null } | { problem: string } {
  const model = (text ?? '').trim()
  if (model === '') return { model: null }
  if (/\s/.test(model)) return { problem: '모델 이름에는 띄어쓰기나 줄바꿈을 넣을 수 없습니다.' }
  if (model.startsWith('-')) return { problem: '모델 이름은 -로 시작할 수 없습니다.' }
  // NUL and other control characters: a process argument cannot carry NUL, and none belongs in a model name.
  if (/\p{Cc}/u.test(model)) return { problem: '모델 이름에는 보이지 않는 제어 문자를 넣을 수 없습니다.' }
  return { model }
}

/** A saved thinking depth the agent takes, else null (the program's default). */
export const readEffort = (agent: AgentId, value: unknown): string | null =>
  typeof value === 'string' && AGENT_EFFORTS[agent].includes(value) ? value : null

/** The settings keep one field per agent (older config.json files have them so). */

/** 설정's executable path of one agent (null: look it up). */
export const agentPathOf = (settings: AgentSettings, agent: AgentId): string | null => settings[`${agent}Path`] ?? null

/** 설정's model and thinking depth of one agent for its commands; a hand-edited bad one is left out (null = default). */
export function modelChoiceOf(settings: AgentSettings, agent: AgentId): { model: string | null; effort: string | null } {
  const read = readModel(settings[`${agent}Model`])
  return { model: 'model' in read ? read.model : null, effort: readEffort(agent, settings[`${agent}Effort`]) }
}

export interface AgentLocation { path: string | null; problem: string | null }

export interface AgentAccount { name: string; kind: AgentId; standard: boolean; inherited: boolean }
export interface TeamRoster { members: { team: string; name: string }[]; problem?: string }
export interface AgentUsage { at: number; remaining: Record<string, string> }
export interface AgentSettingsView { accounts?: AgentAccount[]; settings: AgentSettings; found: Record<AgentId, AgentLocation> }

/** One model 설정 offers: the value saved (one CLI argument) and how the list shows it. */
export interface AgentModelOption { value: string; label: string }

/** One agent's models as its CLI gave them, and one Korean sentence when it could not (or the list is a stand-in). */
export interface AgentModelList { models: AgentModelOption[]; problem: string | null }

/** 설정's model lists (최신화), kept in userData/agent-models.json; fetchedAt null: never read yet. */
export interface AgentModelsView { fetchedAt: string | null; lists: Record<AgentId, AgentModelList> }

export interface StrongerRetry {
  agent: AgentId
  model: string
  attempt: number
}

const STRONGER_RETRY_MODELS = {
  codex: { from: 'gpt-6.1-terra', to: 'gpt-6.2-sol' },
  claude: { from: 'sonnet', to: 'opus' }
} as const

export function strongerRetryModel(settings: AgentSettings, agent: AgentId, catalog: AgentModelsView): AgentModelOption | undefined {
  if (agent !== 'codex' && agent !== 'claude') return undefined
  const { from, to } = STRONGER_RETRY_MODELS[agent]
  const models = catalog.lists[agent].models
  if (modelChoiceOf(settings, agent).model !== from || !models.some((model) => model.value === from)) return undefined
  return models.find((model) => model.value === to)
}

export type AgentEnqueueResult = { ok: true; accepted: number } | { ok: false; message: string }

export type AgentLaunchResult = { ok: true; run: AgentRunView } | { ok: false; message: string }
export type AgentStartResult = AgentLaunchResult | { ok: true; queued: true }

/**
 * What the app did once a decision made it the agent's turn (확정하면 자동으로 이어서 실행): started the default agent,
 * left it to the run already going (restarted when that run ends without handling it), did nothing (setting off), or
 * could not start it.
 */
export type AutoRun = { state: 'started' } | { state: 'pending' } | { state: 'queued'; ahead: number } | { state: 'off' } | { state: 'failed'; message: string }

/** Automatic and manual runs share the same concurrency limit. */
export const AUTO_RUN_LIMIT = 3
export const AGENT_QUEUE_HELP = `에이전트는 한 번에 ${AUTO_RUN_LIMIT}건까지 돌고 나머지는 차례를 기다립니다.`
export interface QueuePosition { game: number; total: number }
/** Older callers can supply only the zero-based overall position. */
export type QueuePlace = QueuePosition | number
export function queuePositionLabel(position: QueuePlace): string {
  if (typeof position === 'number') return `전체 ${position + 1}번째`
  return `이 게임에서 ${position.game}번째 · 전체 ${position.total}번째`
}
export const agentQueueNotice = (position: QueuePlace): string => `${queuePositionLabel(position)} · ${AGENT_QUEUE_HELP}`

export function autoRunNotice(auto: AutoRun | undefined, showStarted = true): string | null {
  if (auto?.state === 'failed') return `에이전트를 실행하지 못했습니다: ${auto.message} 직접 실행하기에서 명령을 복사해 실행할 수 있습니다.`
  if (auto?.state === 'started' && showStarted) return '에이전트가 이어서 작업합니다. 끝나면 할 일에 올라옵니다.'
  if (auto?.state === 'pending') return '실행 중인 에이전트가 끝나면 이어서 실행합니다.'
  if (auto?.state === 'queued') return '작업을 대기열에 넣었습니다. 차례가 되면 이어서 실행합니다.'
  return null
}

/** The target's status was written after this run started: refused commands were skipped, not what stopped it. */
export function runProgressed(run: AgentRunView, statusUpdatedAt: string | null): boolean {
  return run.advanced ?? (statusUpdatedAt !== null && Date.parse(statusUpdatedAt) > Date.parse(run.startedAt))
}

/**
 * The run that tells why a job waits now. One that ended before the decision now waiting was saved does not: the user
 * looked at its result and decided, so its refused commands block nothing and its end is no reason (null then).
 * A run that recorded its decision (`decision`) came after the waiting one exactly when that was it; an older record
 * is compared by time.
 */
export function runSinceDecision(run: AgentRunView | null, waiting: DecisionMark | null): AgentRunView | null {
  if (run === null || run.state === 'running' || waiting === null) return run
  if (run.decision !== undefined) return run.decision !== null && run.decision.id === waiting.id && run.decision.at === waiting.at ? run : null
  return Date.parse(waiting.at) >= Date.parse(run.endedAt ?? run.startedAt) ? null : run
}

/** The activity of a start that failed before any process existed (runner recordFailure). */
export const START_FAILED = '시작하지 못했습니다'
export const MAKE_NO_PROGRESS = '다시 그리지 않았습니다'
const LEGACY_MAKE_NO_PROGRESS = '다시 그리지 않았습니다 · 고칠 점을 적고 다시 요청하세요'

export const makeDidNotAdvance = (run: AgentRunView): boolean => run.target.kind === 'make' &&
  (run.reason === MAKE_NO_PROGRESS || run.reason === LEGACY_MAKE_NO_PROGRESS ||
    (run.state === 'succeeded' && run.exitCode === 0 && run.advanced === false))

/** The run is a start that failed (a wrong path in 설정, a missing CLI): 실행 again fails the same way until 설정 is fixed. */
export const startFailed = (run: AgentRunView | null): boolean => run !== null && run.state === 'failed' && run.activity === START_FAILED

/** Refused commands, as 할 일 and the run box both say it: blocking when nothing moved on, otherwise only skipped. */
export function deniedText(count: number, progressed: boolean): string {
  return progressed ? `허용되지 않아 건너뛴 명령 ${count}개` : `에이전트가 허락되지 않은 명령을 쓰려다 못 한 작업 ${count}개`
}

/** A newer record of work can belong to a separate, manually started run. */
export function agentLiveness(run: AgentRunView | null, workAt: string | null): AgentLiveness {
  if (run === null) return null
  if (run.state === 'running') return 'alive'
  if (run.endedAt === null) return null
  return workAt === null || Date.parse(workAt) <= Date.parse(run.endedAt) ? 'gone' : null
}

export function makerAgentLiveness(run: AgentRunView | null, job: MakeJob): AgentLiveness {
  // A human decision can update status.json. Only a step explicitly started after the app run can belong to a later manual run.
  const startedAt = job.steps.find((step) => step.state === 'running')?.startedAt ?? null
  return agentLiveness(run, startedAt)
}

/** Why the last app run did not finish its step: null while it runs or when there was none (할 일 and the experiment screen). */
export function runReason(run: AgentRunView | null): string | null {
  if (run === null || run.state === 'running') return null
  const reason = run.reason?.trim() ? run.reason : null
  if (makeDidNotAdvance(run)) return MAKE_NO_PROGRESS
  if (run.state === 'stopped') return reason ?? '실행을 멈췄습니다'
  if (run.state === 'failed') return `실행 실패: ${reason ?? '이유가 기록되지 않았습니다'}`
  return '지난 실행은 끝났고, 이 단계는 아직 실행하지 않았습니다'
}
