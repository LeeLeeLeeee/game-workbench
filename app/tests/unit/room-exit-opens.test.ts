import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RoomExitLinkFields } from '../../src/renderer/assets/maker/RoomPlacementPanel'

// W62b: rooms seen from above and quarter-view rooms fight in play too, so every exit offers 「적을 다 잡으면」.
it('offers 「적을 다 잡으면」 for an exit in any view', () => {
  const fields = renderToStaticMarkup(createElement(RoomExitLinkFields, {
    exit: { id: 'gate', cell: [3, 0] }, rooms: [], switches: [], disabled: false, change: () => {}
  }))
  expect(fields).toContain('<option value="enemy-clear">적을 다 잡으면</option>')
  expect(fields).not.toContain('옆모습 방에서만')
})
