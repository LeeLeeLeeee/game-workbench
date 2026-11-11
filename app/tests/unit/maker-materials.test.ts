import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate, createAsset, getMake, listMakes, previewRequests, requestFix, saveCriteria, saveGameMake, saveSetup, sendToAgent, type MakeStore } from '../../src/main/maker/usecases'
import { emptyDecisions, parseDecisions, parseManifest, parseSpec, parseStatus, type FixEdits, type MaterialSpecFile, type StatusFile, type StepRecord } from '../../src/shared/maker/files'
import { confirmationReason, confirmGate as decideConfirm, mergeJob, STALL_MS } from '../../src/shared/maker/job'
import { ART_STYLE_IDS } from '../../src/shared/maker/artStyles'
import { ASSET_KINDS, type CameraView } from '../../src/shared/maker/kinds'
import { isMaterialFix, isMaterialSettings, materialEdges, readMaterialOutput, type MaterialOutput, type MaterialSettings } from '../../src/shared/maker/material'
import { buildManifest, buildRequests, materialDesignPrompt } from '../../src/shared/maker/requests'
import { newSpec, replaceMaterial, sendProblems, setCriteria } from '../../src/shared/maker/spec'
import { currentStage, failureRedoStep, makerStages, stageTask } from '../../src/shared/maker/stages'
import { MATERIAL_STEPS } from '../../src/shared/maker/steps'

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'stone_floor'
const SETTINGS: MaterialSettings = { tileSize: 16, repeat: 'both', variants: 3 }

function materialSpec(material: MaterialSettings = SETTINGS): MaterialSpecFile {
  const result = newSpec(CHAR, { kind: 'material', material }, NOW, [])
  if (!result.ok) throw new Error('material spec')
  return { ...result.value, criteria: { ...result.value.criteria, description: 'A worn stone floor', mustKeep: ['small cracks'], palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null } }
}
const manifest = () => buildManifest(buildRequests(materialSpec(), null), NOW, 'a'.repeat(64), 'side')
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
      cwd: join(__dirname, '../../../tools/make'), input: JSON.stringify(settings), encoding: 'utf8'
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

  it.each(ART_STYLE_IDS)('keeps %s style wording specific to texture', (artStyle) => {
    const prompt = materialDesignPrompt({ ...materialSpec(), criteria: { ...materialSpec().criteria, artStyle } }, 'side')
    expect(prompt).toContain('STYLE CONCEPT:')
    expect(prompt).not.toMatch(/skeleton|pose|outfit|no texture|without texture|no single.pixel|no isolated.pixel/i)
    expect(prompt).toContain('Keep intentional single-pixel grain')
  })
})

