import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AixelLibraryEntry } from '../../src/shared/aixelImport'
import { listOrder } from '../../src/renderer/assets/aixel/AixelImport'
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
