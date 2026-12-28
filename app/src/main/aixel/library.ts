import { libraryLinks, readLibraryInfo } from './links'
export { readLibraryInfo } from './links'
import { readImportedEffectSets } from '../assets/aixelEffectSetStore'
import { existsSync, readdirSync, readFileSync, type Dirent } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { readDraftOwnership } from './migrationFiles'
import { wallHeightFacesLine } from '../../shared/maker/roomHeight'
import { registrationBytes, registrationJson, registrationPath, REGISTRATION_MARKER, safeRegistrationPath, withRegistrationDirectoryListing } from '../assets/registrationOutput'
import type { MigrationDraftOwnership } from '../../shared/migration'
import type {
  AixelAssetKind, AixelBase, AixelLibraryEntry, AixelLibraryView, AixelManagedLock, AixelNotices, AixelSource
} from '../../shared/aixelImport'
import { aixelBundleLabel, usesAixelRoomFormat } from '../../shared/aixelImport'
import type { GameEntry } from '../../shared/types'
import type { AixelLibraryLink, AixelFolderSummary, AixelLibraryScreen, AixelReference, AixelRolledBack } from '../../shared/aixelScreen'
import { aixelBundleExportedAt, aixelBundleKind, interruptedBundles, listedBundle, sentPerGame } from '../assets/aixelBundle'
import { effectLayers, parseEffect, readSheet, type EffectFile } from '../../shared/playAssets'
import { isAixelTileKind, tilePicture } from '../assets/aixelTileBundle'
import { parseAixelRig } from '../assets/aixelMetadata'
import { hasMotionPicture, readAssetInfo, readAssetLayout } from '../assets/layout'
import { isRecord, readSettings } from '../workbench'
import { paletteUpdate } from './palettes'
import { sha256 } from '../infra/jsonStore'
import { getGameMake, productionSettings } from '../productionFiles'
import { DEFAULT_TILE_SIZE } from '../../shared/maker/kinds'
import { aixelRoomFormatDifferences, readAixelRoomFormat, type AixelRoomFormat } from './roomFormat'

const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const edition = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}
const folders = (dir: string, entries = (path: string) => readdirSync(path, { withFileTypes: true })): string[] => {
  try {
    return entries(dir).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name)
  } catch {
    return []
  }
}

export interface LibraryBundle {
  source: AixelSource
  name: string
  kind: AixelAssetKind
  folder: string
  exportedAt: string | null
  targetProfile?: { gameId: string; version: number }
  profile: { gameId: string; version: number } | null
  files: Record<string, string>
  /** A 스킬 그림 묶음's inner effect ids (`effects/<UUID>/export.json`); empty for other kinds. */
  contains: string[]
  doorSet?: AixelLibraryEntry['doorSet']
}

/** A dedicated send supersedes the default bundle for this game only. */
export function readBundles(library: string, gameId?: string): LibraryBundle[] {
  const legacy = readFolder(library)
  if (!gameId || !safeRegistrationPath(gameId) || gameId.includes('/')) return legacy
  const latest = new Map(legacy.map(bundle => [bundle.source.assetId, bundle]))
  for (const bundle of readFolder(library, gameId)) latest.set(bundle.source.assetId, bundle)
  return [...latest.values()]
}

function readFolder(library: string, gameId?: string): LibraryBundle[] {
  const root = gameId ? join(library, 'exports-by-game', gameId) : join(library, 'exports')
  const bundles: LibraryBundle[] = []
  const paths = new Map(folders(root).map(name => [name, join(root, name)]))
  if (gameId) {
    for (const [id, backup] of interruptedBundles(library, gameId)) paths.set(id, backup.folder)
  }
  for (const [name, folder] of paths) {
    const raw = listedBundle(readJson(join(folder, 'export.json')), name, gameId)
    if (!raw) continue
    const { targetProfile } = raw
    const profile = raw.profile
    const files: Record<string, string> = {}
    for (const [path, hash] of Object.entries(raw.files)) if (typeof hash === 'string') files[path] = hash
    const exportedAt = aixelBundleExportedAt(folder, raw.exportedAt)
    const doorSet = raw.kind === 'prop' && isRecord(raw.doorSet) && uuid(raw.doorSet.assetId)
      ? { assetId: raw.doorSet.assetId, name: raw.name.split(' · ')[0].trim() } : undefined
    bundles.push({
      ...(targetProfile && { targetProfile }),
      ...(doorSet && { doorSet }),
      source: { type: 'asset-tool', libraryId: raw.libraryId, assetId: raw.assetId, exportVersion: raw.exportVersion },
      name: raw.name.trim(), kind: raw.kind, folder, exportedAt, files,
      contains: raw.kind === 'effect-set' ? Object.keys(files).flatMap((path) => /^effects\/([^/]+)\/export\.json$/.exec(path)?.[1] ?? []) : [],
      profile: isRecord(profile) && text(profile.gameId) && edition(profile.version) ? { gameId: profile.gameId, version: profile.version } : null
    })
  }
  return bundles
}

