import type { CombatCheck, SkillChecksFile, UnavailableCase } from './combat'
import type { RunError, RunLogCounts, RunOutcome, RunResult } from './types'

export interface SkillCheckMutation {
  kind: 'projectile' | 'double-damage'
  detectedBy: string[]
  reason?: string
}

export interface SkillAgentReport {
  skillId: string
  skillSha256: string
  checks: SkillChecksFile
  notApplicable: UnavailableCase[]
  intent?: string
  results: CombatCheck[]
  mutations: SkillCheckMutation[]
  outdated: boolean
}

export interface CapturedGymFrame { frame: number; path: string; sha256: string }
export interface GymFrameCapture {
  runId: string
  frames: CapturedGymFrame[]
  missing: { frame: number; reason: string }[]
}

export interface LogicAgentRun {
  runId: string
  input: string | null
  verdict: RunOutcome
  logCounts?: RunLogCounts
  judgeFrame: number | null
  reason: RunResult['reason']
  error?: RunError
  capture?: GymFrameCapture
}

export interface LogicAgentReport { runs: LogicAgentRun[] }
