// 「해 보기」: the rooms that differ from the game go in together, then the game starts.
import type { RoomsPlay, RoomStop } from '../../shared/contracts/maker'
import { readAssetInfo } from '../assets/layout'
import { registeredAssets } from '../assets/scan'
import { registeredDirectory } from '../assets/transfer'
import { readMakeDisplayName } from './management'
import { changedRoom, currentRoomVersion, mapRooms, publishRoom, recordRoomInGame, writeRegisteredRoomScene } from './roomEditor'
import { clearPendingStart, pendingStartRoom, settleRoomPlaces } from './gameMap'
import { adoptPublishedRoomScene, publishedRoomScene, sceneRoom, setGameStartRoom, startSceneOf } from './roomMainScene'
import { refreshInstalledRoomRuntime } from './roomRuntime'
import { readRoomVersionsFile } from './roomVersionStore'
import { createMakeStore } from './store'

type LegacyPaint = Parameters<typeof publishRoom>[3]
const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)

function roomTitle(game: string, room: string): string {
  try { return readAssetInfo(registeredDirectory(game, room)).displayName ?? readMakeDisplayName(game, room) ?? room } catch { return room }
}

function madeRooms(game: string): string[] {
  const store = createMakeStore(game)
  return store.listChars().filter((name) => {
    try { return store.readSpec(name)?.kind === 'map' } catch { return false }
  })
}

/** Read-only preview for the Godot action. Unrecorded rooms are skipped by playRooms. */
export function otherRoomsToPlay(game: string, open: string): string[] {
  return madeRooms(game).flatMap((room) => {
    if (room === open) return []
    try {
      const state = changedRoom(game, room)
      return state?.changed && !state.noRecord ? [roomTitle(game, room)] : []
    } catch { return [] } // playRooms asks about it before anything goes in.
  })
}

/**
 * Puts every changed room into the game and answers with the scene to open: `open.room`, or where the game starts. When
 * one room needs an answer first (a file edited in the game, an old add-on, …) no room goes in. Rooms the user then
 * chose to leave out are in `skip`; the opened room plays its tried `scene` in that case. A room without a registration
 * record cannot go in at all, so it is left out with a note instead of a question.
 */
export function playRooms(game: string, scripts: string, legacy?: LegacyPaint, open?: { room: string; scene?: string }, skip: readonly string[] = []): RoomsPlay {
  const from = open?.room
  const inGame = registeredAssets(game).assets.filter(({ kind }) => kind === 'map').map(({ name }) => name)
  const made = madeRooms(game)
  const stopped: RoomStop[] = []
  const notes: string[] = []
  const left = new Set(skip)
  const changed: { room: string; revision: string }[] = []
  const stop = (room: string, message: string, addonOutdated?: true) =>
    stopped.push({ room, title: roomTitle(game, room), message, ...(addonOutdated && { addonOutdated }) })
  for (const room of made) {
    if (left.has(room)) continue
    try {
      const state = changedRoom(game, room)
      if (!state) {
        if (room === from && !inGame.includes(room)) stop(room, '아직 만드는 중인 방입니다.')
        continue
      }
      if (!state.changed) continue
      if (state.noRecord) {
        left.add(room)
        notes.push(`「${roomTitle(game, room)}」은(는) 등록 기록이 없어 게임에 넣지 않았습니다. 이 방으로 새 방을 만들면 넣을 수 있습니다.`)
        continue
      }
      const check = publishRoom(game, room, state.revision, legacy, undefined, scripts, false, true)
      if (check.ok) changed.push({ room, revision: state.revision })
      else stop(room, check.message, check.addonOutdated)
    } catch (error) { stop(room, errorMessage(error)) }
  }
  if (stopped.length) return { ok: false, message: '먼저 확인할 방이 있어 아무 방도 게임에 넣지 않았습니다.', stopped, rooms: [] }

  const rooms: { room: string; version: number }[] = []
  let opened: Extract<RoomsPlay, { ok: true }>['opened']
  for (const { room, revision } of changed) {
    try {
      const version = currentRoomVersion(game, room, revision)
      const result = publishRoom(game, room, revision, legacy, undefined, scripts)
      if (!result.ok) throw new Error(result.message)
      if ('reopenProblem' in result) notes.push(result.reopenProblem)
      rooms.push({ room, version })
      recordRoomInGame(game, room, version)
      if ('room' in result && result.room.versions) result.room.versions = { ...result.room.versions, inGame: version }
      if (room === from) opened = result
    } catch (error) {
      stop(room, errorMessage(error))
      const put = rooms.map((entry) => `「${roomTitle(game, entry.room)}」`).join(', ')
      return { ok: false, message: put ? `${put}까지 넣고 멈췄습니다.` : '방을 게임에 넣지 못했습니다.', stopped, rooms }
    }
  }
  try {
    const playable = [...new Set([...inGame, ...rooms.map(({ room }) => room)])]
    refreshInstalledRoomRuntime(game, scripts)
    settleRoomPlaces(game)
    // The start flag was moved on the map: the user already answered about a main scene of their own there.
    const pending = pendingStartRoom(game)
    if (pending !== undefined && playable.includes(pending)) {
      const moved = setGameStartRoom(game, pending, true, true)
      if (!moved.ok) return { ok: false, message: moved.message, stopped, rooms }
      clearPendingStart(game)
    }
    // The start room first: it may still name an old tried scene of itself. Without one, the room with the hero.
    const start = sceneRoom(startSceneOf(game) ?? '')?.room ??
      mapRooms(game).find(({ name, layout }) => playable.includes(name) && layout?.actors.some(({ tag }) => tag === 'player'))?.name
    for (const room of [...playable.filter((room) => room === start), ...(from && playable.includes(from) ? [from] : []), ...playable]) {
      if (adoptPublishedRoomScene(game, room)) break
    }
    if (open?.scene && left.has(open.room)) return { ok: true, scene: open.scene, rooms, notes }
    const scene = from ? publishedRoomScene(from) : startSceneOf(game)
    if (!scene || !playable.length) return { ok: false, message: '게임에 넣을 수 있는 방이 없습니다.', stopped, rooms }
    const target = sceneRoom(scene)
    const shown = target?.room
    const problem = shown && !rooms.some(({ room }) => room === shown) && writeRegisteredRoomScene(game, shown, scripts)
    if (problem) return { ok: false, message: problem, stopped, rooms }
    const version = !open && shown && playable.includes(shown) ? target.version ?? readRoomVersionsFile(game, shown).inGame : undefined
    return { ok: true, scene, rooms, notes, ...(opened && { opened }), ...(shown && version && { startVersion: { room: shown, version } }) }
  } catch (error) { return { ok: false, message: errorMessage(error), stopped, rooms } }
}