/** `art/make/<name>/aixel-managed.json`, or null when absent or not the v1 shape. */
export function readManagedLock(gamePath: string, name: string): AixelManagedLock | MigrationDraftOwnership | null {
  if (!safeRegistrationPath(name) || name.includes('/')) return null
  const raw = readJson(join(gamePath, 'art/make', name, 'aixel-managed.json'))
  if (!isRecord(raw) || raw.version !== 1 || raw.managedBy !== 'aixel' || !text(raw.libraryId) || !uuid(raw.assetId) ||
      !text(raw.name) || !text(raw.registeredDir) || !text(raw.migratedAt) || !edition(raw.exportVersion) ||
      !isRecord(raw.motions) || !isRecord(raw.gameFiles)) return readDraftOwnership(gamePath, `art/make/${name}`)
  const strings = (value: Record<string, unknown>): Record<string, string> =>
    Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  return {
    version: 1, managedBy: 'aixel', libraryId: raw.libraryId, assetId: raw.assetId, name: raw.name, registeredDir: raw.registeredDir,
    migratedAt: raw.migratedAt, exportVersion: raw.exportVersion, motions: strings(raw.motions), gameFiles: strings(raw.gameFiles),
    ...(isRecord(raw.bundleFiles) ? { bundleFiles: strings(raw.bundleFiles) } : {})
  }
}

export function readAixelRegistration(dir: string): { rig: ReturnType<typeof parseAixelRig>; assetId: string | null } | null {
  const marker = readJson(join(dir, REGISTRATION_MARKER))
  if (isRecord(marker) && marker.version === 1 && isRecord(marker.source) && marker.source.type === 'asset-tool') {
    return { rig: parseAixelRig(marker.rig), assetId: uuid(marker.source.assetId) ? marker.source.assetId : null }
  }
  return null
}

/** The imported rig summary is authoritative. A migrated asset may still be waiting for its first import. */
export function readAixelManagement(gamePath: string, dir: string): { rig: ReturnType<typeof parseAixelRig>; assetId: string | null } | null {
  const registration = readAixelRegistration(dir)
  if (registration) return registration
  const registered = resolve(dir).normalize('NFC')
  for (const name of folders(join(gamePath, 'art/make'))) {
    const lock = readManagedLock(gamePath, name)
    if (lock && 'registeredDir' in lock && resolve(gamePath, lock.registeredDir).normalize('NFC') === registered) return { rig: undefined, assetId: lock.assetId }
  }
  return null
}

/** Legacy imports can suggest a production profile. Only the user can confirm it belongs to the game. */
export function installedAixelProfileCandidate(gamePath: string): string | undefined {
  return withRegistrationDirectoryListing(gamePath, (entries) => {
    const imports = '.workbench/aixel-imports'
    const root = registrationPath(gamePath, imports)
    if (!root.stat?.isDirectory()) return
    // Set members can carry a production profile even when the imported set is shared.
    let sets: ReturnType<typeof readImportedEffectSets>
    try { sets = readImportedEffectSets(gamePath) } catch { return }
    const setEffects = new Set(sets.flatMap(set => Object.values(set.phases)))
    const ids = new Set<string>()
    for (const assetId of folders(root.path, entries)) {
      if (!uuid(assetId)) continue
      try {
        const record = registrationJson(gamePath, `${imports}/${assetId}/registered-v2.json`)
        if (!isRecord(record) || !safeRegistrationPath(record.dir) || !isRecord(record.source)) continue
        if (record.dir.startsWith('assets/effects/') && setEffects.has(basename(record.dir))) continue
        const { source } = record
        if (source.type !== 'asset-tool' || source.assetId !== assetId || !text(source.libraryId) || !edition(source.exportVersion)) continue
        const marker = registrationJson(gamePath, `${record.dir}/${REGISTRATION_MARKER}`)
        if (!isRecord(marker) || marker.version !== 1 || !isRecord(marker.source)) continue
        const profile = marker.targetProfile ?? marker.profile
        if (!isRecord(profile)) continue
        if (marker.source.type !== source.type || marker.source.assetId !== assetId || marker.source.libraryId !== source.libraryId ||
            marker.source.exportVersion !== source.exportVersion || !edition(profile.version)) continue
        const id = profile.gameId
        if (safeRegistrationPath(id) && !id.includes('/')) ids.add(id)
      } catch { /* A missing or damaged registration cannot suggest a profile. */ }
    }
    if (ids.size === 1) return [...ids][0]
  })
}

