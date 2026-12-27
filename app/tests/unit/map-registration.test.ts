import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, expect, it, vi } from 'vitest'
import { readV2 } from '../../src/main/assets/registrationState'
import { assetOverview } from '../../src/main/assets/overview'
import { recoverAssetRegistrations, registerMake, registrationPreview, restoreAssetRegistration } from '../../src/main/assets/transfer'
import type { RegistrationCheckpoint } from '../../src/main/assets/registrationTransaction'
import { sha256File } from '../../src/main/infra/jsonStore'
import { openRoom, publishRoom, saveRoom } from '../../src/main/maker/roomEditor'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { createTodoReader } from '../../src/main/maker/todoReader'
import { searchRegistration } from '../../src/main/assets/registrationSearch'
import type { StatusFile } from '../../src/shared/maker/files'
import { writeMapOutput, type MapOutput, type MapV2 } from '../../src/shared/maker/map'
import { copyPreparedFixture } from '../fixtures/fixture-tree'
import { copyV1RegistrationGame, type RegistrationGame } from '../fixtures/registration-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

vi.setConfig({ testTimeout: 60_000 })

const reading = vi.hoisted(() => ({ game: '' }))
vi.mock('../../src/main/config', async importOriginal => ({ ...await importOriginal<object>(),
  getGame: () => ({ id: 'g', path: reading.game }), agentSettings: () => ({ autoContinue: false }) }))

const asset = 'hall_room'
const maker = 'art/make/' + asset
const dest = 'assets/characters/' + asset
const copies: string[] = []
afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function fixture(name = asset, gameName: RegistrationGame = 'quarter') {
  const game = mkdtempSync(join(tmpdir(), 'wb-map-registration-'))
  copies.push(game)
  seedFixture(game, name, gameName)
  return game
}

function seedFixture(game: string, name: string, gameName: RegistrationGame) {
  copyV1RegistrationGame(gameName, game, name, [
    'art/make', 'assets/characters', 'palettes', '.workbench/settings.json'
  ])
  const roomDir = join(game, 'assets/characters', name)
  cpSync(roomDir, join(game, 'assets/characters/next_room'), { recursive: true })
  mkdirSync(join(game, 'generated/rooms', name), { recursive: true })
  writeFileSync(join(game, 'generated/rooms', name, 'room.tscn'), 'Godot addon output')
  writeFileSync(join(roomDir, 'my-scene.tscn'), 'user scene')
  if (!existsSync(join(roomDir, 'map-preview.png.import'))) {
    writeFileSync(join(roomDir, 'map-preview.png.import'), 'Godot import settings')
  }
}

function snapshot(game: string) {
  return Object.fromEntries(['assets', 'generated'].flatMap(root =>
    readdirSync(join(game, root), { recursive: true, withFileTypes: true }).filter(file => file.isFile())
      .map(file => {
        const path = join(file.parentPath, file.name)
        return [path.slice(game.length + 1), readFileSync(path).toString('base64')]
      })))
}

function revise(game: string, previewWidth = 448, makerDir = maker) {
  const path = join(game, makerDir, 'map.json')
  const source = JSON.parse(readFileSync(path, 'utf8')) as MapOutput
  source.props[0].x = (source.props[0].x + 1) % source.size[0]
  const map = writeMapOutput(source, {})
  map.preview.size[0] = previewWidth
  writeFileSync(path, JSON.stringify(map))
  const placement = join(game, makerDir, '05-map/placement.json')
  const previous = JSON.parse(readFileSync(placement, 'utf8'))
  writeFileSync(placement, JSON.stringify({ ...map, terrainEdits: [], passCheck: previous.passCheck }))
  for (const [file, [width, height]] of [
    ['map-preview.png', map.preview.size], ['map-ground.png', map.ground.size]
  ] as const) {
    const png = new PNG({ width, height })
    png.data.fill(80)
    writeFileSync(join(game, makerDir, file), PNG.sync.write(png))
  }
  const statusPath = join(game, makerDir, 'status.json')
  const status = JSON.parse(readFileSync(statusPath, 'utf8')) as StatusFile
  if (!status.steps['05-map'].outputs.some(output => output.file === 'map-ground.png')) {
    status.steps['05-map'].outputs.push({ file: 'map-ground.png', label: '바닥' })
  }
  writeFileSync(statusPath, JSON.stringify(status))
}

it('requires approval before the first v1 migration of an already registered room', () => {
  const game = fixture()
  const before = snapshot(game)
  expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
  expect(readV2(game, maker, asset)).toBeUndefined()
  expect(snapshot(game)).toEqual(before)
  expect(existsSync(join(game, dest, 'map-ground.png'))).toBe(false)
})

const record = (game: string) => readV2(game, maker, asset)
const registration = (game: string) => registrationPreview(game, asset)
const task = (game: string) => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null)
  .find(entry => entry.char === asset)
const mapFiles = ['map-ground.png', 'map-preview.png', 'map.json']

