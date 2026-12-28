import { roomRepaint, repaintHero } from './roomRepaint'
import { filmRoom } from './filmRoom'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { EVENTS, IPC, type InvokeArgs, type InvokeResult } from '../../shared/ipc'
import { isRecord } from '../../shared/validators'
import { pythonToolProblem, toolEnv } from '../agents/executable'
import { registeredAssets } from '../assets/scan'
import { getGame, godotPathFor, loadConfig } from '../config'
import { handle, type MainContext } from '../context'
import { scheduleRoomGodotReimport } from '../infra/godotRunner'
import type { AixelRoomBatchResult, AixelRoomTarget } from '../../shared/aixelImport'
import type { RoomPublishResult } from '../../shared/contracts/maker'
import { DEFAULT_TILE_SIZE } from '../../shared/maker/kinds'
import { screenRoomSize } from '../../shared/maker/map'
import { getGameMake, productionSettings } from '../productionFiles'
import { playAddonDir } from '../gym/addonFiles'
import { copyStartPicture, gameScreenIcon, gameScreenIcons, gameScreenLayout, saveGameScreenLayout } from './gameScreen'
import { installFont, installUiSet, readScreenLook } from './screenLook'
import { cutDoorReturns, editGameMap, readGameMap, settleRoomPlaces, stepDoorReturns } from './gameMap'
import { changePlayer, stepPlayerChange } from './playerChange'
import { makePlannedRooms } from './plannedRooms'
import { otherRoomsToPlay, playRooms } from './playRooms'
import { identifyRoomBackgrounds, importRoomBackground, roomBackgroundLayers } from './roomBackground'
import { libraryLinks } from '../aixel/links'
import { readBackgrounds } from '../aixel/library'
import { addonProblem } from '../gym/playAddon'
import { newRoomsProblem } from '../../shared/openRequest'
import { listedGame } from '../openRequest'
import { readMapCompatibility } from './mapCompatibility'
import { adoptPublishedRoomScene, adoptRoomMainScene, publishedRoomScene, roomStartState, setGameStartRoom } from './roomMainScene'
import { acknowledgeRoomResize, changedRoomWalls, cleanRoomLayers, copyRoom, createBlankRoom, createRoom, findAixelRooms, importRoomPicture, incomingExitIds, keepRoomDraft, mapRoomPicture, roomKeyItems, noteRoomCheck, publishRoom, readRoomVersionPlacement, recordRoomInGame, refreshAixelRoom, roomVersionPublishProblem, saveRoom, scaleAixelRoomActors, saveRoomVersion, tryRoomVersion, viewRoom } from './roomEditor'
import { gameScreen } from './projectScreen'

