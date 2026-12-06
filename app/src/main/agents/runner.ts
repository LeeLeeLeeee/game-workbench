// Starts one agent CLI per target as a child process group, turns its output into activity lines, stops it, and keeps
// a record per run in <dir>/<target hash>/<run id>/ (run.json, activity.log, output.log) so the last result survives a
// restart. No Electron here: the unit tests drive it with a fake agent script.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { AGENT_IDS, agentTargetKey, type AgentActivityLine, type AgentId, type AgentRunLog, type AgentRunState, type AgentRunView, type AgentLaunchResult, type AgentStepProgress, type AgentTarget, type DecisionMark, MAKE_NO_PROGRESS, START_FAILED } from '../../shared/agents'
import { isReadyAssetKind } from '../../shared/maker/kinds'
import type { ActionResult } from '../../shared/types'
import { isRecord, writeJsonAtomic } from '../workbench'
import { oneLine, type LineEvent } from './activity'
import { providerOf } from './providers'

export interface RunSpec {
  target: AgentTarget
  agent: AgentId
  executable: string
  /** Spawned as is, never through a shell. */
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  agyDesign?: { id: string; dir: string; executable: string; python: string; env: NodeJS.ProcessEnv }
  /** The model and thinking depth chosen in 설정, for the first activity line (empty: the program's defaults). */
  choice?: string
  /** A make target's last saved decision now (AgentRunView.decision); left out when unknown. */
  decision?: DecisionMark | null
  /** Current make step and last completion time, when status can be read. */
  progress?: () => AgentStepProgress | undefined
  /** Removes temporary provider files after the process group ends. */
  cleanup?: () => void
}

export interface RunnerOptions {
  /** Where run records go, e.g. <userData>/agent-runs. */
  dir: string
  onUpdate: (run: AgentRunView) => void
  /** SIGTERM, then SIGKILL after this long. */
  stopGraceMs?: number
}

export interface AgentRunner {
  start(spec: RunSpec): AgentLaunchResult
  /** Resolves once the whole process group is gone. */
  stop(key: string, reason?: string): Promise<ActionResult>
  /** The running or the last run of a target, also from an earlier app session; null when it never ran. */
  get(key: string): AgentRunView | null
  log(key: string): AgentRunLog | null
  /**
   * A start that failed before any process existed, kept as the target's last run (failed, with `reason`) so the
   * screens say why it stopped. Skipped (null) while a run of the target is going on. `decision` as in RunSpec.
   */
  recordFailure(target: AgentTarget, agent: AgentId, reason: string, decision?: DecisionMark | null): AgentRunView | null
  running(): AgentRunView[]
  stopAll(reason: string): Promise<void>
  /** Last resort on process exit: SIGKILL every group, no waiting. */
  killAll(): void
}

/** Byte caps of the raw output file and of one stored line (e.g. an image read back as base64). */
export const OUTPUT_MAX = 10 * 1024 * 1024
const LINE_MAX = 64 * 1024
/** A line without a newline is held in memory up to this many characters, then cut. */
const PARSE_MAX = 1024 * 1024
const ACTIVITY_MAX = 1024 * 1024
/** Kept free in activity.log for the cap notice and the final 종료 line. */
const ACTIVITY_RESERVE = 8 * 1024
const TEXT_MAX = 300
const MEMORY_LINES = 500
const MOVEMENT_UPDATE_MS = 30_000
/** Older run folders of the same target are removed when a new run starts. */
const KEEP_RUNS = 20
/** Finished runs kept in memory (with their activity lines); older ones are read back from disk. */
const RECENT_RUNS = 20
/** After SIGKILL, how long to wait for the group to disappear before recording the end anyway. */
const KILL_WAIT_MS = 2000

const LONG_LINE = ' …[줄이 길어 잘랐습니다]'
const OUTPUT_FULL = '[기록 상한에 도달해 이후 출력은 저장하지 않습니다]\n'
const ORPHAN = '이전 앱 세션에서 시작한 실행이 아직 끝나지 않았습니다. 진행 상황은 볼 수 없으며 멈추기로 정리할 수 있습니다.'
const LOST = '앱이 종료되어 실행 결과를 확인하지 못했습니다.'
const STATES: readonly AgentRunState[] = ['running', 'succeeded', 'failed', 'stopped']

