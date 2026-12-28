import { describe, expect, it } from 'vitest'
import { roomImage } from '../../src/shared/maker/roomGround'
import { changeBy, changedBy, changeTo, looksAlike, putInto, withChangeLight, withHits, withPropChange, withPropChanges } from '../../src/renderer/assets/maker/propChangeEdit'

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
    expect(changeTo({ to: 'open', pass: 'hazard' }, 'broken')).toEqual({ to: 'broken', pass: 'hazard' })
    expect(withHits({ to: 'broken', hp: 3 }, 1)).toEqual({ to: 'broken' })
    expect(withHits({ to: 'broken' }, 500)).toEqual({ to: 'broken', hp: 99 })
    expect(changeTo({ to: 'open', by: 'hit', hp: 3, drop: { asset: 'potion' } }, 'broken')).toEqual({ to: 'broken', drop: { asset: 'potion' } })
  })
  it('changes only this light, and going back to 그대로 leaves the original bytes', () => {
    const change = { to: 'open' as const, by: 'hit' as const, hp: 2, drop: { asset: 'gem' } }
    const lamp = { ...chest, change, order: 2 }
    const room = { props: [lamp, { ...lamp, order: 3 }] }
    const switched = withPropChange(room, 0, withChangeLight(change, 'on'))
    expect(switched.props[1]).toBe(room.props[1])
    expect(changeTo(switched.props[0].change, 'broken')).toEqual({ to: 'broken', light: 'on', drop: change.drop })
    expect(JSON.stringify(withPropChange(switched, 0, withChangeLight(switched.props[0].change, undefined)))).toBe(JSON.stringify(room))
  })
  it('takes the change off without a trace', () => {
    expect(withPropChange({ props: [{ ...chest, change: { to: 'open' } }] }, 0, undefined).props[0]).toEqual(chest)
  })
})

it('keeps the light and contents of each timed prop but drops hit counts and stale conditions', () => {
  const change = { to: 'open' as const, by: 'hit' as const, hp: 3, light: 'on' as const }
  const drop = { asset: 'coin' }
  const room = { props: [{ ...chest, change }, { ...chest, change: { ...change, drop } }, chest] }
  const timed = withPropChanges(room, new Set([0, 1]), now => changedBy(now!, 'time'))
  const timedChange = { to: 'open' as const, light: 'on' as const, seconds: 8 }
  expect(timed.props).toEqual([{ ...chest, timedChange }, { ...chest, timedChange: { ...timedChange, drop } }, chest])
  const both = { props: [{ ...chest, timedChange, change }] }
  expect(withPropChanges(both, new Set([0]), now => now).props).toEqual([{ ...chest, change }])
  expect(changedBy(timedChange, 'use')).toEqual({ to: 'open', light: 'on' })
})

it('warns about a small crack, ignoring empty padding, but distinguishes open water and a hole', () => {
  const before = roomImage(32, 16), after = roomImage(32, 16)
  for (let i = 0; i < 234; i++) before.data.set([145, 204, 234, 255], i * 4)
  after.data.set(before.data)
  after.data.fill(0, 0, 36 * 4)
  expect(looksAlike(before, after)).toBe(true)
  after.data.fill(0, 0, 60 * 4)
  expect(looksAlike(before, after)).toBe(false)
  for (let i = 0; i < 234; i++) after.data.set([37, 54, 113, 253], i * 4)
  expect(looksAlike(before, after)).toBe(false)
})