function migrate(game: string) {
  const before = snapshot(game)
  const previous = readFileSync(join(game, maker, 'registered.json'))
  const preview = registration(game)
  expect(preview).toMatchObject({ state: 'migrate', approval: expect.any(String) })
  expect(registerMake(game, asset, { approval: preview?.approval })).toEqual({ ok: true })
  const { [dest + '/.workbench-registration']: marker, ...after } = snapshot(game)
  expect(marker).toBeDefined()
  expect(after).toEqual(before)
  expect(readFileSync(join(game, maker, 'registered.json'))).toEqual(previous)
  expect(Object.keys(record(game)!.files).sort()).toEqual(['map-preview.png', 'map.json'])
  expect(registration(game)?.state).toBe('current')
}

function migratedFixture() {
  const game = mkdtempSync(join(tmpdir(), 'wb-map-registration-'))
  copies.push(game)
  copyPreparedFixture(['migrated map'], game, source => {
    seedFixture(source, asset, 'quarter')
    const placement = join(source, maker, '05-map/placement.json')
    const before = readFileSync(placement)
    migrate(source)
    expect(readFileSync(placement)).toEqual(before)
  })
  return game
}

it('publishes a room-editor draft after approving the v1 registration evidence', () => {
  const game = fixture()
  cpSync(resolve('../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  const tilesetRecord = join(game, 'art/make/hall_tiles/registered.json')
  const tileset = JSON.parse(readFileSync(tilesetRecord, 'utf8'))
  writeFileSync(tilesetRecord, JSON.stringify({ ...tileset, updatedAt: new Date().toISOString() }))
  const readPaint = (dir: string): unknown => JSON.parse(execFileSync('python3', [
    resolve('../tools/map/map_terrain.py'), 'placement-edits', dir
  ], { timeout: 30_000, killSignal: 'SIGKILL', encoding: 'utf8' }))
  const pending = openRoom(game, asset, undefined, readPaint)
  expect(pending.registrationMigration).toMatchObject({ state: 'migrate' })
  expect(readV2(game, maker, asset)).toBeUndefined()
  migrate(game)

  const initial = openRoom(game, asset, undefined, readPaint)
  expect(initial.changedMaterials).toMatchObject([{ kind: 'tileset', name: 'hall_tiles', needsCheck: true }])
  const session = randomUUID()
  const { passCheck, ...placement } = initial.placement
  placement.passEdits = placement.passEdits.filter(({ x, y }) => x !== 0 || y !== 0)
  placement.passEdits.push({ x: 0, y: 0, pass: 'block' })
  const saved = saveRoom(game, asset, session, initial.revision, placement, !!passCheck)
  if (!saved.ok) throw new Error(saved.message)
  const before = snapshot(game)
  const approved = publishRoom(game, asset, saved.revision)
  expect(approved, JSON.stringify(approved)).toMatchObject({ ok: true, room: { inGame: true, changedMaterials: [] } })
  expect(task(game)).toMatchObject({ place: 'registered', item: null })
  expect(JSON.parse(readFileSync(join(game, dest, 'map.json'), 'utf8')).pass[0][0]).toBe('#')
  const after = snapshot(game)
  for (const [file, bytes] of Object.entries(before)) {
    if (!mapFiles.some(name => file === dest + '/' + name)) expect(after[file]).toEqual(bytes)
  }
  const generation = record(game)
  expect(generation).toBeDefined()
  expect(publishRoom(game, asset, openRoom(game, asset).revision)).toMatchObject({ ok: true })
  expect(record(game)).toEqual(generation)
  expect(snapshot(game)).toEqual(after)
})

it('updates exactly three game files for the edited room', () => {
  const game = fixture()
  expect(task(game)?.item).toMatchObject({ group: 'review', task: expect.stringContaining('이전') })
  migrate(game)
  expect(task(game)).toMatchObject({ place: 'registered', item: null })

  const before = snapshot(game)
  const previous = record(game)!
  revise(game)
  expect(registration(game)?.state).toBe('update')
  expect(task(game)?.item).toMatchObject({ group: 'review', task: '제작본이 게임보다 새로움 · 게임에 다시 넣으세요' })
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(snapshot(game)).toEqual({
    ...before,
    ...Object.fromEntries(mapFiles.map(file => [dest + '/' + file, readFileSync(join(game, maker, file)).toString('base64')]))
  })
  expect(Object.keys(record(game)!.files).sort()).toEqual(mapFiles)
  expect(record(game)).toMatchObject({ revision: previous.revision + 1, registrationId: previous.registrationId })
  expect(registration(game)?.state).toBe('current')
  expect(task(game)).toMatchObject({ place: 'registered', item: null })
  const committed = record(game)
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(record(game)).toEqual(committed)
})

it('installs only the three map exports and registration metadata on first registration', () => {
  const game = fixture()
  rmSync(join(game, dest), { recursive: true })
  rmSync(join(game, maker, 'registered.json'))
  revise(game)
  expect(registration(game)?.state).toBe('new')
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(readdirSync(join(game, dest)).sort()).toEqual(['.workbench-registration', 'asset.json', ...mapFiles])
  expect(record(game)).toMatchObject({ revision: 1, kind: 'map' })
  expect(registration(game)?.state).toBe('current')
})

it('widens the automatic preview frame from 448 to 896 and keeps the rest of asset.json', () => {
  const game = fixture()
  migrate(game)
  const layoutPath = join(game, dest, 'asset.json')
  const before = JSON.parse(readFileSync(layoutPath, 'utf8'))
  expect(before.motions['map-preview'].frameWidth).toBe(448)
  revise(game, 896)
  expect(registerMake(game, asset)).toEqual({ ok: true })
  before.motions['map-preview'].frameWidth = 896
  expect(JSON.parse(readFileSync(layoutPath, 'utf8'))).toEqual(before)
  expect(record(game)?.assetJsonFields).toContainEqual(expect.objectContaining({ motion: 'map-preview', field: 'frameWidth', value: 896 }))
})

it('blocks a new preview with an incompatible manual frame width before publication', () => {
  const game = fixture()
  migrate(game)
  const layoutPath = join(game, dest, 'asset.json')
  const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
  layout.motions['map-preview'].frameWidth = 447
  writeFileSync(layoutPath, JSON.stringify(layout))
  const before = snapshot(game)
  const previous = record(game)
  revise(game, 896)
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('motions.map-preview') })
  expect(registerMake(game, asset)).toMatchObject({ ok: false })
  expect(snapshot(game)).toEqual(before)
  expect(record(game)).toEqual(previous)
})

