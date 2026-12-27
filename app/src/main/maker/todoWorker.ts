import { parentPort, workerData } from 'node:worker_threads'
import type { AgentRunView, QueuePosition } from '../../shared/agents'
import { makeEntries, type MakeEntry } from './agentTarget'
import { mapImageSizes } from '../assets/staticRegistration'

export interface MakerQuery {
  gameId: string
  path: string
  auto: boolean
  jobs: Map<string, { run: AgentRunView | null; queued: QueuePosition | null }>
}

export interface MakerResult {
  entries: MakeEntry[]
  sizes: typeof mapImageSizes
}

const { gameId, path, auto, jobs, sizes }: MakerQuery & Pick<MakerResult, 'sizes'> = workerData
for (const [hash, size] of sizes) mapImageSizes.set(hash, size)
const entries = makeEntries(gameId, path,
  (target) => target.kind === 'make' ? jobs.get(target.char)?.run ?? null : null,
  new Date().toISOString(), auto,
  (target) => target.kind === 'make' ? jobs.get(target.char)?.queued ?? null : null)
parentPort!.postMessage({ entries, sizes: mapImageSizes } satisfies MakerResult)
