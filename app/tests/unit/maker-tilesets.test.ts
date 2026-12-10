import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyDecisions, parseSpec, type StatusFile, type StepRecord, type TilesetSpecFile } from '../../src/shared/maker/files'
import { confirmGate, mergeJob, STALL_MS } from '../../src/shared/maker/job'
import type { CameraView } from '../../src/shared/maker/kinds'
import { buildManifest, type RequestSet } from '../../src/shared/maker/mapRequests'
import { requestSteps } from '../../src/shared/maker/steps'
import type { SpecFile } from '../../src/shared/maker/files'
import { newSpec, replaceTileset, sendProblems, setCriteria } from '../../src/shared/maker/spec'
import { currentStage, failureRedoStep, makerStages, stageTask } from '../../src/shared/maker/stages'
import { TILESET_STEPS } from '../../src/shared/maker/steps'
import { diamondPixel, islandSize, isTilesetFix, isTilesetSettings, maskAt, normalizeBlob, readTilesetOutput, tileDimensions, tileEntries, tilePosition, tilesetCanvas, tilesetConnectionLabel, tilesetMasks, tilesetReference, tilesetScale, tilesetSizeProblem, type TilesetOutput, type TilesetSettings } from '../../src/shared/maker/tileset'

/** The request set an old draft was sent with (requests are no longer built for this kind; the steps are what matter). */
const oldRequests = (spec: SpecFile): RequestSet => ({ char: spec.char, steps: requestSteps(spec).map((s) => ({ step: s.id, title: s.label, file: s.file, outDir: s.outDir, gate: s.gate !== null, markdown: '' })) })

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'grass_dirt'
const SETTINGS: TilesetSettings = { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: 'soft green grass' }, lower: { source: 'words', description: 'warm brown dirt' } }
function spec(settings = SETTINGS): TilesetSpecFile {
  const result = newSpec(CHAR, { kind: 'tileset', tileset: settings }, NOW, [])
  if (!result.ok) throw new Error('tileset spec')
  return { ...result.value, criteria: { ...result.value.criteria, description: 'Grass on dirt', palette: { file: null, colors: ['#101010', '#808080'] }, artStyle: null } }
}
const manifest = (settings = SETTINGS) => buildManifest(oldRequests(spec(settings)), NOW, 'a'.repeat(64), settings.view)
function reviewed(): StatusFile {
  return { version: 1, char: CHAR, updatedAt: NOW, manifestSha256: 'b'.repeat(64), steps: Object.fromEntries(TILESET_STEPS.map((s): [string, StepRecord] => [s.id, {
    state: s.id === '05-tileset' ? 'needs_review' : 'done', attempt: 1, startedAt: NOW, endedAt: NOW,
    handled: [], candidates: [], outputs: [], checks: [], message: null
  }])) }
}
const output = (settings = SETTINGS): TilesetOutput => ({ version: 1, layout: settings.layout, view: settings.view, tileSize: settings.tileSize, tileWidth: tileDimensions(settings)[0], tileHeight: tileDimensions(settings)[1], columns: 8, tiles: tileEntries(settings), pairs: 128, mismatches: [] })

