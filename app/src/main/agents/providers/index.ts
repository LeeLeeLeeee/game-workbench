import { AGENT_IDS, type AgentId } from '../../../shared/agents'
import { modelChoice } from '../../config'
import type { AgentLaunch } from '../launch'
import { agyProvider } from './agy'
import { claudeProvider } from './claude'
import { codexProvider } from './codex'
import type { AgentProvider } from './types'

export type { AgentModelChoice, AgentProvider } from './types'

const PROVIDERS = { claude: claudeProvider, codex: codexProvider, agy: agyProvider } satisfies Record<AgentId, AgentProvider>

export const providerOf = <Id extends AgentId>(agent: Id): (typeof PROVIDERS)[Id] => PROVIDERS[agent]

/** A value read from a file names one of the agents. */
export const isAgentId = (value: unknown): value is AgentId => AGENT_IDS.includes(value as AgentId)

/** Each agent's terminal command for a launch, with 설정's model now (what a run would be started with). */
export const manualCommands = (launch: AgentLaunch): Record<AgentId, string> =>
  Object.fromEntries(AGENT_IDS.map((id) => [id, providerOf(id).buildManualCommand(launch, modelChoice(id))])) as Record<AgentId, string>
