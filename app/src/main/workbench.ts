import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readJsonOptional, writeJsonAtomic } from './infra/jsonStore'
import type { AixelPaletteRef, AixelStyleRef, GameSettings, Judgments } from '../shared/types'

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

/** 게임 화풍: a saved style version, or null for 「고르지 않음」; undefined when absent or unreadable. */
function styleRef(value: unknown): AixelStyleRef | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const { styleId, version, name } = value
  // aixel's style ID rule (aixel src/core/styleRef.ts).
  if (typeof styleId !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}-]{0,79}$/u.test(styleId)) return undefined
  if (!Number.isSafeInteger(version) || (version as number) < 1) return undefined
  return { styleId, version: version as number, name: typeof name === 'string' && name.trim() ? name.trim() : styleId }
}

export function normalizeSettings(raw: unknown): GameSettings {
  const o = isRecord(raw) ? raw : {}
  const palette = text(o.palette)
  const aixelPalette = palette === null ? null : paletteRef(o.aixelPalette)
  const aixelStyle = styleRef(o.aixelStyle)
  return {
    characterDir: text(o.characterDir),
    palette,
    ...(aixelPalette ? { aixelPalette } : {}),
    ...(aixelStyle !== undefined ? { aixelStyle } : {}),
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
    gym: (isRecord(o.gym) ? o.gym : {}) as Judgments['gym'],
    ...(isRecord(o.kept) ? { kept: o.kept as Record<string, string> } : {})
  }
}

/** Read → mutate → atomic write of judgments.json. */
export function updateJudgments(gamePath: string, mutate: (judgments: Judgments) => void): void {
  const judgments = readJudgments(gamePath)
  mutate(judgments)
  ensureWorkbenchDir(gamePath)
  writeJsonAtomic(judgmentsPath(gamePath), judgments)
}
