import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { assetOverview } from '../../src/main/assets/overview'
import { changedRoomWalls, incomingRoomLinks, installedFilmRoom, acknowledgeRoomResize, createRoom, findAixelRooms, importRoomPicture, keepRoomDraft, makeRoomScene, noteRoomCheck, openRoom, publishRoom, recordRoomInGame, refreshAixelRoom, saveRoom, saveRoomVersion, scaleAixelRoomActors, tryRoomVersion, viewRoom, writeRegisteredRoomScene } from '../../src/main/maker/roomEditor'
import { searchRegistration } from '../../src/main/assets/registrationSearch'
import * as transfer from '../../src/main/assets/transfer'
import { requirePrereqs } from '../fixtures/test-prereqs'
const { registrationPreview } = transfer
import { finishMake } from '../../src/main/maker/finish'
import { makeEntries } from '../../src/main/maker/agentTarget'
import type { StatusFile } from '../../src/shared/maker/files'
import { TEMPLATE_HUMAN_HEIGHT } from '../../src/shared/maker/kinds'
import { mapHeightRegistrationMessage, missingMapHeightRegistrationMessage, readMapOutput, roomDimensionLabel, writeMapOutput, type MapExit, type MapOutput, type MapTalk, type MapTerrain } from '../../src/shared/maker/map'
import { emptyRoom, roomSceneLayout, paintRoomTerrain, roomCellFoot, roomFootprints, roomNextOrder, roomPropFoot, roomSprites, roomWallSprites, samePreviewProps, type RoomPlacement } from '../../src/shared/maker/room'
import { registeredRoomGround, renderRoomGround } from '../../src/shared/maker/roomGround'
import { OUTSIDE_API, roomOutsideFloor } from '../../src/shared/maker/roomLight'
import { mapHeight, roomHeightProblem, withoutMapHeight } from '../../src/shared/maker/roomHeight'
import { paintRoomWalls, refreshRoomWalls, resolveRoomWalls, roomWallMaterials, surroundRoom, withoutWallSet } from '../../src/shared/maker/roomWalls'
import { resizeRoom } from '../../src/shared/maker/roomResize'
import { tileEntries } from '../../src/shared/maker/tileset'
import wallRules from '../../src/shared/maker/wallRules.json'
import { hashRoomMaterial } from '../../src/main/maker/roomMaterialRevisions'
import { createMakeStore } from '../../src/main/maker/store'
import { productionSettings, saveGameMake } from '../../src/main/productionFiles'
import { getMake } from '../../src/main/maker/usecases'
import { sha256File, writeJsonAtomic } from '../../src/main/infra/jsonStore'
import { quarterDoodleNotice, roomDoodleApplied, roomDoodleCoordinateProblem, roomDoodleImportCells, type RoomDoodleImportSource } from '../../src/shared/maker/roomDoodleImport'
import { createRoomWithSentDoodle, sentDoodleRoom } from '../fixtures/room-doodle-room'
import { quarterBoxWallFiles } from '../fixtures/quarter-box-wall'
import { copyFixtureTree } from '../fixtures/fixture-tree'
import { tileImage, tilesetFiles, tilesetRoom } from '../fixtures/aixel-tiles'
import { copyFinishedRoomTiles, copyRoomExample, copyWallRoom, floor, lava, legacyRoom, makeWallRoom, placementPath, readPlacement, registeredRoomPath, roomTiles, wallRoom } from '../fixtures/rooms'
import { useOwnRoomLoader } from '../fixtures/own-room-loader'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('electron', () => ({ app: { getAppPath: () => resolve('.') } }))
vi.mock('../../src/main/config', async (original) => ({
  ...await original<typeof import('../../src/main/config')>(),
  getGame: () => ({ path: game })
}))
vi.mock('../../src/main/agents/executable', () => ({ toolEnv: () => process.env }))

const beforeRename = vi.hoisted(() => ({ fault: undefined as ((destination: string) => void) | undefined }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync(from: string, to: string) {
      beforeRename.fault?.(to)
      fs.renameSync(from, to)
    }
  }
})

const { registerMake } = transfer
let root: string, game: string
let example: string
const addonScripts = resolve('../godot/addons/workbench_play')
const readLegacyPaint = (dir: string): unknown => JSON.parse(execFileSync('python3', [
  resolve('../tools/map/map_terrain.py'), 'placement-edits', dir
], { timeout: 30_000, killSignal: 'SIGKILL', encoding: 'utf8' }))

beforeAll(() => {
  example = mkdtempSync(join(tmpdir(), 'wb-room-example-'))
  copyRoomExample(resolve('.'), example)
})
afterAll(() => rmSync(example, { recursive: true, force: true }))

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-room-'))
  game = join(root, 'game')
  copyFixtureTree(example, game)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it.each(['side', 'top-down'] as const)('reads the exact sent doodle for a 32×16 %s room without changing files', (view) => {
  const fixture = createRoomWithSentDoodle(game, view)
  const paths = [fixture.workFile, fixture.installedMap, fixture.snapshotFile, fixture.layoutFile, fixture.draftFile]
  const hashes = paths.map(sha256File)
  const opened = openRoom(game, sentDoodleRoom)
  const sent = opened.doodleImport
  if (!sent || !('snapshot' in sent)) throw new Error(JSON.stringify(sent))
  expect(sent.snapshot.doodle).toEqual(fixture.doodle)
  const cells = roomDoodleImportCells(opened.placement, sent.snapshot, {})
  expect(cells).toMatchObject([
    { x: 1, y: 0, status: 'available', meaning: '오른쪽으로 못 지나감' },
    { x: 30, y: 15, status: view === 'side' ? 'review' : 'available' },
    { x: 31, y: 0, status: 'review', name: '출입구' },
    { x: 0, y: 15, status: 'reference', name: '옛 보라색', reason: '현재 재질 없음' }
  ])
  const { placement } = opened
  const withPurple = { ...placement, terrains: [...placement.terrains, sent.snapshot.doodle.terrains[0]] }
  expect(roomDoodleImportCells(withPurple, sent.snapshot, {}).find(({ x, y }) => x === 0 && y === 15))
    .toMatchObject({ status: 'reference', reason: '보낸 재질과 현재 재질이 다릅니다.', terrain: '풀밭' })
  expect(roomDoodleCoordinateProblem({ ...opened.placement, size: [16, 32] }, sent.snapshot)).toContain('칸 수')
  expect(roomDoodleCoordinateProblem({ ...opened.placement, view: view === 'side' ? 'top-down' : 'side' }, sent.snapshot)).toContain('시점')
  expect(roomDoodleCoordinateProblem({ ...opened.placement, tileSize: 32 }, sent.snapshot)).toContain('픽셀')
  expect(paths.map(sha256File)).toEqual(hashes)
})

function sentSource(room: ReturnType<typeof openRoom>): RoomDoodleImportSource {
  if (!room.doodleImport || !('snapshot' in room.doodleImport)) throw new Error(JSON.stringify(room.doodleImport))
  return room.doodleImport
}

function blockDoodleCells(room: ReturnType<typeof openRoom>, pass: { x: number; y: number }[]): RoomPlacement {
  const placement: RoomPlacement = {
    ...room.placement, passCheck: 'needed',
    passEdits: [...room.placement.passEdits, ...pass.map((cell) => ({ ...cell, pass: 'block' as const }))],
    doodleApplied: { ...roomDoodleApplied(sentSource(room)), pass }
  }
  return writeMapOutput(placement, {})
}

it('reads the quarter-view sent draft byte for byte while keeping the E1 boundary', () => {
  const fixture = createRoomWithSentDoodle(game, 'quarter')
  const room = openRoom(game, sentDoodleRoom)
  const sent = sentSource(room)
  expect(sent.snapshot.doodle).toEqual(fixture.doodle)
  expect(sent.snapshot.ref.sha256).toBe(sha256File(fixture.snapshotFile))
  expect(roomDoodleCoordinateProblem(room.placement, sent.snapshot)).toBe(quarterDoodleNotice)
  expect(roomDoodleImportCells(room.placement, sent.snapshot, {})).toEqual([])
})

it('keeps the current 02 and 05 terrain, explicit walk, prop footprint, exit, and character cells', () => {
  const fixture = createRoomWithSentDoodle(game, 'top-down')
  const original = openRoom(game, sentDoodleRoom)
  const initial = original.placement
  const color = initial.terrain[0][1]
  const mark = { x: 1, y: 0 }
  const terrainFile = join(fixture.maker, '02-pixel/terrain.json')
  mkdirSync(dirname(terrainFile), { recursive: true })
  writeJsonAtomic(terrainFile, { version: 1, terrain: initial.terrain, terrains: initial.terrains, edits: [{ ...mark, terrain: color }] })
  const room = openRoom(game, sentDoodleRoom)
  const sent = sentSource(room)
  expect(roomDoodleImportCells(room.placement, sent.snapshot, {}, sent)[0]).toMatchObject({ status: 'kept', reason: '02에서 고친 지형' })
  expect(saveRoom(game, sentDoodleRoom, randomUUID(), room.revision, blockDoodleCells(room, [mark]), false))
    .toMatchObject({ ok: false, message: expect.stringContaining('적용할 칸이 달라졌습니다') })

  const cases: [Partial<RoomPlacement>, string][] = [
    [{ terrainEdits: [{ ...mark, terrain: color }] }, '05 또는 방 편집에서 고친 지형'],
    [{ passEdits: [{ ...mark, pass: 'walk' }] }, '직접 지정한 통행'],
    [{ props: [{ name: 'large_rock', x: 0, y: 0 }] }, '소품 발판'],
    [{ exits: [{ id: 'entry', cell: [1, 0] }] }, '출입구가 이미 있음'],
    [{ actors: [{ asset: 'knight', at: roomCellFoot(initial, [1, 0]), scale: 1, tag: 'player', order: 0 }] }, '캐릭터 자리']
  ]
  for (const [patch, reason] of cases) {
    expect(roomDoodleImportCells({ ...initial, ...patch } as RoomPlacement, sent.snapshot, { large_rock: [2, 1] })[0])
      .toMatchObject({ status: 'kept', reason })
  }
  writeJsonAtomic(terrainFile, { version: 1, edits: [{ x: 32, y: 0, terrain: color }] })
  const unresolved = sentSource(openRoom(game, sentDoodleRoom))
  expect(roomDoodleImportCells(initial, unresolved.snapshot, {}, unresolved)[0])
    .toMatchObject({ status: 'review', reason: expect.stringContaining('02에서 고친 지형을 확인할 수 없습니다') })
})

it('checks the sent picture again at save time and keeps the whole group out if it changed', () => {
  const fixture = createRoomWithSentDoodle(game, 'top-down')
  const original = openRoom(game, sentDoodleRoom)
  const next = blockDoodleCells(original, [{ x: 1, y: 0 }, { x: 30, y: 15 }])
  const before = [fixture.workFile, fixture.installedMap].map(sha256File)
  writeFileSync(fixture.layoutFile, 'changed', { flag: 'a' })
  expect(saveRoom(game, sentDoodleRoom, randomUUID(), original.revision, next, false))
    .toMatchObject({ ok: false, message: expect.stringContaining('보낸 낙서 또는 적용할 칸이 달라졌습니다') })
  expect([fixture.workFile, fixture.installedMap].map(sha256File)).toEqual(before)
})

it('restores a doodle block only when the saved explicit pass matches the history edit', () => {
  const fixture = createRoomWithSentDoodle(game, 'side')
  const initial = openRoom(game, sentDoodleRoom)
  const mark = { x: 1, y: 0 }
  const session = randomUUID()
  const applied = blockDoodleCells(initial, [mark])
  const first = saveRoom(game, sentDoodleRoom, session, initial.revision, applied, false)
  if (!first.ok) throw new Error(first.message)
  const walk = { ...mark, pass: 'walk' as const }
  const painted: RoomPlacement = { ...applied, passEdits: [walk], doodleApplied: { ...applied.doodleApplied!, pass: [] } }
  const second = saveRoom(game, sentDoodleRoom, session, first.revision, painted, false)
  if (!second.ok) throw new Error(second.message)
  const before = sha256File(fixture.workFile)
  expect(saveRoom(game, sentDoodleRoom, session, second.revision, applied, false).ok).toBe(false)
  expect(saveRoom(game, sentDoodleRoom, session, second.revision, applied, false, [{ ...mark, pass: 'platform' }]).ok).toBe(false)
  expect(sha256File(fixture.workFile)).toBe(before)
  expect(saveRoom(game, sentDoodleRoom, session, second.revision, applied, false, [walk]).ok).toBe(true)
  expect(openRoom(game, sentDoodleRoom).placement).toMatchObject({ passEdits: [{ ...mark, pass: 'block' }], doodleApplied: { pass: [mark] } })
})

it('keeps doodle provenance only in the working placement through confirmation and all three exports', () => {
  const fixture = createRoomWithSentDoodle(game, 'top-down')
  const room = openRoom(game, sentDoodleRoom)
  const pass = [{ x: 1, y: 0 }, { x: 30, y: 15 }]
  const next = blockDoodleCells(room, pass)
  const before = sha256File(fixture.installedMap)
  const session = randomUUID()
  const { passCheck: _pending, ...unchecked } = next
  expect(saveRoom(game, sentDoodleRoom, session, room.revision, unchecked, true)).toMatchObject({ ok: false })
  writeJsonAtomic(join(fixture.maker, '.map-output.json'), { sha256: 'old-output' })
  const saved = saveRoom(game, sentDoodleRoom, session, room.revision, next, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(sha256File(fixture.installedMap)).toBe(before)
  const reopened = openRoom(game, sentDoodleRoom)
  expect(reopened.placement).toMatchObject({ passCheck: 'needed', doodleApplied: { ref: sentSource(room).snapshot.ref, pass } })
  expect(publishRoom(game, sentDoodleRoom, saved.revision)).toMatchObject({ ok: false, message: '지형의 통행을 먼저 확인하세요.' })
  const confirmed = saveRoom(game, sentDoodleRoom, session, saved.revision, unchecked, true)
  if (!confirmed.ok) throw new Error(confirmed.message)
  const scene = makeRoomScene(game, sentDoodleRoom, confirmed.revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  const review = publishRoom(game, sentDoodleRoom, confirmed.revision)
  if (!review.ok && !review.approval) throw new Error(JSON.stringify(review))
  const published = review.ok ? review : publishRoom(game, sentDoodleRoom, review.revision ?? confirmed.revision, undefined, review.approval)
  if (!published.ok) throw new Error(JSON.stringify(published))
  for (const path of [join(game, dirname(scene.scene.path), 'map.json'), join(fixture.maker, 'map.json'), fixture.installedMap]) {
    const map = JSON.parse(readFileSync(path, 'utf8'))
    expect(map.doodleApplied).toBeUndefined()
    expect(map.pass[0][1]).toBe('#')
    expect(map.pass[15][30]).toBe('#')
  }
  expect(openRoom(game, sentDoodleRoom).placement.doodleApplied?.pass).toEqual(pass)
})

it('clears old cell coordinates on resize and keeps the sent revision', () => {
  createRoomWithSentDoodle(game, 'top-down')
  const room = openRoom(game, sentDoodleRoom)
  const before = blockDoodleCells(room, [{ x: 1, y: 0 }])
  const placement = resizeRoom(before, [34, 16], { mode: 'middle' }, {}, {}).placement
  expect(placement.doodleApplied).toEqual({ ...before.doodleApplied, pass: [], exits: [] })
  expect(roomDoodleCoordinateProblem(placement, sentSource(room).snapshot)).toContain('칸 수')
})

it('recovers doodle provenance together with the pass edit and merges its same-value removal', () => {
  createRoomWithSentDoodle(game, 'top-down')
  const initial = openRoom(game, sentDoodleRoom)
  const session = randomUUID()
  const mark = { x: 1, y: 0 }
  const staged = keepRoomDraft(game, sentDoodleRoom, session, blockDoodleCells(initial, [mark]), initial.placement)
  const other = writeMapOutput({ ...initial.placement, passEdits: [{ x: 3, y: 3, pass: 'block' }] }, {})
  expect(saveRoom(game, sentDoodleRoom, randomUUID(), initial.revision, other, false).ok).toBe(true)
  const recovered = openRoom(game, sentDoodleRoom, staged)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement.passEdits).toEqual([{ x: 3, y: 3, pass: 'block' }, { ...mark, pass: 'block' }])
  expect(recovered.placement).toMatchObject({ passCheck: 'needed', doodleApplied: { pass: [mark] } })
  const doodleApplied = recovered.placement.doodleApplied!
  const noSource = keepRoomDraft(game, sentDoodleRoom, session, { ...recovered.placement, doodleApplied: { ...doodleApplied, pass: [] } }, recovered.placement)
  const manual = openRoom(game, sentDoodleRoom, noSource)
  expect(manual.recovery).toBeUndefined()
  expect(manual.placement.passEdits).toEqual(recovered.placement.passEdits)
  expect(manual.placement.doodleApplied).toEqual({ ...doodleApplied, pass: [] })
})

it('leaves all doodle blocks in the draft until the conflicting pass cell is resolved', () => {
  createRoomWithSentDoodle(game, 'top-down')
  const initial = openRoom(game, sentDoodleRoom)
  const first = { x: 1, y: 0 }, second = { x: 30, y: 15 }
  const draft = keepRoomDraft(game, sentDoodleRoom, randomUUID(),
    blockDoodleCells(initial, [first, second]), initial.placement)
  const other = writeMapOutput({ ...initial.placement, passEdits: [{ ...first, pass: 'walk' }] }, {})
  expect(saveRoom(game, sentDoodleRoom, randomUUID(), initial.revision, other, false).ok).toBe(true)
  const before = sha256File(placementPath(game, sentDoodleRoom))
  const conflict = openRoom(game, sentDoodleRoom, draft)
  expect(conflict.recovery?.conflicts).toMatchObject([{ kind: 'pass', id: 'pass:1,0', saved: 'walk', mine: 'block' }])
  expect(sha256File(placementPath(game, sentDoodleRoom))).toBe(before)
  const recovered = openRoom(game, sentDoodleRoom, draft, undefined, { revision: conflict.revision, id: 'pass:1,0', use: 'saved' })
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement.passEdits).toEqual([{ ...first, pass: 'walk' }, { ...second, pass: 'block' }])
  expect(recovered.placement).toMatchObject({ passCheck: 'needed', doodleApplied: { pass: [second] } })
})

it.each(['manifestFile', 'snapshotFile', 'layoutFile', 'statusFile'] as const)('opens the room even when the sent doodle cannot be verified (%s)', (file) => {
  const fixture = createRoomWithSentDoodle(game, 'side')
  if (file === 'statusFile') {
    const status: StatusFile = JSON.parse(readFileSync(fixture.statusFile, 'utf8'))
    status.steps['05-map'].state = 'needs_review'
    writeJsonAtomic(fixture.statusFile, status)
  } else if (file === 'layoutFile') {
    rmSync(fixture.layoutFile)
  } else {
    writeFileSync(fixture[file], '\n', { flag: 'a' })
  }
  const reasons = { manifestFile: '요청과 다릅니다', statusFile: '확정한 뒤', snapshotFile: '내용과 다릅니다', layoutFile: '파일이 없거나' }
  expect(openRoom(game, sentDoodleRoom).doodleImport).toMatchObject({ revision: 1, reason: expect.stringContaining(reasons[file]) })
})

it('does not offer a sent doodle for an old room or a room copied from a sent doodle room', () => {
  expect(openRoom(game, legacyRoom).doodleImport).toBeUndefined()
  createRoomWithSentDoodle(game, 'top-down')
  expect(createRoom(game, sentDoodleRoom, 'copied_doodle_room', [32, 16]).ok).toBe(true)
  expect(openRoom(game, 'copied_doodle_room').doodleImport).toBeUndefined()
})

it('ignores unrelated request manifest errors when no doodle was sent', () => {
  const fixture = createRoomWithSentDoodle(game, 'side')
  const { roomDoodle, ...manifest } = JSON.parse(readFileSync(fixture.manifestFile, 'utf8'))
  manifest.steps[0].gate = 'broken'
  writeJsonAtomic(fixture.manifestFile, manifest)
  expect(openRoom(game, sentDoodleRoom).doodleImport).toBeUndefined()
  writeJsonAtomic(fixture.manifestFile, { ...manifest, roomDoodle })
  expect(openRoom(game, sentDoodleRoom).doodleImport).toMatchObject({ reason: expect.stringContaining('요청 목록 파일') })
})

it.each(['work', 'maker', 'game'] as const)('preserves a version 4 room in the %s file', (source) => {
  const original = openRoom(game, legacyRoom)
  original.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, legacyRoom, randomUUID(), original.revision, original.placement, false).ok).toBe(true)
  const name = 'new_room'
  expect(createRoom(game, legacyRoom, name, [8, 9]).ok).toBe(true)
  const room = openRoom(game, name)
  const { passCheck, ...confirmed } = room.placement
  const saved = saveRoom(game, name, randomUUID(), room.revision, confirmed, true)
  if (!saved.ok) throw new Error(saved.message)
  const published = publishRoom(game, name, saved.revision)
  if (!published.ok || !('room' in published)) throw new Error(published.ok ? published.reopenProblem : published.message)

  const paths = {
    work: placementPath(game, name),
    maker: join(game, 'art/make', name, 'map.json'),
    game: join(registeredRoomPath(game, name), 'map.json')
  }
  const newer = { ...confirmed, version: 4, heights: [[1]], exits: [{ id: 'east', cell: [7, 0] }] }
  writeFileSync(paths[source], JSON.stringify(newer, null, 4) + '\n')
  const bytes = Object.values(paths).map((path) => readFileSync(path))
  const reason = '지원하지 않는 맵 형식(4판)'
  const guidance = '이 방 형식을 지원하는 최신 Workbench로 업데이트한 뒤 방을 다시 여세요.'
  const message = expect.stringContaining(guidance)
  expect(() => openRoom(game, name)).toThrow(reason)
  expect(saveRoom(game, name, randomUUID(), published.room.revision, confirmed, false)).toMatchObject({ ok: false, message, draft: '' })
  expect(publishRoom(game, name, published.room.revision)).toMatchObject({ ok: false, message })
  expect(makeRoomScene(game, name, published.room.revision, resolve('../godot/addons/workbench_play'))).toMatchObject({ ok: false, message })
  expect(registrationPreview(game, name)).toMatchObject({ state: 'blocked', reason: message, nextAction: 'update-workbench' })
  expect(registerMake(game, name)).toMatchObject({ ok: false, message })
  const todo = makeEntries('g', game, () => null, new Date().toISOString(), false, () => null).find((entry) => entry.char === name)
  expect(todo).toMatchObject({ place: 'todo', item: { group: 'stopped', short: '막힘', task: message } })
  expect(todo?.item?.task).not.toContain('등록 미리보기에서 경로를 확인하세요')
  expect(Object.values(paths).map((path) => readFileSync(path))).toEqual(bytes)
})

it('does not serialize an unknown map version as a legacy room', () => {
  const room = openRoom(game, legacyRoom)
  const newer: unknown = { ...room.placement, version: 4 }
  expect(() => writeMapOutput(newer as MapOutput, {})).toThrow('지원하지 않는 맵 형식(4판)')
})

it('requires a transparent lower tile and restores its overlay and terrain order with a draft', () => {
  const { placement, revision } = openRoom(game, legacyRoom)
  const grass: MapTerrain = { id: 'grass', name: '풀', color: '#205021', pass: 'walk' }
  const terrains = [...placement.terrains, grass]
  const terrainOrder = [...terrains.filter(({ draw }) => draw === false), ...terrains.filter(({ draw }) => draw !== false)]
    .map(({ id }) => id)
  const tilesets = [{ name: roomTiles, upper: grass.id, lower: null }]
  const overlay = { ...placement, terrains, terrainOrder, tilesets }
  expect(saveRoom(game, legacyRoom, randomUUID(), revision, overlay, false)).toMatchObject({
    ok: false, message: expect.stringContaining('아래 타일이 빈 곳')
  })

  const atlasPath = join(registeredRoomPath(game, roomTiles), 'tiles.png')
  const atlas = PNG.sync.read(readFileSync(atlasPath))
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 16; x++) atlas.data[(y * atlas.width + x) * 4 + 3] = 0
  }
  writeFileSync(atlasPath, PNG.sync.write(atlas))
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), overlay, placement)
  expect(saveRoom(game, legacyRoom, randomUUID(), revision, { ...placement, brightness: 70 }, false).ok).toBe(true)
  expect(openRoom(game, legacyRoom, draft).placement).toMatchObject({ terrains, terrainOrder, tilesets, brightness: 70 })
  expect(readPlacement(game, legacyRoom)).toMatchObject({ terrainOrder, tilesets, brightness: 70 })
})

it('recovers both linked terrains in an unordered side room beside a saved brightness edit', () => {
  const name = 'side_room'
  const roomPath = registeredRoomPath(game, name)
  mkdirSync(roomPath, { recursive: true })
  writeJsonAtomic(join(roomPath, 'asset.json'), { version: 1, kind: 'map', motions: {} })
  writeJsonAtomic(join(roomPath, 'map.json'), { ...tilesetRoom('unused'), view: 'side', tilesets: [] })
  writeFileSync(join(roomPath, 'map-preview.png'), tileImage(128, 128))
  writeFileSync(join(roomPath, 'map-ground.png'), tileImage(128, 128))
  const tileset = 'side_empty'
  const tilesetPath = registeredRoomPath(game, tileset)
  mkdirSync(tilesetPath)
  const files = tilesetFiles({ view: 'side', layout: 16 })
  const atlas = PNG.sync.read(files['tiles.png'])
  const clear = new PNG({ width: 16, height: 16 })
  PNG.bitblt(clear, atlas, 0, 0, 16, 16, 0, 0)
  files['tiles.png'] = PNG.sync.write(atlas)
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(tilesetPath, file), bytes)
  writeJsonAtomic(join(tilesetPath, 'asset.json'), { version: 1, kind: 'tileset', motions: {} })

  const { placement, revision } = openRoom(game, name)
  const terrains: MapTerrain[] = [...placement.terrains,
    { id: 'grass', name: '풀', color: '#205020', pass: 'walk' },
    { id: 'sky', name: '빈 곳', color: '#000000', pass: 'walk', draw: false }]
  const tilesets = [{ name: tileset, upper: 'grass', lower: 'sky' }]
  const withLink = { ...placement, terrains, tilesets }
  const changed = paintRoomTerrain(paintRoomTerrain(withLink, [[0, 0]], 'grass'), [[1, 0]], 'sky')
  const draft = keepRoomDraft(game, name, randomUUID(), changed, placement)
  expect(saveRoom(game, name, randomUUID(), revision, { ...placement, brightness: 70 }, false).ok).toBe(true)
  const recovered = openRoom(game, name, draft)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement).toMatchObject({ terrains, tilesets, brightness: 70 })
  expect(recovered.placement.terrainOrder).toBeUndefined()
  expect(recovered.placement.terrain[0].slice(0, 2)).toEqual(['grass', 'sky'])
})

it('uses the game baseline and measures an actor without its transparent frame padding', () => {
  const legacy = openRoom(game, legacyRoom)
  expect(legacy.characterReferenceHeight).toBe(TEMPLATE_HUMAN_HEIGHT)
  expect(legacy.actors.knight.image.height).toBe(64)
  expect(legacy.actors.knight.visibleBounds?.height).toBe(52)
  const settings = join(game, 'art/make/_game.json')
  writeFileSync(settings, JSON.stringify({ version: 1, view: 'quarter', tileSize: 22, characterHeightRatio: 1.5 }))
  expect(openRoom(game, legacyRoom)).toMatchObject({ settings: { tileSize: 16 }, characterReferenceHeight: 34 })
  writeFileSync(settings, '{}')
  expect(openRoom(game, legacyRoom).characterReferenceHeight).toBe(TEMPLATE_HUMAN_HEIGHT)
})

it('prefers the registered base picture to walking when there is no idle motion', () => {
  const folder = registeredRoomPath(game, 'still_knight')
  mkdirSync(folder)
  const frame = { frameWidth: 80, frameHeight: 64, frameCount: 1, anchor: { x: 41, y: 58 } }
  const meta = { version: 1, kind: 'character', role: 'player', motions: { 기준그림: frame } }
  const picture = join(registeredRoomPath(game, 'knight'), 'idle.png')
  writeJsonAtomic(join(folder, 'asset.json'), meta)
  cpSync(picture, join(folder, '기준그림.png'))

  expect(openRoom(game, legacyRoom).actors.still_knight).toMatchObject({
    file: join('assets/characters/still_knight', '기준그림.png'),
    image: { width: 80, height: 64 }, role: 'player', anchor: [41, 58]
  })

  cpSync(picture, join(folder, 'walk.png'))
  writeJsonAtomic(join(folder, 'asset.json'), { ...meta, motions: { ...meta.motions, walk: frame } })
  expect(openRoom(game, legacyRoom).actors.still_knight.file).toBe(join('assets/characters/still_knight', '기준그림.png'))

  cpSync(picture, join(folder, '서 있기.png'))
  const standing = { ...frame, anchor: undefined }
  const motions = { walk: frame, idle: frame, ...meta.motions, '서 있기': standing }
  writeJsonAtomic(join(folder, 'asset.json'), { ...meta, motions })
  expect(openRoom(game, legacyRoom).actors.still_knight).toMatchObject({
    file: join('assets/characters/still_knight', '서 있기.png'), anchor: [41, 58]
  })
  writeJsonAtomic(join(folder, 'asset.json'), { ...meta, motions: { ...motions,
    기준그림: { ...frame, directionGroundY: 54 }, '서 있기': { ...frame, anchor: [36, 51] } } })
  expect(openRoom(game, legacyRoom).actors.still_knight.anchor).toEqual([36, 54])
  writeJsonAtomic(join(folder, 'asset.json'), { ...meta, motions: { ...motions,
    '서 있기': { ...standing, directionGroundY: 53 } } })
  expect(openRoom(game, legacyRoom).actors.still_knight.anchor).toEqual([41, 53])
  // W139: a base canvas ten columns narrower on each side puts the same anchor ten columns further on the idle.
  writeJsonAtomic(join(folder, 'asset.json'), { ...meta, motions: { ...motions,
    기준그림: { ...frame, frameWidth: 60 }, '서 있기': standing } })
  expect(openRoom(game, legacyRoom).actors.still_knight.anchor).toEqual([51, 58])
})

