import { expect, it } from 'vitest'
import { genreChanges } from '../../src/renderer/settings/SettingsDialog'
import type { SettingsView } from '../../src/shared/types'

it('장르를 골라도 게임이 정한 화면 크기는 바뀌었다고 하지 않는다', () => {
  const make = { view: 'side', tileSize: 16 } as const
  const before = {} as SettingsView
  const after = { screen: { width: 384, height: 216, scale: 3 } } as SettingsView
  expect(genreChanges(before, make, after, make)).toBe('게임 화면 384 × 216px · 3배로 바꿨습니다.')
  expect(genreChanges(before, make, { ...after, ownScreen: [480, 270] }, make)).toBe('')
})
