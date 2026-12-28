import { duplicateGameLabels } from '../../shared/gameLabels'
import { libraryLinks, libraryPaths } from './links'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { app, BrowserWindow, dialog, nativeImage } from 'electron'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AixelProfileWrite } from '../../shared/aixelImport'
import type { GameEntry, SpriteSheet } from '../../shared/types'
import { EVENTS } from '../../shared/ipc'
import { configuredAixelApp, getGame, godotPathFor, loadConfig, setAixelApp, setGameAixel } from '../config'
import { handle, type MainContext } from '../context'
import { pngThumbnail } from '../infra/pngThumb'
import { directoryExists } from '../infra/pathGuard'
import { applyImport, planImport, recoverImports } from './importApi'
import { describeRecovery, folderSummary, readLibraryInfo, readLibraryView, readManagedLock, readNotices, type RecoveredImport } from './library'
import { registerMigrationIpc } from './migrationIpc'
import { migrationReservation } from './migrationFiles'
import { safeRegistrationPath } from '../assets/registrationOutput'
import { writeProfile } from './profile'
import { aixelRequest, findAixelApp, isAixelApp, openInAixel } from './openInAixel'
import { paletteChoices, paletteLinkProblem, unlinkPalette, writePaletteCopy } from './palettes'
import { dropPendingStyle, hasPendingStyle, pendingStyleWork, styleChoices, styleToUse, syncPendingStyle, writePendingStyle, withStyleLock, writtenStyleRef } from './styles'
import { saveRegistrationSettings } from '../assets/registrationTransaction'
import { offGamePaletteAssets } from '../assets/scan'
import { readSettings } from '../workbench'
import { makeDir } from '../productionFiles'
import { onGameWatched } from '../watch'
import { gameRoomFormats } from '../maker/roomEditor'

/** How long after a settings or asset change the profile is rewritten (several saves come in a row). */
const PROFILE_DEBOUNCE_MS = 2000

/** aixel makes a library; this app only ties one to the game. */
const noLibraryYet = (folder: string): string => '이 폴더에는 아직 aixel 보관함이 없습니다. aixel에서 이 폴더를 열어 ' +
  `새 보관함으로 만드세요. 그다음 여기서 같은 폴더를 다시 고르면 연결됩니다 · ${folder}`

const inside = (path: string, root: string | null | undefined): boolean => {
  if (!root) return false
  try {
    const real = realpathSync(path)
    const base = realpathSync(root)
    return real === base || real.startsWith(base + sep)
  } catch {
    return false
  }
}

function importReceiver(game: GameEntry, bundle: string) {
  const links = libraryLinks(game)
  // A library linked alone takes any bundle inside it, whatever library ID the bundle carries.
  if (links.length === 1 && inside(bundle, links[0].path)) return { id: game.id, aixelLibrary: links[0].path }
  const link = links.length > 1 && links.find(row => row.libraryId && inside(bundle, row.path) &&
    (inside(bundle, join(row.path, 'exports')) || inside(bundle, join(row.path, 'exports-by-game', game.id))))
  if (!link) throw new Error('이 게임에 이어 둔 aixel 보관함의 묶음만 가져옵니다.')
  return { id: game.id, aixelLibrary: link.path, libraryId: link.libraryId }
}

function saveLibraries(gameId: string, paths: string[]): GameEntry {
  return setGameAixel(gameId, { aixelLibrary: paths[0] ?? null, aixelExtraLibraries: paths.length > 1 ? paths.slice(1) : undefined })
}

/** Width and height from a PNG's header, without decoding the picture; null when the bytes are not a PNG. */
function pngSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes.toString('latin1', 12, 16) !== 'IHDR') return null
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/**
 * A picture read off the main process's turn. A whole sheet (frame 0×0, no thumbnail: the import list's effect sheets)
 * takes its size from the header, so the main process does not decode it while an import plan waits.
 */