it('keeps smooth sampling on a mirrored actor and its published picture', () => {
  const folder = registeredRoomPath(game, 'smooth_knight')
  mkdirSync(folder)
  cpSync(join(registeredRoomPath(game, 'knight'), 'idle.png'), join(folder, '기준그림.png'))
  writeJsonAtomic(join(folder, 'asset.json'), {
    version: 1, kind: 'character', display: 'smooth', motions: { 기준그림: { frameWidth: 80, frameHeight: 64, frameCount: 1 } }
  })
  const room = openRoom(game, legacyRoom)
  const at = roomCellFoot(room.placement, [7, 5])
  const map: RoomPlacement = { ...room.placement, actors: [{ asset: 'smooth_knight', at, scale: 1, tag: '', order: 0, facing: 'left' }] }
  expect(roomSprites(map, {}, room.actors).find(({ kind }) => kind === 'actor')?.prop.display).toBe('smooth')
  const saved = saveRoom(game, legacyRoom, randomUUID(), room.revision, map, false)
  if (!saved.ok) throw new Error(saved.message)
  const scene = makeRoomScene(game, legacyRoom, saved.revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  const sceneMap = JSON.parse(readFileSync(join(game, scene.scene.path, '../map.json'), 'utf8'))
  expect(sceneMap.actorAssets.smooth_knight.display).toBe('smooth')
})

it('uses the imported foot row for actor previews and scenes and lets the room override it', () => {
  const folder = registeredRoomPath(game, 'still_knight')
  mkdirSync(folder)
  cpSync(join(registeredRoomPath(game, 'knight'), 'idle.png'), join(folder, '기준그림.png'))
  const sheet = { frameWidth: 80, frameHeight: 64, frameCount: 1, groundY: 53 }
  const meta = (name: string, directionGroundY?: number, partRig?: { groundY: number }, anchor?: [number, number]) => writeJsonAtomic(join(folder, 'asset.json'), {
    version: 1, kind: 'character', motions: { [name]: { ...sheet, directionGroundY, partRig, anchor } }
  })
  cpSync(join(folder, '기준그림.png'), join(folder, 'walk.png'))
  meta('walk')
  expect(openRoom(game, legacyRoom).actors.still_knight).toMatchObject({ file: expect.stringMatching(/walk\.png$/), anchor: [40, 64] })
  meta('기준그림', 64)
  expect(openRoom(game, legacyRoom).actors.still_knight.anchor).toEqual([40, 64])
  meta('기준그림', undefined, undefined, [39, 60])
  expect(openRoom(game, legacyRoom).actors.still_knight.anchor).toEqual([39, 60])
  meta('기준그림', 53, { groundY: 57 }, [39, 60])
  expect(openRoom(game, legacyRoom).actors.still_knight.anchor).toEqual([39, 57])
  meta('기준그림', 53, undefined, [39, 60])
  const room = openRoom(game, legacyRoom)
  const at = roomCellFoot(room.placement, [7, 5])
  const map: RoomPlacement = {
    ...room.placement,
    actors: [
      { asset: 'still_knight', at, scale: 1, tag: '', order: 0 },
      { asset: 'still_knight', at, scale: 1, tag: '', order: 1, facing: 'left' }
    ]
  }
  const actorRows = (placement: RoomPlacement) => roomSprites(placement, {}, room.actors)
    .filter(({ kind }) => kind === 'actor').map(({ y }) => y)
  expect(actorRows(map)).toEqual([at[1] - 53, at[1] - 53])
  const feet: RoomPlacement['feet'] = { still_knight: [40, 58] }
  expect(actorRows({ ...map, feet })).toEqual([at[1] - 58, at[1] - 58])

  const saved = saveRoom(game, legacyRoom, randomUUID(), room.revision, { ...map, feet }, false)
  if (!saved.ok) throw new Error(saved.message)
  const scene = makeRoomScene(game, legacyRoom, saved.revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  const sceneMap = JSON.parse(readFileSync(join(game, scene.scene.path, '../map.json'), 'utf8'))
  expect(sceneMap).toMatchObject({ feet, actorAssets: { still_knight: { anchor: [39, 53] } } })
})

it('recovers placements and exports two numbered scenes without rewriting the registered room', () => {
  const registered = registeredRoomPath(game, legacyRoom)
  const files = ['map.json', 'map-preview.png']
  const before = files.map((file) => readFileSync(join(registered, file)))
  const scripts = resolve('../godot/addons/workbench_play')
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Room"\n[display]\nwindow/size/viewport_width=224\nwindow/size/viewport_height=112\n')
  const initial = openRoom(game, legacyRoom)
  expect(initial.viewport).toEqual([224, 112])
  expect(initial.settings.props).not.toContain('extra_rock')
  expect(initial.props.extra_rock.folder).toBeDefined()
  expect(initial.props.draft_cave_rock.folder).toBeDefined()
  expect(Object.keys(initial.actors)).toEqual(['knight'])
  expect(initial.actors.knight.image.width).toBe(80)

  const at = roomPropFoot(initial.placement, [7, 5], [1, 1])
  const props = [
    { name: 'extra_rock', x: 7, y: 5, order: 0 },
    { name: 'extra_rock', x: 7, y: 5, order: 2 }
  ]
  const actors = [
    { asset: 'knight', at, scale: 0.5, tag: 'player', order: 1 },
    { asset: 'knight', at, scale: 1, tag: '', order: 3 }
  ]
  const feet = { knight: [38, 62] as [number, number] }
  const exits = [{ id: 'east', cell: [7, 5] as [number, number], openFrame: 'extra_rock' }]
  const session = randomUUID()
  const staged = keepRoomDraft(game, legacyRoom, session, { ...initial.placement, props, actors, exits, feet }, initial.placement)
  const recovered = openRoom(game, legacyRoom, staged)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement).toMatchObject({ feet, exits, pass: expect.any(Array) })
  expect(recovered.placement.pass[5][7]).toBe('.')
  // A person at a prop's front corner is drawn in front of it; each kind keeps its own order.
  const order = (map: RoomPlacement) => roomSprites(map, recovered.props, recovered.actors).map(({ kind, index }) => [kind, index])
  expect(order(recovered.placement)).toEqual([['prop', 0], ['prop', 1], ['actor', 0], ['actor', 1]])
  expect(order(openRoom(game, legacyRoom).placement)).toEqual(order(recovered.placement))
  const first = makeRoomScene(game, legacyRoom, recovered.revision, scripts)
  if (!first.ok) throw new Error(first.message)
  const firstScene = join(game, first.scene.path)
  const edited = readFileSync(firstScene, 'utf8') + '\nwalk_speed = 120.0\n'
  writeFileSync(firstScene, edited)

  recovered.placement.props[0].x += 2
  const saved = saveRoom(game, legacyRoom, session, recovered.revision, recovered.placement, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(makeRoomScene(game, legacyRoom, recovered.revision, scripts).ok).toBe(false)
  const second = makeRoomScene(game, legacyRoom, saved.revision, scripts)
  if (!second.ok) throw new Error(second.message)
  expect([first.scene.version, second.scene.version]).toEqual([1, 2])
  expect(openRoom(game, legacyRoom).scene).toEqual(second.scene)
  expect(readFileSync(firstScene, 'utf8')).toBe(edited)
  const sceneMap = (path: string) => JSON.parse(readFileSync(join(game, path, '../map.json'), 'utf8'))
  expect(sceneMap(first.scene.path).props[0].x).toBe(7)
  expect(sceneMap(second.scene.path).props[0].x).toBe(9)
  expect(files.map((file) => readFileSync(join(registered, file)))).toEqual(before)
})

it('lets a new room keep, replace or clear its description without editing its source', () => {
  const text = '나루터에서 배를 기다린다. 소품 없음.'
  expect(createRoom(game, legacyRoom, 'port', [8, 9], '', false, text)).toEqual({ ok: true })
  const port = openRoom(game, 'port')
  expect(port.settings.description).toBe(text)
  const { passCheck, ...confirmed } = port.placement
  confirmed.tilesets = [{ name: roomTiles, upper: lava, lower: floor }]
  const saved = saveRoom(game, 'port', randomUUID(), port.revision, confirmed, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'port', saved.revision)).toMatchObject({ ok: true })
  const original = openRoom(game, 'port')
  for (const [name, description] of [['pier', undefined], ['shop', '과일을 파는 가게'], ['plain', '']] as const) {
    expect(createRoom(game, 'port', name, [10, 9], '', false, description)).toEqual({ ok: true })
    expect(openRoom(game, name).settings.description).toBe(description ?? text)
  }
  expect(openRoom(game, 'port').revision).toBe(original.revision)
  expect(openRoom(game, 'port').settings.description).toBe(text)
})

it('opens a one-step blank room in the maker list and registers the generated files', () => {
  const original = openRoom(game, legacyRoom)
  original.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, legacyRoom, randomUUID(), original.revision, original.placement, false)).toMatchObject({ ok: true })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 129])).toMatchObject({ ok: false })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 9])).toEqual({ ok: true })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8])).toMatchObject({ ok: false })

  const now = new Date().toISOString()
  const maker = getMake(createMakeStore(game), 'new_room', now)
  expect(maker?.fileProblem).toBeNull()
  expect(maker?.job.steps.map((step) => step.id)).toEqual(['05-map'])
  const todo = makeEntries('g', game, () => null, now, false, () => null).find((entry) => entry.char === 'new_room')
  expect(todo).toMatchObject({ place: 'todo', item: { group: 'review', task: '아직 게임에 넣지 않음 · 방 편집에서 게임에 넣으세요' } })
  expect(assetOverview('g', game, () => null, now).makes).toContainEqual(expect.objectContaining({ char: 'new_room', kind: 'map' }))
  const room = openRoom(game, 'new_room')
  expect(room.settings.props).toEqual(['draft_cave_rock'])
  expect(room.settings.tilesets).toEqual([roomTiles])
  expect(room.placement.tilesets).toEqual(original.placement.tilesets)
  expect(room.placement).toMatchObject({
    size: [8, 9], terrain: Array.from({ length: 9 }, () => Array(8).fill(floor)),
    pass: Array(9).fill('........'), actors: [], props: [], exits: [], passEdits: []
  })
  expect(room.placement.walls.flat().every((cell) => cell === null)).toBe(true)
  expect(room.placement).not.toHaveProperty('terrainEdits')
  expect(room.placement.passCheck).toBe('needed')
  expect(existsSync(registeredRoomPath(game, 'new_room'))).toBe(false)
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: false, message: '지형의 통행을 먼저 확인하세요.' })
  const { passCheck, ...confirmed } = room.placement
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, confirmed, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true, room: { revision: openRoom(game, 'new_room').revision } })
  const registered = registeredRoomPath(game, 'new_room')
  const map = JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8'))
  expect(map).toMatchObject({ version: 2, pass: room.placement.pass })
  expect(map).not.toHaveProperty('passCheck')
  expect(existsSync(join(registered, 'map-ground.png'))).toBe(true)
  expect(existsSync(join(registered, 'map-preview.png'))).toBe(true)
  expect(openRoom(game, 'new_room').inGame).toBe(true)
})

it('returns the current placement and its matching revision after a concurrent edit during registration', () => {
  openRoom(game, legacyRoom)
  expect(createRoom(game, legacyRoom, 'new_room', [8, 9]).ok).toBe(true)
  const initial = openRoom(game, 'new_room')
  const { passCheck, ...confirmed } = initial.placement
  confirmed.tilesets = [{ name: roomTiles, upper: lava, lower: floor }]
  confirmed.props.push({ name: 'extra_rock', x: 2, y: 2 })
  const session = randomUUID()
  const saved = saveRoom(game, 'new_room', session, initial.revision, confirmed, true)
  if (!saved.ok) throw new Error(saved.message)
  const replace = vi.spyOn(transfer, 'registerMake').mockImplementationOnce((game, name) => {
    const result = registerMake(game, name)
    if (result.ok) {
      const external = readPlacement(game, name)
      external.props[0].x = 5
      writeJsonAtomic(placementPath(game, name), external)
    }
    return result
  })
  try {
    const result = publishRoom(game, 'new_room', saved.revision)
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, room: { registered: true, inGame: false,
      placement: { props: [{ x: 5, y: 2 }] } } })
    if (!result.ok || !('room' in result)) throw new Error('등록 뒤 작업 파일을 다시 읽어야 합니다.')
    const after = result.room
    expect(after.revision).toBe(openRoom(game, 'new_room').revision)
    const next = { ...after.placement, props: [...after.placement.props, { name: 'extra_rock', x: 6, y: 2 }] }
    expect(saveRoom(game, 'new_room', session, after.revision, next, false).ok).toBe(true)
    expect(readPlacement(game, 'new_room').props.map(({ x }) => x)).toEqual([5, 6])
    const published = JSON.parse(readFileSync(join(registeredRoomPath(game, 'new_room'), 'map.json'), 'utf8'))
    expect(published.props[0].x).toBe(2)
  } finally { replace.mockRestore() }
})

it('allows reading overlapping legacy exits but validates scene creation, saving, and repair recovery', () => {
  const initial = openRoom(game, legacyRoom)
  const exits: RoomPlacement['exits'] = [{ id: 'north', cell: [2, 2] }, { id: 'east', cell: [2, 2] }]
  const path = placementPath(game, legacyRoom)
  writeJsonAtomic(path, { ...initial.placement, exits })
  const original = readFileSync(path)
  const room = openRoom(game, legacyRoom)
  expect(room.placement.exits).toEqual(exits)
  expect(readFileSync(path)).toEqual(original)
  const session = randomUUID()
  expect(saveRoom(game, legacyRoom, session, room.revision, room.placement, false).ok).toBe(false)
  expect(makeRoomScene(game, legacyRoom, room.revision, resolve('../godot/addons/workbench_play')).ok).toBe(false)
  const repaired = { ...room.placement, exits: exits.slice(1) }
  const draft = keepRoomDraft(game, legacyRoom, session, repaired, room.placement)
  const reopened = openRoom(game, legacyRoom, draft)
  expect(reopened.placement.exits).toEqual(exits.slice(1))
  expect(readPlacement(game, legacyRoom).exits).toEqual(exits.slice(1))
  expect(existsSync(join(game, draft))).toBe(false)
})

it.each([
  { use: 'saved', moved: false, occupied: false },
  { use: 'mine', moved: false, occupied: false },
  { use: 'saved', moved: true, occupied: false },
  { use: 'mine', moved: true, occupied: false },
  { use: 'saved', moved: true, occupied: true },
  { use: 'mine', moved: true, occupied: true }
] as const)('asks which exit to keep when two windows repair the same old cell ($use, moved: $moved, occupied: $occupied)', ({ use, moved, occupied }) => {
  const initial = openRoom(game, legacyRoom)
  const exits: RoomPlacement['exits'] = [{ id: 'north', cell: [2, 2] }, { id: 'east', cell: [2, 2] }]
  writeJsonAtomic(placementPath(game, legacyRoom), { ...initial.placement, exits })
  const first = openRoom(game, legacyRoom)
  const second = openRoom(game, legacyRoom)
  const savedExits = exits.slice(0, 1)
  if (occupied) savedExits.push({ id: 'south', cell: [3, 2] })
  const saved = { ...first.placement, exits: savedExits }
  const mine = paintRoomTerrain({
    ...second.placement, exits: [{ ...exits[1], cell: moved ? [3, 2] : exits[1].cell }]
  }, [[0, 0]], lava)
  expect(saveRoom(game, legacyRoom, randomUUID(), first.revision, saved, false).ok).toBe(true)
  const session = randomUUID()
  const draft = keepRoomDraft(game, legacyRoom, session, mine, second.placement)
  expect(saveRoom(game, legacyRoom, session, second.revision, mine, false).ok).toBe(false)

  const restored = openRoom(game, legacyRoom, draft)
  expect(restored.placement.exits).toEqual(saved.exits)
  expect(readPlacement(game, legacyRoom).exits).toEqual(saved.exits)
  expect(restored.placement.terrain[0][0]).toBe(lava)
  expect(existsSync(join(game, draft))).toBe(true)
  expect(restored.recovery?.conflicts).toEqual([expect.objectContaining({
    id: 'exit-cell:2,2', saved: occupied ? 'north · south · 칸 3, 2' : 'north', mine: moved ? 'east · 칸 3, 2' : 'east'
  })])

  const resolved = openRoom(game, legacyRoom, draft, undefined, { revision: restored.revision, id: 'exit-cell:2,2', use })
  expect(resolved.placement.exits).toEqual(use === 'saved' ? saved.exits : mine.exits)
  expect(readPlacement(game, legacyRoom).exits).toEqual(resolved.placement.exits)
  expect(resolved.placement.terrain[0][0]).toBe(lava)
  expect(existsSync(join(game, draft))).toBe(false)
})

it('preserves v1 pass confirmation while moving a prop and reading the room again', () => {
  const source = join(registeredRoomPath(game, legacyRoom), 'map.json')
  writeJsonAtomic(source, { ...JSON.parse(readFileSync(source, 'utf8')), shadowPalette: ['#101820'], wallShades: [] })
  const before = readFileSync(source)
  const session = randomUUID()
  const { placement, revision } = openRoom(game, legacyRoom)
  const prop = placement.props[0]
  expect(placement.terrains.every((terrain) => terrain.pass === 'walk')).toBe(true)
  expect(placement.pass[prop.y][prop.x]).toBe('#')
  expect(placement.passCheck).toBe('needed')
  expect(publishRoom(game, legacyRoom, revision)).toMatchObject({ ok: false, message: '지형의 통행을 먼저 확인하세요.' })
  placement.props[0].x = 2
  expect(saveRoom(game, legacyRoom, session, revision, placement, false)).toMatchObject({ ok: true })
  const again = openRoom(game, legacyRoom)
  expect(again.originalPreview).toMatch(/^data:image\/png;base64,/)
  expect(again.placement).toMatchObject({ passCheck: 'needed', props: [{ ...placement.props[0] }, ...placement.props.slice(1)] })
  const { passCheck, ...confirmed } = again.placement
  expect(saveRoom(game, legacyRoom, session, again.revision, confirmed, false)).toMatchObject({ ok: false })
  expect(saveRoom(game, legacyRoom, session, again.revision, confirmed, true)).toMatchObject({ ok: true })
  const checked = openRoom(game, legacyRoom)
  expect(checked.placement).not.toHaveProperty('passCheck')
  expect(publishRoom(game, legacyRoom, checked.revision)).toMatchObject({ ok: false, message: blocked })
  expect(openRoom(game, legacyRoom).revision).toBe(checked.revision)
  expect(readFileSync(join(registeredRoomPath(game, legacyRoom), 'map.json'))).toEqual(before)
})

it('keeps both edits when another window or agent changes the room', () => {
  const first = openRoom(game, legacyRoom)
  const second = openRoom(game, legacyRoom)
  first.placement.props[0].x = 3
  second.placement.terrain[0][1] = lava
  expect(saveRoom(game, legacyRoom, randomUUID(), first.revision, first.placement, false)).toMatchObject({ ok: true })
  const backup = saveRoom(game, legacyRoom, randomUUID(), second.revision, second.placement, false)
  expect(backup).toMatchObject({ ok: false, message: expect.stringContaining('다른 창이나 파일') })
  expect(readPlacement(game, legacyRoom).props[0].x).toBe(3)
  if (backup.ok) throw new Error('The stale edit was accepted')
  expect(JSON.parse(readFileSync(join(game, backup.draft), 'utf8'))).toEqual(second.placement)
  const third = openRoom(game, legacyRoom)
  expect(third.drafts).toContain(backup.draft)

  const agent = structuredClone(third.placement)
  agent.props[0].x = 4
  writeJsonAtomic(placementPath(game, legacyRoom), agent)
  third.placement.props[0].x = 5
  const rejected = saveRoom(game, legacyRoom, randomUUID(), third.revision, third.placement, false)
  expect(rejected.ok).toBe(false)
  expect(readPlacement(game, legacyRoom)).toEqual(agent)
  if (rejected.ok) throw new Error('The agent edit was overwritten')
  expect(JSON.parse(readFileSync(join(game, rejected.draft), 'utf8'))).toEqual(third.placement)
})

it('keeps work and rejects a stale save if the game map changes', () => {
  const room = openRoom(game, legacyRoom)
  const file = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const external = JSON.parse(readFileSync(file, 'utf8'))
  external.terrain[0][1] = lava
  writeJsonAtomic(file, external)
  room.placement.props[0].x = 2
  const result = saveRoom(game, legacyRoom, randomUUID(), room.revision, room.placement, false)
  expect(result).toMatchObject({ ok: false, message: expect.stringContaining('다른 창이나 파일') })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(external)
  if (result.ok) throw new Error('The game map change was missed')
  expect(JSON.parse(readFileSync(join(game, result.draft), 'utf8'))).toEqual(room.placement)
})

const blocked = '이 방의 등록 기록이 없습니다. 이 방으로 새 방을 만들면 새 이름으로 게임에 넣을 수 있습니다.'

it('keeps the registered card when opening an old room creates its work folder', () => {
  openRoom(game, legacyRoom)
  const overview = assetOverview('g', game, () => null)
  expect(overview.makes.find((row) => row.char === legacyRoom)).toBeUndefined()
  expect(overview.registered).toContainEqual(expect.objectContaining({
    name: legacyRoom, made: true
  }))
})

it('still opens a room when one draft is unreadable', () => {
  const { placement } = openRoom(game, legacyRoom)
  const next = paintRoomTerrain(placement, [[0, 0]], lava)
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), next, placement)
  writeFileSync(join(game, draft), '{')
  expect(openRoom(game, legacyRoom).drafts).toContain(draft)
  expect(() => openRoom(game, legacyRoom, draft)).toThrow()
})

it('carries available tilesets into a new room made before the old room was linked', () => {
  expect(openRoom(game, legacyRoom).unlinked).toContain(roomTiles)
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  expect(room.placement.tilesets).toEqual([])
  expect(room.tiles[roomTiles]).toBeDefined()
  room.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, 'new_room', randomUUID(), room.revision, room.placement, false)).toMatchObject({ ok: true })
  expect(openRoom(game, 'new_room').placement.tilesets).toEqual(room.placement.tilesets)
})

function registerNewRoom() {
  const source = openRoom(game, legacyRoom)
  source.placement.tilesets = [{ name: roomTiles, upper: lava, lower: floor }]
  const { passCheck, ...confirmed } = source.placement
  expect(saveRoom(game, legacyRoom, randomUUID(), source.revision, confirmed, true)).toMatchObject({ ok: true })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: true })
  return registeredRoomPath(game, 'new_room')
}

it('publishes quarter sides from the game setting and restores the exact original files at zero', () => {
  const tileFile = join(registeredRoomPath(game, roomTiles), 'tileset.json')
  const quarterSides = { left: 70, right: 45, drop: 1 }
  writeJsonAtomic(tileFile, { ...JSON.parse(readFileSync(tileFile, 'utf8')), quarterSides })
  const dir = registerNewRoom()
  const hashes = () => ['map.json', 'map-ground.png', 'map-preview.png'].map(file => sha256File(join(dir, file)))
  const original = hashes()
  const store = productionSettings(game)
  const publish = (thickness: number) => {
    expect(saveGameMake(store, 'quarter', 16, null, thickness)).toEqual({ ok: true })
    const opened = openRoom(game, 'new_room')
    expect(opened.inGame).toBe(false)
    expect(publishRoom(game, 'new_room', opened.revision)).toMatchObject({ ok: true, room: { inGame: true } })
  }
  const loader = join(game, 'addons/workbench_play/map.gd')
  mkdirSync(dirname(loader), { recursive: true })
  writeFileSync(loader, readFileSync(join(addonScripts, 'map.gd'), 'utf8').replace(/^const QUARTER_FLOOR_API := .*\n/m, ''))
  publish(3)
  const map = JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8'))
  expect(map.ground).toMatchObject({ size: [128, 67], floor: { thickness: 3, styles: { [floor]: quarterSides } } })
  expect(PNG.sync.read(readFileSync(join(dir, 'map-ground.png'))).height).toBe(67)
  expect(readMapOutput(map, openRoom(game, 'new_room').settings)).toBeTruthy()
  publish(0)
  expect(hashes()).toEqual(original)
})

it('keeps the floor metadata with the registered ground in a trial scene while tilesets are unlinked', () => {
  const tile = join(registeredRoomPath(game, roomTiles), 'tileset.json')
  writeJsonAtomic(tile, { ...JSON.parse(readFileSync(tile, 'utf8')), quarterSides: { left: 70, right: 45, drop: 1 } })
  expect(saveGameMake(productionSettings(game), 'quarter', 16, null, 3)).toEqual({ ok: true })
  const folder = registerNewRoom()
  const groundFile = 'map-ground.png'
  const installedMap = JSON.parse(readFileSync(join(folder, 'map.json'), 'utf8'))
  expect(installedMap.ground.floor).toMatchObject({ thickness: 3 })
  const room = openRoom(game, 'new_room')
  expect(saveRoom(game, 'new_room', randomUUID(), room.revision, { ...room.placement, tilesets: [] }, false)).toMatchObject({ ok: true })
  const unlinked = openRoom(game, 'new_room')
  expect(unlinked.unlinked).toContain(roomTiles)
  expect(unlinked.originalGround?.floor).toEqual(installedMap.ground.floor)
  const scene = makeRoomScene(game, 'new_room', unlinked.revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  const sceneFolder = join(game, dirname(scene.scene.path))
  const sceneMap = JSON.parse(readFileSync(join(sceneFolder, 'map.json'), 'utf8'))
  expect(readMapOutput(sceneMap, unlinked.settings)).toMatchObject({ ground: installedMap.ground })
  expect(PNG.sync.read(readFileSync(join(sceneFolder, groundFile))).data)
    .toEqual(PNG.sync.read(readFileSync(join(folder, groundFile))).data)
})

function installSmoothTiles() {
  const folder = registeredRoomPath(game, roomTiles)
  const files = tilesetFiles({ view: 'quarter' })
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(folder, file), bytes)
  const meta = { ...JSON.parse(files['tileset.json'].toString()), materials: { upper: lava, lower: floor } }
  writeJsonAtomic(join(folder, 'tileset.json'), { ...meta, display: 'smooth', light: Array.from({ length: 2048 }, (_, i) => i % 33 - 16) })
  return () => writeJsonAtomic(join(folder, 'tileset.json'), meta)
}

it('keeps the smooth flag with the registered ground in a trial scene while tilesets are unlinked', () => {
  installSmoothTiles()
  registerNewRoom()
  const room = openRoom(game, 'new_room')
  expect(saveRoom(game, 'new_room', randomUUID(), room.revision, { ...room.placement, tilesets: [] }, false)).toMatchObject({ ok: true })
  const unlinked = openRoom(game, 'new_room')
  expect(unlinked.originalGround?.display).toBe('smooth')
  const scene = makeRoomScene(game, 'new_room', unlinked.revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  expect(JSON.parse(readFileSync(join(game, dirname(scene.scene.path), 'map.json'), 'utf8')).ground.display).toBe('smooth')
})

it('follows the tileset between smooth and pixel, and offers a smooth room that an older app baked without the flag again', () => {
  const usePixelTiles = installSmoothTiles()
  const folder = registerNewRoom()
  const mapFile = join(folder, 'map.json')
  const readMap = () => JSON.parse(readFileSync(mapFile, 'utf8'))
  const publish = () => expect(publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)).toMatchObject({ ok: true, room: { inGame: true } })
  const lit = sha256File(join(folder, 'map-ground.png'))
  expect(readMap().ground.display).toBe('smooth')
  usePixelTiles()
  publish()
  expect(readMap().ground).not.toHaveProperty('display')
  expect(sha256File(join(folder, 'map-ground.png'))).not.toBe(lit)
  installSmoothTiles()
  publish()
  expect(readMap().ground.display).toBe('smooth')
  expect(sha256File(join(folder, 'map-ground.png'))).toBe(lit)
  // The older app writes the same material hashes and leaves the flag out.
  const { display, ...ground } = readMap().ground
  writeJsonAtomic(mapFile, { ...readMap(), ground })
  const opened = openRoom(game, 'new_room')
  expect(opened.changedMaterials ?? []).toEqual([])
  expect(opened.inGame).toBe(false)
})

it('gives a room put in the game by 확정하고 게임에 넣기 its scene for exits at once (walk check G2)', async () => {
  registerNewRoom()
  const scene = join(game, 'generated/rooms/new_room/published.tscn')
  expect(existsSync(scene)).toBe(false)
  // The fixture's make has only the room step, which the generic registration sends to the room editor: stand in for it.
  vi.spyOn(transfer, 'registerMake').mockReturnValueOnce({ ok: true })
  const finished = await finishMake('g', 'new_room')
  expect(finished, JSON.stringify(finished)).toEqual({ ok: true })
  expect(readFileSync(scene, 'utf8')).toContain(`map_folder = "res://${relative(game, registeredRoomPath(game, 'new_room'))}"`)
})

