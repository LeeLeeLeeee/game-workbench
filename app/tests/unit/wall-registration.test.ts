import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { asepriteAssetFile } from '../../src/main/assets/aseprite'
import { assetOverview } from '../../src/main/assets/overview'
import { readV2 } from '../../src/main/assets/registrationState'
import { recoverAssetRegistrations, registeredCurrent, registerMake, registrationChoiceImages, registrationPreview } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { openRoom, publishRoom } from '../../src/main/maker/roomEditor'
import { captureRoomMaterialRevisions } from '../../src/main/maker/roomMaterialRevisions'
import { writeSettings } from '../../src/main/workbench'
import type { StatusFile, StepRecord } from '../../src/shared/maker/files'
import { writeMapOutput, type MapSettings } from '../../src/shared/maker/map'
import { newSpec } from '../../src/shared/maker/spec'
import { MAP_STEPS, WALL_STEPS } from '../../src/shared/maker/steps'
import { newManifest } from './fixtures/maker/v3'

const asset = 'stone_wall'
const maker = 'art/make/' + asset
const dir = 'assets/characters/' + asset
const at = '2026-11-14T08:00:00.000Z'
const roots = ['wall.json', 'walls-low.png', 'walls.png']
const fixture = join(__dirname, '../../../docs/design/app-update/notes/W5-B8-exp/v4-wall')
let game: string
let status: StatusFile

const production = (file: string) => join(game, maker, file)
const installed = (file: string) => join(game, dir, file)
const preview = () => registrationPreview(game, asset)
const register = (approval?: string) => registerMake(game, asset, { approval })
const record = () => readV2(game, maker, asset)
const todo = (name = asset) => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null).find(entry => entry.char === name)
const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value))
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

function reviseLowWall(path = production('walls-low.png')) {
  const image = PNG.sync.read(readFileSync(path))
  image.data[0] ^= 2
  const bytes = PNG.sync.write(image)
  writeFileSync(path, bytes)
  return bytes
}

function snapshot() {
  return Object.fromEntries(readdirSync(installed(''), { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => {
      const path = join(file.parentPath, file.name)
      return [path.slice(installed('').length + 1), readFileSync(path)]
    }))
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-wall-registration-'))
  mkdirSync(production('requests'), { recursive: true })
  mkdirSync(production('05-wall'), { recursive: true })
  mkdirSync(dirname(installed('')), { recursive: true })
  writeSettings(game, { characterDir: 'assets/characters', palette: null, defaultFps: 10 })
  const spec = newSpec(asset, { kind: 'wall', wall: { view: 'quarter', tileSize: 32, height: 2, layout: 6 } }, at, [])
  if (!spec.ok) throw new Error('Invalid wall test spec')
  const bytes = JSON.stringify(spec.value)
  writeFileSync(production('spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), char: asset, specSha256: sha256(bytes),
    steps: WALL_STEPS.map(step => ({ id: step.id, file: step.file, gate: step.gate !== null, outDir: step.outDir })) })
  writeFileSync(production('requests/manifest.json'), manifest)
  const checks = [{ id: 'seams', ok: true, detail: '정상' }]
  status = { version: 1, char: asset, updatedAt: at, manifestSha256: sha256(manifest),
    steps: Object.fromEntries(WALL_STEPS.map((step): [string, StepRecord] => [step.id, {
      state: 'done', attempt: 1, startedAt: at, endedAt: at, handled: [], candidates: [], checks, message: null,
      outputs: step.id === '05-wall' ? [...roots, 'walls.aseprite', '05-wall/seams.json'].map(file => ({ file, label: file })) : []
    }])) }
  writeJson(production('status.json'), status)
  writeJson(production('decisions.json'), { version: 1, char: asset, decisions: [] })
  writeJson(production('05-wall/checks.json'), checks)
  writeJson(production('05-wall/seams.json'), { pairs: 0, issues: [] })
  writeFileSync(production('walls.aseprite'), 'wall editor original')
  for (const file of roots) cpSync(join(fixture, file), production(file))
})

afterEach(() => rmSync(game, { recursive: true, force: true }))

