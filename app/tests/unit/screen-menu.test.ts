import { expect, it } from 'vitest'
import { menuPlace } from '../../src/renderer/assets/home/ScreenMenu'

it('keeps the panel on a small screen and its usual edges on a larger one', () => {
  expect(menuPlace([480, 270], true).end).toEqual({ left: 113, top: 24, width: 254, height: 225 })
  expect(menuPlace([320, 180], true).end).toEqual({ left: 33, top: 0, width: 254, height: 180 })
})