it('preserves a user file that occupies the newly required ground PNG path', () => {
  const game = fixture()
  migrate(game)
  revise(game)
  cpSync(join(game, maker, 'map-ground.png'), join(game, dest, 'map-ground.png'))
  const before = snapshot(game)
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('map-ground.png') })
  expect(registerMake(game, asset)).toMatchObject({ ok: false })
  expect(snapshot(game)).toEqual(before)
})

function editStatus(game: string, edit: (final: StatusFile['steps'][string]) => void, makerDir = maker) {
  const path = join(game, makerDir, 'status.json')
  const status: StatusFile = JSON.parse(readFileSync(path, 'utf8'))
  edit(status.steps['05-map'])
  writeFileSync(path, JSON.stringify(status))
}

function archiveV1Attempt(game: string, withProof: boolean, name = asset) {
  const makerDir = 'art/make/' + name
  editStatus(game, final => {
    const archive = join(game, makerDir, '05-map', '_attempt-' + final.attempt)
    mkdirSync(archive, { recursive: true })
    if (withProof) {
      const outputs = final.outputs.filter(({ file }) => ['map.json', 'map-preview.png'].includes(file)).map(({ file }) => {
        const path = 'outputs/' + file
        mkdirSync(join(archive, 'outputs'), { recursive: true })
        cpSync(join(game, makerDir, file), join(archive, path))
        return { source: file, archive: path, sha256: sha256File(join(archive, path)) }
      })
      const placement = join(game, 'assets/characters', name, '05-map/placement.json')
      writeFileSync(join(archive, 'map-archive.json'), JSON.stringify({
        version: 1, attempt: final.attempt, startedAt: final.startedAt, endedAt: final.endedAt,
        placementSha256: sha256File(placement), outputs
      }))
    }
    for (const file of ['map.json', 'map-preview.png']) cpSync(join(game, makerDir, file), join(archive, file))
    final.attempt += 1
    final.startedAt = '2099-01-01T01:00:00.000Z'
    final.endedAt = '2099-01-01T01:01:00.000Z'
  }, makerDir)
  revise(game, 448, makerDir)
}

it('does not adopt an identical user map.json absent from the v1 output list', () => {
  const game = fixture()
  editStatus(game, final => { final.outputs = final.outputs.filter(file => file.file !== 'map.json') })
  const gameMap = join(game, dest, 'map.json')
  expect(readFileSync(gameMap)).toEqual(readFileSync(join(game, maker, 'map.json')))
  const preview = registration(game)
  expect(preview).toMatchObject({ state: 'migrate', files: expect.arrayContaining([
    { path: 'map.json', detail: expect.stringContaining('보존') }
  ]) })
  expect(registerMake(game, asset, { approval: preview?.approval })).toEqual({ ok: true })
  expect(Object.keys(record(game)!.files)).toEqual(['map-preview.png'])
  const before = snapshot(game)
  revise(game)
  expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('map.json') })
  expect(snapshot(game)).toEqual(before)
})

it('requires passage review before first publication and does not write game files', () => {
  const game = fixture()
  rmSync(join(game, dest), { recursive: true })
  rmSync(join(game, maker, 'registered.json'))
  revise(game)
  markPassageUnreviewed(game)
  const before = snapshot(game)
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('통행 확인'), nextAction: 'review-room-passage' })
  expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('통행 확인') })
  expect(snapshot(game)).toEqual(before)
  expect(record(game)).toBeUndefined()
})

function markPassageUnreviewed(game: string) {
  const path = join(game, maker, '05-map/placement.json')
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), passCheck: 'needed' }))
}

it('allows record-only migration but blocks an unreviewed update from Todo and the registration API', () => {
  const game = fixture()
  markPassageUnreviewed(game)
  migrate(game)
  revise(game)
  const before = snapshot(game)
  expect(task(game)?.item).toMatchObject({ group: 'stopped', task: expect.stringContaining('통행 확인') })
  expect(registration(game)).toMatchObject({ state: 'blocked', nextAction: 'review-room-passage' })
  expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('통행 확인') })
  expect(snapshot(game)).toEqual(before)
})

