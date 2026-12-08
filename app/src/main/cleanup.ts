import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { type CleanupGroup, type CleanupItem, type CleanupPick, type CleanupResult, type CleanupView } from '../shared/cleanup'
import { MAP_STEPS } from '../shared/maker/steps'
import { migrationReservation } from './aixel/migrationFiles'
import { MIGRATION_DRAFT_MARKER } from '../shared/migration'
import { makeDir } from './productionFiles'
import { isRecord, readSettings } from './workbench'

const mapStepLabels = new Map<string, string>(MAP_STEPS.map(({ id, label }) => [id, label]))
const ATTEMPT = /^_attempt-\d+$/
/** Requests and made assets an agent works on or waits to: never listed, never trashed. */
export interface CleanupBusy {
  animation: (asset: string, id: string) => boolean
  make: (char: string) => boolean
}

interface Found { item: CleanupItem; path: string }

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

const stepsOf = (make: string, char: string): Record<string, unknown> => {
  const status = readJson(join(make, char, 'status.json'))
  return isRecord(status) && isRecord(status.steps) ? status.steps : {}
}

/** One attempt folder of a made asset's step as 정리 lists it, or null (an agent's asset, or one the game reads from). */
function attemptItem(game: string, make: string, char: string, step: string, name: string, steps: Record<string, unknown>, look: Look): Found | null {
  const dir = join(make, char, step, name)
  const label = mapStepLabels.get(step)
  if (!label || look.busy.make(char) || look.unsafe(dir)) return null
  const record = steps[step]
  const done = isRecord(record) && record.state === 'done'
  const rel = relative(game, dir)
  return { item: { id: rel, group: done ? 'attempt' : 'checking', title: `${char} · ${label} · ${name.slice(9)}번째 시도`,
    reason: done ? '확정한 단계의 지난 시도입니다. 다시 쓰이지 않습니다.' : '아직 확인 중인 단계의 지난 시도입니다. 지금 것과 비교할 때 씁니다.',
    ...measured(dir, look), suggested: done, at: statSync(dir).mtime.toISOString(), reveal: rel }, path: dir }
}

function eligibleMap(game: string, make: string, char: string): boolean {
  const folder = join(make, char)
  const spec = readJson(join(folder, 'spec.json'))
  if (!isRecord(spec) || spec.kind !== 'map') return false
  if (['aixel-managed.json', MIGRATION_DRAFT_MARKER].some(name => existsSync(join(folder, name)))) return false
  try { return !migrationReservation(game, { maker: relative(game, folder).split(sep).join('/') }) }
  catch { return false }
}

function attempts(game: string, make: string, look: Look): Found[] {
  return folders(make, /^[^.]/).flatMap((char) => {
    const found = folders(join(make, char), /^\d\d-[a-z-]+$/).flatMap((step) => folders(join(make, char, step), ATTEMPT)
      .sort((a, b) => Number(a.slice(9)) - Number(b.slice(9))).map((name) => [step, name] as const))
    // An asset's status is read only when it has attempts; attemptItem leaves out an agent's asset.
    if (found.length === 0 || !eligibleMap(game, make, char)) return []
    const steps = stepsOf(make, char)
    return found.flatMap(([step, name]) => attemptItem(game, make, char, step, name, steps, look) ?? [])
  })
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
function kindNow(game: string, path: string, busy: CleanupBusy): CleanupGroup | null {
  const make = makeDir(game)
  const look = lookFor(game, busy, false)
  const parts = relative(make, path).split(sep)
  if (parts.length === 3 && !parts[0].startsWith('.') && ATTEMPT.test(parts[2]) && eligibleMap(game, make, parts[0])) {
    return attemptItem(game, make, parts[0], parts[1], parts[2], stepsOf(make, parts[0]), look)?.item.group ?? null
  }
  return null
}

function findAll(game: string, busy: CleanupBusy): Found[] {
  const make = makeDir(game)
  const look = lookFor(game, busy, true)
  return attempts(game, make, look)
}

export function scanCleanup(game: string, busy: CleanupBusy, _now?: number): CleanupView {
  return { items: findAll(game, busy).map((found) => found.item) }
}

/**
 * Sends the chosen items to the trash. The folders come from a fresh scan, never from the caller, so only what the page
 * listed (and is still not worked on) can go; an id no longer listed is skipped.
 */
export async function trashCleanup(game: string, picks: readonly CleanupPick[], busy: CleanupBusy, trash: (path: string) => Promise<void>,
  _now?: number, measure: (path: string) => number = (path) => size(path).bytes): Promise<CleanupResult> {
  const all = findAll(game, busy)
  const found = new Map(all.map((f) => [f.item.id, f]))
  let trashed = 0
  let bytes = 0
  let skipped = 0
  const seen = new Set<string>()
  for (const { id, group } of picks) {
    if (seen.has(id)) continue
    seen.add(id)
    const listed = found.get(id)
    if (!listed || listed.item.group !== group) { skipped += 1; continue }
    const path = listed.path
    const moved = measure(path)
    // Read the folder and its protections again immediately before moving it.
    if (kindNow(game, path, busy) !== group) { skipped += 1; continue }
    try {
      await trash(path)
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      return { ok: false, message: trashed > 0 ? `${trashed}개를 휴지통으로 옮긴 뒤 멈췄습니다: ${why}` : why }
    }
    trashed += 1
    bytes += moved
  }
  return { ok: true, trashed, bytes, skipped }
}
