import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { AixelGameProfile, AixelProfileWrite } from '../../shared/aixelImport'
import type { GameSettings } from '../../shared/types'
import { DEFAULT_TILE_SIZE, gameReferenceHeight, type CameraView } from '../../shared/maker/kinds'
import { readAssetInfo } from '../assets/layout'
import { readPalette } from '../assets/scan'
import { sha256, writeJsonAtomic } from '../infra/jsonStore'
import { roomViewport } from '../maker/projectScreen'
import { getGameMake, productionSettings } from '../productionFiles'
import { isRecord, readSettings } from '../workbench'
import { readLibraryInfo } from './library'
import { paletteLinkProblem } from './palettes'

/** Workbench profiles include the exact camera preset as well as side/top. */
export type WrittenProfile = AixelGameProfile & { camera: CameraView }

type ProfileContent = Omit<WrittenProfile, 'version' | 'name' | 'folderName' | 'screenHeight' | 'uiExtras'>

/** At most this many characters and items go into a profile, so the folder stays small. */
const MAX_REFERENCES = 8
const safeName = (name: string): string => name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'asset'

/** `folder` is the registered folder name: two assets with the same display name still get their own picture. */
interface Reference { name: string; folder: string; source: string; player?: boolean; gameScale?: number; grip?: { x: number; y: number } }

function references(gamePath: string, settings: GameSettings): { characters: Reference[]; items: Reference[] } {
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
    if ((info.kind ?? 'character') === 'character' && existsSync(join(dir, '기준그림.png'))) {
      characters.push({ name: label, folder: name, source: join(dir, '기준그림.png'), player: info.role === 'player', gameScale: info.gameScale })
    }
    if (info.kind !== 'item' || items.length >= MAX_REFERENCES || !existsSync(join(dir, `${name}.png`))) continue
    let grip: unknown
    try { grip = (JSON.parse(readFileSync(join(dir, 'item.json'), 'utf8')) as Record<string, unknown>).grip } catch { grip = undefined }
    const point = Array.isArray(grip) && grip.length === 2 && grip.every(Number.isInteger) ? { x: grip[0] as number, y: grip[1] as number }
      : isRecord(grip) && Number.isInteger(grip.x) && Number.isInteger(grip.y) ? { x: grip.x as number, y: grip.y as number } : null
    if (point) items.push({ name: label, folder: name, source: join(dir, `${name}.png`), grip: point })
  }
  // A player can follow the first eight enemies in folder order.
  if (characters.length > MAX_REFERENCES) characters.sort((a, b) => Number(!!b.player) - Number(!!a.player))
  return { characters: characters.slice(0, MAX_REFERENCES), items }
}

/**
 * What the game says now; `version` is filled by writeProfile. Picture paths are relative to the version folder
 * (`characters/<registered folder>.png`); writeProfile puts them under `<gameId>/v<version>/`.
 */
export function buildProfile(gamePath: string, gameId: string, settings = readSettings(gamePath), smooth = false): { profile: ProfileContent; files: Map<string, string> } {
  const make = getGameMake(productionSettings(gamePath))
  const tile = make.tileSize ?? DEFAULT_TILE_SIZE
  const palette = readPalette(gamePath, settings.palette).palette
  const refs = references(gamePath, settings)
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
      ...(make.view === 'quarter' && make.floorThickness ? { floorThickness: make.floorThickness } : {}),
      palette: palette ? palette.map((color) => color.toLowerCase()) : null,
      ...(settings.aixelPalette ? { paletteRef: { ...settings.aixelPalette } } : {}),
      // The older free-text style stays null; the game's style is the saved version below.
      style: null,
      ...(settings.aixelStyle !== undefined ? { styleRef: settings.aixelStyle && { styleId: settings.aixelStyle.styleId, version: settings.aixelStyle.version } } : {}),
      // The same 사람 기준 키 the game settings show (aixel used its own 48px when this was null).
      referenceHeight: gameReferenceHeight(make, smooth),
      characters: refs.characters.map((ref) => ({
        name: ref.name, file: place('characters', ref), ...(ref.player && { player: true }),
        ...(ref.gameScale && ref.gameScale !== 1 && { gameScale: ref.gameScale })
      })),
      items: refs.items.map((ref) => ({ name: ref.name, file: place('items', ref), grip: ref.grip ?? { x: 0, y: 0 } }))
    }
  }
}

const fingerprint = (profile: ProfileContent, hashes: Record<string, string>): string =>
  sha256(JSON.stringify({ profile: { ...profile, characters: profile.characters.map(({ player: _, gameScale: _scale, ...entry }) => entry) }, hashes }))

/** Version folders of earlier profiles are kept this many back, so a reader holding an older JSON still finds its pictures. */
const KEEP_VERSIONS = 2

