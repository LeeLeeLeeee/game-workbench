import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { LIVE_ARGS } from '../../shared/liveGame'
import { isGodotEditorOpen } from '../gym/projectFile'
import { hasNewSound, markStaleRoomImports, roomSceneHasStaleImport } from './godotRoomImports'
import { gameWindowArgs } from './gameWindow'

const roomPreviews = new Map<string, ChildProcess>()
/** The game window playGodotScene opened, while it is open. */
export const openGamePid = (gamePath: string): number | undefined => roomPreviews.get(gamePath)?.pid

/** Run a saved room scene and replace the preview this app last started for the game. */
export function playGodotScene(executable: string, gamePath: string, scene: string, onWaiting?: ImportWaitNotice, onClosed?: () => void, start = false): Promise<void> {
  const key = gameKey(gamePath)
  const launch = () => {
    const child = spawn(executable, ['--path', gamePath, ...gameWindowArgs(gamePath), '--scene', scene, ...(start ? ['--', '--workbench-start'] : LIVE_ARGS)], { stdio: 'ignore', detached: true })
    return new Promise<void>((resolve, reject) => {
      child.once('spawn', () => {
        const previous = roomPreviews.get(gamePath)
        roomPreviews.set(gamePath, child)
        child.unref()
        previous?.kill()
        resolve()
      })
      child.once('exit', () => {
        if (roomPreviews.get(gamePath) !== child) return
        roomPreviews.delete(gamePath)
        onClosed?.()
      })
      child.once('error', reject)
    })
  }
  // A new game has no .godot yet: without the first import the gym autoload cannot find GymJudge and GymItem.
  return launchAfterImports(key, importForRun(executable, gamePath, key), () => {
    if (!scheduleRoomGodotReimport(executable, gamePath, [scene])) return launch()
    return launchAfterImports(key, pendingImport(key), () => {
      if (roomSceneHasStaleImport(gamePath, scene)) {
        throw new Error('Godot이 방의 새 그림을 아직 가져오지 못했습니다. Godot 편집기에서 이 게임의 가져오기를 마친 뒤 다시 눌러 주세요.')
      }
      return launch()
    }, { onWaiting })
  }, { onWaiting })
}

// Godot without a window, for gym runs and arena / play-connection checks: one spawn, one way to time out and collect.

export interface HeadlessGodotOptions {
  executable: string
  /** Undefined: the app's own working directory. */
  cwd?: string
  /** Passed as given (put `--headless` in them). */
  args: string[]
  /** Budget for both import waiting and the process. Default 30 000. */
  timeoutMs?: number
  /** Signal for timeout and cancellation. Defaults to SIGKILL for timeout and SIGTERM for cancellation. */
  killSignal?: NodeJS.Signals
  signal?: AbortSignal
  /** Wait for this game's import, or start its first `--import` when it has no `.godot` yet. */
  ensureImportGamePath?: string
  /** Kept from the end of stdout and of the two streams together; default 30 000 characters. stderr is kept whole. */
  captureLimitBytes?: number
}

export interface HeadlessGodotResult {
  code: number | null
  timedOut: boolean
  aborted: boolean
  spawnError: Error | null
  stdout: string
  stderr: string
  combinedTail: string
  durationMs: number
}

export async function runGodotHeadless(opts: HeadlessGodotOptions): Promise<HeadlessGodotResult> {
  const started = performance.now()
  const timeoutMs = opts.timeoutMs ?? 30_000
  const stopped = (timedOut: boolean): HeadlessGodotResult => ({
    code: null, timedOut, aborted: opts.signal?.aborted ?? false, spawnError: null,
    stdout: '', stderr: '', combinedTail: '', durationMs: Math.round(performance.now() - started)
  })
  if (opts.signal?.aborted) return stopped(false)
  const gamePath = opts.ensureImportGamePath ?? opts.cwd
  if (gamePath === undefined) return spawnHeadless(opts, started, timeoutMs)
  const deadline = AbortSignal.timeout(timeoutMs)
  const signal = opts.signal ? AbortSignal.any([opts.signal, deadline]) : deadline
  const key = gameKey(gamePath)
  const pending = opts.ensureImportGamePath !== undefined ? importForRun(opts.executable, gamePath, key) : pendingImport(key)
  try {
    return await launchAfterImports(key, pending, () => {
      const remainingMs = timeoutMs - (performance.now() - started)
      if (remainingMs <= 0) return stopped(true)
      return spawnHeadless(opts, started, remainingMs)
    }, { signal })
  } catch (error) {
    if (signal.aborted && error === signal.reason) return stopped(deadline.aborted)
    throw error
  }
}

const headless = new Set<ChildProcess>()

/** The app quits. The editor and the game windows the user opened stay. */
export function killHeadlessGodot(): void {
  for (const child of headless) child.kill('SIGKILL')
}

function spawnHeadless(opts: HeadlessGodotOptions, started: number, timeoutMs: number): Promise<HeadlessGodotResult> {
  const limit = opts.captureLimitBytes ?? 30_000
  return new Promise((resolve) => {
    const child = spawn(opts.executable, opts.args, {
      cwd: opts.cwd, signal: opts.signal, killSignal: opts.killSignal, stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = '', stderr = '', combinedTail = ''
    headless.add(child)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { stdout = (stdout + chunk).slice(-limit); combinedTail = (combinedTail + chunk).slice(-limit) })
    child.stderr.on('data', (chunk: string) => { stderr += chunk; combinedTail = (combinedTail + chunk).slice(-limit) })
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; child.kill(opts.killSignal ?? 'SIGKILL') }, timeoutMs)
    let spawnError: Error | null = null
    child.once('error', (error) => { spawnError = error })
    child.once('close', (code) => {
      headless.delete(child)
      clearTimeout(timer)
      resolve({ code, timedOut, aborted: opts.signal?.aborted ?? false, spawnError, stdout, stderr, combinedTail, durationMs: Math.round(performance.now() - started) })
    })
  })
}

