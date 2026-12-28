import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { aixelAppName, type AixelLibraryLink } from '../../shared/aixelScreen'
import type { GameEntry } from '../../shared/types'
import { isRecord } from '../workbench'

type LinkedGame = Pick<GameEntry, 'aixelLibrary' | 'aixelExtraLibraries'>

export function libraryPaths(game: LinkedGame): string[] {
  const others = Array.isArray(game.aixelExtraLibraries) ? game.aixelExtraLibraries : []
  return [...new Set([game.aixelLibrary, ...others].filter((path): path is string => typeof path === 'string' && !!path))]
}

export function readLibraryInfo(library: string): { libraryId: string; name: string; app?: string } | { why: string } {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(join(library, 'library.json'), 'utf8'))
  } catch {
    raw = undefined
  }
  if (raw === undefined) return { why: `이 폴더에 aixel 라이브러리(library.json)가 없습니다: ${library}` }
  if (!isRecord(raw) || raw.schemaVersion !== 1 || typeof raw.libraryId !== 'string' || !raw.libraryId.trim() || typeof raw.name !== 'string' || !raw.name.trim()) {
    return { why: 'library.json의 형식을 읽을 수 없습니다. aixel에서 라이브러리를 다시 여세요.' }
  }
  const app = typeof raw.app === 'string' && raw.app.trim().length <= 64 ? raw.app.trim() : ''
  return { libraryId: raw.libraryId, name: raw.name, ...(app && { app }) }
}

/** A library that does not say its app gets the dot height. */
export function usesSmoothHeight(library: string): boolean {
  const info = readLibraryInfo(library)
  return 'app' in info && (info.app === 'aixel-paint' || info.app === 'aixel-3d')
}

export function libraryLinks(game: LinkedGame): AixelLibraryLink[] {
  const seen = new Set<string>()
  return libraryPaths(game).map(path => {
    const info = readLibraryInfo(path)
    if ('why' in info) return { path, label: basename(path), why: info.why }
    const { libraryId, app, name } = info
    const kind = aixelAppName(app)
    const label = kind ? kind + ' · ' + name : name
    if (seen.has(libraryId)) return { path, label, why: '이미 연결된 보관함과 ID가 같습니다.' }
    seen.add(libraryId)
    return { path, libraryId, name, label, ...(app && { app }) }
  })
}
