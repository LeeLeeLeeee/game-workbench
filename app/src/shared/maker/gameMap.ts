// 게임 지도: the rooms of a game laid out by hand, with the doors that join them.
import type { Point } from './projection'
import type { CameraView } from './kinds'
import type { MapExit } from './map'

export interface GameMapDoor {
  id: string
  /** 「오른쪽 문」, or the name the user typed. */
  name: string
  /** In room pixels, like everything else on a room. */
  at: Point
  opens?: MapExit['opens']
  reward?: MapExit['reward']
  /** Every way it leads. Without `exit` the room was chosen but no door of it yet. */
  links: { room: string; exit?: string }[]
  /** The game ends here. */
  end?: true
}

export interface GameMapRoom {
  name: string
  title: string
  size: Point
  view: CameraView
  /** The room's own empty space, when it has one. */
  backdrop?: string
  inGame: boolean
  /** null while it is still being made: it has no layout to change yet. */
  layout: null | {
    doors: GameMapDoor[]
    /** Feet of each hero placed in it. The game starts at the first. */
    heroes: { asset: string; at: Point }[]
    rest?: Point
    hasEnemies?: true
    /** Enemies and other characters placed in it. */
    characters: { name: string; title: string }[]
    /** It still uses the stand-in item (standin.ts). */
    standinItem?: true
    /** Enemies whose fall ends the game: their feet. */
    ends?: { title: string; at: Point }[]
    /** What can be walked on, drawn while the room has no picture. */
    pass: string[]
  }
  /** Its saved map-preview.png: `stamp` changes with the file, `at` and `size` say where it lies on the room. */
  picture?: { display?: 'smooth'; stamp: string; at: Point; size: Point }
  problem?: string
}

export interface GameMap {
  rooms: GameMapRoom[]
  /** Top-left corners written in workbench-rooms.json, in game pixels. */
  positions: Record<string, Point>
  /** Where the game starts. `pending`: from the next 「해 보기」 on. */
  start: { room: string; pending?: true } | null
  /** The main scene when it is not a room of this app (K3): the game's own code decides. */
  ownScene?: string
  /** What the game shows at once. */
  screen: Point
  /** What the game shows where a room draws nothing. */
  clearColor: string
  /** Items a door can give. */
  items: { name: string; title: string }[]
  /** Why positions cannot be read or kept. */
  problem?: string
  canUndo: boolean
  canRedo: boolean
}

/** A door of a room, or the side of a room where a free or new door goes. */
export type GameMapEnd = { room: string; exit: string } | { room: string; side: 'left' | 'right' }

export type GameMapEdit =
  | { kind: 'place'; rooms: Record<string, Point> }
  | { kind: 'link'; from: { room: string; exit: string }; to: GameMapEnd }
  | { kind: 'unlink'; from: { room: string; exit: string }; to?: { room: string; exit?: string } }
  | { kind: 'opens'; room: string; exit: string; opens: 'enemy-clear' | 'key' | null }
  | { kind: 'reward'; room: string; exit: string; reward: MapExit['reward'] | null }
  /** Takes away the door's ways, those back to it and its reward. */
  | { kind: 'end'; room: string; exit: string; end: boolean }
  | { kind: 'rest'; room: string; at: Point | null; from?: string }
  /** `at` missing keeps where that room's hero stands. `replaceChosen`: also when the user set the main scene. */
  | { kind: 'start'; room: string; at?: Point; replaceChosen?: true }
  | { kind: 'remove-hero'; room: string }
  | { kind: 'undo' }
  | { kind: 'redo' }

export type GameMapResult = { ok: true; map: GameMap } | { ok: false; message: string; chosen?: string }

/** Room between two room pictures, and above one for its name, in game pixels. */
const GAP: Point = [160, 200]

const overlaps = (a: Point, aSize: Point, b: Point, bSize: Point): boolean =>
  a[0] < b[0] + bSize[0] + GAP[0] / 2 && a[0] + aSize[0] + GAP[0] / 2 > b[0] &&
  a[1] < b[1] + bSize[1] + GAP[1] / 2 && a[1] + aSize[1] + GAP[1] / 2 > b[1]

/** `at`, or the first free place below it. */
export function freePlace(at: Point, size: Point, others: { at: Point; size: Point }[]): Point {
  let place = at
  for (;;) {
    const hit = others.find((other) => overlaps(place, size, other.at, other.size))
    if (!hit) return place
    place = [at[0], hit.at[1] + hit.size[1] + GAP[1]]
  }
}

/** Rooms that lie over each other after one grew: the one further on is pushed right or down, and pushes the next. Doors keep their
 * links. Rooms that do not touch stay where they were put. */
export function separateRooms(places: Record<string, Point>, sizes: ReadonlyMap<string, Point>): Record<string, Point> {
  const at = { ...places }
  const names = Object.keys(at).filter((name) => sizes.has(name))
  const end = (name: string, axis: 0 | 1) => at[name][axis] + sizes.get(name)![axis]
  const middle = (name: string, axis: 0 | 1) => at[name][axis] + sizes.get(name)![axis] / 2
  const shared = (a: string, b: string, axis: 0 | 1) => Math.min(end(a, axis), end(b, axis)) - Math.max(at[a][axis], at[b][axis])
  // Each push goes right or down only, so the rooms run out.
  for (let left = names.length ** 2; left > 0; left--) {
    const pair = names.flatMap((a, index) => names.slice(index + 1).map((b) => [a, b] as const)).find(([a, b]) => shared(a, b, 0) > 0 && shared(a, b, 1) > 0)
    if (!pair) break
    const axis = shared(...pair, 0) <= shared(...pair, 1) ? 0 : 1
    const [stays, goes] = middle(pair[0], axis) <= middle(pair[1], axis) ? pair : [pair[1], pair[0]]
    const next: Point = [...at[goes]]
    next[axis] = end(stays, axis) + GAP[axis]
    at[goes] = next
  }
  return at
}

