import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyDecisions, parseDecisions, parseSpec, type MaterialSpecFile, type StatusFile, type StepRecord } from '../../src/shared/maker/files'
import { confirmationReason, confirmGate as decideConfirm, mergeJob, STALL_MS } from '../../src/shared/maker/job'
import { ASSET_KINDS } from '../../src/shared/maker/kinds'
import { isMaterialFix, isMaterialSettings, materialEdges, readMaterialOutput, type MaterialOutput, type MaterialSettings } from '../../src/shared/maker/material'
import { buildManifest, type RequestSet } from '../../src/shared/maker/mapRequests'
import { requestSteps } from '../../src/shared/maker/steps'
import type { SpecFile } from '../../src/shared/maker/files'
import { newSpec, replaceMaterial, sendProblems, setCriteria } from '../../src/shared/maker/spec'
import { currentStage, failureRedoStep, makerStages, stageTask } from '../../src/shared/maker/stages'
import { MATERIAL_STEPS } from '../../src/shared/maker/steps'

/** The request set an old draft was sent with (requests are no longer built for this kind; the steps are what matter). */
const oldRequests = (spec: SpecFile): RequestSet => ({ char: spec.char, steps: requestSteps(spec).map((s) => ({ step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null, markdown: '' })) })

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'stone_floor'
const SETTINGS: MaterialSettings = { tileSize: 16, repeat: 'both', variants: 3 }

function materialSpec(material: MaterialSettings = SETTINGS): MaterialSpecFile {
  const result = newSpec(CHAR, { kind: 'material', material }, NOW, [])
  if (!result.ok) throw new Error('material spec')
  return { ...result.value, criteria: { ...result.value.criteria, description: 'A worn stone floor', mustKeep: [{ text: 'small cracks', color: null }], palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null } }
}
const manifest = () => buildManifest(oldRequests(materialSpec()), NOW, 'a'.repeat(64), 'side')
function reviewStatus(): StatusFile {
  return { version: 1, char: CHAR, updatedAt: NOW, manifestSha256: 'b'.repeat(64), steps: Object.fromEntries(MATERIAL_STEPS.map((step): [string, StepRecord] => [step.id, {
    state: step.id === '05-material' ? 'needs_review' : 'done', attempt: 1, startedAt: NOW, endedAt: NOW,
    handled: [], candidates: [], outputs: [], checks: step.id === '05-material' ? [{ id: 'seams', ok: true, detail: '이어짐' }] : [], message: null
  }])) }
}
function output(settings = SETTINGS): MaterialOutput {
  return { version: 1, ...settings, seams: Array.from({ length: settings.variants }, () => materialEdges(settings.repeat).map((edge) => ({ edge, difference: 0, inside: 0, threshold: 8, score: 0, ok: true }))) }
}

