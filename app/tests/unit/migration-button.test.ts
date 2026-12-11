import { describe, expect, it } from 'vitest'
import { hasMigrationWork } from '../../src/renderer/assets/home/AssetsHome'

// 3-12: 「aixel 일괄 이전」 hides when nothing is left to move, but a registered asset aixel does not manage still is
// (its screen says 「먼저 aixel로 이전하세요」), even with no make row for it.
describe('「aixel 일괄 이전」 button (3-12)', () => {
  it('shows for a registered asset aixel does not manage, with no make left', () => {
    expect(hasMigrationWork([], [{ kind: 'character' }])).toBe(true)
    expect(hasMigrationWork([{ state: 'moved', kind: 'character' }], [{ kind: 'prop' }])).toBe(true)
  })

  it('shows for a made asset not moved yet', () => {
    expect(hasMigrationWork([{ state: 'review', kind: 'character' }], [])).toBe(true)
  })

  it('hides when everything is moved or aixel-managed, and for rooms', () => {
    expect(hasMigrationWork([{ state: 'moved', kind: 'character' }, { state: 'review', kind: 'map' }],
      [{ kind: 'character', aixelManaged: true }, { kind: 'map' }])).toBe(false)
  })
})
