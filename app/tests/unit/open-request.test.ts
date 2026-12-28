import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createBlankRoom } from '../../src/main/maker/roomEditor'
import { parseOpenRequest, readOpenValue, resolveOpenRequest } from '../../src/main/openRequest'
import type { GameEntry } from '../../src/shared/types'

vi.mock('electron', () => ({ app: { getPath: vi.fn(), getAppPath: () => '.' } }))

let root = ''
beforeEach(() => { root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-open-'))) })
afterEach(() => rmSync(root, { recursive: true, force: true }))

const newGame = (change: Record<string, unknown> = {}) => ({
  screen: 'new-game', folder: '/games/lantern', name: '등불지기', size: [480, 270], view: 'side', genre: 'side-action', plan: { id: 'plan-1' }, ...change
})

it('keeps the aixel import request as it was, and ignores what is not for this app', () => {
  const request = { screen: 'aixel-import', library: '/lib', assetId: '30792c56-a85a-46f6-bd04-f5116caa1107', exportVersion: 2 }
  expect(parseOpenRequest(request)).toEqual(request)
  expect(parseOpenRequest({ ...request, exportVersion: 0 })).toBeNull()
  expect(parseOpenRequest({ screen: 'motions' })).toBeNull()
  expect(parseOpenRequest(null)).toBeNull()
  expect(readOpenValue('{')).toBeNull()
})

it('opens the tab of the library that sent the request, including a secondary link', () => {
  const library = join(root, 'paint')
  mkdirSync(library)
  const game = { id: 'game', path: root, name: 'game', godotPath: null, aixelLibrary: join(root, 'dot'), aixelExtraLibraries: [library] }
  const request = { screen: 'aixel-import' as const, library, assetId: '30792c56-a85a-46f6-bd04-f5116caa1107', exportVersion: 2 }
  expect(resolveOpenRequest(request, [game], game.id)).toEqual({ gameId: game.id, library, assetId: request.assetId, exportVersion: 2 })
})

it('takes a new game from a plan as sent', () => {
  expect(parseOpenRequest(newGame())).toEqual(newGame())
  const { genre: _, ...plain } = newGame({ view: 'angled' })
  expect(parseOpenRequest(plain)).toEqual(plain)
})

it.each([
  [{ folder: 'games/lantern' }, '전체 경로'],
  [{ folder: '/' }, '전체 경로'],
  [{ name: ' ' }, '이름'],
  [{ name: '두\n줄' }, '이름'],
  [{ name: '가'.repeat(81) }, '이름'],
  [{ size: [480] }, '화면 크기'],
  [{ size: [480, 270.5] }, '화면 크기'],
  [{ size: [480, 5000] }, '화면 크기'],
  [{ view: 'toString' }, '시점'],
  [{ genre: 'puzzle' }, '장르를 알 수 없습니다'],
  [{ view: 'top' }, '장르와 시점'],
  [{ plan: {} }, '어느 기획']
])('says why a new game cannot be taken: %j', (change, reason) => {
  expect(parseOpenRequest(newGame(change))).toEqual({ problem: expect.stringContaining(reason) })
})

it('refuses a new game where a folder already is', () => {
  const free = parseOpenRequest(newGame({ folder: join(root, 'free') }))!
  expect(resolveOpenRequest(free, [], null)).toEqual(free)
  expect(resolveOpenRequest(parseOpenRequest(newGame({ folder: root }))!, [], null)).toEqual({ problem: expect.stringContaining('이미 있는 폴더') })
})

it('opens a listed game or one of its rooms, and says so when there is none', () => {
  const path = join(root, 'game')
  mkdirSync(path)
  symlinkSync(path, join(root, 'alias'))
  const made = createBlankRoom(path, { view: 'side', tileSize: 16, size: [30, 17] }, 'right')
  if (!made.ok) throw new Error(made.message)
  const games: GameEntry[] = [{ id: 'g', path, name: 'Game', godotPath: null }]
  const open = (request: object) => resolveOpenRequest(parseOpenRequest({ screen: 'game', ...request })!, games, null)
  expect(open({ folder: join(root, 'alias') })).toEqual({ screen: 'game', gameId: 'g' })
  expect(open({ folder: path, room: made.room })).toEqual({ screen: 'game', gameId: 'g', room: { name: made.room, registered: false } })
  expect(open({ folder: path, room: 'nowhere' })).toEqual({ problem: expect.stringContaining('없는 방') })
  expect(open({ folder: root })).toEqual({ problem: expect.stringContaining('목록에 없는 게임') })
  expect(open({ folder: 3 })).toEqual({ problem: expect.stringContaining('전체 경로') })
})
