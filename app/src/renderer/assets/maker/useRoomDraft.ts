import { includeNewSpawns } from './waveEdit'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DoorReturns, PlayerChange } from '../../../shared/contracts/maker'
import { duplicateExitCells, exitLinks, mapCellKey, wallView, writeMapOutput } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import { keepRoomOrder, roomExitMention, roomExitNames, type RoomExitRename, type RoomPlacement, type RoomRecoveryChoice, type RoomSnapshot } from '../../../shared/maker/room'
import { cleanRoomDoodleApplied } from '../../../shared/maker/roomDoodleImport'
import { isLoweringHeight, roomHeightProblem } from '../../../shared/maker/roomHeight'
import { refreshBoxWalls, usedWallNames, wallReloadProblem } from '../../../shared/maker/roomWalls'
import { withSyncedTerrainOrder } from '../../../shared/maker/terrainOrder'
import { isRecord } from '../../../shared/validators'
import { errorText } from '../../input'
import { registerPendingSave } from '../../wb/pendingSaves'

type EditTask = { placement: RoomPlacement; confirm: boolean; boundary: boolean; restorePass?: RoomPlacement['passEdits']; renames?: RoomExitRename[]; claims: string[] }
/** `playerChange`: the step that also changed the hero in other rooms and its values. `doorReturns`: the one that took ways
 * back off doors of other rooms. */
type HistoryEntry = { placement: RoomPlacement; keptPropCount: number; playerChange?: string; doorReturns?: string }
type SaveFailure = { message: string; draft: string }
export interface RoomSaveQueue {
  revision: RoomSnapshot['revision']; wallRevision: RoomSnapshot['wallRevision']; base: RoomPlacement; motionNames: RoomSnapshot['motionNames']
  pending: EditTask[]; task: Promise<void> | null; running: boolean; blocked: SaveFailure | null; draft: string
}

function playerChangeNote({ rooms, skipped, lost, copied }: PlayerChange, back = false) {
  const named = (entries: { name: string; why: string }[]) => entries.map(({ name, why }) => `${name}(${why})`).join(', ')
  const text = [rooms && `다른 방 ${rooms}개도 함께 ${back ? '되돌렸습니다' : '바꿨습니다'}.`,
    skipped.length && `${back ? '되돌리지' : '바꾸지'} 못한 방: ${named(skipped.map(({ title, why }) => ({ name: `「${title}」`, why })))}`,
    lost.length && `못 옮긴 스킬: ${named(lost)}`,
    copied.length && `옮긴 스킬: ${copied.join(', ')} · 새 주인공의 키에 맞췄습니다.`].filter(Boolean).join(' ')
  return text ? { text, warning: skipped.length > 0 || lost.length > 0 } : null
}

function doorReturnsNote({ rooms, skipped }: DoorReturns, back = false) {
  const text = [rooms && `다른 방 ${rooms}개의 돌아오는 길도 ${back ? '되돌렸습니다' : '뗐습니다'}.`,
    skipped.length && `돌아오는 길을 ${back ? '되돌리지' : '떼지'} 못한 방: ${skipped.map((title) => `「${title}」`).join(', ')}`].filter(Boolean).join(' ')
  return text ? { text, warning: skipped.length > 0 } : null
}

const roomSaves = new Set<Promise<void>>()
export async function flushRoomSaves(): Promise<void> {
  // A door's new name is checked first and starts its save only then.
  while (roomSaves.size) await Promise.allSettled(roomSaves)
}
registerPendingSave(flushRoomSaves)
/** Leaving the room waits for `running` too. */
export function holdRoomSave(running: Promise<void>): void {
  roomSaves.add(running)
  void running.finally(() => roomSaves.delete(running))
}

/** What a person edits of a room, to see whether the game's one is the same. */
function editableLayout({ wallPieceOverrides: _overrides, ...map }: RoomPlacement): string {
  return JSON.stringify(map)
}

