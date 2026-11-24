// Godot processes for gym (spec §4 Launch): import, headless run, windowed play/replay, editor.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { RunError, RunResult } from '../../shared/types'
import { readRunStderr, tailLines } from './stderr'
import { readJson, isRunResult } from './store'

export const RUN_TIMEOUT_MS = 30_000
const IMPORT_TIMEOUT_MS = 120_000

export type GymMode = 'play' | 'replay' | 'run'

export interface GymArgs {
  gamePath: string
  item: string
  mode: GymMode
  input?: string | null
  out?: string | null
  startFrame?: number
  capture?: { seed: number; frames: number[] }
}

/** `--path <game> [--headless --fixed-fps 60] res://gym/<item>.tscn -- --gym-mode=… --gym-item=… [--gym-input=…] [--gym-out=…]` */
export function gymArgs(a: GymArgs): string[] {
  const args = ['--path', a.gamePath]
  if (a.mode === 'run') args.push('--headless', '--fixed-fps', '60')
  if (a.mode === 'replay' && (a.startFrame !== undefined || a.capture)) args.push('--fixed-fps', '60', '--disable-vsync')
  args.push(`res://gym/${a.item}.tscn`, '--', `--gym-mode=${a.mode}`, `--gym-item=${a.item}`)
  if (a.input) args.push(`--gym-input=${a.input}`)
  if (a.out) args.push(`--gym-out=${a.out}`)
  if (a.mode === 'replay' && a.startFrame !== undefined) args.push(`--gym-start-frame=${a.startFrame}`)
  if (a.mode === 'replay' && a.capture) args.push(`--gym-capture=${a.capture.frames.join(',')}`, `--gym-seed=${a.capture.seed}`)
  return args
}

function waitExit(child: ChildProcess, timeoutMs: number): Promise<{ code: number | null; timedOut: boolean; spawnError: Error | null }> {
  return new Promise((resolve) => {
    let timedOut = false
    let spawnError: Error | null = null
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.on('error', (err) => {
      spawnError = err
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, timedOut, spawnError })
    })
  })
}

const importing = new Map<string, Promise<void>>()

/** `godot --headless --path <game> --import` once, when `<game>/.godot` is missing. */
export function ensureImported(godot: string, gamePath: string): Promise<void> {
  // Before the .godot check: the import creates .godot long before it finishes.
  const running = importing.get(gamePath)
  if (running) return running
  if (existsSync(join(gamePath, '.godot'))) return Promise.resolve()
  const child = spawn(godot, ['--headless', '--path', gamePath, '--import'], { stdio: 'ignore' })
  const done = waitExit(child, IMPORT_TIMEOUT_MS).then(() => {
    importing.delete(gamePath)
  })
  importing.set(gamePath, done)
  return done
}

export interface HeadlessOutcome {
  result: RunResult | null
  error: RunError | null
  /** Last 20 stderr lines (로그 보기). */
  log: string[]
}

/**
 * Headless run: replays `inputPath` (or no input), reads the RunResult from `outPath`.
 * Error when the result is missing/invalid, stderr shows a res:// SCRIPT ERROR/ERROR before the add-on's
 * `gym: result` line, or the process passes `timeoutMs` (killed). RunError.frame = the frame the error
 * happened in, else the last frame reached.
 */
export async function runHeadless(o: {
  godot: string
  gamePath: string
  item: string
  inputPath: string | null
  outPath: string
  timeoutMs?: number
}): Promise<HeadlessOutcome> {
  await ensureImported(o.godot, o.gamePath)
  const child = spawn(o.godot, gymArgs({ gamePath: o.gamePath, item: o.item, mode: 'run', input: o.inputPath, out: o.outPath }), {
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const lines: string[] = []
  let partial = ''
  child.stdout?.resume()
  child.stderr?.setEncoding('utf8')
  child.stderr?.on('data', (chunk: string) => {
    const parts = (partial + chunk).split('\n')
    partial = parts.pop() ?? ''
    lines.push(...parts)
  })
  const exit = await waitExit(child, o.timeoutMs ?? RUN_TIMEOUT_MS)
  if (partial) lines.push(partial)
  const stderr = readRunStderr(lines)
  const log = tailLines(stderr.lines)

  if (exit.spawnError) return { result: null, error: { line: `Godot을 실행하지 못했습니다: ${exit.spawnError.message}`, frame: null }, log }
  const raw = await readJson(o.outPath)
  const result = isRunResult(raw) ? raw : null
  if (exit.timedOut) {
    const timeout = { line: `${(o.timeoutMs ?? RUN_TIMEOUT_MS) / 1000}초 안에 끝나지 않아 멈췄습니다.`, frame: stderr.lastFrame }
    return { result, error: stderr.error ?? timeout, log }
  }
  if (stderr.error) return { result, error: stderr.error, log }
  if (!result) return { result: null, error: { line: `결과 파일이 없습니다 (종료 코드 ${exit.code ?? '없음'}).`, frame: stderr.lastFrame }, log }
  return { result, error: null, log }
}

export interface WindowHandle {
  /** Resolves when the Godot window process exits. */
  exited: Promise<void>
}

/** Windowed play/replay. Resolves once Godot started; rejects when it could not start. */
export async function openWindow(godot: string, args: GymArgs): Promise<WindowHandle> {
  await ensureImported(godot, args.gamePath)
  const child = spawn(godot, gymArgs(args), { stdio: ['ignore', 'ignore', 'pipe'] })
  child.stderr?.resume()
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', () => resolve())
    child.once('error', reject)
  })
  return { exited: new Promise((resolve) => child.once('close', () => resolve())) }
}

export async function drawGymFrames(godot: string, args: Omit<GymArgs, 'mode' | 'startFrame' | 'capture'>, seed: number, frames: number[]): Promise<string | null> {
  await ensureImported(godot, args.gamePath)
  const cmd = gymArgs({ ...args, mode: 'replay', capture: { seed, frames } })
  const child = spawn(godot, cmd, { stdio: ['ignore', 'ignore', 'pipe'] })
  let log = ''
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { log = (log + chunk).slice(-2000) })
  const exit = await waitExit(child, RUN_TIMEOUT_MS)
  if (exit.spawnError) return `Godot을 실행하지 못했습니다 · ${exit.spawnError.message}`
  if (exit.timedOut) return 'Godot 캡처가 시간 안에 끝나지 않았습니다.'
  const error = readRunStderr(log.split('\n')).error
  if (error || exit.code !== 0) return error?.line ?? (log.trim() || `Godot이 캡처를 마치지 못했습니다 · 종료 코드 ${exit.code}`)
  return null
}

/** `godot --path <game> -e [resPath]`, detached. Resolves once started; rejects when it could not start. */
export function openEditor(godot: string, gamePath: string, resPath?: string): Promise<void> {
  const child = spawn(godot, ['--path', gamePath, '-e', ...(resPath ? [resPath] : [])], { stdio: 'ignore', detached: true })
  return new Promise((resolve, reject) => {
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
    child.once('error', reject)
  })
}
