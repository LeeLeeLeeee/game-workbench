import { canEndGame, canTalk, MAX_SPAWNS, SPAWN_GAP, type MapSpawn } from '../../../shared/maker/map'
import type { RoomPlacement } from '../../../shared/maker/room'

type Actor = RoomPlacement['actors'][number]
type Placement = Pick<RoomPlacement, 'actors'>

/** The enemies of a 등장 위치. Its picture is the first of them, as the game reads it. */
export const withSpawn = ({ end: _, ...actor }: Actor, spawn: MapSpawn): Actor => ({ ...actor, asset: spawn.list[0], spawn })

export const newSpawn = (asset: string): MapSpawn => ({ list: [asset], gapMs: 2000 })

/** Another role: enemies come one after another at a 등장 위치 only, who fights does not talk, and only who fights ends the game. */
export function withActorTag({ spawn, talk, idleMotion, end, noLaunch, trailCells, lunge, ...actor }: Actor, tag: string): Actor {
  const next = { ...actor, tag, ...(idleMotion && canTalk(tag) && { idleMotion }), ...(talk && canTalk(tag) && { talk }), ...(end && canEndGame(tag) && { end }),
    ...((tag === 'enemy' || tag === 'boss' || tag === 'spawn') && { ...(trailCells && { trailCells }), ...(lunge && { lunge }) }),
    ...(noLaunch && (tag === 'enemy' || tag === 'boss') && { noLaunch }) }
  return tag === 'spawn' ? withSpawn(next, spawn ?? newSpawn(actor.asset)) : next
}

/** Puts an enemy at the end of the line. `taken`: that enemy was standing in the room and leaves its own place. Null when full. */
export function joinSpawn<T extends Placement>(room: T, index: number, asset: string, taken?: number): { room: T; index: number } | null {
  const actor = room.actors[index]
  const spawn = actor?.spawn ?? (actor && newSpawn(actor.asset))
  if (actor?.tag !== 'spawn' || taken === index || spawn.list.length >= MAX_SPAWNS) return null
  const actors = room.actors.map((entry, at) => at === index ? withSpawn(entry, { ...spawn, list: [...spawn.list, asset] }) : entry)
  return { room: { ...room, actors: actors.filter((_, at) => at !== taken) }, index: taken !== undefined && taken < index ? index - 1 : index }
}

/** The end of the line pulled out or in: the last enemy comes again, or the last ones do not come. */
export function spawnCount(spawn: MapSpawn, count: number): MapSpawn {
  const length = Math.max(1, Math.min(MAX_SPAWNS, Math.round(count)))
  return { ...spawn, list: Array.from({ length }, (_, at) => spawn.list[Math.min(at, spawn.list.length - 1)]) }
}

export const spawnGap = (spawn: MapSpawn, ms: number): MapSpawn =>
  ({ ...spawn, gapMs: Math.max(SPAWN_GAP.min, Math.min(SPAWN_GAP.max, Math.round(ms / SPAWN_GAP.step) * SPAWN_GAP.step)) })
