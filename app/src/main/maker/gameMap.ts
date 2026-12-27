import { STANDIN_ENEMY, STANDIN_ITEM, standinName } from '../../shared/maker/standin'
// 게임 지도: reads every room for the map and writes what was dragged on it. workbench-rooms.json keeps where the
// rooms stand and a start room that is not in the game yet; all else goes into the rooms themselves.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { arrangeRooms, freePlace, separateRooms, type GameMap, type GameMapEdit, type GameMapEnd, type GameMapResult, type GameMapRoom } from '../../shared/maker/gameMap'
import { actorEndsGame, canEndGame, endsGame, exitLinks, mapCanvas, mapCellAt, MAX_MORE_LINKS, roomItemNames, type MapExit, type RoomExitLink } from '../../shared/maker/map'
import type { DoorReturns, DoorReturnsResult } from '../../shared/contracts/maker'
import type { Point } from '../../shared/maker/projection'
import { roomCellFoot, roomExitNames, roomNextOrder, snapSideRoomFoot, type RoomPlacement } from '../../shared/maker/room'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { registeredAssets } from '../assets/scan'
import { writeFileAtomic, writeJsonAtomic } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { editMapRoom, incomingRoomLinks, inRooms, mapRooms } from './roomEditor'
import { gameClearColor } from './projectScreen'
import { mainSceneChosen, sceneRoom, startSceneOf } from './roomMainScene'

const FILE = 'workbench-rooms.json'
/** Shown for a room that has no size yet. */
const UNKNOWN_SIZE: Point = [640, 360]
const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)
const point = (value: unknown): value is Point => Array.isArray(value) && value.length === 2 && value.every(Number.isSafeInteger)

interface Saved { version: 1; rooms: Record<string, unknown>; start?: string }

function readSaved(game: string): Saved {
  const file = resolveInside(game, FILE)
  if (!existsSync(file)) return { version: 1, rooms: {} }
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.rooms) || (raw.start !== undefined && (typeof raw.start !== 'string' || !ASSET_NAME.test(raw.start)))) {
    throw new Error('형식이 다릅니다.')
  }
  return raw as unknown as Saved // Checked above; other keys are kept as they are.
}

const brokenMap = (error: unknown): string => `${FILE}을 읽을 수 없어 방을 저절로 늘어놓았습니다. 옮긴 자리는 저장되지 않습니다. ${errorMessage(error)}`

/** One change of the map: each file as it was and as it became. null: no file. */
type Change = { room?: string; file: string; before: string | null; after: string | null }[]
const history = new Map<string, { undo: Change[]; redo: Change[] }>()
const historyOf = (game: string) => history.get(game) ?? { undo: [], redo: [] }
const contents = (file: string): string | null => existsSync(file) ? readFileSync(file, 'utf8') : null

function writeSaved(game: string, saved: Saved): Change {
  const file = resolveInside(game, FILE)
  const before = contents(file)
  writeJsonAtomic(file, saved)
  return [{ file, before, after: contents(file) }]
}