it('publishes the three wall roots and puts changes in Todo until reapplied', () => {
  expect(preview()?.state).toBe('new')
  expect(todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('완성') })
  expect(register()).toEqual({ ok: true })
  const before = snapshot()
  expect(Object.keys(before).sort()).toEqual(['.workbench-registration', 'asset.json', ...roots])
  expect(readJson(installed('asset.json'))).toMatchObject({ kind: 'wall', motions: {
    walls: { frameWidth: 192, frameHeight: 80, frameCount: 1 },
    'walls-low': { frameWidth: 192, frameHeight: 32, frameCount: 1 }
  } })
  const first = record()
  expect(first).toMatchObject({ kind: 'wall', revision: 1 })
  expect(Object.keys(first?.files ?? {}).sort()).toEqual(roots)
  expect(todo()).toMatchObject({ place: 'registered', item: null })

  const revised = reviseLowWall()
  expect(preview()?.state).toBe('update')
  expect(registeredCurrent(game, asset, '05-wall')).toBe(false)
  expect(todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('반영') })
  expect(register()).toEqual({ ok: true })
  expect(snapshot()).toEqual({ ...before, 'walls-low.png': revised })
  expect(record()).toMatchObject({ registrationId: first?.registrationId, revision: 2,
    files: { 'walls-low.png': { sha256: sha256(revised) } } })
  expect(registeredCurrent(game, asset, '05-wall')).toBe(true)
  expect(todo()).toMatchObject({ place: 'registered', item: null })
})

it.each(['new', 'update'] as const)('recovers an interrupted wall %s and lets the user retry', state => {
  if (state === 'update') expect(register()).toEqual({ ok: true })
  const before = state === 'update' ? snapshot() : undefined
  const first = record()
  const revised = reviseLowWall()
  expect(registerMake(game, asset, { checkpoint: point => {
    if (point === 'after-publish') throw new Error('interrupted')
  } })).toEqual({ ok: false, message: 'interrupted' })
  expect(readFileSync(installed('walls-low.png'))).toEqual(revised)
  expect(preview()?.state).toBe('recovery-needed')
  expect(todo()?.item).toMatchObject({ group: 'stopped', task: expect.stringContaining('중단') })

  recoverAssetRegistrations([{ path: game }])
  expect(record()).toEqual(first)
  if (before) expect(snapshot()).toEqual(before)
  else expect(existsSync(installed('walls-low.png'))).toBe(false)
  expect(preview()?.state).toBe(state)
  expect(register()).toEqual({ ok: true })
  expect(readFileSync(installed('walls-low.png'))).toEqual(revised)
})