it('marks a room whose game copy is still the layout draft with nothing placed (W60d)', () => {
  const registered = registerNewRoom()
  const opened = openRoom(game, 'new_room')
  const draft = opened.inGameDraft?.props
  if (!draft) throw new Error('The draft is not marked')
  expect(samePreviewProps(draft, opened.placement.props)).toBe(true)
  // A prop moved, removed or added since the draft went in opens the publish dialog again (W60d review 2).
  const props = [{ name: 'rock', x: 1, y: 1 }, { name: 'rock', x: 3, y: 2, order: 1 }]
  expect(samePreviewProps(props, props.map((prop) => ({ ...prop })))).toBe(true)
  expect(samePreviewProps(props, [{ ...props[0], x: 2 }, props[1]])).toBe(false)
  expect(samePreviewProps(props, props.slice(1))).toBe(false)
  expect(samePreviewProps(draft, [...draft, props[0]])).toBe(false)
  const file = join(registered, 'map.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), exits: [{ id: 'door', cell: [1, 1] }] }))
  expect(openRoom(game, 'new_room').inGameDraft).toBeUndefined()
})

it('refreshes the preview of a published room after an aixel actor graphic changes', () => {
  const registered = registerNewRoom()
  const room = openRoom(game, 'new_room')
  room.placement.actors = [{ asset: 'knight', at: [3, 3], scale: 1, tag: 'npc', order: 1 }]
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, room.placement, false)
  if (!saved.ok) throw new Error('방 배치를 저장하지 못했습니다.')
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })

  const preview = join(registered, 'map-preview.png')
  const before = readFileSync(preview)
  const actorFolder = registeredRoomPath(game, 'knight')
  for (const file of readdirSync(actorFolder).filter((name) => name.endsWith('.png'))) {
    const path = join(actorFolder, file)
    const image = PNG.sync.read(readFileSync(path))
    for (let i = 0; i < image.data.length; i += 4) image.data[i] ^= 255
    writeFileSync(path, PNG.sync.write(image))
  }

  const current = openRoom(game, 'new_room')
  expect(current).toMatchObject({ inGame: true, changedMaterials: [] })
  const material = { asset: 'knight', kind: 'character' } as const
  const targets = findAixelRooms(game, [material])
  expect(targets).toMatchObject([{ name: 'new_room', unchecked: true }])
  expect(refreshAixelRoom(game, targets[0], false)).toMatchObject({ ok: false })
  expect(refreshAixelRoom(game, targets[0], true)).toMatchObject({ ok: true })
  expect(readFileSync(preview).equals(before)).toBe(false)

  const version = saveRoomVersion(game, 'new_room', openRoom(game, 'new_room').revision)
  if (!version.ok) throw new Error(version.message)
  const number = version.versions.versions[0].version
  recordRoomInGame(game, 'new_room', number)
  noteRoomCheck(game, 'new_room', number, { tried: 'ok' })
  expect(findAixelRooms(game, [material])).toMatchObject([{ name: 'new_room', unchecked: false }])

  const placed = findAixelRooms(game, [], 'knight').find(({ name }) => name === 'new_room')!
  expect(placed).toMatchObject({ count: 1 })
  expect(scaleAixelRoomActors(game, placed, 'knight', 1.5)).toMatchObject({ ok: true })
  const actor = { asset: 'knight', at: [3, 3], scale: 1.5, tag: 'npc', order: 1 }
  expect(readPlacement(game, 'new_room').actors).toEqual([actor])
  expect(JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8')).actors).toEqual([actor])
  expect(findAixelRooms(game, [material])).toMatchObject([{ name: 'new_room', unchecked: true }])
})

it.each(['legacy', 'unrecorded'])('refreshes a %s room preview when only the outside floor changes', (previous) => {
  const loader = join(game, 'addons/workbench_play/map.gd')
  const script = readFileSync(loader, 'utf8')
  writeFileSync(loader, script.replace(/^const OUTSIDE_API := .*\n/m, ''))
  const registered = registerNewRoom()
  const file = join(registered, 'map.json')
  const { previewOutsideApi, ...legacyMap } = JSON.parse(readFileSync(file, 'utf8'))
  expect(previewOutsideApi).toBe(0)
  if (previous === 'unrecorded') {
    const maker = join(game, 'art/make/new_room')
    writeJsonAtomic(file, legacyMap)
    writeJsonAtomic(join(maker, 'map.json'), legacyMap)
    const recordFile = join(maker, 'registered-v2.json')
    const record = JSON.parse(readFileSync(recordFile, 'utf8'))
    record.files['map.json'].sha256 = sha256File(file)
    writeJsonAtomic(recordFile, record)
    expect(registrationPreview(game, 'new_room')?.state).toBe('current')
  }
  const oldPreview = readFileSync(join(registered, 'map-preview.png'))
  writeFileSync(loader, script)
  const room = openRoom(game, 'new_room')
  expect(room.outsideFloor).toBe(true)
  expect(room.inGame).toBe(true)
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: true, room: { inGame: true } })
  expect(JSON.parse(readFileSync(file, 'utf8')).previewOutsideApi).toBe(OUTSIDE_API)
  const preview = PNG.sync.read(readFileSync(join(registered, 'map-preview.png')))
  const ground = PNG.sync.read(readFileSync(join(registered, 'map-ground.png')))
  const stage = roomOutsideFloor(ground, room.placement, ground, 0, 0, ground.width, ground.height, true)
  expect(preview.data.equals(PNG.sync.read(oldPreview).data)).toBe(false)
  expect(preview.data.equals(stage.data)).toBe(true)
  const recordFile = join(game, 'art/make/new_room/registered-v2.json')
  const record = readFileSync(recordFile)
  expect(publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)).toMatchObject({ ok: true })
  expect(readFileSync(recordFile)).toEqual(record)
})

function filesUnder(dir: string): Record<string, string> {
  return Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [path, sha256File(path)]
    }))
}

it.each(['map-ground.png', 'map-preview.png', 'map.json'])('blocks registration after room export stops before replacing %s', (interruptedFile) => {
  const registered = registerNewRoom()
  const before = filesUnder(registered)
  const room = openRoom(game, 'new_room')
  room.placement.terrain[0][1] = lava
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, room.placement, false)
  if (!saved.ok) throw new Error(saved.message)
  const destination = join(game, 'art/make/new_room', interruptedFile)
  beforeRename.fault = (file) => { if (file === destination) throw new Error('simulated interrupted export') }
  try {
    expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: false, message: expect.stringContaining('simulated interrupted export') })
  } finally {
    beforeRename.fault = undefined
  }
  expect(registerMake(game, 'new_room')).toMatchObject({ ok: false })
  expect(filesUnder(registered)).toEqual(before)
  const retry = publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)
  expect(retry).toMatchObject({ ok: true })
  expect(JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8')).terrain[0][1]).toBe(lava)
})

it('rejects a prepared registration after its rendered tileset changes and records the redrawn hash on retry', () => {
  const registered = registerNewRoom()
  const before = filesUnder(registered)
  const room = openRoom(game, 'new_room')
  room.placement.terrain[0][1] = lava
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, room.placement, false)
  if (!saved.ok) throw new Error(saved.message)
  const interrupted = vi.spyOn(transfer, 'registerMake').mockReturnValueOnce({ ok: false, message: 'interrupted before registration' })
  try {
    expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: false })
  } finally {
    interrupted.mockRestore()
  }
  expect(filesUnder(registered)).toEqual(before)
  const maker = join(game, 'art/make/new_room')
  const prepared = JSON.parse(readFileSync(join(maker, 'map.json'), 'utf8'))
  expect(prepared.materialRevisions.tilesets[roomTiles]).toMatch(/^[a-f0-9]{64}$/)
  expect(registrationPreview(game, 'new_room')?.state).toBe('update')
  const path = join(registeredRoomPath(game, roomTiles), 'tiles.png')
  const atlas = PNG.sync.read(readFileSync(path))
  for (let i = 0; i < atlas.data.length; i += 4) atlas.data[i] ^= 255
  writeFileSync(path, PNG.sync.write(atlas))

  expect(registerMake(game, 'new_room')).toMatchObject({ ok: false, message: expect.stringContaining('방을 다시 그리세요') })
  expect(filesUnder(registered)).toEqual(before)
  expect(publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)).toMatchObject({ ok: true })
  const published = JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8'))
  const record = JSON.parse(readFileSync(join(maker, 'registered-v2.json'), 'utf8'))
  expect(published.materialRevisions).not.toEqual(prepared.materialRevisions)
  expect(record.roomMaterials).toEqual(published.materialRevisions)
})

it('redraws the ground from the changed installed tileset even when an older finished maker copy exists', () => {
  copyFinishedRoomTiles(resolve('.'), game)
  const registered = registerNewRoom()
  const before = readFileSync(join(registered, 'map-ground.png'))
  const path = join(registeredRoomPath(game, roomTiles), 'tiles.png')
  const atlas = PNG.sync.read(readFileSync(path))
  for (let i = 0; i < atlas.data.length; i += 4) atlas.data[i] ^= 255
  writeFileSync(path, PNG.sync.write(atlas))
  const room = openRoom(game, 'new_room')
  expect(room.changedMaterials).toEqual([{ kind: 'tileset', name: roomTiles }])
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: true, room: { changedMaterials: [] } })
  expect(readFileSync(join(registered, 'map-ground.png'))).not.toEqual(before)
})

it('requires a new room render when a tileset changes while output replacement awaits approval', () => {
  const registered = registerNewRoom()
  const before = filesUnder(registered)
  const recordFile = join(game, 'art/make/new_room/registered-v2.json')
  const record = JSON.parse(readFileSync(recordFile, 'utf8'))
  delete record.files['map-ground.png']
  record.preservedLegacyPaths = ['map-ground.png']
  writeJsonAtomic(recordFile, record)

  const first = publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)
  if (first.ok || !first.revision || !first.approval) throw new Error(JSON.stringify(first))
  expect(first.approval.phase).toBe('prepared')
  const path = join(registeredRoomPath(game, roomTiles), 'tiles.png')
  const atlas = PNG.sync.read(readFileSync(path))
  for (let i = 0; i < atlas.data.length; i += 4) atlas.data[i] ^= 255
  writeFileSync(path, PNG.sync.write(atlas))

  const stale = publishRoom(game, 'new_room', first.revision, undefined, first.approval)
  expect(stale).toMatchObject({ ok: false, message: expect.stringContaining('재료가 다시 바뀌었습니다') })
  expect(filesUnder(registered)).toEqual(before)

  const refreshed = publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)
  if (refreshed.ok || !refreshed.revision || !refreshed.approval) throw new Error(JSON.stringify(refreshed))
  expect(refreshed.approval.token).not.toBe(first.approval.token)
  expect(publishRoom(game, 'new_room', refreshed.revision, undefined, refreshed.approval)).toMatchObject({
    ok: true, room: { changedMaterials: [] }
  })
})

it('establishes a material baseline when manually republishing an older v2 room with the same layout', () => {
  const registered = registerNewRoom()
  const folder = join(game, 'art/make/new_room')
  const map = JSON.parse(readFileSync(join(folder, 'map.json'), 'utf8'))
  delete map.materialRevisions
  for (const path of [folder, registered]) writeJsonAtomic(join(path, 'map.json'), map)
  const recordFile = join(folder, 'registered-v2.json')
  const record = JSON.parse(readFileSync(recordFile, 'utf8'))
  delete record.roomMaterials
  record.files['map.json'].sha256 = sha256File(join(registered, 'map.json'))
  writeJsonAtomic(recordFile, record)
  const room = openRoom(game, 'new_room')
  expect(room.inGame).toBe(true)
  expect(room.changedMaterials).toEqual([])
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: true })
  expect(JSON.parse(readFileSync(recordFile, 'utf8')).roomMaterials.tilesets[roomTiles]).toMatch(/^[a-f0-9]{64}$/)
  const atlas = join(registeredRoomPath(game, roomTiles), 'tiles.png')
  const image = PNG.sync.read(readFileSync(atlas))
  image.data[0] ^= 1
  writeFileSync(atlas, PNG.sync.write(image))
  expect(openRoom(game, 'new_room').changedMaterials).toEqual([{ kind: 'tileset', name: roomTiles }])
})

function saveRoomWithWalls(cells: [number, number][]) {
  copyWallRoom(resolve('.'), game)
  expect(createRoom(game, wallRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  expect(room.settings.wallSets ?? []).not.toContain('gray_wall')
  const { passCheck, ...confirmed } = room.placement
  const walls = resolveRoomWalls(paintRoomWalls(confirmed, cells, 'gray_wall', room.wallSets), room.wallSets, room.placement)
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, writeMapOutput(walls, roomFootprints(room.props)), true)
  if (!saved.ok) throw new Error(saved.message)
  return saved.revision
}

it('blocks a pending wall set added to the room with the wall tool', () => {
  saveRoomWithWalls([[3, 3]])
  const maker = join(game, 'art/make/gray_wall')
  cpSync(registeredRoomPath(game, 'gray_wall'), maker, { recursive: true })
  writeJsonAtomic(join(maker, 'spec.json'), { kind: 'wall', criteria: { description: '벽 세트' } })
  writeJsonAtomic(join(maker, 'status.json'), { steps: { '05-wall': { state: 'needs_review' } } })
  const room = openRoom(game, 'new_room')
  expect(room.materialBlockers).toContainEqual({ name: 'gray_wall', pending: true, message: '벽 세트 gray_wall이 아직 확정 전입니다.' })
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: false, message: expect.stringContaining('gray_wall이 아직 확정 전') })
})

it('lets go of a wall set nothing in the room uses, and asks for it again once it is painted (W184)', () => {
  saveRoomWithWalls([[3, 3], [4, 3]])
  const specFile = join(game, 'art/make/new_room/spec.json')
  const spec = JSON.parse(readFileSync(specFile, 'utf8'))
  writeJsonAtomic(specFile, { ...spec, map: { ...spec.map, wallSets: ['gray_wall'] } })
  const painted = openRoom(game, 'new_room')
  const chosen = painted.settings.wallSets ?? []
  expect(roomWallMaterials(chosen, painted.placement)).toEqual([{ name: 'gray_wall', cells: 2, faces: false }])
  const empty = resolveRoomWalls(paintRoomWalls(painted.placement, [[3, 3], [4, 3]], null, painted.wallSets), painted.wallSets, painted.placement)
  expect(roomWallMaterials(chosen, empty)).toEqual([{ name: 'gray_wall', cells: 0, faces: false }])
  const saved = saveRoom(game, 'new_room', randomUUID(), painted.revision, writeMapOutput(withoutWallSet(empty, 'gray_wall'), roomFootprints(painted.props)), false)
  if (!saved.ok) throw new Error(saved.message)
  const without = openRoom(game, 'new_room')
  expect(without.placement).toMatchObject({ wallSets: [], unusedWallSets: ['gray_wall'] })
  expect(roomWallMaterials(chosen, without.placement)).toEqual([])
  // The set may leave the game now: the room no longer asks for it.
  renameSync(registeredRoomPath(game, 'gray_wall'), join(game, 'gray_wall_away'))
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })
  expect(JSON.parse(readFileSync(join(registeredRoomPath(game, 'new_room'), 'map.json'), 'utf8'))).not.toHaveProperty('unusedWallSets')
  renameSync(join(game, 'gray_wall_away'), registeredRoomPath(game, 'gray_wall'))
  const again = openRoom(game, 'new_room')
  expect(roomWallMaterials(chosen, paintRoomWalls(again.placement, [[2, 2]], 'gray_wall', again.wallSets))).toEqual([{ name: 'gray_wall', cells: 1, faces: false }])
})

it('preserves independent legacy shadow fields when saving the layout and publishing the map', () => {
  const revision = saveRoomWithWalls([[7, 7]])
  expect(publishRoom(game, 'new_room', revision)).toMatchObject({ ok: true })
  const name = 'new_room'
  const registered = registeredRoomPath(game, name)
  const maker = join(game, 'art/make', name)
  const path = join(registered, 'map.json')
  const oldMap = { ...JSON.parse(readFileSync(path, 'utf8')), shadowPalette: ['#101820'], wallShades: [{ at: [1, 1], set: 'old', piece: 2 }] }
  writeJsonAtomic(path, oldMap)
  writeJsonAtomic(join(maker, 'map.json'), { ...oldMap, shadowPalette: ['#304050'],
    wallShades: [{ at: [3, 1], set: 'old', piece: 1 }] })
  const recordFile = join(maker, 'registered-v2.json')
  const record = JSON.parse(readFileSync(recordFile, 'utf8'))
  record.files['map.json'].sha256 = sha256File(path)
  writeJsonAtomic(recordFile, record)
  const before = readFileSync(path)

  const room = openRoom(game, name)
  expect(room).toMatchObject({ inGame: true, changedMaterials: [] })
  expect(room.placement).not.toHaveProperty('shadowPalette')
  expect(room.placement).not.toHaveProperty('wallShades')
  expect(readFileSync(path)).toEqual(before)
  const workFile = placementPath(game, name)
  const workShadows = { shadowPalette: ['#202830'], wallShades: [{ at: [2, 1], set: 'old', piece: 3 }] }
  writeJsonAtomic(workFile, { ...room.placement, ...workShadows })
  const loaded = openRoom(game, name)
  const saved = saveRoom(game, name, randomUUID(), loaded.revision, { ...loaded.placement, brightness: 90 }, false)
  if (!saved.ok) throw new Error(saved.message)
  const preserved = (file: string) => {
    const { shadowPalette, wallShades } = JSON.parse(readFileSync(file, 'utf8'))
    return { shadowPalette, wallShades }
  }
  expect(preserved(workFile)).toEqual(workShadows)
  expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: true })
  const publishedShadows = { shadowPalette: oldMap.shadowPalette, wallShades: oldMap.wallShades }
  expect(preserved(join(maker, 'map.json'))).toEqual(publishedShadows)
  expect(preserved(path)).toEqual(publishedShadows)
  expect(preserved(workFile)).toEqual(workShadows)
})

it('keeps a valid hand-picked wall piece in the working and published room', () => {
  copyWallRoom(resolve('.'), game)
  expect(createRoom(game, wallRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  const { passCheck, ...confirmed } = room.placement
  const painted = resolveRoomWalls(paintRoomWalls(confirmed, [[7, 7]], 'gray_wall', room.wallSets), room.wallSets, room.placement)
  expect(painted.wallPieces[7][7]).toBe(3)
  painted.wallPieces[7][7] = 0
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, painted, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(readPlacement(game, 'new_room').wallPieces[7][7]).toBe(0)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })
  expect(readPlacement(game, 'new_room').wallPieces[7][7]).toBe(0)
  const installed = JSON.parse(readFileSync(join(registeredRoomPath(game, 'new_room'), 'map.json'), 'utf8'))
  expect(installed.wallPieces[7][7]).toBe(0)
})

it('draws every wall and updates its height when the installed wall set loses a piece', () => {
  copyWallRoom(resolve('.'), game)
  const wall = registeredRoomPath(game, 'gray_wall')
  const path = join(wall, 'wall.json')
  const metadata = JSON.parse(readFileSync(path, 'utf8'))
  const oldHeight = metadata.high.height
  metadata.pieces.push({ index: 6, role: 'junction', mask: 85, atlas: [0, 0] })
  writeJsonAtomic(path, metadata)
  expect(createRoom(game, wallRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  const { passCheck, ...confirmed } = room.placement
  const cells: [number, number][] = [[3, 3], [3, 2], [3, 4], [2, 3], [4, 3]]
  const walls = resolveRoomWalls(paintRoomWalls(confirmed, cells, 'gray_wall', room.wallSets), room.wallSets, room.placement)
  expect(walls.wallPieces[3][3]).toBe(6)
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, writeMapOutput(walls, roomFootprints(room.props)), true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })
  metadata.pieces.pop()
  metadata.high.height -= 1
  writeJsonAtomic(path, metadata)
  const atlasPath = join(wall, 'walls.png')
  const before = PNG.sync.read(readFileSync(atlasPath))
  const after = new PNG({ width: before.width, height: before.height - 1 })
  PNG.bitblt(before, after, 0, 0, after.width, after.height, 0, 0)
  writeFileSync(atlasPath, PNG.sync.write(after))
  const reopened = openRoom(game, 'new_room')
  expect(reopened.changedMaterials).toEqual([{ kind: 'wall', name: 'gray_wall' }])
  const result = publishRoom(game, 'new_room', reopened.revision)
  if (!result.ok || !('room' in result)) throw new Error(JSON.stringify(result))
  const published = result.room
  expect(published.placement.wallSets).toEqual([{ name: 'gray_wall', height: oldHeight - 1, lowHeight: 8 }])
  expect(published.placement.wallPieces[3][3]).toBe(metadata.fallback)
  expect(roomWallSprites(published.placement, published.wallSets)).toHaveLength(5)
  expect(published.placement.pass[3][3]).toBe('#')
})

it.each([true, false])('updates automatic six-piece walls and keeps hand-picked pieces (old room: %s)', (legacyRoom) => {
  copyWallRoom(resolve('.'), game)
  const name = 'new_room'
  const path = join(registeredRoomPath(game, 'gray_wall'), 'wall.json')
  const metadata = JSON.parse(readFileSync(path, 'utf8'))
  expect(metadata.pieces).toHaveLength(6)
  expect(createRoom(game, wallRoom, name, [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, name)
  const { passCheck, ...confirmed } = room.placement
  const cells: [number, number][] = [[2, 2], [3, 2], [2, 1], [4, 4], [5, 4], [6, 6], [0, 5], [0, 6]]
  const placement = resolveRoomWalls(paintRoomWalls(confirmed, cells, 'gray_wall', room.wallSets), room.wallSets, confirmed)
  expect(placement.wallPieces[2][2]).toBe(3)
  expect(placement.wallPieces[4][4]).toBe(0)
  expect(placement.wallPieces[5][0]).toBe(1)
  placement.wallPieces[6][6] = 0
  const saved = saveRoom(game, name, randomUUID(), room.revision, placement, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: true })
  // An earlier editor had no hand-pick record.
  if (legacyRoom) {
    const legacy = readPlacement(game, name)
    Reflect.deleteProperty(legacy, 'wallPieceOverrides')
    writeJsonAtomic(placementPath(game, name), legacy)
  }
  for (const [index, [role, mask]] of wallRules.pieces.entries()) {
    if (index >= 6) metadata.pieces.push({ index, role, mask, atlas: [0, 0] })
  }
  writeJsonAtomic(path, metadata)
  const upgraded = openRoom(game, name)
  expect(publishRoom(game, name, upgraded.revision)).toMatchObject({ ok: true })
  const working = readPlacement(game, name)
  expect(working.wallPieceOverrides).toEqual([[6, 6]])
  const installed = JSON.parse(readFileSync(join(registeredRoomPath(game, name), 'map.json'), 'utf8'))
  for (const pieces of [working.wallPieces, installed.wallPieces]) {
    expect([pieces[2][2], pieces[4][4], pieces[5][0], pieces[2][3], pieces[6][6]]).toEqual([6, 8, 9, 4, 0])
  }
})

it('keeps a draft out of registration and Todo until the room exports change', () => {
  const registered = registerNewRoom()
  writeJsonAtomic(join(registered, 'memo.json'), { user: 'keep' })
  const room = openRoom(game, 'new_room')
  room.placement.terrain[0][1] = lava
  expect(saveRoom(game, 'new_room', randomUUID(), room.revision, room.placement, false)).toMatchObject({ ok: true })
  const before = filesUnder(game)
  const result = registerMake(game, 'new_room')
  expect(filesUnder(game)).toEqual(before)
  expect(result).toEqual({ ok: true })
  const entries = makeEntries('g', game, () => null, new Date().toISOString(), false, () => null)
  expect(entries.find((entry) => entry.char === 'new_room')).toMatchObject({ place: 'registered', item: null })
})

it('shows missing room file repair before restoring the registered file', () => {
  const registered = registerNewRoom()
  const saved = join(registered, 'saved-map.json')
  const destination = join(registered, 'map.json')
  renameSync(destination, saved)
  const room = openRoom(game, 'new_room')
  const before = filesUnder(game)
  const result = publishRoom(game, 'new_room', room.revision)
  expect(result).toMatchObject({ ok: false, registration: { state: 'repair' }, approval: { phase: 'existing' } })
  expect(filesUnder(game)).toEqual(before)
  expect(room.registered).toBe(true)
  if (result.ok || !result.approval) throw new Error('Expected repair approval')
  expect(publishRoom(game, 'new_room', room.revision, undefined, result.approval)).toMatchObject({
    ok: false, registration: { state: 'current' }, revision: expect.any(String)
  })
  expect(readFileSync(destination)).toEqual(readFileSync(saved))
  expect(publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)).toMatchObject({ ok: true })
})

it('reinstalls a missing registered room after searching the game, preserving a copy outside the game', async () => {
  const registered = registerNewRoom()
  const moved = join(dirname(game), 'moved-room')
  renameSync(registered, moved)
  const before = filesUnder(moved)
  const room = openRoom(game, 'new_room')
  expect(room.registered).toBe(true)
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: false, registration: { nextAction: 'find-registration' } })
  expect(await searchRegistration(game, 'new_room', 'start')).toMatchObject({ state: 'reinstall' })
  expect(registrationPreview(game, 'new_room')?.state).toBe('reinstall')
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: true, room: { inGame: true } })
  expect(filesUnder(moved)).toEqual(before)
  expect(readFileSync(join(registered, 'map.json'))).toEqual(readFileSync(join(moved, 'map.json')))
})

it('stages the visible stroke before another save replies and recovers it over the latest placement', () => {
  const session = randomUUID()
  const other = randomUUID()
  const room = openRoom(game, legacyRoom)
  const initial = structuredClone(room.placement)
  const first = structuredClone(initial)
  first.terrain[0][1] = lava
  const latest = structuredClone(first)
  latest.terrain[0][2] = lava
  keepRoomDraft(game, legacyRoom, session, first, initial)
  const draft = keepRoomDraft(game, legacyRoom, session, latest, initial)
  const saved = saveRoom(game, legacyRoom, session, room.revision, first, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(existsSync(join(game, draft))).toBe(true)
  expect(readPlacement(game, legacyRoom).terrain[0][2]).toBe(initial.terrain[0][2])

  const current = openRoom(game, legacyRoom)
  current.placement.terrain[0][1] = floor
  current.placement.props[0].x = 4
  expect(saveRoom(game, legacyRoom, other, current.revision, current.placement, false)).toMatchObject({ ok: true })
  expect(saveRoom(game, legacyRoom, session, saved.revision, latest, false)).toMatchObject({ ok: false, draft })

  const recovered = openRoom(game, legacyRoom, draft)
  expect(recovered.placement.terrain[0].slice(1, 3)).toEqual([floor, lava])
  expect(recovered.placement.props[0].x).toBe(4)
  expect(recovered.drafts).not.toContain(draft)
  expect(readPlacement(game, legacyRoom)).toEqual(recovered.placement)
})

it('records paint coordinates even when a stroke returns an old terrain to its original color', () => {
  const { placement } = openRoom(game, legacyRoom)
  expect(placement.terrainEdits).toBeUndefined()
  const first = paintRoomTerrain(placement, [[1, 0]], lava)
  const second = paintRoomTerrain(first, [[1, 0]], floor)
  expect(second.terrain[0][1]).toBe(floor)
  expect(second.terrainEdits).toEqual([{ x: 1, y: 0, terrain: floor }])
})

it('keeps only unsaved edits when a new stroke arrives after the previous write but before its reply', () => {
  const session = randomUUID()
  const room = openRoom(game, legacyRoom)
  const first = paintRoomTerrain(room.placement, [[1, 0]], lava)
  const path = keepRoomDraft(game, legacyRoom, session, first, room.placement)
  expect(saveRoom(game, legacyRoom, session, room.revision, first, false)).toMatchObject({ ok: true })

  const current = openRoom(game, legacyRoom)
  expect(current.drafts).not.toContain(path)
  const other = paintRoomTerrain(current.placement, [[1, 0]], floor)
  expect(saveRoom(game, legacyRoom, randomUUID(), current.revision, other, false)).toMatchObject({ ok: true })
  const second = paintRoomTerrain(first, [[2, 0]], lava)
  keepRoomDraft(game, legacyRoom, session, second, room.placement)

  expect(openRoom(game, legacyRoom, path).placement.terrain[0].slice(1, 3)).toEqual([floor, lava])
})

it('preserves earlier representative-room edits when recording the first explicit brush stroke', () => {
  const maker = join(game, 'art/make')
  for (const name of [legacyRoom, roomTiles]) {
    cpSync(resolve('../examples/sprite-lab/art/make', name), join(maker, name), { recursive: true })
  }
  const old = readPlacement(game, legacyRoom)
  expect(old.terrain[0].slice(1, 3)).toEqual([floor, floor])
  const original = { version: 1, terrain: structuredClone(old.terrain), terrains: old.terrains }
  writeJsonAtomic(join(maker, legacyRoom, '02-pixel/terrain.json'), original)
  old.terrain[0][1] = lava
  writeJsonAtomic(placementPath(game, legacyRoom), old)
  const room = openRoom(game, legacyRoom, undefined, readLegacyPaint)
  const painted = paintRoomTerrain(room.placement, [[2, 0]], floor)
  expect(saveRoom(game, legacyRoom, randomUUID(), room.revision, painted, false)).toMatchObject({ ok: true })
  expect(readPlacement(game, legacyRoom).terrainEdits).toEqual(expect.arrayContaining([
    { x: 1, y: 0, terrain: lava }, { x: 2, y: 0, terrain: floor }
  ]))
  original.terrain[0][2] = lava
  writeJsonAtomic(join(maker, legacyRoom, '02-pixel/terrain.json'), original)
  expect(readLegacyPaint(join(maker, legacyRoom))).toMatchObject({ terrainEdits: expect.arrayContaining([
    { x: 1, y: 0, terrain: lava }, { x: 2, y: 0, terrain: floor }
  ]) })
})

it('recovers implicit legacy terrain edits when reopening after the first publication', () => {
  openRoom(game, legacyRoom)
  cpSync(resolve('../examples/sprite-lab/art/make', roomTiles), join(game, 'art/make', roomTiles), { recursive: true })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8]).ok).toBe(true)
  const name = 'new_room'
  const { passCheck, ...old } = readPlacement(game, name)
  old.tilesets = [{ name: roomTiles, upper: lava, lower: floor }]
  const maker = join(game, 'art/make', name)
  writeJsonAtomic(join(maker, '02-pixel/terrain.json'), { version: 1, terrain: old.terrain, terrains: old.terrains })
  old.terrain[0][1] = lava
  writeJsonAtomic(placementPath(game, name), old)
  const before = openRoom(game, name, undefined, readLegacyPaint)
  const result = publishRoom(game, name, before.revision, readLegacyPaint)
  if (!result.ok || !('room' in result)) throw new Error(JSON.stringify(result))
  const painted = paintRoomTerrain(result.room.placement, [[2, 0]], lava)
  expect(saveRoom(game, name, randomUUID(), result.room.revision, painted, false).ok).toBe(true)
  expect(readPlacement(game, name).terrainEdits).toEqual([
    { x: 1, y: 0, terrain: lava }, { x: 2, y: 0, terrain: lava }
  ])
})

