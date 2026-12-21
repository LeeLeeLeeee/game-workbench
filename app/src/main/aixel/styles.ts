// 게임 설정 › 게임 화풍 (W79 plan 1절 「게임의 기본 화풍」). aixel owns `<library>/styles/` (aixel src/core/styles.ts);
// the game names one saved version in its settings and its profile (`styleRef`), and aixel's new-asset screen starts
// from that version. Assets already made keep the style copy they were made with, so a newer version is only announced.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, rmdirSync, statSync } from 'node:fs'
import { mkdir, readdir } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { AixelStyleChoices, AixelStyleChosen, AixelStyleItem } from '../../shared/aixelImport'
import type { AixelStyleRef, GameEntry, GameSettings } from '../../shared/types'
import { writeJsonAtomic } from '../infra/jsonStore'
import { isRecord } from '../workbench'

/** aixel's style ID rule (src/core/styleRef.ts parseStyleId). */
export const validStyleId = (id: string): boolean => /^[\p{L}\p{N}][\p{L}\p{N}-]{0,79}$/u.test(id)
const HASH = /^[0-9a-f]{64}$/

type StyleOutline = { mode: 'keep' | 'none' } | { mode: 'one-color'; color: string }

/** One version of a style, as far as the game settings read it. */
interface StyleVersion {
  styleId: string
  name: string
  version: number
  description: string
  pixelization: { outline: StyleOutline; dithering: unknown; edgeMidtones: unknown }
  /** Representative pictures in order, as content hashes of `styles/<styleId>/images/<hash>.png`. */
  images: string[]
  paletteRef: { paletteId: string; version: number } | null
}

const stylesDir = (library: string): string => join(library, 'styles')
const imagePath = (library: string, styleId: string, hash: string): string => join(stylesDir(library), styleId, 'images', `${hash}.png`)
/** aixel's record of a game style the profile does not name yet (automatic writing off), so its delete check sees it. */
const pendingPath = (library: string, gameId: string): string => join(stylesDir(library), 'game-defaults', `${gameId}.json`)

const pictureHash = (image: unknown): string[] =>
  isRecord(image) && typeof image.hash === 'string' && HASH.test(image.hash) && image.ext === 'png' ? [image.hash] : []

/** aixel's STYLE_IMAGE_LIMIT (src/shared/styles.ts). */
const STYLE_IMAGE_LIMIT = 6
const oneOf = (value: unknown, options: readonly string[]): boolean => typeof value === 'string' && options.includes(value)
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const validPaletteId = (id: unknown): id is string => nonempty(id) && !id.startsWith('.') && !/[/\\\0]/.test(id)
const positive = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 1

/** Same compatibility rule as aixel's parseStyleFields (src/core/styleValues.ts). */
function parseOutline(value: unknown, drawing: unknown): StyleOutline | null {
  if (value === undefined) {
    const legacy = isRecord(drawing) ? drawing.outline : undefined
    if (!isRecord(legacy) || legacy.mode !== 'one-color') return { mode: 'keep' }
    value = legacy
  }
  if (!isRecord(value)) return null
  const { mode, color } = value
  if (mode === 'keep' || mode === 'none') return { mode }
  return mode === 'one-color' && typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)
    ? { mode, color: color.toLowerCase() } : null
}

/** The values aixel requires before it reads a style (src/core/styleValues.ts parseStyleFields). */
function validValues(raw: Record<string, unknown>): boolean {
  const { name, description, pixelization, representativeImages, paletteRef } = raw
  if (typeof name !== 'string' || !name.trim() || typeof description !== 'string' || !isRecord(pixelization)) return false
  if (!oneOf(pixelization.dithering, ['off', 'shadow-edge', 'on']) || typeof pixelization.edgeMidtones !== 'boolean') return false
  if (paletteRef !== null && paletteRef !== undefined && !(isRecord(paletteRef) && validPaletteId(paletteRef.paletteId) && positive(paletteRef.version))) return false
  return Array.isArray(representativeImages) && representativeImages.length <= STYLE_IMAGE_LIMIT
    && representativeImages.every((image) => pictureHash(image).length === 1 && isRecord(image) && nonempty(image.name) && positive(image.width) && positive(image.height))
}