it('adopts proven v1 wall roots and offers to keep or back up an unproven game atlas', () => {
  mkdirSync(installed('05-wall'), { recursive: true })
  for (const file of [...roots, 'walls.aseprite', '05-wall/seams.json']) cpSync(production(file), installed(file))
  const seams = readFileSync(installed('05-wall/seams.json'))
  const files = { 'seams.json': sha256(seams) }
  const recorded = Object.fromEntries(['walls.png', 'wall.json'].map(file => {
    cpSync(production(file), installed('05-wall/' + file))
    return [file, sha256(readFileSync(production(file)))]
  }))
  writeJson(installed('asset.json'), { kind: 'wall', version: 1, motions: {
    walls: { frameWidth: 192, frameHeight: 80, frameCount: 1 },
    'walls-low': { frameWidth: 192, frameHeight: 32, frameCount: 1 }
  } })
  writeJson(production('registered.json'), { version: 1, asset, dir, at, files: { ...files, ...recorded } })
  const old = snapshot()
  mkdirSync(production('05-wall/_attempt-1'))
  cpSync(production('05-wall/seams.json'), production('05-wall/_attempt-1/seams.json'))
  for (const file of roots) cpSync(production(file), production('05-wall/_attempt-1/' + file))
  const edited = reviseLowWall()
  writeFileSync(installed('walls-low.png'), edited)
  cpSync(join(fixture, 'walls-low.png'), production('walls-low.png'))
  status.steps['05-wall'].attempt = 2
  status.steps['05-wall'].startedAt = status.steps['05-wall'].endedAt = '2026-11-14T09:00:00.000Z'
  writeJson(production('status.json'), status)

  const migration = preview()
  expect(migration).toMatchObject({ state: 'migrate', approval: expect.any(String) })
  expect(migration?.files).toContainEqual({ path: 'walls.png', detail: expect.stringContaining('v1') })
  expect(migration?.files).toContainEqual({ path: 'walls-low.png', detail: expect.stringContaining('옛 등록 방식은 이 파일을 확인할 기록을 남기지 않았습니다') })
  expect(register()).toMatchObject({ ok: false, message: expect.stringContaining('승인') })
  expect(register(migration?.approval)).toEqual({ ok: true })
  const { '.workbench-registration': marker, ...adopted } = snapshot()
  expect(marker).toBeDefined()
  expect(adopted).toEqual({ ...old, 'walls-low.png': edited })
  expect(record()?.preservedLegacyPaths).toEqual(['walls-low.png'])
  const update = preview()
  expect(update).toMatchObject({ state: 'update', choicePaths: ['walls-low.png'], approval: expect.any(String), keepApproval: expect.any(String) })
  const result = register(update?.approval)
  expect(result).toMatchObject({ ok: true, backups: [{ path: 'walls-low.png', backup: expect.any(String) }] })
  if (!result.ok || !result.backups) throw new Error('Expected a wall backup')
  expect(readFileSync(join(game, result.backups[0].backup))).toEqual(edited)
  expect(snapshot()).toEqual({ ...old, '.workbench-registration': marker })
  expect(asepriteAssetFile(game, asset, 'registered')).toBe(installed('walls.png'))
  expect(asepriteAssetFile(game, asset, 'registered', 'walls-low')).toBe(installed('walls-low.png'))
  expect(migration?.files).toContainEqual({ path: 'walls.aseprite', detail: expect.stringContaining('보존') })
})

it('opens the selected game picture in a wall set with an old editor file', () => {
  expect(register()).toEqual({ ok: true })
  cpSync(production('walls.aseprite'), installed('walls.aseprite'))
  cpSync(production('walls.png'), installed('alternate.png'))

  expect(asepriteAssetFile(game, asset, 'registered', 'alternate')).toBe(installed('alternate.png'))
  expect(asepriteAssetFile(game, asset, 'registered', 'walls')).toBe(installed('walls.png'))
  expect(asepriteAssetFile(game, asset, 'registered', 'walls-low')).toBe(installed('walls-low.png'))
})

it('blocks an atlas whose dimensions disagree with wall.json before writing game files', () => {
  writeFileSync(production('walls-low.png'), PNG.sync.write(new PNG({ width: 192, height: 16 })))
  expect(preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/walls-low\.png.*wall\.json/) })
  expect(register()).toMatchObject({ ok: false })
  expect(existsSync(installed(''))).toBe(false)
})


it('preserves hand-edited v1 walls even when they match an archived atlas and seam report', () => {
  mkdirSync(installed('05-wall'), { recursive: true })
  for (const file of [...roots, '05-wall/seams.json']) cpSync(production(file), installed(file))
  writeJson(installed('asset.json'), { kind: 'wall', version: 1, motions: {
    walls: { frameWidth: 192, frameHeight: 80, frameCount: 1 },
    'walls-low': { frameWidth: 192, frameHeight: 32, frameCount: 1 }
  } })
  const seams = readFileSync(installed('05-wall/seams.json'))
  writeJson(production('registered.json'), { version: 1, asset, dir, at, files: { 'seams.json': sha256(seams) } })
  const edited = reviseLowWall()
  writeFileSync(installed('walls-low.png'), edited)
  mkdirSync(production('05-wall/_attempt-1'))
  for (const file of roots) cpSync(production(file), production('05-wall/_attempt-1/' + file))
  writeFileSync(production('05-wall/_attempt-1/seams.json'), seams)
  cpSync(join(fixture, 'walls-low.png'), production('walls-low.png'))
  status.steps['05-wall'].attempt = 2
  status.steps['05-wall'].startedAt = status.steps['05-wall'].endedAt = '2026-11-14T09:00:00.000Z'
  writeJson(production('status.json'), status)

  const migration = preview()
  expect(migration?.state).toBe('migrate')
  expect(register(migration?.approval)).toEqual({ ok: true })
  expect(record()?.preservedLegacyPaths ?? []).toContain('walls-low.png')
  expect(preview()).toMatchObject({ state: 'update', choicePaths: ['walls-low.png'],
    approval: expect.any(String), keepApproval: expect.any(String) })
  expect(register()).toMatchObject({ ok: false })
  expect(readFileSync(installed('walls-low.png'))).toEqual(edited)
})

