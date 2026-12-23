import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseDecisions, parseManifest, parseStatus, type StatusFile } from '../../src/shared/maker/files'
import { confirmGate, mergeJob, type MakeJob } from '../../src/shared/maker/job'
import type { Result } from '../../src/shared/maker/result'
import { makerStages } from '../../src/shared/maker/stages'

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

describe('last: decided stage boundaries', () => {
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
