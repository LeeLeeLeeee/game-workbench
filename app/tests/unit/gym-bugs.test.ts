import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { fixedBugScenes, listBugMemos, requestBugFix, saveBugMemo } from '../../src/main/gym/bugMemos'
import { getExperiment } from '../../src/main/gym/experiments'
import { createGymService } from '../../src/main/gym/service'
import { paths } from '../../src/main/gym/store'
import { writeJsonAtomic } from '../../src/main/workbench'
import type { SavedInput } from '../../src/shared/types'
import type { BugMemo, BugMemoDraft } from '../../src/shared/bugMemos'
const repo = join(__dirname, '../../..'), fixtures = join(__dirname, 'fixtures/gym')
let game = ''
const draft: BugMemoDraft = { item: 'coyote_time', input: 'coyote_time-1', expected: '점프', actual: '떨어짐', state: 'open' }
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-gymbugs-'))
  mkdirSync(join(game, 'gym')); mkdirSync(join(game, 'maps')); mkdirSync(join(game, '.godot'))
  for (const file of ['coyote_time.tscn', 'coyote_time.gd']) writeFileSync(join(game, 'gym', file), readFileSync(join(fixtures, file)))
  writeFileSync(join(game, 'maps/ledge_small.tscn'), readFileSync(join(fixtures, 'ledge_small.tscn')))
  for (const name of ['coyote_time-1', 'coyote_time-2']) writeJsonAtomic(paths.input(game, name), { version: 1, item: 'coyote_time', name, fps: 60, seed: 1, frames: 108, actions: ['jump'], presses: [['jump', 98, 101]], savedFrom: { session: 's1', attempt: 1 }, fingerprint: '', savedAt: '' } satisfies SavedInput)
})
afterEach(() => { rmSync(game, { recursive: true, force: true }); delete process.env.FAKE_GODOT_LOG; delete process.env.FAKE_GODOT_MODE })
it('uses existing experiment attempts, immutable input references and request markdown; changing the input starts a new experiment', async () => {
  const made = await saveBugMemo(game, repo, draft); if (!made.ok) throw new Error(made.message)
  const fixed = await requestBugFix(game, repo, made.id); if (!fixed.ok || !fixed.experiment) throw new Error('request failed')
  const view = getExperiment(game, repo, fixed.experiment), attempt = view.attempts[0]
  expect(attempt.input?.logic?.bug).toEqual({ id: made.id, input: draft.input })
  const ref = attempt.input?.logic?.files.find((f) => f.path === 'gym/inputs/coyote_time-1.json')
  expect(ref?.sha256).toBe(createHash('sha256').update(readFileSync(paths.input(game, draft.input!))).digest('hex'))
  expect(attempt.input?.request).toMatchObject({ want: '점프', problem: '떨어짐' })
  const text = readFileSync(join(game, 'gym/experiments', fixed.experiment, 'attempts/a1/request.md'), 'utf8')
  expect(text).toContain(made.id); expect(text).toContain('gym/inputs/coyote_time-1.json'); expect(text).toContain('.workbench/runs/coyote_time/')
  expect((await requestBugFix(game, repo, made.id))).toMatchObject({ ok: true, id: 'a2', experiment: fixed.experiment })
  expect(getExperiment(game, repo, fixed.experiment).attempts).toHaveLength(2)
  await saveBugMemo(game, repo, { ...draft, id: made.id, input: 'coyote_time-2' })
  const next = await requestBugFix(game, repo, made.id)
  expect(next.ok).toBe(true); expect(next.experiment).not.toBe(fixed.experiment)
  expect(getExperiment(game, repo, fixed.experiment).attempts).toHaveLength(2)
})
it('allows a memo before recording but blocks a fix and verification until the input is connected', async () => {
  const made = await saveBugMemo(game, repo, { ...draft, input: null }); if (!made.ok) throw new Error(made.message)
  expect((await listBugMemos(game, repo))[0].problem).toBe('입력 연결 필요')
  expect(await requestBugFix(game, repo, made.id)).toMatchObject({ ok: false, message: '입력 연결 필요' })
  expect((await saveBugMemo(game, repo, { ...draft, id: made.id, input: null, state: 'verified' })).ok).toBe(false)
})
it('deduplicates fixed scenes and reuses the all-input run loop, lock, cancellation and input hash sidecars', async () => {
  for (let n = 0; n < 2; n++) {
    const made = await saveBugMemo(game, repo, draft); if (!made.ok) throw new Error(made.message)
    const memo = JSON.parse(readFileSync(paths.bug(game, made.id), 'utf8')) as BugMemo
    writeJsonAtomic(paths.bug(game, made.id), { ...memo, state: 'verified', verifiedRun: 'old' })
  }
  expect(await fixedBugScenes(game, repo)).toEqual(['coyote_time'])
  process.env.FAKE_GODOT_LOG = join(game, 'argv.log'); process.env.FAKE_GODOT_MODE = 'result'
  const gym = createGymService({ emit: () => undefined }), info = { id: 'g1', path: game, name: '게임', godot: join(fixtures, 'fake-godot.mjs') }
  const first = gym.runAll(info, ['coyote_time', 'coyote_time'])
  expect((await gym.runAll(info, ['coyote_time'])).ok).toBe(false)
  expect(await first).toEqual({ ok: true })
  const calls = readFileSync(join(game, 'argv.log'), 'utf8').trim().split('\n')
  expect(calls).toHaveLength(2)
  const entries = await listBugMemos(game, repo)
  expect(entries.every((e) => e.latestOutcome === 'fail' && e.memo?.verifiedRun === 'old')).toBe(true)
  const running = gym.runAll(info, ['coyote_time', 'missing']); gym.cancelRunAll('g1')
  await running
  expect((await gym.listGymItems(info)).runAll?.label).toContain('취소함')
})
