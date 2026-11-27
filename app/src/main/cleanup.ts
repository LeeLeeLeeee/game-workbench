import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { bridgeFolders, bridgeId, type CleanupItem, type CleanupResult, type CleanupView } from '../shared/cleanup'
import { ALL_STEPS } from '../shared/maker/steps'
import { motionTaken } from './assets/animation'
import { makeDisplayName } from './maker/management'
import { makeDir } from './maker/store'
import { isRecord } from './workbench'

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

const STEP_WORDS: Record<string, string> = { failed: '실패', needs_review: '확인 대기', running: '작업 중', pending: '시작 전' }

/**
 * Made assets not in the game (no registered.json) that no agent works on or waits to (G-083): a 접은 tileset and the
 * like go as one folder. Never ticked when the page opens: the user says which ones are given up.
 */
function unfinished(game: string, make: string, busy: CleanupBusy): Found[] {
  return folders(make, /^[^._]/).flatMap((char): Found[] => {
    const dir = join(make, char)
    if (busy.make(char) || !existsSync(join(dir, 'spec.json')) || existsSync(join(dir, 'registered.json'))) return []
    const status = readJson(join(dir, 'status.json'))
    const steps = isRecord(status) && isRecord(status.steps) ? status.steps : {}
    const open = Object.entries(steps).find(([, record]) => !isRecord(record) || record.state !== 'done')
    const state = open && isRecord(open[1]) && typeof open[1].state === 'string' ? open[1].state : null
    const where = open ? `${ALL_STEPS.find((s) => s.id === open[0])?.label ?? open[0]} ${STEP_WORDS[state ?? ''] ?? '멈춤'}` : Object.keys(steps).length > 0 ? '모든 단계 확정' : '요청만 저장'
    const display = makeDisplayName(game, char)
    const rel = relative(game, dir)
    return [{ item: { id: rel, group: 'unfinished', title: display === char ? char : `${display} (${char})`,
      reason: `${where}. 아직 게임에 넣지 않았습니다. 그만 만들 에셋이면 통째로 치웁니다.`, ...size(dir), suggested: false,
      at: isRecord(status) && typeof status.updatedAt === 'string' ? status.updatedAt : statSync(dir).mtime.toISOString(), reveal: rel }, paths: [dir] }]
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


function findAll(game: string, busy: CleanupBusy, now: number): Found[] {
  const make = makeDir(game)
  return [...animationRequests(game, make, busy).sort((a, b) => (b.item.at ?? '').localeCompare(a.item.at ?? '')),
    ...attempts(game, make, busy), ...unfinished(game, make, busy), ...bridgeJobs(game, make, now)]
}

export function scanCleanup(game: string, busy: CleanupBusy, now = Date.now()): CleanupView {
  return { items: findAll(game, busy, now).map((found) => found.item) }
}

/**
 * Sends the chosen items to the trash. The folders come from a fresh scan, never from the caller, so only what the page
 * listed (and is still not worked on) can go; an id no longer listed is skipped.
 */
export async function trashCleanup(game: string, ids: readonly string[], busy: CleanupBusy, trash: (path: string) => Promise<void>,
  now = Date.now()): Promise<CleanupResult> {
  const all = findAll(game, busy, now)
  const found = new Map(all.map((f) => [f.item.id, f]))
  // The bridge jobs the page showed that a fresh scan still finds (not ones that finished since).
  const bridge = all.find((f) => f.item.group === 'bridge')
  const stillBridge = (id: string): string[] => {
    const shown = new Set(bridgeFolders(id))
    return bridge ? bridge.paths.filter((path) => shown.has(basename(path))) : []
  }
  // A whole made asset goes before its own attempts, which then went with it (counted with the asset, not again).
  const chosen = [...new Set(ids)].map((id) => ({ id, paths: bridgeFolders(id).length > 0 ? stillBridge(id) : found.get(id)?.paths ?? [] }))
    .sort((a, b) => (a.paths[0] ?? '').length - (b.paths[0] ?? '').length)
  const gone: string[] = []
  const inside = (path: string): boolean => gone.some((root) => path.startsWith(root + sep))
  let trashed = 0
  let bytes = 0
  let skipped = 0
  for (const { paths: all } of chosen) {
    // Folders, each counted as one moved (a bridge item is as many folders as it showed and are still there).
    if (all.length === 0) { skipped += 1; continue }
    const paths = all.filter((path) => !inside(path))
    for (const path of paths) {
      const moved = size(path).bytes
      try {
        await trash(path)
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        return { ok: false, message: trashed > 0 ? `${trashed}개를 휴지통으로 옮긴 뒤 멈췄습니다: ${why}` : why }
      }
      gone.push(path)
      trashed += 1
      bytes += moved
    }
  }
  return { ok: true, trashed, bytes, skipped }
}
