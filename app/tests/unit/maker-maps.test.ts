import { legacyStaticSpec } from '../fixtures/maker'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, listMapAssets, pickCandidate, previewRequests, redoRoomDoodle, requestFix, requestRedo, saveCriteria, saveGameMake, saveSetup, sendToAgent, type MakeStore } from '../../src/main/maker/usecases'
import { readRoomDoodle, roomDoodlePreview, saveRoomDoodle } from '../../src/main/maker/roomDoodle'
import { makeEntries, makeTarget } from '../../src/main/maker/agentTarget'
import { registeredDirectory, registerMake } from '../../src/main/assets/transfer'
import { checkLabel, gateName, reviewEditKey, userMessage } from '../../src/renderer/assets/maker/helpers'
import { emptyDecisions, parseDecisions, parseSpec, type MapSpecFile, type StatusFile, type StepRecord } from '../../src/shared/maker/files'
import { appendDecision, confirmGate, mergeJob, STALL_MS } from '../../src/shared/maker/job'
import { isMapFix, isMapSettings, mapCanvas, mapCellAt, mapCellPosition, mapFixProblem, mapLine, mapSizeProblem, mapTerrainName, readMapOutput, type MapOutput, type MapSettings } from '../../src/shared/maker/map'
import { roomDoodleTerrains, type RoomDoodleDraft } from '../../src/shared/maker/roomDoodle'
import { compareRoomDoodle } from '../../src/shared/maker/roomDoodleComparison'
import { buildManifest, buildRequests, mapDesignPrompt } from '../../src/shared/maker/mapRequests'
import { newSpec, replaceMap, setCriteria } from '../../src/shared/maker/spec'
import { currentStage, failureRedoStep, makerStages, requestStepLabel, stageLabel, stageTask } from '../../src/shared/maker/stages'
import { MAP_STEPS } from '../../src/shared/maker/steps'
import { tileEntries, type TilesetSettings } from '../../src/shared/maker/tileset'

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'forest_map'
const SETTINGS: MapSettings = { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '마을을 잇는 숲길' }
const TILESET: TilesetSettings = { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: '푸른 풀' }, lower: { source: 'words', description: '갈색 흙' } }
function spec(settings = SETTINGS): MapSpecFile {
  const result = newSpec(CHAR, { kind: 'map', map: settings }, NOW)
  if (!result.ok) throw new Error('map fixture')
  return { ...result.value, criteria: { ...result.value.criteria, palette: { file: null, colors: ['#205020', '#805030'] } } }
}
function reviewed(): StatusFile {
  return { version: 1, char: CHAR, updatedAt: NOW, manifestSha256: 'a'.repeat(64), steps: Object.fromEntries(MAP_STEPS.map((s): [string, StepRecord] => [s.id, {
    state: s.id === '05-map' ? 'needs_review' : 'done', attempt: 1, startedAt: NOW, endedAt: NOW, handled: [], candidates: [], outputs: [], checks: [], message: null
  }])) }
}
const output = (s = SETTINGS): MapOutput => ({ version: 1, size: s.size, tileSize: s.tileSize, view: s.view,
  terrain: Array.from({ length: s.size[1] }, () => Array.from({ length: s.size[0] }, () => 'grass')), props: s.props.map((name) => ({ name, x: 1, y: 2 })),
  terrains: [{ id: 'grass', name: '풀', color: '#205020' }, { id: 'dirt', name: '흙', color: '#805030' }], missingTilesets: [], junctions: 0, preview: { size: mapCanvas(s), origin: [0, 0] }
})

