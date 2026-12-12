import { expect, it } from 'vitest'
import * as weapon from '../../src/shared/weapon'
import type { MotionPartRig } from '../../src/shared/contracts/assets'
import fixture from '../fixtures/weapon-tip.json'

const rig = fixture.partRig as MotionPartRig

it('uses the most recent valid tip in this attack and transforms its pixel center', () => {
  expect(weapon.weaponTip(rig, 0)).toBeNull()
  expect(weapon.weaponTip(rig, 1)).toEqual([8, 13])
  expect(weapon.weaponTip(rig, 2)).toEqual([17, 56])
  expect(weapon.weaponTip(rig, 3)).toEqual([17, 56])
  expect(weapon.weaponTipPosition(rig, 1, { x: 100, y: 50, width: 72, scale: 1, flip: false })).toEqual({ x: 108.5, y: 63.5 })
  expect(weapon.weaponTipPosition(rig, 2, { x: 100, y: 50, width: 72, scale: 0.44, flip: true }))
    .toEqual({ x: 123.98, y: 74.86 })
  expect(weapon.weaponTipPosition(rig, 0, { x: 100, y: 50, width: 72, scale: 1, flip: false })).toBeNull()
})

it('lets weapon replace inherited and explicit attacker layers only', () => {
  expect(weapon.effectAttach(undefined, 'weapon')).toBe('weapon')
  expect(weapon.effectAttach('attacker', 'weapon')).toBe('weapon')
  expect(weapon.effectAttach('target', 'weapon')).toBe('target')
  expect(weapon.effectAttach('ground', 'weapon')).toBe('ground')
  expect(weapon.effectAttach('contact', 'weapon')).toBe('contact')
  expect(weapon.effectAttach('attacker', 'contact')).toBe('attacker')
})