/**
 * Writes `<library>/profiles/<gameId>.json` and its reference PNGs. The version goes up only when the content or a
 * picture changed. Each version's pictures go into their own folder `<gameId>/v<version>/` first; the JSON that points
 * at them replaces the old one in one step afterwards, so the JSON on disk always names pictures that exist.
 * `name`, `folderName`, `screenHeight` and the characters' `player` and `gameScale` (only guide new sizes) stay out of
 * the version, since aixel lets every sent asset be sent again when it goes up: a change to one rewrites
 * the JSON at the same version. A call without a name keeps the name already written.
 */
export function writeProfile(gamePath: string, gameId: string, library: string | null | undefined, name?: string, settings?: GameSettings): AixelProfileWrite {
  const result = writeProfileFiles(gamePath, gameId, library, name, settings)
  if (!library || (result.status !== 'written' && result.status !== 'unchanged')) return result
  // The profile is written either way, so aixel shows the game and the same problem; this says it here.
  const paletteProblem = paletteLinkProblem(library, (settings ?? readSettings(gamePath)).aixelPalette)
  return paletteProblem ? { ...result, paletteProblem } : result
}

function writeProfileFiles(gamePath: string, gameId: string, library: string | null | undefined, name?: string, settings?: GameSettings): AixelProfileWrite {
  if (!library) return { status: 'no-library' }
  try {
    const info = readLibraryInfo(library)
    if ('why' in info) return { status: 'failed', why: info.why }
    const { profile, files } = buildProfile(gamePath, gameId, settings, info.app === 'aixel-paint' || info.app === 'aixel-3d')
    const hashes = Object.fromEntries([...files].map(([file, source]) => [file, sha256(readFileSync(source))]))
    const profiles = join(library, 'profiles')
    const path = join(profiles, `${gameId}.json`)
    let previous: unknown
    try { previous = JSON.parse(readFileSync(path, 'utf8')) } catch { previous = undefined }
    const previousVersion = isRecord(previous) && typeof previous.version === 'number' && Number.isSafeInteger(previous.version) ? previous.version : 0
    const print = fingerprint(profile, hashes)
    const kept = isRecord(previous) && typeof previous.name === 'string' ? previous.name : undefined
    const gameName = name?.trim() || kept
    const folderName = basename(resolve(gamePath))
    const screenHeight = roomViewport(gamePath, [0, 0])[1] || undefined
    const charactersAt = (version: number) => profile.characters.map((entry) => ({ ...entry, file: `${gameId}/v${version}/${entry.file}` }))
    if (isRecord(previous) && previous.fingerprint === print && previousVersion > 0) {
      const characters = charactersAt(previousVersion)
      if (gameName === kept && folderName === previous.folderName && screenHeight === previous.screenHeight && previous.uiExtras === true && isDeepStrictEqual(characters, previous.characters)) return { status: 'unchanged', path, version: previousVersion }
      writeJsonAtomic(path, { ...previous, name: gameName, folderName, screenHeight, uiExtras: true, characters })
      return { status: 'written', path, version: previousVersion }
    }

    // aixel must not see a lower version than before, even when the JSON that had it cannot be read.
    const version = (previousVersion || (existsSync(path) ? newestVersion(join(profiles, gameId)) : 0)) + 1
    const folder = join(profiles, gameId, `v${version}`)
    const fresh = join(profiles, gameId, `.v${version}.${process.pid}.${Date.now()}.tmp`)
    mkdirSync(fresh, { recursive: true })
    try {
      for (const [file, source] of files) {
        const target = join(fresh, file)
        mkdirSync(join(target, '..'), { recursive: true })
        copyFileSync(source, target)
      }
      // A v<version> folder no JSON points at yet (a write stopped before its JSON) is replaced.
      rmSync(folder, { recursive: true, force: true })
      renameSync(fresh, folder)
    } catch (error) {
      rmSync(fresh, { recursive: true, force: true })
      throw error
    }
    const place = (file: string): string => `${gameId}/v${version}/${file}`
    writeJsonAtomic(path, {
      ...profile, ...(gameName ? { name: gameName } : {}), folderName, uiExtras: true, ...(screenHeight ? { screenHeight } : {}), version, fingerprint: print, writtenAt: new Date().toISOString(),
      characters: charactersAt(version),
      items: profile.items.map((entry) => ({ ...entry, file: place(entry.file) }))
    })
    pruneVersions(join(profiles, gameId), version)
    return { status: 'written', path, version }
  } catch (error) {
    return { status: 'failed', why: error instanceof Error ? error.message : String(error) }
  }
}

function newestVersion(root: string): number {
  if (!existsSync(root)) return 0
  return Math.max(0, ...readdirSync(root).map((name) => Number(/^v(\d+)$/.exec(name)?.[1] ?? 0)))
}

/** Removes version folders older than KEEP_VERSIONS back. */
function pruneVersions(root: string, version: number): void {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const match = /^v(\d+)$/.exec(entry.name)
    if (entry.isDirectory() && match && Number(match[1]) <= version - KEEP_VERSIONS) rmSync(join(root, entry.name), { recursive: true, force: true })
  }
}