it('lets a valid game-only wall edit be kept without repeating the task', () => {
  expect(register()).toEqual({ ok: true })
  const edited = reviseLowWall(installed('walls-low.png'))
  const plan = preview()
  expect(plan).toMatchObject({ state: 'update', choicePaths: ['walls-low.png'],
    approval: expect.any(String), keepApproval: expect.any(String) })
  expect(register(plan?.keepApproval)).toEqual({ ok: true })
  expect(readFileSync(installed('walls-low.png'))).toEqual(edited)
  expect(preview()?.state).toBe('current')
  expect(todo()?.item).toBeNull()
})

it('requests separate decisions when two wall PNGs kept by the old record change', () => {
  expect(register()).toEqual({ ok: true })
  const paths = ['walls.png', 'walls-low.png']
  const old = Object.fromEntries(paths.map(path => [path, reviseLowWall(installed(path))]))
  expect(register(preview()?.keepApproval)).toEqual({ ok: true })
  expect(record()?.retainedGameHashes).toEqual(Object.fromEntries(paths.map(path => [path, sha256(old[path])])))
  for (const path of paths) {
    const image = PNG.sync.read(readFileSync(production(path)))
    image.data[1] ^= 1
    writeFileSync(production(path), PNG.sync.write(image))
  }
  const review = preview()?.fileChoices
  expect(review?.files).toEqual(expect.arrayContaining(paths.map(path => ({ path, keep: true, replace: true }))))
  expect(register(JSON.stringify({ token: review?.token, files: { 'walls.png': 'keep', 'walls-low.png': 'replace' } })))
    .toMatchObject({ ok: true, backups: [{ path: 'walls-low.png' }] })
  expect(readFileSync(installed('walls.png'))).toEqual(old['walls.png'])
  expect(readFileSync(installed('walls-low.png'))).toEqual(readFileSync(production('walls-low.png')))
  expect(record()?.retainedFileHashes).toEqual({ 'walls.png': { maker: sha256(readFileSync(production('walls.png'))), game: sha256(old['walls.png']) } })
})

it.each(['first registration', 'reinstallation'])('rejects a published wall pose that uses another motion PNG during %s', async stage => {
  if (stage === 'reinstallation') {
    expect(register()).toEqual({ ok: true })
    rmSync(installed(''), { recursive: true })
    const { searchRegistration } = await import('../../src/main/assets/registrationSearch')
    expect(await searchRegistration(game, asset, 'start')).toMatchObject({ state: 'reinstall' })
  }
  writeJson(production('asset.json'), { version: 1, motions: {
    walls: { frameWidth: 192, frameHeight: 80, frameCount: 1, keyPoses: { file: 'walls-low.png', columns: 1, frames: [1] } }
  } })
  expect(preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/다른 동작의 PNG.*walls-low\.png/) })
  expect(register().ok).toBe(false)
  expect(existsSync(installed('asset.json'))).toBe(false)
})

