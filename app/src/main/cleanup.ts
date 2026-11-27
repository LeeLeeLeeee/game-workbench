import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { bridgeFolders, bridgeId, type CleanupGroup, type CleanupItem, type CleanupPick, type CleanupResult, type CleanupView } from '../shared/cleanup'
import { ALL_STEPS } from '../shared/maker/steps'
import { motionTaken } from './assets/animation'
import { makeDir } from './maker/store'
import { isRecord, readSettings } from './workbench'

const ATTEMPT = /^_attempt-\d+$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** A finished bridge job's output is copied the moment result.json appears; a minute leaves that well behind. */
const BRIDGE_DONE_MS = 60_000
/** No result after a day: the app closed mid-job (the client stops waiting after 125 s). */
const BRIDGE_UNFINISHED_MS = 24 * 60 * 60_000

/** Requests and made assets an agent works on or waits to: never listed, never trashed. */
export interface CleanupBusy {
  animation: (asset: string, id: string) => boolean
  make: (char: string) => boolean
}

interface Found { item: CleanupItem; paths: string[] }

const readJson = (file: string): unknown => {
  try { return JSON.parse(readFileSync(file, 'utf8')) as unknown } catch { return null }
}

const folders = (dir: string, name: RegExp): string[] => {
  try {
    return readdirSync(dir).filter((n) => name.test(n) && lstatSync(join(dir, n)).isDirectory())
  } catch { return [] }
}

/** Bytes and files under a folder; links are not followed. */
function size(dir: string): { bytes: number; files: number } {
  let bytes = 0
  let files = 0
  const walk = (at: string): void => {
    let names: string[]
    try { names = readdirSync(at) } catch { return }
    for (const name of names) {
      const path = join(at, name)
      const stat = lstatSync(path)
      if (stat.isDirectory()) walk(path)
      else if (stat.isFile()) { bytes += stat.size; files += 1 }
    }
  }
  walk(dir)
  return { bytes, files }
}

/** What a listing needs besides the game: a folder the game reads from (never listed), and whether to measure sizes. */
interface Look { busy: CleanupBusy; unsafe: (path: string) => boolean; measure: boolean }

const measured = (dir: string, look: Look): { bytes: number; files: number } => look.measure ? size(dir) : { bytes: 0, files: 0 }

/** One animation request folder as 정리 lists it, or null when it is not a leftover (or not one 정리 may take). */
function animationItem(game: string, dir: string, id: string, look: Look): Found | null {
  const spec = readJson(join(dir, 'request.json'))
  // An unreadable request stays on 할 일, which shows it as failed.
  if (!isRecord(spec) || typeof spec.asset !== 'string' || typeof spec.motion !== 'string' || spec.id !== id) return null
  if (look.busy.animation(spec.asset, id) || existsSync(join(dir, 'published.json')) || look.unsafe(dir)) return null
  let reason: string
  try {
    if (motionTaken(game, spec.asset, spec.motion)) reason = `${spec.motion} 동작을 이미 게임에 넣었습니다. 이 요청은 더 넣을 수 없습니다.`
    else if (existsSync(join(dir, 'superseded.json'))) reason = '다시 요청한 새 요청이 작업본과 계획을 이어받았습니다.'
    else return null
  } catch {
    reason = '이 요청의 에셋이 게임에서 없어졌습니다.'
  }
  const rel = relative(game, dir)
  return { item: { id: rel, group: 'animation', title: `${spec.asset} · ${spec.motion}`, reason, ...measured(dir, look), suggested: true,
    at: typeof spec.createdAt === 'string' ? spec.createdAt : null, reveal: rel }, paths: [dir] }
}

function animationRequests(game: string, make: string, look: Look): Found[] {
  const top = join(make, '.animations')
  return folders(top, /^[0-9a-f]+$/).flatMap((key) => folders(join(top, key), UUID)
    .flatMap((id) => animationItem(game, join(top, key, id), id, look) ?? []))
}

const stepsOf = (make: string, char: string): Record<string, unknown> => {
  const status = readJson(join(make, char, 'status.json'))
  return isRecord(status) && isRecord(status.steps) ? status.steps : {}
}