async function sheet(path: string, frameWidth: number, frameHeight: number, frameCount: number, thumb: boolean, smooth?: boolean): Promise<SpriteSheet | null> {
  try {
    const bytes = await readFile(path)
    if (thumb && smooth) {
      let image = nativeImage.createFromBuffer(bytes)
      const size = image.getSize()
      if (!size.width || !size.height) return null
      const width = frameWidth > 0 ? Math.min(frameWidth, size.width) : size.width
      const height = frameHeight > 0 ? Math.min(frameHeight, size.height) : size.height
      if (width < size.width || height < size.height) image = image.crop({ x: 0, y: 0, width, height })
      const scale = Math.min(1, 64 / Math.max(width, height))
      const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale))
      return { display: 'smooth', image: image.resize({ width: w, height: h, quality: 'best' }).toDataURL(), sheetWidth: w,
        sheetHeight: h, frameWidth: w, frameHeight: h, frameCount: 1 }
    }
    const whole = !thumb && frameWidth <= 0 && frameHeight <= 0 ? pngSize(bytes) : null
    const decoded = whole ? null : PNG.sync.read(bytes)
    const png = whole ?? decoded!
    const width = frameWidth > 0 ? Math.min(frameWidth, png.width) : png.width
    const height = frameHeight > 0 ? Math.min(frameHeight, png.height) : png.height
    if (decoded && thumb) return pngThumbnail(decoded, width, height)
    return { ...(smooth && { display: 'smooth' as const }), image: `data:image/png;base64,${bytes.toString('base64')}`, sheetWidth: png.width, sheetHeight: png.height,
      frameWidth: width, frameHeight: height, frameCount: frameCount > 0 ? frameCount : Math.max(1, Math.floor(png.width / width)) }
  } catch {
    return null
  }
}

/** Interrupted imports finished or rolled back until shown on the import screen or dismissed on the asset list. */
const recoveredSince = new Map<string, RecoveredImport[]>()

function recoverInto(gameId: string, gamePath: string): RecoveredImport[] {
  let found: RecoveredImport[] = []
  try {
    found = recoverImports(gamePath)
  } catch (error) {
    console.warn('중단된 aixel 가져오기를 복구하지 못했습니다.', gamePath, error instanceof Error ? error.message : error)
  }
  if (found.length) recoveredSince.set(gameId, [...(recoveredSince.get(gameId) ?? []), ...found])
  return found
}

/** The profile this game last wrote to the library: 게임 설정 names it again when the dialog is opened later. */
function writtenProfile(library: string | null | undefined, gameId: string): { version: number; writtenAt: string | null } | null {
  if (!library) return null
  try {
    const profile: unknown = JSON.parse(readFileSync(join(library, 'profiles', `${gameId}.json`), 'utf8'))
    if (typeof profile !== 'object' || profile === null) return null
    const { version, writtenAt } = profile as { version?: unknown; writtenAt?: unknown }
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return null
    return { version, writtenAt: typeof writtenAt === 'string' ? writtenAt : null }
  } catch {
    return null
  }
}

/**
 * Writes the game profile. A game with a chosen style (or a pending record left) writes under aixel's style lock and
 * leaves the pending record in step with what the profile now names (impl-a 「C · 동시 쓰기」).
 */
async function writeGameProfile(game: GameEntry, library: string): Promise<AixelProfileWrite> {
  if (game.aixelLibrary !== library) {
    // The palette and style IDs belong to the first library only.
    const settings = { ...readSettings(game.path), aixelPalette: undefined, aixelStyle: undefined }
    return writeProfile(game.path, game.id, library, game.displayName ?? game.name, settings)
  }
  const write = (): AixelProfileWrite => {
    // The game may have moved to another library while this waited for the lock: that library's write does the work.
    const now = getGame(game.id)
    if (now.aixelLibrary !== library) return { status: 'failed', why: 'aixel 보관함이 바뀌었습니다. 다시 쓰세요.' }
    const result = writeProfile(now.path, now.id, library, now.displayName ?? now.name)
    syncPendingStyle(library, now.id, now.path, readSettings(now.path), now.displayName ?? now.name)
    return result
  }
  if (!pendingStyleWork(library, game.id, readSettings(game.path))) return writeProfile(game.path, game.id, library, game.displayName ?? game.name)
  try {
    return await withStyleLock(library, write)
  } catch (error) {
    return { status: 'failed', why: error instanceof Error ? error.message : String(error) }
  }
}

