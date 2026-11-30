import { createHash } from 'node:crypto'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, type Stats } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import type { PlayAddonState, PlayAddonUpdateResult } from '../../shared/gymPlayConnection'
import { writeJsonAtomic } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import versions from './playAddonVersions.json'

const runtime = 'addons/workbench_play'
export const addonBackups = '.workbench/addon-backups'
/** Written before the old add-on is moved out and removed once the new one is in, so an interrupted update is undone. */
const journal = '.workbench/addon-update.json'
const stagingPrefix = '.workbench_play-update-'
/** SHA-256 of every app version of each add-on file (scripts/addon-versions.mjs), so the check does not need git. */
const knownVersions: Record<string, string[]> = versions
const changedMessage = '확인한 뒤 애드온 파일이 바뀌었습니다. 바뀐 목록을 다시 보고 누르세요.'

const sha256 = (content: Buffer | string) => createHash('sha256').update(content).digest('hex')
const gamePath = (game: string, path: string) => relative(game, path).split(sep).join('/')

/** A `const NAME := 3` marker, with spaces and an end-of-line comment allowed; 0 when missing. roomEditor uses it too. */
export function addonApi(text: string, name: string): number {
  const line = new RegExp(`^[ \\t]*const[ \\t]+${name}[ \\t]*:=[ \\t]*(\\d+)[ \\t]*(?:#[^\\r\\n]*)?\\r?$`, 'm')
  return Number(line.exec(text)?.[1] ?? 0)
}

/** An edited file whose `*_API` marker is missing or lower than the app's is still older than the app. */
function olderMarkers(mine: string, app: string): boolean {
  return [...app.matchAll(/^[ \t]*const[ \t]+(\w+_API)[ \t]*:=/gm)].some(([, name]) => addonApi(mine, name) < addonApi(app, name))
}

/** Scripts first, then the rest, each by name (Opus review P3-2). */
const ordered = (files: string[]) => [...files].sort((a, b) =>
  Number(!a.endsWith('.gd')) - Number(!b.endsWith('.gd')) || (a < b ? -1 : a > b ? 1 : 0))

function addonFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return []
    const file = prefix + entry.name
    if (entry.isDirectory()) return addonFiles(join(dir, entry.name), `${file}/`)
    return entry.isFile() ? [file] : []
  })
}

