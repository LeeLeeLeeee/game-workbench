import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { bridgeFolders, bridgeId, type CleanupItem, type CleanupPick, type CleanupResult, type CleanupView } from '../shared/cleanup'
import { ALL_STEPS } from '../shared/maker/steps'
import { motionTaken } from './assets/animation'
import { makeDir } from './maker/store'
import { isRecord, readSettings } from './workbench'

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

function animationRequests(game: string, make: string, busy: CleanupBusy): Found[] {
  const top = join(make, '.animations')
  return folders(top, /^[0-9a-f]+$/).flatMap((key) => folders(join(top, key), UUID).flatMap((id): Found[] => {
    const dir = join(top, key, id)
    const spec = readJson(join(dir, 'request.json'))
    // An unreadable request stays on 할 일, which shows it as failed.
    if (!isRecord(spec) || typeof spec.asset !== 'string' || typeof spec.motion !== 'string' || spec.id !== id) return []
    if (busy.animation(spec.asset, id) || existsSync(join(dir, 'published.json'))) return []
    let reason: string
    try {
      if (motionTaken(game, spec.asset, spec.motion)) reason = `${spec.motion} 동작을 이미 게임에 넣었습니다. 이 요청은 더 넣을 수 없습니다.`
      else if (existsSync(join(dir, 'superseded.json'))) reason = '다시 요청한 새 요청이 작업본과 계획을 이어받았습니다.'
      else return []
    } catch {
      reason = '이 요청의 에셋이 게임에서 없어졌습니다.'
    }
    const rel = relative(game, dir)
    return [{ item: { id: rel, group: 'animation', title: `${spec.asset} · ${spec.motion}`, reason, ...size(dir), suggested: true,
      at: typeof spec.createdAt === 'string' ? spec.createdAt : null, reveal: rel }, paths: [dir] }]
  }))
}

function attempts(game: string, make: string, busy: CleanupBusy): Found[] {
  return folders(make, /^[^.]/).flatMap((char) => {
    if (busy.make(char)) return []
    const status = readJson(join(make, char, 'status.json'))
    const steps = isRecord(status) && isRecord(status.steps) ? status.steps : {}
    return folders(join(make, char), /^\d\d-[a-z-]+$/).flatMap((step) => {
      const record = steps[step]
      const done = isRecord(record) && record.state === 'done'
      const label = ALL_STEPS.find((s) => s.id === step)?.label ?? step
      return folders(join(make, char, step), /^_attempt-\d+$/)
        .sort((a, b) => Number(a.slice(9)) - Number(b.slice(9)))
        .map((name): Found => {
          const dir = join(make, char, step, name)
          const rel = relative(game, dir)
          return { item: { id: rel, group: done ? 'attempt' : 'checking', title: `${char} · ${label} · ${name.slice(9)}번째 시도`,
            reason: done ? '확정한 단계의 지난 시도입니다. 다시 쓰이지 않습니다.' : '아직 확인 중인 단계의 지난 시도입니다. 지금 것과 비교할 때 씁니다.',
            ...size(dir), suggested: done, at: statSync(dir).mtime.toISOString(), reveal: rel }, paths: [dir] }
        })
    })
  })
}

function bridgeJobs(game: string, make: string, now: number): Found[] {
  const top = join(make, '.aseprite-bridge')
  const finished = folders(top, UUID).map((id) => join(top, id)).filter((dir) => {
    const result = join(dir, 'result.json')
    return existsSync(result) ? now - statSync(result).mtimeMs > BRIDGE_DONE_MS : now - statSync(dir).mtimeMs > BRIDGE_UNFINISHED_MS
  })
  if (finished.length === 0) return []
  const total = finished.map(size).reduce((a, b) => ({ bytes: a.bytes + b.bytes, files: a.files + b.files }), { bytes: 0, files: 0 })
  // The id names the folders shown (V4b review P2): a job finished after the page listed them is not taken with them.
  return [{ item: { id: bridgeId(finished.map((dir) => relative(top, dir))), group: 'bridge', title: `끝난 작업 ${finished.length}개`,
    reason: '결과를 가져간 뒤로는 쓰이지 않습니다. 실패한 작업은 진단을 볼 때만 씁니다.', ...total, suggested: true, at: null,
    reveal: relative(game, top) }, paths: finished }]
}


const real = (path: string): string | null => {
  try { return realpathSync(path) } catch { return null }
}

/**
 * The game's character folder and each registered asset in it, as real paths (T7 re-review P1-1, also at f98c355): a
 * folder that is one of them or holds one is never listed, so the game's own files never go with a leftover.
 */
function gameFolders(game: string): string[] {
  const root = real(resolve(game, readSettings(game).characterDir ?? 'assets/characters'))
  if (root === null) return []
  let names: string[] = []
  try { names = readdirSync(root) } catch { /* the root alone */ }
  return [root, ...names.map((name) => real(join(root, name))).filter((path): path is string => path !== null)]
}

const holdsGame = (paths: readonly string[], kept: readonly string[]): boolean => paths.some((path) => {
  const at = real(path)
  return at !== null && kept.some((folder) => folder === at || folder.startsWith(at + sep))
})

function findAll(game: string, busy: CleanupBusy, now: number): Found[] {
  const make = makeDir(game)
  const kept = gameFolders(game)
  return listAll(game, make, busy, now).filter((found) => !holdsGame(found.paths, kept))
}

function listAll(game: string, make: string, busy: CleanupBusy, now: number): Found[] {
  return [...animationRequests(game, make, busy).sort((a, b) => (b.item.at ?? '').localeCompare(a.item.at ?? '')),
    ...attempts(game, make, busy), ...bridgeJobs(game, make, now)]
}

export function scanCleanup(game: string, busy: CleanupBusy, now = Date.now()): CleanupView {
  return { items: findAll(game, busy, now).map((found) => found.item) }
}

/**
 * Sends the chosen items to the trash. The folders come from a fresh scan, never from the caller, so only what the page
 * listed (and is still not worked on) can go; an id no longer listed is skipped.
 */
export async function trashCleanup(game: string, picks: readonly CleanupPick[], busy: CleanupBusy, trash: (path: string) => Promise<void>,
  now = Date.now()): Promise<CleanupResult> {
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
      const moved = size(path).bytes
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
