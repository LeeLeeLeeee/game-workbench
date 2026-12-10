import { expect, it } from 'vitest'
import { isCharacter } from '../../src/shared/maker/kinds'
import { fitsMap, type MapSettings } from '../../src/shared/maker/map'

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
