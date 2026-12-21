import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { NewRoomForm } from '../../src/renderer/assets/maker/RoomEditor'

it('starts with the source room’s width and height', () => {
  const props = { gameId: 'g', source: 'cave', sourceSize: [24, 12] as [number, number], perimeterWalls: 3, waitForSource: async () => {}, onCreated: () => {}, onCancel: () => {} }
  const form = renderToStaticMarkup(createElement(NewRoomForm, props))
  expect(form).toMatch(/가로 칸 수 <input[^>]+value="24"/)
  expect(form).toMatch(/세로 칸 수 <input[^>]+value="12"/)
})

it('turns off copying the edge walls of a room without any, with the reason (W93 #10)', () => {
  const props = { gameId: 'g', source: 'cave', sourceSize: [24, 12] as [number, number], perimeterWalls: 0, waitForSource: async () => {}, onCreated: () => {}, onCancel: () => {} }
  const form = renderToStaticMarkup(createElement(NewRoomForm, props))
  expect(form).toMatch(/<input type="checkbox" disabled=""\/>둘레 벽도 이어받기<small> · 둘레 벽 없음<\/small>/)
})
