import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { MakerRegistrationBackup, MaterialRecoveryChoice, RoomPublishApproval, RoomPublishResult, RoomsPlay } from '../../../shared/contracts/maker'
import { samePreviewProps, sameRoomPlacementIgnoringTerrainLabels, type RoomPictureImage, type RoomPlacement, type RoomSnapshot } from '../../../shared/maker/room'
import { roomChangeCount, roomLayerChange, sameRoomVersion, type RoomCheckMark, type RoomStartState, type RoomVersions } from '../../../shared/maker/roomVersions'
import type { usePlayAddon } from '../../gym/PlayAddonUpdate'
import { errorText } from '../../input'
import type { RoomSaveQueue } from './useRoomDraft'

const startRoomNotice = '게임 시작 방으로 정함 · Godot ▶와 내보낸 게임이 이 방에서 시작'

/**
 * The room's saved versions, trying it in Godot, putting it into the game and the game's start room.
 * `adoptRoom` takes the room as it was put in into the editor; `mustAsk` says whether something needs reading before 게임에 넣기.
 */
export function useRoomPublish({ historyPictures, gameId, name, initial, map, pictureSources, addon, save, settled, setNotice, setHeightNotice, mustAsk, adoptRoom, reopenFailed, onReload }: {
  gameId: string; name: string; initial: RoomSnapshot; map: RoomPlacement
  historyPictures: () => string[]
  pictureSources: Readonly<Record<string, RoomPictureImage>>
  addon: ReturnType<typeof usePlayAddon>[0]
  save: RefObject<RoomSaveQueue>
  /** Waits for the working file to hold the newest edit. */
  settled: () => Promise<boolean>
  setNotice: (text: string) => void; setHeightNotice: (text: string) => void
  mustAsk: () => boolean
  adoptRoom: (room: RoomSnapshot) => void; reopenFailed: (message: string) => void
  onReload: (notice?: string) => void
}) {
  const [versions, setVersions] = useState<RoomVersions>(() => initial.versions ?? { versions: [], next: 1 })
  /** The room of the version in the game, read when the 넣기 window opens, to say what changes there. */
  const [otherRooms, setOtherRooms] = useState<string[] | null>()
  const previewRequest = useRef(0)
  const [publishBase, setPublishBase] = useState<RoomPlacement | null>(null)
  const [scene, setScene] = useState(initial.scene)
  /** False when the newest scene was made from other materials or another add-on than the room has now. */
  const [sceneFresh, setSceneFresh] = useState(initial.sceneCurrent)
  const [outsideFloor, setOutsideFloor] = useState(initial.outsideFloor)
  /** The outside floor changed with the add-on after the room went into the game: its registered preview is old. */
  const [outsideSincePublish, setOutsideSincePublish] = useState(false)
  const [sceneOpening, setSceneOpening] = useState('')
  const [sceneOpenError, setSceneOpenError] = useState('')
  const [makingScene, setMakingScene] = useState(false)
  useEffect(() => {
    if (!addon) return
    const next = map.view === 'quarter' && addon.outsideFloor
    if (next === outsideFloor) return
    setOutsideFloor(next)
    setSceneFresh(false)
    setOutsideSincePublish(true)
  }, [addon, map.view, outsideFloor])
  const [publishing, setPublishing] = useState(false)
  const publishDialog = useRef<HTMLDialogElement>(null)
  const [published, setPublished] = useState(initial.inGame)
  const publishedPlacement = useRef<RoomPlacement | null>(initial.inGame ? initial.placement : null)
  const [justPublished, setJustPublished] = useState<'new' | 'again' | null>(null)
  const [addonNote, setAddonNote] = useState('')
  const [registered, setRegistered] = useState(initial.registered)
  const [startRoom, setStartRoom] = useState<RoomStartState | null>(null)
  const [startRead, setStartRead] = useState(0)
  /** Start-room news is said beside the start-room button, not among the urgent notes. */
  const [startNotice, setStartNotice] = useState('')
  const [playStops, setPlayStops] = useState<Extract<RoomsPlay, { ok: false }> | null>(null)
  useEffect(() => {
    let alive = true
    window.wb.makerRoomStart(gameId, name).then((state) => { if (alive) setStartRoom(state) }, () => { if (alive) setStartRoom(null) })
    return () => { alive = false }
  }, [gameId, name, startRead])
  const [registrationReview, setRegistrationReview] = useState<Extract<RoomPublishResult, { ok: false }> | null>(null)
  const [registrationBackups, setRegistrationBackups] = useState<MakerRegistrationBackup[]>([])
  const newestVersion = versions.versions.at(0)
  /** Pictures of the room whose file was written over since that version. */
  const newPictureFiles = (map.pictures ?? []).filter(({ id }) => {
    const hash = newestVersion?.pictures?.[id]
    return hash && pictureSources[id]?.hash !== hash
  }).length
  /** The saved version the working room still is: saving, Godot and the game all speak of this number. */
  const currentVersion = useMemo(() => versions.latest && !newPictureFiles && sameRoomVersion(versions.latest, map) ? newestVersion : undefined,
    [versions.latest, newestVersion, newPictureFiles, map])
  const changesSinceVersion = useMemo(() => versions.latest && !currentVersion ? roomChangeCount(versions.latest, map) + newPictureFiles : 0,
    [versions.latest, currentVersion, newPictureFiles, map])
  /** That version's own pictures. The files were still its own when it was read, but for `oldPictures`. */
  const versionPictures = useMemo(() => ({ ...pictureSources, ...versions.oldPictures }), [versions.latest])

  function addonUpdated(note: string, supportsOutside: boolean) {
    setAddonNote(note)
    const next = map.view === 'quarter' && supportsOutside
    if (next === outsideFloor) return
    setOutsideFloor(next)
    setSceneFresh(false)
    setOutsideSincePublish(true)
  }

  async function saveVersion(): Promise<RoomVersions | null> {
    setNotice('')
    if (!await settled()) return null
    try {
      const result = await window.wb.makerRoomVersionSave(gameId, name, save.current.revision)
      if (!result.ok) throw new Error(result.message)
      setVersions(result.versions)
      return result.versions
    } catch (error) {
      setNotice(errorText(error))
      return null
    }
  }
  /** K1: every changed room goes into the game first, then this room starts. `skip`: rooms left out after the question. */
  async function tryInGodot(skip?: string[]) {
    if (makingScene || sceneOpening) return
    setPlayStops(null)
    setMakingScene(true)
    setHeightNotice('')
    setNotice('')
    setSceneOpenError('')
    try {
      if (!await settled()) return
      const result = await window.wb.makerRoomVersionTry(gameId, name, save.current.revision)
      if (!result.ok) throw new Error(result.message)
      setScene(result.scene)
      setSceneFresh(true)
      setVersions(result.versions)
      const play = await window.wb.makerRoomsPlay(gameId, { room: name, scene: `res://${result.scene.path}` }, skip)
      if (!play.ok) {
        if (play.stopped.length) setPlayStops(play)
        else setNotice(play.message)
        return
      }
      if (play.opened) showPublished(play.opened)
      if (play.notes.length) setNotice(play.notes.join(' '))
      setMakingScene(false)
      setSceneOpening('Godot을 여는 중…')
      const opened = await window.wb.playGodotScene(gameId, play.scene)
      if (!opened.ok) {
        setSceneOpenError(opened.message ?? 'Godot 장면 열기 실패')
        return
      }
      setVersions(await window.wb.makerRoomCheck(gameId, name, result.version, { opened: true }))
      setStartRead((count) => count + 1)
      if (result.mainSceneSet) setStartNotice('게임에 시작 장면이 없어 이 방을 시작 장면으로 정함')
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setMakingScene(false)
      setSceneOpening('')
    }
  }
  async function chooseStartRoom(replaceChosen = false): Promise<void> {
    setNotice('')
    setStartNotice('')
    try {
      const result = await window.wb.makerRoomSetStart(gameId, name, replaceChosen)
      if (result.ok) {
        setStartRoom(result.state)
        setStartNotice(startRoomNotice)
        return
      }
      if (result.chosen === undefined || replaceChosen) {
        setNotice(result.message)
        return
      }
      if (window.confirm(`게임 시작 장면이 따로 있음(${result.chosen}) · 이 방으로 바꿀까요?`)) await chooseStartRoom(true)
    } catch (error) { setNotice(errorText(error)) }
  }
  async function markTried(version: number, mark: RoomCheckMark) {
    try { setVersions(await window.wb.makerRoomCheck(gameId, name, version, mark)) }
    catch (error) { setNotice(errorText(error)) }
  }
  /** The version is saved when the room goes in, not when the dialog opens (취소 leaves no new version). */
  async function publishSaved(): Promise<void> {
    const version = currentVersion?.version ?? (await saveVersion())?.versions.at(0)?.version
    if (version !== undefined) await publish(undefined, false, version)
  }
  const installedTerrain = versions.inGame === undefined ? initial.unnumberedInstalledTerrain : publishBase
  const installedLayerChange = installedTerrain && roomLayerChange(installedTerrain, map)
  const installedTilesets = installedTerrain?.tilesets
  const newCovers = installedTilesets ? map.tilesets.flatMap(({ name, lower }) => {
    const cover = initial.tiles[name]
    if (cover?.layout !== 16 || (lower !== null && !cover.lowerEmpty)) return []
    if (installedTilesets.some((link) => link.name === name)) return []
    return [cover.displayName ?? name]
  }) : []
  function askPublish() {
    // The game holds only the layout draft 배치 초안 put in and this version was tried without a problem, so
    // putting the placed room in asks nothing again. Anything the dialog would warn about still opens it.
    // Props moved or removed since the draft went in still open it.
    if (initial.inGameDraft && samePreviewProps(initial.inGameDraft.props, map.props) && versions.inGame === undefined &&
      currentVersion?.check?.tried?.result === 'ok' && !installedLayerChange && !newCovers.length &&
      !mustAsk() && !map.resizeChanges?.length) {
      void publishSaved()
      return
    }
    setPublishBase(null)
    const inGame = versions.inGame
    if (inGame !== undefined && inGame !== currentVersion?.version) {
      void window.wb.makerRoomVersionRead(gameId, name, inGame).then(setPublishBase, () => setPublishBase(null))
    }
    if (!currentVersion?.check?.tried) {
      const request = ++previewRequest.current
      setOtherRooms(undefined)
      void window.wb.makerOtherRoomsToPlay(gameId, name).then(
        rooms => { if (request === previewRequest.current) setOtherRooms(rooms) },
        () => { if (request === previewRequest.current) setOtherRooms(null) })
    }
    publishDialog.current?.showModal()
  }
  /** The press waits for the save it may have started, then asks about the room as it is by then. */
  const askPublishNow = useRef(askPublish)
  askPublishNow.current = askPublish
  async function publish(approval?: RoomPublishApproval, afterAddonUpdate = false, version = currentVersion?.version) {
    if (save.current.running || save.current.blocked) return
    setPublishing(true)
    setNotice('')
    try {
      const result = await window.wb.makerRoomPublish(gameId, name, save.current.revision, approval, afterAddonUpdate, version, historyPictures())
      if (!result.ok) {
        if (result.revision) save.current.revision = result.revision
        setRegistrationReview(result)
        return
      }
      showPublished(result)
    } catch (error) { setNotice(errorText(error)) }
    finally { setPublishing(false) }
  }

  function showPublished(result: Extract<RoomPublishResult, { ok: true }>) {
    setRegistrationReview(null)
    if ('room' in result) {
      setRegistrationBackups(result.backups ?? [])
      const room = result.room
      adoptRoom(room)
      setScene(room.scene)
      setSceneFresh(room.sceneCurrent)
      setOutsideFloor(room.outsideFloor)
      if (room.versions) setVersions(room.versions)
      publishedPlacement.current = room.inGame ? room.placement : null
      setPublished(room.inGame)
      setOutsideSincePublish(false)
      setRegistered(room.registered)
      setJustPublished(registered ? 'again' : 'new')
      setStartRead((count) => count + 1)
      if (result.startRoomProblem) setNotice(result.startRoomProblem)
      else if (result.startRoomSet) setStartNotice(startRoomNotice)
    } else {
      setRegistered(true)
      reopenFailed(result.reopenProblem)
    }
  }

  async function recoverRegistration(choice?: MaterialRecoveryChoice) {
    setPublishing(true)
    try {
      const result = await window.wb.makerRestoreRegistration(gameId, name, choice)
      const registration = (await window.wb.makerGet(gameId, name))?.registration
      if (result.ok && registration?.state !== 'recovery-needed') {
        onReload(result.message ?? '중단된 등록 복구함')
      } else {
        setRegistrationReview({ ok: false, registration,
          message: result.message ?? registration?.reason ?? '등록 복구 실패' })
      }
    } catch (error) { setNotice(errorText(error)) }
    finally { setPublishing(false) }
  }

  /** An edit was taken: what was said about the room before it no longer holds. */
  function edited(next: RoomPlacement) {
    const installed = publishedPlacement.current
    setPublished(installed !== null && sameRoomPlacementIgnoringTerrainLabels(installed, next, 'game'))
    setJustPublished(null)
    setAddonNote('')
    setRegistrationReview(null)
  }
  /** Art the room uses changed: its newest scene and the preview in the game are old. */
  function artChanged() {
    setSceneFresh(false)
    setOutsideSincePublish(true)
  }

  return {
    versions, newestVersion, currentVersion, changesSinceVersion, versionPictures, saveVersion, markTried,
    scene, sceneFresh, sceneOpening, sceneOpenError, makingScene, tryInGodot, playStops, setPlayStops,
    published, justPublished, registered, publishing, publishBase, publishDialog, otherRooms, installedLayerChange, newCovers,
    askPublish, askPublishNow, publishSaved, publish, registrationReview, setRegistrationReview, registrationBackups, recoverRegistration,
    outsideFloor, outsideSincePublish, addonNote, addonUpdated, startRoom, startNotice, chooseStartRoom, edited, artChanged
  }
}
export type RoomPublish = ReturnType<typeof useRoomPublish>