function parseVersion(raw: unknown, styleId: string): StyleVersion {
  const bad = new Error('화풍 형식을 읽을 수 없습니다.')
  if (!isRecord(raw) || raw.schemaVersion !== 1 || raw.styleId !== styleId || !positive(raw.version) || !nonempty(raw.updatedAt) || !validValues(raw)) throw bad
  const { name, version, description, drawing, pixelization, representativeImages, paletteRef } = raw as Record<string, unknown> & { name: string; version: number; description: string }
  const pixel = pixelization as Record<string, unknown>
  const outline = parseOutline(pixel.outline, drawing)
  if (!outline) throw bad
  const palette = isRecord(paletteRef) ? { paletteId: paletteRef.paletteId as string, version: paletteRef.version as number } : null
  return {
    styleId, name: name.trim(), version, description,
    pixelization: { outline, dithering: pixel.dithering, edgeMidtones: pixel.edgeMidtones },
    images: (representativeImages as unknown[]).flatMap(pictureHash), paletteRef: palette
  }
}

/** The name an unreadable style file still carries, for the 「읽기 실패」 list. */
function unreadableName(library: string, styleId: string): string {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(stylesDir(library), `${styleId}.json`), 'utf8'))
    if (isRecord(raw) && typeof raw.name === 'string' && raw.name.trim()) return raw.name.trim()
  } catch { /* no name */ }
  return '이름을 읽을 수 없는 화풍'
}

/** `<library>/styles/<styleId>.json`, the current version; throws when it is not a style aixel wrote. */
function readCurrent(library: string, styleId: string): StyleVersion {
  if (!validStyleId(styleId)) throw new Error('화풍 ID가 올바르지 않습니다.')
  return parseVersion(JSON.parse(readFileSync(join(stylesDir(library), `${styleId}.json`), 'utf8')), styleId)
}

/** `<library>/styles/<styleId>/v<version>.json`; null when that version cannot be read. */
function readVersion(library: string, styleId: string, version: number): StyleVersion | null {
  if (!validStyleId(styleId) || !Number.isSafeInteger(version) || version < 1) return null
  try {
    const found = parseVersion(JSON.parse(readFileSync(join(stylesDir(library), styleId, `v${version}.json`), 'utf8')), styleId)
    return found.version === version ? found : null
  } catch {
    return null
  }
}

/** Test drawings (`styles/<styleId>/tests.json`, the last 20), newest first: the saved version they used (null: unsaved values). */
function readTests(library: string, styleId: string): { version: number | null; hash: string }[] {
  let raw: unknown
  try { raw = JSON.parse(readFileSync(join(stylesDir(library), styleId, 'tests.json'), 'utf8')) } catch { return [] }
  const records = isRecord(raw) && raw.schemaVersion === 1 && Array.isArray(raw.records) ? raw.records : []
  const tests = records.flatMap((entry) => {
    if (!isRecord(entry)) return []
    const version = Number.isSafeInteger(entry.version) ? entry.version as number : null
    return pictureHash(entry.image).map((hash) => ({ version, hash, at: typeof entry.createdAt === 'string' ? entry.createdAt : '' }))
  })
  return tests.sort((a, b) => b.at.localeCompare(a.at)).map(({ version, hash }) => ({ version, hash }))
}

/**
 * Every readable style of the library, by name; the unreadable ones by the name they carry. A library without a styles
 * folder has none; any other folder error is `failed`, not an empty list.
 */
function listStyles(library: string): { styles: AixelStyleItem[]; unreadable: string[]; failed?: string } {
  let names: string[] = []
  try {
    names = readdirSync(stylesDir(library), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && !entry.name.startsWith('.')).map((entry) => entry.name.slice(0, -5))
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { styles: [], unreadable: [] }
    return { styles: [], unreadable: [], failed: error instanceof Error ? error.message : String(error) }
  }
  const styles: AixelStyleItem[] = []
  const unreadable: string[] = []
  for (const id of names) {
    try {
      const style = readCurrent(library, id)
      styles.push({ styleId: id, name: style.name, version: style.version, tests: readTests(library, id).filter((test) => test.version === style.version).length })
    } catch {
      unreadable.push(unreadableName(library, id))
    }
  }
  return { styles: styles.sort((a, b) => a.name.localeCompare(b.name, 'ko')), unreadable: unreadable.sort((a, b) => a.localeCompare(b, 'ko')) }
}

/** Values that differ between two versions: pixelization, description, pictures and palette. */
function changedValues(before: StyleVersion, after: StyleVersion): number {
  let changed = 0
  if (JSON.stringify(before.pixelization.outline) !== JSON.stringify(after.pixelization.outline)) changed++
  if (before.pixelization.dithering !== after.pixelization.dithering) changed++
  if (before.pixelization.edgeMidtones !== after.pixelization.edgeMidtones) changed++
  if (before.description !== after.description) changed++
  if (before.images.join('\n') !== after.images.join('\n')) changed++
  if (JSON.stringify(before.paletteRef) !== JSON.stringify(after.paletteRef)) changed++
  return changed
}