/** Everything the map shows. Reads only. */
export function readGameMap(game: string, screen: Point): GameMap {
  let saved: Saved = { version: 1, rooms: {} }
  let problem: string | undefined
  try { saved = readSaved(game) } catch (error) { problem = brokenMap(error) }
  const { assets } = registeredAssets(game)
  const titles = new Map(assets.map(({ name, title }) => [name, title]))
  titles.set(STANDIN_ENEMY, standinName(STANDIN_ENEMY))
  const rooms = mapRooms(game, assets).map(({ name, title, settings, inGame, layout, picture, problem }): GameMapRoom => {
    const doorNames = layout ? roomExitNames(layout) : []
    return {
      name, title, inGame, size: settings ? mapCanvas(layout ?? settings) : UNKNOWN_SIZE, view: settings?.view ?? 'side',
      layout: layout && {
        doors: layout.exits.map((exit, index) => ({
          id: exit.id, name: doorNames[index], at: roomCellFoot(layout, exit.cell), links: exitLinks(exit).map(({ room, exit: to }) => ({ room, ...(to !== undefined && { exit: to }) })),
          ...(exit.opens && { opens: exit.opens }), ...(exit.reward && { reward: exit.reward }), ...(endsGame(exit) && { end: true as const })
        })),
        heroes: [...layout.actors].filter(({ tag }) => tag === 'player').sort((a, b) => a.order - b.order).map(({ asset, at }) => ({ asset, at })),
        ...(layout.rest && { rest: layout.rest }),
        ...(layout.actors.some(({ tag }) => canEndGame(tag)) && { hasEnemies: true as const }),
        characters: [...new Set(layout.actors.filter(({ tag }) => tag !== 'player').map(({ asset }) => asset))].map((asset) => ({ name: asset, title: titles.get(asset) ?? asset })),
        ...(layout.actors.some(actorEndsGame) && { ends: layout.actors.filter(actorEndsGame).map(({ asset, at }) => ({ title: titles.get(asset) ?? asset, at })) }),
        ...(roomItemNames(layout).has(STANDIN_ITEM) && { standinItem: true as const }),
        pass: layout.pass
      },
      ...(layout?.backdrop && { backdrop: layout.backdrop }), ...(picture && { picture }), ...(problem && { problem })
    }
  })
  const scene = startSceneOf(game)
  const main = scene === null ? null : sceneRoom(scene)?.room
  const pending = saved.start !== undefined && saved.start !== main && rooms.some(({ name }) => name === saved.start) ? saved.start : undefined
  // Without a main scene the first 「해 보기」 starts in a room that has the hero.
  const start = pending ?? main ?? (scene === null ? rooms.find(({ layout }) => layout?.heroes.length)?.name : undefined)
  const { undo, redo } = historyOf(game)
  return {
    rooms, screen, clearColor: gameClearColor(game), canUndo: undo.length > 0, canRedo: redo.length > 0,
    positions: Object.fromEntries(Object.entries(saved.rooms).filter((entry): entry is [string, Point] => point(entry[1]))),
    start: start === undefined ? null : { room: start, ...(pending !== undefined && { pending: true as const }) },
    ...(scene !== null && !main && { ownScene: scene }),
    items: assets.filter(({ kind, hasPictures }) => kind === 'item' && hasPictures).map(({ name, title }) => ({ name, title })),
    ...(problem && { problem })
  }
}

/** The game's own small map reads the same file: once a room that grew is in the game, the rooms it lies over are moved there too. */
export function settleRoomPlaces(game: string): void {
  let saved: Saved
  // The map says so itself when its file cannot be read.
  try { saved = readSaved(game) } catch { return }
  const places = Object.fromEntries(Object.entries(saved.rooms).filter((entry): entry is [string, Point] => point(entry[1])))
  const sizes = new Map(mapRooms(game).flatMap(({ name, settings, layout }): [string, Point][] => settings ? [[name, mapCanvas(layout ?? settings)]] : []))
  const apart = separateRooms(places, sizes)
  if (Object.keys(places).some((name) => apart[name].join() !== places[name].join())) writeSaved(game, { ...saved, rooms: { ...saved.rooms, ...apart } })
}

/** The start room waiting for its rooms to go into the game, or undefined. */
export function pendingStartRoom(game: string): string | undefined {
  try { return readSaved(game).start } catch { return undefined }
}

/** After 「해 보기」 wrote the main scene. */
export function clearPendingStart(game: string): void {
  const { start, ...saved } = readSaved(game)
  if (start !== undefined) writeSaved(game, saved)
}

const sameLink = (a: RoomExitLink, b: RoomExitLink) => a.room === b.room && a.exit === b.exit

function setLinks(exit: MapExit, links: RoomExitLink[]): void {
  const [link, ...more] = links
  if (link) exit.link = link
  else delete exit.link
  if (more.length) exit.moreLinks = more.map((entry) => ({ ...entry, exit: entry.exit! }))
  else delete exit.moreLinks
}

function doorOf(placement: RoomPlacement, id: string): MapExit {
  const exit = placement.exits.find((entry) => entry.id === id)
  if (!exit) throw new Error('그 문이 방에 없습니다. 지도를 다시 읽었습니다.')
  return exit
}

function addWay(exit: MapExit, link: RoomExitLink): void {
  // A way still waiting for its door is the one being drawn now.
  const links = exitLinks(exit).filter((entry) => !(entry.room === link.room && entry.exit === undefined))
  if (links.some((entry) => sameLink(entry, link))) return
  if (links.length > MAX_MORE_LINKS) throw new Error(`한 문에서 갈 수 있는 방은 ${MAX_MORE_LINKS + 1}개까지입니다.`)
  if (links.some(({ exit: to }) => to === undefined)) throw new Error('도착할 문을 고르지 않은 연결이 있습니다. 그 연결을 먼저 떼세요.')
  delete exit.end
  setLinks(exit, [...links, link])
}

