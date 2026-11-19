import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseDecisions, parseManifest, parseStatus, type StatusFile } from '../../src/shared/maker/files'
import { confirmGate, mergeJob, pickCandidate, requestRedo, type MakeJob } from '../../src/shared/maker/job'
import type { Result } from '../../src/shared/maker/result'
import { currentStage, makerStages, stageTask } from '../../src/shared/maker/stages'

const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')
const NOW = '2026-11-05T09:00:00.000Z'

function value<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return r.value
}

const json = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURE, name), 'utf8'))
const manifest = value(parseManifest(json('requests/manifest.json')))
const decisions = value(parseDecisions(json('decisions.json')))
const status = (name: string): StatusFile => value(parseStatus(json(`status.${name}.json`)))
const job = (s: StatusFile | null, n = 0): MakeJob => mergeJob(manifest, s, { ...decisions, decisions: decisions.decisions.slice(0, n) }, NOW)
const stages = (j: MakeJob, now = NOW) => makerStages(j, now)
const active = (j: MakeJob, now = NOW) => currentStage(stages(j, now))

describe('last: decided stage boundaries', () => {
  it('keeps the final confirmation in finishing, rather than displaying completion', () => {
    const j = job(status('gate2'), 6)
    expect(active(j).id).not.toBe('complete')
    expect(active(j).state).toBe('agent_turn')
    expect(stageTask(active(j))).toContain('게임에 넣지 못했습니다')
  })
  it('a redo stays on the original stage; a pick moves on', () => {
    const s = status('gate2')
    const redo = value(requestRedo(job(s, 5), '01-design', 'again', NOW))
    expect(active(mergeJob(manifest, s, redo, NOW)).step?.id).toBe('01-design')
    const p = status('01-pick')
    const choice = value(pickCandidate(job(p), '01-design', p.steps['01-design'].candidates[0], NOW))
    expect(stages(mergeJob(manifest, p, choice, NOW))[0].state).toBe('done')
    expect(active(mergeJob(manifest, p, choice, NOW)).id).toBe('pixel')
  })
  it('uses only unhandled decisions after a partially handled batch', () => {
    const s = status('gate1')
    const confirmed = value(confirmGate(job(s, 1), '04-touch', NOW))
    expect(active(mergeJob(manifest, s, confirmed, NOW)).id).toBe('joints')
    s.steps['04-touch'].state = 'done'; s.steps['04-touch'].handled.push('d2')
    s.steps['05-joints'].state = 'running'
    const taken = mergeJob(manifest, s, confirmed, NOW)
    expect(active(taken).step?.id).toBe('05-joints')
    expect(active(taken).decided).toBeUndefined()
  })
  it('does not claim a missing status has finished a stage just because a decision file exists', () => {
    const j = job(null, 1)
    expect(j.started).toBe(false)
    expect(stages(j)[0].state).not.toBe('done')
  })
  it('does not claim a confirmation with newly failing gate checks is finished', () => {
    const s = status('gate1')
    const confirmed = value(confirmGate(job(s, 1), '04-touch', NOW))
    s.steps['04-touch'].checks = [{ id: 'fits', ok: false, detail: 'late invalid result' }]
    const j = mergeJob(manifest, s, confirmed, NOW)
    expect(stages(j).find((stage) => stage.id === 'pixel')?.state).not.toBe('done')
  })
  it('does not prescribe a copied command for every pending decision', () => {
    expect(job(status('gate1'), 2).hint).not.toContain('명령을 복사')
  })
})
