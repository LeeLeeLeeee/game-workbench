import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { scanCleanup, trashCleanup, type CleanupBusy } from '../../src/main/cleanup'
import { localDay } from '../../src/shared/cleanup'
import { writeSettings } from '../../src/main/workbench'

let game = ''
const make = (...parts: string[]): string => join(game, 'art/make', ...parts)
const now = Date.now()
const ago = (path: string, ms: number): void => utimesSync(path, new Date(now - ms), new Date(now - ms))
const idle: CleanupBusy = { animation: () => false, make: () => false }

/** An animation request folder as the app writes it (only what 정리 reads). */
function request(id: string, asset: string, motion: string, marker: 'published' | 'superseded' | null = null): string {
  const dir = make('.animations', 'a1b2c3d4e5f60718', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'request.json'), JSON.stringify({ version: 1, id, asset, motion, createdAt: '2026-11-24T00:00:00.000Z' }))
  writeFileSync(join(dir, 'frame-0.png'), 'x'.repeat(100))
  if (marker) writeFileSync(join(dir, `${marker}.json`), JSON.stringify({ id }))
  return dir
}

function attempt(char: string, step: string, n: number): string {
  const dir = make(char, step, `_attempt-${n}`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'base.png'), 'y'.repeat(50))
  return dir
}

function job(id: string, result: boolean, age: number): string {
  const dir = make('.aseprite-bridge', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'request.json'), '{}')
  if (result) { writeFileSync(join(dir, 'result.json'), '{"ok":true}'); ago(join(dir, 'result.json'), age) } else ago(dir, age)
  return dir
}

const ids = {
  leftover: '11111111-1111-4111-8111-111111111111',
  published: '22222222-2222-4222-8222-222222222222',
  superseded: '33333333-3333-4333-8333-333333333333',
  live: '44444444-4444-4444-8444-444444444444',
  working: '55555555-5555-4555-8555-555555555555',
  orphan: '66666666-6666-4666-8666-666666666666'
}

beforeEach(() => {
  game = realpathSync(mkdtempSync(join(tmpdir(), 'wb-cleanup-')))
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: null })
  mkdirSync(join(game, 'assets/characters/spider'), { recursive: true })
  writeFileSync(join(game, 'assets/characters/spider/asset.json'), JSON.stringify({ version: 1, motions: { walk: { frameWidth: 4, frameHeight: 4, frameCount: 2 } } }))
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