type DoorGround = Pick<RoomPlacement, 'size' | 'view' | 'pass' | 'walls' | 'exits'>

/** Whether a cell can take a new door: walkable, with a floor under it in side rooms. */
function openForDoor({ view, pass, walls, exits }: DoorGround): (x: number, y: number) => boolean {
  const used = new Set(exits.map(({ cell }) => cell.join()))
  return (x, y) => pass[y][x] === '.' && !walls[y][x] && !used.has(`${x},${y}`) && (view !== 'side' || ['#', '='].includes(pass[y + 1]?.[x] ?? ''))
}

function addDoor({ view, exits }: DoorGround, cell: Point, reserved: string[]): string {
  let number = 1
  while (exits.some(({ id }) => id === `exit_${number}`) || reserved.includes(`exit_${number}`)) number++
  exits.push({ id: `exit_${number}`, cell, ...(view === 'side' && { tall: true as const }) })
  return `exit_${number}`
}

/** The free door nearest the side a line was dropped on, or a new one at the edge there. */
function doorAt(placement: RoomPlacement, end: GameMapEnd, reserved: string[]): string {
  if ('exit' in end) return doorOf(placement, end.exit).id
  const [cols, rows] = placement.size
  const left = end.side === 'left'
  const onSide = (x: number) => (x < cols / 2) === left
  const here = placement.exits.find((exit) => onSide(exit.cell[0]) && !exitLinks(exit).length && !exit.end)
  if (here) return here.id
  const open = openForDoor(placement)
  const columns = Array.from({ length: cols }, (_, index) => left ? index : cols - 1 - index)
  const lines = Array.from({ length: rows }, (_, index) => index)
    .sort((a, b) => placement.view === 'side' ? b - a : Math.abs(a - rows / 2) - Math.abs(b - rows / 2))
  for (const x of columns) {
    if (!onSide(x)) break
    const y = lines.find((row) => open(x, row))
    if (y === undefined) continue
    return addDoor(placement, [x, y], reserved)
  }
  throw new Error('이쪽에는 문을 놓을 자리가 없습니다. 원하는 문에 직접 잇거나 방을 열어 문을 놓으세요.')
}

/** Where feet dropped at `at` stand: the floor below in side rooms, the nearest open cell elsewhere. */
function standAt(placement: RoomPlacement, at: Point): Point {
  const [width, height] = mapCanvas(placement)
  const dropped: Point = [Math.min(width - 1, Math.max(0, Math.round(at[0]))), Math.min(height - 1, Math.max(0, Math.round(at[1])))]
  if (placement.view === 'side') {
    const x = Math.floor(dropped[0] / placement.tileSize)
    if (placement.pass.some((row) => row[x] === '#' || row[x] === '=')) {
      const below = snapSideRoomFoot(placement, dropped, [-1, -1])
      return below[0] >= 0 ? below : snapSideRoomFoot(placement, [dropped[0], 0], dropped)
    }
  }
  const cell = mapCellAt(placement, ...dropped)
  if (placement.view !== 'side' && cell && placement.pass[cell[1]][cell[0]] === '.') return dropped
  const cells = placement.pass.flatMap((row, y) => [...row].flatMap((pass, x): Point[] => {
    if (pass !== '.' || (placement.view === 'side' && !['#', '='].includes(placement.pass[y + 1]?.[x] ?? ''))) return []
    return [roomCellFoot(placement, [x, y])]
  }))
  const far = ([x, y]: Point) => Math.hypot(x - dropped[0], y - dropped[1])
  const [nearest] = cells.sort((a, b) => far(a) - far(b))
  if (!nearest) throw new Error('이 방에는 설 자리가 없습니다.')
  return nearest
}

export const START_CHOSEN = (scene: string): string => `게임 시작 장면을 직접 정해 두었습니다(${scene}).`

