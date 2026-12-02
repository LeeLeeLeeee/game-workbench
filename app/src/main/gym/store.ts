// Gym files inside a game folder (spec §2): saved inputs, attempt sessions, runs (+ app sidecars), gym judgments.
import { link, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import type { GymInput } from '../../shared/gymInput'
import type { Attempt, GymActual, GymFailure, GymJudgment, RunMeta, RunResult, Verdict } from '../../shared/types'
import { isRecord, readJudgments, updateJudgments } from '../workbench'

export const paths = {
  attempts: (game: string, item: string) => join(game, '.workbench', 'attempts', item),
  session: (game: string, item: string, session: string) => join(game, '.workbench', 'attempts', item, session),
  attempt: (game: string, item: string, session: string, n: number) =>
    join(game, '.workbench', 'attempts', item, session, `attempt-${n}.json`),
  runs: (game: string, item: string) => join(game, '.workbench', 'runs', item),
  runResult: (game: string, item: string, runId: string) => join(game, '.workbench', 'runs', item, `${runId}.json`),
  runMeta: (game: string, item: string, runId: string) => join(game, '.workbench', 'runs', item, `${runId}.meta.json`),
  bugs: (game: string) => join(game, 'gym', 'bugs'),
  bug: (game: string, id: string) => join(game, 'gym', 'bugs', `${id}.json`),
  gym: (game: string) => join(game, 'gym'),
  scene: (game: string, item: string) => join(game, 'gym', `${item}.tscn`),
  inputs: (game: string) => join(game, 'gym', 'inputs'),
  input: (game: string, name: string) => join(game, 'gym', 'inputs', `${name}.json`)
}

/** Parsed JSON, or null when missing or unreadable. The caller narrows the shape. */
export async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch {
    return null
  }
}

async function listDir(dir: string): Promise<string[]> {
  try {
    return await readdir(dir)
  } catch {
    return []
  }
}

/** Item names: `gym/*.tscn`, top level only, sorted. */
export async function listItemNames(game: string): Promise<string[]> {
  const names = (await listDir(paths.gym(game))).filter((f) => f.endsWith('.tscn')).map((f) => f.slice(0, -5))
  return names.sort()
}

// ───────────── Saved inputs ─────────────

function inputPattern(item: string): RegExp {
  return new RegExp(`^${item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)\\.json$`)
}

export function isSavedInput(v: unknown): v is GymInput {
  return isRecord(v) && typeof v.name === 'string' && Array.isArray(v.presses) && typeof v.frames === 'number' && isRecord(v.savedFrom)
}

/** `gym/inputs/<item>-<n>.json`, ordered by n. Unreadable files are skipped. */
export async function listSavedInputs(game: string, item: string): Promise<GymInput[]> {
  const pattern = inputPattern(item)
  const files = (await listDir(paths.inputs(game)))
    .map((f) => ({ f, n: Number(pattern.exec(f)?.[1]) }))
    .filter((x) => Number.isInteger(x.n))
    .sort((a, b) => a.n - b.n)
  const out: GymInput[] = []
  for (const { f } of files) {
    const v = await readJson(join(paths.inputs(game), f))
    if (isSavedInput(v)) out.push({ ...v, name: f.slice(0, -5) })
  }
  return out
}

/** Next `<item>-<n>` name: above every saved input and every input that has runs, so a deleted input's runs never attach to a new one. */
export async function nextInputName(game: string, item: string): Promise<string> {
  const pattern = inputPattern(item)
  const ran = (await listRunMetas(game, item)).flatMap((m) => (m.input ? [`${m.input}.json`] : []))
  const files = [...(await listDir(paths.inputs(game))), ...ran]
  const used = files.map((f) => Number(pattern.exec(f)?.[1])).filter(Number.isInteger)
  return `${item}-${Math.max(0, ...used) + 1}`
}

