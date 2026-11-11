import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyDecisions, parseDecisions, parseManifest, parseStatus, type StatusFile } from '../../src/shared/maker/files'
import { confirmGate, mergeJob, pickCandidate, requestRedo, type MakeJob } from '../../src/shared/maker/job'
import type { Result } from '../../src/shared/maker/result'
import { currentStage, makerStages, PENDING_GRACE_MS, requestStepLabel, STAGE_STATES, STAGE_TIERS, stageTask, LEGACY_USER_STAGES } from '../../src/shared/maker/stages'
import { LEGACY_STEPS } from '../../src/shared/maker/steps'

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

describe('user stages over the old make protocol', () => {
  it('keeps joints and parts together and maps every old step once', () => {
    expect(LEGACY_USER_STAGES.map((s) => [s.label, s.steps])).toEqual([
      ['디자인', ['01-design']],
      ['픽셀 그림', ['02-pixel', '03-clean', '04-touch']],
      ['관절·부위', ['05-split']],
      ['완성', []]
    ])
    expect(Object.values(STAGE_STATES)).toEqual(['실행 전', '에이전트 차례', '에이전트 작업 중', '멈춘 것 같음', '내 확인 차례', '완료', '실패', '대기'])
    expect(LEGACY_USER_STAGES.flatMap((s) => s.steps)).toEqual(LEGACY_STEPS.map((s) => s.id))
    expect(STAGE_TIERS.agent_turn).toBe(STAGE_TIERS.running)
    expect(STAGE_TIERS.review).not.toBe(STAGE_TIERS.agent_turn)
  })

  it('waits until requests are saved, then distinguishes saving from starting', () => {
    const unsaved = mergeJob(null, null, emptyDecisions('goblin_sword'), NOW)
    expect(stages(unsaved).map((s) => s.state)).toEqual(['waiting', 'waiting', 'waiting', 'waiting', 'waiting'])
    expect(stageTask(active(unsaved))).toBe('요청을 먼저 저장하세요')
    expect(stages(job(null)).map((s) => s.state)).toEqual(['before_run', 'waiting', 'waiting', 'waiting'])
    expect(stageTask(active(job(null)))).toBe('에이전트에게 제작을 시작하라고 하세요')
  })

  it('shows the design candidates and keeps later stages waiting', () => {
    const list = stages(job(status('01-pick')))
    expect(list.map((s) => s.state)).toEqual(['review', 'waiting', 'waiting', 'waiting'])
    expect(stageTask(currentStage(list))).toBe('디자인 후보 2장 중 하나를 고르세요')
  })

  it('a picked candidate waits for the agent, even though the old status still says review', () => {
    const s = status('01-pick')
    const picked = value(pickCandidate(job(s), '01-design', '01-design/design-v2.png', NOW))
    const j = mergeJob(manifest, s, picked, NOW)
    expect(active(j).state).toBe('agent_turn')
    expect(stageTask(active(j))).toBe('후보를 골랐습니다. 에이전트에게 이어서 하라고 하세요')
    expect(active(j).step?.canPick).toBe(false)
  })

  it.each(['02-pixel', '03-clean', '04-touch'] as const)('groups %s running under 픽셀 그림', (id) => {
    const s = status('gate1')
    let reached = false
    for (const [stepId, record] of Object.entries(s.steps)) {
      if (stepId === id) {
        record.state = 'running'
        reached = true
        continue
      }
      if (reached) record.state = 'pending'
    }
    s.updatedAt = NOW
    expect(active(job(s, 1))).toMatchObject({ id: 'pixel', state: 'running', step: { id } })
    expect(stageTask(active(job(s, 1)))).toBe('에이전트가 픽셀 그림을 만들고 있습니다')
  })

  it('detects a stale running step strictly after 20 minutes using the injected clock', () => {
    const s = status('gate1')
    s.steps['04-touch'].state = 'running'
    s.updatedAt = NOW
    const j = job(s, 1)
    expect(active(j, '2026-11-05T09:12:00.000Z').state).toBe('running')
    expect(active(j, '2026-11-05T09:20:00.000Z').state).toBe('running')
    expect(active(j, '2026-11-05T09:20:00.001Z').state).toBe('stale')
    expect(stageTask(active(j, '2026-11-05T09:21:00.000Z'))).toContain('이어서 하라고 하세요')
  })

  it('does not mark an old review or failure as stale', () => {
    expect(active(job(status('gate1'), 1)).state).toBe('review')
    expect(active(job(status('04-failed'), 2))).toMatchObject({ id: 'pixel', state: 'failed' })
  })

  it('shows a gate as my turn, then agent turn until the confirm is handled', () => {
    const s = status('gate1')
    const j = job(s, 1)
    expect(stages(j).map((x) => x.state)).toEqual(['done', 'review', 'waiting', 'waiting'])
    expect(stageTask(active(j))).toBe('픽셀 그림을 확인하고 확정하거나 다시 요청하세요')
    const confirmed = value(confirmGate(j, '04-touch', NOW))
    const waiting = active(mergeJob(manifest, s, confirmed, NOW))
    expect(waiting.state).toBe('agent_turn')
    expect(stageTask(waiting)).toBe('확정했습니다. 에이전트에게 이어서 하라고 하세요')
    expect(active(job(status('gate2'), 4))).toMatchObject({ id: 'parts', state: 'review' })
    expect(stageTask(active(job(status('gate2'), 4)))).toBe('관절·부위를 확인하고 확정하거나 다시 요청하세요')
  })

  it('a redo of a completed stage takes precedence over the current later review', () => {
    const s = status('gate2')
    const redone = value(requestRedo(job(s, 4), '01-design', '얼굴을 다시', NOW))
    const j = mergeJob(manifest, s, redone, NOW)
    expect(stages(j).map((x) => x.state)).toEqual(['agent_turn', 'waiting', 'waiting', 'waiting'])
    expect(active(j).step?.id).toBe('01-design')
    expect(stageTask(active(j))).toBe('다시 요청을 저장했습니다. 에이전트에게 이어서 하라고 하세요')
  })

  it('a handled redo with no running step is still the agent turn', () => {
    expect(active(job(status('redo-handled'), 2))).toMatchObject({ id: 'pixel', state: 'agent_turn', step: { id: '04-touch' } })
  })

  it('carries the failure reason and asks for a redo', () => {
    const stage = active(job(status('04-failed'), 2))
    expect(stage.reason).toContain('칼 손잡이')
    expect(stageTask(stage)).toBe('픽셀 그림 제작이 실패했습니다. 이유를 보고 다시 요청하세요')
  })

  it('gives a recently prepared all-pending job a short running grace period', () => {
    const s = status('01-pick')
    for (const record of Object.values(s.steps)) record.state = 'pending'
    s.updatedAt = NOW
    const j = job(s)
    expect(active(j)).toMatchObject({ id: 'design', state: 'running' })
    expect(active(j, new Date(Date.parse(NOW) + PENDING_GRACE_MS).toISOString()).state).toBe('running')
    expect(active(j, new Date(Date.parse(NOW) + PENDING_GRACE_MS + 1).toISOString()).state).toBe('agent_turn')
  })

  it('also allows the agent to pause briefly between steps', () => {
    const s = status('gate1')
    s.steps['04-touch'].state = 'pending'
    s.updatedAt = NOW
    expect(active(job(s, 1))).toMatchObject({ id: 'pixel', state: 'running', step: { id: '04-touch' } })
    expect(active(job(s, 1), '2026-11-05T09:04:00.000Z').state).toBe('agent_turn')
  })

  it('uses a failure fallback and directs a failed conversion back to design', () => {
    const s = status('04-failed')
    s.steps['04-touch'].message = null
    expect(active(job(s, 2)).reason).toBe('이유가 기록되지 않았습니다.')
    s.steps['02-pixel'].state = 'failed'
    const failed = active(job(s, 1))
    expect(stageTask(failed)).toBe('픽셀로 옮길 수 없는 디자인입니다. 디자인을 다시 요청하세요')
  })

  it('uses the right particle while making parts and names redo substeps without numbers', () => {
    const s = status('gate2')
    s.steps['05-split'].state = 'running'
    s.updatedAt = NOW
    expect(stageTask(active(job(s, 4)))).toBe('에이전트가 관절·부위를 만들고 있습니다')
    expect(requestStepLabel('03-clean')).toBe('픽셀 그림 · 자동 정리')
    expect(requestStepLabel('04-touch')).toBe('픽셀 그림 · 손질')
    expect(requestStepLabel('05-split')).toBe('관절·부위')
  })

  it('only marks completion after the last confirm has been handled', () => {
    expect(stages(job(status('gate2'), 5)).map((s) => s.state)).toEqual(['done', 'done', 'agent_turn', 'waiting'])
    const j = job(status('done'), 5)
    expect(stages(j).map((s) => s.state)).toEqual(['done', 'done', 'done', 'done'])
    expect(active(j).id).toBe('complete')
    expect(stageTask(active(j))).toBe('제작이 끝났습니다. 완성한 그림을 확인하세요')
  })
})
