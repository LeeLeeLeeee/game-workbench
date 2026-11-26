import { expect, it } from 'vitest'
import { newEffect } from '../../src/shared/assetEffects'
import { brightPixelCount, effectMargin, fogShift, shakeOffset } from '../../src/shared/effectShader'

it('uses the parent clock in milliseconds and the signed direction of travel', () => {
  const shake = { axis: 'x', rate: 1, amount: 3 } as const
  expect(shakeOffset(shake, 250)).toBe(3)
  expect(shakeOffset(shake, 750)).toBe(-3)
  expect(fogShift({ color: '#ffffff', density: 35, direction: 'left', speed: 2 }, 3200)).toBe(-6)
})

it('reserves room for every enabled displacement and glow', () => {
  const effects = [newEffect('shake', 'a'), newEffect('glow', 'b'), newEffect('glow', 'c')]
  expect(effectMargin([...effects, { ...effects[1], on: false }, newEffect('fog', 'e')])).toBe(7)
})

it('counts visible pixels strictly above the weighted brightness threshold', () => {
  const rgba = [255, 255, 255, 0, 255, 255, 255, 1, 0, 255, 0, 255, 255, 0, 0, 255]
  expect(brightPixelCount(rgba, 2, 2, 70)).toBe(2)
  expect(brightPixelCount(rgba, 2, 2, 100)).toBe(0)
})
