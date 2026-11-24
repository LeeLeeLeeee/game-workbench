import { expect, it } from 'vitest'
import { isCharacter } from '../../src/shared/maker/kinds'
import { fitsMap, type MapSettings } from '../../src/shared/maker/map'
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

it('limits map choices to the saved camera and tile size', () => {
  const map: MapSettings = { size: [8, 8], view: 'quarter', tileSize: 16, tilesets: [], props: [], description: '' }
  expect(fitsMap(map, map)).toBe(true)
  expect(fitsMap({ ...map, view: 'side' }, map)).toBe(false)
  expect(fitsMap({ ...map, tileSize: 32 }, map)).toBe(false)
})

it('keeps only character assets in actor pickers, including legacy characters', () => {
  const assets = [{ kind: 'map' }, { kind: 'prop' }, { kind: 'character' }, {}, { kind: 'tileset' }] as const
  expect(assets.filter(isCharacter)).toEqual([{ kind: 'character' }, {}])
})
