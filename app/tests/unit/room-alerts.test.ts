import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { newImportKeys, RoomGodotRow } from '../../src/renderer/assets/maker/RoomVersionsPanel'
import type { RoomActorImage } from '../../src/shared/maker/room'

const row = (alertKeys: string[]) => renderToStaticMarkup(createElement(RoomGodotRow, {
  versions: { versions: [], next: 1 }, current: undefined, changes: 0, working: '', disabled: false, alerts: null, alertKeys,
  approvalPending: false, publishNote: '', onMark: vi.fn()
}))

it('says on the closed button of a narrow window how many alerts came', () => {
  expect(row([])).toContain('알림 보기')
  expect(row(['a', 'b'])).toContain('새 알림 2')
})

it('counts a character once for each import a person has not acknowledged', () => {
  const importedAt = '2026-12-28T10:00:00Z', savedAt = '2026-12-28T09:00:00Z'
  const actors = { fox: { aixel: { importedAt } } as RoomActorImage }
  expect(newImportKeys(actors, ['fox', 'fox', 'gone'], savedAt, {})).toEqual([`fox ${importedAt}`])
  expect(newImportKeys(actors, ['fox'], savedAt, { fox: importedAt })).toEqual([])
  expect(newImportKeys(actors, ['fox'], undefined, {})).toEqual([])
})