/** lstat, or null only when nothing is there; any other error stops the caller before it writes (astra P2-7). */
function look(path: string): Stats | null {
  try { return lstatSync(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/**
 * A folder below the game root whose every part is a real folder, not a link to somewhere else (astra P1-1). With
 * `create`, missing parts are made one at a time under a checked parent; without it, null when one is missing.
 */
function gameDir(game: string, folder: string, create: boolean): string | null {
  let path = game
  for (const part of folder.split('/')) {
    path = join(path, part)
    const stat = look(path)
    if (!stat && !create) return null
    if (!stat) {
      mkdirSync(path)
      continue
    }
    if (stat.isSymbolicLink()) throw new Error(`게임 안의 ${folder} 경로에 링크가 있어 애드온을 바꾸지 않습니다.`)
    if (!stat.isDirectory()) throw new Error(`게임 안의 ${folder}이 폴더가 아니어서 애드온을 바꾸지 않습니다.`)
  }
  return path
}

/** A game add-on file, or null when missing; links are refused so nothing is read or written outside the game. */
function gameFile(path: string): Buffer | null {
  const stat = look(path)
  if (!stat) return null
  if (stat.isSymbolicLink()) throw new Error(`링크인 애드온 파일이 있어 바꾸지 않습니다: ${path}`)
  if (!stat.isFile()) throw new Error(`일반 파일이 아닌 애드온 파일이 있어 바꾸지 않습니다: ${path}`)
  return readFileSync(path)
}

/** The registered game folder is still there and is a Godot project (astra P3-9). */
function checkGame(game: string): void {
  if (!look(game) || !statSync(game).isDirectory()) throw new Error('게임 폴더를 찾을 수 없습니다. 게임을 옮겼다면 설정에서 다시 고르세요.')
  if (!look(join(game, 'project.godot'))?.isFile()) throw new Error('게임 폴더에 project.godot가 없어 애드온을 바꾸지 않습니다.')
}

/** Copies a game folder file by file, refusing links, and checks each copy. */
function copyTree(from: string, to: string): void {
  for (const entry of readdirSync(from)) {
    const path = join(from, entry)
    const stat = look(path)
    if (!stat) continue
    if (stat.isSymbolicLink()) throw new Error(`링크인 애드온 파일이 있어 바꾸지 않습니다: ${path}`)
    if (stat.isDirectory()) {
      mkdirSync(join(to, entry))
      copyTree(path, join(to, entry))
      continue
    }
    if (!stat.isFile()) throw new Error(`일반 파일이 아닌 애드온 파일이 있어 바꾸지 않습니다: ${path}`)
    copyFileSync(path, join(to, entry))
    if (!readFileSync(join(to, entry)).equals(readFileSync(path))) throw new Error(`애드온 파일을 옮겨 담지 못했습니다: ${entry}`)
  }
}

/** The newest backup folder that holds an old add-on, relative to the game. */
function latestBackup(game: string): string | undefined {
  const backups = gameDir(game, addonBackups, false)
  if (!backups) return undefined
  const names = readdirSync(backups).filter((name) => name.startsWith('workbench_play-') && look(join(backups, name, 'workbench_play'))?.isDirectory()).sort()
  return names.length ? `${addonBackups}/${names.at(-1)}` : undefined
}

/**
 * Undoes an update the app could not finish (it stopped, or a move failed): the old add-on goes back if the new one is
 * not in yet, the staging folder goes away, and so does the journal. A finished update only loses its journal.
 */
function recoverPlayAddon(game: string): void {
  const file = join(game, journal)
  if (!gameDir(game, '.workbench', false) || !look(file)) return
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const staging = isRecord(data) && typeof data.staging === 'string' ? data.staging : ''
  const backup = isRecord(data) && typeof data.backup === 'string' ? data.backup : undefined
  if (!staging.startsWith(`addons/${stagingPrefix}`) || staging.includes('/..') ||
      (backup !== undefined && (!backup.startsWith(`${addonBackups}/workbench_play-`) || backup.includes('/..')))) {
    throw new Error(`중단된 애드온 바꾸기 기록을 읽을 수 없습니다: ${journal}`)
  }
  gameDir(game, 'addons', false)
  if (backup) gameDir(game, addonBackups, false)
  const target = join(game, runtime)
  const moved = backup && join(game, backup, 'workbench_play')
  if (!look(target) && moved && look(moved)?.isDirectory()) renameSync(moved, target)
  if (look(join(game, staging))) rmSync(join(game, staging), { recursive: true, force: true })
  if (backup) {
    try { rmdirSync(join(game, backup)) } catch { /* Not empty: it holds the old add-on of a finished update. */ }
  }
  rmSync(file)
}

/** How the game's addons/workbench_play compares with the app's (`source`), finishing an interrupted update first. */
export function readPlayAddon(game: string, source: string): PlayAddonState {
  recoverPlayAddon(game)
  const files = addonFiles(source)
  const target = gameDir(game, runtime, false)
  const backup = latestBackup(game)
  // What the user is shown: each file's content (or absence), so the update can tell when it changed (astra P1-3).
  const seen: [string, string | null][] = []
  const old: string[] = []
  const edited: string[] = []
  for (const file of files) {
    const mine = target ? gameFile(join(target, file)) : null
    const hash = mine && sha256(mine)
    seen.push([file, hash])
    const app = readFileSync(join(source, file))
    if (!mine) old.push(file)
    if (!mine || mine.equals(app)) continue
    if (knownVersions[file]?.includes(hash!)) {
      old.push(file)
      continue
    }
    edited.push(file)
    if (olderMarkers(mine.toString('utf8'), app.toString('utf8'))) old.push(file)
  }
  return { installed: !!target, old: ordered(old), edited: ordered(edited), token: sha256(JSON.stringify(seen)), backup }
}

/**
 * Makes the game's add-on the app's, if its files are still the ones the user saw (`token`). The new add-on is built
 * whole in a hidden staging folder next to it (the game's own files such as .uid kept), then the old folder moves
 * whole into a new hidden backup folder and the new one takes its place. A journal written before the moves lets the
 * next read put the old add-on back if the app stops in between (astra P1-2). Godot skips folders starting with a dot,
 * so neither copy defines a script twice.
 */
export function updatePlayAddon(game: string, source: string, token: string): PlayAddonUpdateResult {
  let staging: string | undefined
  try {
    checkGame(game)
    const state = readPlayAddon(game, source)
    if (state.token !== token) return { ok: false, message: changedMessage, state }
    if (state.installed && !state.old.length && !state.edited.length) return { ok: true, state }
    const addons = gameDir(game, 'addons', true)!
    const backups = gameDir(game, addonBackups, true)!
    const target = join(addons, 'workbench_play')
    staging = mkdtempSync(join(addons, stagingPrefix))
    if (state.installed) copyTree(target, staging)
    for (const file of addonFiles(source)) {
      mkdirSync(dirname(join(staging, file)), { recursive: true })
      copyFileSync(join(source, file), join(staging, file))
      if (!readFileSync(join(staging, file)).equals(readFileSync(join(source, file)))) throw new Error(`새 애드온을 준비하지 못했습니다: ${file}`)
    }
    // The game may have saved an add-on file while the new one was being prepared.
    const now = readPlayAddon(game, source)
    if (now.token !== token) {
      rmSync(staging, { recursive: true, force: true })
      return { ok: false, message: changedMessage, state: now }
    }
    // A new folder for every update, so two updates never share one (astra P2-6).
    const backup = state.installed ? mkdtempSync(join(backups, `workbench_play-${new Date().toISOString().replace(/[:.]/g, '-')}-`)) : undefined
    writeJsonAtomic(join(game, journal), { version: 1, staging: gamePath(game, staging), backup: backup && gamePath(game, backup) })
    if (backup) renameSync(target, join(backup, 'workbench_play'))
    renameSync(staging, target)
    staging = undefined
    rmSync(join(game, journal))
    // Success only when every app file is in place (astra P2-8).
    const after = readPlayAddon(game, source)
    const different = [...new Set([...after.old, ...after.edited])]
    if (different.length) return { ok: false, message: `바꾼 뒤에도 앱 것과 다른 애드온 파일이 있습니다: ${different.join(', ')}`, state: after }
    return { ok: true, backup: backup && gamePath(game, backup), state: after }
  } catch (error) {
    try {
      if (look(join(game, journal))) recoverPlayAddon(game)
      else if (staging) rmSync(staging, { recursive: true, force: true })
    } catch { /* The journal stays; the next read tries again. */ }
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
