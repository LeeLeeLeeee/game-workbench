import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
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
  const r = await trashCleanup(game, [{ id, group: 'animation' }, { id: bridge, group: 'bridge' }, { id: 'art/make/.animations/a1b2c3d4e5f60718/' + ids.live, group: 'animation' }, { id: '../outside', group: 'attempt' }], idle, trash, now)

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
  const r = await trashCleanup(game, [{ id: bridge.id, group: 'bridge' }], idle, async (path) => { trashed.push(path); rmSync(path, { recursive: true }) }, now)
  expect(r).toEqual({ ok: true, trashed: 1, bytes: expect.any(Number), skipped: 0 })
  expect(trashed).toEqual([shown])
  expect(existsSync(later)).toBe(true)
})

it('stops at a trash failure and says how many went before it', async () => {
  request(ids.leftover, 'spider', 'walk')
  request(ids.orphan, 'ghost', 'walk')
  const items = scanCleanup(game, idle, now).items
  let calls = 0
  const r = await trashCleanup(game, items.map((item) => ({ id: item.id, group: item.group })), idle, async () => { calls += 1; if (calls === 2) throw new Error('휴지통 이동 실패') }, now)
  expect(r).toEqual({ ok: false, message: '1개를 휴지통으로 옮긴 뒤 멈췄습니다: 휴지통 이동 실패' })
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

// T7 re-review P2-1: the page ticked an attempt of a confirmed step; the step is asked again before the list reloads.
it('skips a pick whose kind changed since the page listed it, and moves the one that did not', async () => {
  mkdirSync(make('spider'), { recursive: true })
  writeFileSync(make('spider', 'status.json'), JSON.stringify({ steps: { '05-joints': { state: 'done' }, '06-parts': { state: 'done' } } }))
  const joints = attempt('spider', '05-joints', 1)
  const parts = attempt('spider', '06-parts', 1)
  const picks = scanCleanup(game, idle, now).items.map((item) => ({ id: item.id, group: item.group }))
  writeFileSync(make('spider', 'status.json'), JSON.stringify({ steps: { '05-joints': { state: 'done' }, '06-parts': { state: 'needs_review' } } }))
  const r = await trashCleanup(game, picks, idle, async (path) => { rmSync(path, { recursive: true }) }, now)
  expect(r).toEqual({ ok: true, trashed: 1, bytes: expect.any(Number), skipped: 1 })
  expect(existsSync(joints)).toBe(false)
  expect(existsSync(parts)).toBe(true)
})

// T7 re-review P1-1 (also at f98c355): the game's character folder set inside an attempt folder.
it('never lists or moves a folder that holds the game\'s character folder', async () => {
  mkdirSync(make('hero'), { recursive: true })
  writeFileSync(make('hero', 'status.json'), JSON.stringify({ steps: { '05-joints': { state: 'done' } } }))
  const held = attempt('hero', '05-joints', 1)
  const free = attempt('hero', '05-joints', 2)
  writeSettings(game, { characterDir: 'art/make/hero/05-joints/_attempt-1/characters', palette: null, defaultFps: null })
  mkdirSync(join(held, 'characters/knight'), { recursive: true })
  writeFileSync(join(held, 'characters/knight/asset.json'), '{}')
  const items = scanCleanup(game, idle, now).items
  expect(items.map((item) => item.title)).toEqual(['hero · 05 관절 맞추기 · 2번째 시도'])
  const r = await trashCleanup(game, [{ id: 'art/make/hero/05-joints/_attempt-1', group: 'attempt' }, { id: items[0].id, group: 'attempt' }], idle,
    async (path) => { rmSync(path, { recursive: true }) }, now)
  expect(r).toEqual({ ok: true, trashed: 1, bytes: expect.any(Number), skipped: 1 })
  expect(existsSync(join(held, 'characters/knight/asset.json'))).toBe(true)
  expect(existsSync(free)).toBe(false)
})

/** hero's 05-joints confirmed, with attempt 1 and 2, and 06-parts confirmed with attempt 1. */
function hero(): { a: string; b: string; c: string } {
  mkdirSync(make('hero'), { recursive: true })
  writeFileSync(make('hero', 'status.json'), JSON.stringify({ steps: { '05-joints': { state: 'done' }, '06-parts': { state: 'done' } } }))
  return { a: attempt('hero', '05-joints', 1), b: attempt('hero', '05-joints', 2), c: attempt('hero', '06-parts', 1) }
}
const character = (dir: string): void => writeSettings(game, { characterDir: dir, palette: null, defaultFps: null })
const titles = (): string[] => scanCleanup(game, idle, now).items.map((item) => item.title)

// T7 final P1-1: the setting names the folder in another case; a case-insensitive volume reads the same folder.
it('protects the character folder named in another case', () => {
  const { a } = hero()
  if (!existsSync(make('HERO'))) return // a case-sensitive volume: two different folders
  mkdirSync(join(a, 'knight'), { recursive: true })
  character('art/make/HERO/05-joints/_attempt-1')
  expect(titles()).not.toContain('hero · 05 관절 맞추기 · 1번째 시도')
})

// T7 final P2-1: the character folder the game reads is a link inside an attempt.
it('protects an attempt that holds the link the game reads its characters through', () => {
  const { a } = hero()
  mkdirSync(join(game, 'assets/characters/knight'), { recursive: true })
  symlinkSync(join(game, 'assets/characters'), join(a, 'characters'))
  character('art/make/hero/05-joints/_attempt-1/characters')
  expect(titles()).not.toContain('hero · 05 관절 맞추기 · 1번째 시도')
})

// T7 final P1-2: while the first folder goes, the second becomes protected or its step is asked again.
it('checks each folder again right before it goes', async () => {
  const { a, b, c } = hero()
  const picks = scanCleanup(game, idle, now).items.filter((item) => item.group === 'attempt').map((item) => ({ id: item.id, group: item.group }))
  const moved: string[] = []
  const r = await trashCleanup(game, picks, idle, async (path) => {
    if (moved.length === 0) {
      mkdirSync(join(b, 'characters/knight'), { recursive: true })
      character('art/make/hero/05-joints/_attempt-2/characters')
      writeFileSync(make('hero', 'status.json'), JSON.stringify({ steps: { '05-joints': { state: 'done' }, '06-parts': { state: 'needs_review' } } }))
    }
    moved.push(path)
    rmSync(path, { recursive: true })
  }, now)
  expect(moved).toEqual([a])
  expect(r).toEqual({ ok: true, trashed: 1, bytes: expect.any(Number), skipped: 2 })
  expect(existsSync(b) && existsSync(c)).toBe(true)
})

// T7 final P3-1: one finished Aseprite job holds the character folder; the others can still go.
it('leaves out only the Aseprite job that holds the character folder', async () => {
  const held = job('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, 5 * 60_000)
  const free = job('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true, 5 * 60_000)
  const before = scanCleanup(game, idle, now).items.find((item) => item.group === 'bridge')!
  mkdirSync(join(held, 'characters'), { recursive: true })
  character('art/make/.aseprite-bridge/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/characters')
  expect(scanCleanup(game, idle, now).items.filter((item) => item.group === 'bridge').map((item) => item.title)).toEqual(['끝난 작업 1개'])
  const moved: string[] = []
  await trashCleanup(game, [{ id: before.id, group: 'bridge' }], idle, async (path) => { moved.push(path); rmSync(path, { recursive: true }) }, now)
  expect(moved).toEqual([free])
})

// T7 last P2: the check right before each folder goes reads that folder, not the whole game again.
it('checks only the folder about to go, not every asset again', async () => {
  for (let n = 0; n < 30; n++) {
    mkdirSync(make(`a${n}`), { recursive: true })
    writeFileSync(make(`a${n}`, 'status.json'), JSON.stringify({ steps: { '05-joints': { state: 'done' } } }))
    attempt(`a${n}`, '05-joints', 1)
  }
  let asked = 0
  const counting: CleanupBusy = { animation: () => false, make: () => { asked += 1; return false } }
  const picks = scanCleanup(game, counting, now).items.map((item) => ({ id: item.id, group: item.group }))
  asked = 0
  const r = await trashCleanup(game, picks, counting, async (path) => { rmSync(path, { recursive: true }) }, now)
  expect(r).toMatchObject({ ok: true, trashed: 30 })
  // The fresh listing at the start (30) and one check per folder (30).
  expect(asked).toBeLessThanOrEqual(60)
})

// T7 last P1-2: the folder becomes the character folder while its size is measured; the check comes after that.
it('checks the folder after measuring it, right before it goes', async () => {
  const { b } = hero()
  const picks = scanCleanup(game, idle, now).items.filter((item) => item.id.endsWith('_attempt-2')).map((item) => ({ id: item.id, group: item.group }))
  const moved: string[] = []
  const r = await trashCleanup(game, picks, idle, async (path) => { moved.push(path) }, now, (path) => {
    mkdirSync(join(path, 'characters/knight'), { recursive: true })
    character('art/make/hero/05-joints/_attempt-2/characters')
    return 0
  })
  expect(moved).toEqual([])
  expect(r).toMatchObject({ trashed: 0, skipped: 1 })
  expect(existsSync(join(b, 'characters/knight'))).toBe(true)
})

// T7 last P2-1: the setting is a link to a link inside an attempt, which links to the real character folder.
it('protects an attempt that a link the game goes through passes', () => {
  const { a } = hero()
  mkdirSync(join(game, 'assets/characters/knight'), { recursive: true })
  symlinkSync(join(game, 'assets/characters'), join(a, 'characters'))
  symlinkSync(join(a, 'characters'), join(game, 'chars'))
  character('chars')
  expect(titles()).not.toContain('hero · 05 관절 맞추기 · 1번째 시도')
})

// T7 last P3: a job of the Aseprite item that became protected while another went is counted as skipped.
it('counts a folder of an item that was skipped', async () => {
  const first = job('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, 5 * 60_000)
  const second = job('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true, 5 * 60_000)
  const bridge = scanCleanup(game, idle, now).items.find((item) => item.group === 'bridge')!
  const r = await trashCleanup(game, [{ id: bridge.id, group: 'bridge' }], idle, async (path) => {
    mkdirSync(join(second, 'characters'), { recursive: true })
    character('art/make/.aseprite-bridge/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/characters')
    rmSync(path, { recursive: true })
  }, now)
  expect(r).toMatchObject({ trashed: 1, skipped: 1 })
  expect(existsSync(first)).toBe(false)
  expect(existsSync(second)).toBe(true)
})