function edit(game: string, map: GameMap, request: Exclude<GameMapEdit, { kind: 'undo' } | { kind: 'redo' }>): Change | { chosen: string } {
  const changes: Change = []
  const room = (name: string, change: (placement: RoomPlacement) => void) => {
    const done = editMapRoom(game, name, change)
    if (done) changes.push(done)
  }
  /** The other side of ways just taken off a door, where it is still there. */
  const cutBack = (gone: RoomExitLink[], from: { room: string; exit: string }) => {
    for (const { room: name, exit: id } of gone) {
      if (id === undefined || !map.rooms.some((entry) => entry.name === name && entry.layout?.doors.some((door) => door.id === id))) continue
      room(name, (placement) => {
        const exit = doorOf(placement, id)
        setLinks(exit, exitLinks(exit).filter((link) => link.room !== from.room || link.exit !== from.exit))
      })
    }
  }
  const titleOf = (name: string) => map.rooms.find((entry) => entry.name === name)?.title ?? name
  const back = () => { for (const { file, before } of changes.reverse()) if (before !== null) writeFileAtomic(file, Buffer.from(before)) }
  try {
    switch (request.kind) {
      case 'place': {
        const saved = readSaved(game)
        if (!Object.entries(request.rooms).every(([name, at]) => ASSET_NAME.test(name) && point(at))) throw new Error('방의 자리를 읽을 수 없습니다.')
        return writeSaved(game, { ...saved, rooms: { ...saved.rooms, ...request.rooms } })
      }
      case 'link': {
        const { from, to } = request
        if (from.room === to.room) throw new Error('같은 방의 문끼리는 이을 수 없습니다.')
        let exit = ''
        const reserved = 'exit' in to ? [] : incomingRoomLinks(game, to.room).map((link) => link.to)
        room(to.room, (placement) => {
          exit = doorAt(placement, to, reserved)
          addWay(doorOf(placement, exit), { room: from.room, exit: from.exit, roomTitle: titleOf(from.room) })
        })
        room(from.room, (placement) => addWay(doorOf(placement, from.exit), { room: to.room, exit, roomTitle: titleOf(to.room) }))
        return changes
      }
      case 'unlink': {
        const { from, to } = request
        const gone: RoomExitLink[] = []
        room(from.room, (placement) => {
          const exit = doorOf(placement, from.exit)
          gone.push(...exitLinks(exit).filter((link) => !to || (link.room === to.room && link.exit === to.exit)))
          setLinks(exit, exitLinks(exit).filter((link) => !gone.includes(link)))
        })
        cutBack(gone, from)
        return changes
      }
      case 'opens':
        room(request.room, (placement) => {
          const exit = doorOf(placement, request.exit)
          delete exit.switch
          if (request.opens) exit.opens = request.opens
          else delete exit.opens
        })
        return changes
      case 'reward':
        room(request.room, (placement) => {
          const exit = doorOf(placement, request.exit)
          if (request.reward) exit.reward = request.reward
          else delete exit.reward
        })
        return changes
      case 'end': {
        const gone: RoomExitLink[] = []
        room(request.room, (placement) => {
          const exit = doorOf(placement, request.exit)
          if (!request.end) { delete exit.end; return }
          gone.push(...exitLinks(exit))
          setLinks(exit, [])
          delete exit.reward
          exit.end = true
        })
        cutBack(gone, request)
        return changes
      }
      case 'rest': {
        const { at, from } = request
        room(request.room, (placement) => {
          if (at) placement.rest = standAt(placement, at)
          else delete placement.rest
        })
        if (from !== undefined && from !== request.room) room(from, (placement) => { delete placement.rest })
        return changes
      }
      case 'remove-hero':
        room(request.room, (placement) => { placement.actors = placement.actors.filter(({ tag }) => tag !== 'player') })
        return changes
      case 'start': {
        const scene = startSceneOf(game)
        const moves = map.start?.room !== request.room
        if (moves && scene !== null && mainSceneChosen(game) && !request.replaceChosen) return { chosen: scene }
        const from = map.start?.room
        const heroAt = (name: string | undefined) => map.rooms.find((entry) => entry.name === name)?.layout?.heroes[0]
        const source = heroAt(request.room) ? request.room : heroAt(from) ? from : map.rooms.find(({ layout }) => layout?.heroes.length)?.name
        let hero: RoomPlacement['actors'][number] | undefined
        let feet: Point | undefined
        if (source !== undefined && source !== request.room) {
          room(source, (placement) => {
            hero = placement.actors.filter(({ tag }) => tag === 'player').sort((a, b) => a.order - b.order)[0]
            feet = placement.feet[hero.asset]
            placement.actors = placement.actors.filter((actor) => actor !== hero)
          })
        } else if (from !== undefined && from !== request.room && heroAt(from)) {
          room(from, (placement) => { placement.actors = placement.actors.filter(({ tag }) => tag !== 'player') })
        }
        room(request.room, (placement) => {
          const own = placement.actors.filter(({ tag }) => tag === 'player').sort((a, b) => a.order - b.order)[0]
          if (own) {
            if (request.at) own.at = standAt(placement, request.at)
            return
          }
          if (!hero) throw new Error('게임에 놓은 주인공이 없습니다. 방을 열어 주인공을 먼저 놓으세요.')
          const order = roomNextOrder(placement)
          placement.actors.push({ ...hero, at: standAt(placement, request.at ?? [mapCanvas(placement)[0] / 4, 0]), order })
          if (feet && !Object.hasOwn(placement.feet, hero.asset)) placement.feet[hero.asset] = feet
          if (placement.nextOrder !== undefined) placement.nextOrder = order + 1
        })
        if (moves) {
          const { start: _, ...saved } = readSaved(game)
          const main = scene === null ? undefined : sceneRoom(scene)?.room
          if (main !== request.room) changes.push(...writeSaved(game, { ...saved, start: request.room }))
          else if (pendingStartRoom(game) !== undefined) changes.push(...writeSaved(game, saved))
        }
        return changes
      }
    }
  } catch (error) {
    back()
    throw error
  }
}

