import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readJsonOptional, writeJsonAtomic } from './infra/jsonStore'
import type { AixelPaletteRef, GameSettings, Judgments } from '../shared/types'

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

// The atomic JSON write lives in infra/jsonStore; kept here for the modules that import it from workbench.
export { writeJsonAtomic }

/** Creates `.workbench/` and its `.gitignore` (runs/, attempts/) when missing. */
export function ensureWorkbenchDir(gamePath: string): void {
  const dir = workbenchDir(gamePath)
  mkdirSync(dir, { recursive: true })
  const gitignore = join(dir, '.gitignore')
  if (existsSync(gitignore)) return
  writeFileSync(gitignore, 'runs/\nattempts/\n', 'utf8')
}

const readJson = readJsonOptional

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** Frame layouts belong to asset.json; legacy game-wide frame fields are not used. */
function paletteRef(value: unknown): AixelPaletteRef | null {
  if (!isRecord(value)) return null
  const { paletteId, version } = value
  if (typeof paletteId !== 'string' || !paletteId || paletteId.startsWith('.') || /[/\\\0]/.test(paletteId)) return null
  return Number.isSafeInteger(version) && (version as number) >= 1 ? { paletteId, version: version as number } : null
}

export function normalizeSettings(raw: unknown): GameSettings {
  const o = isRecord(raw) ? raw : {}
  const palette = text(o.palette)
  const aixelPalette = palette === null ? null : paletteRef(o.aixelPalette)
  return {
    characterDir: text(o.characterDir),
    palette,
    ...(aixelPalette ? { aixelPalette } : {}),
    view: o.view === 'top' ? 'top' : 'side',
  }
}

export function readSettings(gamePath: string): GameSettings {
  return normalizeSettings(readJson(settingsPath(gamePath)))
}

export function writeSettings(gamePath: string, settings: GameSettings): void {
  ensureWorkbenchDir(gamePath)
  writeJsonAtomic(settingsPath(gamePath), normalizeSettings({ ...settings, view: settings.view ?? readSettings(gamePath).view }))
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