/** The recommended palette's name at exactly the version the style names (aixel keeps every version); null when gone. */
function paletteName(library: string, ref: { paletteId: string; version: number }): string | null {
  if (!validPaletteId(ref.paletteId)) return null
  try {
    const raw: unknown = JSON.parse(readFileSync(join(library, 'palettes', ref.paletteId, `v${ref.version}.json`), 'utf8'))
    return isRecord(raw) && raw.paletteId === ref.paletteId && raw.version === ref.version && typeof raw.name === 'string' ? raw.name : null
  } catch {
    return null
  }
}

function availableStyleVersion(library: string, ref: AixelStyleRef, latest: StyleVersion | null): StyleVersion | null {
  return latest && ref.version <= latest.version ? readVersion(library, ref.styleId, ref.version) : null
}

/** Validate the exact game setting while holding the library's style lock. */
export function requireStyleVersion(library: string, ref: AixelStyleRef, isCopy = false): void {
  let latest: StyleVersion | null
  try { latest = readCurrent(library, ref.styleId) } catch { latest = null }
  if (!availableStyleVersion(library, ref, latest)) {
    const fix = isCopy ? '「화풍 없이 이전」을 선택하거나 해당 판이 있는 라이브러리로 바꿔 다시 조사하세요.'
      : '게임 설정에서 사용할 화풍을 다시 고르세요.'
    throw new Error(`화풍 「${ref.name}」 ${ref.version}판을 읽을 수 없습니다. ${fix}`)
  }
}

function chosenState(library: string, ref: AixelStyleRef, settings: GameSettings): AixelStyleChosen {
  let latest: StyleVersion | null = null
  try { latest = readCurrent(library, ref.styleId) } catch { latest = null }
  // aixel reads a saved version only through a readable current file that has reached it (src/core/styles.ts readStyle).
  const saved = availableStyleVersion(library, ref, latest)
  const test = saved ? readTests(library, ref.styleId).find((entry) => entry.version === ref.version) : undefined
  const palette = saved?.paletteRef ?? null
  return {
    styleId: ref.styleId, name: saved?.name ?? ref.name, version: ref.version, latest: latest?.version ?? null, found: saved !== null,
    changedValues: saved && latest && latest.version !== saved.version ? changedValues(saved, latest) : 0,
    test: test ? imagePath(library, ref.styleId, test.hash) : null,
    examples: saved ? saved.images.map((hash) => imagePath(library, ref.styleId, hash)) : [],
    palette: palette ? { name: paletteName(library, palette), same: settings.aixelPalette?.paletteId === palette.paletteId } : null
  }
}

/** A profile's styleRef: undefined when the profile or the field is absent. */
export type AixelStyleRefInProfile = { styleId: string; version: number } | null | undefined

const sameRef = (settings: GameSettings, written: AixelStyleRefInProfile): boolean => {
  const ref = settings.aixelStyle
  if (ref === undefined) return true
  if (ref === null || !written) return ref === null && written === null
  return written.styleId === ref.styleId && written.version === ref.version
}

/** `why`: the linked library cannot be read. `written`: the styleRef the library's game profile holds now. */
export function styleChoices(game: Pick<GameEntry, 'aixelLibrary'>, settings: GameSettings, written: AixelStyleRefInProfile, why?: string): AixelStyleChoices {
  const library = game.aixelLibrary ?? null
  const ref = settings.aixelStyle ?? null
  if (!library || why !== undefined) return { library: null, ...(why === undefined ? {} : { why }), styles: [], unreadable: [], chosen: null, unwritten: false }
  return { library, ...listStyles(library), chosen: ref ? chosenState(library, ref, settings) : null, unwritten: !sameRef(settings, written) }
}

/** The exact saved version to record, read from the library: its current version, whose archive must exist. */
export function styleToUse(library: string, styleId: string): AixelStyleRef | { message: string } {
  try {
    const style = readCurrent(library, styleId)
    if (!readVersion(library, styleId, style.version)) return { message: `화풍 ${style.name}의 ${style.version}판 보관본 없음 · aixel에서 다시 저장하세요.` }
    return { styleId, version: style.version, name: style.name }
  } catch (error) {
    return { message: error instanceof Error && 'code' in error && error.code === 'ENOENT' ? '고른 화풍이 aixel에 없음 · 목록을 다시 읽었습니다.' : '고른 화풍을 읽을 수 없음 · 목록을 다시 읽었습니다.' }
  }
}