describe('material settings and output contract', () => {
  it.each<[number, number]>([[8, 1], [16, 3], [64, 4]])('derives a twice-tile swatch for %ipx and %i variants', (tileSize, variants) => {
    const spec = materialSpec({ ...SETTINGS, tileSize, variants })
    expect(spec.criteria.grid).toEqual({ cols: tileSize * 2, rows: tileSize * 2 })
    expect(spec.criteria.outline).toBe('none')
    expect(spec).not.toHaveProperty('skeleton')
    expect(parseSpec(spec)).toEqual({ ok: true, value: spec })
    expect(setCriteria(spec, spec.criteria).ok).toBe(true)
    expect(sendProblems(spec)).toEqual([])
    expect(ASSET_KINDS.find((kind) => kind.id === 'material')?.ready).toBe(true)
  })

  it.each<unknown>([null, {}, { ...SETTINGS, tileSize: 7 }, { ...SETTINGS, tileSize: 65 },
    { ...SETTINGS, tileSize: 16.5 }, { ...SETTINGS, tileSize: true }, { ...SETTINGS, variants: 0 },
    { ...SETTINGS, variants: 5 }, { ...SETTINGS, variants: 2.5 }, { ...SETTINGS, variants: true },
    { ...SETTINGS, repeat: 'diagonal' }, { ...SETTINGS, view: 'front' }, { ...SETTINGS, view: null }])('rejects invalid settings in both languages: %j', (settings) => {
    expect(isMaterialSettings(settings)).toBe(false)
    expect(parseSpec({ ...materialSpec(), material: settings }).ok).toBe(false)
    const python = spawnSync('python3', ['-c', 'import json,sys,material_geometry as m; print(json.dumps(m.valid_settings(json.load(sys.stdin))))'], {
      timeout: 30_000, killSignal: 'SIGKILL',
      cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(settings), encoding: 'utf8'
    })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toBe(false)
  })

  it('preserves the game snapshot, locks the grid and outline, and clears equipment', () => {
    const spec = materialSpec({ ...SETTINGS, view: 'quarter' })
    expect(replaceMaterial(spec, { tileSize: 32, repeat: 'vertical', variants: 4, view: 'side' })).toMatchObject({ ok: true, value: {
      material: { tileSize: 16, repeat: 'vertical', variants: 4, view: 'quarter' }, criteria: { grid: { cols: 32, rows: 32 } }
    } })
    expect(setCriteria(spec, { ...spec.criteria, grid: { cols: 16, rows: 16 } })).toMatchObject({ ok: false, problems: [{ field: 'criteria.grid' }] })
    expect(setCriteria(spec, { ...spec.criteria, outline: 'darkest' })).toMatchObject({ ok: false, problems: [{ field: 'criteria.outline' }] })
    expect(setCriteria(spec, { ...spec.criteria, equipment: ['sword'] })).toMatchObject({ ok: true, value: { criteria: { equipment: [] } } })
    expect(sendProblems({ ...spec, criteria: { ...spec.criteria, description: '' } })[0].message).toBe('재질 설명을 한 줄 이상 적습니다.')
  })

  it('reads only matching, finite, ordered edge scores and valid edge selections', () => {
    expect(materialEdges('horizontal')).toEqual(['left', 'right'])
    expect(materialEdges('vertical')).toEqual(['top', 'bottom'])
    expect(readMaterialOutput(output(), SETTINGS)).toEqual(output())
    const warning = { ...output(), seams: output().seams.map((row) => row.map((edge) => ({ ...edge, severity: 'warning', detail: '가장자리 줄이 겹쳐 보일 수 있습니다' }))) }
    expect(readMaterialOutput(warning, SETTINGS)).toEqual(warning)
    expect(readMaterialOutput({ ...warning, seams: warning.seams.map((row) => row.map((edge) => ({ ...edge, severity: 'unknown' }))) }, SETTINGS)).toBeNull()
    for (const value of [null, {}, { ...output(), tileSize: 32 }, { ...output(), variants: 4 }, { ...output(), seams: [] },
      { ...output(), seams: output().seams.map((row) => row.slice().reverse()) },
      { ...output(), seams: output().seams.map((row) => row.map((edge) => ({ ...edge, score: NaN }))) }]) expect(readMaterialOutput(value, SETTINGS)).toBeNull()
    expect(isMaterialFix({ edges: ['left', 'bottom'] })).toBe(true)
    for (const value of [{}, { edges: [] }, { edges: ['left', 'left'] }, { edges: ['centre'] }, { edges: ['left'], grip: [0, 0] }]) expect(isMaterialFix(value)).toBe(false)
  })

})

