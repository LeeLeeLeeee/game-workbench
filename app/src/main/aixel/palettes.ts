// 게임 설정 › 게임 팔레트 › aixel 팔레트 (aixel docs/contracts/palettes.md 6절). aixel owns `<library>/palettes/`;
// the game keeps a .gpl copy of one version, so its checks, effect bakes and maker defaults read a plain file as before.
import { mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { paletteRefProblem, type AixelPaletteChoices, type AixelPaletteItem, type AixelPaletteUpdate } from '../../shared/aixelImport'
import type { AixelPaletteRef, GameEntry, GameSettings } from '../../shared/types'
import { parseGpl } from '../assets/checks'
import { within } from '../infra/pathGuard'
import { saveRegistrationSettings } from '../assets/registrationTransaction'
import { isRecord } from '../workbench'

/** The game's checks take at most this many colours (setCriteria, palette.ts MAX_COLORS). */
const MAX_GAME_COLORS = 64

const HEX = /^#[0-9a-f]{6}$/

const validId = (id: string): boolean => id !== '' && !id.startsWith('.') && !/[/\\\0]/.test(id)

/** `<library>/palettes/<paletteId>.json`, the current version; throws when it is not a palette aixel wrote. */
function readCurrent(library: string, paletteId: string): AixelPaletteItem {
  if (!validId(paletteId)) throw new Error('팔레트 ID가 올바르지 않습니다.')
  const raw: unknown = JSON.parse(readFileSync(join(library, 'palettes', `${paletteId}.json`), 'utf8'))
  if (!isRecord(raw) || raw.schemaVersion !== 1 || raw.paletteId !== paletteId) throw new Error(`팔레트 ${paletteId}의 형식을 읽을 수 없습니다.`)
  const { name, version, colors } = raw
  if (typeof name !== 'string' || !Number.isSafeInteger(version) || (version as number) < 1) throw new Error(`팔레트 ${paletteId}의 형식을 읽을 수 없습니다.`)
  if (!Array.isArray(colors) || colors.length < 2 || !colors.every((c) => typeof c === 'string' && HEX.test(c))) {
    throw new Error(`팔레트 ${paletteId}의 색을 읽을 수 없습니다.`)
  }
  return { paletteId, name, version: version as number, colors: colors as string[] }
}

/** Every readable palette of the library, by name; the unreadable ones by id. */
function listPalettes(library: string): { palettes: AixelPaletteItem[]; unreadable: string[] } {
  let names: string[] = []
  try {
    names = readdirSync(join(library, 'palettes'), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json') && !entry.name.startsWith('.')).map((entry) => entry.name.slice(0, -5))
  } catch {
    return { palettes: [], unreadable: [] }
  }
  const palettes: AixelPaletteItem[] = []
  const unreadable: string[] = []
  for (const id of names) {
    try { palettes.push(readCurrent(library, id)) } catch { unreadable.push(id) }
  }
  return { palettes: palettes.sort((a, b) => a.name.localeCompare(b.name, 'ko')), unreadable: unreadable.sort() }
}

/** Places where the lists differ, as aixel counts them for 「바뀐 색」 when a palette is saved. */
function changedColors(before: string[], after: string[]): number {
  let changed = 0
  for (let i = 0; i < Math.max(before.length, after.length); i++) if (before[i] !== after[i]) changed++
  return changed
}

/** The linked palette when the library has a newer version than the game copy. */
function linkState(game: Pick<GameEntry, 'path' | 'aixelLibrary'>, settings: GameSettings): AixelPaletteChoices['linked'] {
  const link = settings.aixelPalette
  if (!link) return null
  let latest: AixelPaletteItem | null = null
  try { latest = game.aixelLibrary ? readCurrent(game.aixelLibrary, link.paletteId) : null } catch { latest = null }
  let copy: string[] = []
  try { copy = settings.palette ? parseGpl(readFileSync(resolve(game.path, settings.palette), 'utf8')) : [] } catch { copy = [] }
  return { paletteId: link.paletteId, name: latest?.name ?? null, version: link.version, latest: latest?.version ?? null,
    changedColors: latest && latest.version !== link.version ? changedColors(copy, latest.colors) : 0 }
}

/** B01·B02 (W99): `paletteRefProblem` of the game's reference in `library`, or null when there is none or it fits. */
export function paletteLinkProblem(library: string, link: AixelPaletteRef | null | undefined): string | null {
  if (!link) return null
  let latest: number | null = null
  try { latest = readCurrent(library, link.paletteId).version } catch { latest = null }
  return paletteRefProblem({ ...link, latest })
}

/**
 * B01 (W99) 「참조 해제」: the game stops naming an aixel palette. Its .gpl copy stays the game palette, and the profile
 * then carries only those colours (aixel's 「프로필 색」).
 */
export function unlinkPalette(gamePath: string): void {
  saveRegistrationSettings(gamePath, { aixelPalette: null })
}

/** `why`: the linked library cannot be read (readLibraryInfo). */
export function paletteChoices(game: Pick<GameEntry, 'path' | 'aixelLibrary'> & Partial<Pick<GameEntry, 'id' | 'aixelProfileAuto'>>,
  settings: GameSettings, why?: string): AixelPaletteChoices {
  const library = game.aixelLibrary ?? null
  const linked = linkState(game, settings)
  if (!library || why !== undefined) return { library: null, ...(why === undefined ? {} : { why }), palettes: [], unreadable: [], linked, unwritten: false }
  const unwritten = game.aixelProfileAuto === false && game.id !== undefined && paletteUnwritten(library, game.id, settings)
  return { library, ...listPalettes(library), linked, unwritten }
}

/**
 * W99 g1 review 7: the game profile in the library names another palette than the settings (or one they let go), so
 * aixel's new assets still use it. Only asked when the profile is not written by itself; no profile yet is not this.
 */
function paletteUnwritten(library: string, gameId: string, settings: GameSettings): boolean {
  let profile: unknown
  try { profile = JSON.parse(readFileSync(join(library, 'profiles', `${gameId}.json`), 'utf8')) } catch { return false }
  if (!isRecord(profile)) return false
  const written = isRecord(profile.paletteRef) ? profile.paletteRef : null
  const wanted = settings.aixelPalette ?? null
  if (!written || !wanted) return written !== wanted
  return written.paletteId !== wanted.paletteId || written.version !== wanted.version
}

/** For the asset list's notice: the game copy is older than the library's palette. */
export function paletteUpdate(game: Pick<GameEntry, 'path' | 'aixelLibrary'>, settings: GameSettings): AixelPaletteUpdate | undefined {
  const linked = linkState(game, settings)
  if (!linked || linked.latest === null || linked.latest <= linked.version) return undefined
  return { paletteId: linked.paletteId, name: linked.name ?? linked.paletteId, version: linked.version, latest: linked.latest, changedColors: linked.changedColors }
}

/** The .gpl text of one palette version. */
export function paletteGpl(palette: AixelPaletteItem): string {
  const rows = palette.colors.map((hex) => [1, 3, 5].map((i) => String(parseInt(hex.slice(i, i + 2), 16)).padStart(3)).join(' ') + `\t${hex}`)
  return ['GIMP Palette', `Name: ${palette.name.replace(/[\r\n]+/g, ' ')} v${palette.version}`, 'Columns: 8',
    `# aixel palette ${palette.paletteId} v${palette.version}`, ...rows, ''].join('\n')
}

/**
 * Writes the library's current version of `paletteId` to `<game>/palettes/aixel/<paletteId>.gpl` (replacing the older
 * copy in one step) and returns it with its path relative to the game folder. The caller saves the settings.
 */
export function writePaletteCopy(gamePath: string, library: string, paletteId: string): { file: string; palette: AixelPaletteItem } | { message: string } {
  let palette: AixelPaletteItem
  try {
    palette = readCurrent(library, paletteId)
  } catch (error) {
    return { message: error instanceof Error && 'code' in error && error.code === 'ENOENT' ? `aixel에서 팔레트 ${paletteId}을 찾을 수 없습니다.` : error instanceof Error ? error.message : String(error) }
  }
  if (palette.colors.length > MAX_GAME_COLORS) return { message: `${palette.name}은 ${palette.colors.length}색이라 게임 팔레트로 쓸 수 없습니다. 64색 이하 팔레트를 고르세요.` }
  const root = realpathSync(resolve(gamePath))
  const dir = join(root, 'palettes', 'aixel')
  mkdirSync(dir, { recursive: true })
  // palettes/ may be a link out of the game: then nothing is written there.
  if (!within(realpathSync(dir), root, false)) return { message: '게임 폴더 안의 palettes 폴더에만 씁니다.' }
  const target = join(dir, `${paletteId}.gpl`)
  const temporary = join(dir, `.${paletteId}.${process.pid}.${Date.now()}.tmp`)
  writeFileSync(temporary, paletteGpl(palette), { flag: 'wx' })
  renameSync(temporary, target)
  return { file: `palettes/aixel/${paletteId}.gpl`, palette }
}