describe('tileset masks, atlas order and reference island', () => {
  it('uses all four corner masks and exactly 47 gated neighbour masks in numeric order', () => {
    expect(tilesetMasks(16)).toEqual(Array.from({ length: 16 }, (_, i) => i))
    const all = [...new Set(Array.from({ length: 256 }, (_, i) => normalizeBlob(i)))].sort((a, b) => a - b)
    expect(all).toHaveLength(47)
    expect(tilesetMasks(47)).toEqual(all)
    expect(normalizeBlob(2 | 8 | 32 | 128)).toBe(0)
    expect(normalizeBlob(1 | 2 | 4)).toBe(7)
    expect(normalizeBlob(255)).toBe(255)
    expect(maskAt(16, 0, 0, ['10', '01'])).toBe(5)
    expect(tilesetConnectionLabel(16, 5)).toBe('왼쪽 위, 오른쪽 아래 귀퉁이가 땅')
    expect(tilesetConnectionLabel(47, 5)).toBe('위, 오른쪽에 땅')
    expect(tilesetConnectionLabel(47, 0)).toBe('이웃에 땅 없음')
    expect(tilesetConnectionLabel(47, null)).toBe('아래 재질(빈 곳)')
    expect(maskAt(47, 1, 1, ['010', '111', '010'])).toBe(85)
    expect(maskAt(47, 0, 0, ['010', '111', '010'])).toBeNull()
  })

  it('describes quarter-view corners and neighbours in screen directions', () => {
    expect(tilesetConnectionLabel(16, 5, 'quarter')).toBe('위, 아래 귀퉁이가 땅')
    expect(tilesetConnectionLabel(16, 10, 'quarter')).toBe('오른쪽, 왼쪽 귀퉁이가 땅')
    expect(tilesetConnectionLabel(47, 255, 'quarter')).toBe('오른쪽 위, 오른쪽, 오른쪽 아래, 아래, 왼쪽 아래, 왼쪽, 왼쪽 위, 위에 땅')
  })

  it.each([16, 47] as const)('covers every %i mask once in the atlas, with real source cells', (layout) => {
    const settings = { ...SETTINGS, layout }
    const entries = tileEntries(settings)
    expect(entries).toHaveLength(layout)
    expect(new Set(entries.map((e) => e.source.join())).size).toBe(layout)
    entries.forEach((e, i) => {
      expect(e).toMatchObject({ index: i, atlas: [i % 8, Math.floor(i / 8)] })
      expect(maskAt(layout, ...e.source)).toBe(e.bitmask)
    })
  })

  it.each<[16 | 47, CameraView, number]>([[16, 'side', 8], [47, 'top-down', 16], [16, 'quarter', 16], [47, 'quarter', 32]])('shares %i/%s/%ipx geometry and mask lookup with Python', (layout, view, tileSize) => {
    const settings = { ...SETTINGS, layout, view, tileSize }
    const python = spawnSync('python3', ['-c', 'import json,sys,tileset_geometry as t; s=json.load(sys.stdin); print(json.dumps([t.canvas(s), t.tile_size(s), t.entries(s), [t.position(s,x,y) for x,y in [(0,0),(3,4),(12,12)]]]))'], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(settings), encoding: 'utf8' })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toEqual([tilesetCanvas(settings), tileDimensions(settings), tileEntries(settings), [[0, 0], [3, 4], [12, 12]].map(([x, y]) => tilePosition(settings, x, y))])
    const ref = tilesetReference(settings)
    expect([ref.width, ref.height]).toEqual(tilesetCanvas(settings))
    expect(new Set(ref.pixels.map((p) => `${p.x},${p.y}`)).size).toBe(ref.pixels.length)
    expect(ref.pixels.every((p) => p.x >= 0 && p.y >= 0 && p.x < ref.width && p.y < ref.height)).toBe(true)
    expect(new Set(ref.pixels.map((p) => p.tone))).toEqual(new Set(['weapon', 'flesh_near', 'bone_near']))
    if (view !== 'quarter') expect(ref.pixels).toHaveLength(ref.width * ref.height)
    else expect(ref.pixels.length).toBeLessThan(ref.width * ref.height)
    expect(tilesetScale(settings)).toBeGreaterThanOrEqual(1)
  })

  it('clips diamond corners and keeps the derived grid and game snapshot', () => {
    expect(diamondPixel(0, 0, 16, 8)).toBe(false)
    expect(diamondPixel(7, 3, 16, 8)).toBe(true)
    const s = spec({ ...SETTINGS, view: 'quarter' })
    expect(islandSize(16)).toEqual([13, 13])
    expect(parseSpec(s)).toEqual({ ok: true, value: s })
    expect(s).not.toHaveProperty('skeleton')
    expect(replaceTileset(s, { ...SETTINGS, tileSize: 32, layout: 47 })).toMatchObject({ ok: true, value: { tileset: { tileSize: 16, view: 'quarter', layout: 47, variantPatch: true }, criteria: { grid: { cols: 304, rows: 112 } } } })
    expect(setCriteria(s, { ...s.criteria, grid: { cols: 16, rows: 16 } }).ok).toBe(false)
    expect(setCriteria(s, { ...s.criteria, outline: 'darkest' }).ok).toBe(false)
  })

  it('shows inner corners separately from a filled tile in the reference picture', () => {
    const settings = { ...SETTINGS, layout: 47 as const, view: 'top-down' as const }
    const ref = tilesetReference(settings)
    const tone = (bitmask: number) => {
      const entry = tileEntries(settings).find((tile) => tile.bitmask === bitmask)!
      const [x, y] = tilePosition(settings, ...entry.source)
      return ref.pixels.find((p) => p.x === x + 2 && p.y === y + 2)?.tone
    }
    expect(tone(85)).toBe('flesh_near')
    expect(tone(255)).toBe('weapon')
  })

  it.each<unknown>([null, {}, { ...SETTINGS, layout: 15 }, { ...SETTINGS, layout: true }, { ...SETTINGS, tileSize: 7 }, { ...SETTINGS, view: null }, { ...SETTINGS, upper: { source: 'asset', name: '../bad' } }, { ...SETTINGS, lower: { source: 'words', description: 'x'.repeat(201) } }])('rejects invalid settings in both languages: %j', (settings) => {
    expect(isTilesetSettings(settings)).toBe(false)
    expect(parseSpec({ ...spec(), tileset: settings }).ok).toBe(false)
    const python = spawnSync('python3', ['-c', 'import json,sys,tileset_geometry as t; print(json.dumps(t.valid_settings(json.load(sys.stdin))))'], { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(settings), encoding: 'utf8' })
    expect(python.status, python.stderr).toBe(0)
    expect(JSON.parse(python.stdout)).toBe(false)
  })

  it.each([16, 47] as const)('reads old odd-quarter layout %i files but refuses new requests and setup changes', (layout) => {
    const settings: TilesetSettings = { ...SETTINGS, layout, view: 'quarter', tileSize: 15 }
    const old = { ...spec(), tileset: settings }
    expect(isTilesetSettings(settings)).toBe(false)
    expect(isTilesetSettings({ ...settings, view: 'side' })).toBe(true)
    expect(isTilesetSettings({ ...settings, tileSize: 16 })).toBe(true)
    expect(parseSpec(old)).toEqual({ ok: true, value: old })
    expect(sendProblems(old)).toContainEqual({ field: 'tileset', message: tilesetSizeProblem(settings) })
    expect(newSpec(CHAR, { kind: 'tileset', tileset: settings }, NOW, []).ok).toBe(false)
    expect(replaceTileset(old, SETTINGS).ok).toBe(false)
  })

  it('reads exact masks, atlas positions, source positions and finite mismatch records', () => {
    expect(readTilesetOutput(output(), SETTINGS)).toEqual(output())
    for (const value of [{ ...output(), tiles: output().tiles.slice().reverse() }, { ...output(), tileHeight: 8 }, { ...output(), pairs: NaN }, { ...output(), mismatches: [{ a: 16, b: 0, direction: 'right', pixels: 1 }] }, { ...output(), mismatches: [{ a: 0, b: 0, direction: 'diagonal', pixels: 1 }] }]) expect(readTilesetOutput(value, SETTINGS)).toBeNull()
    expect(isTilesetFix({ tiles: [0, 46] })).toBe(true)
    expect(isTilesetFix({ tiles: [-1, 46] })).toBe(true)
    for (const fix of [{ tiles: [] }, { tiles: [0, 0] }, { tiles: [-2] }, { tiles: [47] }, { tiles: [true] }, { tiles: [0], edges: [] }]) expect(isTilesetFix(fix)).toBe(false)
    expect(readTilesetOutput({ ...output(), harmonized: { changedPixels: 24 } }, SETTINGS)?.harmonized?.changedPixels).toBe(24)
    expect(readTilesetOutput({ ...output(), harmonized: { changedPixels: -1 } }, SETTINGS)).toBeNull()
  })
})