it('keeps conflicting cells until the user chooses and immediately recovers the other cells', () => {
  const room = openRoom(game, legacyRoom)
  const mine = paintRoomTerrain(room.placement, [[1, 0], [2, 0], [3, 0]], floor)
  const session = randomUUID()
  const draft = keepRoomDraft(game, legacyRoom, session, mine, room.placement)
  const other = paintRoomTerrain(room.placement, [[1, 0], [2, 0]], lava)
  expect(saveRoom(game, legacyRoom, randomUUID(), room.revision, other, false)).toMatchObject({ ok: true })
  expect(saveRoom(game, legacyRoom, session, room.revision, mine, false)).toMatchObject({ ok: false, draft })

  const recovered = openRoom(game, legacyRoom, draft)
  expect(readPlacement(game, legacyRoom).terrain[0].slice(1, 4)).toEqual([lava, lava, floor])
  expect(recovered.placement.terrainEdits).toContainEqual({ x: 3, y: 0, terrain: floor })
  expect(existsSync(join(game, draft))).toBe(true)
  expect(recovered.recovery?.conflicts).toMatchObject([
    { kind: 'terrain', x: 1, y: 0, saved: lava, mine: floor },
    { kind: 'terrain', x: 2, y: 0, saved: lava, mine: floor }
  ])
  const [first, second] = recovered.recovery!.conflicts
  const partial = openRoom(game, legacyRoom, draft, undefined, { revision: recovered.revision, id: first.id, use: 'saved' })
  expect(partial.recovery?.conflicts).toEqual([second])
  expect(existsSync(join(game, draft))).toBe(true)
  const newer = paintRoomTerrain(partial.placement, [[2, 0], [3, 0]], lava)
  expect(saveRoom(game, legacyRoom, randomUUID(), partial.revision, newer, false)).toMatchObject({ ok: true })
  expect(() => openRoom(game, legacyRoom, draft, undefined, { revision: partial.revision, id: second.id, use: 'mine' })).toThrow('다른 창이나 파일')
  const reopened = openRoom(game, legacyRoom, draft)
  expect(reopened.recovery?.conflicts).toEqual([second])
  const resolved = openRoom(game, legacyRoom, draft, undefined, { revision: reopened.revision, id: second.id, use: 'mine' })
  expect(readPlacement(game, legacyRoom).terrain[0].slice(1, 4)).toEqual([lava, floor, lava])
  expect(resolved.recovery).toBeUndefined()
  expect(existsSync(join(game, draft))).toBe(false)
})

it.each(['saved', 'mine'] as const)('lets the user keep %s when another window explicitly painted the inferred terrain', (use) => {
  const { placement, revision } = openRoom(game, legacyRoom)
  expect(placement.terrain[0][1]).toBe(floor)
  expect(placement.terrainEdits ?? []).not.toContainEqual({ x: 1, y: 0, terrain: floor })
  const mine = paintRoomTerrain(placement, [[1, 0]], lava)
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), mine, placement)
  const other = paintRoomTerrain(placement, [[1, 0]], floor)
  expect(saveRoom(game, legacyRoom, randomUUID(), revision, other, false)).toMatchObject({ ok: true })

  const recovered = openRoom(game, legacyRoom, draft)
  expect(recovered.recovery?.conflicts).toMatchObject([{ kind: 'terrain', x: 1, y: 0, saved: floor, mine: lava }])
  const picked = openRoom(game, legacyRoom, draft, undefined, {
    revision: recovered.revision, id: recovered.recovery!.conflicts[0].id, use
  })
  const terrain = use === 'saved' ? floor : lava
  expect(picked.recovery).toBeUndefined()
  expect(picked.placement.terrain[0][1]).toBe(terrain)
  expect(picked.placement.terrainEdits).toContainEqual({ x: 1, y: 0, terrain })
})

it('reports a conflicting pass brush value without overwriting it', () => {
  const { placement, revision } = openRoom(game, legacyRoom)
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), { ...placement, passEdits: [{ x: 2, y: 1, pass: 'walk' }] }, placement)
  const other = { ...placement, passEdits: [{ x: 2, y: 1, pass: 'block' as const }] }
  expect(saveRoom(game, legacyRoom, randomUUID(), revision, other, false)).toMatchObject({ ok: true })
  const recovered = openRoom(game, legacyRoom, draft)
  expect(recovered.placement.pass[1][2]).toBe('#')
  expect(recovered.recovery?.conflicts).toMatchObject([{ kind: 'pass', x: 2, y: 1, saved: 'block', mine: 'walk' }])
})

it.each([false, true])('recovers terrain and matches a moved prop after another prop is inserted (conflict: %s)', (conflicting) => {
  const { placement, revision } = openRoom(game, legacyRoom)
  const mine = paintRoomTerrain(placement, [[1, 0]], lava)
  const [rock, ...rest] = placement.props
  mine.props = [{ ...rock, x: 4 }, ...rest]
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), mine, placement)
  const added = { ...rock, x: 7, y: 7 }
  // The other prop can have the same asset name, so the unchanged rock must be matched by its placement.
  const inserted = conflicting ? { ...added, name: 'another_rock' } : added
  if (conflicting) {
    const spec = createMakeStore(game).readSpec(legacyRoom)
    if (spec?.kind !== 'map') throw new Error('Missing map spec')
    spec.map.props.push(inserted.name)
    writeJsonAtomic(join(game, 'art/make', legacyRoom, 'spec.json'), spec)
  }
  const latest = conflicting ? openRoom(game, legacyRoom).revision : revision
  const other = { ...placement, props: [inserted, conflicting ? { ...rock, x: 5 } : rock, ...rest] }
  expect(saveRoom(game, legacyRoom, randomUUID(), latest, other, false)).toMatchObject({ ok: true })

  const recovered = openRoom(game, legacyRoom, draft)
  expect(recovered.placement.terrain[0][1]).toBe(lava)
  expect(recovered.placement.props).toEqual([inserted, { ...rock, x: conflicting ? 5 : 4 }, ...rest])
  expect(existsSync(join(game, draft))).toBe(conflicting)
  if (!conflicting) return
  const [entry] = recovered.recovery!.conflicts
  expect(entry).toMatchObject({ kind: 'prop', name: rock.name, saved: [5, rock.y], mine: [4, rock.y] })
  const resolved = openRoom(game, legacyRoom, draft, undefined, { revision: recovered.revision, id: entry.id, use: 'mine' })
  expect(resolved.placement.props).toEqual([inserted, { ...rock, x: 4 }, ...rest])
})

it.each(['bat_cave', 'knight'])('keeps a replacement %s when recovering the removed actor', (asset) => {
  const initial = openRoom(game, legacyRoom)
  const knight: RoomPlacement['actors'][number] = {
    asset: 'knight', at: [100, 48], scale: 1, tag: 'player', order: roomNextOrder(initial.placement)
  }
  const save = (room: typeof initial, actors: RoomPlacement['actors']) => {
    expect(saveRoom(game, legacyRoom, randomUUID(), room.revision, { ...room.placement, actors }, false)).toMatchObject({ ok: true })
    return openRoom(game, legacyRoom)
  }
  const base = save(initial, [knight])
  const moved = { ...knight, at: [120, 60] as [number, number] }
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), { ...base.placement, actors: [moved] }, base.placement)
  // An older editor can reuse the removed placement's order for a different asset.
  const order = asset === 'bat_cave' ? knight.order : roomNextOrder(save(base, []).placement)
  const replacement: RoomPlacement['actors'][number] = { asset, at: [40, 40], scale: 1, tag: 'enemy', order }
  save(openRoom(game, legacyRoom), [replacement])

  const recovered = openRoom(game, legacyRoom, draft)
  expect(recovered.placement.actors).toEqual([replacement])
  const [entry] = recovered.recovery!.conflicts
  expect(entry).toMatchObject({ kind: 'placement', name: 'knight', saved: '빠짐', mine: 'knight · 120, 60 · 배율 1 · 꼬리표 player' })
  const resolved = openRoom(game, legacyRoom, draft, undefined, { revision: recovered.revision, id: entry.id, use: 'mine' })
  expect(resolved.placement.actors).toEqual([replacement, { ...moved, order: order + 1 }])
  expect(resolved.drafts).not.toContain(draft)
})

it('describes prop, foot and exit conflicts with the changed values', () => {
  const { placement, revision } = openRoom(game, legacyRoom)
  const [rock, ...props] = placement.props
  const base: RoomPlacement = { ...placement, feet: { knight: [30, 60] }, exits: [{ id: 'east', cell: [2, 2] }] }
  expect(saveRoom(game, legacyRoom, randomUUID(), revision, base, false)).toMatchObject({ ok: true })
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), {
    ...base, props: [{ ...rock, scale: 2 }, ...props], feet: { knight: [35, 65] },
    exits: [{ id: 'east', cell: [2, 2], openFrame: rock.name }]
  }, base)
  expect(saveRoom(game, legacyRoom, randomUUID(), openRoom(game, legacyRoom).revision, {
    ...base, props: [{ ...rock, scale: 3 }, ...props], feet: {},
    exits: [{ id: 'east', cell: [3, 2] }]
  }, false)).toMatchObject({ ok: true })

  expect(openRoom(game, legacyRoom, draft).recovery?.conflicts).toMatchObject([
    { name: rock.name, saved: `${rock.name} · 칸 ${rock.x}, ${rock.y} · 배율 3`, mine: `${rock.name} · 칸 ${rock.x}, ${rock.y} · 배율 2` },
    { name: 'knight', saved: '빠짐', mine: '발밑 · 35, 65' },
    { name: 'east', saved: 'east · 칸 3, 2 · 열린 문틀 없음', mine: `east · 칸 2, 2 · 열린 문틀 ${rock.name}` }
  ])
})

it('uses Python to preserve all old terrain when 02 has no input', () => {
  const maker = join(game, 'art/make')
  for (const name of [legacyRoom, roomTiles]) {
    cpSync(resolve('../examples/sprite-lab/art/make', name), join(maker, name), { recursive: true })
  }
  rmSync(join(maker, legacyRoom, '02-pixel'), { recursive: true, force: true })
  const old = readPlacement(game, legacyRoom)
  const original = { version: 1, terrain: structuredClone(old.terrain), terrains: old.terrains }
  old.terrain[0][1] = lava
  writeJsonAtomic(placementPath(game, legacyRoom), old)
  const room = openRoom(game, legacyRoom, undefined, readLegacyPaint)
  const painted = paintRoomTerrain(room.placement, [[2, 0]], lava)
  expect(saveRoom(game, legacyRoom, randomUUID(), room.revision, painted, false)).toMatchObject({ ok: true })
  expect(readPlacement(game, legacyRoom).terrainEdits).toHaveLength(old.size[0] * old.size[1])
  writeJsonAtomic(join(maker, legacyRoom, '02-pixel/terrain.json'), original)
  expect(readLegacyPaint(join(maker, legacyRoom))).toMatchObject({ terrainEdits: expect.arrayContaining([
    { x: 1, y: 0, terrain: lava }, { x: 2, y: 0, terrain: lava }
  ]) })
})

it('opens a versionless 05 placement from a registered v1 room with 02 input', () => {
  const maker = join(game, 'art/make')
  for (const name of [legacyRoom, roomTiles]) {
    cpSync(resolve('../examples/sprite-lab/art/make', name), join(maker, name), { recursive: true })
  }
  const { version, ...old } = readPlacement(game, legacyRoom)
  writeJsonAtomic(join(maker, legacyRoom, '02-pixel/terrain.json'), { version: 1, terrain: old.terrain, terrains: old.terrains })
  writeJsonAtomic(placementPath(game, legacyRoom), old)
  const room = openRoom(game, legacyRoom, undefined, readLegacyPaint)
  expect(room.placement).toMatchObject({ version: 2, terrain: old.terrain, passCheck: 'needed' })
})

it('registers a one-terrain room after persisting that it will not use the candidate tileset', () => {
  const file = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const old = JSON.parse(readFileSync(file, 'utf8')) as RoomPlacement
  writeJsonAtomic(file, { ...old, terrains: old.terrains.filter((t) => t.id === floor), terrain: old.terrain.map((row) => row.map(() => floor)), missingTilesets: [] })
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  expect(room.unlinked).toEqual([roomTiles])
  const { passCheck, ...confirmed } = room.placement
  // W84: the block names the tileset and both ways out of it.
  const pending = saveRoom(game, 'new_room', randomUUID(), room.revision, confirmed, true)
  if (!pending.ok) throw new Error(pending.message)
  const name = room.tiles[roomTiles].displayName || roomTiles
  expect(publishRoom(game, 'new_room', pending.revision)).toEqual({ ok: false,
    message: `연결 안 된 타일셋 「${name}」 · 「타일셋 연결」에서 「쓰지 않음」으로 빼거나 위·아래 지형을 연결하세요.` })
  const saved = saveRoom(game, 'new_room', randomUUID(), pending.revision, { ...confirmed, unusedTilesets: [roomTiles] }, true)
  expect(saved).toMatchObject({ ok: true })
  const reopened = openRoom(game, 'new_room')
  expect(reopened.unlinked).toEqual([])
  expect(publishRoom(game, 'new_room', reopened.revision)).toMatchObject({ ok: true })
  expect(JSON.parse(readFileSync(join(registeredRoomPath(game, 'new_room'), 'map.json'), 'utf8'))).not.toHaveProperty('unusedTilesets')
})

const sideTilePixel = [11, 22, 33, 255]

function prepareSideRoomExample() {
  const folder = registeredRoomPath(game, legacyRoom)
  const map = JSON.parse(readFileSync(join(folder, 'map.json'), 'utf8')) as MapOutput
  writeJsonAtomic(join(folder, 'map.json'), { ...map, view: 'side', props: [] })
  const { tileSize } = map
  const tiles = registeredRoomPath(game, roomTiles)
  const material = { source: 'words', description: '' } as const
  writeJsonAtomic(join(tiles, 'tileset.json'), {
    version: 1, view: 'side', tileSize, tileWidth: tileSize, tileHeight: tileSize, layout: 16, columns: 8,
    tiles: tileEntries({ tileSize, view: 'side', layout: 16, upper: material, lower: material }),
    mismatches: [], pairs: 0
  })
  const atlas = new PNG({ width: 8 * tileSize, height: 2 * tileSize })
  for (let i = 0; i < atlas.data.length; i += 4) atlas.data.set(sideTilePixel, i)
  writeFileSync(join(tiles, 'tiles.png'), PNG.sync.write(atlas))
  return map
}

it('redraws a registered side room after saving its last tileset as unused', () => {
  prepareSideRoomExample()
  const name = 'side_room'
  expect(createRoom(game, legacyRoom, name, [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, name)
  const { passCheck, ...confirmed } = room.placement
  const linked = saveRoom(game, name, randomUUID(), room.revision, {
    ...confirmed, tilesets: [{ name: roomTiles, upper: lava, lower: floor }]
  }, true)
  if (!linked.ok) throw new Error(linked.message)
  expect(publishRoom(game, name, linked.revision)).toMatchObject({ ok: true })
  const firstPixel = (folder: string) => [...PNG.sync.read(readFileSync(join(folder, 'map-ground.png'))).data.subarray(0, 4)]
  const installed = registeredRoomPath(game, name)
  expect(firstPixel(installed)).toEqual(sideTilePixel)

  const registered = openRoom(game, name)
  const saved = saveRoom(game, name, randomUUID(), registered.revision, {
    ...registered.placement, tilesets: [], unusedTilesets: [roomTiles]
  }, false)
  if (!saved.ok) throw new Error(saved.message)
  const { settings, placement, originalGround, revision } = openRoom(game, name)
  expect(placement).toMatchObject({ terrain: registered.placement.terrain, tilesets: [], unusedTilesets: [roomTiles] })
  const terrainPixel = [47, 54, 68, 255]
  const editorGround = registeredRoomGround(settings, placement, originalGround) ?? renderRoomGround(settings, placement, []).image
  expect.soft([...editorGround.data.subarray(0, 4)]).toEqual(terrainPixel)
  const scene = makeRoomScene(game, name, revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  expect.soft(firstPixel(join(game, dirname(scene.scene.path)))).toEqual(terrainPixel)
  expect(publishRoom(game, name, revision)).toMatchObject({ ok: true })
  expect(firstPixel(installed)).toEqual(terrainPixel)
})

it('moves authored side ground pixels through resize, scene generation and republishing', () => {
  const { tileSize } = prepareSideRoomExample()
  const name = 'side_resize'
  expect(createRoom(game, legacyRoom, name, [12, 8]).ok).toBe(true)
  const initial = openRoom(game, name)
  const session = randomUUID()
  const { passCheck: _initialCheck, ...confirmed } = initial.placement
  const checked = saveRoom(game, name, session, initial.revision, { ...confirmed, unusedTilesets: [roomTiles] }, true)
  if (!checked.ok) throw new Error(checked.message)
  expect(publishRoom(game, name, checked.revision)).toMatchObject({ ok: true })
  const installed = registeredRoomPath(game, name)
  const maker = join(game, 'art/make', name)
  const groundFile = 'map-ground.png'
  const authored = new PNG({ width: 12 * tileSize, height: 8 * tileSize })
  for (let y = 0; y < authored.height; y++) {
    for (let x = 0; x < authored.width; x++) authored.data.set([x, y, 33, 129], (y * authored.width + x) * 4)
  }
  const authoredBytes = PNG.sync.write(authored)
  for (const folder of [installed, maker]) writeFileSync(join(folder, groundFile), authoredBytes)
  const recordFile = join(maker, 'registered-v2.json')
  const record = JSON.parse(readFileSync(recordFile, 'utf8'))
  record.files[groundFile].sha256 = sha256File(join(installed, groundFile))
  writeJsonAtomic(recordFile, record)

  const room = openRoom(game, name)
  expect(makeRoomScene(game, name, room.revision, addonScripts)).toMatchObject({ ok: true })
  expect(openRoom(game, name).sceneCurrent).toBe(true)
  const resized = resizeRoom(room.placement, [8, 8], { mode: 'edge', anchor: [0, 0], terrain: floor }, {}, {}).placement
  const wider = resizeRoom(resized, [10, 8], { mode: 'edge', anchor: [2, 0], terrain: floor }, {}, {}).placement
  const draft = resizeRoom(wider, [12, 8], { mode: 'middle' }, {}, {}).placement
  const saved = saveRoom(game, name, session, room.revision, draft, false)
  if (!saved.ok) throw new Error(saved.message)
  const reopened = openRoom(game, name)
  expect(reopened.sceneCurrent).toBe(false)
  expect(reopened.placement.terrain).toEqual(room.placement.terrain)
  const editor = registeredRoomGround(reopened.settings, reopened.placement, reopened.originalGround)
  if (!editor) throw new Error('The authored pixels are missing')
  const pixel = (tileX: number) => [...editor.data.subarray(tileX * tileSize * 4, tileX * tileSize * 4 + 4)]
  const fallback = renderRoomGround(reopened.settings, reopened.placement, []).image
  expect(pixel(0)).toEqual([...fallback.data.subarray(0, 4)])
  expect(pixel(1)).toEqual(pixel(0))
  expect(pixel(2)).toEqual([0, 0, 33, 129])
  expect(pixel(5)).toEqual([3 * tileSize, 0, 33, 129])
  expect(pixel(6)).toEqual(pixel(5))
  expect(pixel(7)).toEqual(pixel(5))
  expect(pixel(11)).toEqual([7 * tileSize, 0, 33, 129])

  const scene = makeRoomScene(game, name, reopened.revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  const sceneGround = PNG.sync.read(readFileSync(join(game, dirname(scene.scene.path), groundFile)))
  expect(sceneGround.data).toEqual(Buffer.from(editor.data))
  const { passCheck: _check, ...resizedConfirmed } = reopened.placement
  const pass = saveRoom(game, name, session, reopened.revision, resizedConfirmed, true)
  if (!pass.ok) throw new Error(pass.message)
  expect(openRoom(game, name).inGame).toBe(false)
  expect(publishRoom(game, name, pass.revision)).toMatchObject({
    ok: true, room: { inGame: true, sceneCurrent: true, settings: { size: [12, 8] } }
  })
  expect(PNG.sync.read(readFileSync(join(installed, groundFile))).data).toEqual(sceneGround.data)
  expect(openRoom(game, name).originalGround?.data).toEqual(editor.data)
})

it('recovers hidden side terrain and masks only its cells in the registered ground', () => {
  const { tileSize, size: [cols, rows] } = prepareSideRoomExample()
  const folder = registeredRoomPath(game, legacyRoom)
  const oldGround = new PNG({ width: cols * tileSize, height: rows * tileSize })
  for (let i = 0; i < oldGround.data.length; i += 4) oldGround.data.set(sideTilePixel, i)
  writeFileSync(join(folder, 'map-ground.png'), PNG.sync.write(oldGround))

  const opened = openRoom(game, legacyRoom)
  expect(opened.unlinked).toContain(roomTiles)
  expect(opened.originalGround?.data[3]).toBe(255)
  const base = opened.placement
  const saved = { ...base, terrains: base.terrains.map((entry) => entry.id === lava ? { ...entry, pass: 'platform' as const } : entry) }
  expect(saveRoom(game, legacyRoom, randomUUID(), opened.revision, saved, false)).toMatchObject({ ok: true })
  const edited = { ...base, terrains: base.terrains.map((entry) => entry.id === lava ? { ...entry, draw: false } : entry) }
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), edited, base)
  const recovered = openRoom(game, legacyRoom, draft)
  expect(recovered.placement.terrains.find(({ id }) => id === lava)).toMatchObject({ draw: false, pass: 'platform' })
  expect(recovered.originalGround?.data).toEqual(new Uint8Array(oldGround.data))
  const reopened = openRoom(game, legacyRoom)
  expect(reopened.originalGround?.data).toEqual(new Uint8Array(oldGround.data))
  const scene = makeRoomScene(game, legacyRoom, reopened.revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  const image = PNG.sync.read(readFileSync(join(game, dirname(scene.scene.path), 'map-ground.png')))
  expect(image.data.subarray(0, 4)).toEqual(Buffer.alloc(4))
  expect(image.data.subarray(tileSize * 4, tileSize * 4 + 4)).toEqual(Buffer.from(sideTilePixel))
  expect(PNG.sync.read(readFileSync(join(folder, 'map-ground.png'))).data).toEqual(oldGround.data)
})

it('rediscovers a registered tileset on reopening and uses its files during maker review', () => {
  const tileDir = join(game, 'art/make', roomTiles)
  cpSync(resolve('../examples/sprite-lab/art/make', roomTiles), tileDir, { recursive: true })
  const state = createMakeStore(game).readStatus(roomTiles)!
  state.steps['05-tileset'].state = 'needs_review'
  writeJsonAtomic(join(tileDir, 'status.json'), state)
  const registered = registeredRoomPath(game, roomTiles)
  const elsewhere = join(root, 'tiles')
  renameSync(registered, elsewhere)
  expect(createRoom(game, legacyRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  expect(openRoom(game, 'new_room').tiles[roomTiles]).toBeUndefined()
  renameSync(elsewhere, registered)

  expect(openRoom(game, legacyRoom).unlinked).toContain(roomTiles)
  const room = openRoom(game, 'new_room')
  expect(room.tiles[roomTiles]).toBeDefined()
  expect(room.tilesetReviews).toContain(roomTiles)
  const { passCheck, ...confirmed } = room.placement
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, { ...confirmed, tilesets: [{ name: roomTiles, upper: lava, lower: floor }] }, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({
    ok: false, materialBlockers: [{ name: roomTiles, pending: true }]
  })
  state.steps['05-tileset'].state = 'done'
  writeJsonAtomic(join(tileDir, 'status.json'), state)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })
})


it('recovers a wall when another window saved an exit on the same cell', () => {
  copyWallRoom(resolve('.'), game)
  const initial = openRoom(game, wallRoom)
  const base = initial.placement
  const painted = resolveRoomWalls(paintRoomWalls(base, [[2, 2], [3, 2]], 'gray_wall', initial.wallSets), initial.wallSets, base)
  const exit = { id: 'gate', cell: [2, 2] as [number, number], frame: 'gray_door' }
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision, { ...base, exits: [exit] }, false)).toMatchObject({ ok: true })
  const draft = keepRoomDraft(game, wallRoom, randomUUID(), painted, base)
  const recovered = openRoom(game, wallRoom, draft)
  expect(recovered.recovery?.conflicts).toMatchObject([{ id: 'wall:2,2', saved: '출입구 gate', mine: 'gray_wall' }])
  expect(recovered.placement.exits).toEqual([exit])
  expect(recovered.placement.walls[2].slice(2, 4)).toEqual([null, 'gray_wall'])
  expect(recovered.placement.wallPieces[2][3]).toBe(4)

  const resolved = openRoom(game, wallRoom, draft, undefined, { revision: recovered.revision, id: 'wall:2,2', use: 'mine' })
  expect(resolved.recovery).toBeUndefined()
  expect(resolved.placement.exits).toEqual([])
  expect(resolved.placement.walls[2].slice(2, 4)).toEqual(['gray_wall', 'gray_wall'])
  expect(resolved.placement.wallPieces[2].slice(2, 4)).toEqual([0, 4])
  expect(resolved.placement.pass[2].slice(2, 4)).toBe('##')
})

it.each(['mine', 'saved'] as const)('lets the user choose an exit or a concurrent wall (%s)', (use) => {
  copyWallRoom(resolve('.'), game)
  const initial = openRoom(game, wallRoom)
  const base = initial.placement
  const high = resolveRoomWalls(paintRoomWalls(base, [[2, 2]], 'gray_wall', initial.wallSets), initial.wallSets, base)
  const placement = writeMapOutput(high, roomFootprints(initial.props))
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision, placement, false)).toMatchObject({ ok: true })
  const exit = { id: 'gate', cell: [2, 2] as [number, number], frame: 'gray_door' }
  const draft = keepRoomDraft(game, wallRoom, randomUUID(), { ...base, exits: [exit] }, base)
  const recovered = openRoom(game, wallRoom, draft)
  expect(recovered.recovery?.conflicts).toMatchObject([{ id: 'exit:gate', saved: '벽 gray_wall' }])
  expect(recovered.placement.exits).toEqual([])
  expect(recovered.placement.walls[2][2]).toBe('gray_wall')

  const { placement: resolved, recovery } = openRoom(game, wallRoom, draft, undefined, { revision: recovered.revision, id: 'exit:gate', use })
  expect(recovery).toBeUndefined()
  expect(resolved.exits).toEqual(use === 'mine' ? [exit] : [])
  expect(resolved.walls[2][2]).toBe(use === 'mine' ? null : 'gray_wall')
  expect(resolved.pass[2][2]).toBe(use === 'mine' ? '.' : '#')
})

it('publishes a room with wall pieces, an expanded preview, and an open route through the door', () => {
  makeWallRoom(resolve('.'), game)
  expect(createRoom(game, wallRoom, 'new_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'new_room')
  const { passCheck, ...confirmed } = room.placement
  const walls = paintRoomWalls(confirmed, [[2, 2], [3, 2]], 'gray_wall', room.wallSets)
  const exits = [{ id: 'gate', cell: [3, 2] as [number, number], frame: 'gray_door', openFrame: 'gray_door_open' }]
  const prop = { name: 'test_prop', x: 2, y: 5 }
  const placement = resolveRoomWalls({ ...walls, exits, props: [prop] }, room.wallSets, room.placement)
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, writeMapOutput(placement, roomFootprints(room.props)), true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })
  const registered = registeredRoomPath(game, 'new_room')
  const map = JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8'))
  expect(map.exits).toEqual(exits)
  expect(map.walls[2].slice(2, 4)).toEqual(['gray_wall', null])
  expect(map.wallPieces[2].slice(2, 4)).toEqual([0, -1])
  expect(map.pass[2].slice(2, 4)).toBe('#.')
  const preview = PNG.sync.read(readFileSync(join(registered, 'map-preview.png')))
  expect([preview.width, preview.height]).toEqual(map.preview.size)
  expect(preview.height).toBeGreaterThan(map.ground.size[1])
  const [ox, oy] = map.preview.origin
  const doorPixel = ((15 + oy) * preview.width + (148 + ox)) * 4
  expect([...preview.data.subarray(doorPixel, doorPixel + 4)]).toEqual([114, 84, 43, 255])
  const [fx, fy] = roomPropFoot(map, [prop.x, prop.y], [1, 1])
  const ground = PNG.sync.read(readFileSync(join(registered, 'map-ground.png')))
  const groundPixel = ((fy + 2) * ground.width + fx) * 4
  const shadowPixel = ((fy + 2 + oy) * preview.width + fx + ox) * 4
  expect([...ground.data.subarray(groundPixel, groundPixel + 4)]).toEqual([52, 59, 63, 255])
  expect([...preview.data.subarray(shadowPixel, shadowPixel + 4)]).toEqual([52, 59, 63, 255])
})