interface RunRecord extends AgentRunView {
  version: 1
  executable?: string
  args?: string[]
  cwd?: string
  pid?: number | null
  /** `ps -o lstart` of the leader at start: tells our process from a later one that got the same PID. */
  pidStart?: string | null
}

interface Live {
  record: RunRecord
  lastEmittedAt: number
  child: ChildProcess
  agyDesign?: ChildProcess
  folder: string
  lines: AgentActivityLine[]
  outputBytes: number
  outputFull: boolean
  activityBytes: number
  activityFull: boolean
  stopReason: string | null
  spawnError: string | null
  end: LineEvent['end']
  protocolError?: string
  cleanup?: () => void
  blockCandidate?: string
  lateBlockAt?: string
  initialProgress?: AgentStepProgress
  progress: RunSpec['progress']
  lastError: string | null
  lastStderr: string | null
  exit: { code: number | null; signal: NodeJS.Signals | null } | null
  killTimer: NodeJS.Timeout | null
  exited: Promise<void>
  resolveExited: () => void
}

interface Finished { record: RunRecord; lines: AgentActivityLine[]; folder: string }

const hashKey = (key: string): string => createHash('sha256').update(key).digest('hex').slice(0, 16)
export const runId = (): string => `${new Date().toISOString().replace(/[-:.TZ]/g, '')}-${randomUUID().slice(0, 8)}`
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const clip = (text: string): string => (text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1)}…` : text)

const view = (r: RunRecord): AgentRunView => ({
  id: r.id, key: r.key, target: r.target, agent: r.agent, state: r.state, stopping: r.stopping, startedAt: r.startedAt,
  endedAt: r.endedAt, exitCode: r.exitCode, activity: r.activity, reason: r.reason, denied: [...r.denied],
  ...(r.movedAt !== undefined ? { movedAt: r.movedAt } : {}),
  ...(r.activityAt !== undefined ? { activityAt: r.activityAt } : {}),
  ...(r.blockedReason !== undefined ? { blockedReason: r.blockedReason } : {}),
  ...(r.blockedAt !== undefined ? { blockedAt: r.blockedAt } : {}),
  ...(r.blockedStep !== undefined ? { blockedStep: r.blockedStep } : {}),
  ...(r.report !== undefined ? { report: r.report } : {}),
  ...(r.warning !== undefined ? { warning: r.warning } : {}),
  ...(r.advanced !== undefined ? { advanced: r.advanced } : {}),
  ...(r.stage !== undefined ? { stage: r.stage } : {}),
  ...(r.assetKind !== undefined ? { assetKind: r.assetKind } : {}),
  ...(r.typicalMinutes !== undefined ? { typicalMinutes: r.typicalMinutes } : {}),
  ...(r.decision !== undefined ? { decision: r.decision } : {})
})

const str = (v: unknown): v is string => typeof v === 'string'
const strOrNull = (v: unknown): boolean => v === null || typeof v === 'string'

/** A record of this target with every field the screen uses; anything else is skipped. */
function readRecord(folder: string, key?: string): RunRecord | null {
  let v: unknown
  try {
    v = JSON.parse(readFileSync(join(folder, 'run.json'), 'utf8'))
  } catch {
    return null
  }
  if (!isRecord(v) || v.version !== 1 || !str(v.id) || !str(v.key) || (key !== undefined && v.key !== key) || !isRecord(v.target) || !str(v.target.kind)) return null
  if (!AGENT_IDS.includes(v.agent as AgentId) || !STATES.includes(v.state as AgentRunState) || typeof v.stopping !== 'boolean') return null
  if (!str(v.startedAt) || !strOrNull(v.endedAt) || !(v.exitCode === null || typeof v.exitCode === 'number') || !str(v.activity) || !strOrNull(v.reason)) return null
  if (!Array.isArray(v.denied) || !v.denied.every(str)) return null
  if (v.movedAt !== undefined && !str(v.movedAt)) return null
  if (v.activityAt !== undefined && !str(v.activityAt)) return null
  if (v.blockedReason !== undefined && !str(v.blockedReason)) return null
  if (v.blockedAt !== undefined && !str(v.blockedAt)) return null
  if (v.blockedStep !== undefined && !str(v.blockedStep)) return null
  if (v.report !== undefined && !str(v.report)) return null
  if (v.warning !== undefined && !str(v.warning)) return null
  if (v.advanced !== undefined && typeof v.advanced !== 'boolean') return null
  if (v.stage !== undefined && !str(v.stage)) return null
  if (v.assetKind !== undefined && !isReadyAssetKind(v.assetKind)) return null
  if (v.typicalMinutes !== undefined && (typeof v.typicalMinutes !== 'number' || !Number.isInteger(v.typicalMinutes) || v.typicalMinutes < 1)) return null
  if (v.decision !== undefined && v.decision !== null && !(isRecord(v.decision) && str(v.decision.id) && str(v.decision.at))) return null
  return v as unknown as RunRecord
}

/** Start time of a process, or null when there is no such process (or ps is missing). */
function processStart(pid: number): string | null {
  try {
    return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
  } catch {
    return null
  }
}

/** Some process is still in the group. */
function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * The group of a run recorded as running by an earlier app session is still there: its leader has the recorded start
 * time, or the leader is gone but members remain (a group id is not given to a new group while members exist).
 */
function orphanAlive(r: RunRecord): boolean {
  if (typeof r.pid !== 'number' || !r.pidStart) return false
  const leader = processStart(r.pid)
  return leader !== null ? leader === r.pidStart : groupAlive(r.pid)
}

async function waitGone(pgid: number, ms: number): Promise<void> {
  const until = Date.now() + ms
  while (groupAlive(pgid) && Date.now() < until) await sleep(20)
}

/** Kills a process group: SIGTERM, SIGKILL after the grace, then waits until it is gone (bounded). */
async function endGroup(pgid: number, graceMs: number): Promise<void> {
  if (!groupAlive(pgid)) return
  try { process.kill(-pgid, 'SIGTERM') } catch { /* already gone */ }
  await waitGone(pgid, graceMs)
  if (!groupAlive(pgid)) return
  try { process.kill(-pgid, 'SIGKILL') } catch { /* already gone */ }
  await waitGone(pgid, KILL_WAIT_MS)
}

/** The longest start of `text` within `max` UTF-8 bytes, not splitting a character. */
function cutBytes(text: string, max: number): string {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length <= max) return text
  let end = max
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--
  return bytes.subarray(0, end).toString('utf8')
}

/** Splits a stream into lines; a line is held up to PARSE_MAX characters and then reported as cut. */
function lines(stream: NodeJS.ReadableStream, onLine: (line: string, cut: boolean) => void): void {
  let rest = ''
  let cut = false
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    const parts = chunk.split('\n')
    parts.forEach((part, i) => {
      if (!cut) {
        rest += part
        if (rest.length > PARSE_MAX) [rest, cut] = [rest.slice(0, PARSE_MAX), true]
      }
      if (i === parts.length - 1) return
      onLine(rest.replace(/\r$/, ''), cut)
      ;[rest, cut] = ['', false]
    })
  })
  stream.on('end', () => {
    if (rest || cut) onLine(rest, cut)
    ;[rest, cut] = ['', false]
  })
}

export function createAgentRunner({ dir, onUpdate, stopGraceMs = 5000 }: RunnerOptions): AgentRunner {
  const live = new Map<string, Live>()
  const recent = new Map<string, Finished>()
  /** Runs an earlier app session left running whose process group still exists: they block a new run. */
  const orphans = new Map<string, RunRecord>()

  type Timing = { bucket: string; ms: number }
  let timings: Map<string, Timing> | undefined
  const bucketOf = (progress: Pick<AgentStepProgress, 'stage' | 'assetKind'>): string | null =>
    progress.stage && progress.assetKind ? `${progress.assetKind}/${progress.stage}` : null

  const rememberTiming = (folder: string, record: RunRecord | null): void => {
    if (!timings || record?.target.kind !== 'make' || record.state === 'running' || !record.advanced || record.endedAt === null) return
    const bucket = bucketOf(record)
    const ms = Date.parse(record.endedAt) - Date.parse(record.startedAt)
    if (bucket !== null && ms >= 0) timings.set(folder, { bucket, ms })
  }

  // Snapshot the estimate at launch. Only this first estimate needs to walk the archive.
  const estimate = (progress: AgentStepProgress): number | undefined => {
    const bucket = bucketOf(progress)
    if (bucket === null) return undefined
    if (!timings) {
      timings = new Map()
      for (const hash of readdirSync(dir, { withFileTypes: true })) {
        if (!hash.isDirectory() || !/^[a-f0-9]{16}$/.test(hash.name)) continue
        const targetDir = join(dir, hash.name)
        for (const run of readdirSync(targetDir, { withFileTypes: true })) {
          if (!run.isDirectory()) continue
          const folder = join(targetDir, run.name)
          rememberTiming(folder, readRecord(folder))
        }
      }
    }
    const values = [...timings.values()].filter((timing) => timing.bucket === bucket).map((timing) => timing.ms).sort((a, b) => a - b)
    if (values.length < 2) return undefined
    const middle = Math.floor(values.length / 2)
    const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2
    return Math.max(1, Math.round(median / 60_000))
  }

  const signalGroup = (l: Live, signal: NodeJS.Signals): void => {
    for (const child of [l.child, l.agyDesign]) {
      if (child?.pid === undefined) continue
      try {
        process.kill(-child.pid, signal) // detached: the child leads its own process group
      } catch {
        try { child.kill(signal) } catch { /* already gone */ }
      }
    }
  }

  const terminate = (l: Live): void => {
    signalGroup(l, 'SIGTERM')
    l.killTimer ??= setTimeout(() => signalGroup(l, 'SIGKILL'), stopGraceMs)
  }

  const release = (l: Live): void => {
    const cleanup = l.cleanup
    l.cleanup = undefined
    cleanup?.()
  }

  const save = (l: Live): void => writeJsonAtomic(join(l.folder, 'run.json'), l.record)
  const emit = (l: Live, at = Date.now()): void => {
    l.lastEmittedAt = at
    onUpdate(view(l.record))
  }

  const writeOutput = (l: Live, line: string, cut: boolean): void => {
    if (l.outputFull) return
    const text = cut || Buffer.byteLength(line) > LINE_MAX ? `${cutBytes(line, LINE_MAX)}${LONG_LINE}` : line
    const row = `${text}\n`
    const bytes = Buffer.byteLength(row)
    const file = join(l.folder, 'output.log')
    if (l.outputBytes + bytes > OUTPUT_MAX - Buffer.byteLength(OUTPUT_FULL)) {
      appendFileSync(file, OUTPUT_FULL)
      l.outputFull = true
      return
    }
    appendFileSync(file, row)
    l.outputBytes += bytes
  }

  /** `last` (the 종료 line) may use the reserve, so the log always ends with how the run ended. */
  const note = (l: Live, text: string, current = true, last = false): void => {
    const line = { at: new Date().toISOString(), text: clip(text.replace(/\r?\n/g, ' ')) }
    l.lines.push(line)
    if (l.lines.length > MEMORY_LINES) l.lines.shift()
    if (current) l.record.activity = line.text
    const file = join(l.folder, 'activity.log')
    const row = `${line.at}\t${line.text}\n`
    const bytes = Buffer.byteLength(row)
    if (l.activityFull && !last) return
    if (l.activityBytes + bytes > ACTIVITY_MAX - (last ? 0 : ACTIVITY_RESERVE)) {
      if (last || l.activityFull) return
      const notice = `${line.at}\t[활동 기록 상한에 도달해 이후 줄은 저장하지 않습니다]\n`
      appendFileSync(file, notice)
      l.activityBytes += Buffer.byteLength(notice)
      l.activityFull = true
      return
    }
    appendFileSync(file, row)
    l.activityBytes += bytes
  }

  const finish = (l: Live): void => {
    if (l.record.state !== 'running') return
    if (l.killTimer) clearTimeout(l.killTimer)
    release(l)
    const code = l.exit?.code ?? null
    const signal = l.exit?.signal ?? null
    const fallback = signal ? `신호 ${signal}로 끝났습니다.` : `종료 코드 ${code ?? '없음'}로 끝났습니다.`
    const finalProgress = l.progress?.()
    const initial = l.initialProgress
    if (finalProgress !== undefined) {
      const previousTime = initial === undefined ? l.record.startedAt : initial.at
      l.record.advanced = (initial !== undefined && finalProgress.step !== initial.step) ||
        (finalProgress.at !== null && (previousTime === null || Date.parse(finalProgress.at) > Date.parse(previousTime)))
    }
    const recorded = finalProgress?.result
    const failedDuringRun = recorded?.state === 'failed' && recorded.at !== initial?.result?.at &&
      Date.parse(recorded.at) >= Date.parse(l.record.startedAt)
    let state: AgentRunView['state'] = 'failed'
    let reason: string | null = null
    if (l.protocolError) reason = l.protocolError
    else if (l.stopReason !== null) [state, reason] = ['stopped', l.stopReason]
    else if (l.spawnError !== null) reason = l.spawnError
    else if (recorded !== undefined && (failedDuringRun || recorded.at === l.lateBlockAt)) {
      state = recorded.state
      reason = recorded.reason ?? (state === 'failed' ? '제작 단계가 실패했습니다.' : null)
      l.record.activity = reason ?? '제작 단계 결과를 기록했습니다.'
    } else if (providerOf(l.record.agent).requiresResult && !l.end) reason = 'agy의 실행 결과 줄을 받지 못했습니다.'
    else if (l.blockCandidate && !l.record.advanced && (l.end?.blocked || l.end?.ok !== false && code !== null)) {
      reason = l.record.blockedReason = l.blockCandidate
      note(l, `막힘: ${reason}`)
    }
    else if (code === 0 && (l.end?.ok !== false || l.end.blocked && l.record.advanced)) {
      if (l.record.target.kind === 'make' && l.record.advanced === false) reason = MAKE_NO_PROGRESS
      else state = 'succeeded'
    }
    else reason = (l.end && !l.end.ok ? l.end.message : null) ?? l.lastError ?? l.lastStderr ?? fallback
    l.record = { ...l.record, state, stopping: false, endedAt: new Date().toISOString(), exitCode: code, reason,
      ...(l.end?.report?.trim() ? { report: l.end.report } : {}) }
    const outcome = state === 'failed' && reason === l.record.blockedReason ? '막힘' :
      { succeeded: '성공', failed: '실패', stopped: '멈춤', running: '' }[state]
    note(l, `종료: ${outcome}${code === null ? '' : ` (코드 ${code})`}${reason ? ` · ${oneLine(reason)}` : ''}`, false, true)
    save(l)
    rememberTiming(l.folder, l.record)
    // Only the record and its lines stay in memory; the process, its streams and listeners go.
    live.delete(l.record.key)
    recent.delete(l.record.key)
    recent.set(l.record.key, { record: l.record, lines: l.lines, folder: l.folder })
    if (recent.size > RECENT_RUNS) recent.delete(recent.keys().next().value!)
    emit(l)
    l.resolveExited()
  }

  /** The leader exited and its pipes closed: end what it left in its group before the run counts as ended. */
  const settle = async (l: Live): Promise<void> => {
    await Promise.all([l.child.pid, l.agyDesign?.pid].map((pid) => pid === undefined ? undefined : endGroup(pid, stopGraceMs)))
    finish(l)
  }

  const prune = (targetDir: string): void => {
    const old = readdirSync(targetDir).sort().reverse().slice(KEEP_RUNS - 1)
    for (const name of old) {
      const folder = join(targetDir, name)
      rmSync(folder, { recursive: true, force: true })
      timings?.delete(folder)
    }
  }

  const close = (r: RunRecord, state: AgentRunState, reason: string): RunRecord => {
    const ended: RunRecord = { ...r, state, stopping: false, endedAt: new Date().toISOString(), reason }
    writeJsonAtomic(join(dir, hashKey(r.key), r.id, 'run.json'), ended)
    orphans.delete(r.key)
    return ended
  }

  /** The newest valid record; a `running` one from an earlier session is an orphan while its group lives. */
  const fromDisk = (key: string): RunRecord | null => {
    const known = orphans.get(key)
    if (known !== undefined) {
      // Being stopped: stop records and tells its end, once (T7 final P3-2).
      if (known.stopping || orphanAlive(known)) return known
      // Seen running in this session and now gone: no process of ours ends it, so the screens hear it here, once
      // (T7 re-review P3-1). A record found ended on its first read is not told: nothing showed it running.
      const ended = close(known, 'failed', LOST)
      onUpdate(view(ended))
      return ended
    }
    const targetDir = join(dir, hashKey(key))
    if (!existsSync(targetDir)) return null
    for (const name of readdirSync(targetDir).sort().reverse()) {
      const record = readRecord(join(targetDir, name), key)
      if (record === null) continue
      if (record.state !== 'running') return record
      if (!orphanAlive(record)) return close(record, 'failed', LOST)
      const orphan = { ...record, stopping: false, activity: ORPHAN, movedAt: undefined, activityAt: undefined }
      orphans.set(key, orphan)
      return orphan
    }
    return null
  }

  /** 멈추기 of a run from an earlier session in progress: a second one waits for it, so the end is told once (T7 last P3). */
  const stoppingOrphans = new Map<string, Promise<ActionResult>>()

  const stop = async (key: string, reason = '사용자가 멈췄습니다.'): Promise<ActionResult> => {
    const l = live.get(key)
    if (l === undefined) {
      const already = stoppingOrphans.get(key)
      if (already) return already
      const orphan = fromDisk(key)
      if (orphan === null || orphan.state !== 'running' || typeof orphan.pid !== 'number') return { ok: false, message: '실행 중인 에이전트가 없습니다.' }
      const pid = orphan.pid
      const stopping = { ...orphan, stopping: true }
      orphans.set(key, stopping)
      onUpdate(view(stopping))
      const ending = (async (): Promise<ActionResult> => {
        await endGroup(pid, stopGraceMs)
        onUpdate(view(close(orphan, 'stopped', reason)))
        return { ok: true }
      })().finally(() => stoppingOrphans.delete(key))
      stoppingOrphans.set(key, ending)
      return ending
    }
    if (l.record.state !== 'running') return { ok: false, message: '실행 중인 에이전트가 없습니다.' }
    l.stopReason ??= reason
    l.record = { ...l.record, stopping: true }
    emit(l)
    terminate(l)
    await l.exited
    return { ok: true }
  }

  return {
    stop,

    start(spec) {
      const key = agentTargetKey(spec.target)
      if (live.has(key)) return { ok: false, message: '이 작업은 이미 에이전트가 실행 중입니다. 끝나거나 멈춘 뒤 다시 실행하세요.' }
      if (fromDisk(key)?.state === 'running') return { ok: false, message: '이전 앱 세션에서 시작한 에이전트가 아직 실행 중입니다. 멈추기로 정리한 뒤 다시 실행하세요.' }
      const targetDir = join(dir, hashKey(key))
      mkdirSync(targetDir, { recursive: true })
      prune(targetDir)
      const id = spec.agyDesign?.id ?? runId()
      const folder = join(targetDir, id)
      mkdirSync(folder)
      const initialProgress = spec.progress?.()
      const typicalMinutes = spec.target.kind === 'make' && initialProgress !== undefined ? estimate(initialProgress) : undefined
      const startedAt = new Date().toISOString()
      const child = spawn(spec.executable, spec.args, { cwd: spec.cwd, env: spec.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let resolveExited = (): void => undefined
      const exited = new Promise<void>((resolve) => { resolveExited = resolve })
      const l: Live = {
        record: {
          version: 1, id, key, target: spec.target, agent: spec.agent, state: 'running', stopping: false, startedAt,
          endedAt: null, exitCode: null, activity: '시작하는 중', activityAt: startedAt, movedAt: startedAt, reason: null, denied: [],
          executable: spec.executable, args: spec.args, cwd: spec.cwd, pid: child.pid ?? null,
          pidStart: child.pid === undefined ? null : processStart(child.pid),
          ...(initialProgress?.stage !== undefined ? { stage: initialProgress.stage } : {}),
          ...(initialProgress?.assetKind !== undefined ? { assetKind: initialProgress.assetKind } : {}),
          ...(typicalMinutes !== undefined ? { typicalMinutes } : {}),
          ...(spec.decision !== undefined ? { decision: spec.decision } : {})
        },
        lastEmittedAt: 0, child, folder, lines: [], outputBytes: 0, outputFull: false, activityBytes: 0, activityFull: false, stopReason: null, spawnError: null,
        end: undefined, cleanup: spec.cleanup, progress: spec.progress, initialProgress, lastError: null, lastStderr: null, exit: null, killTimer: null, exited, resolveExited
      }
      live.set(key, l)
      const read = providerOf(spec.agent).createActivityParser()
      lines(child.stdout!, (line, cut) => {
        const now = Date.now()
        const at = new Date(now).toISOString()
        l.record.movedAt = at
        writeOutput(l, line, cut)
        const events = cut ? [] : read(line)
        const previousActivity = l.record.activity
        const previousLog = l.lines.at(-1)
        const previousWarning = l.record.warning
        const previousDenials = l.record.denied.length
        const result = events.some((e) => e.blockCandidate || e.denied) ? l.progress?.()?.result : undefined
        // A refusal after a new stage result belongs in the log, including the provider's final summary.
        const logOnly = result !== undefined && result.at !== l.initialProgress?.result?.at &&
          Date.parse(result.at) >= Date.parse(l.record.startedAt)
        if (logOnly) l.lateBlockAt = result.at
        for (const e of events) {
          if (e.end) l.end = e.end
          if (logOnly) {
            const activity = e.log === null ? undefined : e.log ?? e.activity ?? (e.denied ? `권한 없음: ${e.denied}` : e.blockCandidate)
            if (activity) note(l, activity, false)
            continue
          }
          const log = e.log === undefined ? e.activity : e.log
          if (log) note(l, log, false)
          if (e.activity && !e.warning && !e.denied) l.record.activity = clip(e.activity)
          if (e.denied) l.record.denied.push(e.denied)
          if (e.warning) l.record.warning = e.warning
          if (e.blockCandidate) l.blockCandidate = e.blockCandidate
          if (e.error) l.lastError = e.error
          if (e.fatal && l.stopReason === null) {
            l.protocolError = e.fatal
            note(l, e.fatal)
            terminate(l)
          }
        }
        const noticeChanged = l.record.warning !== previousWarning || l.record.denied.length !== previousDenials
        if (noticeChanged) save(l)
        const activityChanged = l.record.activity !== previousActivity
        if (activityChanged) l.record.activityAt = at
        const visibleChange = noticeChanged || activityChanged || l.lines.at(-1) !== previousLog
        if (l.record.state === 'running' && (visibleChange || now - l.lastEmittedAt >= MOVEMENT_UPDATE_MS)) emit(l, now)
      })
      lines(child.stderr!, (line, cut) => {
        writeOutput(l, `[stderr] ${line}`, cut)
        if (line.trim()) l.lastStderr = oneLine(line, 300)
      })
      child.on('error', (error: NodeJS.ErrnoException) => {
        l.spawnError = `${spec.executable}을(를) 실행하지 못했습니다${error.code ? ` (${error.code})` : ''}: ${error.message}`
        if (child.pid === undefined) finish(l)
      })
      child.on('exit', (code, signal) => {
        l.exit = { code, signal }
        // Anything the agent left running in its group would keep the output pipes open.
        terminate(l)
      })
      const design = spec.agyDesign
      if (child.pid !== undefined && design) {
        const agy = spawn(design.python, ['tools/make/agy_design.py', 'run', design.dir, '--run', id], {
          cwd: spec.cwd, detached: true, stdio: 'ignore',
          env: { ...design.env, WB_AGENT_SCOPE: undefined, WB_AGY_DESIGN_EXECUTABLE: design.executable, WB_AGY_DESIGN_STARTED_AT: startedAt }
        })
        l.agyDesign = agy
        agy.on('error', (error) => console.warn('agy 디자인 작업을 시작하지 못했습니다.', error))
        agy.on('close', async () => {
          if (agy.pid !== undefined) await endGroup(agy.pid, stopGraceMs)
          l.agyDesign = undefined
        })
      }
      child.on('close', () => void settle(l))
      note(l, `${providerOf(spec.agent).label}를 시작합니다.${spec.choice ? ` (${spec.choice})` : ''}`)
      save(l)
      emit(l)
      return { ok: true, run: view(l.record) }
    },

    get(key) {
      const l = live.get(key)
      if (l !== undefined) return view(l.record)
      if (!orphans.has(key) && recent.has(key)) return view(recent.get(key)!.record)
      const record = fromDisk(key)
      return record === null ? null : view(record)
    },

    log(key) {
      const l = live.get(key)
      if (l !== undefined) return { lines: [...l.lines], outputFile: join(l.folder, 'output.log') }
      const done = recent.get(key)
      if (done !== undefined) return { lines: [...done.lines], outputFile: join(done.folder, 'output.log') }
      const record = fromDisk(key)
      if (record === null) return null
      const folder = join(dir, hashKey(key), record.id)
      let text = ''
      try { text = readFileSync(join(folder, 'activity.log'), 'utf8') } catch { /* no activity written */ }
      const parsed = text.split('\n').filter(Boolean).map((row) => {
        const tab = row.indexOf('\t')
        return { at: row.slice(0, tab), text: row.slice(tab + 1) }
      })
      return { lines: parsed.slice(-MEMORY_LINES), outputFile: join(folder, 'output.log') }
    },

    recordFailure(target, agent, reason, decision) {
      const key = agentTargetKey(target)
      if (live.has(key) || fromDisk(key)?.state === 'running') return null
      const targetDir = join(dir, hashKey(key))
      mkdirSync(targetDir, { recursive: true })
      prune(targetDir)
      const id = runId()
      const folder = join(targetDir, id)
      mkdirSync(folder)
      const at = new Date().toISOString()
      const record: RunRecord = { version: 1, id, key, target, agent, state: 'failed', stopping: false, startedAt: at, endedAt: at, exitCode: null,
        activity: START_FAILED, reason, denied: [], ...(decision !== undefined ? { decision } : {}) }
      const line = { at, text: clip(`종료: 실패 · ${oneLine(reason)}`) }
      appendFileSync(join(folder, 'activity.log'), `${line.at}\t${line.text}\n`)
      writeJsonAtomic(join(folder, 'run.json'), record)
      recent.delete(key)
      recent.set(key, { record, lines: [line], folder })
      if (recent.size > RECENT_RUNS) recent.delete(recent.keys().next().value!)
      onUpdate(view(record))
      return view(record)
    },

    running() {
      return [...live.values()].filter((l) => l.record.state === 'running').map((l) => view(l.record))
    },

    async stopAll(reason) {
      await Promise.all([...live.keys()].map((key) => stop(key, reason)))
    },

    killAll() {
      for (const l of live.values()) {
        signalGroup(l, 'SIGKILL')
        release(l)
      }
    }
  }
}