export interface InstalledAixel {
  source: AixelSource
  asset: string
  kind: AixelAssetKind
  dir: string
  importedAt: string
  displayName: string
  base: AixelBase
  /** Its original game character remains a height reference after later imports. */
  migrated?: true
  pendingHandEdit?: true
}

/** aixel assets in the game: finished imports first, then migrated assets (lock files). */
export function installedAixel(gamePath: string, makerEntries?: (path: string) => Dirent[]): InstalledAixel[] {
  const found = new Map<string, InstalledAixel>()
  const imports = join(gamePath, '.workbench/aixel-imports')
  for (const assetId of folders(imports)) {
    const record = readJson(join(imports, assetId, 'registered-v2.json'))
    if (!isRecord(record) || !text(record.dir) || !text(record.asset) || !isRecord(record.source)) continue
    const { source } = record
    if (source.type !== 'asset-tool' || !text(source.libraryId) || source.assetId !== assetId || !edition(source.exportVersion)) continue
    const kind = record.kind ?? 'character'
    if (!aixelBundleKind(2, kind)) continue
    const dir = resolve(gamePath, record.dir)
    if (!existsSync(join(dir, REGISTRATION_MARKER))) continue
    const effect = kind === 'effect' ? parseEffect(readJson(join(dir, 'effect.json'))) : null
    found.set(assetId, {
      source: { type: 'asset-tool', libraryId: source.libraryId, assetId, exportVersion: source.exportVersion },
      asset: record.asset, kind, dir: record.dir, base: 'import',
      ...(record.aixelMigration === true ? { migrated: true as const,
        ...(Array.isArray(record.aixelMigrationHandEdits) && record.aixelMigrationHandEdits.length > 0 ? { pendingHandEdit: true as const } : {}) } : {}),
      importedAt: text(record.updatedAt) ? record.updatedAt : text(record.at) ? record.at : '',
      displayName: kind === 'effect' ? effect?.ok ? effect.value.name : basename(dir) : readAssetInfo(dir).displayName ?? basename(dir)
    })
  }
  for (const set of readImportedEffectSets(gamePath)) {
    found.set(set.source.assetId, { kind: 'effect-set', source: set.source, asset: set.id, dir: 'assets/effect-sets/' + set.id,
      base: 'import', displayName: set.name, importedAt: set.importedAt })
  }
  for (const name of folders(join(gamePath, 'art/make'), makerEntries)) {
    const lock = readManagedLock(gamePath, name)
    if (!lock || !('registeredDir' in lock)) continue
    const dir = resolve(gamePath, lock.registeredDir)
    const existing = found.get(lock.assetId)
    if (existing) {
      if (existing.source.libraryId === lock.libraryId && resolve(gamePath, existing.dir).normalize('NFC') === dir.normalize('NFC')) {
        existing.migrated = true
      }
      continue
    }
    if (!existsSync(dir)) continue
    found.set(lock.assetId, {
      kind: 'character',
      source: { type: 'asset-tool', libraryId: lock.libraryId, assetId: lock.assetId, exportVersion: lock.exportVersion },
      asset: lock.registeredDir.split('/').at(-1) ?? lock.name, dir: lock.registeredDir, base: 'migrate',
      importedAt: lock.migratedAt, displayName: readAssetInfo(dir).displayName ?? lock.name
    })
  }
  return [...found.values()]
}

/** The first registered character that is not from aixel, with its base picture, for the size stage. */
function referenceCharacter(gamePath: string, installed: InstalledAixel[], profile: unknown): AixelReference | null {
  const settings = readSettings(gamePath)
  if (settings.characterDir === null) return null
  const root = resolve(gamePath, settings.characterDir)
  const aixelDirs = new Set(installed.map((entry) => resolve(gamePath, entry.dir)))
  const referenceHeight = isRecord(profile) && typeof profile.referenceHeight === 'number' ? profile.referenceHeight : null
  for (const name of folders(root).sort()) {
    const dir = join(root, name)
    if (aixelDirs.has(dir) || !existsSync(join(dir, '기준그림.png'))) continue
    const info = readAssetInfo(dir)
    if ((info.kind ?? 'character') !== 'character' || info.role === 'portrait') continue
    return { name: info.displayName ?? name, image: { path: join(dir, '기준그림.png'), ...(readAssetLayout(dir).display === 'smooth' && { smooth: true }), frameWidth: 0, frameHeight: 0, frameCount: 1 }, gameScale: info.gameScale ?? 1, referenceHeight }
  }
  return null
}