it('requires a new export when the confirmed passage grid differs from the exported map', () => {
  const game = fixture()
  migrate(game)
  revise(game)
  const map: MapV2 = JSON.parse(readFileSync(join(game, maker, 'map.json'), 'utf8'))
  map.pass[0] = (map.pass[0][0] === '#' ? '.' : '#') + map.pass[0].slice(1)
  writeFileSync(join(game, maker, '05-map/placement.json'), JSON.stringify(map))
  const before = snapshot(game)
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('05를 다시 실행') })
  expect(registerMake(game, asset)).toMatchObject({ ok: false })
  expect(snapshot(game)).toEqual(before)
})

it('keeps producer-only animation references outside the map registration contract', () => {
  const game = migratedFixture()
  revise(game)
  cpSync(join(game, maker, 'map-preview.png'), join(game, maker, 'terrain-ref.png'))
  writeFileSync(join(game, maker, 'asset.json'), JSON.stringify({ version: 1, motions: {
    custom: { frameWidth: 448, frameHeight: 448, frameCount: 1, keyPoses: { file: 'terrain-ref.png' } }
  } }))
  const preview = registration(game)
  expect(preview?.files.map(file => file.path).sort()).toEqual(mapFiles)
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(Object.keys(record(game)!.files).sort()).toEqual(mapFiles)
  expect(existsSync(join(game, dest, 'terrain-ref.png'))).toBe(false)
})

it.each(['generated/rooms', 'generated/rooms/test'])('rejects the generated scene path %s in preview and publication', dir => {
  const game = fixture()
  rmSync(join(game, 'generated/rooms', asset), { recursive: true })
  rmSync(join(game, dest), { recursive: true })
  rmSync(join(game, maker, 'registered.json'))
  revise(game)
  const settings = join(game, '.workbench/settings.json')
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, 'utf8')), characterDir: dir }))
  const before = snapshot(game)
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('generated/rooms') })
  expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('generated/rooms') })
  expect(snapshot(game)).toEqual(before)
})

for (const [gameName, name, tileset, displayName] of [
  ['quarter', asset, 'hall_tiles', '돌 바닥 타일'],
  ['side', 'cliff_room', 'cliff_tiles16', '절벽 타일 16']
] as const) {
  it(`migrates a v1 room from a proven archived attempt in ${gameName}`, () => {
    const game = fixture(name, gameName)
    archiveV1Attempt(game, true, name)
    const before = snapshot(game)
    const preview = registrationPreview(game, name)
    expect(preview).toMatchObject({ state: 'migrate', approval: expect.any(String), files: [
      { path: 'map.json', detail: expect.stringMatching(/보관본.*_attempt-/) },
      { path: 'map-preview.png', detail: expect.stringMatching(/보관본.*_attempt-/) }
    ] })
    const todo = makeEntries('g', game, () => null, new Date().toISOString(), false, () => null).find(entry => entry.char === name)
    expect(todo?.item).toMatchObject({ group: 'review', task: expect.stringContaining('이전') })
    expect(registerMake(game, name)).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
    expect(registerMake(game, name, { approval: preview?.approval })).toEqual({ ok: true })
    const { ['assets/characters/' + name + '/.workbench-registration']: marker, ...after } = snapshot(game)
    expect(marker).toBeDefined()
    expect(after).toEqual(before)
    expect(registrationPreview(game, name)?.state).toBe('update')
    expect(registerMake(game, name)).toEqual({ ok: true })
    expect(registrationPreview(game, name)?.state).toBe('current')
  })

  it(`reports a reinstalled tileset for the legacy room in ${gameName}, including after migration`, () => {
    const game = fixture(name, gameName)
    const tilesetRecord = join(game, 'art/make', tileset, 'registered.json')
    const manifest = join(game, 'assets/characters', tileset, 'asset.json')
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), displayName }))
    const initial = JSON.parse(readFileSync(tilesetRecord, 'utf8'))
    const notice = `재료 확인 필요 · ${displayName}`
    const changes = [{ kind: 'tileset', name: tileset, displayName, needsCheck: true }]
    const roomTodo = () => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null)
      .find(entry => entry.char === name)?.item?.task
    const card = () => assetOverview('g', game, () => null).makes.find(row => row.char === name)?.task
    expect(roomTodo()).not.toContain(notice)
    writeFileSync(tilesetRecord, JSON.stringify({ ...initial, updatedAt: new Date().toISOString() }))
    expect(roomTodo()).toContain(notice)
    expect(card()).toContain(notice)
    expect(openRoom(game, name)).toMatchObject({ changedMaterials: changes, registrationMigration: { state: 'migrate' } })
    const migration = registrationPreview(game, name)
    expect(registerMake(game, name, { approval: migration?.approval })).toEqual({ ok: true })
    expect(openRoom(game, name)).toMatchObject({ changedMaterials: changes })
    expect(roomTodo()).toContain(notice)
    expect(card()).toContain(notice)
  })
}

it('keeps archived files that match in name and bytes without evidence of the v1 attempt unowned', () => {
  const game = fixture()
  archiveV1Attempt(game, false)
  const preview = registration(game)
  expect(preview).toMatchObject({ state: 'migrate', files: expect.arrayContaining([
    { path: 'map.json', detail: expect.stringContaining('보존') }
  ]) })
  expect(registerMake(game, asset, { approval: preview?.approval })).toEqual({ ok: true })
  expect(record(game)?.files).toEqual({})
  expect(record(game)?.preservedLegacyPaths).toEqual(['map.json', 'map-preview.png'])
})

