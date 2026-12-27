import { parentPort, workerData } from 'node:worker_threads'
import type { AgentRunView, QueuePosition } from '../../shared/agents'
import { makeEntries } from './agentTarget'

export interface MakerQuery {
  gameId: string
  path: string
  auto: boolean
  jobs: Map<string, { run: AgentRunView | null; queued: QueuePosition | null }>
}

const { gameId, path, auto, jobs }: MakerQuery = workerData
const entries = makeEntries(gameId, path,
  (target) => target.kind === 'make' ? jobs.get(target.char)?.run ?? null : null,
  new Date().toISOString(), auto,
  (target) => target.kind === 'make' ? jobs.get(target.char)?.queued ?? null : null)
parentPort!.postMessage(entries.flatMap((entry) => entry.item ?? []))
