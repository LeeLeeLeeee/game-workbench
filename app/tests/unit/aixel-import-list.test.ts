import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AixelLibraryEntry } from '../../src/shared/aixelImport'
import { doorSetCount, listOrder, opaqueSide, otherProfilesLine, pickInFilter, sideText, warningsFold } from '../../src/renderer/assets/aixel/AixelImport'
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
  expect(html).toContain('aixel 3번째 묶음 · 가져오기에서 보기')
})

describe('import list order (1-2, 1-6)', () => {
  it('puts a set\'s effects right under the set and bundles with no profile under their own heading', () => {
    const rows = [
      entry('inner', { partOf: { assetId: 'set', name: '세트' } }), entry('loose'), entry('set', { kind: 'effect-set' }),
      entry('old', { profile: null })
    ]
    expect(listOrder(rows).map(({ row, group }) => row?.source.assetId ?? group)).toEqual(['loose', 'set', 'inner', 'no-profile', 'old'])
  })

  // B08 (W99): the cells of one 문틀 벌 sit together under the set's line, whatever their status, so a set with one cell in
  // the game shows 1/18.
  it('puts the cells of a 문틀 벌 together under the set and counts what is in the game', () => {
    const door = { assetId: 'door', name: '굴 문틀' }
    const installed = { asset: 'a', dir: 'assets/a', exportVersion: 1, importedAt: '', displayName: '', base: 'import' as const }
    const rows = [
      entry('cell1', { kind: 'prop', doorSet: door }), entry('loose'), entry('cell2', { kind: 'prop', doorSet: door }),
      entry('cell3', { kind: 'prop', doorSet: door, status: 'same', installed })
    ]
    expect(listOrder(rows).map(({ row, doorSet }) => row?.source.assetId ?? doorSet?.assetId)).toEqual(['door', 'cell1', 'cell2', 'cell3', 'loose'])
    expect(doorSetCount(rows, 'door')).toEqual({ installed: 1, total: 3, missing: [rows[0], rows[2]] })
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

describe('s2 가져오기 화면 (W99 g1)', () => {
  const row = (assetId: string, status: AixelLibraryEntry['status']): AixelLibraryEntry => ({
    source: { type: 'asset-tool', libraryId: 'lib', assetId, exportVersion: 1 }, name: assetId, kind: 'character', bundle: assetId,
    exportedAt: null, thumbnail: null, status, blockedWhy: null, installed: null, rooms: { rooms: 0, placements: 0 }, profile: { gameId: 'g', version: 1 }
  })
  it('s2-F09: after an empty filter the last pick comes back, not the first row', () => {
    const entries = [row('root', 'same'), row('spider', 'same')]
    const empty = pickInFilter(entries, 'newer', 'spider', 'spider')
    expect(empty).toBeNull()
    expect(pickInFilter(entries, 'same', empty, 'spider')).toBe('spider')
    // A row still in the filter stays picked; one the filter leaves out gives way to the first row.
    expect(pickInFilter(entries, 'all', 'spider')).toBe('spider')
    expect(pickInFilter([row('root', 'same'), row('spider', 'new')], 'new', 'root')).toBe('spider')
    expect(pickInFilter(entries, 'all', null, 'gone')).toBe('root')
    // Review b3: a row a filter picked by itself does not take the place of the one picked on purpose.
    expect(pickInFilter(entries, 'all', 'root', 'spider')).toBe('spider')
  })
  it('s2-F15: names the games the bundles were sent for when none is for this game', () => {
    expect(otherProfilesLine([
      { assetId: 'a', name: 'a', kind: 'prop', profile: '도토리 굴' }, { assetId: 'b', name: 'b', kind: 'prop', profile: '도토리 굴' },
      { assetId: 'c', name: 'c', kind: 'item', profile: '달빛 숲' }
    ])).toBe('다른 게임 프로필로 보낸 묶음만 있음 · 「도토리 굴」 2개 · 「달빛 숲」 1개')
  })
  it('구성안 4: two or more warnings fold under their count; a bundle not brought in never folds (review b2)', () => {
    expect(warningsFold([{ text: '한 줄', warning: true }])).toEqual({ open: ['한 줄'], folded: [] })
    expect(warningsFold([{ text: 'a', warning: true }, { text: 'b', warning: true }])).toEqual({ open: [], folded: ['a', 'b'] })
    expect(warningsFold([{ text: '막힘' }, { text: 'a', warning: true }])).toEqual({ open: ['막힘', 'a'], folded: [] })
    expect(warningsFold([{ text: '막힘' }, { text: 'a', warning: true }, { text: 'b', warning: true }])).toEqual({ open: ['막힘'], folded: ['a', 'b'] })
  })
  it('review b5: folded warnings read one per line', async () => {
    const { BatchWarnings } = await import('../../src/renderer/assets/aixel/AixelImport')
    const html = renderToStaticMarkup(createElement(BatchWarnings, { problems: [{ text: '막힘' }, { text: 'a', warning: true }, { text: 'b', warning: true }] }))
    expect(html).toContain('<span class="ai-warn">막힘</span>')
    expect(html).toContain('<summary class="ai-warn">경고 2개</summary><ul><li class="ai-warn">a</li><li class="ai-warn">b</li></ul>')
  })
})

describe('palette field without a readable library (W99 g1 review 8)', () => {
  it('still lets the game drop its palette reference', async () => {
    const { AixelPaletteNoLibrary } = await import('../../src/renderer/settings/AixelPaletteField')
    const html = renderToStaticMarkup(createElement(AixelPaletteNoLibrary, {
      why: '읽을 수 없음', linked: { paletteId: 'dotori', version: 3 }, disabled: false, busy: false, message: null,
      onLink: () => undefined, onUnlink: () => undefined
    }))
    expect(html).toContain('게임 팔레트 「dotori」 3판 참조 · 라이브러리를 읽을 수 없음')
    expect(html).toContain('참조 해제 (GPL 유지)')
    const none = renderToStaticMarkup(createElement(AixelPaletteNoLibrary, {
      linked: undefined, disabled: false, busy: false, message: null, onLink: () => undefined, onUnlink: () => undefined
    }))
    expect(none).not.toContain('참조 해제')
  })
})