/** The styleRef the library's profile of this game holds: undefined when there is no profile or no field. */
export function writtenStyleRef(library: string, gameId: string): AixelStyleRefInProfile {
  try {
    const profile: unknown = JSON.parse(readFileSync(join(library, 'profiles', `${gameId}.json`), 'utf8'))
    if (!isRecord(profile) || !('styleRef' in profile)) return undefined
    const ref = profile.styleRef
    if (ref === null) return null
    return isRecord(ref) && typeof ref.styleId === 'string' && Number.isSafeInteger(ref.version) ? { styleId: ref.styleId, version: ref.version as number } : undefined
  } catch {
    return undefined
  }
}

export const hasPendingStyle = (library: string, gameId: string): boolean => existsSync(pendingPath(library, gameId))

/** Whether syncPendingStyle has anything to do: a chosen style, or a record left from before. */
export const pendingStyleWork = (library: string, gameId: string, settings: GameSettings): boolean =>
  !!settings.aixelStyle || hasPendingStyle(library, gameId)

/** Records the style this game is about to name, before its settings change. Call under withStyleLock. */
export function writePendingStyle(library: string, gameId: string, gamePath: string, ref: AixelStyleRef, gameName?: string): void {
  const file = pendingPath(library, gameId)
  mkdirSync(join(file, '..'), { recursive: true })
  writeJsonAtomic(file, {
    schemaVersion: 1, gameId, styleRef: { styleId: ref.styleId, version: ref.version },
    ...(gameName?.trim() ? { name: gameName.trim() } : {}), folderName: basename(resolve(gamePath))
  })
}

/** Removes this game's pending record. Call under withStyleLock. */
export function dropPendingStyle(library: string, gameId: string): void {
  rmSync(pendingPath(library, gameId), { force: true })
}

/**
 * Keeps aixel's 「반영 전 게임 화풍」 record in step: present while the settings name a style the profile does not
 * (so the style cannot be deleted in aixel meanwhile), removed once the profile names it or the choice is cleared.
 * Call under withStyleLock.
 */
export function syncPendingStyle(library: string, gameId: string, gamePath: string, settings: GameSettings, gameName?: string): void {
  const ref = settings.aixelStyle
  if (!ref || sameRef(settings, writtenStyleRef(library, gameId))) {
    dropPendingStyle(library, gameId)
    return
  }
  writePendingStyle(library, gameId, gamePath, ref, gameName)
}

const STALE_MS = 30_000
const WAIT_MS = 60_000

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
  }
}

function lockErrorCode(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined
}

function removeEmpty(path: string): void {
  try { rmdirSync(path) }
  catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(lockErrorCode(error) ?? '')) throw error
  }
}

async function clearStaleLock(lock: string): Promise<void> {
  try {
    const owners = await readdir(lock)
    if (!owners.length && Date.now() - statSync(lock).mtimeMs < STALE_MS) return
    for (const name of owners) {
      const match = /^(\d+)-[\da-f-]{36}$/.exec(name)
      if (match && !alive(Number(match[1]))) removeEmpty(join(lock, name))
    }
    removeEmpty(lock)
  } catch (error) {
    if (lockErrorCode(error) !== 'ENOENT') throw error
  }
}

async function acquireStyleLock(lock: string, owner: string, token: string): Promise<boolean> {
  try { await mkdir(lock) }
  catch (error) {
    if (lockErrorCode(error) !== 'EEXIST') throw error
    await clearStaleLock(lock)
    return false
  }
  try {
    await mkdir(token)
    const entries = await readdir(lock)
    if (entries.length === 1 && entries[0] === owner) return true
  } catch (error) {
    if (lockErrorCode(error) === 'ENOENT') return false
    removeEmpty(token)
    removeEmpty(lock)
    throw error
  }
  removeEmpty(token)
  removeEmpty(lock)
  return false
}

/**
 * The library's style lock, shared with aixel (`styles/.lock`, aixel src/core/stageLock.ts): a folder holding one
 * `<pid>-<uuid>` owner folder. aixel checks the styles in use and deletes under it, so a game style is checked and
 * recorded under it too.
 */
export async function withStyleLock<T>(library: string, work: () => T): Promise<T> {
  const lock = join(stylesDir(library), '.lock')
  await mkdir(stylesDir(library), { recursive: true })
  const owner = `${process.pid}-${randomUUID()}`
  const token = join(lock, owner)
  const deadline = Date.now() + WAIT_MS
  while (!await acquireStyleLock(lock, owner, token)) {
    if (Date.now() >= deadline) throw new Error('aixel 화풍 저장이 끝나지 않았습니다. 잠시 뒤 다시 시도해 주세요.')
    await sleep(25)
  }
  try {
    return work()
  } finally {
    removeEmpty(token)
    removeEmpty(lock)
  }
}
