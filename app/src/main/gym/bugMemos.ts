import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GYM_NAME, GYM_RUN_ID, parseBugMemo, type BugMemo, type BugMemoDraft, type BugMemoEntry } from '../../shared/bugMemos'
import { didRunPass } from '../../shared/gymStatus'
import { PLAY_ID } from '../../shared/playAssets'
import type { ExperimentRequest } from '../../shared/experiments'
import type { PlaySaveResult, RunMeta } from '../../shared/types'
import { writeJsonAtomic } from '../workbench'
import { createExperiment, getExperiment, saveRequest } from './experiments'
import { loadItem } from './item'
import { listRunMetas, listSavedInputs, paths, readRunResult } from './store'
import { realInside } from '../infra/pathGuard'
import { sha256File } from '../infra/jsonStore'

const message = (error: unknown): string => error instanceof Error ? error.message : String(error)
const hash = sha256File

function folder(game: string, create = false): string | null {
  let dir = game
  for (const part of ['gym', 'bugs']) {
    dir = join(dir, part)
    const missing = !existsSync(dir)
    if (missing && !create) return null
    if (missing) mkdirSync(dir)
    const stat = lstatSync(dir)
    if (stat.isSymbolicLink() || !stat.isDirectory() || !realInside(dir, game)) throw new Error('메모 폴더는 게임 안의 일반 폴더여야 합니다.')
  }
  return dir
}

function readMemo(game: string, id: string): BugMemo {
  if (!PLAY_ID.test(id) || !folder(game)) throw new Error('메모를 읽을 수 없습니다')
  const file = paths.bug(game, id)
  if (lstatSync(file).isSymbolicLink() || !lstatSync(file).isFile()) throw new Error('메모를 읽을 수 없습니다')
  const parsed = parseBugMemo(JSON.parse(readFileSync(file, 'utf8')))
  if (!parsed.ok || parsed.value.id !== id) throw new Error('메모를 읽을 수 없습니다')
  return parsed.value
}

async function connection(game: string, memo: BugMemo): Promise<string | null> {
  const def = await loadItem(game, memo.item)
  if (!def) return '장면이 없습니다'
  if (def.usesInput && memo.input === null) return '입력 연결 필요'
  if (memo.input !== null && !(await listSavedInputs(game, memo.item)).some((input) => input.name === memo.input)) return '입력이 없습니다'
  if (memo.input !== null) {
    const file = paths.input(game, memo.input)
    if (lstatSync(file).isSymbolicLink() || !realInside(file, game)) return '입력이 없습니다'
  }
  return null
}

async function evidence(game: string, repo: string, memo: BugMemo): Promise<{ block: string | null; run: RunMeta | null }> {
  const problem = await connection(game, memo)
  if (problem) return { block: problem, run: null }
  const def = await loadItem(game, memo.item)
  if (!def?.hasJudge) return { block: '자동 판정이 있어야 확인할 수 있습니다', run: null }
  const run = (await listRunMetas(game, memo.item)).find((meta) => meta.input === memo.input) ?? null
  let after = Date.parse(memo.updatedAt)
  const inputHash = memo.input ? hash(paths.input(game, memo.input)) : null
  if (memo.experiment) {
    const view = getExperiment(game, repo, memo.experiment)
    const attempt = view.attempts.at(-1)
    const logic = attempt?.input?.logic
    const ref = logic?.files.find((file) => file.path === `gym/inputs/${memo.input}.json`)
    if (!attempt?.result || logic?.bug?.id !== memo.id || logic.bug.input !== memo.input || (memo.input && ref?.sha256 !== inputHash)) return { block: '다시 검사한 뒤 확인하세요', run }
    after = Math.max(after, Date.parse(attempt.result.savedAt), Date.parse(attempt.record.createdAt))
  }
  if (!run || !GYM_RUN_ID.test(run.runId) || run.item !== memo.item || !didRunPass(run.outcome) || !Number.isFinite(after) || !Number.isFinite(Date.parse(run.at)) || Date.parse(run.at) <= after || run.fingerprint !== def.fingerprint || (memo.input && run.inputSha256 !== inputHash)) return { block: '다시 검사한 뒤 확인하세요', run }
  const result = await readRunResult(game, memo.item, run.runId)
  if (!result || result.verdict !== 'pass' || result.item !== memo.item || result.input !== memo.input) return { block: '다시 검사한 뒤 확인하세요', run }
  return { block: null, run }
}

