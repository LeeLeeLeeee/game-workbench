import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AixelGameProfile, AixelProfileWrite } from '../../shared/aixelImport'
import { DEFAULT_TILE_SIZE, type CameraView } from '../../shared/maker/kinds'
import { readAssetInfo } from '../assets/layout'
import { readPalette, registeredCharacterScales } from '../assets/scan'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { getGameMake, productionSettings } from '../productionFiles'
import { isRecord, readSettings } from '../workbench'
import { installedAixel, readLibraryInfo } from './library'

/** Workbench profiles include the exact camera preset as well as side/top. */
export type WrittenProfile = AixelGameProfile & { camera: CameraView }

/** At most this many characters and items go into a profile, so the folder stays small. */
const MAX_REFERENCES = 8
const safeName = (name: string): string => name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'asset'

/** `folder` is the registered folder name: two assets with the same display name still get their own picture. */
interface Reference { name: string; folder: string; source: string; grip?: { x: number; y: number } }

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
      characters.push({ name: label, folder: name, source: join(dir, '기준그림.png') })
    }
    if (info.kind !== 'item' || items.length >= MAX_REFERENCES || !existsSync(join(dir, `${name}.png`))) continue
    let grip: unknown
    try { grip = (JSON.parse(readFileSync(join(dir, 'item.json'), 'utf8')) as Record<string, unknown>).grip } catch { grip = undefined }
    const point = Array.isArray(grip) && grip.length === 2 && grip.every(Number.isInteger) ? { x: grip[0] as number, y: grip[1] as number }
      : isRecord(grip) && Number.isInteger(grip.x) && Number.isInteger(grip.y) ? { x: grip.x as number, y: grip.y as number } : null
    if (point) items.push({ name: label, folder: name, source: join(dir, `${name}.png`), grip: point })
  }
  return { characters, items }
}

function registeredReferenceHeight(gamePath: string, characterDir: string | null): number | null {
  if (characterDir === null) return null
  const newImports = new Set(installedAixel(gamePath).filter(({ base, migrated }) => base === 'import' && !migrated)
    .map(({ dir }) => resolve(gamePath, dir).normalize('NFC')))
  const heights = registeredCharacterScales(gamePath)
    .filter(({ name }) => !newImports.has(resolve(gamePath, characterDir, name).normalize('NFC')))
    .map(({ name, height }) => height * (readAssetInfo(resolve(gamePath, characterDir, name)).gameScale ?? 1))
    .sort((a, b) => a - b)
  if (heights.length === 0) return null
  const first = Math.floor((heights.length - 1) / 2)
  const second = Math.floor(heights.length / 2)
  return Math.max(1, Math.round((heights[first] + heights[second]) / 2))
}

/**
 * What the game says now; `version` is filled by writeProfile. Picture paths are relative to the version folder
 * (`characters/<registered folder>.png`); writeProfile puts them under `<gameId>/v<version>/`.
 */
export function buildProfile(gamePath: string, gameId: string): { profile: Omit<WrittenProfile, 'version'>; files: Map<string, string> } {
  const settings = readSettings(gamePath)
  const make = getGameMake(productionSettings(gamePath))
  const tile = make.tileSize ?? DEFAULT_TILE_SIZE
  const palette = readPalette(gamePath, settings.palette).palette
  const refs = references(gamePath)
  const files = new Map<string, string>()
  const place = (kind: 'characters' | 'items', ref: Reference): string => {
    const file = `${kind}/${safeName(ref.folder)}.png`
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
      ...(settings.aixelPalette ? { paletteRef: { ...settings.aixelPalette } } : {}),
      style: null,
      referenceHeight: make.characterHeightRatio === undefined ? registeredReferenceHeight(gamePath, settings.characterDir) : Math.round(make.characterHeightRatio * tile),
      characters: refs.characters.map((ref) => ({ name: ref.name, file: place('characters', ref) })),
      items: refs.items.map((ref) => ({ name: ref.name, file: place('items', ref), grip: ref.grip ?? { x: 0, y: 0 } }))
    }
  }
}

const fingerprint = (profile: Omit<WrittenProfile, 'version'>, hashes: Record<string, string>): string =>
  sha256(JSON.stringify({ profile, hashes }))

/** Version folders of earlier profiles are kept this many back, so a reader holding an older JSON still finds its pictures. */
const KEEP_VERSIONS = 2

/**
 * Writes `<library>/profiles/<gameId>.json` and its reference PNGs. The version goes up only when the content or a
 * picture changed. Each version's pictures go into their own folder `<gameId>/v<version>/` first; the JSON that points
 * at them replaces the old one in one step afterwards, so the JSON on disk always names pictures that exist.
 * `name` is the game's name for aixel's lists. It is not part of the content: a new name alone rewrites the JSON at the
 * same version, and a call without one keeps the name already written.
 */
export function writeProfile(gamePath: string, gameId: string, library: string | null | undefined, name?: string): AixelProfileWrite {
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
    const kept = isRecord(previous) && typeof previous.name === 'string' ? previous.name : undefined
    const gameName = name?.trim() || kept
    if (isRecord(previous) && previous.fingerprint === print && previousVersion > 0) {
      if (gameName === kept) return { status: 'unchanged', path, version: previousVersion }
      writeJsonAtomic(path, { ...previous, name: gameName })
      return { status: 'written', path, version: previousVersion }
    }

    const version = previousVersion + 1
    const folder = join(profiles, gameId, `v${version}`)
    const fresh = join(profiles, gameId, `.v${version}.${process.pid}.${Date.now()}.tmp`)
    mkdirSync(fresh, { recursive: true })
    for (const [file, source] of files) {
      const target = join(fresh, file)
      mkdirSync(join(target, '..'), { recursive: true })
      copyFileSync(source, target)
    }
    // A v<version> folder no JSON points at yet (a write stopped before its JSON) is replaced.
    rmSync(folder, { recursive: true, force: true })
    renameSync(fresh, folder)
    const place = (file: string): string => `${gameId}/v${version}/${file}`
    writeJsonAtomic(path, {
      ...profile, ...(gameName ? { name: gameName } : {}), version, fingerprint: print, writtenAt: new Date().toISOString(),
      characters: profile.characters.map((entry) => ({ ...entry, file: place(entry.file) })),
      items: profile.items.map((entry) => ({ ...entry, file: place(entry.file) }))
    })
    pruneVersions(join(profiles, gameId), version)
    return { status: 'written', path, version }
  } catch (error) {
    return { status: 'failed', why: error instanceof Error ? error.message : String(error) }
  }
}

/** Removes version folders older than KEEP_VERSIONS back. */
function pruneVersions(root: string, version: number): void {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const match = /^v(\d+)$/.exec(entry.name)
    if (entry.isDirectory() && match && Number(match[1]) <= version - KEEP_VERSIONS) rmSync(join(root, entry.name), { recursive: true, force: true })
  }
}
