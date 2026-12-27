import { expect, it, vi } from 'vitest'
import { screenRoomSize } from '../../src/shared/maker/map'
import type { RoomOverview } from '../../src/shared/overview'

vi.mock('../../src/renderer/ui', () => ({ Button: 'button', ScreenHeader: 'header', Spinner: 'span' }))
const { labelForRoom, roomsOf } = await import('../../src/renderer/assets/home/RoomList')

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

it('says a saved version is not in the game yet, and a draft is a request still being written (W65d)', () => {
  const setup: RoomOverview['setup'] = { view: 'side', size: [24, 14] }
  const room: RoomOverview = { setup, check: null, inGame: { version: 2, check: null }, latest: 3 }
  expect(labelForRoom(room)).toBe('게임 2판 · 저장 3판')
  const registered = { name: 'bell', title: '큰 종 아래', kind: 'map' as const, detail: '', reviews: 0, working: 0, made: true, room }
  const draft = { char: 'new', title: '새 방', kind: 'map' as const, stage: null, state: 'draft' as const, task: '요청을 아직 저장하지 않았습니다',
    updatedAt: '', queued: null, inGame: false }
  const rows = roomsOf({ gameId: 'g', makes: [draft], registered: [registered], characterDir: 'assets/characters', dirExists: true } as never)
  expect(rows.find(({ name }) => name === 'bell')).toMatchObject({ state: '내 차례', note: '방 판 3 · 게임 반영 전' })
  expect(rows.find(({ name }) => name === 'new')).toMatchObject({ state: '내 차례', stage: '요청 작성 중', note: '요청 전' })
})

it('tells the export its start room, its rooms and the saved versions it leaves out (W65d)', async () => {
  const { exportRooms } = await import('../../src/shared/overview')
  const setup: RoomOverview['setup'] = { view: 'side', size: [24, 14] }
  const row = (name: string, title: string, room: RoomOverview) => ({ name, title, kind: 'map' as const, detail: '', reviews: 0, working: 0, made: true, room })
  expect(exportRooms({ makes: [], registered: [
    row('hall', '종탑 1층 입구', { setup, check: null, start: {}, inGame: { version: 1, check: null }, latest: 1 }),
    row('bell', '큰 종 아래', { setup, check: null, inGame: { version: 2, check: null }, latest: 3, standin: true })
  ] })).toEqual({ start: { name: 'hall', title: '종탑 1층 입구' }, count: 2, standins: [{ name: 'bell', title: '큰 종 아래' }],
    behind: [{ name: 'bell', title: '큰 종 아래', inGame: 2, latest: 3 }] })
})

it('offers 「<이름> 2」 when a room of that name is already listed (W65d)', async () => {
  const { roomNameSuggestion } = await import('../../src/shared/overview')
  const setup: RoomOverview['setup'] = { view: 'side', size: [24, 14] }
  const overview = { makes: [{ char: 'bell_2', title: '큰 종 아래 2', kind: 'map' as const, stage: null, state: 'review' as const, task: '', updatedAt: '', queued: null, inGame: false }],
    registered: [{ name: 'bell', title: '큰 종 아래', kind: 'map' as const, detail: '', reviews: 0, working: 0, made: true, room: { setup, check: null } }] }
  expect(roomNameSuggestion('큰 종 아래', overview)).toBe('큰 종 아래 3')
  expect(roomNameSuggestion(' 종탑 입구 ', overview)).toBeNull()
  // A draft being edited does not clash with its own name.
  expect(roomNameSuggestion('큰 종 아래 2', overview, 'bell_2')).toBeNull()
})