it.each([449, 896])('updates the default frame after unproven archive migration to %i pixels', (width) => {
  const game = fixture()
  const name = asset
  const makerDir = 'art/make/' + name
  const gameDir = 'assets/characters/' + name
  const layout = join(game, gameDir, 'asset.json')
  archiveV1Attempt(game, false, name)
  revise(game, width, makerDir)
  const before = readFileSync(layout)
  const original = JSON.parse(before.toString()).motions['map-preview']
  expect(original).toEqual({ frameWidth: 448, frameHeight: 224, frameCount: 1 })

  const migration = registrationPreview(game, name)
  expect(migration?.state).toBe('migrate')
  expect(registerMake(game, name, { approval: migration?.approval })).toEqual({ ok: true })
  expect(readFileSync(layout)).toEqual(before)
  expect(readV2(game, makerDir, name)?.preservedLegacyPaths).toContain('map-preview.png')

  const update = registrationPreview(game, name)
  expect(update).toMatchObject({ state: 'update', replacesPreserved: true, files: expect.arrayContaining([
    { path: 'asset.json', detail: expect.stringContaining(`448×224 → ${width}×224`) }
  ]) })
  expect(registerMake(game, name, { approval: update?.approval })).toMatchObject({ ok: true })
  expect(JSON.parse(readFileSync(layout, 'utf8')).motions['map-preview']).toEqual({ ...original, frameWidth: width })
})

it('preserves a stage file archived under the name of a root output that v1 did not publish', () => {
  const game = fixture()
  editStatus(game, final => { final.outputs = final.outputs.filter(file => file.file !== 'map.json') })
  archiveV1Attempt(game, true)
  const before = snapshot(game)
  const preview = registration(game)
  expect(preview).toMatchObject({ state: 'migrate', files: expect.arrayContaining([
    { path: 'map.json', detail: expect.stringContaining('보존') }
  ]) })
  expect(registerMake(game, asset, { approval: preview?.approval })).toEqual({ ok: true })
  expect(record(game)?.files['map.json']).toBeUndefined()
  const update = registration(game)
  expect(update).toMatchObject({ state: 'update', approval: expect.any(String) })
  expect(registerMake(game, asset).ok).toBe(false)
  expect(snapshot(game)[dest + '/map.json']).toBe(before[dest + '/map.json'])
  const result = registerMake(game, asset, { approval: update?.approval })
  expect(result).toMatchObject({ ok: true, backups: [{ path: 'map.json', backup: expect.any(String) }] })
  expect(registration(game)?.backups).toEqual(result.ok ? result.backups : undefined)
})

it.each(['v1', 'invalid', 'missing'])('rejects publication when the working placement is %s', state => {
  const game = fixture()
  const path = join(game, maker, '05-map/placement.json')
  const oldPlacement = readFileSync(path)
  migrate(game)
  revise(game)
  if (state === 'missing') rmSync(path)
  else writeFileSync(path, state === 'invalid' ? '{' : oldPlacement)
  const before = snapshot(game)
  expect(registration(game)).toMatchObject({
    state: 'blocked', nextAction: state === 'invalid' ? 'recover-room-placement' : 'review-room-passage'
  })
  expect(registerMake(game, asset).ok).toBe(false)
  expect(snapshot(game)).toEqual(before)
})

it('asks to confirm passage for a versionless v1 placement with a valid installed map', () => {
  const game = migratedFixture()
  const path = join(game, maker, '05-map/placement.json')
  const oldPlacement = JSON.parse(readFileSync(path, 'utf8'))
  const installed = join(game, dest, 'map.json')
  const oldMap = readFileSync(installed)
  revise(game)
  writeFileSync(installed, oldMap)
  delete oldPlacement.version
  delete oldPlacement.preview
  writeFileSync(path, JSON.stringify(oldPlacement))
  expect(registration(game)).toMatchObject({ state: 'blocked', nextAction: 'review-room-passage' })
})

it('archives an edited first ground publication and rolls back the rest of an existing room update', () => {
  const game = fixture()
  migrate(game)
  const before = snapshot(game)
  const previous = record(game)
  revise(game)
  const ground = join(game, dest, 'map-ground.png')
  expect(registerMake(game, asset, { checkpoint: at => { if (at === 'after-publish') throw new Error('interrupted') } }).ok).toBe(false)
  const edited = PNG.sync.read(readFileSync(ground))
  edited.data[0] ^= 255
  writeFileSync(ground, PNG.sync.write(edited))
  const editedBytes = readFileSync(ground)
  recoverAssetRegistrations([{ path: game }])
  const pending = registration(game)
  expect(pending).toMatchObject({ state: 'recovery-needed', conflict: {
    target: dest + '/map-ground.png', cancelRegistration: true
  } })
  const result = restoreAssetRegistration(game, asset, { token: pending!.conflict!.token, use: 'archive' })
  expect(result.ok).toBe(true)
  expect(snapshot(game)).toEqual(before)
  expect(record(game)).toEqual(previous)
  const archived = result.message?.split('보관 위치: ').at(-1)
  expect(readFileSync(join(game, archived!))).toEqual(editedBytes)
  expect(registration(game)?.state).toBe('update')
})

