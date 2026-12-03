import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate, createAsset, getMake, previewRequests, requestFix, saveCriteria, saveGameMake, saveItem, saveSetup, sendToAgent, type MakeStore } from '../../src/main/maker/usecases'
import { emptyDecisions, parseDecisions, parseManifest, parseSpec, parseStatus, SPEC_PARSERS, type ItemSpecFile, type StatusFile, type StepRecord } from '../../src/shared/maker/files'
import { mergeJob } from '../../src/shared/maker/job'
import { ASSET_KINDS, ITEM_SIZES, READY_ASSET_KINDS, type CameraView } from '../../src/shared/maker/kinds'
import { buildManifest, buildRequests, DESIGN_PROMPTS, itemDesignPrompt, REQUEST_BUILDERS, variantCanvas } from '../../src/shared/maker/requests'
import { newSpec, replaceItem, sendProblems, setCriteria, SPEC_FACTS, SPEC_STARTERS } from '../../src/shared/maker/spec'
import { currentStage, failureRedoStep, KIND_USER_STAGES, makerStages, stageTask } from '../../src/shared/maker/stages'
import { ITEM_STEPS, KIND_STEPS } from '../../src/shared/maker/steps'
import { KIND_SCREENS } from '../../src/renderer/assets/maker/kindScreens'
import { FINAL_OUTPUTS } from '../../src/renderer/assets/maker/FinalOutput'

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'iron_sword'
function itemSpec(size: 16 | 24 | 32 | 48 = 32, held = true): ItemSpecFile {
  const result = newSpec(CHAR, { kind: 'item', item: { size, held } }, NOW, [])
  if (!result.ok) throw new Error('item spec')
  return { ...result.value, criteria: { ...result.value.criteria, description: 'A short iron sword', mustKeep: [{ text: 'red gem', color: null }], palette: { file: null, colors: ['#101010', '#aaaaaa'] }, artStyle: 'toon' } }
}
const manifest = () => buildManifest(buildRequests(itemSpec(), null), NOW, 'a'.repeat(64))
function reviewStatus(): StatusFile {
  const steps = Object.fromEntries(ITEM_STEPS.map((s): [string, StepRecord] => [s.id, {
    state: s.id === '05-item' ? 'needs_review' : 'done', attempt: 1, startedAt: NOW, endedAt: NOW, handled: [],
    outputs: [], candidates: [], checks: [], message: null
  }]))
  return { version: 1, char: CHAR, updatedAt: NOW, manifestSha256: 'b'.repeat(64), steps }
}

describe('asset kind specs', () => {
  it('requires an implementation of every ready kind in the app and Python registries', () => {
    const kinds = [...READY_ASSET_KINDS].sort()
    for (const registry of [SPEC_PARSERS, SPEC_STARTERS, SPEC_FACTS, DESIGN_PROMPTS, REQUEST_BUILDERS, KIND_STEPS, KIND_USER_STAGES, KIND_SCREENS, FINAL_OUTPUTS]) {
      expect(Object.keys(registry).sort()).toEqual(kinds)
    }
    const code = 'import json,status; print(json.dumps(sorted(status.KIND_STEPS)))'
    const python = spawnSync('python3', ['-c', code], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/make'), encoding: 'utf8' })
    expect(python.status, python.stderr).toBe(0)
    const registries: unknown = JSON.parse(python.stdout)
    expect(registries).toEqual(kinds)
  })

  it('reads the original character without kind, and explicit character kind', () => {
    const old: unknown = JSON.parse(readFileSync(join(__dirname, 'fixtures/maker/goblin_sword/spec.json'), 'utf8'))
    const parsed = parseSpec(old)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) throw new Error('legacy spec')
    expect(parsed.value.kind).toBeUndefined()
    expect(parseSpec({ ...parsed.value, kind: 'character' })).toEqual({ ok: true, value: { ...parsed.value, kind: 'character' } })
  })

  it.each(ITEM_SIZES)('creates a %spx item with matching criteria and no skeleton', (size) => {
    const spec = itemSpec(size)
    expect(spec).toMatchObject({ kind: 'item', item: { size, held: true }, criteria: { grid: { cols: size, rows: size } } })
    expect(spec).not.toHaveProperty('skeleton')
    expect(parseSpec(spec)).toEqual({ ok: true, value: spec })
    expect(sendProblems(spec)).toEqual([])
    expect(ASSET_KINDS.find((k) => k.id === 'item')?.ready).toBe(true)
  })

  it('rejects unsupported kind, wrong settings and missing skeleton for character', () => {
    const spec = itemSpec()
    for (const bad of [{ ...spec, kind: 'prop' }, { ...spec, kind: 'character' }, { ...spec, kind: undefined },
      { ...spec, item: undefined }, { ...spec, item: { size: 20, held: true } }, { ...spec, item: { size: 32, held: 'yes' } }]) {
      expect(parseSpec(bad).ok).toBe(false)
    }
    expect(sendProblems({ ...spec, criteria: { ...spec.criteria, description: '' } })).toEqual([{ field: 'criteria.description', message: '아이템 설명을 한 줄 이상 적습니다.' }])
  })

  it('follows a changed size only while criteria still use the default grid', () => {
    expect(replaceItem(itemSpec(), { size: 16, held: false })).toMatchObject({ ok: true, value: { item: { size: 16, held: false }, criteria: { grid: { cols: 16, rows: 16 } } } })
    const custom = setCriteria(itemSpec(), { ...itemSpec().criteria, grid: { cols: 48, rows: 24 } })
    if (!custom.ok) throw new Error('criteria')
    expect(replaceItem(custom.value, { size: 16, held: true })).toMatchObject({ ok: true, value: { criteria: { grid: { cols: 48, rows: 24 } } } })
  })
})

