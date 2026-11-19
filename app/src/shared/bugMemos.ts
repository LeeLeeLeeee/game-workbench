import { PLAY_ID, type Parsed } from './playAssets'
import type { RunOutcome } from './types'

export const GYM_NAME = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,119}$/
export const GYM_RUN_ID = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,139}$/

export interface BugMemo {
  version: 1
  id: string
  item: string
  input: string | null
  expected: string
  actual: string
  state: 'open' | 'verified'
  createdAt: string
  updatedAt: string
  experiment?: string
  verifiedRun?: string
}

export interface BugMemoDraft {
  id?: string
  item: string
  input: string | null
  expected: string
  actual: string
  state: 'open' | 'verified'
}

export interface BugMemoEntry {
  id: string
  memo: BugMemo | null
  problem: string | null
  verifyBlock: string | null
  latestOutcome: RunOutcome | null
}

export function parseBugMemo(value: unknown): Parsed<BugMemo> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problems: ['메모를 읽을 수 없습니다'] }
  const v = value as Record<string, unknown>
  const problems: string[] = []
  if (v.version !== 1) problems.push('version: 1이어야 합니다')
  if (typeof v.id !== 'string' || !PLAY_ID.test(v.id)) problems.push('메모 ID가 올바르지 않습니다')
  if (typeof v.item !== 'string' || !GYM_NAME.test(v.item)) problems.push('장면 이름이 올바르지 않습니다')
  if (v.input !== null && (typeof v.input !== 'string' || !GYM_NAME.test(v.input))) problems.push('입력 이름이 올바르지 않습니다')
  for (const key of ['expected', 'actual'] as const) {
    if (typeof v[key] !== 'string' || !v[key].trim() || v[key].length > 500) problems.push(`${key === 'expected' ? '기대했던 결과' : '실제로 일어난 일'}는 1–500자여야 합니다`)
  }
  if (v.state !== 'open' && v.state !== 'verified') problems.push('메모 상태가 올바르지 않습니다')
  for (const key of ['createdAt', 'updatedAt'] as const) {
    if (typeof v[key] !== 'string' || !Number.isFinite(Date.parse(v[key]))) problems.push('메모 시각이 올바르지 않습니다')
  }
  if (v.experiment !== undefined && (typeof v.experiment !== 'string' || !PLAY_ID.test(v.experiment))) problems.push('실험 ID가 올바르지 않습니다')
  if (v.verifiedRun !== undefined && (typeof v.verifiedRun !== 'string' || !GYM_RUN_ID.test(v.verifiedRun))) problems.push('실행 ID가 올바르지 않습니다')
  if (problems.length) return { ok: false, problems }
  const memo: BugMemo = { version: 1, id: v.id as string, item: v.item as string, input: v.input as string | null,
    expected: v.expected as string, actual: v.actual as string, state: v.state as BugMemo['state'], createdAt: v.createdAt as string, updatedAt: v.updatedAt as string }
  if (typeof v.experiment === 'string') memo.experiment = v.experiment
  if (typeof v.verifiedRun === 'string') memo.verifiedRun = v.verifiedRun
  return { ok: true, value: memo }
}
