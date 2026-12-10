import { expect, it } from 'vitest'
import type { EffectFile } from '../../src/shared/playAssets'
import { freeBundle } from '../../src/renderer/gym/bundles'
import { DEFAULT_B } from '../../src/renderer/gym/effects'

it('exports the selected trial effect with the active side’s staging', () => {
  const effect: EffectFile = { version: 1, id: 'spark-ring', name: '고리', description: '', style: 'ring', params: { color: '#ffffff', lifeMs: 200, startRadius: 1, endRadius: 9, thickness: 1, squash: 100 } }
  const bundle = freeBundle({ ...DEFAULT_B, knockback: 23 }, 'hero', 'walk', 4, 2, '시험', effect)
  expect(bundle.effects).toEqual([effect])
  expect(bundle.skill.effects.map((item) => item.effect)).toEqual([effect.id])
  expect(bundle.skill.staging.knockback).toBe(23)
})