const IMPORT_TIMEOUT_MS = 120_000
const importing = new Map<string, Promise<HeadlessGodotResult>>()
type Refresh = { requested: boolean; prepare: (() => void)[]; done: Promise<void> }
const refreshing = new Map<string, Refresh>()
const editors = new Map<string, number>()
type ImportWaitNotice = (waiting: boolean) => void

function gameKey(gamePath: string): string {
  try { return realpathSync(gamePath) } catch { return resolve(gamePath) }
}

function pendingImport(key: string) {
  return refreshing.get(key)?.done ?? importing.get(key)
}

function importForRun(executable: string, gamePath: string, key: string) {
  return pendingImport(key) ?? (existsSync(join(gamePath, '.godot')) ? undefined : reimportGodot(executable, gamePath))
}

async function launchAfterImports<T>(key: string, pending: Promise<unknown> | undefined, launch: () => T | Promise<T>,
  options: { signal?: AbortSignal; onWaiting?: ImportWaitNotice } = {}): Promise<T> {
  options.signal?.throwIfAborted()
  if (!pending) return launch()
  const { onWaiting } = options
  const signal = options.signal ?? AbortSignal.timeout(IMPORT_TIMEOUT_MS)
  let abort!: () => void
  const stopped = new Promise<never>((_, reject) => { abort = () => reject(signal.reason) })
  signal.addEventListener('abort', abort, { once: true })
  try {
    onWaiting?.(true)
    while (pending) {
      await Promise.race([pending, stopped])
      pending = pendingImport(key)
    }
    signal.throwIfAborted()
  } catch (error) {
    if (!options.signal && signal.aborted && error === signal.reason) {
      throw new Error('새 그림을 Godot에 가져오는 작업이 제시간에 끝나지 않았습니다. 잠시 뒤 다시 눌러 주세요.')
    }
    throw error
  } finally {
    signal.removeEventListener('abort', abort)
    onWaiting?.(false)
  }
  // Launch in the same turn as the last check so no other request can queue an import between them.
  return launch()
}

export function reimportGodot(executable: string, gamePath: string): Promise<HeadlessGodotResult> {
  const key = gameKey(gamePath)
  const running = importing.get(key)
  if (running) return running
  const done = runGodotHeadless({
    executable, args: ['--headless', '--path', gamePath, '--import'], timeoutMs: IMPORT_TIMEOUT_MS
  }).finally(() => { importing.delete(key) })
  importing.set(key, done)
  return done
}

/** Refresh after installing pictures. Saves during the scan need one more pass before consumers start. */
export function scheduleGodotReimport(executable: string, gamePath: string, editorOpen: () => boolean,
  onFailure: (error: unknown) => void, prepare?: () => void): void {
  const key = gameKey(gamePath)
  if (editors.has(key)) return
  const active = refreshing.get(key)
  if (active) {
    active.requested = true
    if (prepare) active.prepare.push(prepare)
    return
  }
  const refresh: Refresh = {
    requested: true,
    prepare: prepare ? [prepare] : [],
    done: setImmediate().then(async () => {
      await importing.get(key)
      while (refresh.requested && !editors.has(key) && !editorOpen()) {
        refresh.requested = false
        for (const prepare of refresh.prepare.splice(0)) prepare()
        const result = await reimportGodot(executable, gamePath)
        if (result.timedOut || result.code !== 0 || /(?:^|\n)ERROR: Error importing\b/.test(result.combinedTail)) {
          onFailure(result.spawnError ?? result.combinedTail)
        }
      }
    }).catch(onFailure).finally(() => { refreshing.delete(key) })
  }
  refreshing.set(key, refresh)
}

/** Reuse the asset import queue when a published or playable room still has older imported textures, or the game a new sound. */
export function scheduleRoomGodotReimport(executable: string, gamePath: string, scenes: readonly string[]): boolean {
  if (!hasNewSound(gamePath) && !scenes.some(scene => roomSceneHasStaleImport(gamePath, scene))) return false
  scheduleGodotReimport(executable, gamePath, () => isGodotEditorOpen(gamePath), error => {
    console.warn('방 그림과 소리 Godot 가져오기 실패', gamePath, error)
  }, () => markStaleRoomImports(gamePath, scenes))
  return true
}

/** Wait for the game's current import, or import it for the first time when `.godot` is missing. */
export function ensureGodotImported(executable: string, gamePath: string): Promise<void> {
  const key = gameKey(gamePath)
  return launchAfterImports(key, importForRun(executable, gamePath, key), () => undefined)
}

/** Open the editor after the active import, and block new background imports until the editor closes. */
export async function openEditor(executable: string, gamePath: string, resPath?: string, onWaiting?: ImportWaitNotice): Promise<void> {
  const key = gameKey(gamePath)
  editors.set(key, (editors.get(key) ?? 0) + 1)
  const release = (): void => {
    const count = editors.get(key) ?? 0
    if (count <= 1) editors.delete(key)
    else editors.set(key, count - 1)
  }
  try {
    await launchAfterImports(key, pendingImport(key), () => {
      const child = spawn(executable, ['--path', gamePath, '-e', ...(resPath ? [resPath] : [])], { stdio: 'ignore', detached: true })
      return new Promise<void>((resolve, reject) => {
        child.once('exit', release)
        child.once('spawn', () => { child.unref(); resolve() })
        child.once('error', reject)
      })
    }, { onWaiting })
  } catch (error) {
    release()
    throw error
  }
}
