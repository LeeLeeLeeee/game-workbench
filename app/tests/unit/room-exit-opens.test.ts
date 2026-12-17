import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RoomExitConditionFields, RoomExitFields } from '../../src/renderer/assets/maker/RoomPlacementPanel'

// W62b: rooms seen from above and quarter-view rooms fight in play too, so every exit offers 「적을 다 잡으면」.
it('offers 「적을 다 잡으면」 for an exit in any view', () => {
  const fields = renderToStaticMarkup(createElement(RoomExitConditionFields, {
    exit: { id: 'gate', cell: [3, 0] }, switches: [], disabled: false, change: () => {}
  }))
  expect(fields).toContain('<option value="enemy-clear">적을 다 잡으면</option>')
  expect(fields).toContain('<option value="key">열쇠</option>')
  expect(fields).not.toContain('옆모습 방에서만')
})

it('shows both exit picture positions and marks the current choice when supported', () => {
  const fields = (position?: Parameters<typeof RoomExitFields>[0]['position']) =>
    renderToStaticMarkup(createElement(RoomExitFields, {
      exit: { id: 'gate', frame: 'door' }, choices: { frames: ['door'], props: [] }, props: {},
      disabled: false, position, onId: () => {}, onFrame: () => {}
    }))
  expect(fields()).not.toContain('그림 위치')
  const fitted = fields({ value: 'cell', change: () => {} })
  const legacy = fields({ value: undefined, change: () => {} })
  expect(fitted).toContain('aria-pressed="true">칸에 맞춤</button>')
  expect(fitted).toContain('aria-pressed="false">예전 자리</button>')
  expect(legacy).toContain('aria-pressed="false">칸에 맞춤</button>')
  expect(legacy).toContain('aria-pressed="true">예전 자리</button>')
})