describe('tileset requests, stages and gates', () => {

  it.each(['confirmedPicture', 'fits', 'palette', 'alpha', 'masks', 'aseprite'])('requires %s to pass, even with a reason', (id) => {
    const status = reviewed()
    status.steps['05-tileset'].checks = [{ id, ok: false, detail: '검사 실패' }]
    expect(confirmGate(mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, 'tileset'), '05-tileset', NOW, '직접 확인했습니다.').ok).toBe(false)
  })

  it('allows a short typed reason only when neighbours is the sole failed check', () => {
    const status = reviewed()
    status.steps['05-tileset'].checks = [{ id: 'neighbours', ok: false, detail: '경계 실패' }, { id: 'masks', ok: true, detail: '연결 맞음' }]
    const job = () => mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, 'tileset')
    expect(job().steps.at(-1)?.canConfirm).toBe(true)
    for (const reason of ['', '  ']) expect(confirmGate(job(), '05-tileset', NOW, reason).ok).toBe(false)
    for (const reason of ['직접 확인했습니다', '가'.repeat(2000)]) expect(confirmGate(job(), '05-tileset', NOW, reason).ok).toBe(true)
    status.steps['05-tileset'].checks.push({ id: 'masks', ok: false, detail: '연결 실패' })
    expect(confirmGate(job(), '05-tileset', NOW, '직접 확인했습니다').ok).toBe(false)
  })

  it('shows finish review, saved fix, running, stalled, failed and complete tasks for tilesets', () => {
    const status = reviewed()
    const job = () => mergeJob(manifest(), status, emptyDecisions(CHAR), NOW, 'tileset')
    expect(makerStages(job(), NOW).map((s) => s.label)).toEqual(['디자인', '픽셀 그림', '마무리', '완성'])
    expect(stageTask(currentStage(makerStages(job(), NOW)))).toBe('마무리를 확인하고 확정하거나 다시 요청하세요')
    status.steps['05-tileset'].checks = [{ id: 'neighbours', ok: false, detail: '경계 실패' }]
    expect(stageTask(currentStage(makerStages(job(), NOW)))).toContain('이유를 적고 확정')
    status.steps['05-tileset'].checks = [{ id: 'aseprite', ok: false, detail: '실행 실패' }]
    expect(stageTask(currentStage(makerStages(job(), NOW)))).toContain('Aseprite가 설치돼 있는지 확인')
    expect(stageTask(currentStage(makerStages(job(), NOW)))).not.toContain('타일을')
    status.steps['05-tileset'].state = 'running'
    expect(currentStage(makerStages(job(), NOW)).state).toBe('running')
    expect(currentStage(makerStages(job(), new Date(Date.parse(NOW) + STALL_MS + 1).toISOString())).state).toBe('stale')
    status.steps['05-tileset'].state = 'failed'
    expect(failureRedoStep(job().steps.at(-1)!)).toBeNull()
    status.steps['05-tileset'].checks = [{ id: 'confirmedPicture', ok: false, detail: '견본 실패' }]
    expect(failureRedoStep(job().steps.at(-1)!)).toBe('04-touch')
    status.steps['05-tileset'].state = 'done'
    expect(currentStage(makerStages(job(), NOW))).toMatchObject({ id: 'complete', state: 'done' })
    Object.values(status.steps).forEach((s) => { s.state = 'pending' })
    status.steps['01-design'].state = 'needs_review'
    status.steps['01-design'].candidates = ['01-design/design-v1.png']
    expect(job().steps[0].canPick).toBe(true)
    expect(stageTask(currentStage(makerStages(job(), NOW)))).toBe('후보가 하나입니다. 확인하고 고르세요')
  })
})

it('counts Korean and emoji material descriptions by Unicode code point in both languages', () => {
  const cases = ['돌'.repeat(199) + '🌲', '돌'.repeat(200), '돌'.repeat(200) + '🌲']
    .map((description) => ({ ...SETTINGS, upper: { source: 'words', description } }))
  const python = spawnSync('python3', ['-c', 'import json, sys; from tileset_geometry import valid_settings; print(json.dumps([valid_settings(v) for v in json.load(sys.stdin)]))'],
    { cwd: join(__dirname, '../../../tools/map'), input: JSON.stringify(cases), encoding: 'utf8' })
  expect(python.status, python.stderr).toBe(0)
  expect(JSON.parse(python.stdout)).toEqual([true, true, false])
  expect(cases.map((settings) => isTilesetSettings(settings))).toEqual([true, true, false])
})
