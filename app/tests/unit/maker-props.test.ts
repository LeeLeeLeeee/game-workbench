import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { getGameMake, saveGameMake, type MakeStore } from '../../src/main/maker/usecases'
import { emptyDecisions, parseDecisions, parseGameMake, parseSpec, type PropSpecFile, type StatusFile, type StepRecord } from '../../src/shared/maker/files'
import { mergeJob } from '../../src/shared/maker/job'
import { ASSET_KINDS, DEFAULT_TILE_SIZE, type CameraView } from '../../src/shared/maker/kinds'
import { defaultPropPlacement, finishedPropSettings, isPropFix, isPropLight, isPropSettings, propCanvas, propDiamond, propFixProblem, propReference, type PropSettings } from '../../src/shared/maker/prop'
import { buildManifest, type RequestSet } from '../../src/shared/maker/mapRequests'
import { requestSteps } from '../../src/shared/maker/steps'
import type { SpecFile } from '../../src/shared/maker/files'
import { newSpec, replaceProp, sendProblems, setCriteria } from '../../src/shared/maker/spec'
import { currentStage, failureRedoStep, makerStages } from '../../src/shared/maker/stages'
import { PROP_STEPS } from '../../src/shared/maker/steps'

/** The request set an old draft was sent with (requests are no longer built for this kind; the steps are what matter). */
const oldRequests = (spec: SpecFile): RequestSet => ({ char: spec.char, steps: requestSteps(spec).map((s) => ({ step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null, markdown: '' })) })

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'oak_tree'
const SETTINGS: PropSettings = { footprint: [1, 1], tileSize: 16, heightAllowance: 2, shadow: false }

function propSpec(prop: PropSettings = SETTINGS): PropSpecFile {
  const result = newSpec(CHAR, { kind: 'prop', prop }, NOW, [])
  if (!result.ok) throw new Error('prop spec')
  return { ...result.value, criteria: { ...result.value.criteria, description: 'A small oak tree', mustKeep: [{ text: 'red leaves', color: '#a03030' }], palette: { file: null, colors: ['#101010', '#a03030'] }, artStyle: null } }
}
const manifest = () => buildManifest(oldRequests(propSpec()), NOW, 'a'.repeat(64), 'side')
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
    const python = spawnSync('python3', ['-c', `import json,prop_geometry; print(json.dumps(prop_geometry.default_placement(json.loads(${JSON.stringify(JSON.stringify(SETTINGS))}))))`], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), encoding: 'utf8' })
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
      cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(settings), encoding: 'utf8'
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
  beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-props-')); store = createMakeStore(game) })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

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
`, root, JSON.stringify(request), JSON.stringify(edits)], { cwd: join(__dirname, '../../../tools/map'), encoding: 'utf8' })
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
`], { input: JSON.stringify([SETTINGS, decisions]), cwd: join(__dirname, '../../../tools/map'), encoding: 'utf8' })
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
`], { input, cwd: join(__dirname, '../../../tools/map'), encoding: 'utf8' })
  expect(python.status, python.stderr).toBe(0)
  expect(JSON.parse(python.stdout)).toEqual(cases.map(([, valid]) => [valid, valid]))
  for (const [i, [raw, valid]] of cases.entries()) {
    expect(isPropLight({ color: '#ffffff', radius: radii[i], at: [1, 2] }), raw).toBe(valid)
    expect(isPropFix({ glow: { color: 'white', range: radii[i] } }), raw).toBe(valid)
  }
})
