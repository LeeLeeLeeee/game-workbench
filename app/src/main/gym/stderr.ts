// Pure Godot stderr parsing (spec §4 Errors). No I/O.
import type { RunError, RunLogCounts } from '../../shared/types'

const ERROR_HEAD = /^\s*(?:SCRIPT ERROR|ERROR):\s*(.*)$/
const DIAGNOSTIC_HEAD = /^\s*(?:(?:SCRIPT|SHADER|USER) )?(ERROR|WARNING):/
const RES_LINE = /res:\/\/[^\s)'"]+?:\d+/
const RES_PATH = /res:\/\/[^\s)'"]+/

const FRAME_MARK = /^gym: frame (\d+)$/
const RESULT_MARK = 'gym: result'

/**
 * First `SCRIPT ERROR:` / `ERROR:` block that references `res://`, among the lines before `before`
 * (the stderr line count when the result was written). The block is the head line plus the indented
 * lines under it (`at: ...`, backtrace). Line e.g. `res://actors/hero.gd:42 · Invalid get index 'x' (on base: 'Nil')`;
 * index = the head line's index.
 */
export function findRunError(lines: string[], before: number = lines.length): { line: string; index: number } | null {
  for (let i = 0; i < Math.min(before, lines.length); i++) {
    const head = ERROR_HEAD.exec(lines[i])
    if (!head) continue
    const block = [lines[i]]
    for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]) && !ERROR_HEAD.test(lines[j]); j++) block.push(lines[j])
    const text = block.join('\n')
    const ref = RES_LINE.exec(text)?.[0] ?? RES_PATH.exec(text)?.[0]
    if (!ref) continue
    const message = head[1].trim().replace(/\.$/, '')
    return { line: message.includes(ref) ? message : `${ref} · ${message}`, index: i }
  }
  return null
}

export interface RunStderr {
  /** stderr without the add-on's marker lines (로그 보기). */
  lines: string[]
  logCounts: RunLogCounts
  /** First res:// error written before `gym: result`, with the frame it happened in. */
  error: RunError | null
  /** Frame the run reached last; null before frame 0. */
  lastFrame: number | null
}

/**
 * Reads a headless run's stderr. The add-on writes `gym: frame <n>` at the start of every frame and `gym: result`
 * right before it writes the RunResult; both marker kinds are taken out of the lines.
 */
export function readRunStderr(all: string[]): RunStderr {
  const lines: string[] = []
  const frames: (number | null)[] = []
  const logCounts = { errors: 0, warnings: 0 }
  let frame: number | null = null
  let resultAt: number | null = null
  for (const line of all) {
    const mark = FRAME_MARK.exec(line.trim())
    if (mark) {
      frame = Number(mark[1])
      continue
    }
    if (line.trim() === RESULT_MARK) {
      resultAt ??= lines.length
      continue
    }
    lines.push(line)
    frames.push(frame)
    const diagnostic = DIAGNOSTIC_HEAD.exec(line)?.[1]
    if (diagnostic === 'ERROR') logCounts.errors++
    if (diagnostic === 'WARNING') logCounts.warnings++
  }
  const found = findRunError(lines, resultAt ?? lines.length)
  return { lines, logCounts, error: found ? { line: found.line, frame: frames[found.index] } : null, lastFrame: frame }
}

/** Splits stderr text into lines (no trailing empty line) and keeps the last `count`. */
export function tailLines(lines: string[], count = 20): string[] {
  const trimmed = lines.map((l) => l.replace(/\s+$/, ''))
  while (trimmed.length && trimmed[trimmed.length - 1] === '') trimmed.pop()
  return trimmed.slice(-count)
}