describe('material requests and stages', () => {

  it('covers the eight stage states, failed seams, pending fixes, completion and picture failures', () => {
    const empty = emptyDecisions(CHAR)
    const stage = (status: StatusFile | null, sent = manifest(), now = NOW) => currentStage(makerStages(mergeJob(sent, status, empty, now, 'material'), now))
    expect(currentStage(makerStages(mergeJob(null, null, empty, NOW, 'material'), NOW)).state).toBe('waiting')
    expect(stage(null).state).toBe('before_run')
    const status = reviewStatus()
    expect(stage(status)).toMatchObject({ id: 'finish', state: 'review' })
    status.steps['05-material'].state = 'running'
    expect(stage(status).state).toBe('running')
    expect(stage(status, manifest(), new Date(Date.parse(NOW) + STALL_MS + 1).toISOString()).state).toBe('stale')
    status.steps['05-material'].state = 'pending'
    expect(stage(status, manifest(), new Date(Date.parse(NOW) + STALL_MS + 1).toISOString()).state).toBe('agent_turn')
    status.steps['05-material'] = { ...status.steps['05-material'], state: 'needs_review', checks: [{ id: 'seams', ok: false, detail: '왼쪽 이음새' }] }
    const job = mergeJob(manifest(), status, empty, NOW)
    expect(job.kind).toBe('material')
    expect(job.steps.at(-1)).toMatchObject({ canConfirm: true, canFix: true })
    expect(confirmationReason(job.steps.at(-1)!, job.kind)?.check).toBe('seams')
    expect(stageTask(stage(status))).toBe('이음새와 변형을 확인하세요. 이음새만 실패했다면 이유를 적고 확정하거나 다시 요청하세요')
    const fixes = parseDecisions({ ...empty, decisions: [{ id: 'd1', kind: 'fix', step: '05-material', reason: null, choice: null, at: NOW, edits: { edges: ['left'] } }] })
    if (!fixes.ok) throw new Error('material fix')
    const pending = currentStage(makerStages(mergeJob(manifest(), status, fixes.value, NOW), NOW))
    expect(pending.state).toBe('agent_turn')
    expect(stageTask(pending)).toContain('수정 요청을 저장했습니다')
    status.steps['05-material'].state = 'done'
    expect(stage(status)).toMatchObject({ id: 'complete', state: 'done' })
    status.steps['05-material'] = { ...status.steps['05-material'], state: 'failed', checks: [{ id: 'alpha', ok: false, detail: '투명 픽셀' }] }
    expect(stage(status).state).toBe('failed')
    expect(failureRedoStep(stage(status).step)).toBeNull()
    expect(stageTask(stage(status))).toContain('‘마무리’ 단계를 마치지 못했습니다')
    status.steps['05-material'].checks.push({ id: 'confirmedPicture', ok: false, detail: '확정한 그림에 빈 칸이 있습니다.' })
    expect(failureRedoStep(stage(status).step)).toBe('04-touch')
    expect(stageTask(stage(status))).toContain('픽셀 그림을 다시 요청하세요')
  })

  it.each(['', '   ', '가'.repeat(2000), ' 이유 '])('requires a reason only for failed seams: %j', (reason) => {
    const status = reviewStatus()
    status.steps['05-material'].checks = [{ id: 'seams', ok: false, severity: 'fail', detail: '이어짐 실패' }]
    const job = mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, 'material')
    const result = decideConfirm(job, '05-material', NOW, reason)
    expect(result.ok).toBe(reason.trim().length > 0)
    if (result.ok) expect(result.value.decisions.at(-1)?.reason).toBe(reason.trim())
  })

  it('allows seam warnings without a reason and still requires a reason for old failed records', () => {
    const status = reviewStatus()
    status.steps['05-material'].checks = [{ id: 'seams', ok: true, severity: 'warning', detail: '가장자리 줄이 겹쳐 보일 수 있습니다' }]
    const job = () => mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, 'material')
    expect(confirmationReason(job().steps.at(-1)!, 'material')).toBeNull()
    expect(decideConfirm(job(), '05-material', NOW).ok).toBe(true)
    status.steps['05-material'].checks = [{ id: 'seams', ok: false, detail: '옛 이음새 실패' }]
    expect(decideConfirm(job(), '05-material', NOW).ok).toBe(false)
    expect(decideConfirm(job(), '05-material', NOW, '이어 붙인 그림을 확인했습니다.').ok).toBe(true)
  })

  it.each(['fits', 'palette', 'alpha', 'variants', 'edges'])('blocks %s even with a seam override reason', (id) => {
    const status = reviewStatus()
    status.steps['05-material'].checks = [{ id: 'seams', ok: false, severity: 'fail', detail: '이어짐 실패' }, { id, ok: false, detail: '검사 실패' }]
    expect(decideConfirm(mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, 'material'), '05-material', NOW, '이음새를 확인했습니다.').ok).toBe(false)
  })

  it('blocks a hole in the confirmed picture before starting the finish', () => {
    const status = reviewStatus()
    status.steps['05-material'].state = 'pending'
    status.steps['04-touch'] = { ...status.steps['04-touch'], state: 'needs_review', checks: [{ id: 'alpha', ok: false, detail: '빈 칸이 있습니다.' }] }
    expect(decideConfirm(mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, 'material'), '04-touch', NOW).ok).toBe(false)
  })
})