it.each([
  ['top-down', 2, 32, [64, 0], [64, 16]],
  ['top-down', 2, 31, [62, -1], [61, 14]],
  ['side', 2, 32, [64, 16], [64, 16]],
  ['quarter', 2, 32, [128, -16], [128, -16]],
  ['quarter', 3, 32, [128, -16], [128, -16]]
] as const)('positions %s v%d %dpx exit frames without changing their sort point', (view, version, tileSize, legacyAt, cellAt) => {
  const layout = emptyRoom({ ...openRoom(game, legacyRoom).placement, view, tileSize }, [8, 8])
  const map = version === 3 ? raisedRoom(layout, 2, 1) : layout
  const frame = { anchor: [16, 48] as [number, number], footprint: [1, 1] as [number, number], image: new PNG({ width: 32, height: 56 }) }
  const exit: MapExit = { id: 'gate', cell: [2, 1], frame: 'door' }
  const props = [{ name: 'door', x: 2, y: 1 }]
  const sprites = (entry: MapExit) => roomSprites({ ...map, props, exits: [entry] }, { door: frame })
  const before = sprites(exit)
  const after = sprites({ ...exit, framePosition: 'cell' })
  expect(after.map(({ kind }) => kind)).toEqual(before.map(({ kind }) => kind))
  const [legacy, fitted] = [before, after].map((entries) => entries.find(({ kind }) => kind === 'exit')!)
  expect([legacy.x, legacy.y]).toEqual(legacyAt)
  expect([fitted.x, fitted.y]).toEqual(cellAt)
  expect(fitted.sortY).toBe(legacy.sortY)
  if (view === 'top-down') {
    expect(after.map(({ kind }) => kind)).toEqual(['exit', 'prop'])
    expect(fitted.at).toEqual(roomPropFoot(map, exit.cell, [1, 1]))
  }
})

function publishExitPictureRoom() {
  copyWallRoom(resolve('.'), game)
  createRoomWithSentDoodle(game, 'top-down')
  const name = 'door_room'
  expect(createRoom(game, sentDoodleRoom, name, [10, 8])).toEqual({ ok: true })
  const room = openRoom(game, name)
  const exits: MapExit[] = [
    { id: 'legacy', cell: [3, 3], frame: 'gray_door' },
    { id: 'fitted', cell: [7, 3], frame: 'gray_door', openFrame: 'gray_door_open', framePosition: 'cell' }
  ]
  const { passCheck, ...confirmed } = room.placement
  const props = [{ name: 'test_prop', x: 8, y: 3 }]
  const placement = writeMapOutput({ ...confirmed, exits, props }, roomFootprints(room.props))
  const saved = saveRoom(game, name, randomUUID(), room.revision, placement, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(openRoom(game, name).placement.exits).toEqual(exits)
  expect(publishRoom(game, name, saved.revision, undefined, undefined, addonScripts)).toMatchObject({ ok: true, room: { placement: { exits } } })
  return { name, exits }
}

it('recovers and registers key doors and items with a locked-only picture', () => {
  copyWallRoom(resolve('.'), game)
  createRoomWithSentDoodle(game, 'top-down')
  const name = 'key_room'
  expect(createRoom(game, sentDoodleRoom, name, [10, 8])).toEqual({ ok: true })
  const keyDir = registeredRoomPath(game, 'brass_key')
  mkdirSync(keyDir, { recursive: true })
  writeFileSync(join(keyDir, 'item.json'), '{}')
  const key = new PNG({ width: 8, height: 8 })
  key.data.fill(255)
  writeFileSync(join(keyDir, 'brass_key.png'), PNG.sync.write(key))

  const room = openRoom(game, name)
  const exits: MapExit[] = [
    { id: 'gate', cell: [2, 3], frame: 'gray_door', openFrame: 'gray_door_open', lockedFrame: 'test_prop', opens: 'key' },
    { id: 'fallback', cell: [6, 3], frame: 'gray_door', opens: 'key' }
  ]
  const items = [{ asset: 'brass_key', at: [40, 40] as [number, number], order: 0, role: 'key' as const }]
  const { passCheck, ...confirmed } = room.placement
  const placement = writeMapOutput({ ...confirmed, exits, items }, roomFootprints(room.props))
  const draft = keepRoomDraft(game, name, randomUUID(), placement, room.placement)
  const recovered = openRoom(game, name, draft)
  expect(recovered.placement).toMatchObject({ exits, items })
  const pictures = (preview?: Parameters<typeof roomSprites>[3]) => roomSprites(recovered.placement, recovered.props, {}, preview)
    .filter(({ kind }) => kind === 'exit').map(({ prop }) => prop.image)
  expect(pictures()).toEqual([recovered.props.test_prop.image, recovered.props.gray_door.image])
  expect(pictures({ id: 'gate', picture: 'openFrame' })).toEqual([recovered.props.gray_door_open.image, recovered.props.gray_door.image])

  const saved = saveRoom(game, name, randomUUID(), recovered.revision, recovered.placement, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, name, saved.revision, undefined, undefined, addonScripts)).toMatchObject({
    ok: true, room: { placement: { exits, items } }
  })
  expect(openRoom(game, name)).toMatchObject({ placement: { exits, items }, props: { test_prop: {} }, items: { brass_key: {} } })
  const runtimeFile = join('generated/workbench_room_runtime', 'room_links.gd')
  const installedRuntime = readFileSync(join(game, runtimeFile), 'utf8')
  const editedRuntime = installedRuntime + '\n# 손수 고친 코드\n'
  writeFileSync(join(game, runtimeFile), editedRuntime)
  const preview = makeRoomScene(game, name, openRoom(game, name).revision, addonScripts)
  if (!preview.ok) throw new Error(preview.message)
  expect(readFileSync(join(game, runtimeFile), 'utf8')).toBe(installedRuntime)
  const backupFolder = join(game, '.workbench', 'room-runtime-backups')
  const [backup] = readdirSync(backupFolder)
  expect(readFileSync(join(backupFolder, backup, runtimeFile), 'utf8')).toBe(editedRuntime)
  expect(JSON.parse(readFileSync(join(game, dirname(preview.scene.path), 'map.json'), 'utf8'))).toMatchObject({ roomId: name, exits, items })
  const scene = readFileSync(join(game, 'generated/rooms', name, 'published.tscn'), 'utf8')
  expect(JSON.parse(JSON.parse(scene.match(/^map_json = (.+)$/m)![1]))).toMatchObject({
    roomId: name, exits, items, itemAssets: { brass_key: { file: expect.stringContaining('/brass_key.png') } }
  })
})

it('detects an outdated, broken or missing published scene even when the installed map matches', () => {
  const { name } = publishExitPictureRoom()
  const scene = join(game, 'generated/rooms', name, 'published.tscn')
  const current = readFileSync(scene, 'utf8') + '\n[node name="Lamp" type="Node2D" parent="."]\nposition = Vector2(11, 3)\n'
  expect(openRoom(game, name).inGame).toBe(true)
  writeFileSync(scene, current.replace('gray_door_open', 'old_door'))
  const stale = openRoom(game, name)
  expect(stale.inGame).toBe(false)
  expect(stale.legacyGameDifference).toContain('장면')
  expect(publishRoom(game, name, stale.revision, undefined, undefined, addonScripts)).toMatchObject({ ok: true, room: { inGame: true } })
  expect(readFileSync(scene, 'utf8')).toBe(current)
  const value = JSON.parse(JSON.parse(current.match(/^map_json = (.+)$/m)![1]))
  const { roomId: _, ...old } = value
  writeFileSync(scene, current.replace(/^map_json = .+$/m, () => `map_json = ${JSON.stringify(JSON.stringify(old))}`))
  expect(openRoom(game, name).inGame).toBe(true)
  const lines = JSON.stringify(JSON.stringify({ ...value, actors: [] })).replace('{', '{\n').replace(/}"$/, '\n}"')
  writeFileSync(scene, current.replace(/^map_json = .+$/m, () => `map_json = ${lines}`))
  expect(publishRoom(game, name, openRoom(game, name).revision, undefined, undefined, addonScripts)).toMatchObject({ ok: true, room: { inGame: true } })
  expect(readFileSync(scene, 'utf8')).toBe(current)
  writeFileSync(scene, current.replace(/^map_json = .+$/m, 'map_json = "broken"'))
  expect(openRoom(game, name).inGame).toBe(false)
  rmSync(scene)
  expect(openRoom(game, name).inGame).toBe(false)
})

it('publishes a new room with scripts outside the old Workbench runtime', () => {
  const { name } = publishExitPictureRoom()
  const scene = readFileSync(join(game, 'generated/rooms', name, 'published.tscn'), 'utf8')
  const runtime = 'generated/workbench_room_runtime'
  expect(scene).toContain(`path="res://${runtime}/room_preview.gd"`)
  const links = join(game, runtime, 'room_links.gd')
  expect(readFileSync(links)).toEqual(readFileSync(join(addonScripts, 'room_links.gd')))
  const oldRuntime = join(game, 'generated/rooms/_runtime')
  expect(existsSync(oldRuntime)).toBe(false)
  mkdirSync(oldRuntime, { recursive: true })
  writeFileSync(join(oldRuntime, 'room_links.gd'), '# old Workbench runtime')
  expect(readFileSync(links)).toEqual(readFileSync(join(addonScripts, 'room_links.gd')))
})

it.each(['opening the room', 'trying a version', 'republishing'])('restores the dedicated runtime after an old app republishes, when %s', (operation) => {
  const { name } = publishExitPictureRoom()
  const scene = join(game, 'generated/rooms', name, 'published.tscn')
  const dedicated = 'generated/workbench_room_runtime'
  const legacy = 'generated/rooms/_runtime'
  const original = readFileSync(scene, 'utf8')
  const customNode = '\n[node name="CustomMarker" type="Marker2D" parent="."]\nposition = Vector2(12, 20)\n'
  const edited = original + customNode
  writeFileSync(scene, edited.replace(dedicated, legacy))
  if (operation === 'opening the room') {
    expect(viewRoom(game, name, undefined, undefined, undefined, undefined, false, addonScripts)).toHaveProperty('placement')
  } else if (operation === 'trying a version') {
    expect(tryRoomVersion(game, name, openRoom(game, name).revision, addonScripts)).toMatchObject({ ok: true })
  } else {
    expect(writeRegisteredRoomScene(game, name, addonScripts)).toBeUndefined()
  }
  expect(readFileSync(scene, 'utf8')).toBe(edited)
})

it('keeps an already published room on the legacy runtime when republishing it', () => {
  const { name } = publishExitPictureRoom()
  const scene = join(game, 'generated/rooms', name, 'published.tscn')
  const legacy = 'generated/rooms/_runtime'
  rmSync(join(game, '.workbench/room-runtime-paths'), { recursive: true, force: true })
  writeFileSync(scene, readFileSync(scene, 'utf8').replace('generated/workbench_room_runtime', legacy))
  const legacyLinks = join(game, legacy, 'room_links.gd')
  mkdirSync(dirname(legacyLinks), { recursive: true })
  writeFileSync(legacyLinks, '# old Workbench runtime')
  expect(writeRegisteredRoomScene(game, name, addonScripts)).toBeUndefined()
  expect(readFileSync(scene, 'utf8')).toContain(`path="res://${legacy}/room_preview.gd"`)
  expect(readFileSync(legacyLinks)).toEqual(readFileSync(join(addonScripts, 'room_links.gd')))
})

it('keeps exit picture positions through save and publish', () => {
  const { name, exits } = publishExitPictureRoom()
  const registered = registeredRoomPath(game, name)
  const map = JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8'))
  expect(map.exits).toEqual(exits)
  const preview = PNG.sync.read(readFileSync(join(registered, 'map-preview.png')))
  const [ox, oy] = map.preview.origin
  const pixel = (x: number, y: number) => {
    const i = ((y + oy) * preview.width + x + ox) * 4
    return [...preview.data.subarray(i, i + 4)]
  }
  const doorInk = [114, 84, 43, 255]
  expect(pixel(50, 54)).toEqual(doorInk)
  expect(pixel(114, 62)).toEqual(doorInk)
  expect(pixel(50, 62)).not.toEqual(doorInk)
  expect(pixel(132, 62)).toEqual([212, 77, 150, 255])
})

const godot = requirePrereqs('python', 'godot').godot ?? ''
it('keeps exit picture positions in Godot when a published door opens and closes', () => {
  const { name } = publishExitPictureRoom()
  writeFileSync(join(game, 'test-door.gd'), `extends SceneTree

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var scene := (load("res://generated/rooms/${name}/published.tscn") as PackedScene).instantiate()
	root.add_child(scene)
	var room: Node2D = scene.get("room")
	var legacy := room.get_node("legacy") as Sprite2D
	var fitted := room.get_node("fitted") as Sprite2D
	var prop := room.get_node("Prop0") as Sprite2D
	assert(room.y_sort_enabled and legacy.z_index == fitted.z_index and fitted.z_index == prop.z_index)
	assert(prop.position.y > fitted.position.y)
	assert(legacy.position == Vector2(56, 56) and legacy.position + legacy.offset == Vector2(40, 8))
	assert(fitted.position == Vector2(120, 56) and fitted.position + fitted.offset == Vector2(104, 16))
	assert(room.exit_spot("fitted") == fitted.position and room.exit_at(fitted.position) == "fitted")
	assert(room.pass_at(Vector2i(7, 3)) == "walk")
	room.set_exit_blocked("fitted", true)
	assert(room.pass_at(Vector2i(7, 3)) == "block" and room.exit_spot("fitted") == fitted.position)
	var closed := fitted.texture
	room.set_exit_open("fitted", true)
	assert(fitted.texture != closed and fitted.position + fitted.offset == Vector2(104, 16))
	room.set_exit_open("fitted", false)
	assert(fitted.position + fitted.offset == Vector2(104, 16))
	quit()
`)
  const run = spawnSync(godot, ['--headless', '--path', game, '--script', 'res://test-door.gd'],
    { encoding: 'utf8', timeout: 15_000, env: { ...process.env, QUIET_WINDOW: '1' } })
  expect(run.stderr, run.stdout + run.stderr).not.toContain('SCRIPT ERROR')
  expect(run.status, run.stdout + run.stderr).toBe(0)
})

it.each([true, false])('keeps the neighboring wall after undoing the first wall (undo saved first: %s)', (undoFirst) => {
  copyWallRoom(resolve('.'), game)
  const initial = openRoom(game, wallRoom)
  const base = initial.placement
  const sets = initial.wallSets
  const stroke = (room: RoomPlacement, x: number) =>
    resolveRoomWalls(paintRoomWalls(room, [[x, 2]], 'gray_wall', sets), sets, room)
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision, stroke(base, 2), false)).toMatchObject({ ok: true })
  const shared = openRoom(game, wallRoom)
  const undo = base
  const neighbor = stroke(shared.placement, 3)
  expect(saveRoom(game, wallRoom, randomUUID(), shared.revision, undoFirst ? undo : neighbor, false)).toMatchObject({ ok: true })
  const draft = keepRoomDraft(game, wallRoom, randomUUID(), undoFirst ? neighbor : undo, shared.placement)
  const recovered = openRoom(game, wallRoom, draft)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement.walls[2].slice(2, 4)).toEqual([null, 'gray_wall'])
  expect(recovered.placement.wallPieces[2].slice(2, 4)).toEqual([-1, 3])
  expect(recovered.placement.wallSets.map(({ name }) => name)).toEqual(['gray_wall'])
})

it('rejects opening, saving, and recovering a work folder that points to another room', () => {
  copyWallRoom(resolve('.'), game)
  for (const name of ['first_room', 'other_room']) {
    expect(createRoom(game, wallRoom, name, [8, 8])).toEqual({ ok: true })
  }
  const first = placementPath(game, 'first_room')
  const other = placementPath(game, 'other_room')
  const firstBytes = readFileSync(first)
  const otherBytes = readFileSync(other)
  const archived = dirname(first) + '-archived'
  const initial = openRoom(game, 'first_room')
  const painted = resolveRoomWalls(paintRoomWalls(initial.placement, [[2, 2]], 'gray_wall', initial.wallSets),
    initial.wallSets, initial.placement)
  const draft = keepRoomDraft(game, 'first_room', randomUUID(), painted, initial.placement)
  renameSync(dirname(first), archived)
  symlinkSync(dirname(other), dirname(first), 'dir')

  let revision = initial.revision
  try { revision = openRoom(game, 'first_room').revision } catch { /* Unsafe work folders should never open. */ }
  const result = saveRoom(game, 'first_room', randomUUID(), revision, painted, false)
  expect.soft(result).toMatchObject({ ok: false, message: /방 작업 폴더.*바로가기/ })
  expect.soft(() => openRoom(game, 'first_room')).toThrow(/방 작업 폴더.*바로가기/)
  expect.soft(() => openRoom(game, 'first_room', draft)).toThrow(/방 작업 폴더.*바로가기/)
  expect.soft(readFileSync(other)).toEqual(otherBytes)
  expect(readFileSync(join(archived, 'placement.json'))).toEqual(firstBytes)
})

it.each(['mine', 'saved'] as const)('lets the user choose one exit when two exits need the same cell (%s)', (use) => {
  copyWallRoom(resolve('.'), game)
  const initial = openRoom(game, wallRoom)
  const base = initial.placement
  const north = { id: 'north', cell: [2, 2] as [number, number] }
  const east = { id: 'east', cell: north.cell }
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision, { ...base, exits: [north] }, false)).toMatchObject({ ok: true })
  const draft = keepRoomDraft(game, wallRoom, randomUUID(), { ...base, exits: [east] }, base)
  const recovered = openRoom(game, wallRoom, draft)
  expect(recovered.recovery?.conflicts).toMatchObject([{ id: 'exit:east', saved: expect.stringContaining('north') }])
  expect(recovered.placement.exits).toEqual([north])
  const resolved = openRoom(game, wallRoom, draft, undefined, { revision: recovered.revision, id: 'exit:east', use })
  expect(resolved.recovery).toBeUndefined()
  expect(resolved.placement.exits).toEqual([use === 'mine' ? east : north])
})

it('rejects map output with two exit IDs at the same cell', () => {
  copyWallRoom(resolve('.'), game)
  const { placement, settings } = openRoom(game, wallRoom)
  expect(readMapOutput({ ...placement, exits: [{ id: 'north', cell: [2, 2] }, { id: 'east', cell: [2, 2] }] }, settings)).toBeNull()
})

it('recovers an exit swap when the other window places an unrelated exit', () => {
  copyWallRoom(resolve('.'), game)
  const initial = openRoom(game, wallRoom)
  const north = { id: 'north', cell: [2, 2] as [number, number] }
  const east = { id: 'east', cell: [3, 2] as [number, number] }
  const south = { id: 'south', cell: [4, 2] as [number, number] }
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision,
    { ...initial.placement, exits: [north, east] }, false)).toMatchObject({ ok: true })
  const saved = openRoom(game, wallRoom)
  const swapped = [{ ...north, cell: east.cell }, { ...east, cell: north.cell }]
  expect(saveRoom(game, wallRoom, randomUUID(), saved.revision,
    { ...saved.placement, exits: [north, east, south] }, false)).toMatchObject({ ok: true })
  const draft = keepRoomDraft(game, wallRoom, randomUUID(), { ...saved.placement, exits: swapped }, saved.placement)
  const recovered = openRoom(game, wallRoom, draft)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement.exits).toEqual([...swapped, south])
})

it('refuses to generate a Godot scene without a wall set that the room uses', () => {
  copyWallRoom(resolve('.'), game)
  const initial = openRoom(game, wallRoom)
  const { placement: base, wallSets } = initial
  const painted = resolveRoomWalls(paintRoomWalls(base, [[2, 2]], 'gray_wall:low', wallSets), wallSets, base)
  const result = saveRoom(game, wallRoom, randomUUID(), initial.revision, painted, false)
  if (!result.ok) throw new Error(result.message)
  rmSync(registeredRoomPath(game, 'gray_wall'), { recursive: true })
  const scripts = resolve('../godot/addons/workbench_play')
  expect(makeRoomScene(game, wallRoom, result.revision, scripts)).toMatchObject({ ok: false, message: /gray_wall/ })
  expect(existsSync(join(game, 'generated/rooms', wallRoom))).toBe(false)
})

function raisedRoom(map: RoomPlacement, x = 2, y = 2) {
  const [cols, rows] = map.size
  return {
    ...map, version: 3 as const, heightStep: map.tileSize / 2, heightFaces: 'gray_wall',
    heights: Array.from({ length: rows }, (_, row) => row === y ? '0'.repeat(x) + '1' + '0'.repeat(cols - x - 1) : '0'.repeat(cols)),
    stairs: [] as { cell: [number, number]; up: 'N' | 'W' }[]
  }
}

it('restores default prop passage when moving a legacy map or opening an unchecked migration', () => {
  const moved = openRoom(game, legacyRoom).placement
  const prop = moved.props[0]
  expect(prop).toBeDefined()
  expect(prop.pass).toBeUndefined()
  expect(moved.pass[prop.y][prop.x]).toBe('#')

  const path = placementPath(game, legacyRoom)
  const oldMigration = { ...moved, propPassageMigrated: undefined, terrainMigratedFrom: 'legacy-layout',
    props: moved.props.map((item) => ({ ...item, pass: 'walk' as const })) }
  const oldPlacement = writeMapOutput(oldMigration, {})
  expect(oldPlacement.pass[prop.y][prop.x]).toBe('.')
  const legacyShadows = { wallShades: [{ at: [1, 1], set: 'old' }], shadowPalette: ['#101820'] }
  writeJsonAtomic(path, { ...oldPlacement, ...legacyShadows })
  const fixed = openRoom(game, legacyRoom)
  expect(fixed.placement).not.toHaveProperty('wallShades')
  expect(fixed.placement).not.toHaveProperty('shadowPalette')
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject(legacyShadows)
  expect(fixed.placement.passCheck).toBe('needed')
  expect(fixed.placement.props[0].pass).toBeUndefined()
  expect(fixed.placement.pass[prop.y][prop.x]).toBe('#')
  expect(readPlacement(game, legacyRoom).pass[prop.y][prop.x]).toBe('#')
  expect(openRoom(game, legacyRoom).revision).toBe(fixed.revision)

  const props = fixed.placement.props.map((item, index) => index === 0 ? { ...item, pass: 'walk' as const } : item)
  const saved = saveRoom(game, legacyRoom, randomUUID(), fixed.revision, writeMapOutput({ ...fixed.placement, props }, {}), false)
  expect(saved).toMatchObject({ ok: true })
  expect(openRoom(game, legacyRoom).placement).toMatchObject({ propPassageMigrated: true, passCheck: 'needed', props })
  expect(readPlacement(game, legacyRoom).pass[prop.y][prop.x]).toBe('.')

  writeJsonAtomic(path, { ...oldPlacement, passCheck: undefined })
  expect(openRoom(game, legacyRoom).placement.props[0].pass).toBe('walk')
  expect(readPlacement(game, legacyRoom).pass[prop.y][prop.x]).toBe('.')
})

it('keeps legacy walk confirmation, stable v2 bytes and a v3 layout across a floor paint', () => {
  expect(openRoom(game, legacyRoom).placement.passCheck).toBe('needed')
  copyWallRoom(resolve('.'), game, true)
  const initial = openRoom(game, wallRoom)
  const flat = initial.placement
  expect(JSON.stringify(writeMapOutput(flat, {}))).toBe(JSON.stringify(flat))
  const raised = raisedRoom(flat)
  raised.stairs = [{ cell: [2, 3], up: 'N' }]
  raised.exits = [{ id: 'door', cell: [0, 0], frame: 'gray_door' }]
  raised.actors = [{ asset: 'wall_actor', at: roomPropFoot(flat, [2, 2], [1, 1]), order: 0, scale: 1, tag: 'player' }]
  raised.feet = { wall_actor: [40, 48] }
  raised.passEdits = [{ x: 5, y: 5, pass: 'block' }]
  const walls = resolveRoomWalls(paintRoomWalls(raised, [[6, 1]], 'gray_wall', initial.wallSets), initial.wallSets, flat)
  const placement = writeMapOutput(walls, {})
  const stable = (map: RoomPlacement) => ({
    height: mapHeight(map), walls: map.walls, pieces: map.wallPieces, exits: map.exits, actors: map.actors, feet: map.feet, passEdits: map.passEdits
  })
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision, placement, false)).toMatchObject({ ok: true })
  const opened = openRoom(game, wallRoom)
  const expected = { ...stable(placement), height: { ...mapHeight(placement), heightFaceColors: ['#101820', '#5a646e'] } }
  expect(stable(opened.placement)).toEqual(expected)
  const color = { id: 'stone', color: '#808080', name: '돌', pass: 'walk' as const }
  const next = paintRoomTerrain({ ...opened.placement, terrains: [...opened.placement.terrains, color] }, [[0, 1]], color.id)
  expect(saveRoom(game, wallRoom, randomUUID(), opened.revision, next, false)).toMatchObject({ ok: true })
  const painted = openRoom(game, wallRoom).placement
  expect(painted.terrain[1][0]).toBe(color.id)
  expect(stable(painted)).toEqual(expected)
  expect(roomSceneLayout(placement)).not.toBe(roomSceneLayout(flat))
  const west = { ...raised, stairs: [{ cell: [2, 3] as [number, number], up: 'W' as const }] }
  expect(roomSceneLayout(west)).not.toBe(roomSceneLayout(raised))
  const blank = emptyRoom(painted, [8, 8])
  expect(blank.version).toBe(2)
  expect(blank).not.toHaveProperty('heightStep')
  expect(blank).not.toHaveProperty('heights')
  expect(blank).not.toHaveProperty('stairs')
  expect(blank).not.toHaveProperty('heightFaces')
  expect(blank).not.toHaveProperty('heightFaceColors')
})

function roomWithWideProp() {
  copyWallRoom(resolve('.'), game, true)
  const file = join(registeredRoomPath(game, 'test_prop'), 'prop.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), footprint: [2, 1] }))
  return openRoom(game, wallRoom)
}

function raiseCells(map: RoomPlacement, cells: [number, number][]) {
  const raised = raisedRoom(map, ...cells[0])
  for (const [x, y] of cells.slice(1)) raised.heights[y] = raised.heights[y].slice(0, x) + '1' + raised.heights[y].slice(x + 1)
  return raised
}

const recoverySides = ['saved', 'mine'] as const

function recoverWholeRoom(base: RoomPlacement, mine: RoomPlacement, use: typeof recoverySides[number]) {
  const file = placementPath(game, wallRoom)
  const savedBytes = readFileSync(file)
  const saved = openRoom(game, wallRoom).placement
  const draft = keepRoomDraft(game, wallRoom, randomUUID(), mine, base)
  const draftFile = join(game, draft)
  const draftBytes = readFileSync(draftFile)
  const pending = openRoom(game, wallRoom, draft)
  expect(pending.recovery?.conflicts).toMatchObject([{ kind: 'room', id: expect.stringMatching(/^height-room:/) }])
  expect(pending.recoveryArchive).toBeUndefined()
  expect([readFileSync(file), readFileSync(draftFile)]).toEqual([savedBytes, draftBytes])

  const result = openRoom(game, wallRoom, draft, undefined, { revision: pending.revision, id: pending.recovery!.conflicts[0].id, use })
  expect(result.recovery).toBeUndefined()
  expect(existsSync(draftFile)).toBe(false)
  const archive = result.recoveryArchive
  expect(archive).toMatch(/placement-recovery-\d{4}-\d{2}-\d{2}T.*\.json$/)
  if (!archive) throw new Error('Expected a dated room archive')
  const archived = join(game, archive)
  expect(dirname(archived)).toBe(dirname(file))
  if (use === 'saved') {
    expect(readFileSync(file)).toEqual(savedBytes)
    expect(JSON.parse(readFileSync(archived, 'utf8'))).toEqual(JSON.parse(draftBytes.toString()).placement)
  } else {
    expect(readFileSync(archived)).toEqual(savedBytes)
  }
  const selected = use === 'saved' ? saved : mine
  const layout = (room: RoomPlacement) => ({
    height: mapHeight(room), walls: room.walls, props: room.props, exits: room.exits, actors: room.actors, brightness: room.brightness
  })
  expect(layout(result.placement)).toEqual(layout(selected))
  expect(layout(readPlacement(game, wallRoom))).toEqual(layout(selected))
  return pending
}

it.each(recoverySides)('keeps the entire flat draft or raised saved room when a prop move conflicts with height (%s)', (use) => {
  const initial = roomWithWideProp()
  const prop = { name: 'test_prop', x: 1, y: 1, order: 0 }
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision, { ...initial.placement, props: [prop] }, false).ok).toBe(true)
  const { placement: base, revision } = openRoom(game, wallRoom)
  const saved = { ...raisedRoom(base, 5, 4), props: [{ ...base.props[0], x: 6, y: 6 }], brightness: 60 }
  expect(saveRoom(game, wallRoom, randomUUID(), revision, saved, false).ok).toBe(true)
  const mine = { ...base, props: [{ ...base.props[0], x: 4, y: 4 }], brightness: 70 }
  recoverWholeRoom(base, mine, use)
})

