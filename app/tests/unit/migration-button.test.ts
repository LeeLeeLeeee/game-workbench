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

// Review b1 (W99 g1): an entry 「다시 조사」 queued for 「옮기기」 keeps its 손질본 choice, 다시 조사 and 그만두기, and the
// note on when a first Aseprite hand edit reaches the game.
describe('a queued 일괄 이전 entry', () => {
  it('keeps the pick, its controls and the hand edit note', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { MigrationEntryRow } = await import('../../src/renderer/assets/aixel/MigrationScreen')
    const { migrationHandEditNote } = await import('../../src/shared/migration')
    const last = 'art/make/hero/last.aseprite'
    const html = renderToStaticMarkup(createElement(MigrationEntryRow, {
      entry: {
        entryId: 'e', assetId: null, prepared: null, comparison: null, registration: null, ownership: null, published: null,
        source: { originalPath: 'art/make/hero', name: '주인공', kind: 'character', files: {}, absentPaths: [], references: [],
          destination: { mode: 'registered', makerDir: 'art/make/hero', registeredDir: 'assets/characters/hero' }, basis: { inputs: [], evidence: [], checks: [] } },
        status: { state: 'pending' }, recheck: { entryId: 'e', lastEdit: last },
        queuedFrom: { state: 'deferred', step: 'prepare', reason: 'comparison-differs', candidates: ['art/make/hero/first.aseprite', last], message: '손질본이 둘입니다.', fix: '하나를 고르세요.' }
      },
      lockReason: null, recheck: () => undefined, abandon: () => undefined
    }))
    expect(html).toContain('<b>대기</b>')
    expect(html).toContain('다시 조사함 · 「옮기기」에서 옮김')
    expect(html).toContain(`<option selected="">${last}</option>`)
    expect(html).toContain('다시 조사</button>')
    expect(html).toContain('이 항목 그만두기')
    expect(html).toContain(migrationHandEditNote)
  })
})