/** Registered characters with no aixel source (left column foot). */
function gameOnly(gamePath: string, installed: InstalledAixel[]): string[] {
  const settings = readSettings(gamePath)
  if (settings.characterDir === null) return []
  const root = resolve(gamePath, settings.characterDir)
  const aixelDirs = new Set(installed.map((entry) => resolve(gamePath, entry.dir)))
  return folders(root).filter((name) => !aixelDirs.has(join(root, name))).map((name) => readAssetInfo(join(root, name)).displayName ?? name)
}

function entryStatus(bundle: LibraryBundle, installed: InstalledAixel | undefined): Pick<AixelLibraryEntry, 'status' | 'blockedWhy'> {
  if (!installed) return { status: 'new', blockedWhy: null }
  if (installed.source.libraryId !== bundle.source.libraryId) {
    return { status: 'blocked', blockedWhy: '같은 에셋 ID를 다른 보관함에서 이미 들였습니다.' }
  }
  if (installed.kind !== bundle.kind) return { status: 'blocked', blockedWhy: '이미 들인 에셋과 종류가 다릅니다.' }
  const from = installed.source.exportVersion
  const to = bundle.source.exportVersion
  if (to > from) return { status: 'newer', blockedWhy: null }
  if (to === from) return { status: 'same', blockedWhy: null }
  return { status: 'older', blockedWhy: `게임에 ${aixelBundleLabel(from)}이 이미 들어 있습니다.` }
}

/** The bundle's base picture (`기준그림.png`, first frame), for the list card. */
function bundleThumbnail(bundle: LibraryBundle): AixelLibraryEntry['thumbnail'] {
  if (bundle.kind === 'effect') {
    const raw = readJson(join(bundle.folder, 'effect.json'))
    if (bundle.files['sheet.png'] && isRecord(raw) && isRecord(raw.sheet)) {
      const problems: string[] = []
      const { frameWidth, frameHeight, frameCount } = readSheet(raw.sheet, problems)
      return problems.length ? null : { path: join(bundle.folder, 'sheet.png'), ...(raw.sheet.display === 'smooth' && { smooth: true }), frameWidth, frameHeight, frameCount }
    }
    const effect = parseEffect(raw)
    return effect.ok ? effectThumbnail(bundle.folder, effect.value, (file) => !!bundle.files[file]) : null
  }
  if (bundle.kind !== 'character') {
    const name = isAixelTileKind(bundle.kind) ? tilePicture(bundle.kind) : bundle.kind + '.png'
    if (!bundle.files[name]) return null
    const meta = readJson(join(bundle.folder, bundle.kind + '.json'))
    return { ...staticThumbnail(bundle.folder, name), ...(isRecord(meta) && meta.display === 'smooth' && { smooth: true }) }
  }
  if (!bundle.files['기준그림.png']) return null
  const layout = readJson(join(bundle.folder, 'asset.json'))
  const motion = isRecord(layout) && isRecord(layout.motions) ? layout.motions['기준그림'] : undefined
  const size = (value: unknown): number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0
  return { path: join(bundle.folder, '기준그림.png'), ...(isRecord(layout) && layout.display === 'smooth' && { smooth: true }),
    frameWidth: isRecord(motion) ? size(motion.frameWidth) : 0,
    frameHeight: isRecord(motion) ? size(motion.frameHeight) : 0, frameCount: 1 }
}

const staticThumbnail = (folder: string, name: string) => ({ path: join(folder, name), frameWidth: 0, frameHeight: 0, frameCount: 1 })

function effectThumbnail(folder: string, effect: EffectFile, hasFile: (file: string) => boolean): AixelLibraryEntry['thumbnail'] {
  const sheets = effectLayers(effect).filter(layer => layer.style === 'sheet').filter(layer => hasFile(layer.sheet.file))
  const first = sheets.find(layer => layer.id === 'aixel') ?? sheets.find(layer => !layer.hidden) ?? sheets[0]
  if (!first) return null
  const { file, frameWidth, frameHeight, frameCount } = first.sheet
  return { path: join(folder, file), frameWidth, frameHeight, frameCount }
}

/** The phase whose effect stands for a 스킬 그림 묶음 in the list: the hit first. */
const SET_PICTURE_ORDER = ['hit', 'cast', 'travel', 'end'] as const

/**
 * An effect the list draws with the asset list's effect thumbnail, for an effect bundle with no sheet picture
 * (value layers) and for a 스킬 그림 묶음 (its hit effect, else the first phase it fills).
 */