/** One attempt folder of a made asset's step as 정리 lists it, or null (an agent's asset, or one the game reads from). */
function attemptItem(game: string, make: string, char: string, step: string, name: string, steps: Record<string, unknown>, look: Look): Found | null {
  const dir = join(make, char, step, name)
  if (look.busy.make(char) || look.unsafe(dir)) return null
  const record = steps[step]
  const done = isRecord(record) && record.state === 'done'
  const label = ALL_STEPS.find((s) => s.id === step)?.label ?? step
  const rel = relative(game, dir)
  return { item: { id: rel, group: done ? 'attempt' : 'checking', title: `${char} · ${label} · ${name.slice(9)}번째 시도`,
    reason: done ? '확정한 단계의 지난 시도입니다. 다시 쓰이지 않습니다.' : '아직 확인 중인 단계의 지난 시도입니다. 지금 것과 비교할 때 씁니다.',
    ...measured(dir, look), suggested: done, at: statSync(dir).mtime.toISOString(), reveal: rel }, paths: [dir] }
}

function attempts(game: string, make: string, look: Look): Found[] {
  return folders(make, /^[^.]/).flatMap((char) => {
    const found = folders(join(make, char), /^\d\d-[a-z-]+$/).flatMap((step) => folders(join(make, char, step), ATTEMPT)
      .sort((a, b) => Number(a.slice(9)) - Number(b.slice(9))).map((name) => [step, name] as const))
    // An asset's status is read only when it has attempts; attemptItem leaves out an agent's asset.
    if (found.length === 0) return []
    const steps = stepsOf(make, char)
    return found.flatMap(([step, name]) => attemptItem(game, make, char, step, name, steps, look) ?? [])
  })
}

/** A finished Aseprite bridge job that the game does not read from. */
function bridgeFinished(dir: string, now: number, look: Look): boolean {
  if (look.unsafe(dir)) return false
  try {
    const result = join(dir, 'result.json')
    return existsSync(result) ? now - statSync(result).mtimeMs > BRIDGE_DONE_MS : now - statSync(dir).mtimeMs > BRIDGE_UNFINISHED_MS
  } catch { return false }
}

function bridgeJobs(game: string, make: string, now: number, look: Look): Found[] {
  const top = join(make, '.aseprite-bridge')
  // Each job folder on its own: one the game reads from stays, the others are still listed (T7 final P3-1).
  const finished = folders(top, UUID).map((id) => join(top, id)).filter((dir) => bridgeFinished(dir, now, look))
  if (finished.length === 0) return []
  const total = finished.map((dir) => measured(dir, look)).reduce((a, b) => ({ bytes: a.bytes + b.bytes, files: a.files + b.files }), { bytes: 0, files: 0 })
  // The id names the folders shown (V4b review P2): a job finished after the page listed them is not taken with them.
  return [{ item: { id: bridgeId(finished.map((dir) => relative(top, dir))), group: 'bridge', title: `끝난 작업 ${finished.length}개`,
    reason: '결과를 가져간 뒤로는 쓰이지 않습니다. 실패한 작업은 진단을 볼 때만 씁니다.', ...total, suggested: true, at: null,
    reveal: relative(game, top) }, paths: finished }]
}


/** A folder's identity on disk: the same folder however its path is spelled (case, links). */
const identity = (path: string): string | null => {
  try {
    const stat = statSync(path)
    return `${stat.dev}:${stat.ino}`
  } catch { return null }
}

function lineage(path: string): string[] {
  const out: string[] = []
  for (let at = path; ; at = dirname(at)) {
    out.push(at)
    if (dirname(at) === at) return out
  }
}

/**
 * Every folder a path passes on disk: the path and the folders above it, and again from where each link on the way
 * points, to the end (T7 last P2-1: a link to a link inside an attempt).
 */
function passes(path: string, out: Set<string>, hops = 0): void {
  if (hops > 40) return
  const above = lineage(path)
  for (const at of above) out.add(at)
  for (const at of above) {
    let target: string
    try {
      if (!lstatSync(at).isSymbolicLink()) continue
      target = resolve(dirname(at), readlinkSync(at))
    } catch { continue }
    passes(join(target, relative(at, path)), out, hops + 1)
  }
}

/**
 * The folders the game reads its characters from (T7 re-review P1-1, also at f98c355), read from the settings each
 * time: the character folder, each registered asset in it, every folder above them and every folder a link on the way
 * passes, by identity on disk (case and links aside, T7 final P1-1, P2-1). A leftover that is one of these holds the
 * game's files or a way the game reaches them.
 */