function step(game: string, kind: 'undo' | 'redo'): void {
  const log = historyOf(game)
  const change = log[kind].at(-1)
  if (!change) return
  const [now, then] = kind === 'undo' ? ['after', 'before'] as const : ['before', 'after'] as const
  inRooms(game, [...new Set(change.flatMap(({ room }) => room ?? []))], () => {
    if (change.some((entry) => contents(entry.file) !== entry[now])) {
      history.delete(game)
      throw new Error('그 사이 방이 바뀌어 되돌릴 수 없습니다.')
    }
    for (const entry of change) {
      const text = entry[then]
      if (text === null) rmSync(entry.file)
      else writeFileAtomic(entry.file, Buffer.from(text))
    }
  })
  log[kind].pop()
  log[kind === 'undo' ? 'redo' : 'undo'].push(change)
}

export function editGameMap(game: string, request: GameMapEdit, screen: Point): GameMapResult {
  try {
    if (request.kind === 'undo' || request.kind === 'redo') step(game, request.kind)
    else {
      const change = edit(game, readGameMap(game, screen), request)
      if ('chosen' in change) return { ok: false, message: START_CHOSEN(change.chosen), chosen: change.chosen }
      if (change.length) history.set(game, { undo: [...historyOf(game).undo, change].slice(-50), redo: [] })
    }
    return { ok: true, map: readGameMap(game, screen) }
  } catch (error) { return { ok: false, message: errorMessage(error) } }
}

/** The ways back that 「여기서 게임 끝」 took off doors of other rooms while the door itself is open in its editor. */
const cut = new Map<string, { from: { room: string; exit: string }; links: RoomExitLink[]; taken: { room: string; exit: string; link: RoomExitLink; index: number }[] }>()

function takeReturns(game: string, id: string, from: { room: string; exit: string }, links: RoomExitLink[]): DoorReturns {
  const taken: NonNullable<ReturnType<typeof cut.get>>['taken'] = []
  const skipped: string[] = []
  for (const { room, exit, roomTitle } of links) {
    if (exit === undefined || room === from.room) continue
    try {
      editMapRoom(game, room, (placement) => {
        const door = placement.exits.find((entry) => entry.id === exit)
        const index = door ? exitLinks(door).findIndex((link) => sameLink(link, from)) : -1
        if (!door || index < 0) return
        taken.push({ room, exit, link: exitLinks(door)[index], index })
        setLinks(door, exitLinks(door).filter((_, at) => at !== index))
      })
    } catch { skipped.push(roomTitle ?? room) }
  }
  cut.set(id, { from, links, taken })
  return { id, rooms: new Set(taken.map(({ room }) => room)).size, skipped }
}

export function cutDoorReturns(game: string, from: { room: string; exit: string }, links: RoomExitLink[]): DoorReturnsResult {
  try { return { ok: true, ...takeReturns(game, randomUUID(), from, links) } } catch (error) { return { ok: false, message: errorMessage(error) } }
}