async function legacyPaintReader() {
  const repo = dirname(app.getAppPath())
  const env = await toolEnv()
  return (maker: string): unknown => {
    try {
      return JSON.parse(execFileSync('python3', [join(repo, 'tools/map/map_terrain.py'), 'placement-edits', maker],
        { cwd: repo, env, timeout: 5000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) as unknown
    } catch (error) {
      const detail = isRecord(error) && typeof error.stderr === 'string' ? error.stderr.trim() : ''
      throw new Error(pythonToolProblem(detail, '옛 방에서 칠한 지형 칸을 읽을 수 없습니다.'))
    }
  }
}

const roomInGame = (game: string, room: string) => registeredAssets(game).assets.some(({ name, kind }) => name === room && kind === 'map')

function applyAixelRoomBatch(game: string, targets: AixelRoomTarget[], apply: (target: AixelRoomTarget) => RoomPublishResult | null): AixelRoomBatchResult {
  const result: AixelRoomBatchResult = { updated: 0, problems: [] }
  for (const target of new Map(targets.map((room) => [room.name, room])).values()) {
    try {
      const change = apply(target)
      if (change && !change.ok) {
        result.problems.push({ name: target.name, message: change.message })
        continue
      }
      result.updated++
      if (change && 'reopenProblem' in change) result.problems.push({ name: target.name, message: change.reopenProblem })
      if (change && 'room' in change) adoptPublishedRoomScene(game, target.name)
    } catch (error) {
      result.problems.push({ name: target.name, message: error instanceof Error ? error.message : String(error) })
    }
  }
  return result
}

const roomScripts = (): string => playAddonDir(dirname(app.getAppPath()))

export function registerRoomIpc(ctx: MainContext): void {
  handle('aixelAffectedRooms', (gameId, materials) => findAixelRooms(getGame(gameId).path, materials))
  handle('aixelPlacedActors', (gameId, asset) => findAixelRooms(getGame(gameId).path, [], asset))
  handle('aixelRepublishRooms', async (gameId, targets, confirmed) => {
    const game = getGame(gameId).path
    const legacy = await legacyPaintReader()
    const scripts = roomScripts()
    const result = applyAixelRoomBatch(game, targets, (target) => refreshAixelRoom(game, target, confirmed, legacy, scripts))
    ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('aixelScalePlacedActors', async (gameId, asset, scale, targets) => {
    const game = getGame(gameId).path
    const legacy = await legacyPaintReader()
    const scripts = roomScripts()
    const result = applyAixelRoomBatch(game, targets, (target) => scaleAixelRoomActors(game, target, asset, scale, legacy, scripts))
    ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerRoomWalls', (gameId, room, revision) => changedRoomWalls(getGame(gameId).path, room, revision))
  handle('makerMapCompatibility', (gameId) => readMapCompatibility(getGame(gameId).path))
  handle('makerRoomOpen', async (gameId, room, draft, choice, layout, edit) => {
    const scripts = roomScripts()
    const result = viewRoom(getGame(gameId).path, room, draft, await legacyPaintReader(), choice, layout, edit, scripts)
    if ('placement' in result) {
      identifyRoomBackgrounds(getGame(gameId), result)
      if (draft || layout || edit) ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    }
    return result
  })
  handle('makerRoomNew', (gameId, from) => {
    const entry = getGame(gameId)
    const { view, tileSize = DEFAULT_TILE_SIZE } = getGameMake(productionSettings(entry.path))
    const result = 'copy' in from ? copyRoom(entry.path, from.copy)
      : createBlankRoom(entry.path, { view, tileSize, size: screenRoomSize(view, tileSize, gameScreen(entry)) ?? [32, 24] }, from.door)
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makePlannedRooms', (request) => {
    const problem = newRoomsProblem({ ...request })
    if (problem) return { problem }
    const game = listedGame(request.folder, loadConfig().games)
    if ('problem' in game) return game
    const result = makePlannedRooms(game, request)
    if (!('problem' in result)) ctx.emit(EVENTS.changed, { gameId: game.id, scope: 'maker' })
    return result
  })
  handle('makerRoomCreate', (gameId, source, room, size, displayName, copyPerimeter, description) => {
    const result = createRoom(getGame(gameId).path, source, room, size, displayName, copyPerimeter, description)
    if (result.ok) ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerRoomSave', (gameId, room, session, revision, placement, confirm, restorePass, renames, claims, wallRevision) =>
    saveRoom(getGame(gameId).path, room, session, revision, placement, confirm, restorePass, renames, claims, wallRevision))
  handle('makerRoomRepaintHero', (gameId, room) => repaintHero(getGame(gameId).path, room))
  handle('makerRoomRepaint', (gameId, room, request) => roomRepaint(getGame(gameId).path, room, request,
    join(app.getPath('userData'), 'room-repaints'), dirname(app.getAppPath())))
  handle('makerRoomImportPicture', async (gameId, room, from) => {
    if (from === 'design') return importRoomPicture(getGame(gameId).path, room, null)
    if (from === 'concept') return importRoomPicture(getGame(gameId).path, room, 'concept')
    if (from && ('prop' in from || 'sky' in from)) return importRoomPicture(getGame(gameId).path, room, from)
    if (from) return importRoomBackground(getGame(gameId), room, from.background, from)
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const options = { title: '방에 놓을 그림(PNG) 고르기', filters: [{ name: 'PNG', extensions: ['png'] }], properties: ['openFile' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const picked = result.canceled ? undefined : result.filePaths[0]
    return picked === undefined ? null : importRoomPicture(getGame(gameId).path, room, picked)
  })
  handle('makerRoomBackgrounds', (gameId) => {
    const game = getGame(gameId)
    const libraries = libraryLinks(game)
    return readBackgrounds(game).map(({ source, name, folder, files }) => ({
      hash: files['background.png'], libraryId: source.libraryId, assetId: source.assetId, exportVersion: source.exportVersion, name,
      app: libraries.find(link => link.libraryId === source.libraryId)?.app,
      path: join(folder, 'background.png'), layers: roomBackgroundLayers(folder)
    }))
  })
  handle('makerRoomLinkedIds', async (gameId, room): Promise<InvokeResult<'makerRoomLinkedIds'>> => {
    try {
      return { ok: true, ids: await incomingExitIds(getGame(gameId).path, room) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  })
  ipcMain.on(IPC.makerRoomDraft, (event, ...[gameId, room, session, placement, base, motionNames]: InvokeArgs<'makerRoomDraft'>) => {
    let result: InvokeResult<'makerRoomDraft'>
    try {
      result = { ok: true, path: keepRoomDraft(getGame(gameId).path, room, session, placement, base, motionNames) }
    } catch (error) {
      result = { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
    event.returnValue = result
  })
  handle('makerRoomFilm', (id, room, send) => filmRoom(getGame(id), room, send))
  handle('makerRoomVersionSave', (gameId, room, revision) => saveRoomVersion(getGame(gameId).path, room, revision))
  handle('makerRoomVersionTry', (gameId, room, revision) => {
    const game = getGame(gameId).path
    const result = tryRoomVersion(game, room, revision, roomScripts())
    return result.ok && adoptRoomMainScene(game, `res://${result.scene.path}`) ? { ...result, mainSceneSet: true as const } : result
  })
  handle('makerOtherRoomsToPlay', (gameId, open) => otherRoomsToPlay(getGame(gameId).path, open))
  handle('makerRoomsPlay', async (gameId, open, skip) => {
    const game = getGame(gameId)
    const result = playRooms(game.path, roomScripts(), await legacyPaintReader(), open, skip)
    if (result.rooms.length) {
      const godot = godotPathFor(game)
      if (godot) scheduleRoomGodotReimport(godot, game.path, result.rooms.map(({ room }) => publishedRoomScene(room)))
      ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    }
    return result
  })
  const mapOf = (gameId: string) => {
    const entry = getGame(gameId)
    return [entry.path, gameScreen(entry)] as const
  }
  handle('gameScreenLayout', (gameId) => gameScreenLayout(getGame(gameId).path))
  handle('gameScreenSave', (gameId, layout, hash) => {
    const game = getGame(gameId)
    if (hash) copyStartPicture(game, layout, hash)
    saveGameScreenLayout(game.path, layout)
  })
  handle('gameScreenIcons', (gameId) => gameScreenIcons(getGame(gameId).path))
  handle('gameScreenIcon', (gameId, path) => gameScreenIcon(getGame(gameId).path, path))
  const basicUi = join(app.getAppPath(), 'resources/ui/basic')
  handle('gameScreenLook', (gameId) => readScreenLook(getGame(gameId), basicUi))
  handle('gameScreenUiInstall', (gameId, key) => installUiSet(getGame(gameId), basicUi, key))
  handle('gameScreenFontInstall', (gameId, id) => installFont(getGame(gameId).path, join(app.getAppPath(), 'resources/fonts'), id))
  handle('makerMap', (gameId) => readGameMap(...mapOf(gameId)))
  handle('roomKeyItems', (gameId) => roomKeyItems(getGame(gameId).path))
  handle('makerMapEdit', (gameId, edit) => {
    const [game, screen] = mapOf(gameId)
    const result = editGameMap(game, edit, screen)
    if (result.ok && edit.kind !== 'place') ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
  handle('makerPlayerChange', (gameId, request) => changePlayer(getGame(gameId).path, request))
  handle('makerPlayerChangeStep', (gameId, id, direction) => stepPlayerChange(getGame(gameId).path, id, direction))
  handle('makerDoorReturns', (gameId, from, links) => cutDoorReturns(getGame(gameId).path, from, links))
  handle('makerDoorReturnsStep', (gameId, id, direction) => stepDoorReturns(getGame(gameId).path, id, direction))
  handle('makerMapPicture', (gameId, room) => {
    const picture = mapRoomPicture(getGame(gameId).path, room)
    return picture ? `data:image/png;base64,${readFileSync(picture).toString('base64')}` : null
  })
  handle('makerRoomVersionRead', (gameId, room, version) => readRoomVersionPlacement(getGame(gameId).path, room, version))
  handle('makerRoomCheck', (gameId, room, version, mark) => {
    const versions = noteRoomCheck(getGame(gameId).path, room, version, mark)
    // The room list shows the newest record.
    ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return versions
  })
  handle('makerRoomStart', (gameId, room) => {
    const game = getGame(gameId).path
    return roomStartState(game, room, roomInGame(game, room))
  })
  handle('makerRoomSetStart', (gameId, room, replaceChosen) => {
    const game = getGame(gameId).path
    const inGame = roomInGame(game, room)
    const result = setGameStartRoom(game, room, inGame, replaceChosen)
    if (!result.ok) return result
    // The room list shows which room is the start room.
    ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return { ok: true as const, state: roomStartState(game, room, inGame) }
  })
  handle('makerRoomAcknowledgeResize', (gameId, room, id) => acknowledgeRoomResize(getGame(gameId).path, room, id))
  handle('makerRoomPublish', async (gameId, room, revision, approval, afterAddonUpdate, version, history): Promise<RoomPublishResult> => {
    const game = getGame(gameId)
    if (version !== undefined) {
      let stale: string | undefined
      try { stale = roomVersionPublishProblem(getGame(gameId).path, room, version, revision) }
      catch (error) { stale = error instanceof Error ? error.message : String(error) }
      if (stale) return { ok: false, message: stale }
    }
    // Right after the add-on was replaced, every add-on file is checked again, not only map.gd.
    const addon = roomScripts()
    const problem = afterAddonUpdate ? addonProblem(getGame(gameId).path, addon) : undefined
    if (problem) return { ok: false, message: problem, addonOutdated: true }
    const result = publishRoom(game.path, room, revision, await legacyPaintReader(), approval, addon)
    if (!result.ok) return result
    const godot = godotPathFor(game)
    if (godot) scheduleRoomGodotReimport(godot, game.path, [publishedRoomScene(room)])
    if (version !== undefined) {
      let recorded = true
      // The room is in the game already: an unreadable version index only leaves 「게임에 든 판」 unwritten.
      try { recordRoomInGame(getGame(gameId).path, room, version) } catch { recorded = false }
      if (recorded && 'room' in result && result.room.versions) result.room.versions = { ...result.room.versions, inGame: version }
    }
    if (history) {
      try {
        cleanRoomLayers(game.path, room, history, files => dialog.showMessageBoxSync({
          type: 'question', buttons: ['그대로 두기', '지우기'], defaultId: 0, cancelId: 0,
          message: `이 방에서 쓰지 않는 배경 겹 ${files.length}장을 지울까요?`,
          detail: '작업 폴더에 복사한 그림만 지웁니다.\n' + files.slice(0, 5).join('\n')
        }) === 1)
      } catch (error) { console.warn('쓰지 않는 배경 겹을 정리하지 못했습니다.', error) }
    }
    settleRoomPlaces(getGame(gameId).path)
    if ('room' in result) {
      // A game starts in the published room, not in an older tried scene of it.
      try { if (adoptPublishedRoomScene(getGame(gameId).path, room)) result.startRoomSet = true }
      catch (error) { result.startRoomProblem = `게임 시작 장면을 이 방으로 바꾸지 못했습니다. ${error instanceof Error ? error.message : String(error)}` }
    }
    ctx.emit(EVENTS.changed, { gameId, scope: 'maker' })
    return result
  })
}
