import type { ActionResult, RunLogCounts, RunOutcome, RunResult, SavedInput } from './types'

export interface GymInput extends SavedInput {
  baseInput?: { name: string; sha256: string; frame: number }
}

type Failure = Extract<ActionResult, { ok: false }>

export type GymInputResult = Failure | { ok: true; input: GymInput; sourceHash: string; sceneChanged: boolean; maxFrames: number }
export type GymForkResult = Failure | { ok: true; name: string }
export type GymInputRunResult = Failure | { ok: true; result: RunResult; outcome: RunOutcome; logCounts: RunLogCounts }
