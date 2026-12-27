import { constants, lstatSync, realpathSync, type Stats } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { RegistrationSearchAction, RegistrationSearchResult } from '../../shared/contracts/maker'
import { writeJsonAtomic } from '../infra/jsonStore'
import { makeDir } from '../productionFiles'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registeredDirectoryForWrite } from './registeredDirectory'
import { emptyRegistrationDirectory, registrationHash, registrationJson, registrationPath, safeRegistrationPath } from './registrationOutput'
import { matchingMarker, pendingRegistration, readV2, REGISTRATION_MARKER, registrationId, registrationRecordPath, type RegistrationV2 } from './registrationState'
import { withRegistrationLock } from './registrationTransaction'

const excluded = new Set(['.godot', '.git', '.workbench', 'node_modules'])

function searchable(path: string) {
  const key = path.normalize('NFC').toLowerCase()
  return safeRegistrationPath(path) && !key.split('/').some(name => excluded.has(name)) &&
    key !== 'art/make' && !key.startsWith('art/make/')
}

function position(game: string, asset: string) {
  if (!ASSET_NAME.test(asset)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
  const maker = relative(game, join(makeDir(game), asset))
  const configured = relative(game, registeredDirectoryForWrite(game, asset))
  const record = readV2(game, maker, asset)
  if (!record) throw new Error('탐색할 제작 등록 기록이 없습니다.')
  if (!searchable(record.dir) || !searchable(configured)) {
    throw new Error(`이 위치에서는 등록 이동을 확인할 수 없습니다: ${record.dir}, ${configured}`)
  }
  if (pendingRegistration(game, maker, configured, record.dir)) throw new Error('중단된 등록 작업부터 복구하세요.')
  const original = registrationPath(game, record.dir)
  if (!emptyRegistrationDirectory(original)) throw new Error(`원래 등록 폴더가 비어 있지 않습니다: ${record.dir}`)
  return { maker, configured, record, original }
}

type SearchPosition = ReturnType<typeof position>
const signature = (stat: Stats) => [stat.dev, stat.ino, stat.mtimeMs, stat.ctimeMs].join(':')

function sameConfiguredDirectory(game: string, found: string, configured: string) {
  if (found === configured) return true
  if (found.normalize('NFC') !== configured.normalize('NFC')) return false
  try {
    const actual = registrationPath(game, found).stat
    const expected = registrationPath(game, configured).stat
    return !!actual?.isDirectory() && !!expected?.isDirectory() && actual.dev === expected.dev && actual.ino === expected.ino
  } catch { return false }
}

const identity = (record: RegistrationV2, configured: string) => JSON.stringify([configured, record])
type RemainingDirectory = { path: string; directory?: Awaited<ReturnType<typeof opendir>> }
type Search = {
  where: SearchPosition
  queue: RemainingDirectory[]
  scanned: Map<string, string>
  found: Set<string>
  unread: Set<string>
  result?: RegistrationSearchResult
  fileHashes?: Map<string, string | null>
  busy: boolean
  cancelled: boolean
}
const searches = new Map<string, Search>()
const keyOf = (game: string, asset: string) => join(game, 'art/make', asset)
const changed = '탐색 뒤 등록 경로나 내용이 바뀌었습니다. 이동한 등록본을 다시 찾으세요.'

function requiredProof(game: string, asset: string, expected: 'link' | 'reinstall') {
  const key = keyOf(game, asset)
  const search = searches.get(key)
  if (search?.result?.state !== expected) throw new Error(changed)
  try {
    const now = position(game, asset)
    if (identity(now.record, now.configured) !== identity(search.where.record, search.where.configured) ||
        [...search.scanned].some(([path, saved]) => signature(lstatSync(join(game, path))) !== saved)) throw new Error(changed)
    if (expected === 'link' && (now.original.stat || !matchingMarker(
      registrationJson(game, now.configured + '/' + REGISTRATION_MARKER), now.record) ||
      [...(search.fileHashes ?? [])].some(([path, hash]) => registrationHash(game, path) !== hash))) throw new Error(changed)
    return now
  } catch {
    searches.delete(key)
    throw new Error(changed)
  }
}

export function searchedForReinstall(game: string, asset: string, record: RegistrationV2, configured: string) {
  const search = searches.get(keyOf(game, asset))
  return search?.result?.state === 'reinstall' && identity(record, configured) === identity(search.where.record, search.where.configured)
}

/** A finished search that still answers for a room of this game. Only this process knows it. */
export function hasReinstallSearch(game: string) {
  return [...searches.values()].some(({ where, result }) => {
    if (result?.state !== 'reinstall') return false
    try {
      const asset = basename(where.maker), now = position(game, asset)
      return searches.has(keyOf(game, asset)) && searchedForReinstall(game, asset, now.record, now.configured)
    } catch { return false }
  })
}

export function verifyReinstallationSearch(game: string, asset: string) {
  requiredProof(game, asset, 'reinstall')
}

export function linkRegistration(game: string, asset: string, approval?: string) {
  try {
    const key = keyOf(game, asset)
    const search = searches.get(key)
    if (!approval || search?.result?.state !== 'link' || approval !== search.result.approval) throw new Error(changed)
    const { maker, configured } = search.where
    return withRegistrationLock(game, maker, configured, () => {
      const { record } = requiredProof(game, asset, 'link')
      if (!Number.isSafeInteger(record.revision + 1)) throw new Error('다음 등록 세대를 기록할 수 없습니다.')
      const path = registrationPath(game, registrationRecordPath(maker)).path
      writeJsonAtomic(path, { ...record, dir: configured, revision: record.revision + 1, updatedAt: new Date().toISOString() }, false)
      searches.delete(key)
      return { ok: true as const }
    })
  } catch (error) {
    return { ok: false as const, message: error instanceof Error ? error.message : String(error) }
  }
}

async function closeSearch(search: Search) {
  search.cancelled = true
  if (!search.busy) await search.queue[0]?.directory?.close()
}

export async function searchRegistration(game: string, asset: string, action: RegistrationSearchAction,
  maxEntries = 10_000): Promise<RegistrationSearchResult> {
  const key = keyOf(game, asset)
  let search = searches.get(key)
  if (action === 'cancel') {
    searches.delete(key)
    if (search) await closeSearch(search)
    return { state: 'cancelled', message: '등록본 탐색을 취소했습니다.' }
  }
  if (action !== 'start' && action !== 'continue') throw new Error('등록본 탐색 요청이 올바르지 않습니다.')
  if (action === 'start') {
    if (search?.busy) throw new Error('진행 중인 등록본 탐색을 취소한 뒤 다시 시작하세요.')
    if (search) await closeSearch(search)
    searches.delete(key)
    search = { where: position(game, asset), queue: [{ path: '.' }], scanned: new Map(), found: new Set(),
      unread: new Set(), busy: false, cancelled: false }
    searches.set(key, search)
  }
  if (!search || search.busy) throw new Error('등록본 탐색을 다시 시작하세요.')
  if (search.result) return search.result

  search.busy = true
  const deadline = performance.now() + 2000
  let entries = 0
  const root = realpathSync(game)
  try {
    while (search.queue.length && !search.cancelled && entries < maxEntries && performance.now() < deadline) {
      const current = search.queue[0]
      const absolute = join(root, current.path)
      let reported = current.path
      try {
        if (!current.directory) {
          const stat = await lstat(absolute)
          if (!stat.isDirectory() || (await realpath(absolute)).normalize('NFC') !== absolute.normalize('NFC')) throw new Error(current.path)
          current.directory = await opendir(absolute)
          search.scanned.set(current.path, signature(stat))
          entries++
          continue
        }
        const entry = await current.directory.read()
        if (!entry) {
          await current.directory.close()
          search.queue.shift()
          continue
        }
        entries++
        const path = current.path === '.' ? entry.name : current.path + '/' + entry.name
        if (entry.isDirectory() && searchable(path)) search.queue.push({ path })
        if (entry.isSymbolicLink() || entry.name.normalize('NFC').toLowerCase() !== REGISTRATION_MARKER) continue
        reported = path
        if (entry.name !== REGISTRATION_MARKER || !entry.isFile() || current.path === '.') throw new Error(path)
        const file = await open(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        try {
          const stat = await file.stat()
          const bytes = Buffer.alloc(4096)
          const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
          if (!stat.isFile() || bytesRead === bytes.length) throw new Error(path)
          const raw: unknown = JSON.parse(bytes.subarray(0, bytesRead).toString('utf8'))
          if (!isRecord(raw) || raw.version !== 1 || !registrationId(raw.sourceId) || !registrationId(raw.registrationId)) throw new Error(path)
          search.scanned.set(path, signature(stat))
          if (matchingMarker(raw, search.where.record)) search.found.add(current.path)
        } finally { await file.close() }
      } catch {
        search.unread.add(reported)
        if (reported === current.path) {
          await current.directory?.close().catch(() => undefined)
          search.queue.shift()
        }
      }
    }
    if (search.cancelled) {
      await search.queue[0]?.directory?.close()
      return { state: 'cancelled', message: '등록본 탐색을 취소했습니다.' }
    }
  } finally {
    search.busy = false
  }
  const found = [...search.found].sort()
  const expected = search.where.configured
  const unread = [...search.unread].sort()
  const reporting = { found, expected }
  if (search.queue.length) return { ...reporting, state: 'more', message: '아직 확인할 폴더가 남아 있습니다.',
    remaining: [...unread, ...search.queue.slice(0, 6).map(folder => folder.path)], pending: search.queue.length }
  const { record, original } = search.where
  let result: RegistrationSearchResult
  if (unread.length) result = { ...reporting, state: 'blocked', remaining: unread, message: '읽을 수 없는 위치가 있습니다. 확인한 뒤 다시 찾으세요.' }
  else if (found.length > 1) result = { ...reporting, state: 'blocked', message: '같은 표식이 여러 곳에 있습니다. 보관할 사본을 게임 폴더 밖으로 옮긴 뒤 다시 찾으세요.' }
  else if (found.length === 1 && sameConfiguredDirectory(game, found[0], expected) && expected !== record.dir && !original.stat) {
    const hashes = new Map<string, string | null>()
    const changedPaths: string[] = []
    for (const [path, file] of Object.entries(record.files)) {
      const target = expected + '/' + path
      try {
        const hash = registrationHash(game, target)
        hashes.set(target, hash)
        if (hash !== file.sha256) changedPaths.push(path)
      } catch { unread.push(target) }
    }
    search.fileHashes = hashes
    result = unread.length
      ? { ...reporting, state: 'blocked', remaining: unread, message: '등록본에서 읽을 수 없는 파일이 있습니다.' }
      : { ...reporting, state: 'link', approval: randomUUID(), changedPaths, message: '현재 전역 설정의 등록 경로에 연결할 수 있습니다.' }
  } else if (found.length) result = { ...reporting, state: 'blocked', message: '찾은 등록본을 지정된 경로로 돌려놓으세요. 루트 전체를 옮겼다면 설정의 등록 폴더를 바꾸세요. 이 설정은 다른 등록본에도 적용됩니다.' }
  else if (expected === record.dir) result = { ...reporting, state: 'reinstall', message: '같은 표식을 찾지 못했습니다. 원래 경로에 다시 설치할 수 있습니다.' }
  else result = { ...reporting, state: 'blocked', message: '표식을 찾지 못했습니다. 원래 경로에서만 다시 설치할 수 있습니다.' }
  search.result = result
  return result
}