/** Publish the complete input under an unused name, even when two saves start together. */
export async function writeSavedInput(game: string, item: string, input: Omit<GymInput, 'name'>): Promise<GymInput> {
  const dir = paths.inputs(game)
  await mkdir(dir, { recursive: true })
  const temp = await mkdtemp(join(dir, '.save-'))
  const file = join(temp, 'input.json')
  try {
    for (;;) {
      const name = await nextInputName(game, item)
      const saved = { ...input, name }
      await writeFile(file, `${JSON.stringify(saved, null, 2)}\n`)
      try {
        await link(file, paths.input(game, name))
        return saved
      } catch (error) {
        if (!isRecord(error) || error.code !== 'EEXIST') throw error
      }
    }
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

// ───────────── Attempt sessions ─────────────

export interface SessionOnDisk {
  session: string
  /** ISO of the session start, from the `yyyyMMdd-HHmmss` id. */
  startedAt: string
  /** ISO of the newest attempt file (≈ when the window closed). */
  at: string
  attempts: Attempt[]
}

export function isAttempt(v: unknown): v is Attempt {
  return isRecord(v) && typeof v.attempt === 'number' && typeof v.verdict === 'string' && Array.isArray(v.presses)
}

/** `yyyyMMdd-HHmmss` (local time). */
export function sessionId(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** `yyyyMMdd-HHmmss-SSS-<input|noinput>` (local time). */
export function runId(d: Date, input: string | null): string {
  return `${sessionId(d)}-${String(d.getMilliseconds()).padStart(3, '0')}-${input ?? 'noinput'}`
}

/** ISO of a `yyyyMMdd-HHmmss` session id read as local time; the id itself when it does not parse. */
export function sessionStartIso(session: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(session)
  if (!m) return session
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number)
  return new Date(y, mo - 1, d, h, mi, s).toISOString()
}

/** Every session directory of an item that holds at least one attempt, newest first. */
export async function listSessions(game: string, item: string): Promise<SessionOnDisk[]> {
  const sessions = (await listDir(paths.attempts(game, item))).sort().reverse()
  const out: SessionOnDisk[] = []
  for (const session of sessions) {
    const dir = paths.session(game, item, session)
    const files = (await listDir(dir)).filter((f) => /^attempt-\d+\.json$/.test(f))
    const attempts: Attempt[] = []
    let newest = 0
    for (const f of files) {
      const v = await readJson(join(dir, f))
      if (!isAttempt(v)) continue
      attempts.push(v)
      newest = Math.max(newest, (await stat(join(dir, f))).mtimeMs)
    }
    if (!attempts.length) continue
    attempts.sort((a, b) => a.attempt - b.attempt)
    out.push({ session, startedAt: sessionStartIso(session), at: new Date(newest).toISOString(), attempts })
  }
  return out
}

/** Number of attempt files in a session directory. */
export async function countAttempts(dir: string): Promise<number> {
  return (await listDir(dir)).filter((f) => /^attempt-\d+\.json$/.test(f)).length
}

// ───────────── Runs ─────────────

function isRunMeta(v: unknown): v is RunMeta {
  return isRecord(v) && typeof v.runId === 'string' && typeof v.outcome === 'string' && typeof v.at === 'string'
}

export const safeRunId = (id: string): boolean => /^\d{8}-\d{6}-\d{3}-[^/\\\0]+$/.test(id)
const snapshotName = /^\d+-[a-f0-9]{12}\.png$/
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const gymValue = (value: unknown): boolean => finite(value) || typeof value === 'boolean'

function comparison(value: unknown): boolean {
  if (!isRecord(value)) return false
  if ('op' in value) {
    if (value.op === '==' || value.op === '!=') return gymValue(value.value)
    return ['<', '<=', '>', '>='].some((op) => op === value.op) && finite(value.value)
  }
  return (finite(value.min) || finite(value.max)) && (value.min === undefined || finite(value.min)) && (value.max === undefined || finite(value.max))
}

function snapshotParts(path: string): string[] | null {
  const parts = path.split('/')
  return parts.length === 5 && parts[0] === '.workbench' && parts[1] === 'runs' &&
    /^[^/\\\0]+$/.test(parts[2]) && !['.', '..'].includes(parts[2]) &&
    parts[3].endsWith('.frames') && safeRunId(parts[3].slice(0, -7)) && snapshotName.test(parts[4]) ? parts : null
}

/** Resolve only this run's regular PNG, with no symlink in the game-relative path. */
export async function snapshotFile(game: string, item: string, runId: string, path: string, write = false): Promise<string | null> {
  const parts = snapshotParts(path)
  if (!parts || parts[2] !== item || parts[3] !== `${runId}.frames`) return null
  let dir = await realpath(game)
  for (const [index, part] of parts.slice(0, -1).entries()) {
    dir = join(dir, part)
    if (write && index === 3) await mkdir(dir).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error })
    if (!(await lstat(dir).catch(() => null))?.isDirectory()) return null
  }
  const file = join(dir, parts[4])
  const info = await lstat(file).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error })
  return info ? (info.isFile() ? file : null) : (write ? file : null)
}