it('lists what nothing reads again, with why, and leaves out finals, live requests and work an agent is on', () => {
  request(ids.leftover, 'spider', 'walk')
  request(ids.published, 'spider', 'walk', 'published')
  request(ids.superseded, 'spider', 'attack', 'superseded')
  request(ids.live, 'spider', 'attack')
  request(ids.working, 'spider', 'attack', 'superseded')
  request(ids.orphan, 'ghost', 'walk')
  mkdirSync(make('spider'), { recursive: true })
  writeFileSync(make('spider', 'status.json'), JSON.stringify({ steps: { '05-joints': { state: 'done' }, '06-parts': { state: 'needs_review' } } }))
  attempt('spider', '05-joints', 1)
  attempt('spider', '06-parts', 2)
  attempt('spider', '06-parts', 1)
  attempt('mouse', '06-parts', 1)
  job('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, 5 * 60_000)
  job('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true, 10_000)
  job('cccccccc-cccc-4ccc-8ccc-cccccccccccc', false, 2 * 24 * 60 * 60_000)
  job('dddddddd-dddd-4ddd-8ddd-dddddddddddd', false, 60_000)

  const busy: CleanupBusy = { animation: (_asset, id) => id === ids.working, make: (char) => char === 'mouse' }
  const { items } = scanCleanup(game, busy, now)
  const of = (id: string) => items.find((item) => item.id.endsWith(id))

  expect(of(ids.leftover)).toMatchObject({ group: 'animation', title: 'spider · walk', suggested: true, bytes: expect.any(Number) })
  expect(of(ids.leftover)!.reason).toContain('walk 동작을 이미 게임에 넣었습니다')
  expect(of(ids.superseded)!.reason).toContain('이어받았습니다')
  expect(of(ids.orphan)!.reason).toContain('없어졌습니다')
  for (const id of [ids.published, ids.live, ids.working]) expect(of(id)).toBeUndefined()

  // A confirmed step's attempts are ticked; a step still being checked keeps its own kind, never ticked (G-082).
  const attempts = items.filter((item) => item.group === 'attempt' || item.group === 'checking')
  expect(attempts.map((item) => [item.group, item.title, item.suggested])).toEqual([
    ['attempt', 'spider · 05 관절 맞추기 · 1번째 시도', true],
    ['checking', 'spider · 06 부위 나누기·저장 · 1번째 시도', false],
    ['checking', 'spider · 06 부위 나누기·저장 · 2번째 시도', false]
  ])
  // The item's id names the job folders it shows (V4b review P2).
  expect(items.filter((item) => item.group === 'bridge')).toEqual([expect.objectContaining({ id: expect.stringMatching(/^bridge:[0-9a-f-]+,[0-9a-f-]+$/), title: '끝난 작업 2개', suggested: true })])
})

it('trashes only what a fresh scan still lists, every finished bridge job with its item', async () => {
  const leftover = request(ids.leftover, 'spider', 'walk')
  const live = request(ids.live, 'spider', 'attack')
  const done = job('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, 5 * 60_000)
  const fresh = job('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true, 10_000)
  const trashed: string[] = []
  const trash = async (path: string): Promise<void> => { trashed.push(path); rmSync(path, { recursive: true }) }

  const scanned = scanCleanup(game, idle, now).items
  const id = scanned.find((item) => item.id.endsWith(ids.leftover))!.id
  const bridge = scanned.find((item) => item.group === 'bridge')!.id
  const r = await trashCleanup(game, [id, bridge, 'art/make/.animations/a1b2c3d4e5f60718/' + ids.live, '../outside'], idle, trash, now)

  expect(r).toEqual({ ok: true, trashed: 2, bytes: expect.any(Number), skipped: 2 })
  expect(trashed.sort()).toEqual([done, leftover].sort())
  expect(existsSync(live)).toBe(true)
  expect(existsSync(fresh)).toBe(true)
})

it('takes only the bridge jobs the page showed, not one that finished after it listed them (V4b review P2)', async () => {
  const shown = job('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, 5 * 60_000)
  const bridge = scanCleanup(game, idle, now).items.find((item) => item.group === 'bridge')!
  expect(bridge.title).toBe('끝난 작업 1개')
  // Another job's result appears and is a minute old by the time 휴지통으로 is pressed.
  const later = job('cccccccc-cccc-4ccc-8ccc-cccccccccccc', true, 2 * 60_000)
  const trashed: string[] = []
  const r = await trashCleanup(game, [bridge.id], idle, async (path) => { trashed.push(path); rmSync(path, { recursive: true }) }, now)
  expect(r).toEqual({ ok: true, trashed: 1, bytes: expect.any(Number), skipped: 0 })
  expect(trashed).toEqual([shown])
  expect(existsSync(later)).toBe(true)
})

it('stops at a trash failure and says how many went before it', async () => {
  request(ids.leftover, 'spider', 'walk')
  request(ids.orphan, 'ghost', 'walk')
  const items = scanCleanup(game, idle, now).items
  let calls = 0
  const r = await trashCleanup(game, items.map((item) => item.id), idle, async () => { calls += 1; if (calls === 2) throw new Error('휴지통 이동 실패') }, now)
  expect(r).toEqual({ ok: false, message: '1개를 휴지통으로 옮긴 뒤 멈췄습니다: 휴지통 이동 실패' })
})

/** A made asset folder as the maker writes it (only what 정리 reads). */
function asset(char: string, steps: Record<string, string>, extra: Record<string, string> = {}): string {
  const dir = make(char)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'spec.json'), '{}')
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ updatedAt: '2026-11-26T16:05:30.934Z', steps: Object.fromEntries(Object.entries(steps).map(([id, state]) => [id, { state }])) }))
  for (const [file, body] of Object.entries(extra)) writeFileSync(join(dir, file), body)
  return dir
}

it('lists a made asset not in the game as a whole, never ticked, and leaves out finished and worked-on ones (G-083)', () => {
  asset('mine_tiles', { '01-design': 'done', '04-touch': 'failed', '05-tileset': 'pending' }, { '_display.json': JSON.stringify({ name: '갱도 타일' }) })
  asset('mine_tiles16', { '01-design': 'done' }, { 'registered.json': '{}' })
  asset('busy_one', { '01-design': 'needs_review' })
  mkdirSync(make('no_spec'), { recursive: true })
  const busy: CleanupBusy = { animation: () => false, make: (char) => char === 'busy_one' }
  const rows = scanCleanup(game, busy, now).items.filter((item) => item.group === 'unfinished')
  expect(rows).toEqual([expect.objectContaining({ id: 'art/make/mine_tiles', title: '갱도 타일 (mine_tiles)', suggested: false, at: '2026-11-26T16:05:30.934Z' })])
  expect(rows[0].reason).toContain('04 손질 실패')
})

it('trashes a whole asset once, with its own attempts that went with it', async () => {
  const dir = asset('mine_tiles', { '01-design': 'done', '04-touch': 'failed' })
  const old = attempt('mine_tiles', '01-design', 1)
  const items = scanCleanup(game, idle, now).items
  const trashed: string[] = []
  const r = await trashCleanup(game, [old, dir].map((path) => items.find((item) => join(game, item.id) === path)!.id), idle,
    async (path) => { trashed.push(path); rmSync(path, { recursive: true }) }, now)
  expect(r).toEqual({ ok: true, trashed: 1, bytes: expect.any(Number), skipped: 0 })
  expect(trashed).toEqual([dir])
})

it('shows the day in the user\'s time zone, not UTC (G-081)', () => {
  const zone = process.env.TZ
  try {
    process.env.TZ = 'Asia/Seoul'
    expect(localDay('2026-11-26T16:05:30.934Z')).toBe('2026-11-27')
    process.env.TZ = 'UTC'
    expect(localDay('2026-11-26T16:05:30.934Z')).toBe('2026-11-26')
    expect(localDay('not a date')).toBe('')
  } finally {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  }
})