describe('item requests and stages', () => {
  it.each<[CameraView, string]>([['side', 'side or 45-degree profile'], ['top-down', 'from above at a three-quarter (3/4) angle'], ['quarter', 'isometric 2:1']])('uses the %s camera and shared prompt paragraphs', (camera, phrase) => {
    const spec = itemSpec()
    const prompt = itemDesignPrompt(spec, camera)
    // Three draft variants on one sheet (2026-11-18), each frame at the magnification of one column.
    const n = variantCanvas(spec.criteria.grid).magnification
    for (const text of [phrase, '32x32 logical pixels', `about ${n}x nearest-neighbor`, '3 different design variants', 'centered', '1-pixel transparent margin', 'Truly transparent background', 'red gem', '#101010', 'STYLE CONCEPT:', 'Thin 1-pixel dark outer contour']) {
      expect(prompt).toContain(text)
    }
    expect(prompt).not.toContain('skeleton-ref.png')
    expect(buildRequests(spec, null, undefined, camera).steps[0].markdown).toContain(prompt)
  })

  it('writes five steps, two confirmation gates, and no direction request', () => {
    const requests = buildRequests(itemSpec(), null)
    expect(Object.keys(requests)).toEqual(['char', 'steps'])
    expect(requests.steps.map((s) => [s.step, s.gate])).toEqual([
      ['01-design', false], ['02-pixel', false], ['03-clean', false], ['04-touch', true], ['05-item', true]
    ])
    expect(parseManifest(manifest()).ok).toBe(true)
    expect(parseStatus(reviewStatus()).ok).toBe(true)
    expect(requests.steps.at(-1)?.markdown).toContain('item.py')
    expect(requests.steps.at(-1)?.markdown).toContain('iron_sword.aseprite')
  })

  it('shows item stages before requests, at review, after a grip fix, and at completion', () => {
    const empty = emptyDecisions(CHAR)
    const before = makerStages(mergeJob(null, null, empty, NOW, 'item'), NOW)
    expect(before.map((s) => s.label)).toEqual(['디자인', '픽셀 그림', '마무리', '완성'])
    const status = reviewStatus()
    const job = mergeJob(manifest(), status, empty, NOW)
    expect(job.broken).toBeNull()
    expect(currentStage(makerStages(job, NOW))).toMatchObject({ id: 'finish', state: 'review' })
    const fixed = parseDecisions({ ...empty, decisions: [{ id: 'd1', kind: 'fix', step: '05-item', reason: null, choice: null, at: NOW, edits: { grip: [8, 20] } }] })
    if (!fixed.ok) throw new Error('grip fix')
    const waiting = currentStage(makerStages(mergeJob(manifest(), status, fixed.value, NOW), NOW))
    expect(waiting.state).toBe('agent_turn')
    expect(stageTask(waiting)).toContain('수정 요청을 저장했습니다')
    status.steps['05-item'].state = 'done'
    expect(currentStage(makerStages(mergeJob(manifest(), status, empty, NOW), NOW))).toMatchObject({ id: 'complete', state: 'done' })
    expect(parseDecisions({ ...fixed.value, decisions: [{ ...fixed.value.decisions[0], edits: { grip: [1.5, 2] } }] }).ok).toBe(false)
  })

  it('offers no grip fix for a non-held item', () => {
    const job = mergeJob(manifest(), reviewStatus(), emptyDecisions(CHAR), NOW, itemSpec(32, false))
    expect(job.kind).toBe('item')
    expect(job.steps.at(-1)).toMatchObject({ canFix: false, canRedo: true, canConfirm: true })
  })

  it('blocks a bad 04 fit and sends final picture failures back to the pixel stage', () => {
    const status = reviewStatus()
    status.steps['04-touch'] = { ...status.steps['04-touch'], state: 'needs_review', checks: [{ id: 'fits', ok: false, detail: '빈 그림' }] }
    status.steps['05-item'] = { ...status.steps['05-item'], state: 'pending' }
    const job = mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, itemSpec())
    expect(job.steps.find((s) => s.id === '04-touch')?.canConfirm).toBe(false)
    status.steps['04-touch'] = { ...status.steps['04-touch'], state: 'done', checks: [] }
    status.steps['05-item'] = { ...status.steps['05-item'], state: 'failed', checks: [{ id: 'fits', ok: false, detail: '빈 그림' }] }
    const failed = currentStage(makerStages(mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, itemSpec()), NOW))
    expect(failureRedoStep(failed.step)).toBe('04-touch')
    expect(stageTask(failed)).toContain('픽셀 그림을 다시 요청')
  })
})

