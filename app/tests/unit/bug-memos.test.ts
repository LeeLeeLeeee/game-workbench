import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { listBugMemos, requestBugFix, saveBugMemo } from '../../src/main/gym/bugMemos'
import { getExperiment } from '../../src/main/gym/experiments'
import { loadItem } from '../../src/main/gym/item'
import { paths, runId } from '../../src/main/gym/store'
import { writeJsonAtomic } from '../../src/main/workbench'
import { parseBugMemo, type BugMemoDraft } from '../../src/shared/bugMemos'
import type { RunMeta, RunResult, SavedInput } from '../../src/shared/types'
const repo = join(__dirname, '../../..')
const fixtures = join(__dirname, 'fixtures/gym')
let game = ''
const draft: BugMemoDraft = { item: 'coyote_time', input: 'coyote_time-1', expected: '점프한다', actual: '떨어진다', state: 'open' }
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-17T01:00:00Z'))
  game = mkdtempSync(join(tmpdir(), 'wb-bugs-')); mkdirSync(join(game, 'gym')); mkdirSync(join(game, 'maps'))
  for (const file of ['coyote_time.tscn', 'coyote_time.gd']) writeFileSync(join(game, 'gym', file), readFileSync(join(fixtures, file)))
  writeFileSync(join(game, 'maps/ledge_small.tscn'), readFileSync(join(fixtures, 'ledge_small.tscn')))
  writeJsonAtomic(paths.input(game, 'coyote_time-1'), { version: 1, item: 'coyote_time', name: 'coyote_time-1', fps: 60, seed: 1, frames: 108, actions: ['jump'], presses: [['jump', 98, 101]], savedFrom: { session: 's1', attempt: 1 }, fingerprint: '', savedAt: '' } satisfies SavedInput)
})
afterEach(() => { vi.useRealTimers(); rmSync(game, { recursive: true, force: true }) })
async function create(): Promise<string> {
  const result = await saveBugMemo(game, repo, draft); if (!result.ok) throw new Error(result.message)
  return result.id
}
async function run(extra: Partial<RunMeta> = {}): Promise<void> {
  const meta: RunMeta = { version: 1, runId: 'r1', item: draft.item, input: draft.input, kind: 'auto', at: '2026-11-17T01:01:00Z', outcome: 'pass', judgeFrame: 101, error: null, log: [], pairId: null, fingerprint: (await loadItem(game, draft.item))?.fingerprint ?? '', inputSha256: createHash('sha256').update(readFileSync(paths.input(game, draft.input!))).digest('hex'), ...extra }
  writeJsonAtomic(paths.runMeta(game, meta.item, meta.runId), meta)
  writeJsonAtomic(paths.runResult(game, meta.item, meta.runId), { version: 1, item: meta.item, input: meta.input, seed: 1, frames: 108, verdict: 'pass', judgeFrame: 101, reason: null, series: { values: {}, presses: [] } } satisfies RunResult)
}
it('rejects missing, corrupt or mismatched result files even when their sidecar says pass', async () => {
  const id = await create()
  await run()
  const file = paths.runResult(game, draft.item, 'r1'), valid = readFileSync(file, 'utf8')
  for (const contents of [null, '{', '{}', valid.replace('"pass"', '"fail"'), valid.replace('"coyote_time"', '"other_scene"'), valid.replace('"coyote_time-1"', '"coyote_time-2"')]) {
    if (contents === null) rmSync(file)
    else writeFileSync(file, contents)
    expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(false)
  }
  writeFileSync(file, valid)
  expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(true)
})
it('validates descriptions and stores only note references without copied events/results', async () => {
  expect(await listBugMemos(game, repo)).toEqual([]); expect(existsSync(paths.bugs(game))).toBe(false)
  const id = await create()
  const memo: unknown = JSON.parse(readFileSync(paths.bug(game, id), 'utf8'))
  expect(parseBugMemo(memo).ok).toBe(true)
  expect(memo).not.toHaveProperty('presses'); expect(memo).not.toHaveProperty('result')
  expect((await saveBugMemo(game, repo, { ...draft, expected: 'a'.repeat(501) })).ok).toBe(false)
})
it('requires a recent pass with the same input hash and scene fingerprint', async () => {
  const id = await create()
  for (const extra of [{ at: '2026-11-17T00:00:00Z' }, { at: '2026-11-17T09:59:00+09:00' }, { at: 'not-a-date' }, { input: 'coyote_time-2' }, { outcome: 'fail' as const }, { outcome: 'not_triggered' as const }, { inputSha256: 'old' }, { fingerprint: 'old' }]) {
    await run(extra)
    expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(false)
  }
  await run(); vi.setSystemTime(new Date('2026-11-17T01:02:00Z'))
  expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(true)
  expect((await listBugMemos(game, repo))[0].memo).toMatchObject({ state: 'verified', verifiedRun: 'r1' })
  expect((await saveBugMemo(game, repo, { ...draft, id, actual: '여전히 떨어진다', state: 'verified' })).ok).toBe(true)
  expect((await listBugMemos(game, repo))[0].memo).toMatchObject({ state: 'open' })
  expect((await listBugMemos(game, repo))[0].memo).not.toHaveProperty('verifiedRun')
})
it('accepts a passing judge with log warnings as verification evidence', async () => {
  const id = await create()
  await run({ outcome: 'pass_with_warnings', logCounts: { errors: 0, warnings: 1 } })
  expect((await listBugMemos(game, repo))[0]).toMatchObject({ verifyBlock: null, latestOutcome: 'pass_with_warnings' })
  expect(await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).toEqual({ ok: true, id })
  expect((await listBugMemos(game, repo))[0].memo).toMatchObject({ state: 'verified', verifiedRun: 'r1' })
})
it('keeps verification readable for a maximum-length saved input name', async () => {
  const item = 'a'.repeat(118), input = `${item}-1`
  writeFileSync(paths.scene(game, item), readFileSync(paths.scene(game, draft.item)))
  const saved = JSON.parse(readFileSync(paths.input(game, draft.input!), 'utf8')) as SavedInput
  writeJsonAtomic(paths.input(game, input), { ...saved, item, name: input })
  const memo = { ...draft, item, input }
  const made = await saveBugMemo(game, repo, memo)
  if (!made.ok) throw new Error(made.message)
  const id = runId(new Date('2026-11-17T01:01:00Z'), input)
  await run({ runId: id, item, input, inputSha256: createHash('sha256').update(readFileSync(paths.input(game, input))).digest('hex') })
  expect((await saveBugMemo(game, repo, { ...memo, id: made.id, state: 'verified' })).ok).toBe(true)
  expect((await listBugMemos(game, repo))[0].memo).toMatchObject({ state: 'verified', verifiedRun: id })
})
it('keeps broken memos isolated and missing input/scene links visible', async () => {
  const id = await create()
  writeFileSync(join(paths.bugs(game), 'broken.json'), '{')
  rmSync(paths.input(game, 'coyote_time-1'))
  expect((await listBugMemos(game, repo)).find((e) => e.id === id)?.problem).toBe('입력이 없습니다')
  rmSync(paths.scene(game, draft.item))
  expect((await listBugMemos(game, repo)).find((e) => e.id === id)?.problem).toBe('장면이 없습니다')
  expect((await listBugMemos(game, repo)).find((e) => e.id === 'broken')?.problem).toBe('메모를 읽을 수 없습니다')
})
it('uses the latest run of the linked input instead of an older pass or another input', async () => {
  const id = await create()
  await run()
  await run({ runId: 'r2', at: '2026-11-17T01:02:00Z', outcome: 'fail' })
  await run({ runId: 'r3', at: '2026-11-17T01:03:00Z', input: 'coyote_time-2' })
  const entry = (await listBugMemos(game, repo))[0]
  expect(entry.latestOutcome).toBe('fail')
  expect(entry.verifyBlock).toBe('다시 검사한 뒤 확인하세요')
  expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(false)
})
it('requires a post-result run and the input hash handed to the latest fix attempt', async () => {
  const id = await create()
  const request = await requestBugFix(game, repo, id)
  if (!request.ok || !request.experiment) throw new Error('request failed')
  await run()
  expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(false)
  const view = getExperiment(game, repo, request.experiment), input = view.attempts[0].input!
  writeJsonAtomic(join(game, view.attempts[0].dir, 'result.json'), { version: 1, experiment: input.experiment, attempt: input.attempt,
    inputHash: input.inputHash, summary: '고쳤습니다', changes: [], bundle: null, files: [], savedAt: '2026-11-17T01:02:00Z' })
  expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(false)
  await run({ at: '2026-11-17T01:03:00Z' })
  expect((await listBugMemos(game, repo))[0].verifyBlock).toBeNull()
  const file = paths.input(game, draft.input!), saved = JSON.parse(readFileSync(file, 'utf8')) as SavedInput
  writeJsonAtomic(file, { ...saved, seed: 2 })
  await run({ at: '2026-11-17T01:04:00Z' })
  expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(false)
  writeJsonAtomic(file, saved)
  await run({ at: '2026-11-17T01:05:00Z' })
  expect((await saveBugMemo(game, repo, { ...draft, id, state: 'verified' })).ok).toBe(true)
})
it('can verify an input-free scene only when it has an automatic judge', async () => {
  const scene = paths.scene(game, draft.item)
  writeFileSync(scene, readFileSync(scene, 'utf8').replace('max_frames = 300', 'max_frames = 300\nuses_input = false'))
  const inputFree = { ...draft, input: null }
  const made = await saveBugMemo(game, repo, inputFree)
  if (!made.ok) throw new Error(made.message)
  await run({ input: null })
  const script = join(game, 'gym/coyote_time.gd'), code = readFileSync(script, 'utf8')
  writeFileSync(script, 'extends GymItem\n')
  expect((await listBugMemos(game, repo))[0].verifyBlock).toBe('자동 판정이 있어야 확인할 수 있습니다')
  writeFileSync(script, code)
  expect((await saveBugMemo(game, repo, { ...inputFree, id: made.id, state: 'verified' })).ok).toBe(true)
})
