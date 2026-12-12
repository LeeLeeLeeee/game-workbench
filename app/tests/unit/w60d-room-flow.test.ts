import { expect, it, vi } from 'vitest'
import { screenRoomSize } from '../../src/shared/maker/map'
import type { RoomOverview } from '../../src/shared/overview'

vi.mock('../../src/renderer/ui', () => ({ Button: 'button', ScreenHeader: 'header', Spinner: 'span' }))
const { labelForRoom } = await import('../../src/renderer/assets/home/RoomList')

it('starts a new room one game screen big, in whole cells', () => {
  expect(screenRoomSize('side', 16, [384, 216])).toEqual([24, 14])
  expect(screenRoomSize('top-down', 16, [480, 270])).toEqual([30, 17])
  expect(screenRoomSize('side', 16, [64, 4000])).toEqual([8, 128])
  expect(screenRoomSize('quarter', 32, [480, 270])).toBeUndefined()
})

it('names the version in the game when it is not the one tried last', () => {
  const setup: RoomOverview['setup'] = { view: 'side', size: [24, 14] }
  const tried: RoomOverview['check'] = { version: 3, tried: { result: 'ok', note: '', at: '2026-12-12T00:00:00.000Z' } }
  expect(labelForRoom({ setup, check: tried, inGame: { version: 2, check: null } })).toBe('게임 2판 · 아직 안 해 봄')
  expect(labelForRoom({ setup, check: tried, inGame: { version: 3, check: tried } })).toBe('3판 · 직접 해 봄, 문제 없음')
  expect(labelForRoom({ setup, check: null })).toBe('아직 없음')
})
