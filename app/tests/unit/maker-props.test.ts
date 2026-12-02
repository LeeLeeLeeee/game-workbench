import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { planStaticRegistration } from '../../src/main/assets/staticRegistration'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate, createAsset, getGameMake, getMake, previewRequests, requestFix, saveCriteria, saveGameMake, saveSetup, sendToAgent, type MakeStore } from '../../src/main/maker/usecases'
import { emptyDecisions, parseDecisions, parseGameMake, parseManifest, parseSpec, parseStatus, type FixEdits, type PropSpecFile, type StatusFile, type StepRecord } from '../../src/shared/maker/files'
import { mergeJob } from '../../src/shared/maker/job'
import { ASSET_KINDS, DEFAULT_TILE_SIZE, type CameraView } from '../../src/shared/maker/kinds'
import { defaultPropPlacement, finishedPropSettings, isPropFix, isPropLight, isPropSettings, propCanvas, propDiamond, propFixProblem, propReference, type PropSettings } from '../../src/shared/maker/prop'
import { buildManifest, buildRequests, imageRequestTooLarge, magnification, propDesignPrompt } from '../../src/shared/maker/requests'
import { newSpec, replaceProp, sendProblems, setCriteria } from '../../src/shared/maker/spec'
import { currentStage, failureRedoStep, makerStages } from '../../src/shared/maker/stages'
import { PROP_STEPS } from '../../src/shared/maker/steps'
import { REF_COLORS } from '../../src/shared/maker/stickFigure'
import { emptyAseprite } from '../fixtures/aseprite'

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'oak_tree'
const SETTINGS: PropSettings = { footprint: [1, 1], tileSize: 16, heightAllowance: 2, shadow: false }
const FIXTURE = join(__dirname, 'fixtures/maker/oak_tree')

function propSpec(prop: PropSettings = SETTINGS): PropSpecFile {
  const result = newSpec(CHAR, { kind: 'prop', prop }, NOW, [])
  if (!result.ok) throw new Error('prop spec')
  return { ...result.value, criteria: { ...result.value.criteria, description: 'A small oak tree', mustKeep: [{ text: 'red leaves', color: '#a03030' }], palette: { file: null, colors: ['#101010', '#a03030'] }, artStyle: null } }
}
const manifest = () => buildManifest(buildRequests(propSpec(), null), NOW, 'a'.repeat(64), 'side')
function reviewStatus(): StatusFile {
  const steps = Object.fromEntries(PROP_STEPS.map((s): [string, StepRecord] => [s.id, {
    state: s.id === '05-prop' ? 'needs_review' : 'done', attempt: 1, startedAt: NOW, endedAt: NOW,
    handled: [], outputs: [], candidates: [], checks: [], message: null
  }]))
  return { version: 1, char: CHAR, updatedAt: NOW, manifestSha256: 'b'.repeat(64), steps }
}

