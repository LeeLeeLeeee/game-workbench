import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { GameSettings, Judgments } from '../shared/types'

// <game>/.workbench/{settings,judgments}.json (spec §2). Sync I/O: the files are small, and a sync
// read-modify-write cannot interleave with another one in the main process.

export function workbenchDir(gamePath: string): string {
  return join(gamePath, '.workbench')
}

export function settingsPath(gamePath: string): string {
  return join(workbenchDir(gamePath), 'settings.json')
}

export function judgmentsPath(gamePath: string): string {
  return join(workbenchDir(gamePath), 'judgments.json')
}

/** UTF-8, 2-space JSON written to a temp file and renamed over the target. */
export function writeJsonAtomic(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  renameSync(tmp, file)
}

/** Creates `.workbench/` and its `.gitignore` (runs/, attempts/) when missing. */
export function ensureWorkbenchDir(gamePath: string): void {
  const dir = workbenchDir(gamePath)
  mkdirSync(dir, { recursive: true })
  const gitignore = join(dir, '.gitignore')
  if (existsSync(gitignore)) return
  writeFileSync(gitignore, 'runs/\nattempts/\n', 'utf8')
}

/** Parsed JSON, or undefined when the file does not exist. Invalid JSON throws (never overwrite a file we cannot read). */
function readJson(file: string): unknown {
  if (!existsSync(file)) return undefined
  return JSON.parse(readFileSync(file, 'utf8'))
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/** Missing or wrongly typed fields become null / {} (→ the check reports no_baseline). */
export function normalizeSettings(raw: unknown): GameSettings {
  const o = isRecord(raw) ? raw : {}
  const counts = isRecord(o.frameCounts) ? o.frameCounts : {}
  const frameCounts: Record<string, number> = {}
  for (const [motion, count] of Object.entries(counts)) {
    const n = positive(count)
    if (n !== null) frameCounts[motion] = n
  }
  return {
    characterDir: text(o.characterDir),
    frameWidth: positive(o.frameWidth),
    frameHeight: positive(o.frameHeight),
    frameCounts,
    palette: text(o.palette),
    defaultFps: positive(o.defaultFps)
  }
}

export function readSettings(gamePath: string): GameSettings {
  return normalizeSettings(readJson(settingsPath(gamePath)))
}

export function writeSettings(gamePath: string, settings: GameSettings): void {
  ensureWorkbenchDir(gamePath)
  writeJsonAtomic(settingsPath(gamePath), normalizeSettings(settings))
}

export function readJudgments(gamePath: string): Judgments {
  const raw = readJson(judgmentsPath(gamePath))
  const o = isRecord(raw) ? raw : {}
  return {
    version: 1,
    // The app is the only writer of these entries; trust their shape.
    assets: (isRecord(o.assets) ? o.assets : {}) as Judgments['assets'],
    fps: (isRecord(o.fps) ? o.fps : {}) as Judgments['fps'],
    gym: (isRecord(o.gym) ? o.gym : {}) as Judgments['gym']
  }
}

/** Read → mutate → atomic write of judgments.json. */
export function updateJudgments(gamePath: string, mutate: (judgments: Judgments) => void): void {
  const judgments = readJudgments(gamePath)
  mutate(judgments)
  ensureWorkbenchDir(gamePath)
  writeJsonAtomic(judgmentsPath(gamePath), judgments)
}
