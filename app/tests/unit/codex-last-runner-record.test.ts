import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentRunner, type AgentRunner } from '../../src/main/agents/runner'
import { agentTargetKey, type AgentRunView, type AgentTarget } from '../../src/shared/agents'

const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'fixture' }
const key = agentTargetKey(target)
let dir = ''
let runner: AgentRunner
let updates: AgentRunView[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'last-runner-record-'))
  updates = []
  runner = createAgentRunner({ dir, onUpdate: (run) => updates.push(run) })
})
afterEach(async () => {
  // Only a short-lived Node fixture is launched; it exits by itself, without signals.
  await vi.waitFor(() => expect(runner.running()).toHaveLength(0), { timeout: 5000 })
  rmSync(dir, { recursive: true, force: true })
})

describe('last: the actual runner failure record', () => {
  it('persists a terminal failure, not a running slot, including after reload', () => {
    expect(runner.recordFailure(target, 'codex', 'CLI를 찾지 못했습니다')).toMatchObject({ state: 'failed', reason: 'CLI를 찾지 못했습니다' })
    expect(runner.running()).toEqual([])
    expect(updates).toHaveLength(1)
    const reloaded = createAgentRunner({ dir, onUpdate: () => undefined })
    expect(reloaded.get(key)).toMatchObject({ state: 'failed', reason: 'CLI를 찾지 못했습니다' })
    expect(reloaded.running()).toEqual([])
    expect(reloaded.log(key)?.lines[0].text).toContain('CLI를 찾지 못했습니다')
  })
  it('keeps the decision a failed start was for, also after reload', () => {
    runner.recordFailure(target, 'codex', 'CLI를 찾지 못했습니다', { id: 'd2', at: '2026-11-15T00:00:00.000Z' })
    expect(createAgentRunner({ dir, onUpdate: () => undefined }).get(key)?.decision).toEqual({ id: 'd2', at: '2026-11-15T00:00:00.000Z' })
  })
  it('allows a retry after recording failure and cannot overwrite the live retry', async () => {
    runner.recordFailure(target, 'codex', 'first failure')
    const started = runner.start({ target, agent: 'codex', executable: process.execPath, args: ['-e', 'process.exit(0)'], cwd: dir, env: process.env })
    expect(started.ok).toBe(true)
    expect(runner.recordFailure(target, 'codex', 'late automatic failure')).toBeNull()
    expect(runner.get(key)?.state).toBe('running')
    await vi.waitFor(() => expect(runner.get(key)?.state).toBe('succeeded'), { timeout: 5000 })
    expect(runner.get(key)?.reason).toBeNull()
  })
})
