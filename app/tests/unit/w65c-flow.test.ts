// W65c: 「한꺼번에 가져오기」 counts what one press takes, a filter with nothing in it empties the right side too, and a
// room's placement draft has one 다시 요청 with its edits sent along while 함께 보내기 is on.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { AixelLibraryEntry } from '../../src/shared/aixelImport'
import type { JobStep } from '../../src/shared/maker/job'
import { batchPlan, nextCharacter, pickInFilter } from '../../src/renderer/assets/aixel/AixelImport'
import { RedoRequest } from '../../src/renderer/assets/maker/progress/RedoRequest'
import { heightHelp } from '../../src/renderer/settings/SettingsDialog'
import { SMALL_CHARACTER_HEIGHT_NOTICE } from '../../src/shared/maker/kinds'
import { stepName } from '../../src/shared/maker/steps'

const entry = (assetId: string, kind: AixelLibraryEntry['kind'], status: AixelLibraryEntry['status']): AixelLibraryEntry => ({
  source: { type: 'asset-tool', libraryId: 'lib', assetId, exportVersion: 1 }, name: assetId, kind, bundle: assetId, exportedAt: null,
  thumbnail: null, status, blockedWhy: null, installed: null, rooms: { rooms: 0, placements: 0 }, profile: { gameId: 'g', version: 1 }
})

it('「한꺼번에 가져오기」 counts new bundles and newer room materials, not new characters', () => {
  const entries = [entry('knight', 'character', 'new'), entry('bat', 'character', 'new'), entry('ring', 'effect', 'new'),
    entry('set', 'effect-set', 'new'), entry('stone', 'tileset', 'newer'), entry('old', 'prop', 'same')]
  const batch = batchPlan(entries)
  expect(batch.ordered.map((row) => row.source.assetId)).toEqual(['set', 'ring', 'stone'])
  expect(batch.fresh).toBe(2)
  expect(batch.updates).toBe(1)
  expect(batch.characters).toEqual(['knight', 'bat'])
  // Only characters left: nothing for one press.
  expect(batchPlan([entry('knight', 'character', 'new')]).ordered).toEqual([])
})

it('importing a new character opens the next new one, without 한꺼번에 가져오기 first (W65 review 3)', () => {
  const entries = [entry('knight', 'character', 'new'), entry('bat', 'character', 'new'), entry('ring', 'effect', 'same')]
  expect(batchPlan(entries).ordered).toEqual([])
  expect(nextCharacter(entries, 'knight')).toBe('bat')
  expect(nextCharacter([entry('bat', 'character', 'new')], 'bat')).toBeNull()
  // An update of a character already in the game does not walk on.
  expect(nextCharacter([entry('knight', 'character', 'newer'), entry('bat', 'character', 'new')], 'knight')).toBeNull()
})

it('a filter with nothing in it leaves nothing picked, so the right side does not keep the last character', () => {
  const entries = [entry('knight', 'character', 'same'), entry('ring', 'effect', 'new')]
  expect(pickInFilter(entries, 'newer', 'knight')).toBeNull()
  expect(pickInFilter(entries, 'new', 'knight')).toBe('ring')
  expect(pickInFilter(entries, 'all', 'knight')).toBe('knight')
})

const placement = { id: '05-map', label: '05 배치 초안', state: 'needs_review', attempt: 1, checks: [], outputs: [], canFix: true } as unknown as JobStep
const redo = (kind: 'map' | 'tileset', hasFix: boolean): string => renderToStaticMarkup(createElement(RedoRequest, {
  id: 'r', kind, weapon: false, steps: { redo: placement, shown: placement }, withFix: true, hasFix, dropsTouch: false, frozen: false,
  reason: { value: '', set: () => undefined, input: { current: null }, panel: { current: null } },
  actions: { onFix: () => undefined, onRedo: () => undefined },
  ...(kind === 'map' ? { roomEdits: { cells: 3, props: 1, send: true, setSend: () => undefined } } : {})
}))
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, text]) => text.replace(/<[^>]+>/g, ''))

it('a room placement draft has one 다시 요청, with 함께 보내기 (on) only when there are edits', () => {
  const edited = redo('map', true)
  expect(buttons(edited).filter((text) => text.includes('다시 요청'))).toHaveLength(1)
  expect(edited).toContain('고친 칸 3개 · 소품 1개 함께 보내기')
  expect(edited).toMatch(/type="checkbox" checked=""/)
  expect(redo('map', false)).not.toContain('함께 보내기')
})

it('other kinds keep their two request buttons', () => {
  expect(buttons(redo('tileset', true)).filter((text) => text.includes('다시 요청'))).toHaveLength(2)
})

it('says step names without numbers and the 기준 키 a multiple gives', () => {
  expect(stepName('02 칸 색상표')).toBe('칸 색상표')
  expect(SMALL_CHARACTER_HEIGHT_NOTICE).not.toMatch(/\d\d 회전/)
  expect(heightHelp(3, 16)).toMatch(/^지금 사람 48px · 한 칸 16px의 3배/)
  expect(heightHelp(null, 16)).toContain('기본 사람 64px')
})