describe('item file use cases', () => {
  let game = ''
  let store: MakeStore
  const dir = () => join(game, 'art/make', CHAR)
  beforeEach(() => {
    game = mkdtempSync(join(tmpdir(), 'wb-items-'))
    store = createMakeStore(game)
  })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

  function sent(held = true): void {
    store.writeSpec(CHAR, itemSpec(32, held))
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
  }
  function reviewed(held = true): void {
    sent(held)
    const status = { ...reviewStatus(), manifestSha256: createHash('sha256').update(readFileSync(join(dir(), 'requests/manifest.json'))).digest('hex') }
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
  }

  it('creates, resizes and saves requests without skeleton or direction files', () => {
    expect(createAsset(store, CHAR, { kind: 'item', item: { size: 32, held: true } }, NOW)).toEqual({ ok: true })
    expect(saveItem(store, CHAR, { size: 24, held: true })).toEqual({ ok: true })
    const spec = store.readSpec(CHAR)!
    expect(saveCriteria(store, CHAR, { ...spec.criteria, description: '철검', palette: { file: null, colors: ['#101010', '#aaaaaa'] } })).toEqual({ ok: true })
    expect(saveGameMake(store, 'quarter')).toEqual({ ok: true })
    expect(previewRequests(store, CHAR)?.requests.steps[0].markdown).toContain('isometric 2:1')
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(readdirSync(dir()).sort()).toEqual(['decisions.json', 'requests', 'spec.json'])
    expect(readdirSync(join(dir(), 'requests')).sort()).toEqual([...ITEM_STEPS.map((s) => `${s.id}.md`), 'manifest.json'].sort())
    expect(store.readManifest(CHAR)?.steps.map((s) => s.id)).toEqual(ITEM_STEPS.map((s) => s.id))
    expect(getMake(store, CHAR, NOW)?.skeleton).toBeNull()
    expect(existsSync(join(dir(), 'status.json'))).toBe(false)
  })

  it('uses real character and hand pixels in both weapon requests', () => {
    const settings = join(game, '.workbench')
    const folder = join(game, 'actors', 'knight')
    mkdirSync(settings)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(settings, 'settings.json'), JSON.stringify({ characterDir: 'actors' }))
    const png = new PNG({ width: 128, height: 64 })
    for (let y = 8; y < 56; y++) {
      for (let x = 18; x < 24; x++) png.data[(y * png.width + x) * 4 + 3] = 255
    }
    for (let y = 39; y < 42; y++) {
      for (let x = 24; x < 28; x++) png.data[(y * png.width + x) * 4 + 3] = 255
    }
    png.data[(70 * 4) + 3] = 255 // Next frame must not affect the measured height.
    writeFileSync(join(folder, '기준그림.png'), PNG.sync.write(png))
    writeFileSync(join(folder, 'asset.json'), JSON.stringify({
      version: 1, kind: 'character', motions: { 기준그림: { frameWidth: 64, frameHeight: 64, frameCount: 2,
        hand: { version: 1, source: 'rig', frames: [{ at: [26, 40], pose: 'held', layer: 'front' }, null] } } }
    }))
    const spec = itemSpec()
    store.writeSpec(CHAR, { ...spec, item: { ...spec.item, madeFor: 'knight' } })
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(store.readManifest(CHAR)?.weaponTargetLength).toBe(19)
    for (const file of ['01-design', '02-pixel']) {
      const prompt = readFileSync(join(dir(), 'requests', file + '.md'), 'utf8')
      expect(prompt).toContain('character height 48px, closed fist about 3px across, grip-to-tip target 19px')
      expect(prompt).toContain('shaft about 3px thick including its outline')
      expect(prompt).toContain('32×32px cell')
      expect(prompt).toContain('01-design/weapon-length.json')
    }
  })

  it('appends a held item grip fix and keeps every agent file unchanged', () => {
    reviewed()
    const before = readFileSync(join(dir(), 'status.json'))
    expect(requestFix(store, CHAR, '05-item', { grip: [12, 21] }, '', NOW)).toEqual({ ok: true })
    expect(store.readDecisions(CHAR).decisions).toMatchObject([{ step: '05-item', kind: 'fix', edits: { grip: [12, 21] } }])
    expect(confirmGate(store, CHAR, '05-item', NOW).ok).toBe(false)
    expect(readFileSync(join(dir(), 'status.json'))).toEqual(before)
  })

  it('writes the shared Python contract fixture through sendToAgent', () => {
    const created = newSpec(CHAR, { kind: 'item', item: { size: 16, held: true } }, NOW, [])
    if (!created.ok) throw new Error('fixture spec')
    const spec = { ...created.value, criteria: { ...created.value.criteria, description: 'A short iron sword', mustKeep: [{ text: 'red gem', color: '#a03030' }], palette: { file: null, colors: ['#101010', '#a03030'] }, outline: 'darkest' as const, artStyle: null } }
    store.writeSpec(CHAR, spec)
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    const fixture = join(__dirname, 'fixtures/maker/iron_sword')
    for (const file of ['spec.json', 'decisions.json', 'requests/manifest.json', ...ITEM_STEPS.map((s) => `requests/${s.id}.md`)]) {
      expect(readFileSync(join(dir(), file), 'utf8'), file).toBe(readFileSync(join(fixture, file), 'utf8'))
    }
    expect(readdirSync(dir()).sort()).toEqual(readdirSync(fixture).sort())
  })

  it('marks saved requests stale after spec or camera changes, and locks setup after start', () => {
    sent()
    expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
    expect(saveGameMake(store, 'quarter')).toEqual({ ok: true })
    expect(getMake(store, CHAR, NOW)).toMatchObject({ stale: true, job: { hint: '시점이 바뀌었습니다. 요청을 다시 저장하세요.' } })
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(store.readManifest(CHAR)?.view).toBe('quarter')
    expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
    expect(saveSetup(store, CHAR, { kind: 'item', item: { size: 24, held: true } })).toEqual({ ok: true })
    expect(getMake(store, CHAR, NOW)?.stale).toBe(true)
    reviewed()
    expect(saveSetup(store, CHAR, { kind: 'item', item: { size: 16, held: true } }).ok).toBe(false)
    expect(saveCriteria(store, CHAR, itemSpec().criteria).ok).toBe(false)
    expect(sendToAgent(store, CHAR, NOW).ok).toBe(false)
    expect(saveGameMake(store, 'side')).toEqual({ ok: true })
    expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
  })

  it('refuses out of bounds and non-held grip fixes, and confirms an unchanged item', () => {
    reviewed()
    expect(requestFix(store, CHAR, '05-item', { grip: [32, 1] }, '', NOW).ok).toBe(false)
    expect(requestFix(store, CHAR, '05-item', { grip: [-1, 1] }, '', NOW).ok).toBe(false)
    expect(confirmGate(store, CHAR, '05-item', NOW)).toEqual({ ok: true })
    expect(store.readDecisions(CHAR).decisions[0].kind).toBe('confirm')
    writeFileSync(join(dir(), 'decisions.json'), JSON.stringify(emptyDecisions(CHAR)))
    const spec = itemSpec(32, false)
    store.writeSpec(CHAR, spec)
    expect(requestFix(store, CHAR, '05-item', { grip: [1, 1] }, '', NOW).ok).toBe(false)
  })
})