it('allows a JSON-only revision over a compatible game-edited ground without changing its installed hash', () => {
  const game = fixture()
  migrate(game)
  revise(game)
  expect(registerMake(game, asset).ok).toBe(true)
  const previous = record(game)!
  const ground = join(game, dest, 'map-ground.png')
  const edited = PNG.sync.read(readFileSync(ground))
  edited.data[0] ^= 255
  writeFileSync(ground, PNG.sync.write(edited))
  const revision = join(game, maker, 'map.json')
  const map: MapV2 = JSON.parse(readFileSync(revision, 'utf8'))
  writeFileSync(revision, JSON.stringify({ ...map, seed: map.seed + 1 }))
  const before = snapshot(game)
  expect(registration(game)).toMatchObject({ state: 'update', files: expect.arrayContaining([
    { path: 'map-ground.png', detail: expect.stringContaining('보존') }
  ]) })
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(snapshot(game)).toEqual({ ...before, [dest + '/map.json']: readFileSync(revision).toString('base64') })
  expect(record(game)?.files['map-ground.png']).toEqual(previous.files['map-ground.png'])
  expect(registration(game)?.state).toBe('current')
  expect(task(game)).toMatchObject({ place: 'registered', item: null })

  writeFileSync(ground, PNG.sync.write(new PNG({ width: 8, height: 8 })))
  writeFileSync(revision, JSON.stringify({ ...map, seed: map.seed + 2 }))
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('map-ground.png') })
})

function chooseFiles(preview: ReturnType<typeof registration>, files: Record<string, 'keep' | 'replace'>) {
  return JSON.stringify({ token: preview?.fileChoices?.token, files })
}

it.each(['keep', 'replace'] as const)('applies a file-specific %s decision without rewriting identical map settings', choice => {
  const game = fixture()
  migrate(game)
  revise(game)
  const path = join(game, dest, 'map.json')
  cpSync(join(game, maker, 'map.json'), path)
  const inode = statSync(path).ino
  const before = snapshot(game)
  const previous = record(game)!
  const preview = registration(game)
  expect(preview).toMatchObject({ state: 'update', fileChoices: { files: [{ path: 'map.json', keep: true, replace: true }] } })
  expect(registerMake(game, asset)).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
  expect(snapshot(game)).toEqual(before)
  expect(registerMake(game, asset, { approval: chooseFiles(preview, { 'map.json': choice }) })).toEqual({ ok: true })
  expect(statSync(path).ino).toBe(inode)
  const updated = record(game)!
  if (choice === 'keep') {
    expect(updated.files['map.json']).toEqual(previous.files['map.json'])
    expect(updated).toMatchObject({ retainedFileHashes: { 'map.json': { maker: expect.any(String), game: expect.any(String) } } })
  } else {
    expect(updated.files['map.json'].sha256).not.toEqual(previous.files['map.json'].sha256)
  }
  expect(registration(game)?.state).toBe('current')
  const original = readFileSync(path)
  const map: MapV2 = JSON.parse(original.toString())
  for (const side of ['game', 'maker', 'both'] as const) {
    const contents = JSON.stringify({ ...map, seed: map.seed + side.length })
    if (side !== 'game') writeFileSync(join(game, maker, 'map.json'), contents)
    if (side !== 'maker') writeFileSync(path, contents)
    const pending = registration(game)
    if (choice === 'keep') {
      expect(pending?.fileChoices?.files.map(file => file.path)).toEqual(['map.json'])
      const unchanged = snapshot(game)
      expect(registerMake(game, asset, { approval: chooseFiles(preview, { 'map.json': choice }) }).ok).toBe(false)
      expect(snapshot(game)).toEqual(unchanged)
      expect(record(game)).toEqual(updated)
    } else if (side === 'maker') {
      expect(pending?.fileChoices).toBeUndefined()
    }
    writeFileSync(join(game, maker, 'map.json'), original)
    writeFileSync(path, original)
  }
})

it('keeps an edited map while publishing a compatible new ground', () => {
  const game = fixture()
  migrate(game)
  revise(game)
  expect(registerMake(game, asset)).toEqual({ ok: true })
  const path = join(game, dest, 'map.json')
  const map: MapV2 = JSON.parse(readFileSync(path, 'utf8'))
  const edited = JSON.stringify({ ...map, seed: map.seed + 1 })
  writeFileSync(path, edited)
  const inode = statSync(path).ino
  const groundPath = join(game, maker, 'map-ground.png')
  const ground = PNG.sync.read(readFileSync(groundPath))
  ground.data[0] ^= 255
  const newGround = PNG.sync.write(ground)
  writeFileSync(groundPath, newGround)
  const preview = registration(game)
  expect(preview?.fileChoices?.files).toEqual([{ path: 'map.json', keep: true, replace: true }])
  expect(registerMake(game, asset, { approval: chooseFiles(preview, { 'map.json': 'keep' }) })).toEqual({ ok: true })
  expect(readFileSync(path, 'utf8')).toBe(edited)
  expect(statSync(path).ino).toBe(inode)
  expect(readFileSync(join(game, dest, 'map-ground.png'))).toEqual(newGround)
})