it.each(recoverySides)('keeps the selected entire exit and prop properties with their compatible heights (%s)', (use) => {
  const initial = roomWithWideProp()
  const exit = { id: 'door', cell: [1, 1] as [number, number] }
  const prop = { name: 'test_prop', x: 1, y: 3, order: 0 }
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision, { ...initial.placement, exits: [exit], props: [prop] }, false).ok).toBe(true)
  const { placement: base, revision } = openRoom(game, wallRoom)
  const saved = raiseCells(base, [[4, 4], [7, 6]])
  expect(saveRoom(game, wallRoom, randomUUID(), revision, saved, false).ok).toBe(true)
  const mine: RoomPlacement = { ...base,
    exits: [{ ...exit, frame: 'lamp', cell: [4, 4] }],
    props: [{ ...base.props[0], x: 6, y: 6, scale: 2, pass: 'block' }], brightness: 50 }
  recoverWholeRoom(base, mine, use)
})

it.each(recoverySides)('keeps both saved crates or the empty raised draft in one whole-room choice (%s)', (use) => {
  const { placement: base, revision } = roomWithWideProp()
  const props = [{ name: 'test_prop', x: 4, y: 4 }, { name: 'test_prop', x: 6, y: 6 }]
  expect(saveRoom(game, wallRoom, randomUUID(), revision, { ...base, props }, false).ok).toBe(true)
  recoverWholeRoom(base, raiseCells(base, [[5, 4], [7, 6]]), use)
})

it.each([['wall', 'saved'], ['wall', 'mine'], ['exit', 'saved'], ['exit', 'mine']] as const)(
  'preserves the saved %s when a height conflict requires choosing a whole room (%s)', (blocker, use) => {
  copyWallRoom(resolve('.'), game, true)
  const initial = openRoom(game, wallRoom)
  const door = { id: 'door', cell: [1, 1] as [number, number] }
  expect(saveRoom(game, wallRoom, randomUUID(), initial.revision, { ...initial.placement, exits: [door] }, false).ok).toBe(true)
  const { placement: base, revision, wallSets } = openRoom(game, wallRoom)
  const moved = { ...base, exits: [{ ...door, cell: [4, 4] as [number, number] }] }
  const outerDoor = { id: 'outer', cell: door.cell }
  const saved = blocker === 'exit' ? { ...moved, exits: [...moved.exits, outerDoor] } :
    resolveRoomWalls(paintRoomWalls(moved, [door.cell], 'gray_wall:low', wallSets), wallSets, base)
  expect(saveRoom(game, wallRoom, randomUUID(), revision, saved, false).ok).toBe(true)
  const pending = recoverWholeRoom(base, raisedRoom(base, 4, 4), use)
  expect(pending.recovery?.conflicts[0]).toMatchObject({ name: expect.stringContaining('(4, 4)') })
})

it('keeps explicit full brightness and work bytes when both windows save the same exit', () => {
  copyWallRoom(resolve('.'), game, true)
  const initial = openRoom(game, wallRoom)
  const file = placementPath(game, wallRoom)
  const base = { ...initial.placement, brightness: 100 }
  writeJsonAtomic(file, { ...base, exits: [{ id: 'door', cell: [2, 2] }] })
  const saved = openRoom(game, wallRoom)
  const draft = keepRoomDraft(game, wallRoom, randomUUID(), saved.placement, base)
  const bytes = readFileSync(file)
  expect(openRoom(game, wallRoom, draft)).toMatchObject({ revision: saved.revision, placement: { brightness: 100 } })
  expect(readFileSync(file)).toEqual(bytes)
})

it('recovers draft exits and brightness alongside a height edit saved by another window', () => {
  copyWallRoom(resolve('.'), game, true)
  const { placement: base, revision } = openRoom(game, wallRoom)
  const saved = raisedRoom(base, 5, 4)
  const exit = { id: 'door', cell: [6, 4] as [number, number] }
  expect(saveRoom(game, wallRoom, randomUUID(), revision, saved, false).ok).toBe(true)
  const draft = keepRoomDraft(game, wallRoom, randomUUID(), { ...base, exits: [exit], brightness: 70 }, base)
  const recovered = openRoom(game, wallRoom, draft)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement.exits).toEqual([exit])
  expect(recovered.placement.brightness).toBe(70)
  expect(mapHeight(recovered.placement)).toEqual({ ...mapHeight(saved), heightFaceColors: ['#101820', '#5a646e'] })
})

it.each([
  { palette: ['#e7cf9a', 'invalid', '#203040'], colors: ['#203040', '#e7cf9a'] },
  { palette: undefined, colors: ['#101820', '#5a646e'] }
])('opens an unchanged legacy v3 room with preview colors $colors', ({ palette, colors }) => {
  copyWallRoom(resolve('.'), game, true)
  writeJsonAtomic(join(game, 'workbench-map.json'), { version: 1, maps: [2, 3] })
  const name = 'legacy_raised'
  expect(createRoom(game, wallRoom, name, [8, 8])).toEqual({ ok: true })
  const flat = openRoom(game, name)
  const { passCheck, ...confirmed } = flat.placement
  const saved = saveRoom(game, name, randomUUID(), flat.revision, raisedRoom(confirmed), true)
  if (!saved.ok) throw new Error(saved.message)
  const published = publishRoom(game, name, saved.revision)
  if (!published.ok) throw new Error(published.message)
  const installed = join(registeredRoomPath(game, name), 'map.json')
  const work = placementPath(game, name)
  for (const file of [installed, work]) {
    const map = JSON.parse(readFileSync(file, 'utf8'))
    writeJsonAtomic(file, { ...map, heightFaceColors: undefined, shadowPalette: file === installed ? palette : ['#aa0000'] })
  }
  const original = readFileSync(work)

  const opened = openRoom(game, name)
  expect(opened).toMatchObject({ inGame: true, heightFaceColors: colors })
  expect(opened.placement).not.toHaveProperty('heightFaceColors')
  expect(readFileSync(work)).toEqual(original)
})

it('asks which layout to open before creating work from different map versions', () => {
  const installed = registerNewRoom()
  const name = 'new_room'
  const room = openRoom(game, name)
  const work = placementPath(game, name)
  const made = join(game, 'art/make', name, 'map.json')
  const gameMap = join(installed, 'map.json')
  const raised = raisedRoom(room.placement)
  writeFileSync(made, JSON.stringify(raised))
  rmSync(work)
  const bytes = [readFileSync(made), readFileSync(gameMap)]
  const pending = viewRoom(game, name)
  expect(pending).toMatchObject({ layoutChoice: { madeVersion: 3, installedVersion: 2, revision: expect.any(String) } })
  expect(existsSync(work)).toBe(false)
  if (!('layoutChoice' in pending)) throw new Error('Expected a layout choice')
  const { revision } = pending.layoutChoice
  const selected = viewRoom(game, name, undefined, undefined, undefined, { revision, source: 'made' })
  expect(selected).toMatchObject({ placement: { version: 3, heights: raised.heights } })
  expect(readPlacement(game, name).version).toBe(3)
  expect([readFileSync(made), readFileSync(gameMap)]).toEqual(bytes)
  rmSync(work)
  const reopened = viewRoom(game, name)
  if (!('layoutChoice' in reopened)) throw new Error('Expected a layout choice')
  expect(viewRoom(game, name, undefined, undefined, undefined, { revision: reopened.layoutChoice.revision, source: 'installed' }))
    .toMatchObject({ placement: { version: 2 } })
})

it('explains why an installed layout with a different size cannot be opened', () => {
  const installed = registerNewRoom()
  const name = 'new_room'
  const { placement } = openRoom(game, name)
  const differentSize: [number, number] = [placement.size[0] - 1, placement.size[1]]
  const gameMap = join(installed, 'map.json')
  const map = JSON.parse(readFileSync(gameMap, 'utf8'))
  writeJsonAtomic(gameMap, { ...map, size: differentSize, terrain: map.terrain.map((row: string[]) => row.slice(0, differentSize[0])),
    walls: map.walls.map((row: unknown[]) => row.slice(0, differentSize[0])),
    wallPieces: map.wallPieces.map((row: unknown[]) => row.slice(0, differentSize[0])),
    pass: map.pass.map((row: string) => row.slice(0, differentSize[0])) })
  writeJsonAtomic(join(game, 'art/make', name, 'map.json'), raisedRoom(placement))
  const work = placementPath(game, name)
  rmSync(work)
  const pending = viewRoom(game, name)
  expect(pending).toMatchObject({ layoutChoice: { madeSize: placement.size, installedSize: differentSize, installedProblem: expect.stringContaining('크기') } })
  if (!('layoutChoice' in pending)) throw new Error('Expected a layout choice')
  expect(() => viewRoom(game, name, undefined, undefined, undefined, { revision: pending.layoutChoice.revision, source: 'installed' }))
    .toThrow(pending.layoutChoice.installedProblem)
  expect(existsSync(work)).toBe(false)
})

it('keeps a draft whose quarter-view exit crosses a step and accepts it after adding a stair', () => {
  makeWallRoom(resolve('.'), game, true)
  writeJsonAtomic(join(game, 'workbench-map.json'), { version: 1, maps: [2, 3] })
  const name = 'exit_height_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  const flat = openRoom(game, name)
  const { passCheck, ...confirmed } = flat.placement
  const checked = saveRoom(game, name, randomUUID(), flat.revision, confirmed, true)
  if (!checked.ok) throw new Error(checked.message)
  expect(publishRoom(game, name, checked.revision)).toMatchObject({ ok: true })
  const installed = openRoom(game, name)
  const installedMap = join(registeredRoomPath(game, name), 'map.json')
  const installedBytes = readFileSync(installedMap)
  const raised = writeMapOutput({
    ...raisedRoom(installed.placement, 6, 3),
    exits: [{ id: 'east', cell: [7, 3] }],
    passEdits: [{ x: 7, y: 2, pass: 'block' }, { x: 7, y: 4, pass: 'block' }, { x: 6, y: 3, pass: 'walk' }]
  }, {})
  if (raised.version !== 3) throw new Error('Expected a room with raised ground')
  const draft = saveRoom(game, name, randomUUID(), installed.revision, raised, false)
  if (!draft.ok) throw new Error(draft.message)
  const message = expect.stringMatching(/출입구 칸 \(7, 3\)과 안쪽 칸 \(6, 3\).*계단/)
  expect(saveRoomVersion(game, name, draft.revision)).toMatchObject({ ok: false, message })
  const scripts = resolve('../godot/addons/workbench_play')
  expect(tryRoomVersion(game, name, draft.revision, scripts)).toMatchObject({ ok: false, message })
  expect(publishRoom(game, name, draft.revision)).toMatchObject({ ok: false, message })
  expect(readFileSync(installedMap)).toEqual(installedBytes)
  const reopened = openRoom(game, name)
  expect(reopened.placement).toMatchObject({ heights: raised.heights, exits: raised.exits })
  const repaired: RoomPlacement = {
    ...raisedRoom(reopened.placement, 5, 3), stairs: [{ cell: [6, 3], up: 'W' }]
  }
  const saved = saveRoom(game, name, randomUUID(), reopened.revision, repaired, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(saveRoomVersion(game, name, saved.revision)).toMatchObject({ ok: true })
  expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: true })
})

it('checks the current prop footprint before saving or trying a quarter-view room version', () => {
  const wide = roomWithWideProp()
  const name = 'exit_footprint_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  const initial = openRoom(game, name)
  const raised = raiseCells(initial.placement, [[5, 3], [6, 3]])
  const draft = writeMapOutput({
    ...raised,
    exits: [{ id: 'east', cell: [7, 3] }],
    props: [{ name: 'test_prop', x: 5, y: 3, pass: 'block', order: 0 }],
    passEdits: [{ x: 7, y: 2, pass: 'block' }, { x: 7, y: 4, pass: 'block' }]
  }, roomFootprints(wide.props))
  const saved = saveRoom(game, name, randomUUID(), initial.revision, draft, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(readPlacement(game, name).pass[3][6]).toBe('#')

  const file = join(registeredRoomPath(game, 'test_prop'), 'prop.json')
  writeJsonAtomic(file, { ...JSON.parse(readFileSync(file, 'utf8')), footprint: [1, 1] })
  const current = openRoom(game, name)
  expect(current.placement.pass[3][6]).toBe('.')
  const message = expect.stringMatching(/출입구 칸 \(7, 3\)과 안쪽 칸 \(6, 3\).*계단/)
  expect.soft(saveRoomVersion(game, name, current.revision)).toMatchObject({ ok: false, message })
  expect.soft(tryRoomVersion(game, name, current.revision, addonScripts)).toMatchObject({ ok: false, message })
})

it('publishes a height-only edit with permission and records the height-face material', () => {
  makeWallRoom(resolve('.'), game, true)
  const name = 'raised_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  const flat = openRoom(game, name)
  const { passCheck, ...confirmed } = flat.placement
  const checked = saveRoom(game, name, randomUUID(), flat.revision, confirmed, true)
  if (!checked.ok) throw new Error(checked.message)
  expect(publishRoom(game, name, checked.revision)).toMatchObject({ ok: true })
  const installed = openRoom(game, name)
  const raised = raisedRoom(installed.placement)
  const saved = saveRoom(game, name, randomUUID(), installed.revision, raised, false)
  if (!saved.ok) throw new Error(saved.message)
  const marker = join(game, 'workbench-map.json')
  writeJsonAtomic(marker, { version: 1, maps: [2] })
  expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: false, message: /맵 3판/ })

  writeJsonAtomic(marker, { version: 1, maps: [2, 3] })
  expect(openRoom(game, name).inGame).toBe(false)
  const published = publishRoom(game, name, saved.revision)
  expect(published, JSON.stringify(published)).toMatchObject({ ok: true, room: { inGame: true } })
  expect(openRoom(game, name).inGame).toBe(true)
  const placed = JSON.parse(readFileSync(join(registeredRoomPath(game, name), 'map.json'), 'utf8'))
  expect(placed).toMatchObject({ version: 3, heightFaces: 'gray_wall', heights: raised.heights })
  const backup = join(registeredRoomPath(game, name), 'map.json')
  rmSync(backup)
  const approval = registrationPreview(game, name)?.approval
  if (!approval) throw new Error('Expected repair approval for the 3판 output')
  expect(registerMake(game, name, { approval, beforeWrite: () => rmSync(marker) }))
    .toMatchObject({ ok: false, message: missingMapHeightRegistrationMessage })
  expect(existsSync(backup)).toBe(false)
  writeJsonAtomic(marker, { version: 1, maps: [3] })
  const metadata = join(registeredRoomPath(game, 'gray_wall'), 'wall.json')
  const originalMetadata = readFileSync(metadata, 'utf8')
  expect(registerMake(game, name, { approval, beforeWrite: () => writeFileSync(metadata, originalMetadata + '\n') }))
    .toMatchObject({ ok: false, message: expect.stringContaining('방을 다시 그리세요') })
  expect(existsSync(backup)).toBe(false)
  writeFileSync(metadata, originalMetadata)
  expect(registerMake(game, name, { approval })).toMatchObject({ ok: true })
  expect(openRoom(game, name).inGame).toBe(true)
  writeFileSync(metadata, readFileSync(metadata, 'utf8') + '\n')
  expect(openRoom(game, name).changedMaterials).toEqual([{ kind: 'wall', name: 'gray_wall' }])
})

it('registers a room with an unchanged legacy wall shade hash', () => {
  copyWallRoom(resolve('.'), game, true)
  const wall = registeredRoomPath(game, 'gray_wall')
  for (const [file, bytes] of quarterBoxWallFiles()) writeFileSync(join(wall, file), bytes)
  const oldHash = hashRoomMaterial(...['wall.json', 'walls.png', 'shade.png'].map(file => readFileSync(join(wall, file))))

  const name = 'new_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  const room = openRoom(game, name)
  const { passCheck, ...confirmed } = room.placement
  const walls = resolveRoomWalls(paintRoomWalls(confirmed, [[7, 7]], 'gray_wall', room.wallSets), room.wallSets, room.placement)
  const saved = saveRoom(game, name, randomUUID(), room.revision, writeMapOutput(walls, roomFootprints(room.props)), true)
  if (!saved.ok) throw new Error(saved.message)
  const interrupted = vi.spyOn(transfer, 'registerMake').mockReturnValueOnce({ ok: false, message: 'interrupted before registration' })
  try {
    expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: false, message: 'interrupted before registration' })
  } finally {
    interrupted.mockRestore()
  }
  expect(JSON.parse(readFileSync(join(game, 'art/make', name, 'map.json'), 'utf8')).materialRevisions.wallSets)
    .toEqual({ gray_wall: oldHash })
  expect(registerMake(game, name, { approval: registrationPreview(game, name)?.approval })).toMatchObject({ ok: true })
  expect(openRoom(game, name)).toMatchObject({ inGame: true, changedMaterials: [] })
})

it('shows only the height registration reason in the task list', () => {
  registerNewRoom()
  const name = 'new_room'
  writeFileSync(placementPath(game, name), JSON.stringify(raisedRoom(openRoom(game, name).placement)))
  const todo = makeEntries('g', game, () => null, new Date().toISOString(), false, () => null).find((entry) => entry.char === name)
  expect(todo).toMatchObject({ place: 'todo', item: { task: missingMapHeightRegistrationMessage } })
})

it.each(recoverySides)('keeps a whole room when two windows change height differently (%s)', (use) => {
  copyWallRoom(resolve('.'), game, true)
  const { placement: base, revision } = openRoom(game, wallRoom)
  expect(saveRoom(game, wallRoom, randomUUID(), revision, raisedRoom(base), false).ok).toBe(true)
  recoverWholeRoom(base, raisedRoom(base, 4, 4), use)
})

it('blocks room and generic registration when the working room needs map version 3', () => {
  registerNewRoom()
  const name = 'new_room'
  writeJsonAtomic(placementPath(game, name), raisedRoom(openRoom(game, name).placement))
  const before = filesUnder(join(game, 'assets'))
  const current = openRoom(game, name)
  expect(publishRoom(game, name, current.revision)).toMatchObject({ ok: false, message: missingMapHeightRegistrationMessage })
  expect(registrationPreview(game, name)).toMatchObject({ state: 'blocked', reason: missingMapHeightRegistrationMessage })
  expect(registerMake(game, name)).toMatchObject({ ok: false, message: missingMapHeightRegistrationMessage })
  expect(filesUnder(join(game, 'assets'))).toEqual(before)
})

function createRaisedRoom() {
  copyWallRoom(resolve('.'), game, true)
  writeJsonAtomic(join(game, 'workbench-map.json'), { version: 1, maps: [2, 3] })
  const name = 'raised_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  const room = openRoom(game, name)
  const { passCheck, ...confirmed } = room.placement
  const saved = saveRoom(game, name, randomUUID(), room.revision, raisedRoom(confirmed), true)
  if (!saved.ok) throw new Error(saved.message)
  return { name, revision: saved.revision }
}

it.each(['room editor', 'generic registration'])('replaces an installed v3 room with v2 via %s after support for 3 is removed', (route) => {
  const { name, revision } = createRaisedRoom()
  expect(publishRoom(game, name, revision)).toMatchObject({ ok: true })
  const installed = join(registeredRoomPath(game, name), 'map.json')
  writeJsonAtomic(join(game, 'workbench-map.json'), { version: 1, maps: [2] })
  const room = openRoom(game, name)
  const flat = withoutMapHeight(room.placement)
  const saved = saveRoom(game, name, randomUUID(), room.revision, flat, false)
  if (!saved.ok) throw new Error(saved.message)
  if (route === 'room editor') {
    expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: true })
  } else {
    const interrupted = vi.spyOn(transfer, 'registerMake').mockReturnValueOnce({ ok: false, message: 'interrupted before registration' })
    try {
      expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: false, message: 'interrupted before registration' })
    } finally {
      interrupted.mockRestore()
    }
    const approval = registrationPreview(game, name)?.approval
    expect(registerMake(game, name, { approval })).toMatchObject({ ok: true })
  }
  expect(JSON.parse(readFileSync(installed, 'utf8'))).toMatchObject({ version: 2 })
})

it('rejects a Python-rendered raised room after a placed light changes', () => {
  const { name } = createRaisedRoom()
  const maker = join(game, 'art/make', name)
  const path = placementPath(game, name)
  const room = readPlacement(game, name)
  const specPath = join(maker, 'spec.json')
  const spec = JSON.parse(readFileSync(specPath, 'utf8'))
  const ids = new Map(room.terrains.map(({ id, color }) => [id, `color:${color.toLowerCase()}`]))
  const terrain = room.terrain.map((row) => row.map((id) => ids.get(id)!))
  const terrains = room.terrains.map((entry) => ({ ...entry, id: ids.get(entry.id)! }))
  writeJsonAtomic(specPath, { ...spec, criteria: { ...spec.criteria, palette: { ...spec.criteria.palette, colors: terrains.map(({ color }) => color) } } })
  const manifestPath = join(maker, 'requests/manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  writeJsonAtomic(manifestPath, { ...manifest, specSha256: sha256File(specPath) })
  writeJsonAtomic(path, { ...room, terrain, terrains, brightness: 70, props: [{ name: 'test_prop', x: 4, y: 4, order: 0 }] })
  const metadata = join(registeredRoomPath(game, 'test_prop'), 'prop.json')
  const prop = JSON.parse(readFileSync(metadata, 'utf8'))
  writeJsonAtomic(metadata, { ...prop, light: { color: '#FFECAA', radius: 16.5, at: [8, 12] } })
  mkdirSync(join(maker, '02-pixel'), { recursive: true })
  writeJsonAtomic(join(maker, '02-pixel/terrain.json'), { version: 1, terrain, terrains })
  const settingsPath = join(game, '.workbench/settings.json')
  writeJsonAtomic(settingsPath, { ...JSON.parse(readFileSync(settingsPath, 'utf8')), version: 1 })
  rmSync(join(maker, 'status.json'))
  const render = spawnSync('python3', [resolve('../tools/map/map.py'), maker], { timeout: 30_000, killSignal: 'SIGKILL', encoding: 'utf8' })
  const statusFile = join(maker, 'status.json')
  const status = existsSync(statusFile) ? JSON.parse(readFileSync(statusFile, 'utf8')) as StatusFile : null
  expect(render.status, [status?.steps['05-map']?.message, render.stdout, render.stderr].filter(Boolean).join('\n')).toBe(0)
  if (!status) throw new Error('Python did not create status.json')
  expect(status.steps['05-map'].state).toBe('needs_review')
  status.steps['05-map'].state = 'done'
  writeJsonAtomic(statusFile, status)

  writeJsonAtomic(metadata, { ...prop, light: { color: '#FFECAA', radius: 32, at: [8, 12] } })
  expect(registerMake(game, name)).toMatchObject({ ok: false, message: expect.stringContaining('방을 다시 그리세요') })
  expect(existsSync(registeredRoomPath(game, name))).toBe(false)
  writeJsonAtomic(metadata, { ...prop, light: { color: '#FFECAA', radius: 16.5, at: [8, 12] } })
  expect(registerMake(game, name)).toMatchObject({ ok: true })
})

it('requires map version 3 support when repairing the prior installed render of a now flat room', () => {
  const { name, revision } = createRaisedRoom()
  expect(publishRoom(game, name, revision)).toMatchObject({ ok: true })
  const room = openRoom(game, name)
  const saved = saveRoom(game, name, randomUUID(), room.revision, withoutMapHeight(room.placement), false)
  if (!saved.ok) throw new Error(saved.message)
  const installed = join(registeredRoomPath(game, name), 'map.json')
  rmSync(installed)
  const preview = registrationPreview(game, name)
  const approval = preview?.approval
  if (!approval) throw new Error(JSON.stringify(preview))
  const result = registerMake(game, name, { approval,
    beforeWrite: () => writeJsonAtomic(join(game, 'workbench-map.json'), { version: 1, maps: [2] }) })
  expect(result).toMatchObject({ ok: false, message: mapHeightRegistrationMessage })
  expect(existsSync(installed)).toBe(false)
})

it.each(['version', 'heights', 'stairs', 'heightFaces', 'brightness'])('requires a new render before generic registration when the room changes %s', (field) => {
  const { name, revision } = createRaisedRoom()
  const interrupted = vi.spyOn(transfer, 'registerMake').mockReturnValueOnce({ ok: false, message: 'interrupted before registration' })
  try {
    expect(publishRoom(game, name, revision)).toMatchObject({ ok: false })
  } finally {
    interrupted.mockRestore()
  }
  expect(registrationPreview(game, name)?.state).toBe('new')
  const placement = readPlacement(game, name)
  if (placement.version !== 3) throw new Error('Expected a raised working room')
  const changed = {
    version: withoutMapHeight(placement),
    heights: { ...placement, heights: placement.heights.map((row, y) => y === 2 ? row.slice(0, 2) + '2' + row.slice(3) : row) },
    stairs: { ...placement, stairs: [{ cell: [2, 3], up: 'N' }] },
    heightFaces: { ...placement, heightFaces: 'another_wall' },
    brightness: { ...placement, brightness: 70 }
  }[field]
  expect(changed?.pass).toEqual(placement.pass)
  expect(changed).not.toEqual(placement)
  writeJsonAtomic(placementPath(game, name), changed)
  expect(registerMake(game, name)).toMatchObject({ ok: false,
    message: '제작 화면에서 05를 다시 실행해 방의 높이와 밝기를 제작본에 반영하세요.' })
  expect(existsSync(registeredRoomPath(game, name))).toBe(false)
})

it('rechecks the map version after a registration approval, including inside the generic registration lock', () => {
  const dir = registerNewRoom()
  const name = 'new_room'
  rmSync(join(dir, 'map.json'))
  const room = openRoom(game, name)
  const prompted = publishRoom(game, name, room.revision)
  if (prompted.ok || !prompted.approval) throw new Error('Expected repair approval')
  const approval = registrationPreview(game, name)?.approval
  if (!approval) throw new Error('Expected registration approval')
  const before = filesUnder(join(game, 'assets'))
  const makeHeightWork = () => writeFileSync(placementPath(game, name), JSON.stringify(raisedRoom(room.placement)))
  const lateChange = vi.fn(makeHeightWork)
  expect(registerMake(game, name, { approval, beforeWrite: lateChange })).toMatchObject({ ok: false, message: missingMapHeightRegistrationMessage })
  expect(lateChange).toHaveBeenCalledOnce()
  expect(publishRoom(game, name, openRoom(game, name).revision, undefined, prompted.approval)).toMatchObject({ ok: false, message: missingMapHeightRegistrationMessage })
  expect(filesUnder(join(game, 'assets'))).toEqual(before)
})

it('does not register a v3 room through 05-map confirmation', async () => {
  registerNewRoom()
  const name = 'new_room'
  const room = openRoom(game, name)
  writeFileSync(placementPath(game, name), JSON.stringify(raisedRoom(room.placement)))
  const before = filesUnder(join(game, 'assets'))
  expect(await finishMake('g', name)).toMatchObject({ ok: false, message: expect.stringContaining(missingMapHeightRegistrationMessage) })
  expect(filesUnder(join(game, 'assets'))).toEqual(before)
})

it('puts a room again when only its brightness changes, needs a light-aware add-on and merges a brightness-only draft', () => {
  const original = openRoom(game, legacyRoom)
  original.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, legacyRoom, randomUUID(), original.revision, original.placement, false)).toMatchObject({ ok: true })
  expect(createRoom(game, legacyRoom, 'lit_room', [8, 8])).toEqual({ ok: true })
  const blank = openRoom(game, 'lit_room')
  const { passCheck, ...confirmed } = blank.placement
  const saved = saveRoom(game, 'lit_room', randomUUID(), blank.revision, confirmed, true)
  if (!saved.ok) throw new Error(saved.message)
  const first0 = publishRoom(game, 'lit_room', saved.revision)
  expect(first0, JSON.stringify(first0)).toMatchObject({ ok: true })
  const registered = join(registeredRoomPath(game, 'lit_room'), 'map.json')
  const installed = openRoom(game, 'lit_room')
  expect(installed.inGame).toBe(true)
  const scripts = resolve('../godot/addons/workbench_play')
  const scene = makeRoomScene(game, 'lit_room', installed.revision, scripts)
  expect(scene.ok).toBe(true)
  expect(openRoom(game, 'lit_room').sceneCurrent).toBe(true)

  // Only the brightness changes: the installed room and the numbered scene are no longer current.
  const dim = saveRoom(game, 'lit_room', randomUUID(), installed.revision, { ...installed.placement, brightness: 50 }, true)
  if (!dim.ok) throw new Error(dim.message)
  const dimmed = openRoom(game, 'lit_room')
  expect(dimmed.inGame).toBe(false)
  expect(dimmed.sceneCurrent).toBe(false)
  // A game whose add-on predates room lights cannot take it.
  writeFileSync(join(game, 'addons/workbench_play/map.gd'), 'extends Node2D\n')
  // The room editor shows the add-on update button beside this message.
  expect(publishRoom(game, 'lit_room', dim.revision)).toMatchObject({ ok: false, message: expect.stringContaining('방 밝기와 빛'), addonOutdated: true })
  cpSync(scripts, join(game, 'addons/workbench_play'), { recursive: true })
  expect(publishRoom(game, 'lit_room', dim.revision)).toMatchObject({ ok: true, room: { inGame: true } })
  expect(JSON.parse(readFileSync(registered, 'utf8')).brightness).toBe(50)

  // Back to the default: the field goes away and the room must be put in again.
  const reset = openRoom(game, 'lit_room')
  const { brightness, ...plain } = reset.placement
  expect(brightness).toBe(50)
  const bright = saveRoom(game, 'lit_room', randomUUID(), reset.revision, plain, true)
  if (!bright.ok) throw new Error(bright.message)
  expect(openRoom(game, 'lit_room').inGame).toBe(false)
  expect(publishRoom(game, 'lit_room', bright.revision)).toMatchObject({ ok: true })
  expect(JSON.parse(readFileSync(registered, 'utf8'))).not.toHaveProperty('brightness')

  // Two windows: one saves a terrain stroke, the other only dims the room. Recovery keeps both and drops the draft.
  const first = openRoom(game, 'lit_room')
  const second = openRoom(game, 'lit_room')
  first.placement.terrain[0][0] = lava
  const stroke = saveRoom(game, 'lit_room', randomUUID(), first.revision, writeMapOutput(first.placement, {}), false)
  if (!stroke.ok) throw new Error(stroke.message)
  const draft = keepRoomDraft(game, 'lit_room', randomUUID(), { ...second.placement, brightness: 40 }, second.placement)
  const recovered = openRoom(game, 'lit_room', draft)
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement.terrain[0][0]).toBe(lava)
  expect(recovered.placement.brightness).toBe(40)
  // Both windows changed the brightness differently: the user chooses.
  const third = openRoom(game, 'lit_room')
  const fourth = openRoom(game, 'lit_room')
  const other = saveRoom(game, 'lit_room', randomUUID(), third.revision, { ...third.placement, brightness: 70 }, false)
  if (!other.ok) throw new Error(other.message)
  const clash = keepRoomDraft(game, 'lit_room', randomUUID(), { ...fourth.placement, brightness: 30 }, fourth.placement)
  expect(openRoom(game, 'lit_room', clash).recovery?.conflicts).toMatchObject([{ kind: 'placement', id: 'brightness', saved: '70%', mine: '30%' }])
})

