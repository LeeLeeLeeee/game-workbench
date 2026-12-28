import { MAX_SPAWNS, type MapSpawn } from '../../../shared/maker/map'
import type { RoomPlacement } from '../../../shared/maker/room'
import { withSpawn } from './spawnEdit'

type Actor = RoomPlacement['actors'][number]
type Spot = Actor & { spawn: MapSpawn }
export const waveSpots = (map: RoomPlacement) => map.actors.filter((a): a is Spot => a.tag === 'spawn' && !!a.spawn)

export function validWaves(map: RoomPlacement): boolean {
  const spots = waveSpots(map), count = map.waveWaitMs?.length ?? 0
  return !!count && spots.length > 0 && spots.every(({ spawn }) =>
    spawn.nextWhenLeft === spots[0].spawn.nextWhenLeft && spawn.waveNos?.length === spawn.list.length &&
    spawn.waveNos.every((n, i, row) => n > (row[i - 1] ?? 0) && n <= count))
}

export function waveCells(spots: Spot[], waits: number[]) {
  return spots.map(({ spawn }) => waits.map((_, i) => spawn.list[spawn.waveNos?.indexOf(i + 1) ?? -1] ?? ''))
}

/** Empty cells are pauses at that spot, never placeholder enemies in the saved queue. */
export function setWaves(map: RoomPlacement, waits: number[], rows: string[][], limit: number | undefined): RoomPlacement {
  let index = 0
  const actors = map.actors.map(actor => {
    if (!actor.spawn) return actor
    const row = rows[index++], list = row.filter(Boolean)
    const { beforeWaves, ...old } = actor.spawn
    const original = beforeWaves ?? { list: old.list, ...(old.nextWhenLeft !== undefined && { nextWhenLeft: old.nextWhenLeft }) }
    const changed = limit !== original.nextWhenLeft || list.length !== original.list.length || list.some((a, i) => a !== original.list[i])
    delete old.nextWhenLeft
    return withSpawn(actor, { ...old, list, ...(limit !== undefined && { nextWhenLeft: limit }), waveNos: row.flatMap((a, i) => a ? [i + 1] : []),
      ...(changed && { beforeWaves: original }) })
  })
  return { ...map, actors, waveWaitMs: waits }
}

/** The kept line is out of date once an older editor changed the count, or another window took the waves away. */
export function startWaves(room: RoomPlacement): RoomPlacement {
  const map = { ...room, actors: room.actors.map(actor => {
    if (!actor.spawn?.beforeWaves) return actor
    const { beforeWaves, ...spawn } = actor.spawn
    if (!room.waveWaitMs) return { ...actor, spawn }
    return spawn.waveNos?.length === spawn.list.length ? actor
      : { ...actor, spawn: { ...spawn, beforeWaves: { ...beforeWaves, list: spawn.list } } }
  }) }
  const spots = waveSpots(map)
  const waits = Array.from({ length: Math.max(...spots.map(a => a.spawn.list.length)) }, (_, i) => i ? 300 : 500)
  return setWaves(map, waits, spots.map(a => a.spawn.list), spots[0].spawn.nextWhenLeft ?? 0)
}

export function stopWaves({ waveWaitMs, ...map }: RoomPlacement): RoomPlacement {
  return { ...map, actors: map.actors.map(actor => {
    if (!actor.spawn) return actor
    const { waveNos, beforeWaves, ...base } = actor.spawn
    return withSpawn(actor, beforeWaves ? { list: beforeWaves.list, gapMs: base.gapMs, ...(beforeWaves.nextWhenLeft !== undefined && { nextWhenLeft: beforeWaves.nextWhenLeft }) } : base)
  }) }
}

/** A new spot or an enemy dragged onto an existing line in 놓기 joins the schedule too. */
export function includeNewSpawns(current: RoomPlacement, next: RoomPlacement): RoomPlacement {
  if (!current.waveWaitMs || !next.waveWaitMs || validWaves(next) || !validWaves(current)) return next
  const spots = waveSpots(next)
  if (!spots.length) return stopWaves(next)
  const waits = [...next.waveWaitMs]
  const rows = waveCells(spots, waits)
  spots.forEach(({ spawn }, i) => {
    let at = spawn.waveNos?.at(-1) ?? 0
    for (const asset of spawn.list.slice(spawn.waveNos?.length ?? 0)) {
      if (at >= waits.length) waits.push(300)
      rows[i][at++] = asset
    }
  })
  // 위치마다 must not lose an enemy that left its own place for this line.
  const actors = next.actors.map(actor => {
    const { beforeWaves, list = [], waveNos = [] } = actor.spawn ?? {}
    return !actor.spawn || !beforeWaves ? actor : { ...actor, spawn: { ...actor.spawn,
      beforeWaves: { ...beforeWaves, list: [...beforeWaves.list, ...list.slice(waveNos.length)].slice(0, MAX_SPAWNS) } } }
  })
  return setWaves({ ...next, actors }, waits, rows, waveSpots(current)[0].spawn.nextWhenLeft)
}
