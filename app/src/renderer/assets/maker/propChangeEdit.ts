import { newPropChange, type PropChange, type PropState } from '../../../shared/maker/prop'
import type { RoomPlacement } from '../../../shared/maker/room'
import type { RoomImage } from '../../../shared/maker/roomGround'

/** Ignore transparent padding and small palette shifts. A hole counts as a change too. */
export function looksAlike(a: RoomImage, b: RoomImage) {
  if (a.width !== b.width || a.height !== b.height) return false
  let visible = 0, different = 0
  for (let i = 0; i < a.data.length; i += 4) {
    if (Math.max(a.data[i + 3], b.data[i + 3]) < 32) continue
    visible++
    for (let j = i; j < i + 4; j++) {
      if (Math.abs(a.data[j] - b.data[j]) < 48) continue
      different++
      break
    }
  }
  return visible > 0 && different * 4 < visible
}

type Placement = Pick<RoomPlacement, 'props' | 'items'>

/** How it changes when nothing says so: breaking takes a hit, the rest is done by hand. */
export const changeBy = (change: PropChange): 'use' | 'hit' | 'time' => change.seconds !== undefined ? 'time' : change.by ?? (change.to === 'broken' ? 'hit' : 'use')

export function withPropChange<T extends Placement>(room: T, index: number, change: PropChange | undefined): T {
  return withPropChanges(room, new Set([index]), () => change)
}

export function withPropChanges<T extends Placement>(room: T, indexes: Set<number>, edit: (now: PropChange | undefined) => PropChange | undefined): T {
  return { ...room, props: room.props.map((prop, at) => {
    if (!indexes.has(at)) return prop
    const { change, timedChange, ...rest } = prop
    const next = edit(change ?? timedChange)
    if (!next) return rest
    if (next.seconds !== undefined) return { ...rest, timedChange: { ...next, seconds: next.seconds } }
    return { ...(timedChange ? rest : prop), change: next }
  }) }
}

/** Another look to change to: what it holds stays, how it changes starts over. */
export const changeTo = (change: PropChange | undefined, to: PropState): PropChange => ({
  to, ...(change?.seconds && { seconds: change.seconds }), ...(change?.pass && { pass: change.pass }), ...(change?.light && { light: change.light }), ...(change?.drop && { drop: change.drop })
})

export function withChangeLight({ light: _, ...change }: PropChange, light: PropChange['light']): PropChange {
  return light ? { ...change, light } : change
}

/** 'use' or 'hit', written only when it differs from what the look does by itself. */
export function changedBy({ by: _, hp, seconds, ...change }: PropChange, by: 'use' | 'hit' | 'time'): PropChange {
  if (by === 'time') return { ...change, seconds: seconds ?? 8 }
  const plain = changeBy(change) === by
  return { ...change, ...(!plain && { by }), ...(by === 'hit' && hp !== undefined && { hp }) }
}

export function withHits({ hp: _, ...change }: PropChange, hits: number): PropChange {
  const hp = Math.max(1, Math.min(99, Math.round(hits)))
  return hp === 1 ? change : { ...change, hp }
}

/** An item put into a chest or a jar: it comes out when that changes. Null when the prop has no other look to change to. */
export function putInto<T extends Placement>(room: T, index: number, states: readonly PropState[] | undefined, item: { asset: string; role?: 'key' }): T | null {
  const change = room.props[index]?.change ?? room.props[index]?.timedChange ?? newPropChange(states)
  if (!change || !states?.length) return null
  return withPropChange(room, index, { ...change, drop: { asset: item.asset, ...(item.role && { role: item.role }) } })
}