it.each(['keep', 'replace'] as const)('requires a separate decision to %s the legacy preview PNG', choice => {
  const game = fixture()
  editStatus(game, final => { final.outputs = final.outputs.filter(file => file.file !== 'map-preview.png') })
  expect(registerMake(game, asset, { approval: registration(game)?.approval })).toEqual({ ok: true })
  expect(record(game)?.preservedLegacyPaths).toEqual(['map-preview.png'])
  revise(game)
  const map: MapV2 = JSON.parse(readFileSync(join(game, maker, 'map.json'), 'utf8'))
  writeFileSync(join(game, dest, 'map.json'), JSON.stringify({ ...map, seed: map.seed + 1 }))
  const before = snapshot(game)
  const preview = registration(game)
  expect(registerMake(game, asset, { approval: chooseFiles(preview, { 'map.json': 'keep' }) }).ok).toBe(false)
  expect(snapshot(game)).toEqual(before)
  expect(preview?.fileChoices?.files).toContainEqual({ path: 'map-preview.png', keep: true, replace: true })
  const result = registerMake(game, asset, {
    approval: chooseFiles(preview, { 'map.json': 'keep', 'map-preview.png': choice })
  })
  expect(result.ok).toBe(true)
  expect(snapshot(game)[dest + '/map.json']).toBe(before[dest + '/map.json'])
  expect(snapshot(game)[dest + '/map-preview.png']).toBe(choice === 'keep' ? before[dest + '/map-preview.png']
    : readFileSync(join(game, maker, 'map-preview.png'), 'base64'))
  expect(record(game)?.preservedLegacyPaths).toEqual(choice === 'keep' ? ['map-preview.png'] : undefined)
  expect(registration(game)?.state).toBe('current')
})

