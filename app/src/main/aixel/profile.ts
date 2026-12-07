import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AixelGameProfile, AixelProfileWrite } from '../../shared/aixelImport'
import { DEFAULT_TILE_SIZE, type CameraView } from '../../shared/maker/kinds'
import { readAssetInfo } from '../assets/layout'
import { readPalette } from '../assets/scan'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { createMakeStore } from '../maker/store'
import { getGameMake } from '../maker/usecases'
import { isRecord, readSettings } from '../workbench'
import { readLibraryInfo } from './library'

/** The profile file aixel reads, plus `camera` (aixel ignores fields it does not know; `view` stays side or top). */
export type WrittenProfile = AixelGameProfile & { camera: CameraView }

/** At most this many characters and items go into a profile, so the folder stays small. */
const MAX_REFERENCES = 8
const safeName = (name: string): string => name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'asset'

interface Reference { name: string; source: string; grip?: { x: number; y: number } }

function references(gamePath: string): { characters: Reference[]; items: Reference[] } {
  const settings = readSettings(gamePath)
  const characters: Reference[] = []
  const items: Reference[] = []
  if (settings.characterDir === null) return { characters, items }
  const root = resolve(gamePath, settings.characterDir)
  let names: string[] = []
  try {
    names = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name).sort()
  } catch {
    return { characters, items }
  }
  for (const name of names) {
    const dir = join(root, name)
    const info = readAssetInfo(dir)
    const label = info.displayName ?? name
    if ((info.kind ?? 'character') === 'character' && characters.length < MAX_REFERENCES && existsSync(join(dir, '기준그림.png'))) {
      characters.push({ name: label, source: join(dir, '기준그림.png') })
    }
    if (info.kind !== 'item' || items.length >= MAX_REFERENCES || !existsSync(join(dir, `${name}.png`))) continue
    let grip: unknown
    try { grip = (JSON.parse(readFileSync(join(dir, 'item.json'), 'utf8')) as Record<string, unknown>).grip } catch { grip = undefined }
    const point = Array.isArray(grip) && grip.length === 2 && grip.every(Number.isInteger) ? { x: grip[0] as number, y: grip[1] as number }
      : isRecord(grip) && Number.isInteger(grip.x) && Number.isInteger(grip.y) ? { x: grip.x as number, y: grip.y as number } : null
    if (point) items.push({ name: label, source: join(dir, `${name}.png`), grip: point })
  }
  return { characters, items }
}

/** What the game says now; `version` is filled by writeProfile. */
export function buildProfile(gamePath: string, gameId: string): { profile: Omit<WrittenProfile, 'version'>; files: Map<string, string> } {
  const settings = readSettings(gamePath)
  const make = getGameMake(createMakeStore(gamePath))
  const tile = make.tileSize ?? DEFAULT_TILE_SIZE
  const palette = readPalette(gamePath, settings.palette).palette
  const refs = references(gamePath)
  const files = new Map<string, string>()
  const place = (kind: 'characters' | 'items', ref: Reference): string => {
    const file = `${gameId}/${kind}/${safeName(ref.name)}.png`
    files.set(file, ref.source)
    return file
  }
  return {
    files,
    profile: {
      schemaVersion: 1, gameId,
      view: settings.view ?? (make.view === 'side' ? 'side' : 'top'),
      camera: make.view,
      tileSize: { width: tile, height: tile },
      palette: palette ? palette.map((color) => color.toLowerCase()) : null,
      style: null,
      referenceHeight: make.characterHeightRatio === undefined ? null : Math.round(make.characterHeightRatio * tile),
      characters: refs.characters.map((ref) => ({ name: ref.name, file: place('characters', ref) })),
      items: refs.items.map((ref) => ({ name: ref.name, file: place('items', ref), grip: ref.grip ?? { x: 0, y: 0 } }))
    }
  }
}

const fingerprint = (profile: Omit<WrittenProfile, 'version'>, hashes: Record<string, string>): string =>
  sha256(JSON.stringify({ profile, hashes }))

/**
 * Writes `<library>/profiles/<gameId>.json` and its reference PNGs. The version goes up only when the content or a
 * picture changed. Pictures go in first (a new folder renamed over the old one), then the JSON is replaced in one step.
 */
export function writeProfile(gamePath: string, gameId: string, library: string | null | undefined): AixelProfileWrite {
  if (!library) return { status: 'no-library' }
  try {
    const info = readLibraryInfo(library)
    if ('why' in info) return { status: 'failed', why: info.why }
    const { profile, files } = buildProfile(gamePath, gameId)
    const hashes = Object.fromEntries([...files].map(([file, source]) => [file, sha256(readFileSync(source))]))
    const profiles = join(library, 'profiles')
    const path = join(profiles, `${gameId}.json`)
    let previous: unknown
    try { previous = JSON.parse(readFileSync(path, 'utf8')) } catch { previous = undefined }
    const previousVersion = isRecord(previous) && typeof previous.version === 'number' && Number.isSafeInteger(previous.version) ? previous.version : 0
    const print = fingerprint(profile, hashes)
    if (isRecord(previous) && previous.fingerprint === print && previousVersion > 0) return { status: 'unchanged', path, version: previousVersion }

    const folder = join(profiles, gameId)
    const fresh = join(profiles, `.${gameId}.${process.pid}.${Date.now()}.tmp`)
    mkdirSync(fresh, { recursive: true })
    for (const [file, source] of files) {
      const target = join(fresh, file.slice(gameId.length + 1))
      mkdirSync(join(target, '..'), { recursive: true })
      copyFileSync(source, target)
    }
    const old = existsSync(folder) ? `${folder}.${process.pid}.${Date.now()}.old` : null
    if (old) renameSync(folder, old)
    renameSync(fresh, folder)
    if (old) rmSync(old, { recursive: true, force: true })
    const version = previousVersion + 1
    writeJsonAtomic(path, { ...profile, version, fingerprint: print, writtenAt: new Date().toISOString() })
    return { status: 'written', path, version }
  } catch (error) {
    return { status: 'failed', why: error instanceof Error ? error.message : String(error) }
  }
}
