import { expect, it } from 'vitest'
import { importReturn, type AssetsRoute } from '../../src/renderer/assets/home/AssetsMenu'

// W99 g3 s2-F10: 등록 에셋에서 「aixel에서 가져오기」를 다녀오면 보던 동작·컷·옆 탭으로 돌아온다.
it('W99 g3: a registered asset returns from aixel에서 가져오기 to the motion, cut and side tab it showed', () => {
  const route: AssetsRoute = { view: 'registered', name: '거미', location: null, roomList: true }
  expect(importReturn(route, { name: '거미', motion: 'attack', frame: 1, side: 'equipment' }))
    .toEqual({ view: 'registered', name: '거미', location: { name: '거미', motion: 'attack', frame: 1, side: 'equipment' }, roomList: true })
})

it('W99 g3: other screens return to themselves', () => {
  const route: AssetsRoute = { view: 'make', char: '거미' }
  expect(importReturn(route, { name: '거미', motion: 'attack', frame: 1 })).toBe(route)
  expect(importReturn({ view: 'home' }, undefined)).toEqual({ view: 'home' })
})