/** Where each room is shown: its saved place, else a free one, following the doors from the start room to the right. Rooms no
 * door joins stand in rows below. */
export function arrangeRooms({ rooms, positions, start }: Pick<GameMap, 'rooms' | 'positions' | 'start'>): Record<string, Point> {
  const byName = new Map(rooms.map((room) => [room.name, room]))
  const saved: Record<string, Point> = {}
  for (const { name } of rooms) if (Object.hasOwn(positions, name)) saved[name] = positions[name]
  const placed = separateRooms(saved, new Map(rooms.map(({ name, size }) => [name, size])))
  const taken = () => Object.entries(placed).map(([name, at]) => ({ at, size: byName.get(name)!.size }))
  const put = (name: string, at: Point) => { placed[name] ??= freePlace(at, byName.get(name)!.size, taken()) }
  // The start room first, then rooms with doors, so rooms being made come last.
  const order = [...rooms].sort((a, b) => Number(b.name === start?.room) - Number(a.name === start?.room) || Number(!!b.layout) - Number(!!a.layout))
  const seen = new Set<string>()
  const joined = new Set(rooms.flatMap(({ name, layout }) => (layout?.doors ?? []).flatMap(({ links }) => links)
    .filter(({ room }) => room !== name && byName.has(room)).flatMap(({ room }) => [name, room])))
  const loose = order.filter(({ name }) => name !== start?.room && !joined.has(name))
  for (const first of order) {
    if (seen.has(first.name) || loose.includes(first)) continue
    if (!placed[first.name]) {
      const all = taken()
      put(first.name, all.length ? [Math.min(...all.map(({ at }) => at[0])), Math.max(...all.map(({ at, size }) => at[1] + size[1])) + GAP[1]] : [0, 0])
    }
    seen.add(first.name)
    for (const queue = [first]; queue.length;) {
      const room = queue.shift()!
      const at = placed[room.name]
      for (const { links } of room.layout?.doors ?? []) {
        for (const { room: name } of links) {
          const next = byName.get(name)
          if (!next || seen.has(name)) continue
          seen.add(name)
          put(name, [at[0] + room.size[0] + GAP[0], at[1]])
          queue.push(next)
        }
      }
    }
  }
  const all = taken()
  const left = all.length ? Math.min(...all.map(({ at }) => at[0])) : 0
  let [x, y, rowHeight] = [left, all.length ? Math.max(...all.map(({ at, size }) => at[1] + size[1])) + GAP[1] : 0, 0]
  // About as wide as a window is to its height.
  const width = Math.sqrt(2 * rooms.reduce((sum, { size }) => sum + (size[0] + GAP[0]) * (size[1] + GAP[1]), 0))
  for (const { name, size } of loose) {
    if (placed[name]) continue
    if (x > left && x + size[0] - left > width) [x, y, rowHeight] = [left, y + rowHeight + GAP[1], 0]
    put(name, [x, y])
    x += size[0] + GAP[0]
    rowHeight = Math.max(rowHeight, size[1])
  }
  return placed
}

/** Where a fall in `room` starts again (B2): a campfire on the way there, the door it was entered by, or the start. */
export function returnsTo({ rooms, start }: Pick<GameMap, 'rooms' | 'start'>, room: string): { room: string } | 'door' | 'start' | null {
  const byName = new Map(rooms.map((entry) => [entry.name, entry]))
  if (!start || !byName.has(start.room)) return null
  const before = new Map<string, string | null>([[start.room, null]])
  for (const queue = [start.room]; queue.length;) {
    const from = queue.shift()!
    for (const { room: to } of byName.get(from)?.layout?.doors.flatMap(({ links }) => links) ?? []) {
      if (before.has(to) || !byName.has(to)) continue
      before.set(to, from)
      queue.push(to)
    }
  }
  if (!before.has(room)) return null
  for (let at: string | null = room; at !== null; at = before.get(at) ?? null) if (byName.get(at)?.layout?.rest) return { room: at }
  return rooms.some(({ layout }) => layout?.rest) ? 'start' : 'door'
}

/** Rooms the doors lead to from the start, or null when no room of the map starts the game. */
export function reachedRooms({ rooms, start }: Pick<GameMap, 'rooms' | 'start'>): Set<string> | null {
  const byName = new Map(rooms.map((room) => [room.name, room]))
  if (!start || !byName.has(start.room)) return null
  const reached = new Set([start.room])
  for (const name of reached) {
    for (const { room, exit } of byName.get(name)?.layout?.doors.flatMap(({ links }) => links) ?? []) {
      // The game does not go through a door whose other side is not there.
      if (byName.get(room)?.layout?.doors.some(({ id }) => id === exit)) reached.add(room)
    }
  }
  return reached
}

/** Rooms where the game ends that no door leads to from the start. */
export function lostEnds(map: Pick<GameMap, 'rooms' | 'start'>): GameMapRoom[] {
  const reached = reachedRooms(map)
  return map.rooms.filter(({ name, layout }) => reached && !reached.has(name) && (!!layout?.ends?.length || !!layout?.doors.some(({ end }) => end)))
}

export const SCREEN_SIZES: readonly Point[] = [[384, 216], [480, 270], [640, 360], [640, 400], [960, 540], [1280, 720], [1920, 1080]]

/** The sizes the yellow frame stops at: the usual ones and the game's own. */
export function screenStops(own: Point): Point[] {
  const same = ([w, h]: Point) => w === own[0] && h === own[1]
  return [...SCREEN_SIZES.filter((size) => !same(size)), own].sort((a, b) => a[0] - b[0] || a[1] - b[1])
}
