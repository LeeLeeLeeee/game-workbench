import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyDecisions, parseDecisions, parseManifest, parseStatus, type ManifestFile, type StatusFile } from '../../src/shared/maker/files'
import { confirmGate, mergeJob, pickCandidate, requestRedo, type MakeJob } from '../../src/shared/maker/job'
import type { Result } from '../../src/shared/maker/result'
import { currentStage, failedStageUserTask, failureRedoStep, failureRoute, makerStages, PENDING_GRACE_MS, remainingFlawCount, requestStepLabel, STAGE_NOTES, STAGE_STATES, STAGE_TIERS, stageTask, USER_STAGES } from '../../src/shared/maker/stages'
import { STEPS } from '../../src/shared/maker/steps'
import { agentLiveness, makerAgentLiveness, type AgentRunView } from '../../src/shared/agents'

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

it('adds only counted warnings from the pose and direction stages', () => {
  const checks = [
    { id: 'held.outlineGaps', detail: '남은 흠 2칸', ok: true, severity: 'warning', count: 2 },
    { id: 'raised.outlineClumps', detail: '남은 흠 3칸', ok: true, severity: 'warning', count: 3 },
    { id: 'directionLook', detail: '다른 모델 검사 안 함', ok: true, severity: 'warning' },
    { id: 'palette', detail: '팔레트 밖 색', ok: false, count: 4 },
  ] as const
  expect(remainingFlawCount({ id: '06-poses', checks: [...checks] })).toBe(5)
  expect(remainingFlawCount({ id: '07-directions', checks: [...checks] })).toBe(5)
  expect(remainingFlawCount({ id: '04-touch', checks: [...checks] })).toBe(0)
})

