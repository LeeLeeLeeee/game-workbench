import { expect, it } from 'vitest'
import { DEFAULT_END_TEXT, readGameScreen, screenAnchor, screenPosition, withCounterHidden, withEndText } from '../../src/shared/gameScreen'

it('reads only supported pieces, game-relative PNGs, and a single anchor per axis', () => {
  const good = { version: 1, health: { at: { center: -8, top: 6 }, style: 'hearts', image: 'assets/heart.png' }, damageNumbers: true }
  expect(readGameScreen(good)).toEqual(good)
  expect(readGameScreen({ ...good, pause: true })).toEqual({ ...good, pause: true })
  expect(readGameScreen({ ...good, hideHealthInTalk: true })).toEqual({ ...good, hideHealthInTalk: true })
  expect(readGameScreen({ ...good, hideHealthInTalk: false })).toBeNull()
  for (const pause of [false, 1, 'true', {}]) expect(readGameScreen({ ...good, pause })).toBeNull()
  for (const health of [
    { ...good.health, style: ['hearts'] },
    { ...good.health, image: 'assets/../heart.png' },
    { ...good.health, at: { center: 0, right: 8, top: 6 } },
    { ...good.health, at: { left: -1, top: 6 } },
    { ...good.health, at: { right: 5, top: 0.5 } },
  ]) expect(readGameScreen({ ...good, health })).toBeNull()
  expect(readGameScreen({ ...good, boss: { at: { left: 0, top: 0 }, width: 0 } })).toBeNull()
  expect(readGameScreen({ ...good, damageNumbers: false })).toBeNull()
  expect(readGameScreen({ ...good, version: 2 })).toBeNull()
})

it('keeps a snapped piece centered and a free piece against its nearest edges', () => {
  const size = [80, 14] as const
  const center = screenAnchor([198, 8], [480, 270], size, true)
  const right = screenAnchor([392, 248], [480, 270], size, false)
  expect(center).toEqual({ center: 0, top: 8 })
  expect(right).toEqual({ right: 8, bottom: 8 })
  expect(screenPosition(center, [480, 270], size)).toEqual([200, 8])
  expect(screenPosition(center, [640, 360], size)).toEqual([280, 8])
  expect(screenPosition(right, [640, 360], size)).toEqual([552, 338])
  expect(screenPosition(right, [60, 20], size)).toEqual([0, 0])
})

it('saves integral edge offsets when screen fitting gives fractional bounds', () => {
  const screen = [1280 / 3, 240] as const
  const size = [80, 12.25] as const
  expect(screenAnchor([400, 230], screen, size, false)).toEqual({ right: 0, bottom: 0 })
  expect(screenAnchor([340, 220], screen, size, false)).toEqual({ right: 7, bottom: 8 })
})

it('keeps the end text only when it is not the usual one', () => {
  const layout = { version: 1 as const, damageNumbers: true as const }
  const own = withEndText(layout, ' 마을에 평화가 왔습니다 ')
  expect(own).toEqual({ ...layout, end: { text: '마을에 평화가 왔습니다' } })
  expect(readGameScreen(own)).toEqual(own)
  for (const text of ['', '  ', DEFAULT_END_TEXT]) expect(withEndText(own, text)).toEqual(layout)
  for (const end of [{}, { text: ' ' }, { text: 3 }, { text: 'a\nb' }, { text: 'a'.repeat(41) }, { text: 'a', size: 2 }]) expect(readGameScreen({ ...layout, end })).toBeNull()
})

it('hides only automatic counters without dropping their placements or leaving a new field after showing them', () => {
  const placed = { version: 1, health: { at: { left: 8, top: 5 }, style: 'bar' } } as const
  const hidden = withCounterHidden(withCounterHidden(placed, 'health', true), 'ammo', true)
  expect(readGameScreen(hidden)).toEqual({ ...placed, hidden: { health: true, ammo: true } })
  expect(withCounterHidden(withCounterHidden(hidden, 'ammo', false), 'health', false)).toEqual(placed)
  for (const invalid of [null, [], {}, { health: false }, { ammo: 1 }, { coin: true }]) {
    expect(readGameScreen({ ...placed, hidden: invalid })).toBeNull()
  }
})

it('keeps start artwork and text when switched off and validates both lines like screen_layout.gd', () => {
  const start = { title: '🌙'.repeat(20), play: '출발'.repeat(8), background: 'assets/sea.png', logo: 'assets/title.png', disabled: true }
  expect(readGameScreen({ version: 1, start })?.start).toEqual(start)
  for (const change of [{ title: ' ' }, { title: start.title + '!' }, { play: 'a\nb' }, { play: start.play + '!' },
    { background: '/sea.png' }, { logo: '../title.png' }, { disabled: false }, { extra: true }]) {
    expect(readGameScreen({ version: 1, start: { ...start, ...change } })).toBeNull()
  }
})
