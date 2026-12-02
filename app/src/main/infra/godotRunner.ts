import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

// Godot without a window, for gym runs and arena / play-connection checks: one spawn, one way to time out and collect.

export interface HeadlessGodotOptions {
  executable: string
  /** Undefined: the app's own working directory. */
  cwd?: string
  /** Passed as given (put `--headless` in them). */
  args: string[]
  /** Default 30 000. */
  timeoutMs?: number
  /** Default SIGKILL. */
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
    const child = spawn(opts.executable, opts.args, { cwd: opts.cwd, signal: opts.signal, stdio: ['ignore', 'pipe', 'pipe'] })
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
const importing = new Map<string, Promise<void>>()

/** `godot --headless --path <game> --import` once, when `<game>/.godot` is missing. */
export function ensureGodotImported(executable: string, gamePath: string): Promise<void> {
  // Before the .godot check: the import creates .godot long before it finishes.
  const running = importing.get(gamePath)
  if (running) return running
  if (existsSync(join(gamePath, '.godot'))) return Promise.resolve()
  const done = new Promise<void>((resolve) => {
    const child = spawn(executable, ['--headless', '--path', gamePath, '--import'], { stdio: 'ignore' })
    const timer = setTimeout(() => child.kill('SIGKILL'), IMPORT_TIMEOUT_MS)
    child.on('error', () => undefined)
    child.on('close', () => { clearTimeout(timer); resolve() })
  }).then(() => { importing.delete(gamePath) })
  importing.set(gamePath, done)
  return done
}
