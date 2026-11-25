// WP-3.2: what screens keep across remounts lives in one store per app shell, not in module-level maps.
import { describe, expect, it } from 'vitest'
import { createSessionMemory } from '../../src/renderer/wb/SessionMemoryContext'

describe('createSessionMemory', () => {
  it('makes a slot once and gives the same one back', () => {
    const memory = createSessionMemory()
    let made = 0
    const make = (): Map<string, number> => {
      made++
      return new Map()
    }
    memory.slot('a', make).set('game/char', 1)
    expect(memory.slot('a', make).get('game/char')).toBe(1)
    expect(made).toBe(1)
  })

  it('keeps slots apart, per store, and forgets them on clear', () => {
    const one = createSessionMemory()
    const two = createSessionMemory()
    one.slot('a', () => new Map<string, number>()).set('k', 1)
    expect(one.slot('b', () => new Map<string, number>()).size).toBe(0)
    expect(two.slot('a', () => new Map<string, number>()).size).toBe(0)
    one.clear()
    expect(one.slot('a', () => new Map<string, number>()).size).toBe(0)
  })
})