/** Without an automatic profile write: the pending record alone follows the settings. */
async function settlePendingStyle(game: GameEntry, library: string): Promise<void> {
  if (!pendingStyleWork(library, game.id, readSettings(game.path))) return
  try {
    await withStyleLock(library, () => syncPendingStyle(library, game.id, game.path, readSettings(game.path), game.displayName ?? game.name))
  } catch (error) {
    console.warn('aixel 반영 전 게임 화풍을 정리하지 못했습니다.', error instanceof Error ? error.message : error)
  }
}

/** A library this game leaves keeps no pending style of it. */
async function leavePendingStyle(gameId: string, library: string): Promise<void> {
  if (!hasPendingStyle(library, gameId)) return
  try {
    await withStyleLock(library, () => dropPendingStyle(library, gameId))
  } catch (error) {
    console.warn('떠난 aixel 라이브러리의 반영 전 게임 화풍을 지우지 못했습니다.', error instanceof Error ? error.message : error)
  }
}

export function registerAixelIpc(ctx: MainContext): void {
  registerMigrationIpc(ctx)
  // Startup: the app's registration scan leaves aixel journals to recoverAixelImports, so the screen can say what happened.
  for (const game of loadConfig().games) recoverInto(game.id, game.path)

  handle('aixelSettings', (gameId) => {
    const game = getGame(gameId)
    const found = findAixelApp(configuredAixelApp(), app.getAppPath())
    return { links: libraryLinks(game), library: game.aixelLibrary ?? null, profileAuto: game.aixelProfileAuto !== false, app: 'root' in found ? found.root : configuredAixelApp(),
      profile: writtenProfile(game.aixelLibrary, game.id) }
  })
  handle('aixelPickApp', async () => {
    const win = BrowserWindow.getFocusedWindow() ?? ctx.getWindow()
    const options = { title: 'aixel 앱 폴더 고르기 (package.json이 있는 곳)', properties: ['openDirectory' as const], defaultPath: configuredAixelApp() ?? undefined }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const folder = picked.canceled ? undefined : picked.filePaths[0]
    if (!folder) return null
    if (!isAixelApp(folder)) return { problem: `이 폴더는 aixel 앱 폴더가 아닙니다(package.json의 name이 aixel이 아님): ${folder}` }
    setAixelApp(folder)
    return { app: folder }
  })
  handle('aixelOpen', async (gameId, target) => {
    const request = aixelRequest(getGame(gameId), target)
    if ('status' in request) return request
    const found = findAixelApp(configuredAixelApp(), app.getAppPath())
    if ('problem' in found) return { status: 'problem' as const, message: found.problem }
    return openInAixel(found.root, request, join(app.getPath('userData'), 'logs', 'aixel-start.log'))
  })
  handle('aixelFirstLibrary', async (gameId, path) => {
    const game = getGame(gameId)
    const links = libraryLinks(game)
    const target = links.find(link => link.path === path)
    if (!target || target === links[0]) return false
    if (target.why) throw new Error(target.why)
    const palette = paletteLinkProblem(path, readSettings(game.path).aixelPalette)
    const win = BrowserWindow.getFocusedWindow() ?? ctx.getWindow()
    const options = {
      message: `「${target.label}」을 첫 보관함으로 옮길까요?`,
      detail: '앞으로 이 보관함에서 팔레트와 화풍을 고릅니다. 게임에 저장한 색은 그대로입니다.' +
        (palette ? `\n\n${palette}\n게임 팔레트를 다시 골라 주세요.` : ''),
      buttons: ['첫 보관함으로', '취소'], cancelId: 1
    }
    const answer = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
    if (answer.response !== 0) return false
    const paths = libraryPaths(getGame(gameId))
    if (paths.length !== links.length || links.some((link, i) => link.path !== paths[i])) throw new Error('보관함 목록이 바뀌었습니다.')
    const next = saveLibraries(gameId, [path, ...paths.filter(other => other !== path)])
    await leavePendingStyle(gameId, paths[0])
    await settlePendingStyle(next, path)
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
    return true
  })
  handle('aixelUnlinkLibrary', async (gameId, path) => {
    const game = getGame(gameId)
    const paths = libraryPaths(game)
    if (!paths.includes(path)) return {}
    const next = saveLibraries(gameId, paths.filter(other => other !== path))
    if (game.aixelLibrary === path) await leavePendingStyle(gameId, path)
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
    // The next library is now the one the game palette is read from; it may not have that palette.
    const palette = game.aixelLibrary === path && next.aixelLibrary && paletteLinkProblem(next.aixelLibrary, readSettings(next.path).aixelPalette)
    return palette ? { palette } : {}
  })
  handle('aixelPickLibrary', async (gameId, mode, previous) => {
    const current = getGame(gameId)
    const win = BrowserWindow.getFocusedWindow() ?? ctx.getWindow()
    const options = { title: 'aixel 보관함 고르기', properties: ['openDirectory' as const], defaultPath: previous ?? current.aixelLibrary ?? undefined }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const folder = picked.canceled ? undefined : picked.filePaths[0]
    if (!folder) return null
    const info = readLibraryInfo(folder)
    if ('why' in info) return { problem: existsSync(join(folder, 'library.json')) ? info.why : noLibraryYet(folder) }
    const game = getGame(gameId)
    const paths = libraryPaths(game)
    const left = mode === 'add' ? undefined : previous ?? current.aixelLibrary
    if (left && !paths.includes(left)) return { problem: '연결이 바뀌었습니다. 보관함을 다시 고르세요.' }
    if (libraryLinks(game).some(row => row.path !== left && (row.path === folder || row.libraryId === info.libraryId))) {
      return { problem: '이미 연결한 보관함입니다. 같은 ID의 사본은 함께 연결할 수 없습니다.' }
    }
    const next = saveLibraries(gameId, left ? paths.map(path => path === left ? folder : path) : [...paths, folder])
    if (left && left === game.aixelLibrary && resolve(left) !== resolve(folder)) await leavePendingStyle(gameId, left)
    // The screen says what the write did (its version, or why it failed), so it never claims a profile it did not write.
    const profile = next.aixelProfileAuto !== false ? await writeGameProfile(next, folder) : undefined
    if (!profile && folder === next.aixelLibrary) await settlePendingStyle(next, folder)
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
    const palette = folder === next.aixelLibrary && paletteLinkProblem(folder, readSettings(next.path).aixelPalette)
    return { library: folder, ...(profile && { profile }), ...(palette && { palette }) }
  })
  handle('aixelSetProfileAuto', (gameId, on) => {
    setGameAixel(gameId, { aixelProfileAuto: on })
  })
  handle('aixelLibrary', (gameId, recover, library, focus) => {
    const game = getGame(gameId)
    const roomFormats = () => gameRoomFormats(game.path)
    const gameLabels = duplicateGameLabels(loadConfig().games)
    if (recover !== true) return readLibraryView(game, { gameId: game.id, gameLabels, roomFormats }, library, focus)
    if (recoverInto(game.id, game.path).length) ctx.emit(EVENTS.changed, { gameId, scope: 'assets' })
    const found = recoveredSince.get(game.id) ?? []
    recoveredSince.delete(game.id)
    return readLibraryView(game, { gameId: game.id, gameLabels, roomFormats, ...(found.length && describeRecovery(game, found)) }, library, focus)
  })
  handle('aixelImage', (gameId, ref, thumb) => {
    const game = getGame(gameId)
    if (!inside(ref.path, game.path) && !libraryPaths(game).some(path => inside(ref.path, path))) return null
    return sheet(ref.path, ref.frameWidth, ref.frameHeight, ref.frameCount, thumb === true, ref.smooth)
  })
  handle('aixelPlan', (gameId, bundle, rejoins) => {
    const game = getGame(gameId)
    return planImport(bundle, game.path, importReceiver(game, bundle), rejoins)
  })
  handle('aixelApply', (gameId, request) => {
    const game = getGame(gameId)
    const result = applyImport(game.path, request, {
      godot: godotPathFor(game), onGodotFailure: message => ctx.emit(EVENTS.aixelGodotImportFailed, { gameId, message })
    }, importReceiver(game, request.bundle))
    if (result.status === 'installed' || result.status === 'updated') ctx.emit(EVENTS.changed, { gameId, scope: 'assets' })
    return result
  })
  handle('aixelNotices', (gameId, dismissRecovery) => {
    const game = getGame(gameId)
    if (dismissRecovery === true) recoveredSince.delete(gameId)
    return readNotices(game, recoveredSince.get(gameId))
  })
  handle('aixelWriteProfile', async (gameId, path) => {
    const game = getGame(gameId)
    const library = path ?? game.aixelLibrary
    if (!library || !libraryPaths(game).includes(library)) return { status: 'no-library' as const }
    return writeGameProfile(game, library)
  })
  handle('aixelPalettes', (gameId) => {
    const game = getGame(gameId)
    const info = game.aixelLibrary ? readLibraryInfo(game.aixelLibrary) : null
    return paletteChoices(game, readSettings(game.path), info && 'why' in info ? info.why : undefined)
  })
  handle('aixelUsePalette', (gameId, paletteId) => {
    const game = getGame(gameId)
    if (!game.aixelLibrary) return { ok: false as const, message: 'aixel 보관함을 먼저 이으세요.' }
    const copy = writePaletteCopy(game.path, game.aixelLibrary, paletteId)
    if ('message' in copy) return { ok: false as const, message: copy.message }
    const { palette } = copy
    saveRegistrationSettings(game.path, { palette: copy.file, aixelPalette: { paletteId, version: palette.version } })
    // The asset checks and the profile (paletteRef) follow the settings change.
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
    return { ok: true as const, paletteId, version: palette.version, file: copy.file, colors: palette.colors, offPaletteAssets: offGamePaletteAssets(game.path) }
  })
  handle('aixelUnlinkPalette', (gameId) => {
    unlinkPalette(getGame(gameId).path)
    // The profile drops paletteRef with the settings change, as after a palette is picked.
    ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
  })
  handle('aixelStyles', (gameId) => {
    const game = getGame(gameId)
    const info = game.aixelLibrary ? readLibraryInfo(game.aixelLibrary) : null
    const why = info && 'why' in info ? info.why : undefined
    return styleChoices(game, readSettings(game.path), game.aixelLibrary && !why ? writtenStyleRef(game.aixelLibrary, game.id) : undefined, why)
  })
  // 게임 화풍: the library's current version of a style (also 「N판으로 갱신」), or null for 「고르지 않음」. The profile is
  // written right away when it writes by itself, so aixel's new-asset screen and its delete check see the choice.
  // Under aixel's style lock: the version is checked and the reference left (profile or pending record) before aixel
  // can delete it.
  handle('aixelUseStyle', async (gameId, styleId) => {
    const game = getGame(gameId)
    const library = game.aixelLibrary
    if (!library) return { ok: false as const, message: 'aixel 보관함을 먼저 이으세요.' }
    const result = await withStyleLock(library, () => {
      // Settings read again once the lock is held: another window may have changed the library or automatic writing.
      const now = getGame(gameId)
      if (now.aixelLibrary !== library) return { ok: false as const, message: 'aixel 보관함이 바뀌었습니다. 다시 고르세요.' }
      const style = styleId === null ? null : styleToUse(library, styleId)
      if (style !== null && 'message' in style) return { ok: false as const, message: style.message }
      const gameName = now.displayName ?? now.name
      // The record that stops aixel deleting the style goes first: when it cannot be written, the settings stay as they were.
      try {
        if (style) writePendingStyle(library, now.id, now.path, style, gameName)
      } catch (error) {
        return { ok: false as const, message: `화풍을 고르지 못함 · aixel 보관함에 쓰지 못했습니다: ${error instanceof Error ? error.message : String(error)}` }
      }
      saveRegistrationSettings(now.path, { aixelStyle: style })
      const profile = now.aixelProfileAuto !== false ? writeProfile(now.path, now.id, library, gameName) : null
      // Removing a record the profile now covers may fail; the record then only keeps the style a little longer.
      try { syncPendingStyle(library, now.id, now.path, readSettings(now.path), gameName) } catch { /* left for the next write */ }
      return { ok: true as const, style, profile }
    })
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'settings' })
    return result
  })
  handle('aixelManagedLock', (gameId, char) => {
    const root = getGame(gameId).path
    if (!safeRegistrationPath(char) || char.includes('/')) return null
    return migrationReservation(root, { maker: `art/make/${char}` }) ? { state: 'migrating' as const } : readManagedLock(root, char)
  })
  handle('aixelInstalledSummary', (gameId, dir) => {
    const game = getGame(gameId)
    const folder = resolve(game.path, dir)
    return inside(folder, game.path) && folder !== resolve(game.path) ? folderSummary(folder) : null
  })

  // Automatic profile refresh (5-5): game settings changed, the character folder changed (a new registration), or the
  // maker settings art/make/_game.json changed (view, tile size, reference height; saved in the app or by hand).
  // The watcher reports these through ctx.emit, so the emit is wrapped here instead of touching each writer.
  const timers = new Map<string, NodeJS.Timeout>()
  /** _game.json as last seen per game: other art/make changes (every request and status) leave the profile alone. */
  const makerGameStamps = new Map<string, string | null>()
  const makerGameChanged = (gameId: string): boolean => {
    const game = loadConfig().games.find((entry) => entry.id === gameId)
    if (!game) return false
    let stamp: string | null = null
    try {
      const stats = statSync(join(makeDir(game.path), '_game.json'))
      stamp = `${stats.ino}:${stats.size}:${stats.mtimeMs}`
    } catch {
      stamp = null
    }
    const known = makerGameStamps.has(gameId)
    const before = makerGameStamps.get(gameId)
    makerGameStamps.set(gameId, stamp)
    // Not seen yet this session: written once; an unchanged profile keeps its version.
    return !known || before !== stamp
  }
  const emit = ctx.emit.bind(ctx)
  ctx.emit = (channel, payload) => {
    emit(channel, payload)
    if (channel !== EVENTS.changed) return
    const changed = payload as { gameId: string | null; scope: string }
    if (changed.gameId === null) return
    const gameId = changed.gameId
    if (changed.scope === 'maker' ? !makerGameChanged(gameId) : changed.scope !== 'settings' && changed.scope !== 'assets' && changed.scope !== 'games') return
    refreshSoon(gameId)
  }
  // A game opened: settings changed while the app was closed or another game was open (a hand-edited tile size) are
  // caught up once. An unchanged profile keeps its version.
  onGameWatched(refreshSoon)
  function refreshSoon(gameId: string): void {
    clearTimeout(timers.get(gameId))
    timers.set(gameId, setTimeout(async () => {
      timers.delete(gameId)
      const game = loadConfig().games.find((entry) => entry.id === gameId)
      if (!game?.aixelLibrary || game.aixelProfileAuto === false) return
      if (!directoryExists(game.path)) {
        console.info('게임 폴더가 없어 aixel 게임 프로필 쓰기를 건너뜁니다.', game.path)
        return
      }
      const results = await Promise.all(libraryLinks(game).filter(row => !row.why).map(row => writeGameProfile(game, row.path)))
      for (const result of results) {
        if (result.status === 'failed') console.warn('aixel 게임 프로필을 쓰지 못했습니다.', result.why)
      }
      if (results.some(result => result.status === 'written')) emit(EVENTS.changed, { gameId, scope: 'settings' })
    }, PROFILE_DEBOUNCE_MS))
  }
}
