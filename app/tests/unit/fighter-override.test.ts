import { describe, expect, it } from 'vitest'
import { fighterPlain, withFighterValue } from '../../src/renderer/assets/maker/fighterOverride'

const plain = { hp: 3, speed: 40, sight: 5, nearest: 1.5, fly: false }

describe('one enemy with its own values', () => {
  it('starts from the character: its settings, else the numbers used so far', () => {
    expect(fighterPlain('enemy', 'spear', {}, [], 32)).toEqual({ hp: 3, speed: 40, sight: 5, nearest: 0.5, fly: false, noAttack: true })
    expect(fighterPlain('boss', 'giant', { hp: 20, sight: 12, attacks: [{ skill: 'a', to: 3 }], phases: [{ belowPercent: 50, attacks: [{ skill: 'b', to: 6 }] }], fly: true }, [], 32))
      .toEqual({ hp: 20, speed: 40, sight: 12, nearest: 6, fly: true })
  })
  it('keeps only what differs from the character', () => {
    const wide = withFighterValue(undefined, 'sight', 8.2, plain)
    expect(wide).toEqual({ sight: 8 })
    const tough = withFighterValue(wide, 'hp', 6, plain)
    expect(tough).toEqual({ sight: 8, hp: 6 })
    expect(withFighterValue(tough, 'sight', 5, plain)).toEqual({ hp: 6 })
    expect(withFighterValue({ hp: 6 }, 'hp', 3, plain)).toBeUndefined()
  })
  it('stays inside what a room may hold, and keeps names it does not know', () => {
    expect(withFighterValue(undefined, 'hp', -4, plain)).toEqual({ hp: 1 })
    expect(withFighterValue(undefined, 'speed', 900, plain)).toEqual({ speed: 600 })
    expect(withFighterValue(undefined, 'sight', 0, plain)).toEqual({ sight: 1.5 })
    const later = { hp: 6, later: 1 }
    expect(withFighterValue(later, 'hp', 3, plain)).toEqual({ later: 1 })
  })
})
