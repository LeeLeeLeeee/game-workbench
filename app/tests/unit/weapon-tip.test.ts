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

it('uses the equipped hand, even outside the frame, and never falls back to a hidden weapon', () => {
  const pose = { cell: 2, grip: [16, 27], tip: [37, 19], angle: 20 } satisfies weapon.WeaponPoseCell
  const poseSet: weapon.WeaponPoseSet = { version: 1, sheet: 'key.poses.png', madeFor: 'hero',
    poses: { held: pose, raised: pose, swing_a: pose, swing_b: pose } }
  const right: weapon.HandFrame = { at: [48, 17], layer: 'front', pose: 'swing_a' }
  const hand: weapon.MotionHand = { version: 1, source: 'marked', edited: ['left'], frames: [null, right, null],
    hands: { left: [null, { ...right, at: [23, 20] }, null] } }
  expect(weapon.weaponTip(rig, 2, { poseSet }, hand)).toEqual([69, 9])
  expect(weapon.weaponTip(rig, 1, { poseSet, hold: { hand: 'left' } }, hand)).toEqual([44, 12])
  expect(weapon.weaponTipPosition(rig, 1, { x: 0, y: 0, width: 64, scale: 1, flip: true }, { poseSet }, hand)).toEqual({ x: -5.5, y: 9.5 })
  expect(weapon.weaponTip(rig, 2, { poseSet })).toBeNull()
  delete (pose as weapon.WeaponPoseCell).tip
  expect(weapon.weaponTip(rig, 2, { poseSet }, hand)).toBeNull()
})