export async function listBugMemos(game: string, repo: string): Promise<BugMemoEntry[]> {
  const dir = folder(game)
  if (!dir) return []
  return Promise.all(readdirSync(dir).filter((file) => file.endsWith('.json')).sort().map(async (file): Promise<BugMemoEntry> => {
    const id = file.slice(0, -5)
    let memo: BugMemo | null = null
    try {
      memo = readMemo(game, id)
      const problem = await connection(game, memo)
      const proof = await evidence(game, repo, memo)
      return { id, memo, problem, verifyBlock: proof.block, latestOutcome: problem ? null : proof.run?.outcome ?? null }
    } catch (error) { return { id, memo, problem: memo ? message(error) : '메모를 읽을 수 없습니다', verifyBlock: '다시 검사한 뒤 확인하세요', latestOutcome: null } }
  }))
}

export async function saveBugMemo(game: string, repo: string, draft: BugMemoDraft): Promise<PlaySaveResult> {
  try {
    if (!GYM_NAME.test(draft.item)) throw new Error('장면 이름이 올바르지 않습니다')
    const previous = draft.id ? readMemo(game, draft.id) : null
    if (previous && previous.item !== draft.item) throw new Error('장면은 바꿀 수 없습니다')
    const at = new Date().toISOString()
    const changed = previous && (previous.input !== draft.input || previous.expected !== draft.expected || previous.actual !== draft.actual)
    if (previous && !changed && previous.state === draft.state) return { ok: true, id: previous.id }
    const memo: BugMemo = { ...previous, version: 1, id: previous?.id ?? `bug-${randomUUID()}`, item: draft.item, input: draft.input,
      expected: draft.expected, actual: draft.actual, state: changed ? 'open' : draft.state, createdAt: previous?.createdAt ?? at, updatedAt: at }
    delete memo.verifiedRun
    const parsed = parseBugMemo(memo)
    if (!parsed.ok) return { ok: false, message: parsed.problems.join(' · ') }
    if (memo.state === 'verified') {
      if (!previous) throw new Error('다시 검사한 뒤 확인하세요')
      const proof = await evidence(game, repo, previous)
      if (proof.block || !proof.run) throw new Error(proof.block ?? '다시 검사한 뒤 확인하세요')
      memo.verifiedRun = proof.run.runId
    }
    folder(game, true)
    writeJsonAtomic(paths.bug(game, memo.id), memo)
    return { ok: true, id: memo.id }
  } catch (error) { return { ok: false, message: message(error) } }
}

/** Uses the existing experiment/request path. No inputs or run results are copied into the memo. */
export async function requestBugFix(game: string, repo: string, id: string, request?: ExperimentRequest, run?: import('../../shared/types').GymFailure | null): Promise<PlaySaveResult & { experiment?: string }> {
  try {
    const memo = readMemo(game, id)
    if (run && run.item !== memo.item) throw new Error('고른 실패 실행과 버그 메모의 장면이 다릅니다.')
    const problem = await connection(game, memo)
    if (problem) throw new Error(problem)
    let experiment = memo.experiment
    let from: string | null = null
    if (experiment) {
      const view = getExperiment(game, repo, experiment)
      if (view.experiment.start.logic?.bug?.input !== memo.input) experiment = undefined
      else from = view.attempts.at(-1)?.record.id ?? null
    }
    if (!experiment) {
      const created = createExperiment(game, { name: `버그 메모 · ${memo.item}`, kind: 'logic', targetLabel: memo.item, scene: memo.item, staging: null, importedFrom: null, bug: { id, input: memo.input } })
      if (!created.ok) return created
      experiment = created.id
    }
    const latest = (await listRunMetas(game, memo.item)).find((run) => run.input === memo.input)
    const result = saveRequest(game, repo, experiment, {
      want: request?.want || memo.expected,
      problem: [request?.problem || memo.actual, latest ? `최근 검사: ${latest.outcome} · .workbench/runs/${memo.item}/${latest.runId}.json` : ''].filter(Boolean).join('\n'),
      keep: [request?.keep, `버그 메모 ${id}, ${memo.input ? `gym/inputs/${memo.input}.json` : '입력 없는 장면'} 및 기존 실행 기록을 보존합니다.`].filter(Boolean).join('\n')
    }, from, run)
    if (!result.ok) return result
    const next = { ...memo, experiment, state: 'open' as const, updatedAt: new Date().toISOString() }
    delete next.verifiedRun
    writeJsonAtomic(paths.bug(game, id), next)
    return { ...result, experiment }
  } catch (error) { return { ok: false, message: message(error) } }
}

export async function fixedBugScenes(game: string, repo: string): Promise<string[]> {
  return [...new Set((await listBugMemos(game, repo)).flatMap((entry) => entry.memo?.state === 'verified' && !entry.problem ? [entry.memo.item] : []))]
}
