import type { AgentRunView, AgentStepProgress, AgentTarget, DecisionMark } from '../../shared/agents'
import type { Decision } from '../../shared/maker/files'
import type { StepId } from '../../shared/maker/steps'
import type { TodoItem } from '../../shared/todo'
import type { TodoQuery } from '../todoItems'
import type { AgentLaunch } from './launch'

type TargetOf<K extends AgentTarget['kind']> = Extract<AgentTarget, { kind: K }>

export interface QueuedMakeDecision {
  decision: Pick<Decision, 'id' | 'at' | 'step' | 'kind' | 'choice'>
  nextStep: StepId
  lastRunId: string | null
}

/**
 * One kind of agent target (a make, an animation request, an experiment attempt): how its run starts and what 할 일 says
 * about it. The kinds live with their own screens (maker, assets, gym); main/index.ts registers them, so agents/ and
 * todo.ts never import those folders.
 */
export interface AgentTargetAdapter<K extends AgentTarget['kind']> {
  readonly kind: K
  /** The folders, instruction and permissions of a run; throws a Korean sentence when it cannot start. */
  buildLaunch(target: TargetOf<K>, gamePath: string, repoDir: string): AgentLaunch
  /** The last saved decision a run starts after; undefined when this kind keeps none or it cannot be read. Never throws. */
  lastDecision?(target: TargetOf<K>): DecisionMark | null | undefined
  /** A maker's current hand-queue candidate, without auto or its own queue/starting state. Null when ineligible. */
  manualMakeRun?(target: TargetOf<K>, gamePath: string, lastRun: AgentRunView | null): 'first' | QueuedMakeDecision | null
  progress?(target: TargetOf<K>): AgentStepProgress | undefined
  /** Still something for an agent (an automatic start in the 대기 line checks this when its turn comes). Never throws. */
  wantsAgent(target: TargetOf<K>): boolean
  /** A decision made during the last run still waits for the agent. Never throws. */
  isStillAgentTurn(target: TargetOf<K>): boolean
  afterRun?(target: TargetOf<K>, repoDir: string): Promise<void> | undefined
  collectTodoItems(gameId: string, gamePath: string, query: TodoQuery): TodoItem[]
}

type AnyAdapter = { [K in AgentTarget['kind']]: AgentTargetAdapter<K> }[AgentTarget['kind']]

export interface TargetRegistry {
  register<K extends AgentTarget['kind']>(adapter: AgentTargetAdapter<K>): void
  of<K extends AgentTarget['kind']>(kind: K): AgentTargetAdapter<K>
  /** In the order registered (할 일 lists their lines in that order before sorting). */
  all(): readonly AnyAdapter[]
}

export function createTargetRegistry(): TargetRegistry {
  const adapters = new Map<AgentTarget['kind'], AnyAdapter>()
  return {
    register: (adapter) => { adapters.set(adapter.kind, adapter as unknown as AnyAdapter) },
    of: <K extends AgentTarget['kind']>(kind: K) => {
      const adapter = adapters.get(kind)
      if (adapter === undefined) throw new Error(`등록되지 않은 작업 종류입니다: ${kind}`)
      return adapter as unknown as AgentTargetAdapter<K>
    },
    all: () => [...adapters.values()]
  }
}

/** One call on a target, with its own kind's adapter. */
export function withAdapter<R>(targets: TargetRegistry, target: AgentTarget, use: <K extends AgentTarget['kind']>(adapter: AgentTargetAdapter<K>, target: TargetOf<K>) => R): R {
  return use(targets.of(target.kind), target as TargetOf<typeof target.kind>)
}