export function stepDoorReturns(game: string, id: string, direction: 'undo' | 'redo'): DoorReturnsResult {
  const entry = cut.get(id)
  if (!entry) return { ok: false, message: '돌아오는 길을 뗀 기록이 없어 되돌릴 수 없습니다.' }
  if (direction === 'redo') return { ok: true, ...takeReturns(game, id, entry.from, entry.links) }
  const skipped: string[] = []
  for (const { room, exit, link, index } of [...entry.taken].reverse()) {
    try {
      editMapRoom(game, room, (placement) => {
        const door = doorOf(placement, exit)
        const links = exitLinks(door)
        if (links.some((entry) => sameLink(entry, link))) return
        if (door.end || links.length > MAX_MORE_LINKS) throw new Error('그 사이 문이 바뀌었습니다.')
        setLinks(door, links.toSpliced(index, 0, link))
      })
    } catch { skipped.push(entry.links.find((to) => to.room === room)?.roomTitle ?? room) }
  }
  return { ok: true, id, rooms: new Set(entry.taken.map(({ room }) => room)).size - skipped.length, skipped }
}

type Side = 'left' | 'right' | 'top' | 'bottom'
const SIDES: readonly Side[] = ['left', 'right', 'top', 'bottom']
const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }
/** Cells kept between two doors, so stepping through one does not touch the next. */
const DOOR_GAP = 3

/** Cells between a cell and that side of the room. */
const fromSide = ([cols, rows]: Point, [x, y]: Point, side: Side): number => ({ left: x, right: cols - 1 - x, top: y, bottom: rows - 1 - y })[side]
const doorSide = ({ size, view }: DoorGround, cell: Point): Side => (view === 'side' ? SIDES.slice(0, 2) : [...SIDES])
  .sort((a, b) => fromSide(size, cell, a) - fromSide(size, cell, b))[0]

/** A door for a way out on that side: one there that leads nowhere yet, or the cell for a new one. A side room gets one door on each side of a
 * floor: a door takes whoever touches it, so a second would stand in the way of the first. */
function planDoor(ground: DoorGround, side: Side): { id: string } | { cell: Point } | null {
  const free = ground.exits.find((exit) => !exitLinks(exit).length && !exit.end && doorSide(ground, exit.cell) === side)
  if (free) return { id: free.id }
  const [cols, rows] = ground.size
  const open = openForDoor(ground)
  const upright = side === 'left' || side === 'right'
  const middle = ([x, y]: Point) => upright ? Math.abs(y - rows / 2) : Math.abs(x - cols / 2)
  const cells = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x): Point => [x, y])).flat()
    .filter((cell) => doorSide(ground, cell) === side && open(...cell))
    .sort((a, b) => fromSide(ground.size, a, side) - fromSide(ground.size, b, side) || (ground.view === 'side' ? b[1] - a[1] : middle(a) - middle(b)))
  const apart = ([x, y]: Point) => ground.exits.every(({ cell }) => Math.max(Math.abs(cell[0] - x), Math.abs(cell[1] - y)) > DOOR_GAP)
  if (ground.view !== 'side') {
    const cell = cells.find(apart)
    return cell ? { cell } : null
  }
  const [cell] = cells
  const taken = cell && ground.exits.some((exit) => doorSide(ground, exit.cell) === side && exit.cell[1] === cell[1])
  return cell && !taken && apart(cell) ? { cell } : null
}

/** `opens`: how the door of the first room opens, set only on a door that has no such rule yet. */
type DoorPair = readonly [string, string, MapExit['opens']?]
/** A room about to be made. `layout` is given while it has no folder yet. */
export interface AddedRoom { name: string; size: Point; at?: Point; layout?: RoomPlacement }

/** Where new rooms go on the map and where the doors asked for go. `left`: the doors that find no place. Writes nothing, so what is shown
 * before the rooms are made is what is made. */
