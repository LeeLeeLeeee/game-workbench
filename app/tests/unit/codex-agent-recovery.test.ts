import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { agentLiveness, agentTargetKey, type AgentRunView, type AgentTarget } from '../../src/shared/agents'
import { createAgentRunner } from '../../src/main/agents/runner'
import { emptyDecisions, parseManifest, parseStatus } from '../../src/shared/maker/files'
import { mergeJob } from '../../src/shared/maker/job'
import { currentStage, makerStages, stageTask } from '../../src/shared/maker/stages'

const target: AgentTarget = { kind: 'make', gameId: 'g', char: 'goblin_sword' }
const key = agentTargetKey(target)
const now = '2026-11-14T01:00:00.000Z'
const fixture = join(__dirname, 'fixtures/maker/goblin_sword')
let root: string

const run = (state: AgentRunView['state']): AgentRunView => ({
  id: 'run1', key, target, agent: 'claude', state, stopping: false, startedAt: now,
  endedAt: state === 'running' ? null : '2026-11-14T01:00:01.000Z', exitCode: state === 'succeeded' ? 0 : null,
  activity: '마지막 작업', reason: state === 'failed' ? '실패 원인' : null, denied: []
})

function record(value: unknown, id = 'run1'): void {
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 16)
  const folder = join(root, hash, id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'run.json'), typeof value === 'string' ? value : JSON.stringify(value))
  writeFileSync(join(folder, 'activity.log'), `${now}\t복원된 기록\n`)
}

function pendingJob() {
  const manifest = parseManifest(JSON.parse(readFileSync(join(fixture, 'requests/manifest.json'), 'utf8')))
  const status = parseStatus(JSON.parse(readFileSync(join(fixture, 'status.01-pick.json'), 'utf8')))
  if (!manifest.ok || !status.ok) throw new Error('invalid independent test fixture')
  for (const step of Object.values(status.value.steps)) step.state = 'pending'
  status.value.updatedAt = now
  return mergeJob(manifest.value, status.value, emptyDecisions('goblin_sword'), now)
}

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'codex-agent-recovery-')) })
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('independent recovery and stage liveness', () => {
  it.each(['succeeded', 'failed', 'stopped'] as const)('restores the last %s result and activity', (state) => {
    record({ ...run(state), version: 1, pid: 123, args: [], cwd: root, executable: process.execPath })
    const reopened = createAgentRunner({ dir: root, onUpdate: () => undefined })
    expect(reopened.get(key)).toEqual(run(state))
    expect(reopened.log(key)?.lines.at(-1)?.text).toBe('복원된 기록')
  })

  it('skips syntactically broken JSON and falls back to the last intact record', () => {
    record({ ...run('succeeded'), id: 'a', version: 1 }, 'a')
    record('{"version":', 'z')
    expect(createAgentRunner({ dir: root, onUpdate: () => undefined }).get(key)?.state).toBe('succeeded')
  })

  it('does not throw when a parseable record is missing denied', () => {
    record({ version: 1, id: 'run1', key, state: 'succeeded' })
    const reopened = createAgentRunner({ dir: root, onUpdate: () => undefined })
    expect(() => reopened.get(key)).not.toThrow()
  })

  it('rejects an unrecognized persisted state instead of sending it to the renderer', () => {
    record({ ...run('succeeded'), version: 1, state: 'garbled-state' })
    expect(createAgentRunner({ dir: root, onUpdate: () => undefined }).get(key)).toBeNull()
  })

  it.each(['succeeded', 'failed', 'stopped'] as const)('does not claim a recent pending step is working after the process %s', (state) => {
    const job = pendingJob()
    const liveness = agentLiveness(run(state), job.updatedAt)
    expect(liveness).toBe('gone')
    const stage = currentStage(makerStages(job, '2026-11-14T01:00:02.000Z', liveness))
    expect(stage.state).toBe('agent_turn')
    expect(stageTask(stage, liveness)).not.toContain('만들고 있습니다')
  })

  it('keeps a live process working, and preserves timestamp rules for a manual run', () => {
    const job = pendingJob()
    expect(currentStage(makerStages(job, now, agentLiveness(run('running'), now))).state).toBe('running')
    expect(agentLiveness(null, now)).toBeNull()
    expect(currentStage(makerStages(job, now, null)).state).toBe('running')
    expect(currentStage(makerStages(job, '2026-11-14T01:04:00.000Z', null)).state).toBe('agent_turn')
    expect(agentLiveness(run('stopped'), '2026-11-14T01:00:03.000Z')).toBeNull()
  })
})