function bundleEffect(bundle: LibraryBundle): AixelLibraryEntry['effect'] | null {
  let folder = bundle.folder
  if (bundle.kind === 'effect-set') {
    const set = readJson(join(bundle.folder, 'set.json'))
    const phases = isRecord(set) && isRecord(set.phases) ? set.phases : {}
    const id = SET_PICTURE_ORDER.map((phase) => phases[phase]).find((value): value is string => uuid(value) && bundle.contains.includes(value))
    if (!id) return null
    folder = join(bundle.folder, 'effects', id)
  } else if (bundle.kind !== 'effect') return null
  const effect = parseEffect(readJson(join(folder, 'effect.json')))
  if (!effect.ok) return null
  const sheets: Record<string, string> = {}
  for (const layer of effectLayers(effect.value)) {
    if (layer.style !== 'sheet' || !safeRegistrationPath(layer.sheet.file)) continue
    const path = join(folder, layer.sheet.file)
    if (existsSync(path)) sheets[layer.sheet.file] = path
  }
  return { file: effect.value, sheets }
}

const madeForGame = (bundle: LibraryBundle, gameId: string): boolean =>
  !!bundle.targetProfile || bundle.profile === null || bundle.profile.gameId === gameId

/** The backgrounds sent from aixel that a room of this game can place. */
export const readBackgrounds = (game: Pick<GameEntry, 'id' | 'aixelLibrary' | 'aixelExtraLibraries'>): LibraryBundle[] => readSent(game, 'background')
/** The UI sets sent from aixel that the game screen can use. */
export const readUiInterfaces = (game: Pick<GameEntry, 'id' | 'aixelLibrary' | 'aixelExtraLibraries'>): LibraryBundle[] => readSent(game, 'ui')

// These two pickers address an export by asset ID alone. Never guess between two senders.
function directConflicts(bundles: LibraryBundle[]): Set<string> {
  const seen = new Set<string>()
  const conflicts = new Set<string>()
  for (const { kind, source } of bundles) {
    if (kind !== 'background' && kind !== 'ui') continue
    if (seen.has(source.assetId)) conflicts.add(source.assetId)
    seen.add(source.assetId)
  }
  return conflicts
}

function readSent(game: Pick<GameEntry, 'id' | 'aixelLibrary' | 'aixelExtraLibraries'>, kind: 'background' | 'ui'): LibraryBundle[] {
  const sent = linkedBundles(libraryLinks(game), game.id).flat()
    .filter(bundle => madeForGame(bundle, game.id))
  const conflicts = directConflicts(sent)
  return sent.filter(bundle => bundle.kind === kind && !conflicts.has(bundle.source.assetId))
}

/** Each link's bundles. A library linked alone lists all it holds; beside others, only those that carry its own ID. */
function linkedBundles(links: AixelLibraryLink[], gameId?: string): LibraryBundle[][] {
  return links.map(link => link.why ? [] : readBundles(link.path, gameId)
    .filter(bundle => links.length === 1 || bundle.source.libraryId === link.libraryId))
}

export interface LibraryReadOptions {
  /** This game's profile ID in the library. */
  gameId: string
  gameLabels?: ReadonlyMap<string, string>
  readAt?: Date
  recovered?: Extract<AixelLibraryView, { state: 'ready' }>['recovered']
  rolledBack?: AixelRolledBack[]
  /** The formats of the game's rooms, read only when a wall set differs from the make settings. */
  roomFormats?: () => AixelRoomFormat[]
}

function gameRoomFormat(game: string): AixelRoomFormat | null {
  try {
    const { tileSize = DEFAULT_TILE_SIZE, view } = getGameMake(productionSettings(game))
    return { tileSize, view }
  } catch { return null }
}

/** A wall set's 「높이 옆면 가능 · 한 단 Npx / 못 씀」, read from its `wall.json` when it matches the bundle's hash. */
function bundleHeightFaces(bundle: LibraryBundle): string | undefined {
  if (bundle.kind !== 'wall' || !bundle.files['wall.json']) return
  try {
    const bytes = registrationBytes(bundle.folder, 'wall.json')
    if (!bytes || sha256(bytes) !== bundle.files['wall.json']) return
    return wallHeightFacesLine(JSON.parse(bytes.toString('utf8'))) ?? undefined
  } catch { /* Full validation when planning the import reports bad bundle files. */ }
}