describe('prop geometry and specs', () => {
  it.each<[PropSettings, number[]]>([
    [SETTINGS, [16, 48]],
    [{ footprint: [1, 1], tileSize: 8, heightAllowance: 0, shadow: true }, [8, 8]],
    [{ footprint: [8, 8], tileSize: 64, heightAllowance: 8, shadow: false }, [512, 1024]]
  ])('derives the canvas and grid from %j', (settings, size) => {
    const spec = propSpec(settings)
    expect(propCanvas(settings)).toEqual(size)
    expect(spec.criteria.grid).toEqual({ cols: size[0], rows: size[1] })
    expect(parseSpec(spec)).toEqual({ ok: true, value: spec })
    expect(sendProblems(spec)).toEqual([])
    expect(setCriteria(spec, spec.criteria).ok).toBe(true)
    expect(spec).not.toHaveProperty('skeleton')
    expect(ASSET_KINDS.find((k) => k.id === 'prop')?.ready).toBe(true)
  })

  it.each<unknown>([null, {}, { ...SETTINGS, footprint: [0, 1] }, { ...SETTINGS, footprint: [1, 9] },
    { ...SETTINGS, footprint: [1.5, 1] }, { ...SETTINGS, footprint: [1, 1, 1] }, { ...SETTINGS, tileSize: 7 },
    { ...SETTINGS, tileSize: 65 }, { ...SETTINGS, tileSize: 16.5 }, { ...SETTINGS, heightAllowance: -1 },
    { ...SETTINGS, heightAllowance: 9 }, { ...SETTINGS, heightAllowance: true }, { ...SETTINGS, shadow: 'yes' },
    { ...SETTINGS, view: 'front' }, { ...SETTINGS, view: null }])('rejects invalid settings %j', (prop) => {
    expect(isPropSettings(prop)).toBe(false)
    expect(parseSpec({ ...propSpec(), prop }).ok).toBe(false)
  })

  it('always updates the grid with the footprint and refuses an independent grid', () => {
    const next = { ...SETTINGS, footprint: [2, 3] as [number, number], heightAllowance: 1 }
    expect(replaceProp(propSpec(), next)).toMatchObject({ ok: true, value: { prop: next, criteria: { grid: { cols: 32, rows: 64 } } } })
    expect(setCriteria(propSpec(), { ...propSpec().criteria, grid: { cols: 32, rows: 32 } })).toMatchObject({ ok: false, problems: [{ field: 'criteria.grid' }] })
    expect(sendProblems({ ...propSpec(), criteria: { ...propSpec().criteria, description: '' } })[0].message).toBe('프롭 설명을 한 줄 이상 적습니다.')
  })

  it('uses integer canvas edges, a bottom-centre anchor and the footprint collision box in both languages', () => {
    const expected = { footprint: [1, 1], tileSize: 16, anchor: [8, 48], collision: { x: 0, y: 32, width: 16, height: 16 } }
    expect(defaultPropPlacement(SETTINGS)).toEqual(expected)
    const python = spawnSync('python3', ['-c', `import json,prop_geometry; print(json.dumps(prop_geometry.default_placement(json.loads(${JSON.stringify(JSON.stringify(SETTINGS))}))))`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/make'), encoding: 'utf8' })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toEqual(expected)
    for (const anchor of [[0, 0], [16, 48], [8, 48]]) expect(propFixProblem(SETTINGS, { anchor: anchor as [number, number] })).toBeNull()
    for (const fix of [{ anchor: [-1, 0] as [number, number] }, { anchor: [8, 49] as [number, number] },
      { collision: { x: 0, y: 31, width: 16, height: 16 } }, { collision: { x: 0, y: 32, width: 0, height: 16 } },
      { collision: { x: 1, y: 32, width: 16, height: 16 } }]) expect(propFixProblem(SETTINGS, fix)).not.toBeNull()
    for (const fix of [{}, { anchor: [1.5, 2] }, { collision: { x: 0, y: 32, width: 16, height: 16, more: true } }, { grip: [1, 2] }]) expect(isPropFix(fix)).toBe(false)
  })

  it.each<[CameraView]>([['side'], ['top-down'], ['quarter']])('draws a deterministic %s reference with a bottom ground line', (view) => {
    const prop: PropSettings = { ...SETTINGS, footprint: [2, 1] }
    const ref = propReference(prop, view)
    expect(ref).toEqual(propReference(prop, view))
    expect([ref.width, ref.height]).toEqual([32, 48])
    expect(new Set(ref.pixels.map((p) => `${p.x},${p.y}`)).size).toBe(ref.pixels.length)
    expect(ref.pixels.every((p) => p.x >= 0 && p.x < 32 && p.y >= 32 && p.y < 48)).toBe(true)
    expect(ref.pixels.filter((p) => p.tone === 'joint')).toEqual(Array.from({ length: 32 }, (_, x) => ({ x, y: 47, tone: 'joint' })))
    expect(ref.pixels.some((p) => p.tone === 'weapon')).toBe(true)
    if (view === 'quarter') expect(ref.pixels).not.toEqual(propReference(prop, 'side').pixels)
  })

  it.each([[1, 8], [8, 1], [2, 3], [1, 1]])('fits a 2:1 diamond for footprint %j', (cols, rows) => {
    const prop: PropSettings = { ...SETTINGS, footprint: [cols, rows] }
    const [w, h] = propCanvas(prop)
    const diamond = propDiamond(prop)
    expect(diamond.every(([x, y]) => x >= 1 && x <= w - 1 && y >= prop.heightAllowance * 16 && y <= h - 1)).toBe(true)
    for (let i = 0; i < 4; i++) {
      const [a, b] = [diamond[i], diamond[(i + 1) % 4]]
      expect(Math.abs(a[0] - b[0]) / Math.abs(a[1] - b[1])).toBeCloseTo(2)
    }
  })

  it.each([[1, 8, 16], [8, 1, 16], [2, 3, 24], [2, 1, 9]])('keeps quarter tiles at true scale in both languages (%j)', (cols, rows, tile) => {
    const settings: PropSettings = { ...SETTINGS, footprint: [cols, rows], tileSize: tile, view: 'quarter' }
    const width = (cols + rows) * tile / 2
    const groundHeight = (cols + rows) * tile / 4
    expect(propCanvas(settings)).toEqual([Math.ceil(width), Math.ceil(groundHeight + 2 * tile)])
    const diamond = propDiamond(settings)
    expect(Math.max(...diamond.map(([x]) => x)) - Math.min(...diamond.map(([x]) => x))).toBe(width)
    expect(Math.max(...diamond.map(([, y]) => y)) - Math.min(...diamond.map(([, y]) => y))).toBe(groundHeight)
    expect(defaultPropPlacement(settings).collision).toEqual({ x: 0, y: 2 * tile, width: Math.ceil(width), height: Math.ceil(groundHeight) })
    const python = spawnSync('python3', ['-c', 'import json,sys,prop_geometry as p; s=json.load(sys.stdin); print(json.dumps([p.canvas(s),p.diamond(s),p.default_placement(s)]))'], {
      timeout: 30_000, killSignal: 'SIGKILL',
      cwd: join(__dirname, '../../../tools/make'), input: JSON.stringify(settings), encoding: 'utf8'
    })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toEqual([propCanvas(settings), diamond, defaultPropPlacement(settings)])
  })

  it('preserves the creation view when resizing, including the legacy formula', () => {
    const settings = { ...SETTINGS, view: 'quarter' as const }
    expect(replaceProp(propSpec(settings), { ...SETTINGS, footprint: [2, 1], view: 'side' })).toMatchObject({ ok: true, value: {
      prop: { view: 'quarter', footprint: [2, 1] }, criteria: { grid: { cols: 24, rows: 44 } }
    } })
    const legacy = replaceProp(propSpec(), settings)
    expect(legacy).toMatchObject({ ok: true, value: { criteria: { grid: { cols: 16, rows: 48 } } } })
    if (legacy.ok) expect(legacy.value.prop).not.toHaveProperty('view')
  })
})

describe('prop requests and stages', () => {
  it.each<[CameraView, string]>([['side', 'side view'], ['top-down', 'three-quarter (3/4) view from above'], ['quarter', 'isometric 2:1']])('uses %s camera, reference and common art rules', (view, phrase) => {
    const spec = propSpec()
    const prompt = propDesignPrompt({ ...spec, criteria: { ...spec.criteria, artStyle: 'toon' } }, view)
    for (const text of [phrase, 'Exactly one complete prop', 'prop-ref.png', '1x1 tiles', '16px', '16x48 logical pixels',
      'bottom ground line', 'Truly transparent background', 'red leaves', '#101010', 'STYLE CONCEPT:', 'Thin 1-pixel dark outer contour']) expect(prompt).toContain(text)
    expect(prompt).not.toContain('skeleton-ref.png')
    expect(prompt).toContain('no shadow')
    expect(propDesignPrompt({ ...spec, prop: { ...SETTINGS, shadow: true } }, view)).toContain('hard-edged ground shadow')
    const requests = buildRequests(spec, null, undefined, view)
    expect(requests.steps[0].markdown).toContain(propDesignPrompt(spec, view))
    expect(Object.keys(requests)).toEqual(['char', 'steps'])
    expect(requests.steps.map((s) => [s.step, s.gate])).toEqual([['01-design', false], ['02-pixel', false], ['03-clean', false], ['04-touch', true], ['05-prop', true]])
    expect(requests.steps.at(-1)?.markdown).toContain('--collision X Y W H')
    expect(requests.steps.at(-1)?.markdown).toContain('04-touch/base.png는 바꾸지 않습니다')
    expect(requests.steps.at(-1)?.markdown).toContain('04-touch/review/placement.png')
    expect(parseManifest(manifest()).ok).toBe(true)
    expect(parseStatus(reviewStatus()).ok).toBe(true)
  })

  it('separates shadows, omits zero allowance and warns above the image request limit without capping', () => {
    const prompt = propDesignPrompt(propSpec({ ...SETTINGS, heightAllowance: 0, shadow: true }), 'side')
    expect(prompt).toContain('SHADOW:')
    expect(prompt).not.toContain('extra height allowance')
    expect(imageRequestTooLarge({ cols: 384, rows: 256 })).toBe(false)
    expect(imageRequestTooLarge({ cols: 385, rows: 256 })).toBe(true)
    expect(propCanvas({ footprint: [8, 8], tileSize: 64, heightAllowance: 8, shadow: false })).toEqual([512, 1024])
    expect(PROP_STEPS.find((s) => s.id === '05-prop')).toMatchObject({
      fixLabel: '이 위치와 영역으로 다시 요청', unsentMessage: '옮긴 위치와 영역을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요.'
    })
  })

  it('shows final review, pending partial fixes and completion, and routes picture failures to 04', () => {
    const status = reviewStatus()
    const empty = emptyDecisions(CHAR)
    expect(makerStages(mergeJob(null, null, empty, NOW, 'prop'), NOW).map((s) => s.label)).toEqual(['디자인', '픽셀 그림', '마무리', '완성'])
    const job = mergeJob(manifest(), status, empty, NOW)
    expect(job.kind).toBe('prop')
    expect(currentStage(makerStages(job, NOW))).toMatchObject({ id: 'finish', state: 'review' })
    const fixes = parseDecisions({ ...empty, decisions: [{ id: 'd1', kind: 'fix', step: '05-prop', reason: null, choice: null, at: NOW, edits: { anchor: [7, 48] } }] })
    if (!fixes.ok) throw new Error('prop fix')
    expect(currentStage(makerStages(mergeJob(manifest(), status, fixes.value, NOW), NOW)).state).toBe('agent_turn')
    status.steps['05-prop'].state = 'done'
    expect(currentStage(makerStages(mergeJob(manifest(), status, empty, NOW), NOW))).toMatchObject({ id: 'complete', state: 'done' })
    status.steps['05-prop'] = { ...status.steps['05-prop'], state: 'failed', checks: [{ id: 'palette', ok: false, detail: '팔레트 밖 색' }] }
    expect(failureRedoStep(currentStage(makerStages(mergeJob(manifest(), status, empty, NOW), NOW)).step)).toBe('04-touch')
  })
})

describe('prop file use cases', () => {
  let game = ''
  let store: MakeStore
  const dir = () => join(game, 'art/make', CHAR)
  beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-props-')); store = createMakeStore(game) })
  afterEach(() => rmSync(game, { recursive: true, force: true }))
  function sent(): void { store.writeSpec(CHAR, propSpec()); expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true }) }
  function reviewed(): void {
    sent()
    writeFileSync(join(dir(), 'status.json'), JSON.stringify({ ...reviewStatus(), manifestSha256: createHash('sha256').update(readFileSync(join(dir(), 'requests/manifest.json'))).digest('hex') }))
  }

  it('keeps old game settings valid, defaults to 16 and saves tile size beside the view', () => {
    expect(getGameMake(store).tileSize ?? DEFAULT_TILE_SIZE).toBe(16)
    expect(parseGameMake({ version: 1, view: 'side' }).ok).toBe(true)
    expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
    expect(getGameMake(store)).toEqual({ version: 1, view: 'quarter', tileSize: 24 })
    expect(saveGameMake(store, 'top-down')).toEqual({ ok: true })
    expect(getGameMake(store).tileSize).toBe(24)
    for (const tile of [0, 7, 65, 16.5, NaN]) expect(saveGameMake(store, 'side', tile).ok).toBe(false)
    expect(getGameMake(store).view).toBe('top-down')
  })

  it('creates, resizes and saves a reference PNG with the shared geometry, without skeletons', () => {
    expect(createAsset(store, CHAR, { kind: 'prop', prop: SETTINGS }, NOW)).toEqual({ ok: true })
    expect(saveSetup(store, CHAR, { kind: 'prop', prop: { ...SETTINGS, footprint: [2, 1] } })).toEqual({ ok: true })
    const spec = store.readSpec(CHAR)!
    expect(saveCriteria(store, CHAR, propSpec({ ...SETTINGS, footprint: [2, 1] }).criteria)).toEqual({ ok: true })
    expect(saveGameMake(store, 'quarter', 32)).toEqual({ ok: true })
    expect(previewRequests(store, CHAR)?.requests.steps[0].markdown).toContain('VIEW: side view')
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(readdirSync(dir()).sort()).toEqual(['decisions.json', 'prop-ref.png', 'requests', 'spec.json'])
    expect(readdirSync(join(dir(), 'requests')).sort()).toEqual([...PROP_STEPS.map((s) => `${s.id}.md`), 'manifest.json'].sort())
    expect(getMake(store, CHAR, NOW)?.skeleton).toBeNull()
    expect(existsSync(join(dir(), 'status.json'))).toBe(false)
    if (spec.kind !== 'prop') throw new Error('prop spec')
    expect(store.readSpec(CHAR)).toMatchObject({ prop: { tileSize: 16, view: 'side' }, criteria: { grid: { cols: 32, rows: 48 } } })
    expect(store.readManifest(CHAR)?.view).toBe('side')
    const image = PNG.sync.read(readFileSync(join(dir(), 'prop-ref.png')))
    const n = magnification(spec.criteria.grid)
    expect([image.width, image.height]).toEqual([32 * n, 48 * n])
    for (const { x, y, tone } of propReference(spec.prop, 'quarter').pixels) {
      const offset = ((y * n) * image.width + x * n) * 4
      expect(`#${image.data.subarray(offset, offset + 3).toString('hex')}`).toBe(REF_COLORS[tone])
    }
  })

  it('snapshots quarter geometry at creation and keeps it when the game view changes', () => {
    expect(saveGameMake(store, 'quarter', 24)).toEqual({ ok: true })
    const settings: PropSettings = { ...SETTINGS, footprint: [2, 1], tileSize: 24, heightAllowance: 1 }
    expect(createAsset(store, CHAR, { kind: 'prop', prop: settings }, NOW)).toEqual({ ok: true })
    const spec = store.readSpec(CHAR)!
    expect(spec).toMatchObject({ prop: { view: 'quarter' }, criteria: { grid: { cols: 36, rows: 42 } } })
    expect(saveCriteria(store, CHAR, propSpec({ ...settings, view: 'quarter' }).criteria)).toEqual({ ok: true })
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(saveGameMake(store, 'side', 32)).toEqual({ ok: true })
    expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
    expect(previewRequests(store, CHAR)?.requests.steps[0].markdown).toContain('VIEW: isometric 2:1')
    expect(store.readManifest(CHAR)?.view).toBe('quarter')
  })

  it('writes the shared Python contract fixture through sendToAgent', () => {
    sent()
    for (const file of ['spec.json', 'decisions.json', 'prop-ref.png', 'requests/manifest.json', ...PROP_STEPS.map((s) => `requests/${s.id}.md`)]) {
      expect(readFileSync(join(dir(), file)), file).toEqual(readFileSync(join(FIXTURE, file)))
    }
    expect(readdirSync(dir()).sort()).toEqual(readdirSync(FIXTURE).sort())
  })

  it('locks the saved tile snapshot, refreshes camera changes before start and locks setup after start', () => {
    sent()
    expect(saveGameMake(store, 'side', 32)).toEqual({ ok: true })
    expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
    expect(store.readSpec(CHAR)).toMatchObject({ prop: { tileSize: 16 } })
    expect(saveGameMake(store, 'quarter')).toEqual({ ok: true })
    expect(getMake(store, CHAR, NOW)?.stale).toBe(true)
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(store.readManifest(CHAR)?.view).toBe('quarter')
    reviewed()
    expect(saveSetup(store, CHAR, { kind: 'prop', prop: SETTINGS }).ok).toBe(false)
    expect(saveCriteria(store, CHAR, propSpec().criteria).ok).toBe(false)
    expect(saveGameMake(store, 'side')).toEqual({ ok: true })
    expect(getMake(store, CHAR, NOW)?.stale).toBe(false)
  })

  it('appends anchor-only and box-only fixes, blocks pending confirmation and keeps agent files unchanged', () => {
    reviewed()
    const before = readFileSync(join(dir(), 'status.json'))
    expect(requestFix(store, CHAR, '05-prop', { anchor: [7, 48] }, '', NOW)).toEqual({ ok: true })
    expect(store.readDecisions(CHAR).decisions).toMatchObject([{ step: '05-prop', kind: 'fix', edits: { anchor: [7, 48] } }])
    expect(confirmGate(store, CHAR, '05-prop', NOW).ok).toBe(false)
    expect(readFileSync(join(dir(), 'status.json'))).toEqual(before)
    store.writeDecisions(CHAR, emptyDecisions(CHAR))
    expect(requestFix(store, CHAR, '05-prop', { collision: { x: 4, y: 40, width: 8, height: 8 } }, '', NOW)).toEqual({ ok: true })
  })

  it('starts one finishing retry from a completed prop for a light-only change', () => {
    reviewed()
    const file = join(dir(), 'status.json')
    const status = JSON.parse(readFileSync(file, 'utf8')) as StatusFile
    status.steps['05-prop'].state = 'done'
    writeFileSync(file, JSON.stringify(status))
    const glow = { color: 'white', range: 'small' } as const
    expect(requestFix(store, CHAR, '05-prop', { anchor: [7, 48] }, '', NOW).ok).toBe(false)
    expect(requestFix(store, CHAR, '05-prop', { glow, anchor: [7, 48] }, '', NOW).ok).toBe(false)
    expect(requestFix(store, CHAR, '05-prop', { glow }, '', NOW)).toEqual({ ok: true })
    expect(store.readDecisions(CHAR).decisions).toMatchObject([{ step: '05-prop', kind: 'fix', edits: { glow } }])
    expect(requestFix(store, CHAR, '05-prop', { glow: null }, '', NOW).ok).toBe(false)
  })

  it('saves and validates the exact light radius in a finishing retry that changes only the color', () => {
    reviewed()
    const file = join(dir(), 'status.json')
    const status = JSON.parse(readFileSync(file, 'utf8')) as StatusFile
    status.steps['05-prop'].state = 'done'
    writeFileSync(file, JSON.stringify(status))
    writeFileSync(join(dir(), 'prop.json'), JSON.stringify({ light: { color: '#ffffff', radius: 75, at: [1, 2] } }))
    const light = finishedPropSettings(SETTINGS, store.readJson(CHAR, 'prop.json')).light!
    expect(requestFix(store, CHAR, '05-prop', { glow: { ...light, color: 'warm' } }, '', NOW)).toEqual({ ok: true })
    const decisions = store.readDecisions(CHAR).decisions
    expect(decisions).toMatchObject([
      { step: '05-prop', kind: 'fix', edits: { glow: { color: 'warm', range: 75 } } }
    ])
    const png = `${CHAR}.png`
    writeFileSync(join(dir(), png), PNG.sync.write(new PNG({ width: 16, height: 48 })))
    writeFileSync(join(dir(), `${CHAR}.aseprite`), emptyAseprite())
    mkdirSync(join(dir(), '05-prop'))
    writeFileSync(join(dir(), '05-prop/placement.json'), JSON.stringify({
      glow: { color: 'warm', range: 75 }, source: { glow: 'app' }
    }))
    status.steps['05-prop'].handled = [decisions[0].id]
    status.steps['05-prop'].outputs = [png, 'prop.json'].map(file => ({ file, label: file }))
    writeFileSync(file, JSON.stringify(status))
    const writeOutput = (radius: number) => writeFileSync(join(dir(), 'prop.json'), JSON.stringify({
      ...defaultPropPlacement(SETTINGS), light: { color: '#ffc773', radius, at: [1, 2] }
    }))
    const preview = () => planStaticRegistration(game, getMake(store, CHAR, NOW)!, `art/props/${CHAR}`).preview
    writeOutput(96)
    expect(preview()).toMatchObject({ state: 'blocked', reason: expect.stringContaining('제작에서 정한 반경은 75입니다.') })
    writeOutput(75)
    expect(preview().state).toBe('new')
  })

  it('rejects bounds, mixed-kind and empty fixes before saving, and confirms an unchanged prop', () => {
    reviewed()
    const fixes: FixEdits[] = [{ anchor: [17, 48] }, { anchor: [1.5, 2] }, { grip: [1, 2] }, {}, { collision: { x: 0, y: 31, width: 16, height: 16 } }]
    for (const fix of fixes) {
      expect(requestFix(store, CHAR, '05-prop', fix, '', NOW).ok).toBe(false)
    }
    expect(store.readDecisions(CHAR).decisions).toEqual([])
    expect(confirmGate(store, CHAR, '05-prop', NOW)).toEqual({ ok: true })
  })
})

