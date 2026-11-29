import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { NewRoomForm } from '../../src/renderer/assets/maker/RoomEditor'

it('starts with the source room’s width and height', () => {
  const props = { gameId: 'g', source: 'cave', sourceTitle: '동굴', sourceSize: [24, 12] as [number, number], onCreated: () => {}, onCancel: () => {} }
  const form = renderToStaticMarkup(createElement(NewRoomForm, props))
  expect(form).toMatch(/가로 칸 수 <input[^>]+value="24"/)
  expect(form).toMatch(/세로 칸 수 <input[^>]+value="12"/)
})