it('asks again after a kept wall PNG changes without changing the maker PNG', () => {
  expect(register()).toEqual({ ok: true })
  const path = 'walls-low.png'
  const makerPng = readFileSync(production(path))
  const firstEdit = reviseLowWall(installed(path))
  expect(register(preview()?.keepApproval)).toEqual({ ok: true })
  expect(preview()?.state).toBe('current')
  const accepted = record()

  const secondEdit = PNG.sync.read(firstEdit)
  secondEdit.data[1] ^= 1
  writeFileSync(installed(path), PNG.sync.write(secondEdit))
  expect(preview()).toMatchObject({ state: 'update', fileChoices: { files: [{ path, keep: true, replace: true }] } })

  const broken = Buffer.from('incomplete kept PNG')
  writeFileSync(installed(path), broken)
  const plan = preview()
  expect(plan).toMatchObject({ state: 'update', fileChoices: { token: expect.any(String), files: [{ path, keep: true, replace: true }] } })
  const token = plan?.fileChoices?.token ?? ''
  expect(registrationChoiceImages(game, asset, path, token)).toEqual({
    game: 'data:image/png;base64,' + broken.toString('base64'),
    maker: 'data:image/png;base64,' + makerPng.toString('base64')
  })
  expect(registrationChoiceImages(game, asset, 'walls.png', token)).toBeNull()
  expect(registrationChoiceImages(game, asset, path, 'stale')).toBeNull()
  expect(register(JSON.stringify({ token, files: { [path]: 'keep' } }))).toMatchObject({ ok: false, message: expect.stringContaining('PNG') })
  expect(readFileSync(installed(path))).toEqual(broken)
  const result = register(JSON.stringify({ token, files: { [path]: 'replace' } }))
  if (!result.ok || !result.backups) throw new Error('Expected a wall backup')
  expect(readFileSync(join(game, result.backups[0].backup))).toEqual(broken)
  expect(readFileSync(installed(path))).toEqual(makerPng)
  expect(readFileSync(production(path))).toEqual(makerPng)
  expect(preview()?.state).toBe('current')
  expect(accepted).toMatchObject({ retainedMakerHashes: { [path]: sha256(makerPng) },
    retainedGameHashes: { [path]: sha256(firstEdit) } })
})

it.each([false, true])('backs up unreadable game PNG bytes and validates replacement frames (manual resize: %s)', manual => {
  if (manual) writeJson(production('asset.json'), { version: 1, motions: {
    walls: { frameWidth: 96, frameHeight: 80, frameCount: 2 }
  } })
  expect(register()).toEqual({ ok: true })
  const path = manual ? 'walls.png' : 'walls-low.png'
  const edited = Buffer.from('incomplete png')
  writeFileSync(installed(path), edited)
  const revised = manual ? PNG.sync.write(new PNG({ width: 192, height: 112 })) : reviseLowWall()
  if (manual) {
    const spec = readJson(production('spec.json')) as { wall: { height: number } }
    spec.wall.height = 3
    const bytes = JSON.stringify(spec)
    writeFileSync(production('spec.json'), bytes)
    const manifest = readJson(production('requests/manifest.json')) as { specSha256: string }
    manifest.specSha256 = sha256(bytes)
    const nextManifest = JSON.stringify(manifest)
    writeFileSync(production('requests/manifest.json'), nextManifest)
    writeJson(production('status.json'), { ...status, manifestSha256: sha256(nextManifest) })
    const metadata = readJson(production('wall.json')) as { high: { height: number } }
    metadata.high.height = 96
    writeJson(production('wall.json'), metadata)
    writeFileSync(production(path), revised)
  }
  const plan = preview()
  expect(plan).toMatchObject({ state: 'update', choicePaths: [path], approval: expect.any(String),
    keepProblem: expect.stringContaining('PNG') })
  if (manual) expect(plan?.files).toContainEqual({ path: 'asset.json', detail: expect.stringContaining('프레임 설정 변경') })
  expect(register()).toMatchObject({ ok: false })
  const result = register(plan?.approval)
  expect(result).toMatchObject({ ok: true, backups: [{ path, backup: expect.any(String) }] })
  if (!result.ok || !result.backups) throw new Error('Expected a wall backup')
  expect(readFileSync(join(game, result.backups[0].backup))).toEqual(edited)
  expect(readFileSync(installed(path))).toEqual(revised)
})