it('restores each finished light choice and validates position fixes the same way in both languages', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-prop-light-'))
  const custom = { color: '#FFFFFF', radius: 75, at: [1, 2] }
  const cases = [
    { output: { light: custom }, light: { color: 'white', range: 75 } },
    { output: { light: { ...custom, color: '#123456', radius: 64 } }, light: { color: 'white', range: 'small' }, request: { color: 'white', range: 'large' } },
    { output: { light: { color: '#ffffff', radius: 64 } }, light: undefined },
    { output: { light: { ...custom, at: [true, 2] } }, light: undefined },
    { output: { light: { ...custom, at: [1.5, 2] } }, light: undefined },
    { output: { light: { ...custom, radius: true } }, light: undefined },
    { output: {}, light: undefined }
  ] as const
  try {
    for (const { output, light, ...extra } of cases) {
      const request = 'request' in extra ? { ...SETTINGS, light: extra.request } : SETTINGS
      const edits = { light: [5, 5] as [number, number] }
      const original = JSON.stringify(output)
      const file = join(root, 'prop.json')
      writeFileSync(file, original)
      const restored = finishedPropSettings(request, output)
      const python = spawnSync('python3', ['-c', `
import json, sys
from prop_geometry import finished_settings, valid_fix
restored = finished_settings(sys.argv[1], json.loads(sys.argv[2]))
print(json.dumps([restored, valid_fix(restored, json.loads(sys.argv[3]))]))
`, root, JSON.stringify(request), JSON.stringify(edits)], { cwd: join(__dirname, '../../../tools/make'), encoding: 'utf8' })
      expect(python.status, python.stderr).toBe(0)
      expect(JSON.parse(python.stdout)).toEqual([restored, propFixProblem(restored, edits) === null])
      expect(restored.light).toEqual(light)
      expect(propFixProblem(restored, edits) === null).toBe(light !== undefined)
      expect(readFileSync(file, 'utf8')).toBe(original)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('reads old preset decisions and exports the saved radius when only the light color changes', () => {
  const edits = [{ glow: { color: 'white', range: 'small' } }, { glow: { color: 'warm', range: 75 } }]
  const decisions = { version: 1, char: CHAR, decisions: edits.map((edit, i) => ({
    id: `d${i + 1}`, step: '05-prop', kind: 'fix', edits: edit, at: NOW, reason: null, choice: null
  })) }
  const oldDecisions = { ...decisions, decisions: decisions.decisions.slice(0, 1) }
  expect(parseDecisions(oldDecisions)).toEqual({ ok: true, value: oldDecisions })
  expect(parseDecisions(decisions)).toEqual({ ok: true, value: decisions })
  expect(isPropSettings({ ...SETTINGS, light: edits[1].glow })).toBe(false)
  for (const range of [0, -1, Infinity, NaN, true, '75']) expect(isPropFix({ glow: { color: 'warm', range } })).toBe(false)
  const python = spawnSync('python3', ['-c', `
import json, sys
from prop_geometry import prop_light, valid_fix
prop, decisions = json.load(sys.stdin)
print(json.dumps([prop_light(d['edits']['glow'], [1, 2]) for d in decisions['decisions'] if valid_fix(prop, d['edits'])]))
`], { input: JSON.stringify([SETTINGS, decisions]), cwd: join(__dirname, '../../../tools/make'), encoding: 'utf8' })
  expect(python.status, python.stderr).toBe(0)
  expect(JSON.parse(python.stdout)).toEqual([
    { color: '#ffffff', radius: 64, at: [1, 2] },
    { color: '#ffc773', radius: 75, at: [1, 2] }
  ])
})

it('accepts the same custom radius in both languages up to the largest safe JSON integer', () => {
  const cases = [
    ['75.5', true],
    ['9007199254740991', true],
    ['9007199254740992', false],
    ['9007199254740993', false],
    ['1' + '0'.repeat(309), false],
    ['0', false],
    ['-1', false],
    ['true', false],
    ['null', false]
  ] as const
  const input = `[${cases.map(([radius]) => radius).join(',')}]`
  const radii = JSON.parse(input) as unknown[]
  const python = spawnSync('python3', ['-c', `
import json, sys
from prop_geometry import valid_light, valid_light_settings
print(json.dumps([
    [valid_light({'color': '#ffffff', 'radius': r, 'at': [1, 2]}),
     valid_light_settings({'color': 'white', 'range': r}, allow_custom_range=True)]
    for r in json.load(sys.stdin)
]))
`], { input, cwd: join(__dirname, '../../../tools/make'), encoding: 'utf8' })
  expect(python.status, python.stderr).toBe(0)
  expect(JSON.parse(python.stdout)).toEqual(cases.map(([, valid]) => [valid, valid]))
  for (const [i, [raw, valid]] of cases.entries()) {
    expect(isPropLight({ color: '#ffffff', radius: radii[i], at: [1, 2] }), raw).toBe(valid)
    expect(isPropFix({ glow: { color: 'white', range: radii[i] } }), raw).toBe(valid)
  }
})
