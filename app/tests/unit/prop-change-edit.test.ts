import { describe, expect, it } from 'vitest'
import { changeBy, changedBy, changeTo, putInto, withHits, withPropChange } from '../../src/renderer/assets/maker/propChangeEdit'

const chest = { name: 'chest', x: 1, y: 2 }

describe('what comes out of a chest or a jar', () => {
  it('an item put on a chest comes out of it, also of one placed before chests could open', () => {
    const room = { props: [{ ...chest }, { ...chest, change: { to: 'broken' as const, hp: 2 } }] }
    expect(putInto(room, 0, ['open'], { asset: 'potion' })?.props[0]).toEqual({ ...chest, change: { to: 'open', drop: { asset: 'potion' } } })
    expect(putInto(room, 1, ['broken'], { asset: 'key', role: 'key' })?.props[1])
      .toEqual({ ...chest, change: { to: 'broken', hp: 2, drop: { asset: 'key', role: 'key' } } })
    expect(putInto(room, 0, undefined, { asset: 'potion' })).toBeNull()
    expect(room.props[0]).toEqual(chest)
  })
  it('writes only what differs from how the look changes by itself', () => {
    expect(changeBy({ to: 'broken' })).toBe('hit')
    expect(changeBy({ to: 'open' })).toBe('use')
    expect(changedBy({ to: 'open' }, 'hit')).toEqual({ to: 'open', by: 'hit' })
    expect(changedBy({ to: 'open', by: 'hit', hp: 3 }, 'use')).toEqual({ to: 'open' })
    expect(withHits({ to: 'broken', hp: 3 }, 1)).toEqual({ to: 'broken' })
    expect(withHits({ to: 'broken' }, 500)).toEqual({ to: 'broken', hp: 99 })
    expect(changeTo({ to: 'open', by: 'hit', hp: 3, drop: { asset: 'potion' } }, 'broken')).toEqual({ to: 'broken', drop: { asset: 'potion' } })
  })
  it('takes the change off without a trace', () => {
    expect(withPropChange({ props: [{ ...chest, change: { to: 'open' } }] }, 0, undefined).props[0]).toEqual(chest)
  })
})