function bundleFormat(bundle: LibraryBundle, current: AixelRoomFormat | null): { warning: string; format: AixelRoomFormat } | undefined {
  if (!current || !usesAixelRoomFormat(bundle.kind)) return
  const path = bundle.kind + '.json'
  if (!bundle.files[path]) return
  try {
    const bytes = registrationBytes(bundle.folder, path)
    if (!bytes || sha256(bytes) !== bundle.files[path]) return
    const format = readAixelRoomFormat(bundle.kind, JSON.parse(bytes.toString('utf8')))
    if (!format) return
    const differences = aixelRoomFormatDifferences(format, current, '게임')
    if (differences.length) return { format, warning: `이 게임의 지금 제작 설정과 다릅니다 · ${differences.join(' · ')}. 새 방에 쓰려면 aixel에서 다시 만드세요.` }
  } catch { /* Full validation when planning the import reports bad bundle files. */ }
}

export function readLibraryView(game: Pick<GameEntry, 'path' | 'aixelLibrary' | 'aixelExtraLibraries'>, options: LibraryReadOptions,
  selected?: string, focus?: string): AixelLibraryScreen {
  const links = libraryLinks(game)
  if (!links.length) return { state: 'no-library' }
  const installed = installedAixel(game.path)
  const byId = new Map(installed.map(entry => [entry.source.assetId, entry]))
  const lists = linkedBundles(links, options.gameId)
  const owner = focus && byId.get(focus)?.source.libraryId
  const updates = lists.map(list => list.filter(bundle => {
    if (!madeForGame(bundle, options.gameId) || bundle.kind === 'background' || bundle.kind === 'ui') return false
    const { status } = entryStatus(bundle, byId.get(bundle.source.assetId))
    return status === 'new' || status === 'newer'
  }).length)
  const active = links.find(link => link.path === selected) ?? links.find(link => owner && link.libraryId === owner)
    ?? links.find((_, i) => focus && lists[i].some(bundle => bundle.source.assetId === focus))
    ?? links.find((link, i) => !link.why && updates[i] > 0) ?? links.find(link => !link.why) ?? links[0]
  const library = active.path
  const tabs = links.length < 2 ? {} : { links: links.map((link, i) => ({
    ...link, updates: updates[i]
  })) }
  if (!active.libraryId) return { state: 'unreadable', library, why: active.why!, ...tabs }
  const bundles = lists[links.indexOf(active)]
  // A background is not installed: a room copies its picture (readBackgrounds). The game screen copies a UI set (screenLook.ts).
  const sent = bundles.filter(bundle => madeForGame(bundle, options.gameId))
  const conflicts = directConflicts(lists.flat().filter(bundle => madeForGame(bundle, options.gameId)))
  const mine = sent.filter(bundle => bundle.kind !== 'background' && bundle.kind !== 'ui')
  const sets = new Map(mine.flatMap((set) => set.contains.map((id) => [id, { assetId: set.source.assetId, name: set.name }] as const)))
  const currentFormat = gameRoomFormat(game.path)
  let roomFormats: AixelRoomFormat[] | undefined
  const fitsRoom = (format: AixelRoomFormat) => (roomFormats ??= options.roomFormats?.() ?? [])
    .some((room) => !aixelRoomFormatDifferences(format, room, '방').length)
  const entries = mine.map((bundle): AixelLibraryEntry => {
    const found = byId.get(bundle.source.assetId)
    const partOf = bundle.kind === 'effect' ? sets.get(bundle.source.assetId) : undefined
    const thumbnail = bundleThumbnail(bundle)
    const effect = thumbnail ? null : bundleEffect(bundle)
    const differs = bundleFormat(bundle, currentFormat)
    const formatWarning = differs?.warning
    const heightFaces = bundleHeightFaces(bundle)
    return {
      source: bundle.source, name: bundle.name, kind: bundle.kind, bundle: bundle.folder, exportedAt: bundle.exportedAt,
      thumbnail, ...(effect && { effect }), ...entryStatus(bundle, found), profile: bundle.targetProfile ?? bundle.profile, rooms: { rooms: 0, placements: 0 },
      ...(partOf && { partOf }), ...(bundle.doorSet && { doorSet: bundle.doorSet }), ...(formatWarning && { formatWarning }),
      ...(heightFaces && { heightFaces }),
      ...(differs && bundle.kind === 'wall' && fitsRoom(differs.format) && { fitsRoom: true }),
      installed: found && (links.length === 1 || found.source.libraryId === bundle.source.libraryId) ? { asset: found.asset, dir: found.dir, exportVersion: found.source.exportVersion, importedAt: found.importedAt, displayName: found.displayName, base: found.base,
        ...(found.pendingHandEdit ? { pendingHandEdit: true } : {}) } : null
    }
  })
  const order: Record<AixelLibraryEntry['status'], number> = { newer: 0, new: 1, same: 2, older: 3, blocked: 4 }
  entries.sort((a, b) => order[a.status] - order[b.status] || (b.exportedAt ?? '').localeCompare(a.exportedAt ?? ''))
  const profile = readJson(join(library, 'profiles', `${options.gameId}.json`))
  const names = gameOnly(game.path, installed)
  return {
    state: 'ready', library, ...tabs, libraryName: active.name ?? active.label, ...(active.app && { app: active.app }), libraryId: active.libraryId, readAt: (options.readAt ?? new Date()).toISOString(),
    profile: isRecord(profile) && edition(profile.version) ? { gameId: options.gameId, version: profile.version, summary: profileSummary(profile) } : null,
    direct: sent.flatMap(({ kind, name, source }) => kind === 'background' || kind === 'ui' ? [{ kind, name, source, ...(conflicts.has(source.assetId) && { conflict: true as const }) }] : []),
    entries, otherProfiles: bundles.filter((bundle) => !madeForGame(bundle, options.gameId)).map((bundle) => ({
      assetId: bundle.source.assetId, name: bundle.name, kind: bundle.kind,
      profile: options.gameLabels?.get(bundle.profile?.gameId ?? '') ?? profileName(library, bundle.profile?.gameId ?? ''),
      ...(sentPerGame(bundle.kind) && bundle.kind !== 'effect' && bundle.kind !== 'effect-set' && !bundle.doorSet && { sendable: true as const })
    })), gameOnly: { count: names.length, names }, recovered: options.recovered ?? [],
    rolledBack: options.rolledBack ?? [], reference: referenceCharacter(game.path, installed, profile)
  }
}

