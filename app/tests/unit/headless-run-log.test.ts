import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import type { RunResult } from '../../src/shared/types'
import { runHeadless } from '../../src/main/gym/runner'
import { runBadge, worstOutcome } from '../../src/shared/gymStatus'

const { runGodotHeadless, readJson } = vi.hoisted(() => ({ runGodotHeadless: vi.fn(), readJson: vi.fn() }))
vi.mock('../../src/main/infra/godotRunner', () => ({ runGodotHeadless, ensureGodotImported: vi.fn() }))
vi.mock('../../src/main/gym/store', async (original) => ({
  ...await original<typeof import('../../src/main/gym/store')>(),
  readJson
}))

function recordedLog(name: string): string {
  return readFileSync(new URL(`../../../docs/game-cycles/caps/b6-checks/${name}.log`, import.meta.url), 'utf8')
}

function run(stderr: string, verdict: RunResult['verdict'] = 'pass') {
  runGodotHeadless.mockResolvedValue({ stderr, code: 0, timedOut: false, spawnError: null })
  readJson.mockResolvedValue({
    version: 1, item: 'probe', input: null, seed: 1, frames: 3, verdict,
    judgeFrame: 2, reason: null, series: { values: {}, presses: [] }
  } satisfies RunResult)
  return runHeadless({ godot: 'godot', gamePath: '/game', item: 'probe', inputPath: null, outPath: '/result' })
}

it('counts all logged engine errors before truncating the preview', async () => {
  const stderr = recordedLog('move').split('\n').filter((line) => line.startsWith('ERROR:')).join('\n')
  const runResult = await run(stderr)
  expect(runResult).toMatchObject({ outcome: 'pass_with_warnings', error: null, logCounts: { errors: 880, warnings: 0 } })
  expect(runResult.log).toHaveLength(20)
  expect(runBadge(runResult.outcome).text).toBe('경고와 함께 통과')
  expect(worstOutcome(['pass', runResult.outcome])).toBe('pass_with_warnings')
})

it('counts exit resource diagnostics and keeps the add-on verdict', async () => {
  const stderr = 'gym: result\n' + recordedLog('rooms')
  expect(await run(stderr)).toMatchObject({ outcome: 'pass_with_warnings', logCounts: { errors: 1, warnings: 1 }, result: { verdict: 'pass' } })
  expect(await run(stderr, 'fail')).toMatchObject({ outcome: 'fail', logCounts: { errors: 1, warnings: 1 } })
})

it('preserves clean passes and early script errors', async () => {
  expect(await run('')).toMatchObject({ outcome: 'pass', logCounts: { errors: 0, warnings: 0 } })
  expect(await run('gym: frame 2\nSCRIPT ERROR: stopped\n    at: res://actor.gd:3\ngym: result')).toMatchObject({
    outcome: 'error', error: { line: 'res://actor.gd:3 · stopped', frame: 2 }, logCounts: { errors: 1, warnings: 0 }
  })
})

it('flags a warning on its own and skips mentions inside other log lines', async () => {
  const stderr = 'A message containing ERROR: and WARNING:\nWARNING: leaked object'
  expect(await run(stderr)).toMatchObject({ outcome: 'pass_with_warnings', logCounts: { errors: 0, warnings: 1 } })
})