it('keeps the campfire when two windows changed the room, and asks when both moved it', () => {
  const room = (name = legacyRoom) => openRoom(game, name)
  const save = (from: ReturnType<typeof openRoom>, change: Partial<RoomPlacement>) => {
    const saved = saveRoom(game, legacyRoom, randomUUID(), from.revision, { ...from.placement, ...change } as RoomPlacement, false)
    if (!saved.ok) throw new Error(saved.message)
  }
  const draftOf = (from: ReturnType<typeof openRoom>, change: Partial<RoomPlacement>) =>
    openRoom(game, legacyRoom, keepRoomDraft(game, legacyRoom, randomUUID(), { ...from.placement, ...change } as RoomPlacement, from.placement))
  const [first, second] = [room(), room()]
  save(first, { brightness: 80 })
  const recovered = draftOf(second, { rest: [40, 60] })
  expect(recovered.recovery).toBeUndefined()
  expect(recovered.placement).toMatchObject({ rest: [40, 60], brightness: 80 })
  const [third, fourth] = [room(), room()]
  save(third, { rest: [80, 60] })
  expect(draftOf(fourth, { brightness: 50 }).placement).toMatchObject({ rest: [80, 60], brightness: 50 })
  const [fifth, sixth] = [room(), room()]
  save(fifth, { rest: [96, 60] })
  expect(draftOf(sixth, { rest: undefined }).recovery?.conflicts).toMatchObject([{ kind: 'placement', id: 'rest', name: '모닥불', saved: '96, 60', mine: '빠짐' }])
})

it('marks a numbered scene stale when a placed prop starts giving off light', () => {
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Room"\n')
  const initial = openRoom(game, legacyRoom)
  const placed = { ...initial.placement, props: [{ name: 'extra_rock', x: 7, y: 5, order: 0 }] }
  const saved = saveRoom(game, legacyRoom, randomUUID(), initial.revision, placed, false)
  if (!saved.ok) throw new Error(saved.message)
  expect(makeRoomScene(game, legacyRoom, saved.revision, resolve('../godot/addons/workbench_play')).ok).toBe(true)
  expect(openRoom(game, legacyRoom).sceneCurrent).toBe(true)
  const meta = join(game, initial.props.extra_rock.folder!, 'prop.json')
  writeFileSync(meta, JSON.stringify({ ...JSON.parse(readFileSync(meta, 'utf8')), light: { color: '#ffc773', radius: 96, at: [8, 4] } }))
  const relit = openRoom(game, legacyRoom)
  expect(relit.props.extra_rock.light).toMatchObject({ radius: 96 })
  expect(relit.sceneCurrent).toBe(false)
})

it('does not replay a brightness edit already saved by another window', () => {
  saveRoomWithWalls([[3, 3]])
  const initial = openRoom(game, 'new_room')
  const base = initial.placement
  const paint = (material: 'gray_wall:low' | null) => writeMapOutput(
    resolveRoomWalls(paintRoomWalls(base, [[3, 3]], material, initial.wallSets), initial.wallSets, base), {})
  expect(saveRoom(game, 'new_room', randomUUID(), initial.revision, { ...paint(null), brightness: 55 }, false)).toMatchObject({ ok: true })
  const draft = keepRoomDraft(game, 'new_room', randomUUID(), { ...paint('gray_wall:low'), brightness: 55 }, base)
  const first = openRoom(game, 'new_room', draft)
  expect(first.recovery?.conflicts.map(({ id }) => id)).toEqual(['wall:3,3'])

  const other = openRoom(game, 'new_room')
  expect(saveRoom(game, 'new_room', randomUUID(), other.revision, { ...other.placement, brightness: 70 }, false)).toMatchObject({ ok: true })
  const second = openRoom(game, 'new_room', draft)
  expect(second.recovery?.conflicts.map(({ id }) => id)).toEqual(['wall:3,3'])
  expect(second.placement.brightness).toBe(70)
})

it('requires a shadow-free loader to publish a side-view room even when brightness is ignored', () => {
  const source = join(registeredRoomPath(game, legacyRoom), 'map.json')
  const map = JSON.parse(readFileSync(source, 'utf8'))
  writeJsonAtomic(source, { ...map, view: 'side', props: [] })
  expect(createRoom(game, legacyRoom, 'side_room', [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, 'side_room')
  expect(room.settings.view).toBe('side')
  const { passCheck, ...placement } = room.placement
  const saved = saveRoom(game, 'side_room', randomUUID(), room.revision, { ...placement, brightness: 55 }, true)
  if (!saved.ok) throw new Error(saved.message)
  const loader = join(game, 'addons/workbench_play/map.gd')
  const current = readFileSync(loader, 'utf8')
  writeFileSync(loader, current.replace(/^const SHADOW_FREE_ROOM_API := 1$/m, ''))
  expect(publishRoom(game, 'side_room', saved.revision)).toMatchObject({ ok: false, addonOutdated: true })
  writeFileSync(loader, current)
  const result = publishRoom(game, 'side_room', saved.revision)
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true })
})

it('asks for a new add-on only while bright outside ground is enabled', () => {
  registerNewRoom()
  const room = openRoom(game, 'new_room')
  expect(room.placement.brightOutside).toBe(true)
  const loader = join(game, 'addons/workbench_play/map.gd')
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const BRIGHT_OUTSIDE_API := .*$/m, ''))
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({
    ok: false, addonOutdated: true, message: expect.stringContaining('방 밖')
  })
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, { ...room.placement, brightOutside: false }, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })
})

it('asks for a new add-on before a smooth ground whose edge an old map.gd leaves open', () => {
  installSmoothTiles()
  registerNewRoom()
  expect(installedFilmRoom(game, 'new_room').ground.display).toBe('smooth')
  const loader = join(game, 'addons/workbench_play/map.gd')
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const SMOOTH_OUTSIDE_API := .*$/m, ''))
  expect(publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)).toMatchObject({ ok: false, addonOutdated: true, message: expect.stringContaining('가장자리') })
})

it('asks for a new add-on only when a character moves while it stands', () => {
  registerNewRoom()
  const talk = join(game, 'addons/workbench_play/room_talk.gd')
  writeFileSync(talk, readFileSync(talk, 'utf8').replace(/^const IDLE_API := .*$/m, ''))
  const room = openRoom(game, 'new_room')
  const actor = { asset: Object.keys(room.actors)[0] ?? 'film_actor', at: [40, 40] as [number, number], scale: 1, tag: 'npc', order: 900 }
  const put = (idle: object) => {
    const { revision, placement } = openRoom(game, 'new_room')
    const saved = saveRoom(game, 'new_room', randomUUID(), revision, { ...placement, actors: [{ ...actor, ...idle }] }, true)
    if (!saved.ok) throw new Error(saved.message)
    return publishRoom(game, 'new_room', saved.revision)
  }
  expect(put({ idleMotion: 'idle' })).toMatchObject({ ok: false, addonOutdated: true, message: expect.stringContaining('가만히 있을 때') })
  expect((put({}) as { message?: string }).message ?? '').not.toContain('가만히 있을 때')
})

it('asks for a new add-on only for dialogue with post-line actions or a repeat policy', () => {
  registerNewRoom()
  const talk = join(game, 'addons/workbench_play/room_talk.gd')
  writeFileSync(talk, readFileSync(talk, 'utf8').replace(/^const AFTER_API := .*$/m, ''))
  const room = openRoom(game, 'new_room')
  const actor = { asset: Object.keys(room.actors)[0] ?? 'film_actor', at: [40, 40] as [number, number], scale: 1, tag: 'npc', order: 900 }
  const put = (talk: MapTalk) => {
    const { revision, placement } = openRoom(game, 'new_room')
    const saved = saveRoom(game, 'new_room', randomUUID(), revision, { ...placement, actors: [{ ...actor, talk }] }, true)
    if (!saved.ok) throw new Error(saved.message)
    return publishRoom(game, 'new_room', saved.revision)
  }
  const lines = ['받아!']
  const outdated = { ok: false, addonOutdated: true, message: expect.stringContaining('대사 뒤') }
  expect(put({ lines, again: 'off' })).toMatchObject(outdated)
  expect(put({ lines, again: { line: '고마워!' } })).toMatchObject(outdated)
  expect(put({ lines, lineMotions: [{ line: lines[0], motion: null, after: { speakerIdle: 'idle' } }] })).toMatchObject(outdated)
  expect((put({ lines }) as { message?: string }).message ?? '').not.toContain('대사 뒤')
})

it('asks for a new add-on before publishing a prop whose cells follow its flip', () => {
  const wide = roomWithWideProp()
  const name = 'flip_loader_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toMatchObject({ ok: true })
  const loader = join(game, 'addons/workbench_play/map.gd')
  const current = readFileSync(loader, 'utf8')
  const put = (swapFootprint: boolean) => {
    const { revision, placement: { passCheck: _, ...placement } } = openRoom(game, name)
    const props = [{ name: 'test_prop', x: 3, y: 3, facing: 'left' as const, swapFootprint, order: 0 }]
    const saved = saveRoom(game, name, randomUUID(), revision, writeMapOutput({ ...placement, props }, roomFootprints(wide.props)), true)
    if (!saved.ok) throw new Error(saved.message)
    return publishRoom(game, name, saved.revision)
  }
  try {
    writeFileSync(loader, current.replace(/^const FLIP_BLOCK_API := 1$/m, ''))
    expect(put(true)).toMatchObject({ ok: false, addonOutdated: true, message: expect.stringContaining('뒤집은 소품') })
    expect((put(false) as { message?: string }).message ?? '').not.toContain('뒤집은 소품')
    writeFileSync(loader, current)
    expect((put(true) as { message?: string }).message ?? '').not.toContain('뒤집은 소품')
  } finally {
    writeFileSync(loader, current)
  }
})

it('requires a shadow-free loader for an unlit quarter room with drawable ground', () => {
  registerNewRoom()
  const room = openRoom(game, 'new_room')
  expect(room.placement.terrains.some(({ draw }) => draw !== false)).toBe(true)
  const loader = join(game, 'addons/workbench_play/map.gd')
  const current = readFileSync(loader, 'utf8')
  writeFileSync(loader, 'extends Node2D\n')
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: false, addonOutdated: true })
  writeFileSync(loader, current)
  expect(publishRoom(game, 'new_room', room.revision)).toMatchObject({ ok: true })
  const relaid = openRoom(game, 'new_room')
  relaid.placement.terrain[0][1] = lava
  const saved = saveRoom(game, 'new_room', randomUUID(), relaid.revision, relaid.placement, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })
  expect(JSON.parse(readFileSync(join(registeredRoomPath(game, 'new_room'), 'map.json'), 'utf8')).terrain[0][1]).toBe(lava)

  const installed = openRoom(game, 'new_room')
  const dark = saveRoom(game, 'new_room', randomUUID(), installed.revision, { ...installed.placement, brightness: 55 }, true)
  if (!dark.ok) throw new Error(dark.message)
  writeFileSync(loader, 'extends Node2D\n')
  expect(publishRoom(game, 'new_room', dark.revision)).toMatchObject({ ok: false, message: expect.stringContaining('방 밝기') })
})

it('requires the current loader for a lit quarter room at approval and when already installed', () => {
  const registered = registerNewRoom()
  const room = openRoom(game, 'new_room')
  const dark = saveRoom(game, 'new_room', randomUUID(), room.revision, { ...room.placement, brightness: 55 }, true)
  if (!dark.ok) throw new Error(dark.message)
  expect(publishRoom(game, 'new_room', dark.revision)).toMatchObject({ ok: true })
  const before = filesUnder(registered)
  const loader = join(game, 'addons/workbench_play/map.gd')
  const currentLoader = readFileSync(loader, 'utf8')
  const oldLoader = 'extends Node2D\n'
  const lightProblem = { ok: false, message: expect.stringContaining('방 밝기') }
  writeFileSync(loader, oldLoader)
  expect(publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)).toMatchObject(lightProblem)
  expect(filesUnder(registered)).toEqual(before)

  writeFileSync(loader, currentLoader)
  const recordFile = join(game, 'art/make/new_room/registered-v2.json')
  const record = JSON.parse(readFileSync(recordFile, 'utf8'))
  delete record.files['map-ground.png']
  record.preservedLegacyPaths = ['map-ground.png']
  writeJsonAtomic(recordFile, record)
  const prepared = publishRoom(game, 'new_room', openRoom(game, 'new_room').revision)
  if (prepared.ok || !prepared.revision || !prepared.approval) throw new Error(JSON.stringify(prepared))
  expect(prepared.approval.phase).toBe('prepared')
  writeFileSync(loader, oldLoader)
  expect(publishRoom(game, 'new_room', prepared.revision, undefined, prepared.approval)).toMatchObject(lightProblem)
  expect(filesUnder(registered)).toEqual(before)
  expect(JSON.parse(readFileSync(recordFile, 'utf8'))).toEqual(record)
  writeFileSync(loader, currentLoader.replace(/^const OUTSIDE_API := .*\n/m, ''))
  const stale = publishRoom(game, 'new_room', prepared.revision, undefined, prepared.approval)
  expect(stale).toMatchObject({ ok: false, revision: prepared.revision, message: expect.stringContaining('방 밖 바닥을 그리는 애드온이 바뀌었습니다.') })
  expect(stale).not.toHaveProperty('approval')
  expect(filesUnder(registered)).toEqual(before)
  writeFileSync(loader, currentLoader)
  expect(publishRoom(game, 'new_room', prepared.revision, undefined, prepared.approval)).toMatchObject({ ok: true })
})

it('marks a numbered scene with walls stale if it was exported using an older loader', () => {
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Room"\n')
  const revision = saveRoomWithWalls([[3, 3]])
  const oldScripts = join(root, 'old-addon')
  cpSync(addonScripts, oldScripts, { recursive: true })
  const loader = join(oldScripts, 'map.gd')
  writeFileSync(loader, readFileSync(loader, 'utf8').replace(/^const LIGHT_API := \d+$/m, ''))
  expect(makeRoomScene(game, 'new_room', revision, oldScripts)).toMatchObject({ ok: true })
  expect(openRoom(game, 'new_room').sceneCurrent).toBe(false)
  expect(makeRoomScene(game, 'new_room', revision, addonScripts)).toMatchObject({ ok: true })
  expect(openRoom(game, 'new_room').sceneCurrent).toBe(true)
})

it('uses the installed outside floor rule for the room and its numbered scene', () => {
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Room"\n')
  const revision = saveRoomWithWalls([[3, 3]])
  const bundled = join(root, 'bundled-addon')
  cpSync(addonScripts, bundled, { recursive: true })
  const installed = join(game, 'addons/workbench_play/map.gd')
  mkdirSync(dirname(installed), { recursive: true })
  const old = readFileSync(join(bundled, 'map.gd'), 'utf8').replace(/^const OUTSIDE_API := \d+$/m, '')
  const modern = old + '\nconst OUTSIDE_API := 1\n'
  writeFileSync(installed, old)
  writeFileSync(join(bundled, 'map.gd'), modern)
  expect(openRoom(game, 'new_room').outsideFloor).toBe(false)
  const legacy = makeRoomScene(game, 'new_room', revision, bundled)
  if (!legacy.ok) throw new Error(legacy.message)
  expect(readFileSync(join(game, legacy.scene.path), 'utf8')).toContain('outside_floor_copies = true')
  expect(openRoom(game, 'new_room').sceneCurrent).toBe(true)

  writeFileSync(installed, modern)
  const reopened = openRoom(game, 'new_room')
  expect(reopened).toMatchObject({ outsideFloor: true, sceneCurrent: false })
  const updated = makeRoomScene(game, 'new_room', reopened.revision, bundled)
  if (!updated.ok) throw new Error(updated.message)
  expect(readFileSync(join(game, updated.scene.path), 'utf8')).not.toContain('outside_floor_copies')
  expect(openRoom(game, 'new_room').sceneCurrent).toBe(true)
})

it('compares a placed prop light with the light used when the room was installed', () => {
  registerNewRoom()
  const room = openRoom(game, 'new_room')
  const props = [{ name: 'extra_rock', x: 3, y: 3, order: 0 }]
  const saved = saveRoom(game, 'new_room', randomUUID(), room.revision, { ...room.placement, props }, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, 'new_room', saved.revision)).toMatchObject({ ok: true })
  const meta = join(game, room.props.extra_rock.folder!, 'prop.json')
  const unlit = JSON.parse(readFileSync(meta, 'utf8'))
  writeJsonAtomic(meta, { ...unlit, light: { color: '#ffc773', radius: 96, at: [8, 4] } })
  const relit = openRoom(game, 'new_room')
  expect(relit.changedMaterials).toMatchObject([{ kind: 'prop', name: 'extra_rock' }])
  const loader = join(game, 'addons/workbench_play/map.gd')
  const currentLoader = readFileSync(loader)
  writeFileSync(loader, 'extends Node2D\n')
  expect(publishRoom(game, 'new_room', relit.revision)).toMatchObject({ ok: false, message: expect.stringContaining('빛 내는 소품') })
  writeFileSync(loader, currentLoader)
  expect(publishRoom(game, 'new_room', relit.revision)).toMatchObject({ ok: true, room: { changedMaterials: [] } })
  writeJsonAtomic(meta, unlit)
  expect(openRoom(game, 'new_room').changedMaterials).toMatchObject([{ kind: 'prop', name: 'extra_rock' }])
})


it.each(['bundled', 'own'])('keeps the imported picture bytes with the %s loader', (support) => {
  const original = openRoom(game, legacyRoom)
  original.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, legacyRoom, randomUUID(), original.revision, original.placement, false)).toMatchObject({ ok: true })
  const name = 'picture_room'
  expect(createRoom(game, legacyRoom, name, [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, name)
  const source = join(root, 'Far Shelves.png')
  const image = new PNG({ width: 80, height: 40 })
  image.data.fill(127)
  const bytes = PNG.sync.write(image)
  const tooWide = Buffer.from(bytes)
  tooWide.writeUInt32BE(4097, 16)
  writeFileSync(source, tooWide)
  expect(importRoomPicture(game, name, source)).toMatchObject({ ok: false, message: expect.stringContaining('4096px') })
  writeFileSync(source, bytes)

  const installedScript = join(game, 'addons/workbench_play/map.gd')
  writeFileSync(installedScript, 'extends Node2D\n')
  const imported = importRoomPicture(game, name, source)
  if (!imported.ok) throw new Error(imported.message)
  expect(imported).toMatchObject({ addonOutdated: true, picture: { id: 'far-shelves', at: [0, 0], layer: 'back', order: 0 } })
  expect(openRoom(game, name).revision).toBe(room.revision)
  const { passCheck, ...placement } = room.placement
  const picture = { ...imported.picture, at: [-3, -1] as [number, number], display: 'smooth' as const, resolution: 2.5, parallax: 0.5 }
  const workingFile = join(dirname(placementPath(game, name)), picture.file)
  expect(readFileSync(workingFile)).toEqual(bytes)
  const frontImage = new PNG({ width: 10, height: 10 })
  for (let i = 0; i < frontImage.data.length; i += 4) frontImage.data.set([250, 60, 130, 255], i)
  const frontSource = join(root, 'Foreground.png')
  writeFileSync(frontSource, PNG.sync.write(frontImage))
  const frontImport = importRoomPicture(game, name, frontSource)
  if (!frontImport.ok) throw new Error(frontImport.message)
  const front = { ...frontImport.picture, at: [4, 5] as [number, number],
    layer: 'front' as const, display: 'smooth' as const, resolution: 2.5 }
  const pictures = [picture, front]

  const saved = saveRoom(game, name, randomUUID(), room.revision, { ...placement, pictures }, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(openRoom(game, name)).toMatchObject({ placement: { pictures, pass: placement.pass }, pictureAddonOutdated: true })
  expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: false, addonOutdated: true })

  const scripts = join(root, 'current-addon')
  cpSync(addonScripts, scripts, { recursive: true })
  const loaderPath = join(scripts, 'map.gd')
  const loader = readFileSync(loaderPath, 'utf8')
  if (!loader.includes('const PICTURE_API')) writeFileSync(loaderPath, loader + '\nconst PICTURE_API := 1\n')
  if (support === 'own') {
    useOwnRoomLoader(game, ['groundMotion'])
    expect(publishRoom(game, name, saved.revision)).toMatchObject({
      ok: false, message: expect.stringContaining('게임의 방 로더가 이 방 형식의 그림을 지원하는지 확인할 수 없습니다.')
    })
    useOwnRoomLoader(game, ['pictures'])
  } else cpSync(scripts, join(game, 'addons/workbench_play'), { recursive: true })
  const published = publishRoom(game, name, saved.revision)
  if (!published.ok || !('room' in published)) throw new Error(published.ok ? published.reopenProblem : published.message)
  expect(published.room).toMatchObject({ inGame: true, pictureAddonOutdated: false })
  const registered = registeredRoomPath(game, name)
  expect(readFileSync(join(registered, picture.file))).toEqual(bytes)
  expect(JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8')).pictures).toEqual(pictures)
  const loaded = published.room.placement
  const [ox, oy] = loaded.preview.origin
  const preview = PNG.sync.read(readFileSync(join(registered, 'map-preview.png')))
  const ground = PNG.sync.read(readFileSync(join(registered, 'map-ground.png')))
  const rgba = (png: PNG, x: number, y: number) => [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x + 1) * 4)]
  expect(rgba(preview, ox + 4, oy + 5)).toEqual([250, 60, 130, 255])
  expect(rgba(ground, 4, 5)).not.toEqual([250, 60, 130, 255])
  expect(rgba(preview, ox + 8, oy + 5)).not.toEqual([250, 60, 130, 255])
  const record = JSON.parse(readFileSync(join(game, 'art/make', name, 'registered-v2.json'), 'utf8'))
  expect(record.files[picture.file]).toMatchObject({ sha256: sha256File(workingFile), source: `05-map/${picture.file}` })

  const scene = makeRoomScene(game, name, published.room.revision, scripts)
  if (!scene.ok) throw new Error(scene.message)
  expect(readFileSync(join(game, dirname(scene.scene.path), picture.file))).toEqual(bytes)
  expect(openRoom(game, name).sceneCurrent).toBe(true)
  image.data[0] = 255
  writeFileSync(workingFile, PNG.sync.write(image))
  expect(openRoom(game, name)).toMatchObject({ sceneCurrent: false, inGame: false })
})

it.each(['before-commit', 'after-commit'] as const)('recovers room picture removal interrupted at %s', checkpoint => {
  const registered = registerNewRoom()
  const name = 'new_room'
  const loaderPath = join(game, 'addons/workbench_play/map.gd')
  const loader = readFileSync(loaderPath, 'utf8')
  if (!loader.includes('const PICTURE_API')) writeFileSync(loaderPath, loader + '\nconst PICTURE_API := 1\n')
  const initial = openRoom(game, name)
  const source = join(root, 'Removed.png')
  const image = new PNG({ width: 10, height: 10 })
  image.data.fill(255)
  const bytes = PNG.sync.write(image)
  writeFileSync(source, bytes)
  const imported = importRoomPicture(game, name, source)
  if (!imported.ok) throw new Error(imported.message)
  const removed = imported.picture
  const retainedSource = join(root, 'Retained.png')
  writeFileSync(retainedSource, bytes)
  const retained = importRoomPicture(game, name, retainedSource)
  if (!retained.ok) throw new Error(retained.message)
  const save = (room: ReturnType<typeof openRoom>, pictures: typeof initial.placement.pictures) => {
    const result = saveRoom(game, name, randomUUID(), room.revision, { ...room.placement, pictures }, true)
    if (!result.ok) throw new Error(result.message)
    return result.revision
  }
  const added = save(initial, [removed, retained.picture])
  const first = publishRoom(game, name, added)
  if (!first.ok || !('room' in first)) throw new Error(JSON.stringify(first))
  const gameFile = join(registered, removed.file)
  const gameMap = join(registered, 'map.json')
  const unowned = join(registered, 'pictures/unowned.png')
  const workingFile = join(dirname(placementPath(game, name)), removed.file)
  const recordPath = join(game, 'art/make', name, 'registered-v2.json')
  const firstMap = readFileSync(gameMap)
  const firstRecord = readFileSync(recordPath)
  expect(readFileSync(gameFile)).toEqual(bytes)
  writeFileSync(unowned, bytes)

  save(first.room, [retained.picture])
  image.data[0] = 0
  const edited = PNG.sync.write(image)
  writeFileSync(gameFile, edited)
  expect(publishRoom(game, name, openRoom(game, name).revision)).toMatchObject({
    ok: false,
    registration: { fileChoices: { files: [{ path: removed.file, keep: true, replace: true, removes: true }] } }
  })
  expect(readFileSync(gameFile)).toEqual(edited)
  expect(readFileSync(gameMap)).toEqual(firstMap)
  expect(readFileSync(recordPath)).toEqual(firstRecord)

  writeFileSync(gameFile, bytes)
  const approveRemoval = () => {
    const prepared = publishRoom(game, name, openRoom(game, name).revision)
    if (prepared.ok || !prepared.revision || !prepared.registration?.fileChoices) throw new Error(JSON.stringify(prepared))
    const token = JSON.stringify({ token: prepared.registration.fileChoices.token, files: { [removed.file]: 'replace' } })
    return { revision: prepared.revision, approval: { phase: 'prepared' as const, token } }
  }
  const { revision, approval } = approveRemoval()
  const interrupt = vi.spyOn(transfer, 'registerMake').mockImplementationOnce((game, name, options) =>
    registerMake(game, name, { ...options, checkpoint: point => {
      if (point === checkpoint) throw new Error('interrupted removal')
    } }))
  try {
    expect(publishRoom(game, name, revision, undefined, approval)).toMatchObject({ ok: false, message: 'interrupted removal' })
  } finally {
    interrupt.mockRestore()
  }
  expect(existsSync(gameFile)).toBe(false)
  expect(transfer.restoreAssetRegistration(game, name)).toMatchObject({ ok: true })
  if (checkpoint === 'before-commit') {
    expect(readFileSync(gameFile)).toEqual(bytes)
    expect(readFileSync(gameMap)).toEqual(firstMap)
    expect(readFileSync(recordPath)).toEqual(firstRecord)
    const retry = approveRemoval()
    expect(publishRoom(game, name, retry.revision, undefined, retry.approval)).toMatchObject({ ok: true, room: { inGame: true } })
  }
  expect(existsSync(gameFile)).toBe(false)
  expect(readFileSync(join(registered, retained.picture.file))).toEqual(bytes)
  expect(readFileSync(unowned)).toEqual(bytes)
  expect(readFileSync(workingFile)).toEqual(bytes)
  expect(JSON.parse(readFileSync(gameMap, 'utf8')).pictures).toEqual([retained.picture])
  const { files } = JSON.parse(readFileSync(recordPath, 'utf8'))
  expect(files).toHaveProperty([retained.picture.file])
  expect(files).not.toHaveProperty([removed.file])
})