/** A library copy may no longer contain the original game profile. */
function profileName(library: string, gameId: string): string {
  const profile = readJson(join(library, 'profiles', `${gameId}.json`))
  return isRecord(profile) && text(profile.name) ? profile.name : '이름 없는 게임'
}

const CAMERA_LABEL: Record<string, string> = { side: '옆 시점', 'top-down': '위 시점', quarter: '쿼터뷰', top: '위 시점' }

/** 「쿼터뷰 · 16px」 for the header line. */
export function profileSummary(profile: Record<string, unknown>): string {
  const view = typeof profile.camera === 'string' ? profile.camera : typeof profile.view === 'string' ? profile.view : null
  const tile = isRecord(profile.tileSize) && typeof profile.tileSize.width === 'number' ? `${profile.tileSize.width}px` : null
  return [view ? CAMERA_LABEL[view] ?? view : null, tile].filter((part): part is string => part !== null).join(' · ')
}

/** The game's 모형 motions that `folder` brings as drawn pictures, matched by motion ID. */
function arrivedPictures(gamePath: string, current: InstalledAixel, folder: string): string[] {
  const motionsOf = (value: unknown) => isRecord(value) && isRecord(value.motions) ? value.motions : {}
  const here = Object.entries(motionsOf(readJson(join(gamePath, current.dir, 'asset.json'))))
    .filter(([, motion]) => isRecord(motion) && motion.pictureSource === 'model')
  if (!here.length) return []
  const record = readJson(join(gamePath, '.workbench/aixel-imports', current.source.assetId, 'registered-v2.json'))
  const ids = isRecord(record) && isRecord(record.aixelMotions) ? record.aixelMotions : {}
  const sent = motionsOf(readJson(join(folder, 'asset.json')))
  const drawn = new Set(Object.entries(motionsOf(readJson(join(folder, 'export.json')))).flatMap(([name, motion]) => {
    const picture = sent[name]
    return isRecord(motion) && isRecord(picture) && picture.pictureSource === undefined ? [motion.motionId] : []
  }))
  return [...new Set(here.flatMap(([name, motion]) => {
    const ref = ids[name]
    return isRecord(ref) && drawn.has(ref.motionId) ? [isRecord(motion) && text(motion.of) ? motion.of : name] : []
  }))]
}