/** Renames of saves merged into one: a→b then b→c is a→c. */
function joinRenames(earlier: RoomExitRename[], later: RoomExitRename[]): RoomExitRename[] {
  const joined = [...earlier]
  for (const { from, to } of later) {
    const chained = joined.findIndex((rename) => rename.to === from)
    if (chained >= 0) joined[chained] = { from: joined[chained].from, to }
    else joined.push({ from, to })
  }
  return joined
}

/**
 * The room being edited: its newest placement (`latest`, and `map` as drawn), the queue that saves it, undo and redo,
 * the draft kept when a save fails, and the edits that also change other rooms.
 */
export function useRoomDraft({ gameId, name, initial, footprints, setNotice, setHeightNotice, isLocked, cancelPointerEdit, updatePlacement, drawing, onEdited, onStepped, onWalls, onArtChanged, onRecover }: {
  gameId: string; name: string; initial: RoomSnapshot; footprints: Readonly<Record<string, Point>>
  setNotice: (text: string) => void; setHeightNotice: (text: string) => void
  isLocked: () => boolean
  cancelPointerEdit: () => void; updatePlacement: (next: RoomPlacement) => boolean
  /** The room of the stroke being drawn, not saved yet. */
  drawing: () => RoomPlacement | undefined
  /** An edit was taken, before its save starts. */
  onEdited: (next: RoomPlacement) => void
  /** Undo or redo was taken: what was picked may be gone. */
  onStepped: () => void
  onWalls: (walls: Pick<RoomSnapshot, 'wallSets' | 'wallRevision' | 'wallSetProblems'>) => void
  /** Wall art this room uses was read again. */
  onArtChanged: () => void
  onRecover: (draft: string, choice?: RoomRecoveryChoice) => Promise<void>
}) {
  const [map, setMap] = useState(initial.placement)
  /** Exit names this room had since it opened; a new exit takes none of them. */
  const givenExitIds = useRef(new Set(initial.placement.exits.map(({ id }) => id)))
  /** The names each exit (by its name now) held since the room opened; it may take one of them back. */
  const heldExitIds = useRef(new Map(initial.placement.exits.map(({ id }) => [id, new Set([id])])))
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  const [keptPropCount, setKeptPropCount] = useState(0)
  const [exitLinkNotice, setExitLinkNotice] = useState<{ ids: string[]; text: string }[]>([])
  /** A link warning from a save, kept in 「알림」 until dismissed. */
  const [linkWarning, setLinkWarning] = useState('')
  const [changingPlayer, setChangingPlayer] = useState(false)
  /** What changing the hero did outside this room. */
  const [playerNote, setPlayerNote] = useState<{ text: string; warning: boolean } | null>(null)
  /** The exit rename the next edit makes, sent with its save. */
  const nextRename = useRef<RoomExitRename | null>(null)
  const [recovering, setRecovering] = useState(false)
  const [unreadableDraft, setUnreadableDraft] = useState('')
  const [session] = useState(() => crypto.randomUUID())
  const history = useRef<{ undo: HistoryEntry[]; redo: HistoryEntry[] }>({ undo: [], redo: [] })
  const confirmedPass = useRef(initial.placement.passCheck ? null : initial.placement.pass)
  const latest = useRef(initial.placement)
  const save = useRef<RoomSaveQueue>({ revision: initial.revision, wallRevision: initial.wallRevision, base: initial.placement, motionNames: initial.motionNames, pending: [], task: null, running: false, blocked: null, draft: '' })
  const duplicateExits = useMemo(() => duplicateExitCells(map.exits), [map.exits])
  const hasDuplicateExits = duplicateExits.length > 0

  async function flush() {
    const queue = save.current
    if (queue.running || queue.blocked) return
    queue.running = true
    setSaving(true)
    try {
      while (queue.pending.length > 0) {
        const task = queue.pending.shift()!
        const result = await window.wb.makerRoomSave(gameId, name, session, queue.revision, task.placement, task.confirm, task.restorePass, task.renames, task.claims, queue.wallRevision)
        if (!result.ok) throw result
        queue.revision = result.revision
        queue.base = task.placement
        const otherExits = (room: string): [string[], string[]] => {
          const other = initial.linkRooms?.find(({ name }) => name === room)
          return [other?.exits ?? [], other?.exitNames ?? []]
        }
        const returned = result.returnLinks?.map(({ room, exit }) => {
          const title = initial.linkRooms?.find(({ name }) => name === room)?.title ?? room
          const ids = task.placement.exits.filter(({ link }) => link?.room === room && link.exit === exit).map(({ id }) => id)
          return { ids, text: `「${title}」 ${roomExitMention(exit, ...otherExits(room))}도 이 방으로 이어짐` }
        })
        const paired = result.pairedLinks ?? []
        if (paired.length) {
          // Another room was waiting for an exit here: put its link on the new exit too.
          const current = latest.current
          edit({ ...current, exits: current.exits.map((entry) => {
            const match = paired.find(({ exit }) => exit === entry.id)
            return match && !entry.link ? { ...entry, link: match.link } : entry
          }) })
        }
        const mine = latest.current.exits.map(({ id }) => id)
        const pairedNotes = paired.map(({ exit, link }) => ({ ids: [exit], text: `두 출입구 이어짐: 이 방 ${roomExitMention(exit, mine, roomExitNames(latest.current))} · ` +
          `「${link.roomTitle ?? link.room}」 ${roomExitMention(link.exit ?? '', ...otherExits(link.room))}` }))
        // Other rooms' links followed an exit renamed here; a room already in the game needs putting in again.
        const renamed = result.renamedLinks ?? []
        const renamedNotes = renamed.map(({ room, exit }) => {
          const title = initial.linkRooms?.find(({ name }) => name === room)?.title ?? room
          return { ids: (task.renames ?? []).map(({ to }) => to), text: `「${title}」 ${roomExitMention(exit, ...otherExits(room))}도 바뀐 이름으로 이어짐` }
        })
        // What needs doing (a room to put in again, a link not fixed) goes to 「알림」, which stays whatever tool is open.
        const inGameRooms = [...new Set(renamed.filter(({ inGame }) => inGame).map(({ room }) =>
          initial.linkRooms?.find(({ name }) => name === room)?.title ?? room))]
        const disconnected = result.disconnected?.map(title => `「${title}」`).join(', ')
        const warnings = [disconnected && `${disconnected}에서 오던 길 끊김 · 그 방에서 다시 고르기`,
          inGameRooms.length > 0 &&
          `${inGameRooms.map((title) => `「${title}」`).join(', ')} 연결도 고침 · 두 방 모두 게임에 다시 넣어야 문이 이어짐`,
          result.returnLinkProblem].filter((line): line is string => !!line)
        if (warnings.length) setLinkWarning(warnings.join(' '))
        if (returned?.length || pairedNotes.length || renamedNotes.length) {
          setExitLinkNotice([...(returned ?? []), ...pairedNotes, ...renamedNotes])
        }
      }
      window.wb.makerRoomDraft(gameId, name, session, null, queue.base)
    } catch (error) {
      queue.blocked = { message: isRecord(error) && typeof error.message === 'string' ? error.message : errorText(error), draft: queue.draft }
      setFailure(queue.blocked)
    } finally {
      queue.running = false
      setSaving(false)
    }
  }

  function checkedEdit(current: RoomPlacement, placement: RoomPlacement) {
    if (save.current.blocked || duplicateExitCells(placement.exits).length) return null
    // Adding, hiding or removing a terrain keeps the layer order (new ids on top, hidden ids at the bottom).
    const next = keepRoomOrder(current, withSyncedTerrainOrder(writeMapOutput(includeNewSpawns(current, placement), footprints)))
    if (next.doodleApplied) next.doodleApplied = cleanRoomDoodleApplied(next, next.doodleApplied)
    const problem = roomHeightProblem(next, footprints, initial.wallSets, !isLoweringHeight(current, next))
    if (!problem) return next
    setHeightNotice(problem)
    return null
  }

  function edit(placement: RoomPlacement, confirm = false, onAccept?: () => void, propsKept = 0,
    restorePass?: RoomPlacement['passEdits']): boolean {
    const queue = save.current
    const current = latest.current
    const rename = nextRename.current
    nextRename.current = null
    const next = checkedEdit(current, placement)
    if (!next) return false
    const boundary = confirm || JSON.stringify(current.doodleApplied) !== JSON.stringify(next.doodleApplied)
    try {
      const staged = window.wb.makerRoomDraft(gameId, name, session, next, queue.base, queue.motionNames)
      if (!staged.ok) throw new Error(staged.message)
      queue.draft = staged.path
    } catch (error) {
      queue.blocked = { message: errorText(error), draft: queue.running ? queue.draft : '' }
      setFailure(queue.blocked)
      return false
    }
    onAccept?.()
    latest.current = next
    setMap(next)
    onEdited(next)
    setKeptPropCount(propsKept)
    const { pending } = queue
    // Keep confirmations and changes to doodle attribution as separate writes.
    let renames = rename ? [rename] : []
    const claims = next.exits.map(({ id }) => id).filter(id => !givenExitIds.current.has(id))
    for (const id of claims) givenExitIds.current.add(id)
    if (!boundary && pending.length > 0 && !pending.at(-1)?.boundary) {
      const prior = pending.pop()!
      renames = joinRenames(prior.renames ?? [], renames)
      claims.push(...prior.claims)
    }
    pending.push({ placement: next, confirm, boundary, restorePass, claims, ...(renames.length ? { renames } : {}) })
    if (!queue.running) {
      const running = flush()
      queue.task = running
      holdRoomSave(running)
    }
    return true
  }

  useEffect(() => {
    const current = latest.current
    const refreshed = refreshBoxWalls(current, initial.wallSets)
    if (refreshed !== current) edit(refreshed)
  }, [initial.placement])

  const [wallChange, setWallChange] = useState('')
  const wallRequest = useRef(0)
  async function checkWalls(apply: boolean) {
    const request = ++wallRequest.current
    try {
      const result = await window.wb.makerRoomWalls(gameId, name, initial.wallRevision)
      if (request !== wallRequest.current) return
      if (!result) return setWallChange('')
      if (!apply) return setWallChange('벽 세트가 바뀌었습니다. 배치와 되돌리기 기록은 그대로 둡니다.')
      const { wallRevision, wallSetProblems } = result
      const wallSets = { ...result.wallSets }
      for (const id of Object.keys(wallRevision?.hashes ?? {})) wallSets[id] ??= initial.wallSets[id]
      const drawn = drawing()
      const placements = [
        { label: '현재 배치', placement: latest.current },
        ...(drawn ? [{ label: '그리는 중', placement: drawn }] : []),
        ...history.current.undo.map(({ placement }) => ({ label: '되돌리기', placement })),
        ...history.current.redo.map(({ placement }) => ({ label: '다시 하기', placement }))
      ]
      for (const { label, placement } of placements) {
        const problem = wallReloadProblem(placement, initial.wallSets, wallSets)
        if (problem) return setWallChange(`${label} · ${problem} · 기존 그림 유지 · 벽 세트나 배치를 고친 뒤 다시 읽으세요.`)
      }
      // Pending saves can use this revision only after every retained placement passed the check.
      save.current.wallRevision = wallRevision
      onWalls({ wallSets, wallRevision, wallSetProblems })
      const room = latest.current
      const used = usedWallNames(room.walls, room.version === 3 ? room.heightFaces : undefined)
      if ([...used].some(id => initial.wallRevision?.hashes[id] !== wallRevision?.hashes[id])) {
        onArtChanged()
      }
      setWallChange('')
    } catch (error) {
      if (request === wallRequest.current) setWallChange(errorText(error))
    }
  }
  useEffect(() => {
    if (!wallView(initial.settings.view)) return
    const refresh = () => void checkWalls(false)
    const remove = window.wb.onChanged(event => {
      if (event.gameId === gameId && (event.scope === 'assets' || event.scope === 'maker')) refresh()
    })
    window.addEventListener('focus', refresh)
    return () => {
      wallRequest.current++
      window.removeEventListener('focus', refresh)
      remove()
    }
  }, [gameId, name, initial.wallRevision])

  async function recover(draft: string, choice?: RoomRecoveryChoice) {
    if (hasDuplicateExits) return
    setRecovering(true)
    setNotice('')
    try { await onRecover(draft, choice) }
    catch (error) {
      setNotice(errorText(error))
      if (!choice) setUnreadableDraft(draft)
    } finally { setRecovering(false) }
  }

  function remember() {
    history.current.undo = [...history.current.undo.slice(-39), { placement: latest.current, keptPropCount }]
    history.current.redo = []
  }
  async function undoOrRedo(direction: 'undo' | 'redo') {
    const next = history.current[direction].at(-1)
    if (!next) return
    const { playerChange, doorReturns } = next
    if (doorReturns) {
      // What is still being saved may join the doors again.
      await flushRoomSaves()
      const step = (way: 'undo' | 'redo') => window.wb.makerDoorReturnsStep(gameId, doorReturns, way)
      const result = await whileChangingRooms(() => step(direction))
      if (!result) return
      if (!stepRoom(direction, next)) return void step(direction === 'undo' ? 'redo' : 'undo')
      setPlayerNote(doorReturnsNote(result, direction === 'undo'))
      return
    }
    if (!playerChange) return void stepRoom(direction, next)
    const step = (way: 'undo' | 'redo') => window.wb.makerPlayerChangeStep(gameId, playerChange, way)
    const result = await whileChangingRooms(() => step(direction))
    if (!result) return
    if (!stepRoom(direction, next)) return void step(direction === 'undo' ? 'redo' : 'undo')
    setPlayerNote(playerChangeNote(result, direction === 'undo'))
  }
  async function whileChangingRooms<T extends { ok: true }>(run: () => Promise<T | { ok: false; message: string }>): Promise<T | null> {
    cancelPointerEdit()
    setChangingPlayer(true)
    setPlayerNote(null)
    try {
      const result = await run()
      if (result.ok) return result
      setPlayerNote({ text: result.message, warning: true })
    } catch (error) { setPlayerNote({ text: errorText(error), warning: true }) }
    finally { setChangingPlayer(false) }
    return null
  }
  function stepRoom(direction: 'undo' | 'redo', next: HistoryEntry): boolean {
    const { passCheck: _passCheck, ...previous } = next.placement
    const current = latest.current
    const savedPass = new Map(current.passEdits.map((cell) => [mapCellKey(cell), cell.pass]))
    const resized = current.size.join() !== previous.size.join() ||
      JSON.stringify(current.resizeChanges) !== JSON.stringify(previous.resizeChanges)
    const doodleBlocks = previous.doodleApplied?.pass ?? []
    const addsDoodleBlock = !resized && doodleBlocks.some((cell) => savedPass.get(mapCellKey(cell)) !== 'block')
    const restorePass = resized ? [] : doodleBlocks.flatMap((cell) => {
      const pass = savedPass.get(mapCellKey(cell))
      return pass && pass !== 'block' ? [{ ...cell, pass }] : []
    })
    const checksPass = !!current.passCheck || resized || addsDoodleBlock
    const confirmed = confirmedPass.current
    const restore = checksPass && !addsDoodleBlock && !!confirmed && previous.pass.length === confirmed.length &&
      previous.pass.every((row, index) => row === confirmed[index])
    return edit(checksPass && !restore ? { ...previous, passCheck: 'needed' } : previous, restore, () => {
      history.current[direction].pop()
      history.current[direction === 'undo' ? 'redo' : 'undo'].push({ placement: current, keptPropCount, playerChange: next.playerChange, doorReturns: next.doorReturns })
      onStepped()
    }, next.keptPropCount, restorePass)
  }

  async function replaceRoomPlayer(from: string[], to: string, everyRoom: boolean) {
    if (isLocked()) return
    const result = await whileChangingRooms(() => window.wb.makerPlayerChange(gameId, { room: name, from, to, everyRoom }))
    if (!result) return
    const current = latest.current
    const replaced = edit({ ...current, actors: current.actors.map((actor) => actor.tag === 'player' && from.includes(actor.asset)
      ? { ...actor, asset: to, scale: initial.actors[to]?.gameScale ?? actor.scale } : actor) }, false, () => {
      history.current.undo = [...history.current.undo.slice(-39), { placement: current, keptPropCount, playerChange: result.id }]
      history.current.redo = []
    })
    if (!replaced) return void window.wb.makerPlayerChangeStep(gameId, result.id, 'undo')
    setPlayerNote(playerChangeNote(result))
  }

  /** 「여기서 게임 끝」: the door's ways, the ways back to it and its reward go, and one step brings them all back. */
  async function endAtExit(id: string, end: boolean) {
    if (isLocked()) return
    const ended = (current: RoomPlacement): RoomPlacement => ({ ...current, exits: current.exits.map((entry) => {
      if (entry.id !== id) return entry
      const { end: _end, link: _link, moreLinks: _more, reward: _reward, ...rest } = entry
      return end ? { ...rest, end: true as const } : rest
    }) })
    const links = end ? exitLinks(latest.current.exits.find((entry) => entry.id === id) ?? {}) : []
    if (!links.length) return void updatePlacement(ended(latest.current))
    setExitLinkNotice([])
    // A link still being saved would put its way back after this took it off.
    await flushRoomSaves()
    const result = await whileChangingRooms(() => window.wb.makerDoorReturns(gameId, { room: name, exit: id }, links))
    if (!result) return
    const current = latest.current
    const changed = edit(ended(current), false, () => {
      history.current.undo = [...history.current.undo.slice(-39), { placement: current, keptPropCount, doorReturns: result.id }]
      history.current.redo = []
    })
    if (!changed) return void window.wb.makerDoorReturnsStep(gameId, result.id, 'undo')
    setPlayerNote(doorReturnsNote(result))
  }

  function confirmPass() {
    const { passCheck, ...confirmed } = latest.current
    if (passCheck) edit(confirmed, true, () => { confirmedPass.current = confirmed.pass })
  }

  /** Wait for the working file to hold the newest edit. False when saving is stuck. */
  async function settled(): Promise<boolean> {
    await flushRoomSaves()
    return !save.current.running && !save.current.blocked && !save.current.pending.length
  }
  async function waitForSource() {
    const queue = save.current
    while (queue.running) await queue.task
    if (queue.blocked || queue.pending.length) throw new Error(queue.blocked?.message ?? '방 저장 중 · 저장을 마친 뒤 다시 시도하세요.')
  }

  /** Goes on from the room as it was put into the game. `onOtherLayout`: it is not the one edited here, so nothing of it is picked. */
  function adopt(room: RoomSnapshot, onOtherLayout: () => void) {
    const next = room.placement
    if (editableLayout(latest.current) !== editableLayout(next)) {
      history.current = { undo: [], redo: [] }
      onOtherLayout()
    }
    latest.current = next
    save.current.base = next
    save.current.revision = room.revision
    save.current.motionNames = room.motionNames
    setMap(next)
    save.current.wallRevision = room.wallRevision
  }
  /** The room can no longer be saved from here: it has to be read again. */
  function stop(message: string) {
    save.current.blocked = { message, draft: '' }
    setFailure(save.current.blocked)
  }

  return {
    map, setMap, latest, save, saving, failure, history, confirmedPass, givenExitIds, heldExitIds, nextRename, keptPropCount,
    duplicateExits, hasDuplicateExits, checkedEdit, edit, remember, undoOrRedo, confirmPass, settled, waitForSource, adopt, stop,
    replaceRoomPlayer, endAtExit, changingPlayer, playerNote, setPlayerNote, exitLinkNotice, setExitLinkNotice, linkWarning, setLinkWarning,
    wallChange, checkWalls, recovering, unreadableDraft, recover
  }
}