function gameFolders(game: string): Set<string> {
  const named = resolve(game, readSettings(game).characterDir ?? 'assets/characters')
  const paths = new Set<string>()
  passes(named, paths)
  try { for (const name of readdirSync(named)) passes(join(named, name), paths) } catch { /* the folder alone */ }
  return new Set([...paths].map(identity).filter((id): id is string => id !== null))
}

const lookFor = (game: string, busy: CleanupBusy, measure: boolean): Look => {
  const kept = gameFolders(game)
  return { busy, measure, unsafe: (path) => { const id = identity(path); return id !== null && kept.has(id) } }
}

/**
 * The kind one folder would be listed in now, or null when it would not be listed: read for that folder alone, with
 * the settings read again (T7 last P2, P1-2), right before it goes.
 */
function kindNow(game: string, path: string, busy: CleanupBusy, now: number): CleanupGroup | null {
  const make = makeDir(game)
  const look = lookFor(game, busy, false)
  const parts = relative(make, path).split(sep)
  if (parts.length === 3 && parts[0] === '.animations') return animationItem(game, path, parts[2], look)?.item.group ?? null
  if (parts.length === 2 && parts[0] === '.aseprite-bridge') return bridgeFinished(path, now, look) ? 'bridge' : null
  if (parts.length === 3 && !parts[0].startsWith('.') && ATTEMPT.test(parts[2])) {
    return attemptItem(game, make, parts[0], parts[1], parts[2], stepsOf(make, parts[0]), look)?.item.group ?? null
  }
  return null
}

function findAll(game: string, busy: CleanupBusy, now: number): Found[] {
  const make = makeDir(game)
  const look = lookFor(game, busy, true)
  return [...animationRequests(game, make, look).sort((a, b) => (b.item.at ?? '').localeCompare(a.item.at ?? '')),
    ...attempts(game, make, look), ...bridgeJobs(game, make, now, look)]
}

export function scanCleanup(game: string, busy: CleanupBusy, now = Date.now()): CleanupView {
  return { items: findAll(game, busy, now).map((found) => found.item) }
}

/**
 * Sends the chosen items to the trash. The folders come from a fresh scan, never from the caller, so only what the page
 * listed (and is still not worked on) can go; an id no longer listed is skipped.
 */
export async function trashCleanup(game: string, picks: readonly CleanupPick[], busy: CleanupBusy, trash: (path: string) => Promise<void>,
  now = Date.now(), measure: (path: string) => number = (path) => size(path).bytes): Promise<CleanupResult> {
  const all = findAll(game, busy, now)
  const found = new Map(all.map((f) => [f.item.id, f]))
  // The bridge jobs the page showed that a fresh scan still finds (not ones that finished since).
  const bridge = all.find((f) => f.item.group === 'bridge')
  const stillBridge = (id: string): string[] => {
    const shown = new Set(bridgeFolders(id))
    return bridge ? bridge.paths.filter((path) => shown.has(basename(path))) : []
  }
  let trashed = 0
  let bytes = 0
  let skipped = 0
  const seen = new Set<string>()
  for (const { id, group } of picks) {
    if (seen.has(id)) continue
    seen.add(id)
    // Folders, each counted as one moved (a bridge item is as many folders as it showed and are still there). One whose
    // kind changed since the page listed it (a step asked again: no longer suggested) is skipped (T7 re-review P2-1).
    const listed = found.get(id)
    const paths = bridgeFolders(id).length > 0 ? stillBridge(id) : listed?.item.group === group ? listed.paths : []
    if (paths.length === 0) { skipped += 1; continue }
    for (const path of paths) {
      const moved = measure(path)
      // Last, right before it goes: the folder is still a leftover of the same kind, and not one the game reads from or
      // an agent works on (T7 final P1-2, T7 last P1-2). One that is not is counted as skipped (T7 last P3).
      if (kindNow(game, path, busy, now) !== group) { skipped += 1; continue }
      try {
        await trash(path)
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        return { ok: false, message: trashed > 0 ? `${trashed}개를 휴지통으로 옮긴 뒤 멈췄습니다: ${why}` : why }
      }
      trashed += 1
      bytes += moved
    }
  }
  return { ok: true, trashed, bytes, skipped }
}