it('repairs a missing PNG using only the archived bytes that match the last installation', () => {
  expect(register()).toEqual({ ok: true })
  const before = snapshot()
  for (const attempt of [1, 2]) mkdirSync(production('05-wall/_attempt-' + attempt))
  cpSync(production('walls-low.png'), production('05-wall/_attempt-1/walls-low.png'))
  const revised = reviseLowWall()
  cpSync(production('walls-low.png'), production('05-wall/_attempt-2/walls-low.png'))
  rmSync(installed('walls-low.png'))

  const plan = preview()
  expect(plan).toMatchObject({ state: 'repair', approval: expect.any(String), files: [{ path: 'walls-low.png', detail: expect.any(String) }] })
  expect(register(plan?.approval)).toEqual({ ok: true })
  expect(snapshot()).toEqual(before)
  expect(preview()?.state).toBe('update')
  expect(register()).toEqual({ ok: true })
  expect(readFileSync(installed('walls-low.png'))).toEqual(revised)
})

it('keeps maker wall review images out of both the installation and its motion references', () => {
  const pose = '05-wall/review/room.png'
  mkdirSync(dirname(production(pose)), { recursive: true })
  cpSync(production('walls.png'), production(pose))
  writeJson(production('asset.json'), { version: 1, motions: {
    walls: { frameWidth: 192, frameHeight: 80, frameCount: 1, keyPoses: { file: pose, columns: 1, frames: [1] } }
  } })
  expect(preview()).toMatchObject({ state: 'new', files: expect.arrayContaining([
    { path: pose, detail: expect.stringContaining('제작') }
  ]) })
  expect(register()).toEqual({ ok: true })
  expect(Object.keys(snapshot()).sort()).toEqual(['.workbench-registration', 'asset.json', ...roots])
  expect(Object.keys(record()!.files).sort()).toEqual(roots)
  const layout = readJson(installed('asset.json'))
  expect(layout).toMatchObject({ motions: { walls: { frameWidth: 192, frameHeight: 80, frameCount: 1 } } })
  expect(layout).not.toHaveProperty('motions.walls.keyPoses')
})

it.each(roots)('blocks a stale %s left outside the current confirmed output list', file => {
  status.steps['05-wall'].outputs = status.steps['05-wall'].outputs.filter(output => output.file !== file)
  writeJson(production('status.json'), status)
  expect(preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(new RegExp('05-wall.*' + file)) })
  expect(register()).toMatchObject({ ok: false })
  expect(existsSync(installed(''))).toBe(false)
})

function registerRoom(name: string, wall: string | null, recordMaterials = true) {
  cpSync(join(__dirname, '../../../godot/addons/workbench_play'), join(game, 'addons/workbench_play'), { recursive: true })
  const folder = join(game, 'art/make', name)
  mkdirSync(join(folder, 'requests'), { recursive: true })
  mkdirSync(join(folder, '05-map'))
  const settings: MapSettings = { size: [8, 8], tileSize: 32, view: 'quarter', tilesets: [], wallSets: wall ? [asset] : [], props: [], description: '' }
  const spec = newSpec(name, { kind: 'map', map: settings }, at, [])
  if (!spec.ok) throw new Error('Invalid room test spec')
  const bytes = JSON.stringify(spec.value)
  writeFileSync(join(folder, 'spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), char: name, specSha256: sha256(bytes),
    steps: MAP_STEPS.map(step => ({ id: step.id, file: step.file, gate: step.gate !== null, outDir: step.outDir })) })
  writeFileSync(join(folder, 'requests/manifest.json'), manifest)
  const outputs = ['map.json', 'map-ground.png', 'map-preview.png']
  writeJson(join(folder, 'status.json'), { ...status, char: name, manifestSha256: sha256(manifest),
    steps: Object.fromEntries(MAP_STEPS.map(step => [step.id, { ...status.steps['05-wall'],
      outputs: step.id === '05-map' ? outputs.map(file => ({ file, label: file })) : [] }])) })
  writeJson(join(folder, 'decisions.json'), { version: 1, char: name, decisions: [] })
  const map = writeMapOutput({ version: 1, size: settings.size, tileSize: settings.tileSize, view: settings.view,
    terrain: Array.from({ length: 8 }, () => Array<string>(8).fill('floor')), props: [],
    terrains: [{ id: 'floor', name: 'Floor', color: '#444444' }], missingTilesets: [], junctions: 0,
    preview: { size: [256, 128], origin: [0, 0] } }, {})
  if (wall) {
    map.wallSets = [{ name: asset, height: 64, lowHeight: 16 }]
    map.walls[0][0] = wall
    map.wallPieces[0][0] = 0
  }
  const output = writeMapOutput(map, {})
  writeJson(join(folder, 'map.json'), recordMaterials ? { ...output, materialRevisions: captureRoomMaterialRevisions(game, output) } : output)
  writeJson(join(folder, '05-map/placement.json'), output)
  for (const file of outputs.filter(file => file.endsWith('.png'))) {
    writeFileSync(join(folder, file), PNG.sync.write(new PNG({ width: 256, height: 128 })))
  }
  expect(registerMake(game, name)).toEqual({ ok: true })
  if (!recordMaterials) {
    const registered = readV2(game, 'art/make/' + name, name)
    if (!registered) throw new Error('Expected a room registration')
    expect(registered.roomMaterials).toBeUndefined()
    writeJson(join(folder, 'registered-v2.json'), { ...registered, updatedAt: at })
  }
}