describe('map settings, geometry and edits', () => {
  it('fills fast strokes with an inclusive line in either direction', () => {
    const line = [[0, 0], [1, 0], [2, 1], [3, 1], [4, 2], [5, 2]]
    expect(mapLine([0, 0], [5, 2])).toEqual(line)
    expect(mapLine([5, 2], [0, 0])).toEqual([...line].reverse())
    expect(mapLine([2, 3], [2, 3])).toEqual([[2, 3]])
    expect(mapLine([0, 1], [7, 1])).toEqual(Array.from({ length: 8 }, (_, x) => [x, 1]))
    expect(mapLine([2, 0], [0, 5])).toEqual([[2, 0], [2, 1], [1, 2], [1, 3], [0, 4], [0, 5]])
    expect(mapLine([1, 3], [1, 0])).toEqual([[1, 3], [1, 2], [1, 1], [1, 0]])
  })

  it('names palette terrains without exposing old bare hex names', () => {
    expect(mapTerrainName({ id: 'color:#205020', name: '#205020', color: '#205020' }, 1)).toBe('색 2')
    expect(mapTerrainName(output().terrains[0], 0)).toBe('풀')
    expect(checkLabel('fits', 'map')).toBe('크기')
  })

  it('accepts 8–128 cells, empty resources and a derived colour-map grid without a skeleton', () => {
    for (const size of [[8, 8], [128, 128]] as [number, number][]) expect(isMapSettings({ ...SETTINGS, size })).toBe(true)
    for (const change of [{ size: [7, 8] }, { size: [8, 129] }, { size: [8.5, 8] }, { tilesets: ['../bad'] }, { props: ['tree', 'tree'] }, { view: 'front' }]) expect(isMapSettings({ ...SETTINGS, ...change })).toBe(false)
    expect(parseSpec(spec()).ok).toBe(true)
    expect(spec()).not.toHaveProperty('skeleton')
    expect(spec().criteria).toMatchObject({ grid: { cols: 8, rows: 12 }, outline: 'none', equipment: [], description: SETTINGS.description })
    expect(setCriteria(spec(), { ...spec().criteria, grid: { cols: 16, rows: 16 } }).ok).toBe(false)
    expect(setCriteria(spec(), { ...spec().criteria, outline: 'darkest' }).ok).toBe(false)
  })

  it('keeps the setup description in sync with criteria edits and preserves it when resizing', () => {
    const s = spec()
    const result = setCriteria(s, { ...s.criteria, description: '  북쪽 연못과 중앙 광장  ' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.map.description).toBe('북쪽 연못과 중앙 광장')
    expect(result.value.criteria.description).toBe(result.value.map.description)
    const resized = replaceMap(result.value, { ...result.value.map, size: [16, 8] })
    expect(resized.ok).toBe(true)
    if (!resized.ok) return
    expect(resized.value.criteria.description).toBe('북쪽 연못과 중앙 광장')
    expect(setCriteria(s, { ...s.criteria, description: '가'.repeat(2000) }).ok).toBe(true)
    expect(setCriteria(s, { ...s.criteria, description: '가'.repeat(2001) }).ok).toBe(false)
  })

  it.each(['side', 'top-down', 'quarter'] as const)('round-trips cell centres in %s view', (view) => {
    const s = { ...SETTINGS, view, tileSize: 18 }
    const h = view === 'quarter' ? 9 : 18
    expect(mapCanvas(s)).toEqual(view === 'quarter' ? [180, 90] : [144, 216])
    for (let y = 0; y < s.size[1]; y++) for (let x = 0; x < s.size[0]; x++) {
      const [px, py] = mapCellPosition(s, x, y)
      expect(mapCellAt(s, px + 9, py + h / 2)).toEqual([x, y])
    }
    expect(mapCellAt(s, -1, -1)).toBeNull()
  })

  it('refuses odd quarter tile sizes with a game-setting remedy', () => {
    expect(isMapSettings({ ...SETTINGS, view: 'quarter', tileSize: 15 })).toBe(false)
    expect(mapSizeProblem({ view: 'quarter', tileSize: 15 })).toContain('게임 시점')
    expect(isMapSettings({ ...SETTINGS, view: 'side', tileSize: 15 })).toBe(true)
    expect(isMapSettings({ ...SETTINGS, view: 'quarter', tileSize: 16 })).toBe(true)
  })

  it('validates terrain identifiers, prop indices and bounds before saving a fix', () => {
    const s = { ...SETTINGS, props: ['tree'] }
    const layout = output(s)
    const fix = { terrain: [{ x: 0, y: 11, terrain: 'dirt' }], props: [{ index: 0, x: 7, y: 0 }] }
    expect(isMapFix(fix)).toBe(true)
    expect(mapFixProblem(s, layout, fix)).toBeNull()
    for (const bad of [{ terrain: [], props: [] }, { ...fix, extra: true }, { ...fix, terrain: [...fix.terrain, ...fix.terrain] }, { ...fix, props: [{ index: -1, x: 0, y: 0 }] }]) expect(isMapFix(bad)).toBe(false)
    for (const bad of [{ ...fix, terrain: [{ x: 8, y: 0, terrain: 'dirt' }] }, { ...fix, terrain: [{ x: 0, y: 0, terrain: 'unknown' }] }, { ...fix, props: [{ index: 1, x: 0, y: 0 }] }]) expect(mapFixProblem(s, layout, bad)).not.toBeNull()
    expect(readMapOutput(layout, s)).toEqual(layout)
    for (const bad of [{ ...layout, size: [8, 8] }, { ...layout, terrain: [['grass']] }, { ...layout, props: [{ name: 'unknown', x: 0, y: 0 }] }, { ...layout, preview: { size: [0, 0], origin: [0, 0] } }]) expect(readMapOutput(bad, s)).toBeNull()
  })
})

describe('map requests and stages', () => {
  it('gates the colour map and allows an older confirmed colour map to be edited again', () => {
    const manifest = buildManifest(buildRequests(spec()), NOW, 'a'.repeat(64), 'side')
    const colour = manifest.steps.find((step) => step.id === '02-pixel')!
    expect(colour.gate).toBe(true)
    const status = reviewed()
    const job = () => mergeJob(manifest, status, emptyDecisions(CHAR), NOW, 'map')
    status.steps['05-map'].state = 'pending'
    status.steps['02-pixel'].state = 'needs_review'
    expect(job().steps[1].canConfirm).toBe(true)
    expect(currentStage(makerStages(job(), NOW)).label).toBe('칸 색상표')
    status.steps['02-pixel'].checks = [{ id: 'palette', ok: false, detail: '팔레트 오류' }]
    expect(job().steps[1].canConfirm).toBe(false)
    status.steps['02-pixel'].checks = []
    status.steps['02-pixel'].state = 'done'
    status.steps['05-map'].state = 'done'
    colour.gate = false
    expect(job().steps[1].canConfirm).toBe(true)
    status.steps['05-map'].state = 'running'
    expect(job().steps[1].canConfirm).toBe(false)
  })

  it('keeps map names in failure messages and request labels', () => {
    expect(stageLabel('02-pixel', 'map')).toBe('칸 색상표')
    expect(requestStepLabel('02-pixel', 'map')).toBe('칸 색상표')
    expect(gateName('05-map', 'map')).toBe('배치 초안 확정')
    expect(userMessage('02-pixel 실패: 02 결과를 확인하세요', MAP_STEPS, 'map')).toBe('칸 색상표 실패: 칸 색상표 결과를 확인하세요')
  })

  it('retains unsent map and tileset edits across heartbeats, but resets for a different result', () => {
    const manifest = buildManifest(buildRequests(spec()), NOW, 'a'.repeat(64), 'side')
    const status = reviewed()
    const step = mergeJob(manifest, status, emptyDecisions(CHAR), NOW, 'map').steps[2]
    for (const id of ['05-map', '05-tileset'] as const) {
      const original = { ...step, id, outputs: [{ file: `${id}/preview.png`, label: '미리보기' }] }
      const key = reviewEditKey(original)
      expect(reviewEditKey({ ...original, message: '상태 갱신', checks: [{ id: 'inputs', ok: true, detail: '변경 없음' }], state: 'needs_review' })).toBe(key)
      const heartbeat = { ...status, updatedAt: '2026-11-05T12:01:00.000Z' }
      expect(reviewEditKey(mergeJob(manifest, heartbeat, emptyDecisions(CHAR), NOW, 'map').steps[2])).toBe(reviewEditKey(step))
      expect(reviewEditKey({ ...original, attempt: 2 })).not.toBe(key)
      expect(reviewEditKey({ ...original, endedAt: '2026-11-05T12:02:00.000Z' })).not.toBe(key)
      expect(reviewEditKey({ ...original, outputs: [{ file: 'new.png', label: '새 그림' }] })).not.toBe(key)
    }
  })

  it('uses the map failure route and gives a concrete task only for changed inputs', () => {
    const manifest = buildManifest(buildRequests(spec()), NOW, 'a'.repeat(64), 'side')
    const status = reviewed()
    const stage = () => currentStage(makerStages(mergeJob(manifest, status, emptyDecisions(CHAR), NOW, 'map'), NOW))
    status.steps['05-map'].checks = [{ id: 'inputs', ok: false, detail: '입력이 바뀜' }]
    expect(stageTask(stage())).toBe('고른 타일셋·소품이 제작 뒤 바뀌었습니다. 다시 요청하면 바뀐 에셋으로 다시 만듭니다.')
    status.steps['05-map'].checks = [{ id: 'terrain', ok: false, detail: '지형 오류' }]
    expect(stageTask(stage())).toBe('배치 초안을 확인하고 확정하거나 다시 요청하세요')
    status.steps['05-map'].state = 'pending'
    status.steps['02-pixel'].state = 'failed'
    expect(failureRedoStep(stage().step, 'map')).toBe('01-design')
    expect(stageTask(stage())).toBe('칸 색상표를 만들 수 없는 디자인입니다. 디자인을 다시 요청하세요')
    expect(MAP_STEPS[2].redoNote).toBe('칠한 칸과 옮긴 소품을 보존합니다. 에이전트가 적은 이유에 맞춰 소품이나 칸을 바꿉니다.')
  })

  it('uses three steps, describes chosen resources and promises only a Godot draft', () => {
    const s = spec({ ...SETTINGS, tilesets: ['grass_dirt'], props: ['tree'] })
    const assets = { tilesets: [{ name: 'grass_dirt', displayName: '숲길', image: '', settings: TILESET, description: '숲길 경계', upperName: '잔디', lowerName: '흙길', upperDescription: '푸른 잔디', lowerDescription: '따뜻한 흙길' }], props: [{ name: 'tree', displayName: '나무', image: '', description: '둥근 소나무', tileSize: 16, view: 'side' as const, footprint: [1, 1] as [number, number] }] }
    const prompt = mapDesignPrompt(s, 'side', assets)
    for (const text of ['8x12', '푸른 잔디', '따뜻한 흙길', '둥근 소나무', '#205020', 'draft layout for Godot']) expect(prompt).toContain(text)
    expect(prompt).not.toContain('skeleton')
    const requests = buildRequests(s, 'side', assets)
    expect(requests.steps.map((step) => step.step)).toEqual(['01-design', '02-pixel', '05-map'])
    expect(Object.keys(requests)).toEqual(['char', 'steps'])
    expect(requests.steps[1].markdown).toContain('타일 한 칸이 픽셀 하나')
    expect(requests.steps[2].markdown).toContain('--prop NAME X Y')
    expect(requests.steps[2].markdown).toContain('Godot에서 실제 배치')
  })

  it('shows map-specific review, agent, running, stalled, failed, waiting and complete tasks', () => {
    const manifest = buildManifest(buildRequests(spec()), NOW, 'a'.repeat(64), 'side')
    const status = reviewed()
    const job = () => mergeJob(manifest, status, emptyDecisions(CHAR), NOW, 'map')
    expect(makerStages(job(), NOW).map((s) => s.label)).toEqual(['방 콘셉트', '칸 색상표', '배치 초안', '완성'])
    expect(stageTask(currentStage(makerStages(job(), NOW)))).toBe('배치 초안을 확인하고 확정하거나 다시 요청하세요')
    expect(confirmGate(job(), '05-map', NOW).ok).toBe(true)
    status.steps['05-map'].checks = [{ id: 'layout', ok: false, detail: '범위 밖' }]
    expect(confirmGate(job(), '05-map', NOW, '확인했습니다').ok).toBe(false)
    status.steps['05-map'].state = 'failed'
    expect(stageTask(currentStage(makerStages(job(), NOW)))).toContain('‘배치 초안’ 단계를 마치지 못했습니다')
    status.steps['05-map'].state = 'running'
    expect(stageTask(currentStage(makerStages(job(), NOW)))).toContain('배치 초안을 만들고')
    expect(currentStage(makerStages(job(), new Date(Date.parse(NOW) + STALL_MS + 1).toISOString())).state).toBe('stale')
    status.steps['05-map'].state = 'done'
    expect(stageTask(currentStage(makerStages(job(), NOW)))).toContain('방 편집기에서 캐릭터, 출구, 소품을 놓습니다')
    expect(currentStage(makerStages(mergeJob(null, null, emptyDecisions(CHAR), NOW, 'map'), NOW)).state).toBe('waiting')
    expect(currentStage(makerStages(mergeJob(manifest, null, emptyDecisions(CHAR), NOW, 'map'), NOW)).state).toBe('before_run')
  })
})

describe('map resources and saved decisions', () => {
  let game: string
  let store: MakeStore
  const dir = (name = CHAR) => join(game, 'art/make', name)
  beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-maps-')); store = createMakeStore(game) })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

  const hash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
  const draft: RoomDoodleDraft = {
    size: SETTINGS.size, view: 'side', tileSize: 16, tilesets: [],
    terrains: roomDoodleTerrains([], [], spec().criteria.palette.colors),
    cells: [{ x: 0, y: 0, key: 'color:#205020' }, { x: 1, y: 0, key: 'structure:wall' }],
    meanings: { 'structure:wall': '성벽 안쪽' }
  }

  it.each([[9, 12], [8, 10]] as const)('saves a new sent drawing when the map becomes %i×%i', (width, height) => {
    const s = spec()
    store.writeSpec(CHAR, s)
    const edge = { x: 7, y: 11, key: 'structure:wall' }
    expect(saveRoomDoodle(store, CHAR, { ...draft, cells: [...draft.cells, edge] }, () => listMapAssets(store)).ok).toBe(true)
    const original = readFileSync(join(dir(), '.room-doodle/rev-1.json'))
    expect(saveSetup(store, CHAR, { kind: 'map', map: { ...s.map, size: [width, height] } }).ok).toBe(true)
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    const manifest = store.readManifest(CHAR)!
    const attachment = manifest.roomDoodle!
    const png = PNG.sync.read(readFileSync(join(dir(), attachment.layoutPath)))
    const scale = Math.floor(1024 / Math.max(width, height))
    expect([png.width, png.height]).toEqual([width * scale, height * scale])
    const revision = readRoomDoodle(store, CHAR, 'request')
    expect(revision).toMatchObject({ ok: true, value: {
      ref: { revision: 2, sha256: attachment.sha256 },
      doodle: { size: [width, height], cells: height === 12 ? [...draft.cells, edge] : draft.cells }
    } })
    expect(manifest.roomDoodleDraft).toEqual({ revision: 2, sha256: attachment.sha256 })
    expect(readFileSync(join(dir(), attachment.path))).toEqual(readFileSync(join(dir(), '.room-doodle/rev-2.json')))
    expect(readFileSync(join(dir(), '.room-doodle/rev-1.json'))).toEqual(original)
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    expect(store.readManifest(CHAR)?.roomDoodleDraft?.revision).toBe(2)
  })

  it('previews the actual layout reference and keeps showing the sent revision after editing the draft', () => {
    store.writeSpec(CHAR, spec())
    expect(previewRequests(store, CHAR)?.roomDoodle).toBeUndefined()
    const save = (drawing: RoomDoodleDraft) => saveRoomDoodle(store, CHAR, drawing, () => listMapAssets(store))
    expect(save(draft)).toMatchObject({ ok: true, value: { revision: 1 } })
    const preview = previewRequests(store, CHAR)?.roomDoodle
    expect(preview?.attachment).toMatchObject({ revision: 1 })
    expect(existsSync(join(dir(), 'requests'))).toBe(false)

    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    const sent = store.readManifest(CHAR)!.roomDoodle!
    const layout = readFileSync(join(dir(), sent.layoutPath))
    expect(preview).toEqual({ attachment: sent, layoutImage: 'data:image/png;base64,' + layout.toString('base64') })

    const status = reviewed()
    status.manifestSha256 = hash(readFileSync(join(dir(), 'requests/manifest.json')))
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'needs_review' }
    status.steps['02-pixel'].state = 'pending'
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    expect(save({ ...draft, cells: [] })).toMatchObject({ ok: true, value: { revision: 2 } })
    expect(previewRequests(store, CHAR)?.roomDoodle).toEqual(preview)

    writeFileSync(join(dir(), sent.layoutPath), 'invalid layout')
    expect(previewRequests(store, CHAR)).toMatchObject({
      problems: [expect.objectContaining({ field: 'roomDoodle' })]
    })
    expect(previewRequests(store, CHAR)?.roomDoodle).toBeUndefined()
  })

  it('compares both draft revision and digest when publishing a redo', () => {
    store.writeSpec(CHAR, spec())
    expect(saveRoomDoodle(store, CHAR, draft, () => listMapAssets(store)).ok).toBe(true)
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    const manifestPath = join(dir(), 'requests/manifest.json')
    const manifest = store.readManifest(CHAR)!
    const previous = { ...manifest, roomDoodleDraft: { ...manifest.roomDoodleDraft!, revision: 2 } }
    writeFileSync(manifestPath, JSON.stringify(previous))
    const status = reviewed()
    status.manifestSha256 = hash(readFileSync(manifestPath))
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'needs_review', candidates: ['01-design/design-v1.png'] }
    status.steps['02-pixel'].state = 'pending'
    status.steps['05-map'].state = 'pending'
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    expect(redoRoomDoodle(store, CHAR, '01-design', '낙서 기준 확인', NOW)).toEqual({ ok: true })
    expect(store.readManifest(CHAR)?.roomDoodleDraft).toEqual(manifest.roomDoodleDraft)
    expect(store.readDecisions(CHAR).decisions.at(-1)?.roomDoodleManifestSha256).toBe(hash(readFileSync(manifestPath)))
  })

  it('freezes the sent drawing until an eligible redo, then locks the snapshot after the pick', () => {
    store.writeSpec(CHAR, spec())
    const save = (drawing: RoomDoodleDraft) => saveRoomDoodle(store, CHAR, drawing, () => listMapAssets(store))
    expect(save(draft)).toMatchObject({ ok: true, value: { revision: 1 } })
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    const first = store.readManifest(CHAR)!.roomDoodle!
    const firstLayout = readFileSync(join(dir(), first.layoutPath))
    const png = PNG.sync.read(firstLayout)
    expect([png.width, png.height]).toEqual([680, 1020])
    expect([...png.data.subarray(0, 4)]).toEqual([32, 80, 32, 255])
    expect([...png.data.subarray(85 * 4, 86 * 4)]).not.toEqual([32, 80, 32, 255])
    expect(hash(firstLayout)).toBe(first.layoutSha256)
    expect(readFileSync(join(dir(), 'requests/01-design.md'), 'utf8')).toContain('성벽 안쪽')
    expect(readFileSync(join(dir(), 'requests/05-map.md'), 'utf8')).toContain('프롭의 발판 전체가')

    const status = reviewed()
    status.manifestSha256 = hash(readFileSync(join(dir(), 'requests/manifest.json')))
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'needs_review', candidates: ['01-design/design-v1.png'] }
    status.steps['02-pixel'].state = 'pending'
    status.steps['05-map'].state = 'pending'
    const writeStatus = () => writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    writeStatus()
    expect(save({ ...draft, cells: [{ x: 0, y: 1, key: 'structure:entrance' }], meanings: {} })).toMatchObject({ ok: true, value: { revision: 2 } })
    expect(readRoomDoodle(store, CHAR, 'request')).toMatchObject({ ok: true, value: { ref: { revision: 1 } } })
    expect(redoRoomDoodle(store, CHAR, '01-design', '문을 아래로', NOW)).toEqual({ ok: true })
    const manifestBytes = readFileSync(join(dir(), 'requests/manifest.json'))
    const decision = store.readDecisions(CHAR).decisions.at(-1)!
    expect(decision).toMatchObject({ kind: 'redo', roomDoodleManifestSha256: hash(manifestBytes) })
    expect(readRoomDoodle(store, CHAR, 'request')).toMatchObject({ ok: true, value: { ref: { revision: 2 } } })
    expect(readFileSync(join(dir(), first.layoutPath))).toEqual(firstLayout)
    expect(save(draft).ok).toBe(false)
    status.manifestSha256 = hash(manifestBytes)
    status.steps['01-design'].handled = [decision.id]
    writeStatus()
    expect(pickCandidate(store, CHAR, '01-design', '01-design/design-v1.png', NOW)).toEqual({ ok: true })
    expect(save(draft).ok).toBe(false)
    expect(store.readManifest(CHAR)?.roomDoodle?.revision).toBe(2)
  })

  it('keeps the exact sent revision for comparison while excluding unavailable terrain from the AI reference', () => {
    const s = spec()
    store.writeSpec(CHAR, s)
    const missing = { x: 2, y: 0, key: 'color:#805030' }
    const saved = saveRoomDoodle(store, CHAR, {
      ...draft,
      cells: [...draft.cells, missing],
      meanings: { ...draft.meanings, [missing.key]: '빠진 흙길' }
    }, () => listMapAssets(store))
    if (!saved.ok || !saved.value) throw new Error('room doodle fixture')
    const raw = readFileSync(join(dir(), '.room-doodle/rev-1.json'))
    store.writeSpec(CHAR, { ...s, roomDoodle: saved.value,
      criteria: { ...s.criteria, palette: { file: null, colors: ['#205020', '#333333'] } }
    })

    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    const attachment = store.readManifest(CHAR)!.roomDoodle!
    expect(attachment.sha256).toBe(saved.value.sha256)
    expect(readFileSync(join(dir(), attachment.path))).toEqual(raw)
    const requested = readRoomDoodle(store, CHAR, 'request')
    if (!requested.ok || !requested.value) throw new Error('missing room doodle request')
    expect(requested.value).toMatchObject({ design: { cells: draft.cells } })
    expect(compareRoomDoodle(requested.value.doodle, {
      size: SETTINGS.size,
      terrain: [],
      terrains: [{ id: 'color:#205020' }]
    })).toMatchObject({ missing: 1, missingCells: [missing] })

    const png = PNG.sync.read(readFileSync(join(dir(), attachment.layoutPath)))
    const scale = png.width / SETTINGS.size[0]
    const pixel = (x: number) => png.data.subarray(x * scale * 4, x * scale * 4 + 4)
    expect(pixel(2)).toEqual(pixel(3))
    expect(pixel(0)).not.toEqual(pixel(3))
    const prompt = readFileSync(join(dir(), 'requests/01-design.md'), 'utf8')
    expect(prompt).toContain('성벽 안쪽')
    expect(prompt).not.toMatch(/#805030|빠진 흙길/)
  })

  it('keeps logical cells when switching to quarter view and sends a projected reference', () => {
    const hole = { x: 0, y: 1, key: 'structure:hole' }
    const cells = [...draft.cells, hole, { x: 7, y: 11, key: 'structure:entrance' }]
    const s = spec()
    store.writeSpec(CHAR, s)
    expect(saveRoomDoodle(store, CHAR, { ...draft, cells }, () => listMapAssets(store)).ok).toBe(true)
    const ref = store.readSpec(CHAR)
    const quarterMap: MapSettings = { ...s.map, view: 'quarter' }
    store.writeSpec(CHAR, { ...s, roomDoodle: ref?.kind === 'map' ? ref.roomDoodle : undefined, map: quarterMap })

    const preview = previewRequests(store, CHAR)?.roomDoodle
    expect(preview?.layoutImage).toMatch(/^data:image\/png;base64,/)
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    const sent = store.readManifest(CHAR)!.roomDoodle!
    const bytes = readFileSync(join(dir(), sent.layoutPath))
    expect(sent.layoutSha256).toBe(hash(bytes))
    expect(bytes.toString('base64')).toBe(preview?.layoutImage.split(',')[1])
    expect(readRoomDoodle(store, CHAR, 'request')).toMatchObject({
      ok: true, value: { doodle: { view: 'quarter', cells }, ref: { revision: 2 } }
    })

    const png = PNG.sync.read(bytes)
    const pixel = (x: number, y: number) => png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4)
    expect([png.width, png.height]).toEqual([160, 80])
    expect([pixel(0, 0)[3], pixel(159, 0)[3], pixel(0, 79)[3], pixel(159, 79)[3]]).toEqual([0, 0, 0, 0])
    expect([pixel(96, 0)[3], pixel(1, 48)[3], pixel(158, 31)[3], pixel(64, 79)[3]]).toEqual([255, 255, 255, 255])
    expect(pixel(96, 4)).toEqual(Buffer.from([32, 80, 32, 255]))
    expect(new Set([pixel(104, 8), pixel(88, 8), pixel(96, 12), pixel(64, 76)].map((rgba) => rgba.toString('hex'))).size).toBe(4)
    const prompt = readFileSync(join(dir(), 'requests/01-design.md'), 'utf8')
    expect(prompt).toMatch(/top tip is at .*60%.*right tip is at .*40%.*bottom tip is at .*40%.*left tip is at .*60%/)
    expect(prompt).toContain('Keep walls and decorations from obscuring the boundary of the diamond floor.')
    expect(prompt).toContain('Place tall rear walls on back cells inside the diamond floor')
    expect(prompt).toContain('Image 1, layout-ref.png')
    expect(readFileSync(join(dir(), 'requests/05-map.md'), 'utf8')).toContain(sent.path)
    expect(store.readManifest(CHAR)?.roomDoodleEditable).toBe(true)

    const status = reviewed()
    status.manifestSha256 = hash(readFileSync(join(dir(), 'requests/manifest.json')))
    status.steps['01-design'].state = 'needs_review'
    status.steps['02-pixel'].state = 'pending'
    status.steps['05-map'].state = 'pending'
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    expect(getMake(store, CHAR, NOW)?.roomDoodleEditable).toBe(true)
  })

  it('returns a quarter boundary only for the current candidate PNG', () => {
    store.writeSpec(CHAR, spec({ ...SETTINGS, view: 'quarter' }))
    expect(sendToAgent(store, CHAR, NOW)).toEqual({ ok: true })
    const first = '01-design/design-v1.png'
    const second = '01-design/design-v2.png'
    const status = reviewed()
    status.manifestSha256 = hash(readFileSync(join(dir(), 'requests/manifest.json')))
    status.steps['01-design'] = { ...status.steps['01-design'], state: 'needs_review', candidates: [first, second] }
    status.steps['02-pixel'].state = 'pending'
    status.steps['05-map'].state = 'pending'
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    mkdirSync(join(dir(), '01-design'))

    const png = new PNG({ width: 160, height: 80 })
    const bytes = PNG.sync.write(png)
    const preview = { version: 1, ok: true, height: null, targetHeight: null, block: null, fits: true, problems: [] }
    const mapBoundary = {
      box: [0, 0, 160, 80], method: 'front', size: SETTINGS.size,
      source: { file: first, sha256: hash(bytes) }
    }
    const report = { ...preview, mapBoundary }
    writeFileSync(join(dir(), first), bytes)
    writeFileSync(join(dir(), second), bytes)
    writeFileSync(join(dir(), '01-design/design-v1.preview.json'), JSON.stringify(report))
    writeFileSync(join(dir(), '01-design/design-v2.preview.json'), JSON.stringify(report))
    const previews = () => getMake(store, CHAR, NOW)?.previews

    expect(previews()).toEqual({ [first]: report, [second]: preview })
    png.data[0] = 255
    writeFileSync(join(dir(), first), PNG.sync.write(png))
    expect(previews()?.[first]).toEqual(preview)
    rmSync(join(dir(), first))
    expect(previews()?.[first]).toEqual(preview)
  })

  it.each([[8, 8, 8, 128], [22, 24, 16, 400], [64, 128, 128, 2048]] as const)(
    'renders a quarter reference with tile size %i and board %i×%i', (tileSize, w, h, width) => {
      const preview = roomDoodlePreview({ ...draft, view: 'quarter', size: [w, h], tileSize }, [])
      const png = PNG.sync.read(preview.image)
      expect([png.width, png.height]).toEqual([width, width / 2])
      const tileWidth = 2 * png.width / (w + h)
      expect(tileWidth).toBeGreaterThanOrEqual(16)
      expect(tileWidth % 4).toBe(0)
    }
  )

  it('keeps terrain cells written to a map decision after the app read the file', () => {
    store.writeSpec(CHAR, spec())
    const confirm = appendDecision(emptyDecisions(CHAR), { step: '02-pixel', kind: 'confirm', reason: null, choice: null, at: NOW })
    store.writeDecisions(CHAR, confirm)
    const next = appendDecision(confirm, { step: '05-map', kind: 'redo', reason: '다시 배치', choice: null, at: NOW })
    const terrainReview = { revision: 'review', cells: [{ x: 0, y: 0, terrain: 'dirt' }] }
    writeFileSync(join(dir(), 'decisions.json'), JSON.stringify({ ...confirm, decisions: [{ ...confirm.decisions[0], terrainReview }] }))
    store.writeDecisions(CHAR, next)
    expect(store.readDecisions(CHAR).decisions).toEqual([{ ...confirm.decisions[0], terrainReview }, next.decisions[1]])
    expect(() => store.writeDecisions(CHAR, confirm)).toThrow('다른 곳에서 결정이 저장되었습니다')
  })

  function finished(name: string, kind: 'tileset' | 'prop'): void {
    const s = kind === 'tileset' ? legacyStaticSpec(name, { kind, tileset: TILESET }, NOW) : legacyStaticSpec(name, { kind, prop: { tileSize: 16, view: 'side', footprint: [1, 1], heightAllowance: 1, shadow: false } }, NOW)
    if (!s.ok) throw new Error('resource fixture')
    store.writeSpec(name, { ...s.value, criteria: { ...s.value.criteria, description: kind === 'tileset' ? '숲길' : '둥근 나무' } })
    const status = reviewed()
    status.steps = { [`05-${kind}`]: { ...status.steps['05-map'], state: 'done' } }
    writeFileSync(join(dir(name), 'status.json'), JSON.stringify(status))
    const meta = kind === 'tileset' ? { version: 1, ...TILESET, tileWidth: 16, tileHeight: 16, columns: 8, tiles: tileEntries(TILESET), pairs: 128, mismatches: [] } : { version: 1, tileSize: 16, footprint: [1, 1], anchor: [8, 32], collision: { x: 0, y: 16, width: 16, height: 16 } }
    writeFileSync(join(dir(name), `${kind}.json`), JSON.stringify(meta))
    const png = new PNG({ width: kind === 'tileset' ? 128 : 16, height: 32 })
    png.data.fill(255)
    writeFileSync(join(dir(name), kind === 'tileset' ? 'tiles.png' : `${name}.png`), PNG.sync.write(png))
  }

  it('lists finished readable tilesets and props, rejects missing choices and snapshots the game camera', () => {
    finished('grass_dirt', 'tileset')
    finished('tree', 'prop')
    finished('broken', 'prop')
    writeFileSync(join(dir('broken'), 'broken.png'), 'broken')
    writeFileSync(join(dir('tree'), '_display.json'), JSON.stringify({ name: '둥근 나무' }))
    const assets = listMapAssets(store)
    expect(assets.tilesets).toMatchObject([{ name: 'grass_dirt', displayName: 'grass_dirt' }])
    const tile = PNG.sync.read(Buffer.from(assets.tilesets[0].image.split(',')[1], 'base64'))
    expect([tile.width, tile.height]).toEqual([16, 16])
    expect(assets.props).toMatchObject([{ name: 'tree', displayName: '둥근 나무', footprint: [1, 1] }])
    saveGameMake(store, 'side', 16)
    expect(createAsset(store, CHAR, { kind: 'map', map: { ...SETTINGS, tilesets: ['missing'] } }, NOW).ok).toBe(false)
    expect(createAsset(store, CHAR, { kind: 'map', map: { ...SETTINGS, props: ['tree'], tilesets: ['grass_dirt'] } }, NOW).ok).toBe(true)
    expect(saveSetup(store, CHAR, { kind: 'map', map: { ...SETTINGS, size: [16, 8], view: 'quarter', tileSize: 32 } }).ok).toBe(true)
    expect(store.readSpec(CHAR)).toMatchObject({ map: { size: [16, 8], view: 'side', tileSize: 16 }, criteria: { grid: { cols: 16, rows: 8 } } })
    store.writeGame({ version: 1, view: 'quarter', tileSize: 15 })
    expect(createAsset(store, 'odd_map', { kind: 'map', map: SETTINGS }, NOW)).toMatchObject({ ok: false, problems: [{ message: mapSizeProblem({ view: 'quarter', tileSize: 15 }) }] })
  })

  it('saves requests without references or a skeleton and blocks choices that are being remade', () => {
    finished('tree', 'prop')
    store.writeSpec(CHAR, spec({ ...SETTINGS, props: ['tree'] }))
    expect(sendToAgent(store, CHAR, NOW).ok).toBe(true)
    expect(existsSync(join(dir(), 'skeleton.json'))).toBe(false)
    expect(store.readManifest(CHAR)?.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '05-map'])
    const status = JSON.parse(readFileSync(join(dir('tree'), 'status.json'), 'utf8')) as StatusFile
    status.steps['05-prop'].state = 'pending'
    writeFileSync(join(dir('tree'), 'status.json'), JSON.stringify(status))
    expect(getMake(store, CHAR, NOW)?.sendProblems).toContainEqual({ field: 'map', message: 'tree을 다시 완성한 뒤 다시 요청하세요.' })
    expect(sendToAgent(store, CHAR, NOW).ok).toBe(false)
    rmSync(dir('tree'), { recursive: true })
    expect(getMake(store, CHAR, NOW)?.sendProblems).toContainEqual({ field: 'map', message: 'tree이 없어 이 맵을 이어 만들 수 없습니다. 같은 이름으로 다시 만들어 완성하거나 새 맵을 만드세요.' })
  })

  it('adds the pure tile means to the prompt and palette and attaches a small strip', () => {
    finished('ground', 'tileset')
    const atlas = PNG.sync.read(readFileSync(join(dir('ground'), 'tiles.png')))
    // Half-way means round to even, just as numpy.rint does in the classifier.
    for (const [index, pair] of [[0, [[128, 79, 48], [129, 80, 49]]], [15, [[31, 79, 31], [32, 80, 32]]]] as const) {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const offset = ((Math.floor(index / 8) * 16 + y) * atlas.width + index % 8 * 16 + x) * 4
        atlas.data.set([...pair[x % 2], 255], offset)
      }
    }
    writeFileSync(join(dir('ground'), 'tiles.png'), PNG.sync.write(atlas))
    const terrains = [{ id: 'words:푸른 풀', name: '푸른 풀', color: '#205020' }, { id: 'words:갈색 흙', name: '갈색 흙', color: '#805030' }]
    expect(listMapAssets(store).tilesets[0].terrains).toEqual(terrains)
    saveGameMake(store, 'side', 16)
    expect(createAsset(store, CHAR, { kind: 'map', map: { ...SETTINGS, tilesets: ['ground'] } }, NOW).ok).toBe(true)
    const current = store.readSpec(CHAR)!
    expect(current.criteria.palette.colors).toEqual(expect.arrayContaining(terrains.map((t) => t.color)))
    expect(saveCriteria(store, CHAR, { ...current.criteria, palette: { file: null, colors: ['#000000'] } }).ok).toBe(true)
    expect(store.readSpec(CHAR)?.criteria.palette.colors).toEqual(['#000000', '#205020', '#805030'])
    expect(sendToAgent(store, CHAR, NOW).ok).toBe(true)
    const prompt = readFileSync(join(dir(), 'requests/01-design.md'), 'utf8')
    for (const terrain of terrains) expect(prompt).toContain(`${terrain.name}: ${terrain.color}`)
    expect(prompt).toContain('terrain-ref.png')
    const strip = PNG.sync.read(readFileSync(join(dir(), 'terrain-ref.png')))
    expect([strip.width, strip.height]).toEqual([128, 64])
    expect([...strip.data.slice((32 * strip.width + 32) * 4, (32 * strip.width + 32) * 4 + 4)]).toEqual([31, 79, 31, 255])
  })

  // W99 g1 review 9: a room draft's palette is its palette file with the colours of the tilesets it picks now; a tileset
  // picked before and dropped leaves no colours behind.
  it('drops the colours of a tileset the room no longer picks', () => {
    finished('ground', 'tileset')
    saveGameMake(store, 'side', 16)
    mkdirSync(join(game, 'palettes'), { recursive: true })
    writeFileSync(join(game, 'palettes/game.gpl'), 'GIMP Palette\n#\n 16  16  24\tA\n236 232 208\tB\n')
    expect(createAsset(store, CHAR, { kind: 'map', map: { ...SETTINGS, tilesets: ['ground'] } }, NOW).ok).toBe(true)
    const current = store.readSpec(CHAR)!
    expect(saveCriteria(store, CHAR, { ...current.criteria, palette: { file: 'palettes/game.gpl', colors: ['#101018', '#ece8d0'] } }).ok).toBe(true)
    const terrains = [...new Set((listMapAssets(store).tilesets[0]?.terrains ?? []).map(({ color }) => color))]
    expect(store.readSpec(CHAR)?.criteria.palette.colors).toEqual(['#101018', '#ece8d0', ...terrains])
    expect(saveSetup(store, CHAR, { kind: 'map', map: { ...SETTINGS, tilesets: [] } }).ok).toBe(true)
    expect(store.readSpec(CHAR)?.criteria.palette).toEqual({ file: 'palettes/game.gpl', colors: ['#101018', '#ece8d0'] })
  })

  it('validates saved cell and prop edits against the current layout and returns to the agent', () => {
    const s = { ...SETTINGS, props: ['tree'] }
    finished('tree', 'prop')
    store.writeSpec(CHAR, spec(s))
    expect(sendToAgent(store, CHAR, NOW).ok).toBe(true)
    const status = { ...reviewed(), manifestSha256: createHash('sha256').update(readFileSync(join(dir(), 'requests/manifest.json'))).digest('hex') }
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    writeFileSync(join(dir(), 'map.json'), JSON.stringify(output(s)))
    expect(requestFix(store, CHAR, '05-map', { terrain: [{ x: 8, y: 0, terrain: 'grass' }], props: [] }, '길 수정', NOW).ok).toBe(false)
    const edits = { terrain: [{ x: 1, y: 1, terrain: 'dirt' }], props: [{ index: 0, x: 2, y: 3 }] }
    expect(requestFix(store, CHAR, '05-map', edits, '길과 나무를 옮겨 주세요', NOW).ok).toBe(true)
    const decisions = store.readDecisions(CHAR)!
    expect(parseDecisions(decisions).ok).toBe(true)
    expect(decisions.decisions.at(-1)).toMatchObject({ step: '05-map', kind: 'fix', edits })
    expect(stageTask(currentStage(makerStages(mergeJob(store.readManifest(CHAR), status, decisions, NOW, 'map'), NOW)))).toContain('수정 요청을 저장했습니다')
  })

  it('offers the registered room’s 02 redo, 02 confirmation and 05 run before guarding registration', () => {
    store.writeSpec(CHAR, spec())
    expect(sendToAgent(store, CHAR, NOW).ok).toBe(true)
    const registered = registeredDirectory(game, CHAR)
    mkdirSync(registered, { recursive: true })
    const map = JSON.stringify(output())
    writeFileSync(join(registered, 'map.json'), map)
    const status = { ...reviewed(), manifestSha256: createHash('sha256').update(readFileSync(join(dir(), 'requests/manifest.json'))).digest('hex') }
    status.steps['05-map'].state = 'done'
    const saveStatus = () => writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    saveStatus()
    const entry = () => makeEntries('g', game, () => null, '2026-11-05T12:05:00.000Z', false, () => null).find((row) => row.char === CHAR)
    expect(requestRedo(store, CHAR, '02-pixel', '칸 색상 다시 만들기', NOW).ok).toBe(true)
    expect(entry()).toMatchObject({ place: 'todo', stage: '칸 색상표', item: { group: 'idle' } })
    expect(entry()?.item?.blockedReason).toBeUndefined()
    const redo = store.readDecisions(CHAR).decisions.at(-1)!
    status.steps['02-pixel'] = { ...status.steps['02-pixel'], state: 'needs_review', handled: [redo.id] }
    status.steps['05-map'].state = 'pending'
    saveStatus()
    expect(getMake(store, CHAR, NOW)?.job.steps.find((step) => step.id === '02-pixel')?.canConfirm).toBe(true)
    expect(entry()).toMatchObject({ place: 'todo', stage: '칸 색상표', item: { group: 'review' } })
    status.steps['02-pixel'].state = 'done'
    saveStatus()
    expect(entry()).toMatchObject({ place: 'todo', stage: '배치 초안', item: { group: 'idle' } })
    expect(makeTarget.buildLaunch({ kind: 'make', gameId: 'g', char: CHAR }, game, process.cwd())).toBeDefined()
    status.steps['05-map'].state = 'done'
    saveStatus()
    expect(entry()).toMatchObject({ place: 'todo', item: { group: 'stopped' } })
    expect(registerMake(game, CHAR)).toMatchObject({ ok: false })
    expect(readFileSync(join(registered, 'map.json'), 'utf8')).toBe(map)
  })
})
