import { expect, it } from 'vitest'
import { newEffect } from '../../src/shared/assetEffects'
import { brightPixelCount, effectChainGlsl, effectMargin, fogShift, selectShaderEffects, shakeOffset } from '../../src/shared/effectShader'

it('uses the parent clock in milliseconds and the signed direction of travel', () => {
  const shake = { axis: 'x', rate: 1, amount: 3 } as const
  expect(shakeOffset(shake, 250)).toBe(3)
  expect(shakeOffset(shake, 750)).toBe(-3)
  expect(fogShift({ color: '#ffffff', density: 35, direction: 'left', speed: 2 }, 3200)).toBe(-6)
})

it('rounds fog time and speed to shader precision before counting whole pixels', () => {
  const fog = { color: '#ffffff', density: 100, direction: 'right', speed: 15 } as const
  expect([4190, 4200, 4201].map(ms => fogShift(fog, ms))).toEqual([62, 62, 63])
  expect(fogShift({ ...fog, direction: 'left' }, 4200)).toBe(-62)
})

it('keeps only the first enabled glow and reports ignored IDs without discarding other stages', () => {
  const active = (['shake', 'fog', 'glow', 'shake', 'fog'] as const).map((kind, i) => newEffect(kind, String(i)))
  const laterGlow = newEffect('glow', 'later')
  const effects = [{ ...laterGlow, id: 'off', on: false }, ...active, laterGlow]
  expect(selectShaderEffects(effects)).toEqual({ active, ignoredGlowIds: ['later'] })
  expect(effectMargin(effects)).toBe(5)
  expect(effectChainGlsl(effects)).toBe(effectChainGlsl(active))
  expect(effectChainGlsl(effects, 'later')).toBe(effectChainGlsl(active))
})

it('counts visible pixels strictly above the weighted brightness threshold', () => {
  const rgba = [255, 255, 255, 0, 255, 255, 255, 1, 0, 255, 0, 255, 255, 0, 0, 255]
  expect(brightPixelCount(rgba, 2, 2, 70)).toBe(2)
  expect(brightPixelCount(rgba, 2, 2, 100)).toBe(0)
})