it('flags both heights of an updated wall and clears only the room put back into the game', () => {
  expect(register()).toEqual({ ok: true })
  registerRoom('high_wall_room', asset)
  registerRoom('low_wall_room', asset + ':low')
  registerRoom('wall_free_room', null)
  for (const name of ['high_wall_room', 'low_wall_room', 'wall_free_room']) expect(todo(name)?.item).toBeNull()

  reviseLowWall()
  expect(register()).toEqual({ ok: true })
  for (const name of ['high_wall_room', 'low_wall_room']) {
    expect(todo(name)?.item).toMatchObject({ task: expect.stringContaining('재료가 바뀜') })
  }
  expect(todo('wall_free_room')?.item).toBeNull()
  const high = openRoom(game, 'high_wall_room')
  expect(high?.changedMaterials).toEqual([{ kind: 'wall', name: asset }])
  if (!high) throw new Error('Expected an open room')
  expect(publishRoom(game, 'high_wall_room', high.revision)).toMatchObject({ ok: true })
  expect(todo('high_wall_room')?.item).toBeNull()
  expect(todo('low_wall_room')?.item).toMatchObject({ task: expect.stringContaining('재료가 바뀜') })
})

it('flags an updated wall before rooms without a material record are put back into the game', () => {
  expect(register()).toEqual({ ok: true })
  const high = 'older_high_room'
  const low = 'older_low_room'
  const wallFree = 'older_wall_free_room'
  registerRoom(high, asset, false)
  registerRoom(low, asset + ':low', false)
  registerRoom(wallFree, null, false)
  for (const name of [high, low, wallFree]) expect(todo(name)?.item).toBeNull()

  const updated = reviseLowWall()
  expect(register()).toEqual({ ok: true })
  expect(readFileSync(installed('walls-low.png'))).toEqual(updated)
  const notice = expect.stringContaining('재료 확인 필요')
  for (const name of [high, low]) expect(todo(name)?.item).toMatchObject({ task: notice })
  expect(todo(wallFree)?.item).toBeNull()
  const list = () => assetOverview('g', game, () => null).makes
  expect(list()).toEqual(expect.arrayContaining([high, low].map(char => expect.objectContaining({ char, inGame: true, task: notice }))))
  expect(list().some(row => row.char === wallFree)).toBe(false)

  const older = openRoom(game, high)
  expect(older).toMatchObject({ inGame: true, changedMaterials: [{ kind: 'wall', name: asset, needsCheck: true }] })
  expect(publishRoom(game, high, older.revision)).toMatchObject({ ok: true })
  expect(readV2(game, 'art/make/' + high, high)?.roomMaterials?.wallSets[asset]).toMatch(/^[a-f0-9]{64}$/)
  expect(openRoom(game, high).changedMaterials).toEqual([])
  expect(todo(high)?.item).toBeNull()
  expect(todo(low)?.item).toMatchObject({ task: notice })
  expect(list().map(row => row.char)).toContain(low)
  expect(list().map(row => row.char)).not.toContain(high)
})