it.each(['keep', 'replace'] as const)('requires a separate decision to %s an unused room picture', choice => {
  const game = fixture()
  cpSync(resolve('../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  migrate(game)
  revise(game)
  const picture = 'pictures/old-sign.png'
  const source = join(game, maker, '05-map', picture)
  mkdirSync(join(game, maker, '05-map/pictures'), { recursive: true })
  writeFileSync(source, PNG.sync.write(new PNG({ width: 8, height: 8 })))
  const mapPath = join(game, maker, 'map.json')
  const placementPath = join(game, maker, '05-map/placement.json')
  const map: MapV2 = JSON.parse(readFileSync(mapPath, 'utf8'))
  const pictures = [{ id: 'old-sign', file: picture, at: [0, 0], layer: 'front', order: 0 }]
  writeFileSync(mapPath, JSON.stringify({ ...map, pictures }))
  writeFileSync(placementPath, JSON.stringify({ ...map, pictures }))
  expect(registerMake(game, asset)).toEqual({ ok: true })
  expect(record(game)?.files[picture]).toBeDefined()

  writeFileSync(mapPath, JSON.stringify({ ...map, pictures: [] }))
  writeFileSync(placementPath, JSON.stringify({ ...map, pictures: [] }))
  writeFileSync(join(game, dest, 'map.json'), JSON.stringify({ ...map, pictures: [], seed: map.seed + 1 }))
  const before = snapshot(game)
  const preview = registration(game)
  expect(registerMake(game, asset, { approval: chooseFiles(preview, { 'map.json': 'keep' }) }).ok).toBe(false)
  expect(snapshot(game)).toEqual(before)
  expect(preview?.files).toContainEqual({ path: picture, detail: expect.stringContaining('삭제') })
  expect(preview?.fileChoices?.files).toContainEqual({ path: picture, keep: true, replace: true, removes: true })
  const result = registerMake(game, asset, { approval: chooseFiles(preview, { 'map.json': 'keep', [picture]: choice }) })
  if (!result.ok) throw new Error(result.message)
  if (choice === 'replace') {
    const backup = result.backups?.find(file => file.path === picture)
    if (!backup) throw new Error('Expected a backup for the removed picture')
    expect(readFileSync(join(game, backup.backup), 'base64')).toBe(before[dest + '/' + picture])
  }
  expect(snapshot(game)[dest + '/map.json']).toBe(before[dest + '/map.json'])
  expect(snapshot(game)[dest + '/' + picture]).toBe(choice === 'keep' ? before[dest + '/' + picture] : undefined)
  expect(record(game)?.files[picture]).toBeUndefined()
})

it.each(['preview size', 'missing picture'] as const)('rejects a retained map with %s before writing', problem => {
  const game = fixture()
  migrate(game)
  revise(game)
  expect(registerMake(game, asset)).toEqual({ ok: true })
  const path = join(game, dest, 'map.json')
  const map: MapV2 = JSON.parse(readFileSync(path, 'utf8'))
  const picture = 'pictures/missing-picture.png'
  const edited = problem === 'preview size'
    ? { ...map, preview: { ...map.preview, size: [map.preview.size[0] + 1, map.preview.size[1]] } }
    : { ...map, pictures: [{ id: 'missing-picture', file: picture, at: [0, 0], layer: 'front', order: 0 }] }
  writeFileSync(path, JSON.stringify(edited))
  const before = snapshot(game)
  const previous = record(game)
  const preview = registration(game)
  expect(preview?.fileChoices?.files).toEqual([{ path: 'map.json', keep: true, replace: true }])
  expect(registerMake(game, asset, { approval: chooseFiles(preview, { 'map.json': 'keep' }) })).toMatchObject({
    ok: false, message: expect.stringContaining(problem === 'preview size' ? 'map-preview.png' : picture)
  })
  expect(snapshot(game)).toEqual(before)
  expect(record(game)).toEqual(previous)
})

it('blocks publication when the unchanged preview has an incompatible manual frame', () => {
  const game = fixture()
  migrate(game)
  revise(game)
  cpSync(join(game, dest, 'map-preview.png'), join(game, maker, 'map-preview.png'))
  const path = join(game, dest, 'asset.json')
  const layout = JSON.parse(readFileSync(path, 'utf8'))
  layout.motions['map-preview'].frameWidth = 447
  writeFileSync(path, JSON.stringify(layout))
  const before = snapshot(game)
  expect(registration(game)).toMatchObject({ state: 'blocked', reason: expect.stringContaining('motions.map-preview.frameWidth') })
  expect(registerMake(game, asset)).toMatchObject({ ok: false })
  expect(snapshot(game)).toEqual(before)
})

const checkpoints = [
  'before-originals', 'after-originals', 'before-publish', 'after-publish', 'before-commit', 'after-commit'
] as const satisfies readonly RegistrationCheckpoint[]

it.each(checkpoints)('recovers the complete map generation after interruption at %s', point => {
  const game = fixture()
  migrate(game)
  const before = snapshot(game)
  const previous = record(game)!
  revise(game)
  expect(registerMake(game, asset, { checkpoint: at => { if (at === point) throw new Error('interrupted') } })).toEqual({
    ok: false, message: 'interrupted'
  })
  expect(registration(game)?.state).toBe('recovery-needed')
  expect(task(game)?.item?.group).toBe('stopped')
  recoverAssetRegistrations([{ path: game }])
  const committed = point === 'after-commit'
  expect(record(game)?.revision).toBe(previous.revision + Number(committed))
  expect(snapshot(game)).toEqual(committed ? {
    ...before,
    ...Object.fromEntries(mapFiles.map(file => [dest + '/' + file, readFileSync(join(game, maker, file)).toString('base64')]))
  } : before)
  expect(registration(game)?.state).toBe(committed ? 'current' : 'update')
})

/** 에셋 목록 as the map reads it, `collect` standing in for the reading thread, beside one read afresh. */
const entriesOf = (game: string) => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null)
function overviewReader(game: string, collect = async () => entriesOf(game)) {
  reading.game = game
  const overview = (_: string, entries?: ReturnType<typeof entriesOf>) => assetOverview('g', game, () => null, undefined, false, () => null, entries)
  const { readOverview } = createTodoReader({ runOf: () => null, queuedOf: () => null, assetOverviewOf: overview } as never, collect)
  return { cached: async () => (await readOverview('g')).makes, live: () => overview('g').makes }
}

it('W281: reads the state again after the other app that was registering is gone', async () => {
  const game = migratedFixture()
  const { cached, live } = overviewReader(game)
  const locks = join(game, '.workbench/registration-locks')
  mkdirSync(locks, { recursive: true })
  const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] })
  const ended = new Promise(done => child.once('exit', done))
  writeFileSync(join(locks, `settings.settings.${child.pid}.${randomUUID()}.unknown`), '')
  expect(await cached()).toMatchObject([{ char: asset, task: expect.stringContaining('다른 앱에서 등록 작업을 진행 중입니다') }])
  child.kill('SIGKILL')
  await ended
  expect(await cached()).toEqual([])
  expect(live()).toEqual([])
})

it('W281: says why a recovery failed and what a search found, which only the main process knows', async () => {
  const broken = migratedFixture()
  revise(broken)
  expect(registerMake(broken, asset, { checkpoint: at => { if (at === 'after-publish') throw new Error(at) } }).ok).toBe(false)
  const ground = join(broken, dest, 'map-ground.png'), edited = PNG.sync.read(readFileSync(ground))
  edited.data[0] ^= 255
  writeFileSync(ground, PNG.sync.write(edited))
  recoverAssetRegistrations([{ path: broken }])
  // A damaged journal listed later does not hide the one found first.
  const later = join(broken, '.workbench/registration/ffffffff-0000-4000-8000-000000000000/00000000-0000-4000-8000-000000000000')
  mkdirSync(later, { recursive: true })
  writeFileSync(join(later, 'journal'), '{')
  const first = overviewReader(broken, async () => [])
  expect(await first.cached()).toMatchObject([{ task: expect.stringContaining('게시한 파일이 게임에서 바뀌었습니다') }])

  const moved = migratedFixture()
  rmSync(join(moved, dest), { recursive: true })
  const second = overviewReader(moved, async () => [])
  expect(await second.cached()).toEqual([])
  expect((await searchRegistration(moved, asset, 'start')).state).toBe('reinstall')
  expect(await second.cached()).toEqual(second.live())
  expect(second.live()).toHaveLength(1)
})