/** Installed aixel assets whose library has a higher export. */
export function readNotices(game: Pick<GameEntry, 'id' | 'path' | 'aixelLibrary' | 'aixelExtraLibraries'>, recovered: RecoveredImport[] = []): AixelNotices {
  const links = libraryLinks(game)
  const library = links.find(link => !link.why)?.path
  if (!library) {
    return { library: null, newVersions: [], ...(recovered.length ? describeRecovery(game, recovered) : {}) }
  }
  const bundles = linkedBundles(links, game.id).flat()
  const installed = new Map(installedAixel(game.path).map((entry) => [entry.source.assetId, entry]))
  let fresh = 0
  const newVersions = bundles.flatMap((bundle) => {
    if (bundle.kind === 'background' || bundle.kind === 'ui' || !madeForGame(bundle, game.id)) return []
    const current = installed.get(bundle.source.assetId)
    const { status } = entryStatus(bundle, current)
    if (status === 'new') fresh++
    if (status !== 'newer' || !current) return []
    const pictures = bundle.kind === 'character' ? arrivedPictures(game.path, current, bundle.folder) : []
    return [{
      ...(game.aixelExtraLibraries?.length && { libraryLabel: links.find(link => link.libraryId === bundle.source.libraryId)?.label }),
      asset: current.asset, dir: current.dir, displayName: current.displayName, assetId: current.source.assetId,
      installedVersion: current.source.exportVersion, latestVersion: bundle.source.exportVersion, exportedAt: bundle.exportedAt,
      ...(pictures.length && { pictures })
    }]
  })
  const palette = paletteUpdate(game, readSettings(game.path))
  return { library, fresh, newVersions, ...(palette ? { palette } : {}), ...(recovered.length ? describeRecovery(game, recovered, installed, bundles) : {}) }
}

/** Base picture and motions of a bundle or registered folder, from its `asset.json`. */
export function folderSummary(folder: string): AixelFolderSummary {
  const raw = readJson(join(folder, 'asset.json'))
  if (isRecord(raw) && (raw.kind === 'item' || raw.kind === 'prop' || isAixelTileKind(raw.kind))) {
    const name = isAixelTileKind(raw.kind) ? tilePicture(raw.kind) : basename(folder) + '.png'
    return { base: existsSync(join(folder, name)) ? staticThumbnail(folder, name) : null, motions: [],
      colors: isRecord(raw.palette) && Array.isArray(raw.palette.colors) ? raw.palette.colors.length : 0 }
  }
  const effect = parseEffect(readJson(join(folder, 'effect.json')))
  if (effect.ok) return { base: effectThumbnail(folder, effect.value, (file) => existsSync(join(folder, file))), motions: [], colors: 0 }
  const motions = isRecord(raw) && isRecord(raw.motions) ? Object.entries(raw.motions).flatMap(([name, motion]) =>
    isRecord(motion) && typeof motion.frameCount === 'number' ? [{ name, frames: motion.frameCount, motion }] : []) : []
  const base = motions.find((m) => m.name === '기준그림')?.motion
  const palette = isRecord(raw) && isRecord(raw.palette) && Array.isArray(raw.palette.colors) ? raw.palette.colors.length : 0
  const picture = join(folder, '기준그림.png')
  return {
    base: existsSync(picture) ? { path: picture, frameWidth: typeof base?.frameWidth === 'number' ? base.frameWidth : 0,
      frameHeight: typeof base?.frameHeight === 'number' ? base.frameHeight : 0, frameCount: 1 } : null,
    motions: motions.map(({ name, frames, motion }) => {
      const path = join(folder, name + '.png')
      const { frameWidth, frameHeight, of } = motion
      if (name === '기준그림' || !hasMotionPicture(folder, name) ||
          typeof frameWidth !== 'number' || typeof frameHeight !== 'number') return { name, frames }
      return { name, frames, ...(typeof of === 'string' ? { of } : {}), sheet: { path, frameWidth, frameHeight, frameCount: frames } }
    }), colors: palette
  }
}

export type RecoveredImport = { assetId: string; state: 'complete' | 'restored' }

/** Recovery results in the screen's words: finished imports with their new version, rolled-back ones with what stayed. */
export function describeRecovery(game: Pick<GameEntry, 'path' | 'aixelLibrary' | 'aixelExtraLibraries'> & Partial<Pick<GameEntry, 'id'>>, found: RecoveredImport[],
  installed = new Map(installedAixel(game.path).map((entry) => [entry.source.assetId, entry])),
  bundles = linkedBundles(libraryLinks(game), game.id).flat()): Pick<LibraryReadOptions, 'recovered' | 'rolledBack'> {
  const name = (assetId: string): string => installed.get(assetId)?.displayName ?? bundles.find((bundle) => bundle.source.assetId === assetId)?.name ?? assetId
  return {
    recovered: found.filter((entry) => entry.state === 'complete').map((entry) => ({
      assetId: entry.assetId, displayName: name(entry.assetId), exportVersion: installed.get(entry.assetId)?.source.exportVersion ?? 0
    })),
    rolledBack: found.filter((entry) => entry.state === 'restored').map((entry) => ({
      assetId: entry.assetId, displayName: name(entry.assetId), exportVersion: installed.get(entry.assetId)?.source.exportVersion ?? null
    }))
  }
}
