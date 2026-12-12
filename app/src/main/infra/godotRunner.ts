import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const roomPreviews = new Map<string, ChildProcess>()

/** Run a saved room scene and replace the preview this app last started for the game. */
export async function playGodotScene(executable: string, gamePath: string, scene: string): Promise<void> {
  // A new game has no .godot yet: without the first import the gym autoload cannot find GymJudge and GymItem.
  await ensureGodotImported(executable, gamePath)
  const child = spawn(executable, ['--path', gamePath, '--scene', scene], { stdio: 'ignore', detached: true })
  return new Promise((resolve, reject) => {
    child.once('spawn', () => {
      const previous = roomPreviews.get(gamePath)
      roomPreviews.set(gamePath, child)
      child.unref()
      previous?.kill()
      resolve()
    })
    child.once('exit', () => {
      if (roomPreviews.get(gamePath) === child) roomPreviews.delete(gamePath)
    })
    child.once('error', reject)
  })
}

// Godot without a window, for gym runs and arena / play-connection checks: one spawn, one way to time out and collect.

export interface HeadlessGodotOptions {
  executable: string
  /** Undefined: the app's own working directory. */
  cwd?: string
  /** Passed as given (put `--headless` in them). */
  args: string[]
  /** Default 30 000. */
  timeoutMs?: number
  /** Signal for timeout and cancellation. Defaults to SIGKILL for timeout and SIGTERM for cancellation. */
  killSignal?: NodeJS.Signals
  signal?: AbortSignal
  /** `--import` this game first when it has no `.godot` yet. */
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
  if (opts.ensureImportGamePath !== undefined) await ensureGodotImported(opts.executable, opts.ensureImportGamePath)
  const limit = opts.captureLimitBytes ?? 30_000
  return new Promise((resolve) => {
    const started = performance.now()
    const child = spawn(opts.executable, opts.args, {
      cwd: opts.cwd, signal: opts.signal, killSignal: opts.killSignal, stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = '', stderr = '', combinedTail = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { stdout = (stdout + chunk).slice(-limit); combinedTail = (combinedTail + chunk).slice(-limit) })
    child.stderr.on('data', (chunk: string) => { stderr += chunk; combinedTail = (combinedTail + chunk).slice(-limit) })
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; child.kill(opts.killSignal ?? 'SIGKILL') }, opts.timeoutMs ?? 30_000)
    let spawnError: Error | null = null
    child.once('error', (error) => { spawnError = error })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve({ code, timedOut, aborted: opts.signal?.aborted ?? false, spawnError, stdout, stderr, combinedTail, durationMs: Math.round(performance.now() - started) })
    })
  })
}

const IMPORT_TIMEOUT_MS = 120_000
const importing = new Map<string, Promise<HeadlessGodotResult>>()

export function reimportGodot(executable: string, gamePath: string): Promise<HeadlessGodotResult> {
  const running = importing.get(gamePath)
  if (running) return running
  const done = runGodotHeadless({
    executable, args: ['--headless', '--path', gamePath, '--import'], timeoutMs: IMPORT_TIMEOUT_MS
  }).finally(() => { importing.delete(gamePath) })
  importing.set(gamePath, done)
  return done
}

/** `godot --headless --path <game> --import` once, when `<game>/.godot` is missing. */
export async function ensureGodotImported(executable: string, gamePath: string): Promise<void> {
  const running = importing.get(gamePath)
  if (running) await running
  else if (!existsSync(join(gamePath, '.godot'))) await reimportGodot(executable, gamePath)
}
