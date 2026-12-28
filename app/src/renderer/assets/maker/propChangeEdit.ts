import { newPropChange, type PropChange, type PropState } from '../../../shared/maker/prop'
import type { RoomPlacement } from '../../../shared/maker/room'

type Placement = Pick<RoomPlacement, 'props' | 'items'>

/** How it changes when nothing says so: breaking takes a hit, the rest is done by hand. */
export const changeBy = (change: PropChange): 'use' | 'hit' => change.by ?? (change.to === 'broken' ? 'hit' : 'use')

export function withPropChange<T extends Placement>(room: T, index: number, change: PropChange | undefined): T {
  return { ...room, props: room.props.map((prop, at) => {
    if (at !== index) return prop
    if (change) return { ...prop, change }
    const { change: _, ...rest } = prop
    return rest
  }) }
}

/** Another look to change to: what it holds stays, how it changes starts over. */
export const changeTo = (change: PropChange | undefined, to: PropState): PropChange => ({
  to, ...(change?.pass && { pass: change.pass }), ...(change?.light && { light: change.light }), ...(change?.drop && { drop: change.drop })
})

export function withChangeLight({ light: _, ...change }: PropChange, light: PropChange['light']): PropChange {
  return light ? { ...change, light } : change
}

/** 'use' or 'hit', written only when it differs from what the look does by itself. */
export function changedBy({ by: _, hp, ...change }: PropChange, by: 'use' | 'hit'): PropChange {
  const plain = changeBy(change) === by
  return { ...change, ...(!plain && { by }), ...(by === 'hit' && hp !== undefined && { hp }) }
}

export function withHits({ hp: _, ...change }: PropChange, hits: number): PropChange {
  const hp = Math.max(1, Math.min(99, Math.round(hits)))
  return hp === 1 ? change : { ...change, hp }
}

/** An item put into a chest or a jar: it comes out when that changes. Null when the prop has no other look to change to. */
export function putInto<T extends Placement>(room: T, index: number, states: readonly PropState[] | undefined, item: { asset: string; role?: 'key' }): T | null {
  const change = room.props[index]?.change ?? newPropChange(states)
  if (!change || !states?.length) return null
  return withPropChange(room, index, { ...change, drop: { asset: item.asset, ...(item.role && { role: item.role }) } })
}