describe('user stages over the make protocol', () => {
  it('maps every step once, joints and parts as their own stages', () => {
    expect(USER_STAGES.map((s) => [s.label, s.steps])).toEqual([
      ['디자인', ['01-design']],
      ['픽셀 그림', ['02-pixel', '03-clean', '04-touch']],
      ['관절', ['05-joints']],
      ['부위', ['06-parts']],
      ['방향 그림', ['07-directions']],
      ['완성', []]
    ])
    expect(Object.values(STAGE_STATES)).toEqual(['실행 기다림', '실행 기다림', '작업 중', '멈춤', '내 차례', '완료', '멈춤', '대기'])
    expect(Object.values(STAGE_NOTES)).toEqual(['실행 전', '에이전트 차례', '응답 없음', '실패'])
    expect(USER_STAGES.flatMap((s) => s.steps)).toEqual([...STEPS.map((s) => s.id), '07-directions'])
    // 내 차례 (white fill) and 멈춤 (dashed) never share a shape; nothing running is not shown as working.
    expect(STAGE_TIERS.review).toBe('attention')
    expect(STAGE_TIERS.agent_turn).toBe('stopped')
    expect(STAGE_TIERS.review).not.toBe(STAGE_TIERS.agent_turn)
  })

  it('shows a separate direction gate and blocks confirmation for a failed outline', () => {
    const direction = { id: '07-directions', gate: true, file: 'requests/07-directions.md', outDir: '07-directions' } as const
    const s = status('gate1')
    s.steps['07-directions'] = { ...s.steps['04-touch'], state: 'needs_review',
      checks: [{ id: 'n.outlineGaps', ok: false, detail: '외곽선 빠짐 1칸' }] }
    for (const [id, record] of Object.entries(s.steps)) if (id !== direction.id) record.state = 'done'
    const j = mergeJob({ ...manifest, steps: [...manifest.steps, direction] }, s, emptyDecisions(manifest.char), NOW)
    expect(active(j)).toMatchObject({ state: 'review', label: '방향 그림', step: { id: direction.id } })
    expect(confirmGate(j, direction.id, NOW)).toMatchObject({ ok: false })
    s.steps['07-directions'].checks = [
      { id: 'n.outlineGaps', ok: true, severity: 'warning', count: 1, detail: '남은 흠 1칸' },
      { id: 'directionLook', candidate: '07-directions/n.png', ok: true, severity: 'warning', detail: '무기 든 쪽 반대' },
      { id: 'directionLook', candidate: '07-directions/s.png', ok: true, severity: 'warning', detail: '다른 모델 검사 안 함' },
    ]
    const advisory = mergeJob({ ...manifest, steps: [...manifest.steps, direction] }, s, emptyDecisions(manifest.char), NOW)
    expect(stageTask(active(advisory))).toBe('방향 그림을 확인하고 확정하거나 다시 요청하세요 · 남은 흠 1칸')
    expect(confirmGate(advisory, direction.id, NOW)).toMatchObject({ ok: true })
  })

  it('waits until requests are saved, then distinguishes saving from starting', () => {
    const unsaved = mergeJob(null, null, emptyDecisions('goblin_sword'), NOW)
    expect(stages(unsaved).map((s) => s.state)).toEqual(['waiting', 'waiting', 'waiting', 'waiting', 'waiting'])
    expect(stageTask(active(unsaved))).toBe('아직 시작하지 않았습니다. ‘만들기 시작’을 누르세요')
    expect(stages(job(null)).map((s) => s.state)).toEqual(['before_run', 'waiting', 'waiting', 'waiting', 'waiting'])
    expect(stageTask(active(job(null)))).toBe('실행을 눌러 다음 단계를 시작하세요')
  })

  it('names picking an excluded candidate beside the recheck of a failed design', () => {
    const s = status('01-pick')
    s.steps['01-design'].state = 'failed'
    const stage = active(job(s))
    expect(stage).toMatchObject({ state: 'failed', step: { id: '01-design' } })
    expect(failedStageUserTask(stage, { canRecheckFailedDesign: true }))
      .toBe('지금 후보를 다시 검사하거나, 이유를 보고 다시 요청하세요')
    expect(failedStageUserTask(stage, { canRecheckFailedDesign: true, canPickRejected: true }))
      .toBe('지금 후보를 다시 검사하거나, 제외된 후보를 이대로 쓰거나, 이유를 보고 다시 요청하세요')
  })

  it('shows the design candidates and keeps later stages waiting', () => {
    const list = stages(job(status('01-pick')))
    expect(list.map((s) => s.state)).toEqual(['review', 'waiting', 'waiting', 'waiting', 'waiting'])
    expect(stageTask(currentStage(list))).toBe('디자인 후보 2장 중 하나를 고르세요')
  })

  it('a picked candidate reads as chosen and 픽셀 그림 as the agent turn, even though the old status still says review', () => {
    const s = status('01-pick')
    const picked = value(pickCandidate(job(s), '01-design', '01-design/design-v2.png', NOW))
    const j = mergeJob(manifest, s, picked, NOW)
    expect(stages(j).map((x) => x.state)).toEqual(['done', 'agent_turn', 'waiting', 'waiting', 'waiting'])
    expect(active(j)).toMatchObject({ id: 'pixel', state: 'agent_turn', step: { id: '02-pixel' } })
    expect(stageTask(active(j))).toBe('후보를 골랐습니다. 실행을 눌러 다음 단계를 시작하세요')
    // The design stage keeps the pick to show (status.json is still the agent's to change).
    expect(stages(j)[0].step).toMatchObject({ id: '01-design', state: 'needs_review', waiting: { kind: 'pick', choice: '01-design/design-v2.png' } })
    expect(stages(j)[0].step?.canPick).toBe(false)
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
    expect(stageTask(active(j, '2026-11-05T09:21:00.000Z'))).toContain('멈췄으면 ‘실행’을 다시 누르세요')
  })

  it('does not mark an old review or failure as stale', () => {
    expect(active(job(status('gate1'), 1)).state).toBe('review')
    expect(active(job(status('04-failed'), 2))).toMatchObject({ id: 'pixel', state: 'failed' })
  })

  it('shows a gate as my turn, then 확정함 and the next stage as the agent turn until the confirm is handled', () => {
    const s = status('gate1')
    const j = job(s, 1)
    expect(stages(j).map((x) => x.state)).toEqual(['done', 'review', 'waiting', 'waiting', 'waiting'])
    expect(stageTask(active(j))).toBe('픽셀 그림을 확인하고 확정하거나 다시 요청하세요')
    const confirmed = value(confirmGate(j, '04-touch', NOW))
    expect(stages(mergeJob(manifest, s, confirmed, NOW)).map((x) => x.state)).toEqual(['done', 'done', 'agent_turn', 'waiting', 'waiting'])
    const waiting = active(mergeJob(manifest, s, confirmed, NOW))
    expect(waiting).toMatchObject({ id: 'joints', state: 'agent_turn', step: { id: '05-joints' } })
    expect(stageTask(waiting)).toBe('확정했습니다. 실행을 눌러 다음 단계를 시작하세요')
    expect(active(job(status('gate2'), 5))).toMatchObject({ id: 'parts', state: 'review' })
    expect(stageTask(active(job(status('gate2'), 5)))).toBe('부위를 확인하고 확정하거나 다시 요청하세요')
  })

  it('a redo of a completed stage takes precedence over the current later review', () => {
    const s = status('gate2')
    const redone = value(requestRedo(job(s, 5), '01-design', '얼굴을 다시', NOW))
    const j = mergeJob(manifest, s, redone, NOW)
    expect(stages(j).map((x) => x.state)).toEqual(['agent_turn', 'waiting', 'waiting', 'waiting', 'waiting'])
    expect(active(j).step?.id).toBe('01-design')
    expect(stageTask(active(j))).toBe('다시 요청을 저장했습니다. 실행을 눌러 다음 단계를 시작하세요')
    // Right after the redo is saved, the redone stage is the one being worked on (not the next one).
    expect(makerStages(j, NOW, 'alive').map((x) => x.state)).toEqual(['running', 'waiting', 'waiting', 'waiting', 'waiting'])
  })

  it('a handled redo with no running step is still the agent turn', () => {
    expect(active(job(status('redo-handled'), 2))).toMatchObject({ id: 'pixel', state: 'agent_turn', step: { id: '04-touch' } })
  })

  it('carries the failure reason and asks for a redo', () => {
    const stage = active(job(status('04-failed'), 2))
    expect(stage.reason).toContain('칼 손잡이')
    expect(stageTask(stage)).toBe('에이전트가 ‘픽셀 그림’ 단계를 마치지 못했습니다. 아래 이유를 보고 다시 요청하세요')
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

  it.each([
    [undefined, '01-design', '픽셀로 옮길 수 없는 디자인입니다. 디자인을 다시 요청하세요'],
    ['design', '01-design', '픽셀로 옮길 수 없는 디자인입니다. 디자인을 다시 요청하세요'],
    ['size', '02-pixel', '픽셀 그림을 정한 크기에 맞추지 못했습니다. 아래 ‘에이전트 진단’을 보고 같은 디자인으로 다시 요청하거나 다른 후보를 고르세요'],
    ['tool', '02-pixel', '픽셀 그림 변환 도구가 실패했습니다. 진단을 보고 같은 디자인으로 다시 요청하세요']
  ] as const)('routes a failed conversion with cause %s to %s', (cause, target, task) => {
    const s = status('generated')
    s.steps['02-pixel'] = { ...s.steps['02-pixel'], ...(cause === undefined ? {} : { cause }), diagnosis: '02-pixel/diagnosis.md' }
    const failed = active(job(s, 1))
    expect(failed).toMatchObject({ id: 'pixel', state: 'failed', step: { id: '02-pixel', cause: cause ?? null } })
    expect(failureRedoStep(failed.step, 'character')).toBe(target)
    expect(failureRoute(failed.step, 'character')).toEqual({ step: target, task })
    expect(stageTask(failed)).toBe(task)
    // The redo it routes to can be saved: 02 itself for size or tool, 01 for a design failure.
    expect(requestRedo(job(s, 1), target, '다시', NOW).ok).toBe(true)
  })

  it('uses the right particle while making parts and names redo substeps without numbers', () => {
    const s = status('gate2')
    s.steps['06-parts'].state = 'running'
    s.updatedAt = NOW
    expect(stageTask(active(job(s, 5)))).toBe('에이전트가 부위를 만들고 있습니다')
    expect(requestStepLabel('03-clean')).toBe('픽셀 그림 · 자동 정리')
    expect(requestStepLabel('04-touch')).toBe('픽셀 그림 · 손질')
    expect(requestStepLabel('05-joints')).toBe('관절')
    expect(requestStepLabel('06-parts')).toBe('부위')
  })

  it('only marks completion after the last confirm has been handled', () => {
    expect(stages(job(status('gate2'), 6)).map((s) => s.state)).toEqual(['done', 'done', 'done', 'agent_turn', 'waiting'])
    const j = job(status('done'), 6)
    expect(stages(j).map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'done'])
    expect(active(j).id).toBe('complete')
    expect(stageTask(active(j))).toBe('제작이 끝났습니다. 완성한 그림을 확인하세요')
  })

  it('shows no joint or part stage for a character without parts: its pixel picture is the last confirm', () => {
    const pictureOnly: ManifestFile = { ...manifest, steps: manifest.steps.slice(0, 4) }
    expect(value(parseManifest(pictureOnly))).toEqual(pictureOnly)
    const s = status('gate1')
    delete s.steps['05-joints']
    delete s.steps['06-parts']
    const j = mergeJob(pictureOnly, s, { ...decisions, decisions: decisions.decisions.slice(0, 1) }, NOW)
    expect(j.broken).toBeNull()
    const list = stages(j)
    expect(list.map((x) => [x.label, x.state])).toEqual([['디자인', 'done'], ['픽셀 그림', 'review'], ['완성', 'waiting']])
    expect(currentStage(list)).toMatchObject({ id: 'pixel', final: true, step: { id: '04-touch', canConfirm: true } })
  })
})

describe('stages with the app-launched agent process', () => {
  const run = (state: AgentRunView['state'], endedAt: string | null = null): AgentRunView => ({
    id: 'r1', key: 'k', target: { kind: 'make', gameId: 'g', char: 'goblin_sword' }, agent: 'claude', state, stopping: false,
    startedAt: '2026-11-05T08:00:00.000Z', endedAt, exitCode: null, activity: '', reason: null, denied: []
  })

  it('never shows 멈춘 것 같음 while the process it started is alive, and counts the agent turn as work', () => {
    const s = status('gate1')
    s.steps['04-touch'].state = 'running'
    s.updatedAt = NOW
    const late = '2026-11-05T10:00:00.000Z'
    expect(active(job(s, 1), late).state).toBe('stale')
    const alive = agentLiveness(run('running'), s.updatedAt)
    expect(alive).toBe('alive')
    expect(currentStage(makerStages(job(s, 1), late, alive)).state).toBe('running')
    expect(currentStage(makerStages(job(null), NOW, alive)).state).toBe('running')
    const confirmed = mergeJob(manifest, status('gate1'), value(confirmGate(job(status('gate1'), 1), '04-touch', NOW)), NOW)
    expect(active(confirmed).state).toBe('agent_turn')
    expect(currentStage(makerStages(confirmed, NOW, alive))).toMatchObject({ id: 'joints', state: 'running' })
  })

  it('moves the work on to the next stage as soon as a pick or confirm is saved (2026-11-15)', () => {
    const s = status('gate1')
    // Written by the agent a moment ago: a saved confirm is still not 작업 중 without a live process.
    s.updatedAt = NOW
    const confirmed = mergeJob(manifest, s, value(confirmGate(job(s, 1), '04-touch', NOW)), NOW)
    expect(makerStages(confirmed, NOW).map((x) => [x.label, x.state])).toEqual([['디자인', 'done'], ['픽셀 그림', 'done'], ['관절', 'agent_turn'], ['부위', 'waiting'], ['완성', 'waiting']])
    const previousRun = run('succeeded', '2026-11-05T08:59:59.000Z')
    expect(makerAgentLiveness(previousRun, confirmed)).toBe('gone')
    const working = currentStage(makerStages(confirmed, NOW, 'alive'))
    expect(working).toMatchObject({ id: 'joints', state: 'running' })
    expect(stageTask(working, 'alive', true)).toBe('확정했습니다. 에이전트가 이어서 하고 있습니다')
    expect(stageTask(currentStage(makerStages(confirmed, NOW)), null, true, true)).toBe('확정했습니다. 차례를 기다리는 중입니다. 앞 작업이 끝나면 시작합니다')
    // Once the agent records it, status.json alone decides again.
    const handled = status('gate1')
    handled.steps['04-touch'] = { ...handled.steps['04-touch'], state: 'done', handled: [...handled.steps['04-touch'].handled, 'd2'] }
    handled.updatedAt = NOW
    handled.steps['05-joints'].state = 'pending'
    const waiting = mergeJob(manifest, handled, value(confirmGate(job(s, 1), '04-touch', NOW)), NOW)
    expect(currentStage(makerStages(waiting, NOW, makerAgentLiveness(previousRun, waiting)))).toMatchObject({ id: 'joints', state: 'agent_turn' })
    handled.steps['05-joints'].state = 'running'
    handled.steps['05-joints'].startedAt = NOW
    const taken = mergeJob(manifest, handled, value(confirmGate(job(s, 1), '04-touch', NOW)), NOW)
    expect(makerAgentLiveness(previousRun, taken)).toBeNull()
    expect(currentStage(makerStages(taken, NOW, 'alive'))).toMatchObject({ id: 'joints', state: 'running' })
    expect(currentStage(makerStages(taken, NOW, 'alive')).decided).toBeUndefined()
    expect(stageTask(currentStage(makerStages(taken, NOW, 'alive')), 'alive')).toBe('에이전트가 관절을 만들고 있습니다')
  })

  it('shows a step left running by a process that ended, but not one another agent updated since', () => {
    const s = status('gate1')
    s.steps['04-touch'].state = 'running'
    s.updatedAt = NOW
    const gone = agentLiveness(run('stopped', '2026-11-05T09:01:00.000Z'), s.updatedAt)
    expect(gone).toBe('gone')
    const stage = currentStage(makerStages(job(s, 1), '2026-11-05T09:02:00.000Z', gone))
    expect(stage.state).toBe('stale')
    expect(stageTask(stage, gone)).toBe('에이전트는 끝났는데 이 단계를 마쳤다는 기록이 없습니다. ‘실행’을 다시 누르세요')
    expect(agentLiveness(run('succeeded', '2026-11-05T08:59:00.000Z'), s.updatedAt)).toBeNull()
    expect(agentLiveness(null, s.updatedAt)).toBeNull()
    // A review left by the finished run stays my turn.
    expect(currentStage(makerStages(job(status('gate1'), 1), NOW, 'gone')).state).toBe('review')
  })
})