/** A published room whose picture was taken out while its game file was kept, with the picture back in the working room. */
function roomWithReturnedPicture() {
  const registered = registerNewRoom()
  const name = 'new_room'
  const loaderPath = join(game, 'addons/workbench_play/map.gd')
  const loader = readFileSync(loaderPath, 'utf8')
  if (!loader.includes('const PICTURE_API')) writeFileSync(loaderPath, loader + '\nconst PICTURE_API := 1\n')
  const source = join(root, 'Returned.png')
  const image = new PNG({ width: 10, height: 10 })
  image.data.fill(255)
  const bytes = PNG.sync.write(image)
  writeFileSync(source, bytes)
  const imported = importRoomPicture(game, name, source)
  if (!imported.ok) throw new Error(imported.message)
  const { picture } = imported
  const save = (pictures: ReturnType<typeof openRoom>['placement']['pictures']) => {
    const room = openRoom(game, name)
    const result = saveRoom(game, name, randomUUID(), room.revision, { ...room.placement, pictures }, true)
    if (!result.ok) throw new Error(result.message)
    return result.revision
  }
  const choose = (decision: 'keep' | 'replace') => {
    const prepared = publishRoom(game, name, openRoom(game, name).revision)
    if (prepared.ok || !prepared.revision || !prepared.registration?.fileChoices) throw new Error(JSON.stringify(prepared))
    const token = JSON.stringify({ token: prepared.registration.fileChoices.token, files: { [picture.file]: decision } })
    return publishRoom(game, name, prepared.revision, undefined, { phase: 'prepared', token })
  }
  const recordedFiles = () => JSON.parse(readFileSync(join(game, 'art/make', name, 'registered-v2.json'), 'utf8')).files
  expect(publishRoom(game, name, save([picture]))).toMatchObject({ ok: true })
  save([])
  expect(choose('keep')).toMatchObject({ ok: true })
  expect(recordedFiles()).not.toHaveProperty([picture.file])
  const gameFile = join(registered, picture.file)
  expect(readFileSync(gameFile)).toEqual(bytes)
  save([picture])
  image.data[0] = 0
  return { registered, name, picture, bytes, edited: PNG.sync.write(image), gameFile, save, choose, recordedFiles }
}

it('puts a picture back in the game when its kept file is unchanged', () => {
  const { registered, name, picture, bytes, gameFile, save, choose, recordedFiles } = roomWithReturnedPicture()
  const inode = statSync(gameFile).ino
  expect(publishRoom(game, name, openRoom(game, name).revision)).toMatchObject({ ok: true, room: { inGame: true } })
  expect(readFileSync(gameFile)).toEqual(bytes)
  expect(statSync(gameFile).ino).toBe(inode)
  expect(JSON.parse(readFileSync(join(registered, 'map.json'), 'utf8')).pictures).toEqual([picture])
  expect(recordedFiles()).toHaveProperty([picture.file])
  save([])
  expect(choose('replace')).toMatchObject({ ok: true })
  expect(existsSync(gameFile)).toBe(false)
})

it.each(['keep', 'replace'] as const)('asks before a returned picture meets a different game file and can %s it', decision => {
  const { registered, name, picture, bytes, edited, gameFile, choose, recordedFiles } = roomWithReturnedPicture()
  writeFileSync(gameFile, edited)
  const gameMap = readFileSync(join(registered, 'map.json'))
  expect(publishRoom(game, name, openRoom(game, name).revision)).toMatchObject({
    ok: false,
    registration: {
      files: expect.arrayContaining([{ path: picture.file, detail: '게임 파일과 제작본의 내용이 다름 · 게임 파일 유지 또는 보관 후 교체' }]),
      fileChoices: { files: [{ path: picture.file, keep: true, replace: true }] }
    }
  })
  expect(readFileSync(gameFile)).toEqual(edited)
  expect(readFileSync(join(registered, 'map.json'))).toEqual(gameMap)

  const result = choose(decision)
  if (!result.ok) throw new Error(JSON.stringify(result))
  expect(readFileSync(gameFile)).toEqual(decision === 'keep' ? edited : bytes)
  expect(recordedFiles()).toHaveProperty([picture.file])
  if (decision === 'replace') {
    const backup = 'backups' in result ? result.backups?.find(file => file.path === picture.file) : undefined
    if (!backup) throw new Error('Expected a backup for the replaced picture')
    expect(readFileSync(join(game, backup.backup))).toEqual(edited)
  }
  // The answer holds until either side changes again.
  expect(transfer.registrationPreview(game, name)?.state).toBe('current')
  writeFileSync(gameFile, PNG.sync.write(new PNG({ width: 10, height: 10 })))
  expect(transfer.registrationPreview(game, name)?.state).not.toBe('current')
})

it('stretches a quarter room through the middle without duplicating placements', () => {
  copyWallRoom(resolve('.'), game, true)
  const { placement, wallSets } = openRoom(game, wallRoom)
  const base = refreshRoomWalls(surroundRoom(emptyRoom(placement, [16, 12]), 'gray_wall', wallSets), wallSets)
  const terrain = base.terrains.find(({ id }) => id !== base.terrain[0][0])?.id ?? base.terrain[0][0]
  const room = raisedRoom(paintRoomTerrain(base, [[8, 6], [10, 8]], terrain), 10, 7)
  const offset = (map: RoomPlacement, x: number, y: number): [number, number] => {
    const [px, py] = roomCellFoot(map, [x, y])
    return [px + 1, py - 1]
  }
  room.stairs = [{ cell: [10, 8], up: 'N' }]
  room.props = [{ name: 'test_prop', x: 10, y: 9, order: 2 }]
  room.actors = [{ asset: 'wall_actor', at: offset(room, 11, 9), scale: 1, tag: 'guard', order: 3 }]
  room.pictures = [{ id: 'near', file: 'pictures/near.png', layer: 'front', at: offset(room, 7, 8), order: 0, display: 'smooth', resolution: 4 }]
  room.feet = { wall_actor: [16, 31] }
  room.exits = [{ id: 'east', cell: [14, 10] }]
  room.passEdits = [{ x: 10, y: 9, pass: 'block' }]
  room.wallPieces[0][8] = 2
  room.wallPieceOverrides = [[8, 0]]
  const original = writeMapOutput(room, { test_prop: [1, 1] })
  const stretch = resizeRoom(original, [24, 18], { mode: 'middle' }, wallSets, { test_prop: [1, 1] })
  expect(stretch.change).toEqual({ split: [8, 6], added: [8, 6] })
  expect(stretch.removed.size).toBe(0)
  const grown = stretch.placement
  expect(grown.walls[0]).toEqual(Array(24).fill('gray_wall'))
  expect(grown.walls.slice(1).map((row) => row[0])).toEqual(Array(17).fill('gray_wall'))
  expect(grown.walls[9].slice(1, -1)).toEqual(Array(22).fill(null))
  expect(grown.terrain.slice(6, 13).map((row) => row.slice(8, 17))).toEqual(Array.from({ length: 7 }, () => Array(9).fill(terrain)))
  expect(grown).toMatchObject({
    heights: expect.any(Array), stairs: [{ cell: [18, 14], up: 'N' }],
    terrainEdits: [{ x: 16, y: 12, terrain }, { x: 18, y: 14, terrain }],
    passEdits: [{ x: 18, y: 15, pass: 'block' }],
    wallPieceOverrides: [[16, 0]], exits: [{ id: 'east', cell: [22, 16] }],
    props: [{ name: 'test_prop', x: 18, y: 15, order: 2 }], feet: room.feet,
    actors: [{ ...room.actors[0], at: offset(grown, 19, 15) }],
    pictures: [{ ...room.pictures?.[0], at: offset(grown, 7, 14) }]
  })
  if (grown.version !== 3) throw new Error('height was lost')
  expect(grown.heights[13][18]).toBe('1')
  expect(grown.pass[15][18]).toBe('#')
  expect(grown.wallPieces[0][16]).toBe(2)
  const shrunk = resizeRoom(grown, [16, 12], { mode: 'middle' }, wallSets, { test_prop: [1, 1] })
  expect(shrunk.removed.has('벽')).toBe(true)
  expect(shrunk.removed.has('소품')).toBe(false)
  expect(shrunk.placement).toEqual({ ...original, passCheck: 'needed', resizeChanges: [stretch.change, shrunk.change] })
})

it('lists cut placements and stairs with a cut landing, and keeps an outside picture', () => {
  copyWallRoom(resolve('.'), game, true)
  const { placement, wallSets } = openRoom(game, wallRoom)
  const room = raisedRoom(emptyRoom(placement, [16, 12]), 6, 3)
  const at = roomCellFoot(room, [6, 5])
  room.stairs = [{ cell: [6, 4], up: 'N' }, { cell: [3, 6], up: 'W' }]
  room.props = [{ name: 'test_prop', x: 5, y: 5, order: 2 }]
  room.actors = [{ asset: 'wall_actor', at, scale: 1, tag: 'guard', order: 3 }]
  room.exits = [{ id: 'east', cell: [5, 6] }]
  room.terrainEdits = [{ x: 5, y: 5, terrain: room.terrain[5][5] }]
  room.passEdits = [{ x: 6, y: 4, pass: 'block' }]
  room.pictures = [
    { id: 'near', file: 'pictures/near.png', layer: 'front', at, order: 0 },
    { id: 'far', file: 'pictures/far.png', layer: 'back', at: [-40, -90], order: 0 }
  ]
  const result = resizeRoom(room, [10, 8], { mode: 'middle' }, wallSets, {})
  expect(result.change).toEqual({ split: [5, 4], added: [-6, -4] })
  const removed = result.removed
  expect(result.terrainCut).toEqual({ count: 112, columns: [5, 6, 7, 8, 9, 10], rows: [4, 5, 6, 7] })
  expect(removed.get('계단')).toEqual(['6, 4', '3, 6'])
  expect(removed.get('높이')).toEqual(['1 (6, 3)'])
  expect(removed.get('출입구')).toEqual(['east (5, 6)'])
  expect(removed.get('캐릭터')).toEqual(['guard (6, 5)'])
  expect(removed.get('방 그림')).toEqual(['near (6, 5)'])
  expect(removed.get('소품')).toEqual(['test_prop (5, 5)'])
  expect(removed.get('지형 고침')).toEqual(['5, 5'])
  expect(removed.get('통행 고침')).toEqual(['6, 4'])
  expect(result.placement).toMatchObject({ version: 2, actors: [], props: [], exits: [], terrainEdits: [], passEdits: [],
    pictures: [{ ...room.pictures?.[1], at: [-104, -90] }] })

  const landing = raisedRoom(emptyRoom(placement, [16, 12]), 2, 9)
  landing.stairs = [{ cell: [2, 10], up: 'N' }]
  const edge = resizeRoom(landing, [15, 11], { mode: 'edge', anchor: [0, 0], terrain: landing.terrain[0][0] }, wallSets, {})
  expect(edge.placement).toMatchObject({ stairs: [] })
  expect(edge.removed.get('계단')).toEqual(['2, 10'])
})

it('fills added edge cells with the selected terrain and keeps side-view actor footing', () => {
  const original = emptyRoom(openRoom(game, legacyRoom).placement, [16, 12])
  const side = { ...original, view: 'side' as const }
  side.actors = [{ asset: 'knight', at: roomCellFoot(side, [7, 5]), tag: 'guard', order: 1, scale: 1 }]
  side.pictures = [{ id: 'near', file: 'pictures/near.png', layer: 'front', at: [128, 96], order: 0 }]
  const grown = resizeRoom(side, [19, 15], { mode: 'edge', anchor: [1, 1], terrain: lava }, {}, {})
  expect(grown.change).toEqual({ added: [3, 3], anchor: [1, 1] })
  expect(grown.placement.terrain[0]).toEqual(Array(19).fill(lava))
  expect(grown.placement.terrain[1]).toEqual([lava, ...side.terrain[0], lava, lava])
  expect(grown.placement.terrain[13]).toEqual(Array(19).fill(lava))
  expect(grown.placement.actors[0].at).toEqual(roomCellFoot(grown.placement, [8, 6]))
  expect(grown.placement.pictures?.[0].at).toEqual([144, 112])
  const middle = resizeRoom(side, [19, 15], { mode: 'middle' }, {}, {}).placement
  expect(middle.actors[0].at).toEqual(side.actors[0].at)
  expect(middle.pictures?.[0].at).toEqual([176, 144])
})

it('closes duplicated perimeter exits with the neighboring low wall and leaves other gaps', () => {
  copyWallRoom(resolve('.'), game, true)
  const { placement, wallSets } = openRoom(game, wallRoom)
  const base = surroundRoom(emptyRoom(placement, [16, 12]), 'gray_wall', wallSets)
  base.walls[5][15] = base.walls[0][7] = 'gray_wall:low'
  base.walls[6][15] = base.walls[8][15] = base.walls[0][8] = base.walls[0][10] = null
  base.exits = [{ id: 'east', cell: [15, 6] }, { id: 'north', cell: [8, 0] }]

  const { placement: next } = resizeRoom(base, [24, 18], { mode: 'middle' }, wallSets, {})
  expect(next.exits).toEqual([{ id: 'east', cell: [23, 12] }, { id: 'north', cell: [16, 0] }])
  expect(next.walls.slice(6, 12).map((row) => row[23])).toEqual(Array(6).fill('gray_wall:low'))
  expect(next.walls[0].slice(8, 16)).toEqual(Array(8).fill('gray_wall:low'))
  expect(next.pass.slice(6, 12).map((row) => row[23])).toEqual(Array(6).fill('#'))
  expect(next.pass[0].slice(8, 16)).toBe('########')
  for (const [x, y] of [[23, 12], [23, 14], [16, 0], [18, 0]]) expect(next.walls[y][x]).toBeNull()
})

it('keeps stairs between their original levels when the middle strip copies either landing', () => {
  copyWallRoom(resolve('.'), game, true)
  const { placement, wallSets } = openRoom(game, wallRoom)
  const base = raiseCells(emptyRoom(placement, [16, 12]), [[3, 5], [10, 6]])
  base.stairs = [{ cell: [3, 6], up: 'N' }, { cell: [10, 7], up: 'N' }]
  expect(roomHeightProblem(base, {}, wallSets)).toBeUndefined()
  const { placement: next, removed } = resizeRoom(base, [16, 18], { mode: 'middle' }, wallSets, {})
  expect(next).toMatchObject({ stairs: [{ cell: [3, 6], up: 'N' }, { cell: [10, 13], up: 'N' }] })
  expect(removed.has('계단')).toBe(false)
  expect(roomHeightProblem(next, {}, wallSets)).toBeUndefined()
})

it('blocks a new prop overhang and reports footprints cut in the middle', () => {
  const { placement, props, wallSets } = roomWithWideProp()
  const base = emptyRoom(placement, [16, 12])
  base.props = [{ name: 'test_prop', x: 9, y: 2 }, { name: 'test_prop', x: 4, y: 2 }]
  const edge = resizeRoom(base, [10, 12], { mode: 'edge', anchor: [0, 0], terrain: base.terrain[0][0] }, wallSets, roomFootprints(props))
  expect(edge.placement.props).toMatchObject(base.props)
  expect(edge.propsToMove).toEqual([{ name: 'test_prop', cell: [9, 2] }])
  expect(edge.propsKept).toEqual([])
  const middle = resizeRoom(base, [10, 12], { mode: 'middle' }, wallSets, roomFootprints(props))
  expect(middle.placement.props).toMatchObject([base.props[1]])
  expect(middle.propsKept).toEqual(['test_prop (4, 2)'])
  expect(middle.removed.get('소품')).toEqual(['test_prop (9, 2)'])
  base.props = [{ name: 'test_prop', x: 15, y: 2 }]
  const otherAxis = resizeRoom(base, [16, 10], { mode: 'edge', anchor: [0, 0], terrain: base.terrain[0][0] }, wallSets, roomFootprints(props))
  expect(otherAxis.propsToMove).toEqual([])
  const left = resizeRoom({ ...base, props: [{ name: 'test_prop', x: 0, y: 2 }] },
    [15, 12], { mode: 'edge', anchor: [2, 0], terrain: base.terrain[0][0] }, wallSets, roomFootprints(props))
  expect(left.propsToMove).toEqual([{ name: 'test_prop', cell: [0, 2] }])
  const wave11 = emptyRoom(placement, [30, 8])
  wave11.props = [{ name: 'test_prop', x: 24, y: 6 }]
  const right = resizeRoom(wave11, [25, 8], { mode: 'edge', anchor: [0, 0], terrain: wave11.terrain[0][0] },
    wallSets, roomFootprints(props), () => '광석 수레')
  expect(right.propsToMove).toEqual([{ name: 'test_prop', cell: [24, 6] }])
  expect(right.removed.has('소품')).toBe(false)
})

it('allows a mixed-axis resize when fewer cells of the same prop overhang', () => {
  const { placement } = openRoom(game, legacyRoom)
  const base = emptyRoom(placement, [10, 10])
  const prop = { name: 'test_prop', x: 7, y: 9 }
  base.props = [prop]
  const mode = { mode: 'edge' as const, anchor: [0, 0] as [0, 0], terrain: base.terrain[0][0] }
  const footprints = { test_prop: [3, 2] as [number, number] }
  const allowed = resizeRoom(base, [9, 11], mode, {}, footprints)
  expect(allowed.propsToMove).toEqual([])
  expect(allowed.placement.props).toMatchObject([prop])
  expect(resizeRoom(base, [8, 11], mode, {}, footprints).propsToMove).toEqual([{ name: 'test_prop', cell: [7, 9] }])
})

it('reports removed terrain once across both axes and labels floor dimensions by projection', () => {
  const room = openRoom(game, legacyRoom)
  expect(roomDimensionLabel({ size: [24, 18], tileSize: 32, view: 'quarter' })).toBe('24×18칸 / 672×336px')
  expect(roomDimensionLabel({ size: [24, 18], tileSize: 32, view: 'side' })).toBe('24×18칸 / 768×576px')
  const corner = resizeRoom(room.placement, [12, 10],
    { mode: 'edge', anchor: [1, 1], terrain: room.placement.terrain[0][0] }, {}, {})
  expect(corner.terrainCut).toEqual({ count: 72, columns: [0, 1, 14, 15], rows: [0, 11] })
  const wave11 = resizeRoom(room.placement, [12, 9], { mode: 'middle' }, {}, {})
  expect(wave11.terrainCut).toEqual({ count: 84, columns: [6, 7, 8, 9], rows: [4, 5, 6] })
})

it('checks passage, builds a review scene, and updates a registered room at the new size', () => {
  const name = 'resized'
  const original = openRoom(game, legacyRoom)
  original.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, legacyRoom, randomUUID(), original.revision, original.placement, false).ok).toBe(true)
  expect(createRoom(game, legacyRoom, name, [8, 9]).ok).toBe(true)
  const initial = openRoom(game, name)
  const session = randomUUID()
  const { passCheck: _initialCheck, ...initialConfirmed } = initial.placement
  const checked = saveRoom(game, name, session, initial.revision, initialConfirmed, true)
  if (!checked.ok) throw new Error(checked.message)
  expect(publishRoom(game, name, checked.revision)).toMatchObject({ ok: true })
  const mapPath = join(registeredRoomPath(game, name), 'map.json')
  const specPath = join(game, 'art/make', name, 'spec.json')
  const before = readFileSync(mapPath)
  const spec = readFileSync(specPath)
  const gameRoomData = join(game, 'data/rooms', name + '.json')
  const coordinates = JSON.stringify({ playerStart: [7, 8], doors: [{ cell: [7, 4] }] })
  mkdirSync(dirname(gameRoomData), { recursive: true })
  writeFileSync(gameRoomData, coordinates)
  const room = openRoom(game, name)
  const { placement, change } = resizeRoom(room.placement, [12, 11], { mode: 'middle' }, {}, {})
  const saved = saveRoom(game, name, session, room.revision, placement, false)
  if (!saved.ok) throw new Error(saved.message)
  const reopened = openRoom(game, name)
  expect(reopened.settings.size).toEqual([12, 11])
  expect(reopened.placement).toMatchObject({ size: [12, 11], resizeChanges: [change], passCheck: 'needed' })
  expect(reopened.resizeHistory).toEqual([])
  expect(readFileSync(mapPath)).toEqual(before)
  expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: false, message: '지형의 통행을 먼저 확인하세요.' })
  const scene = makeRoomScene(game, name, saved.revision, addonScripts)
  if (!scene.ok) throw new Error(scene.message)
  const sceneMap = JSON.parse(readFileSync(join(game, scene.scene.path, '../map.json'), 'utf8'))
  expect(sceneMap).toMatchObject({ size: [12, 11], preview: { size: [184, 92] } })
  expect(sceneMap).not.toHaveProperty('resizeChanges')
  const { passCheck: _currentCheck, ...currentConfirmed } = reopened.placement
  const pass = saveRoom(game, name, session, reopened.revision, currentConfirmed, true)
  if (!pass.ok) throw new Error(pass.message)
  const result = publishRoom(game, name, pass.revision)
  if (!result.ok) throw new Error(result.message)
  if (!('room' in result)) throw new Error(result.reopenProblem)
  expect(result.room).toMatchObject({ inGame: true, placement: { size: [12, 11] } })
  expect(result.room.placement).not.toHaveProperty('resizeChanges')
  expect(readPlacement(game, name)).not.toHaveProperty('resizeChanges')
  expect(JSON.parse(readFileSync(mapPath, 'utf8'))).toMatchObject({ size: [12, 11] })
  expect(readFileSync(specPath)).toEqual(spec)
  expect(readFileSync(gameRoomData, 'utf8')).toBe(coordinates)
  const [receipt] = result.room.resizeHistory ?? []
  expect(receipt).toMatchObject({ size: [12, 11], changes: [change] })
  const files = [placementPath(game, name), join(game, scene.scene.path), mapPath, join(registeredRoomPath(game, name), 'asset.json')]
  const hashes = files.map(sha256File)
  expect(acknowledgeRoomResize(game, name, receipt!.id)).toEqual([{ ...receipt, acknowledged: true }])
  expect(files.map(sha256File)).toEqual(hashes)
  const confirmed = openRoom(game, name)
  expect(confirmed.revision).toBe(result.room.revision)
  expect(confirmed.resizeHistory).toEqual([{ ...receipt, acknowledged: true }])

  const next = resizeRoom(confirmed.placement, [14, 13], { mode: 'middle' }, {}, {})
  const nextSave = saveRoom(game, name, session, confirmed.revision, next.placement, false)
  if (!nextSave.ok) throw new Error(nextSave.message)
  const { passCheck: _nextCheck, ...nextConfirmed } = next.placement
  const nextPass = saveRoom(game, name, session, nextSave.revision, nextConfirmed, true)
  if (!nextPass.ok) throw new Error(nextPass.message)
  expect(publishRoom(game, name, nextPass.revision)).toMatchObject({ ok: true })
  expect(openRoom(game, name).resizeHistory).toMatchObject([
    { ...receipt, acknowledged: true }, { size: [14, 13], changes: [next.change] }
  ])
  expect(createRoom(game, name, 'copied_after_resize', [14, 13]).ok).toBe(true)
  expect(openRoom(game, 'copied_after_resize').resizeHistory).toEqual([])
})

it('W176: a room resized before it first goes into the game leaves nothing to move there', () => {
  const name = 'resized_before_game'
  const original = openRoom(game, legacyRoom)
  original.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, legacyRoom, randomUUID(), original.revision, original.placement, false).ok).toBe(true)
  expect(createRoom(game, legacyRoom, name, [8, 9]).ok).toBe(true)
  const room = openRoom(game, name)
  const { passCheck: _check, ...placement } = resizeRoom(room.placement, [12, 11], { mode: 'middle' }, {}, {}).placement
  const saved = saveRoom(game, name, randomUUID(), room.revision, placement, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, name, saved.revision)).toMatchObject({ ok: true, room: { inGame: true, resizeHistory: [] } })
  expect(readPlacement(game, name)).not.toHaveProperty('resizeChanges')
})

it('opens and edits a room while preserving an unreadable coordinate history', () => {
  const name = 'broken_resize_history'
  const original = openRoom(game, legacyRoom)
  original.placement.tilesets.push({ name: roomTiles, upper: lava, lower: floor })
  expect(saveRoom(game, legacyRoom, randomUUID(), original.revision, original.placement, false).ok).toBe(true)
  expect(createRoom(game, legacyRoom, name, [8, 9]).ok).toBe(true)
  const relative = `.workbench/room-resizes/${name}.json`
  const file = join(game, relative)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, '{}')
  const room = openRoom(game, name)
  expect(room.resizeHistoryProblem).toContain(relative)
  expect(room.resizeHistory).toBeUndefined()
  expect(() => acknowledgeRoomResize(game, name, 'missing')).toThrow(relative)
  const resized = resizeRoom(room.placement, [10, 9], { mode: 'middle' }, {}, {}).placement
  const { passCheck, ...confirmed } = resized
  const saved = saveRoom(game, name, randomUUID(), room.revision, confirmed, true)
  if (!saved.ok) throw new Error(saved.message)
  expect(publishRoom(game, name, saved.revision)).toMatchObject({
    ok: true, room: { inGame: true, resizeHistoryProblem: expect.stringContaining(relative) }
  })
  expect(readFileSync(file, 'utf8')).toBe('{}')
  expect(readPlacement(game, name).resizeChanges).toEqual(resized.resizeChanges)

  writeFileSync(file, '[]')
  const repaired = openRoom(game, name)
  expect(repaired.resizeHistoryProblem).toBeUndefined()
  expect(publishRoom(game, name, repaired.revision)).toMatchObject({
    ok: true, room: { resizeHistory: [{ size: [10, 9], changes: resized.resizeChanges }] }
  })
  expect(readPlacement(game, name)).not.toHaveProperty('resizeChanges')
})

it('keeps both layouts when a resize draft conflicts with an edit at the old size', () => {
  const room = openRoom(game, legacyRoom)
  const next = resizeRoom(room.placement, [24, 18], { mode: 'middle' }, {}, roomFootprints(room.props)).placement
  const draft = keepRoomDraft(game, legacyRoom, randomUUID(), next, room.placement)
  const other = { ...room.placement, passEdits: [{ x: 1, y: 1, pass: 'block' as const }] }
  expect(saveRoom(game, legacyRoom, randomUUID(), room.revision, other, false)).toMatchObject({ ok: true })
  const pending = openRoom(game, legacyRoom, draft)
  expect(pending.recovery?.conflicts).toMatchObject([{
    kind: 'room', id: expect.stringMatching(/^size-room:/),
    saved: expect.stringContaining('16×12'), mine: expect.stringContaining('24×18')
  }])
  const recovered = openRoom(game, legacyRoom, draft, undefined,
    { revision: pending.revision, id: pending.recovery!.conflicts[0].id, use: 'mine' })
  expect(recovered).toMatchObject({ settings: { size: [24, 18] }, placement: { resizeChanges: next.resizeChanges } })
  const archive = JSON.parse(readFileSync(join(game, recovered.recoveryArchive!), 'utf8'))
  expect(archive).toMatchObject({ size: [16, 12], passEdits: other.passEdits })
  expect(existsSync(join(game, draft))).toBe(false)
})

it('roomedit review 1 preserves hand-picked pieces on a stale wall save', () => {
  copyWallRoom(resolve('.'), game)
  const name = 'new_room'
  expect(createRoom(game, wallRoom, name, [8, 8])).toEqual({ ok: true })
  const room = openRoom(game, name)
  const next = resolveRoomWalls(paintRoomWalls(room.placement, [[6, 6]], 'gray_wall', room.wallSets), room.wallSets, room.placement)
  next.wallPieces[6][6] = 0
  expect(saveRoom(game, name, randomUUID(), room.revision, next, false)).toMatchObject({ ok: true })
  const before = openRoom(game, name)
  expect(before.placement.wallPieceOverrides).toEqual([[6, 6]])
  const path = registeredRoomPath(game, 'gray_wall')
  for (const [file, bytes] of quarterBoxWallFiles()) writeFileSync(join(path, file), bytes)
  const edited = paintRoomWalls(before.placement, [[2, 3]], 'gray_wall', before.wallSets)
  const result = saveRoom(game, name, randomUUID(), before.revision, edited, false, undefined, undefined, [], before.wallRevision)
  expect(result).toMatchObject({ ok: false, draft: expect.any(String), message: expect.stringMatching(/gray_wall.*벽 세트/) })
  expect(readPlacement(game, name)).toMatchObject({ wallPieceOverrides: [[6, 6]], wallPieces: before.placement.wallPieces })
})

it('roomedit review 2 reports an unreadable incoming room before deleting', () => {
  copyWallRoom(resolve('.'), game)
  expect(createRoom(game, wallRoom, 'other_room', [8, 8])).toEqual({ ok: true })
  writeFileSync(placementPath(game, 'other_room'), '{')
  expect(() => incomingRoomLinks(game, wallRoom)).toThrow(/other_room/)
})

it('roomedit review 10 decodes only changed wall images on focus', () => {
  copyWallRoom(resolve('.'), game)
  const path = registeredRoomPath(game, 'gray_wall')
  cpSync(path, registeredRoomPath(game, 'second_wall'), { recursive: true })
  const room = openRoom(game, wallRoom)
  const decode = vi.spyOn(PNG.sync, 'read')
  try {
    expect(changedRoomWalls(game, wallRoom, room.wallRevision)).toBeNull()
    expect(decode).not.toHaveBeenCalled()
    const metadata = join(path, 'wall.json')
    const mismatch = registeredRoomPath(game, 'wrong_size')
    cpSync(path, mismatch, { recursive: true })
    writeFileSync(join(mismatch, 'wall.json'), JSON.stringify({ ...JSON.parse(readFileSync(metadata, 'utf8')), tileSize: 999 }))
    expect(changedRoomWalls(game, wallRoom, room.wallRevision)?.wallSetProblems).toContain('wrong_size · 한 칸 크기가 방과 다릅니다.')
    expect(decode).not.toHaveBeenCalled()
    writeFileSync(metadata, readFileSync(metadata, 'utf8') + ' ')
    const result = changedRoomWalls(game, wallRoom, room.wallRevision)
    expect(Object.keys(result!.wallSets)).toEqual(['gray_wall'])
    expect(decode).toHaveBeenCalledTimes(2)
  } finally { decode.mockRestore() }
})
