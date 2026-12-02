import { createHash, randomUUID } from 'node:crypto'
import { linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  normalizeMeaning, parsePath, parseSkillPathLink, pathGameView, pathValue, PATH_VIEW_NOTICE, type PathDraft, type PathListing, type PathRef, type PathResult,
  type PathSaveBase, type PathSnapshot, type SkillPathLink, type SkillPathLinkEdit, type SkillPathLinkEntry
} from '../../shared/paths'
import { DEFAULT_GAME_MAKE } from '../../shared/maker/kinds'
import { PLAY_ID } from '../../shared/validators'
import { createMakeStore } from '../maker/store'
import { readSettings } from '../workbench'

const FILE = /^v([1-9][0-9]*)\.json$/
const STALE = '저장하는 사이에 판 목록이 바뀌었습니다. 최신 판을 확인한 뒤 기준 판을 다시 열어 주세요.'

const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT'
const message = (error: unknown): string => error instanceof Error ? error.message : String(error)

export function pathOperation<T>(run: () => T): PathResult<T> {
  try { return { ok: true, value: run() } } catch (error) { return { ok: false, message: message(error) } }
}

/** Each path below the real game root is a directory of its own. No intermediate links. */
export function pathFolder(game: string, parts: string[], create: boolean): string | null {
  let dir = realpathSync(game)
  for (const part of ['art', 'make', '.paths', ...parts]) {
    dir = join(dir, part)
    if (create) {
      try { mkdirSync(dir) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
    }
    try {
      if (!lstatSync(dir).isDirectory()) throw new Error('경로 폴더에 바로가기 또는 일반 파일이 있습니다.')
    } catch (error) {
      if (missing(error) && !create) return null
      throw error
    }
  }
  return dir
}

export function readPathBytes(file: string): Buffer {
  if (!lstatSync(file).isFile()) throw new Error('경로 파일은 일반 파일이어야 합니다.')
  return readFileSync(file)
}

function inspect(file: string, ref: PathRef): PathSnapshot {
  const bytes = readPathBytes(file)
  const path = pathValue(parsePath(JSON.parse(bytes.toString('utf8'))))
  if (path.id !== ref.id || path.revision !== ref.revision) throw new Error('파일 이름과 경로 ID 또는 판 번호가 다릅니다.')
  return { path, sha256: createHash('sha256').update(bytes).digest('hex') }
}

function revisions(dir: string): number[] {
  return readdirSync(dir).flatMap((file) => {
    const number = Number(FILE.exec(file)?.[1])
    return Number.isSafeInteger(number) ? [number] : []
  }).sort((a, b) => b - a)
}

export function listPaths(game: string): PathResult<PathListing> {
  return pathOperation(() => {
    const listing: PathListing = { revisions: [], problems: [] }
    const root = pathFolder(game, [], false)
    if (root === null) return listing
    for (const id of readdirSync(root).filter((name) => PLAY_ID.test(name)).sort()) {
      try {
        const dir = pathFolder(game, [id], false)
        if (!dir) continue
        for (const revision of revisions(dir)) {
          const item = pathOperation(() => inspect(join(dir, `v${revision}.json`), { id, revision }))
          if (item.ok) listing.revisions.push({ id, revision, name: item.value.path.name })
          else listing.problems.push(`${id} · ${revision}판 · ${item.message}`)
        }
      } catch (error) { listing.problems.push(`${id} · ${message(error)}`) }
    }
    return listing
  })
}

export function getPath(game: string, ref: PathRef): PathResult<PathSnapshot> {
  return pathOperation(() => {
    if (!PLAY_ID.test(ref.id) || !Number.isSafeInteger(ref.revision) || ref.revision < 1) throw new Error('올바른 경로 ID와 판 번호가 필요합니다.')
    const dir = pathFolder(game, [ref.id], false)
    if (!dir) throw new Error('경로가 없습니다.')
    return inspect(join(dir, `v${ref.revision}.json`), ref)
  })
}

export function savePath(game: string, base: PathSaveBase | null, draft: PathDraft): PathResult<PathSnapshot> {
  return pathOperation(() => {
    const id = base?.id ?? `path-${randomUUID()}`
    const latest = base?.latestRevision ?? base?.revision ?? 0
    const revision = latest + 1
    if (base && (!Number.isSafeInteger(latest) || latest < base.revision)) throw new Error('올바른 최신 판 번호가 필요합니다.')
    const path = pathValue(parsePath({ ...draft, meaning: normalizeMeaning(draft.meaning), version: 1, id, revision, createdAt: new Date().toISOString() }))
    const previous = base && pathValue(getPath(game, base)).path
    const dir = pathFolder(game, [id], !base)
    if (!dir) throw new Error(STALE)
    if (base && revisions(dir)[0] !== latest) throw new Error(STALE)
    if (previous && JSON.stringify(previous) === JSON.stringify({ ...path, revision: previous.revision, createdAt: previous.createdAt }))
      throw new Error('저장할 변경이 없습니다.')
    const bytes = JSON.stringify(path, null, 2) + '\n'
    const tmp = join(dir, `.${randomUUID()}.tmp`)
    try {
      writeFileSync(tmp, bytes, { flag: 'wx' })
      try { linkSync(tmp, join(dir, `v${revision}.json`)) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(STALE)
        throw error
      }
    } finally {
      try { unlinkSync(tmp) } catch (error) { if (!missing(error)) throw error }
    }
    return { path, sha256: createHash('sha256').update(bytes).digest('hex') }
  })
}

function skillLinkFolder(game: string, skillId: string, create: boolean): string | null {
  if (!PLAY_ID.test(skillId)) throw new Error('올바른 스킬 ID가 필요합니다.')
  return pathFolder(game, ['.skill-links'], create)
}

function readSkillLink(file: string): SkillPathLink | null {
  try {
    return pathValue(parseSkillPathLink(JSON.parse(readPathBytes(file).toString('utf8'))))
  } catch (error) {
    if (!missing(error)) throw error
    return null
  }
}

export function getSkillPathLink(game: string, skillId: string): PathResult<SkillPathLinkEntry | null> {
  return pathOperation(() => {
    const dir = skillLinkFolder(game, skillId, false)
    const link = dir && readSkillLink(join(dir, skillId + '.json'))
    if (!link) return null
    const source = getPath(game, link.path)
    return { link, original: source.ok && source.value.sha256 === link.sha256 }
  })
}

export function readPathGameView(game: string) {
  const make = createMakeStore(game).readGame() ?? DEFAULT_GAME_MAKE
  return pathGameView(readSettings(game).view, make.view)
}

export function deleteSkillPathLink(game: string, skillId: string): void {
  const dir = skillLinkFolder(game, skillId, false)
  if (!dir) return
  try { unlinkSync(join(dir, skillId + '.json')) } catch (error) { if (!missing(error)) throw error }
}

export function saveSkillPathLink(game: string, skillId: string, edit: SkillPathLinkEdit): PathResult<SkillPathLinkEntry> {
  return pathOperation(() => {
    const dir = skillLinkFolder(game, skillId, false)
    if (readPathGameView(game) !== 'side') throw new Error(PATH_VIEW_NOTICE)
    const existing = dir ? readSkillLink(join(dir, skillId + '.json')) : null
    const source = getPath(game, edit.ref)
    const original = source.ok && source.value.sha256 === edit.sha256
    const matchingCopy = existing?.path.id === edit.ref.id && existing.path.revision === edit.ref.revision && existing.sha256 === edit.sha256
    const snapshot = original ? source.value : matchingCopy ? existing : null
    if (!snapshot) throw new Error('원본 판이 사라졌거나 내용이 바뀌었습니다. 다른 판을 골라 주세요.')
    const link = pathValue(parseSkillPathLink({
      version: 1, path: snapshot.path, sha256: snapshot.sha256, startFrame: edit.startFrame, placement: edit.placement
    }))
    const folder = dir ?? skillLinkFolder(game, skillId, true)!
    const tmp = join(folder, `.${randomUUID()}.tmp`)
    try {
      writeFileSync(tmp, JSON.stringify(link, null, 2) + '\n', { flag: 'wx' })
      renameSync(tmp, join(folder, skillId + '.json'))
    } finally {
      try { unlinkSync(tmp) } catch (error) { if (!missing(error)) throw error }
    }
    return { link, original }
  })
}
