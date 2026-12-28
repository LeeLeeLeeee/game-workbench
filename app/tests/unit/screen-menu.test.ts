import { expect, it } from 'vitest'
import { menuPlace } from '../../src/renderer/assets/home/ScreenMenu'

it('keeps the panel on a small screen and its usual edges on a larger one', () => {
  expect(menuPlace([480, 270], true).end).toEqual({ left: 113, top: 24, width: 254, height: 225 })
  expect(menuPlace([320, 180], true).end).toEqual({ left: 33, top: 0, width: 254, height: 180 })
})

it('keeps the title and the buttons of the start screen on a small or tall one', () => {
  const place = (screen: [number, number], play?: string) => menuPlace(screen, false, false, { title: '등불', play })
  expect(place([480, 270])).toMatchObject({ again: { left: 266, top: 97 }, title: { left: 206, top: 14, width: 264, height: 68 } })
  expect(place([960, 540])).toMatchObject({ again: { left: 532, top: 194 }, title: { left: 206, top: 14, width: 264, height: 68 } })
  for (const screen of [[320, 180], [270, 480]] as [number, number][]) for (const play of [undefined, '첫 번째 방에서 시작하기']) {
    const { again, title } = place(screen, play)
    expect(title!.left).toBeGreaterThanOrEqual(0)
    expect(title!.top).toBeGreaterThanOrEqual(0)
    expect(title!.left + title!.width).toBeLessThanOrEqual(screen[0])
    expect(title!.top + title!.height).toBeLessThanOrEqual(again.top)
    expect(again.left + again.width).toBeLessThanOrEqual(screen[0])
    expect(again.top + again.height).toBeLessThanOrEqual(screen[1])
  }
})