describe('material requests and stages', () => {
  it.each<[CameraView, string]>([['side', 'a wall or ground face'], ['top-down', 'a floor seen directly from above'], ['quarter', 'the top face of an isometric tile']])('writes the %s camera and a flat seamless swatch without references', (view, phrase) => {
    const spec = materialSpec()
    const prompt = materialDesignPrompt({ ...spec, criteria: { ...spec.criteria, artStyle: 'toon' } }, view)
    for (const text of [phrase, '32x32 logical pixel grid', 'Flat and evenly lit', 'Repeat seamlessly horizontally and vertically', '16x16 tile', 'No outline', 'small cracks', '#101010', 'STYLE CONCEPT:']) expect(prompt).toContain(text)
    expect(prompt).not.toContain('skeleton-ref.png')
    expect(prompt).not.toContain('Thin 1-pixel')
    const requests = buildRequests(spec, null, undefined, view)
    expect(requests.directions).toBeNull()
    expect(requests.steps.map((step) => [step.step, step.gate])).toEqual([['01-design', false], ['02-pixel', false], ['03-clean', false], ['04-touch', true], ['05-material', true]])
    expect(requests.steps.at(-1)?.markdown).toContain('tools/make/material_tile.py')
    expect(requests.steps.at(-1)?.markdown).toContain('04-touch/base.png는 바꾸지 않습니다')
    expect(requests.steps.at(-1)?.markdown).toContain('05-material/edits.json')
    expect(parseManifest(manifest()).ok).toBe(true)
    expect(parseStatus(reviewStatus()).ok).toBe(true)
  })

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
    expect(stageTask(stage(status))).toContain('마무리 제작이 실패했습니다')
    status.steps['05-material'].checks.push({ id: 'confirmedPicture', ok: false, detail: '확정한 그림에 빈 칸이 있습니다.' })
    expect(failureRedoStep(stage(status).step)).toBe('04-touch')
    expect(stageTask(stage(status))).toContain('픽셀 그림을 다시 요청하세요')
  })

  it.each(['', '   ', '가'.repeat(201), ' 이유 ', '가'.repeat(200)])('requires a short reason only for failed seams: %j', (reason) => {
    const status = reviewStatus()
    status.steps['05-material'].checks = [{ id: 'seams', ok: false, severity: 'fail', detail: '이어짐 실패' }]
    const job = mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, 'material')
    const result = decideConfirm(job, '05-material', NOW, reason)
    expect(result.ok).toBe(reason.trim().length > 0 && reason.trim().length <= 200)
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

describe('material file use cases', () => {
  let game = ''
  let store: MakeStore
  const dir = () => join(game, 'art/make', CHAR)
  beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-materials-')); store = createMakeStore(game) })
  afterEach(() => rmSync(game, { recursive: true, force: true }))
  function reviewed(): void {
    rmSync(join(dir(), 'status.json'), { force: true })
    store.writeSpec(CHAR, materialSpec())
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    writeFileSync(join(dir(), 'status.json'), JSON.stringify({ ...reviewStatus(), manifestSha256: createHash('sha256').update(readFileSync(join(dir(), 'requests/manifest.json'))).digest('hex') }))
  }

  it('copies the real game tile size and camera, then keeps them read-only without reference files', () => {
    expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
    expect(createAsset(store, CHAR, { kind: 'material', material: SETTINGS }, NOW)).toEqual({ ok: true })
    expect(store.readSpec(CHAR)).toMatchObject({ material: { tileSize: 24, view: 'quarter' }, criteria: { grid: { cols: 48, rows: 48 } } })
    expect(saveSetup(store, CHAR, { kind: 'material', material: { tileSize: 32, repeat: 'horizontal', variants: 2, view: 'side' } })).toEqual({ ok: true })
    const spec = store.readSpec(CHAR)!
    expect(saveCriteria(store, CHAR, { ...spec.criteria, description: 'Metal plates', palette: { file: null, colors: ['#101010', '#808080'] } })).toEqual({ ok: true })
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(saveGameMake(store, 'side', 32)).toEqual({ ok: true })
    expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
    expect(getMake(store, CHAR, NOW)?.skeleton).toBeNull()
    expect(store.readSpec(CHAR)).toMatchObject({ material: { tileSize: 24, view: 'quarter', repeat: 'horizontal', variants: 2 } })
    expect(store.readManifest(CHAR)?.view).toBe('quarter')
    expect(previewRequests(store, CHAR)?.requests.steps[0].markdown).toContain('the top face of an isometric tile')
    expect(listMakes(store, NOW)[0].templateLabel).toBe('재질 · 24px · 2종')
    expect(readdirSync(dir()).sort()).toEqual(['decisions.json', 'requests', 'spec.json'])
    expect(readdirSync(join(dir(), 'requests')).sort()).toEqual([...MATERIAL_STEPS.map((step) => `${step.id}.md`), 'manifest.json'].sort())
  })

  it('defaults old game settings to 16 and locks setup and criteria after starting', () => {
    expect(createAsset(store, CHAR, { kind: 'material', material: { ...SETTINGS, tileSize: 64 } }, NOW)).toEqual({ ok: true })
    expect(store.readSpec(CHAR)).toMatchObject({ material: { tileSize: 16, view: 'side' } })
    reviewed()
    expect(saveSetup(store, CHAR, { kind: 'material', material: SETTINGS }).ok).toBe(false)
    expect(saveCriteria(store, CHAR, materialSpec().criteria).ok).toBe(false)
  })

  it('saves edge-only fixes, blocks pending confirmation and leaves agent files untouched', () => {
    reviewed()
    const before = readFileSync(join(dir(), 'status.json'))
    expect(requestFix(store, CHAR, '05-material', { edges: ['left', 'bottom'] }, '', NOW)).toEqual({ ok: true })
    expect(store.readDecisions(CHAR).decisions).toMatchObject([{ step: '05-material', kind: 'fix', edits: { edges: ['left', 'bottom'] } }])
    expect(confirmGate(store, CHAR, '05-material', NOW).ok).toBe(false)
    expect(readFileSync(join(dir(), 'status.json'))).toEqual(before)
  })

  it('refuses failed checks and mixed-kind or wrong-axis fixes before saving', () => {
    reviewed()
    const fixes: FixEdits[] = [{ edges: [] }, { edges: ['left', 'left'] }, { grip: [1, 2] }, { anchor: [1, 2] }, {}]
    for (const fix of fixes) expect(requestFix(store, CHAR, '05-material', fix, '', NOW).ok).toBe(false)
    store.writeSpec(CHAR, materialSpec({ ...SETTINGS, repeat: 'horizontal' }))
    expect(requestFix(store, CHAR, '05-material', { edges: ['top'] }, '', NOW).ok).toBe(false)
    reviewed()
    for (const id of ['seams', 'edges', 'variants']) {
      const status = { ...reviewStatus(), manifestSha256: createHash('sha256').update(readFileSync(join(dir(), 'requests/manifest.json'))).digest('hex') }
      status.steps['05-material'].checks = [{ id, ok: false, detail: '고쳐야 함' }]
      writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
      expect(confirmGate(store, CHAR, '05-material', NOW).ok).toBe(false)
      expect(store.readDecisions(CHAR).decisions).toEqual([])
    }
    reviewed()
    expect(confirmGate(store, CHAR, '05-material', NOW)).toEqual({ ok: true })
  })

  it('stores the trimmed reason for a seam-only failure without changing the confirmed picture', () => {
    reviewed()
    const status = JSON.parse(readFileSync(join(dir(), 'status.json'), 'utf8')) as StatusFile
    status.steps['05-material'].checks = [{ id: 'seams', ok: false, severity: 'fail', detail: '이어짐 실패' }]
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    const before = readFileSync(join(dir(), 'status.json'))
    expect(confirmGate(store, CHAR, '05-material', NOW).ok).toBe(false)
    expect(confirmGate(store, CHAR, '05-material', NOW, '  작은 이음새를 확인했습니다.  ')).toEqual({ ok: true })
    expect(store.readDecisions(CHAR).decisions.at(-1)).toMatchObject({ step: '05-material', kind: 'confirm', reason: '작은 이음새를 확인했습니다.' })
    expect(readFileSync(join(dir(), 'status.json'))).toEqual(before)
  })
})