/** Check existing run data before updating the JSON through its actual, non-symlinked directory. */
export async function writableRunResult(game: string, item: string, runId: string, snapshotPath: string): Promise<string | null> {
  const png = await snapshotFile(game, item, runId, snapshotPath)
  if (!png) return null
  const file = join(dirname(dirname(png)), `${runId}.json`)
  return (await lstat(file).catch(() => null))?.isFile() ? file : null
}

/** A RunResult as the add-on writes it; anything else is treated as missing. */
export function isRunResult(v: unknown): v is RunResult {
  return (
    isRecord(v) &&
    v.version === 1 &&
    typeof v.verdict === 'string' &&
    ['pass', 'fail', 'not_triggered', 'no_judge'].includes(v.verdict) &&
    typeof v.frames === 'number' &&
    isRecord(v.series) &&
    isRecord(v.series.values) &&
    (v.verdict === 'fail' || [v.failedFrame, v.expected, v.actual, v.snapshotPath].every((field) => field == null)) &&
    (v.failedFrame == null || (finite(v.failedFrame) && Number.isSafeInteger(v.failedFrame) && v.failedFrame >= 0 && v.failedFrame < v.frames)) &&
    (v.expected == null || (isRecord(v.expected) && Object.values(v.expected).every(comparison))) &&
    (v.actual == null || (isRecord(v.actual) && Object.values(v.actual).every((value) => value === null || gymValue(value)))) &&
    (v.snapshotPath == null || (typeof v.snapshotPath === 'string' && snapshotParts(v.snapshotPath) !== null))
  )
}

/** All run sidecars of an item, newest first. */
export async function listRunMetas(game: string, item: string): Promise<RunMeta[]> {
  const dir = paths.runs(game, item)
  const metas: RunMeta[] = []
  for (const f of await listDir(dir)) {
    if (!f.endsWith('.meta.json')) continue
    const v = await readJson(join(dir, f))
    if (isRunMeta(v)) metas.push(v)
  }
  return metas.sort((a, b) => (a.at === b.at ? b.runId.localeCompare(a.runId) : b.at.localeCompare(a.at)))
}

export async function readRunResult(game: string, item: string, runId: string): Promise<RunResult | null> {
  if (!safeRunId(runId) && !/^[\w.-]+$/.test(runId)) return null
  const v = await readJson(paths.runResult(game, item, runId))
  return isRunResult(v) ? v : null
}

/** The same facts go to the screen, clipboard, and experiment. */
export async function failedRunFacts(game: string, gameName: string, meta: RunMeta, result: RunResult | null): Promise<GymFailure | null> {
  if (meta.outcome !== 'fail' && meta.outcome !== 'error') return null
  if (result ? result.verdict !== 'fail' : meta.outcome !== 'fail') return null
  const snapshotPath = result?.snapshotPath ?? null
  const oldValues = result?.reason?.values
  const actual: GymActual | null = result?.actual ?? (isRecord(oldValues)
    ? Object.fromEntries(Object.entries(oldValues).map(([key, value]) => [key, gymValue(value) ? value : null]))
    : null)
  return {
    game: gameName,
    item: meta.item,
    runId: meta.runId,
    inputPath: meta.input ? posix.join('gym', 'inputs', `${meta.input}.json`) : null,
    resultPath: posix.join('.workbench', 'runs', meta.item, `${meta.runId}.json`),
    failedFrame: result?.failedFrame ?? meta.judgeFrame ?? null,
    expected: result?.expected ?? null,
    actual,
    snapshotPath: snapshotPath && await snapshotFile(game, meta.item, meta.runId, snapshotPath).catch(() => null) ? snapshotPath : null
  }
}

// ───────────── Gym judgments (judgments.json → gym) ─────────────

/** Invalid judgments.json throws, like every other reader of it (workbench.ts). */
export async function readGymJudgments(game: string, item: string): Promise<GymJudgment[]> {
  const list = readJudgments(game).gym[item]
  return Array.isArray(list) ? list : []
}

/**
 * One judgment per play session: updates the entry of `session` or appends one. `at` moves only when the
 * verdict changes, so typing a memo does not make an old verdict "the most recent result" again.
 * Goes through workbench.ts updateJudgments (sync read-modify-write), so it cannot race an asset judgment.
 */
export async function upsertGymJudgment(
  game: string,
  item: string,
  session: string,
  verdict: Verdict | null,
  memo: string,
  at: string
): Promise<void> {
  updateJudgments(game, (judgments) => {
    const current = judgments.gym[item] ?? []
    const previous = current.find((j) => j.session === session)
    const list = current.filter((j) => j.session !== session)
    list.push({ at: previous && previous.verdict === verdict ? previous.at : at, session, verdict, memo })
    judgments.gym[item] = list
  })
}
