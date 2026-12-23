import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { saveWeaponArms, weaponArms } from '../../src/main/weapons'
import { readGameScreen } from '../../src/shared/gameScreen'
import { WEAPONS_FILE } from '../../src/shared/weapons'

it('saves one weapon, keeps names it does not know, and never replaces a file it cannot read', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-weapons-'))
  const file = join(game, WEAPONS_FILE), read = (): unknown => JSON.parse(readFileSync(file, 'utf8'))
  try {
    expect(weaponArms(game)).toEqual({ weapons: {}, problem: null })
    expect(saveWeaponArms(game, 'pistol', null)).toEqual({ ok: true })
    expect(existsSync(file)).toBe(false)
    expect(saveWeaponArms(game, 'pistol', { skill: 'shoot', magazine: 6 })).toEqual({ ok: true })
    expect(read()).toEqual({ version: 1, weapons: { pistol: { skill: 'shoot', magazine: 6 } } })

    writeFileSync(file, JSON.stringify({ version: 1, later: 1, weapons: { pistol: { skill: 'shoot', magazine: 6, reserve: 12, spread: 2 }, sword: { skill: 'slash' } } }))
    expect(saveWeaponArms(game, 'pistol', { skill: 'burst', reserve: 12 })).toEqual({ ok: true })
    expect(read()).toEqual({ version: 1, later: 1, weapons: { pistol: { skill: 'burst', reserve: 12, spread: 2 }, sword: { skill: 'slash' } } })
    expect(saveWeaponArms(game, 'sword', { skill: 'slash', magazine: 100 }).ok).toBe(false)
    expect(saveWeaponArms(game, 'sword', null)).toEqual({ ok: true })
    expect(weaponArms(game).weapons).toEqual({ pistol: { skill: 'burst', reserve: 12 } })

    writeFileSync(file, JSON.stringify({ version: 1, weapons: { gun: { skill: 'shoot', magazine: 0, reloadMs: 250, reserve: 3 }, bad: { magazine: 3 } } }))
    expect(weaponArms(game)).toEqual({ weapons: { gun: { skill: 'shoot', reserve: 3 } }, problem: expect.stringContaining('gun.magazine') })
    for (const broken of ['{', '{"version":2,"weapons":{}}', '[]']) {
      writeFileSync(file, broken)
      expect(saveWeaponArms(game, 'gun', { skill: 'shoot' }).ok).toBe(false)
      expect(readFileSync(file, 'utf8')).toBe(broken)
      expect(weaponArms(game).weapons).toEqual({})
    }
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

it('takes the ammunition piece like the other counters', () => {
  expect(readGameScreen({ version: 1, ammo: { at: { right: 8, bottom: 8 }, image: 'assets/bullet.png' } })).not.toBeNull()
  expect(readGameScreen({ version: 1, ammo: { at: { right: 8, bottom: 8 }, width: 3 } })).toBeNull()
})
