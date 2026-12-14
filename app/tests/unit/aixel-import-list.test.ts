import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AixelLibraryEntry } from '../../src/shared/aixelImport'
import { listOrder, opaqueSide, sideText } from '../../src/renderer/assets/aixel/AixelImport'
import { AixelNewVersionLink } from '../../src/renderer/assets/aixel/entry'

const entry = (assetId: string, extra: Partial<AixelLibraryEntry> = {}): AixelLibraryEntry => ({
  source: { type: 'asset-tool', libraryId: 'lib', assetId, exportVersion: 1 }, name: assetId, kind: 'effect', bundle: assetId, exportedAt: null,
  thumbnail: null, status: 'new', blockedWhy: null, installed: null, rooms: { rooms: 0, placements: 0 }, profile: { gameId: 'g', version: 1 }, ...extra
})

it('labels an asset update by its send number', () => {
  const html = renderToStaticMarkup(createElement(AixelNewVersionLink, {
    notice: { asset: 'mage', dir: 'assets/mage', displayName: '마법사', assetId: 'mage',
      installedVersion: 2, latestVersion: 3, exportedAt: null },
    onOpen: () => undefined
  }))
  expect(html).toContain('aixel 3번째 보냄 · 가져오기에서 보기')
})

describe('import list order (1-2, 1-6)', () => {
  it('puts a set\'s effects right under the set and bundles with no profile under their own heading', () => {
    const rows = [
      entry('inner', { partOf: { assetId: 'set', name: '세트' } }), entry('loose'), entry('set', { kind: 'effect-set' }),
      entry('old', { profile: null })
    ]
    expect(listOrder(rows).map(({ row, group }) => row?.source.assetId ?? group)).toEqual(['loose', 'set', 'inner', 'no-profile', 'old'])
  })

  it('shows an effect on its own when its set is filtered out', () => {
    expect(listOrder([entry('inner', { partOf: { assetId: 'set', name: '세트' } })]).map(({ row }) => row?.source.assetId)).toEqual(['inner'])
  })
})

// W75real2-11: a body aixel sized by its length (물개) is measured and named by its length in 방에서의 크기 and 게임 배율.
it('W75real2-11: measures the long side of a body sized by its length and names it 몸길이', () => {
  // A 6×4 frame with a 5×2 body lying in it.
  const data = new Uint8ClampedArray(6 * 4 * 4)
  for (const [x, y] of [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [1, 2], [2, 2]]) data[(y * 6 + x) * 4 + 3] = 255
  expect(opaqueSide(data, 6, 4, undefined)).toBe(2)
  expect(opaqueSide(data, 6, 4, 'length')).toBe(5)
  expect(opaqueSide(new Uint8ClampedArray(6 * 4 * 4), 6, 4, 'length')).toBeNull()
  expect(sideText(undefined, 17)).toBe('키 17px')
  expect(sideText('length', 49)).toBe('몸길이 49px')
})