export function planAddedRooms(game: string, map: GameMap, added: readonly AddedRoom[], doors: readonly DoorPair[]) {
  const names = new Set(added.map(({ name }) => name))
  const sizes = new Map([...map.rooms, ...added].map(({ name, size }) => [name, size]))
  const at = arrangeRooms({ ...map, rooms: map.rooms.filter(({ name }) => !names.has(name)) })
  for (const { name, size, at: wanted } of added) {
    if (!wanted) continue
    const others = Object.entries(at).map(([other, place]) => ({ at: place, size: sizes.get(other)! }))
    const covered = others.some((other) => [0, 1].every((axis) => wanted[axis] < other.at[axis] + other.size[axis] && other.at[axis] < wanted[axis] + size[axis]))
    at[name] = covered ? freePlace(wanted, size, others) : wanted
  }

  const layouts = new Map([...mapRooms(game), ...added.filter(({ layout }) => layout)].map(({ name, layout }) => [name, layout && structuredClone(layout)]))
  const reserved = new Map(map.rooms.map(({ name }) => [name, doors.some((pair) => pair.includes(name)) ? incomingRoomLinks(game, name).map(({ to }) => to) : []]))
  const changes = new Map<string, { cell?: Point; id: string; link: RoomExitLink; opens?: MapExit['opens'] }[]>()
  /** The side of `from` that faces `to`. */
  const facing = (from: string, to: string, first: boolean): Side => {
    if (!at[from] || !at[to]) return first ? 'right' : 'left'
    const [x, y] = [0, 1].map((axis) => {
      const [a, b] = [sizes.get(from)![axis], sizes.get(to)![axis]]
      return (at[to][axis] + b / 2 - at[from][axis] - a / 2) / (a + b)
    })
    if (layouts.get(from)?.view !== 'side' && Math.abs(y) > Math.abs(x)) return y < 0 ? 'top' : 'bottom'
    return x === 0 ? first ? 'right' : 'left' : x < 0 ? 'left' : 'right'
  }
  const join = ([a, b, opens]: DoorPair, anySide: boolean): boolean => {
    const ends = [[a, b, true], [b, a, false]] as const
    const picked = ends.map(([from, to, first]) => {
      const ground = layouts.get(from)
      if (!ground) return null
      const side = facing(from, to, first)
      for (const next of anySide ? [side, OPPOSITE[side], ...ground.view === 'side' ? [] : SIDES] : [side]) {
        const door = planDoor(ground, next)
        if (door) return { ground, door }
      }
      return null
    })
    if (!picked[0] || !picked[1]) return false
    const ids = picked.map((end, index) => 'id' in end!.door ? end!.door.id : addDoor(end!.ground, end!.door.cell, reserved.get(ends[index][0]) ?? []))
    ends.forEach(([from, to], index) => {
      const { ground, door } = picked[index]!
      const link = { room: to, exit: ids[1 - index] }
      addWay(ground.exits.find(({ id }) => id === ids[index])!, link)
      changes.set(from, [...changes.get(from) ?? [], { ...('cell' in door && { cell: door.cell }), id: ids[index], link, ...(opens && index === 0 && { opens }) }])
    })
    return true
  }
  // Doors that fit on the sides facing each other come first; the rest take what is left.
  const left = doors.filter((pair) => !join(pair, false)).filter((pair) => !join(pair, true))
  return { at, changes, left }
}

/** What a set of new rooms brings to the map: where they stand, the room the game starts in and the doors asked for, all in one step to undo.
 * Doors a room has stay as they are. `problem`: why the places could not be kept. */
export function addRoomsToMap(game: string, screen: Point, { made, start, doors }: {
  made: readonly { name: string; at?: Point }[]; start?: string; doors: readonly DoorPair[]
}): { left: DoorPair[]; problem?: string } {
  const map = readGameMap(game, screen)
  const titleOf = (name: string) => map.rooms.find((room) => room.name === name)?.title ?? name
  const { at, changes, left } = planAddedRooms(game, map, made.map((room) => ({ ...room, size: map.rooms.find(({ name }) => name === room.name)!.size })), doors)
  const written: Change = []
  try {
    for (const [name, added] of changes) {
      const done = editMapRoom(game, name, (placement) => {
        for (const { cell, id, link, opens } of added) {
          if (cell) placement.exits.push({ id, cell, ...(placement.view === 'side' && { tall: true as const }) })
          const door = doorOf(placement, id)
          addWay(door, { ...link, roomTitle: titleOf(link.room) })
          if (opens) door.opens ??= opens
        }
      })
      if (done) written.push(done)
    }
    if (!map.problem) {
      const saved = readSaved(game)
      written.push(...writeSaved(game, { ...saved, rooms: { ...saved.rooms, ...at }, ...(start !== undefined && { start }) }))
    }
  } catch (error) {
    for (const { file, before } of written) if (before !== null) writeFileAtomic(file, Buffer.from(before))
    throw error
  }
  if (written.length) history.set(game, { undo: [...historyOf(game).undo, written].slice(-50), redo: [] })
  return { left, ...(map.problem && { problem: map.problem }) }
}
