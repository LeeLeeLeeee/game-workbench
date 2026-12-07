import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, describe, expect, it } from 'vitest'
import { createAnimation } from '../../src/main/assets/animation'
import { readV2 } from '../../src/main/assets/registrationState'
import { registerMake, registrationPreview, restoreAssetRegistration } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { characterRegistrationReview, copyCharacterForRegistration, restoreCharacterBasis } from '../../src/main/maker/characterRegistration'
import { recoverCharacterEdits } from '../../src/main/maker/characterEditTransaction'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, saveCriteria, saveGameMake, sendToAgent } from '../../src/main/maker/usecases'
import type { StatusFile } from '../../src/shared/maker/files'
import { copyV1RegistrationGame, skipUnlessRegistrationGames, type RegistrationGame } from '../fixtures/registration-game'
import { emptyAseprite } from '../fixtures/aseprite'
import { newStatus } from './fixtures/maker/v3'

const copies: string[] = []
afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function fixture(source: RegistrationGame, asset: string) {
  const game = mkdtempSync(join(tmpdir(), 'wb-character-registration-'))
  copies.push(game)
  const maker = 'art/make/' + asset
  const destination = 'assets/characters/' + asset
  const dest = join(game, destination)
  const production = join(game, maker)
  copyV1RegistrationGame(source, game, asset,
    [maker, destination, 'palettes', '.workbench/settings.json'])
  const preview = () => registrationPreview(game, asset)
  const register = (approval?: string) => registerMake(game, asset, { approval })
  const record = () => readV2(game, maker, asset)
  const todo = () => makeEntries('g', game, () => null, new Date().toISOString(), false, () => null).find(entry => entry.char === asset)
  const snapshot = () => Object.fromEntries(readdirSync(dest, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile()).map(file => {
      const path = join(file.parentPath, file.name)
      return [path.slice(dest.length + 1).normalize('NFC'), readFileSync(path)]
    }))
  const migrate = () => {
    expect(preview()).toMatchObject({ state: 'migrate', approval: expect.any(String) })
    expect(register(preview()?.approval)).toEqual({ ok: true })
  }
  return { game, dest, production, preview, register, record, todo, snapshot, migrate }
}

it('registers confirmed direction sprites with their motions and rejects edited outputs', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-character-directions-'))
  copies.push(game)
  const store = createMakeStore(game)
  const char = 'direction_actor'
  const now = '2026-12-03T01:00:00.000Z'
  expect(saveGameMake(store, 'top-down', 32)).toEqual({ ok: true })
  expect(createAsset(store, char, { kind: 'template', template: 'human' }, now,
    { parts: false, directions: { set: 'top-down' } })).toEqual({ ok: true })
  expect(saveCriteria(store, char, { description: 'A keeper.', palette: { file: null, colors: ['#221e31', '#e8cb87'] } }))
    .toEqual({ ok: true })
  expect(sendToAgent(store, char, now)).toEqual({ ok: true })
  const maker = join(game, 'art/make', char)
  const final = '07-directions'
  mkdirSync(join(maker, '04-touch'))
  const sprite = new PNG({ width: 16, height: 16 })
  const png = PNG.sync.write(sprite)
  const editor = emptyAseprite()
  const files = {
    '04-touch/base.png': png, '04-touch/base.aseprite': editor,
    [`${final}/s.png`]: png, [`${final}/n.png`]: png,
    [`${final}/s.aseprite`]: editor, [`${final}/n.aseprite`]: editor
  }
  const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(maker, file), bytes)
  const status = newStatus('04-touch')
  const done = { ...status.steps['04-touch']!, state: 'done' as const }
  const outputs = (folder: string) => Object.keys(files).filter(file => file.startsWith(folder + '/'))
    .map(file => ({ file, label: file }))
  const manifest = store.readManifest(char)!
  writeJson(join(maker, 'status.json'), {
    ...status, char, manifestSha256: hash(readFileSync(join(maker, 'requests/manifest.json'))),
    steps: Object.fromEntries(manifest.steps.map(({ id }) => [id, {
      ...done, outputs: outputs(id), ...(id === final ? {
        inputs: Object.fromEntries(Object.entries(files).map(([file, bytes]) => [file, hash(bytes)]))
      } : {})
    }]))
  })

  changePixel(join(maker, final, 'n.png'))
  expect(registrationPreview(game, char)?.reason).toContain('검사 뒤 방향 그림에 쓰는 파일이 바뀌었습니다.')
  writeFileSync(join(maker, final, 'n.png'), png)
  expect(registrationPreview(game, char)?.state).toBe('new')
  expect(registerMake(game, char)).toEqual({ ok: true })
  const registered = join(game, 'assets/characters', char)
  expect(JSON.parse(readFileSync(join(registered, 'asset.json'), 'utf8'))).toMatchObject({
    directions: { set: 'top-down', base: 'e', drawn: ['e', 's', 'n'], flip: { w: 'e' } },
    motions: {
      '기준그림': { frameWidth: 16, frameHeight: 16, frameCount: 1 },
      '기준그림-s': { frameWidth: 16, frameHeight: 16, frameCount: 1, of: '기준그림', dir: 's' },
      '기준그림-n': { frameWidth: 16, frameHeight: 16, frameCount: 1, of: '기준그림', dir: 'n' }
    }
  })
  expect(readFileSync(join(registered, '기준그림-n.png'))).toEqual(png)
  expect(registrationPreview(game, char)?.state).toBe('current')
})

function changePixel(path: string) {
  const png = PNG.sync.read(readFileSync(path))
  png.data[0] ^= 16
  writeFileSync(path, PNG.sync.write(png))
}

describe.skipIf(skipUnlessRegistrationGames('ink-archive'))('archive_hero character registration', () => {
  const editor = '04-touch/base.aseprite'
  const basis = '04-touch/base.png'
  it('adopts the basis and editor, then republishes only the revised editor', () => {
    const f = fixture('ink-archive', 'archive_hero')
    const before = f.snapshot()
    const v1 = readFileSync(join(f.production, 'registered.json'))
    expect(f.todo()?.item).toMatchObject({ group: 'review', task: expect.stringContaining('이전') })
    expect(f.register()).toMatchObject({ ok: false, nextAction: 'migrate-registration' })
    f.migrate()
    const { '.workbench-registration': marker, ...legacy } = f.snapshot()
    expect(marker).toBeDefined()
    expect(legacy).toEqual(before)
    expect(readFileSync(join(f.production, 'registered.json'))).toEqual(v1)
    expect(Object.keys(f.record()!.files).sort()).toEqual([editor, '기준그림.png'])
    expect(f.record()!.assetJsonFields).toEqual([])
    expect(f.preview()?.state).toBe('current')
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
    writeFileSync(join(f.production, editor), emptyAseprite())
    expect(f.preview()?.state).toBe('update')
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, '.workbench-registration': marker, [editor]: emptyAseprite() })
    expect(f.record()?.revision).toBe(2)
    expect(f.todo()).toMatchObject({ place: 'registered', item: null })
  })

  it('names the impact in both the registration preview and To Do and rejects the write', () => {
    const f = fixture('ink-archive', 'archive_hero')
    f.migrate()
    const snapshot = f.snapshot()
    const record = f.record()
    changePixel(join(f.production, basis))
    const reason = expect.stringMatching(/기준 그림.*attack, idle, walk/)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason })
    expect(f.todo()?.item).toMatchObject({ blockedReason: reason })
    expect(f.register()).toMatchObject({ ok: false, message: reason })
    expect(f.snapshot()).toEqual(snapshot)
    expect(f.record()).toEqual(record)
  })

  it('repairs the installed editor from the archived touch attempt', () => {
    const f = fixture('ink-archive', 'archive_hero')
    f.migrate()
    const installed = readFileSync(join(f.dest, editor))
    mkdirSync(join(f.production, '04-touch/_attempt-1'), { recursive: true })
    writeFileSync(join(f.production, '04-touch/_attempt-1/base.aseprite'), installed)
    writeFileSync(join(f.production, editor), emptyAseprite())
    rmSync(join(f.dest, editor))
    const preview = f.preview()
    expect(preview).toMatchObject({ state: 'repair', approval: expect.any(String),
      files: [{ path: editor, detail: '마지막 설치본으로 복구' }] })
    expect(f.register(preview?.approval)).toEqual({ ok: true })
    expect(readFileSync(join(f.dest, editor))).toEqual(installed)
  })

  it.each(['maker', 'game', 'game-edited'])('adopts a v1 pose only with a matching installed hash selected by %s', owner => {
    const f = fixture('ink-archive', 'archive_hero')
    if (owner === 'maker') {
      const makerLayout = join(f.production, 'asset.json')
      writeJson(makerLayout, { version: 1, motions: { 기준그림: { frameWidth: 72, frameHeight: 64, frameCount: 1,
        keyPoses: { file: basis, columns: 1, frames: [1] } } } })
    } else {
      setPose(f.dest, basis, 'idle')
      if (owner === 'game-edited') changePixel(join(f.dest, basis))
    }
    const before = f.snapshot()
    f.migrate()
    if (owner === 'game') {
      expect(f.record()?.files[basis]).toMatchObject({ role: 'reference', origin: 'adopted', state: 'active',
        sha256: createHash('sha256').update(before[basis]).digest('hex') })
    } else {
      expect(f.record()?.files[basis]).toBeUndefined()
    }
    const { '.workbench-registration': marker, ...after } = f.snapshot()
    expect(marker).toBeDefined()
    expect(after).toEqual(before)
  })

  it('blocks v1 migration when a game-selected pose matches the v1 hash but cannot be decoded', () => {
    const f = fixture('ink-archive', 'archive_hero')
    const pose = '04-touch/idle-pose.png'
    const header = Buffer.from('89504e470d0a1a0a', 'hex')
    writeFileSync(join(f.production, pose), header)
    writeFileSync(join(f.dest, pose), header)
    const v1Path = join(f.production, 'registered.json')
    const v1 = JSON.parse(readFileSync(v1Path, 'utf8'))
    v1.files['idle-pose.png'] = createHash('sha256').update(header).digest('hex')
    writeJson(v1Path, v1)
    setPose(f.dest, pose, 'idle')
    const before = f.snapshot()
    const preview = f.preview()
    const result = f.register(preview?.approval)
    const reason = 'PNG를 읽을 수 없습니다: assets/characters/archive_hero/' + pose
    expect(preview).toMatchObject({ state: 'blocked', reason })
    expect(result).toMatchObject({ ok: false, message: reason })
    expect(f.record()).toBeUndefined()
    expect(f.snapshot()).toEqual(before)
  })

  it('adopts an older proven v1 basis without replacing it or its dependent motions', () => {
    const f = fixture('ink-archive', 'archive_hero')
    const before = f.snapshot()
    const statusPath = join(f.production, 'status.json')
    const status = JSON.parse(readFileSync(statusPath, 'utf8'))
    const step = status.steps['04-touch']
    mkdirSync(join(f.production, '04-touch/_attempt-1'), { recursive: true })
    writeFileSync(join(f.production, '04-touch/_attempt-1/base.png'), before[basis])
    changePixel(join(f.production, basis))
    step.attempt = 2
    step.startedAt = '2026-12-01T00:00:00.000Z'
    step.endedAt = '2026-12-01T01:00:00.000Z'
    writeJson(statusPath, status)
    f.migrate()
    const { '.workbench-registration': marker, ...after } = f.snapshot()
    expect(marker).toBeDefined()
    expect(after).toEqual(before)
    expect(f.record()?.files['기준그림.png']).toMatchObject({ origin: 'adopted',
      sha256: createHash('sha256').update(before['기준그림.png']).digest('hex') })
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/기준 그림.*attack, idle, walk/) })
  })

  it.each(['beforeWrite', 'before-publish'])('rechecks newly added motion sheets at %s', point => {
    const f = fixture('ink-archive', 'archive_hero')
    f.migrate()
    const layoutPath = join(f.dest, 'asset.json')
    const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
    layout.motions = { 기준그림: layout.motions['기준그림'] }
    writeJson(layoutPath, layout)
    for (const motion of ['attack', 'idle', 'walk']) rmSync(join(f.dest, motion + '.png'))
    const oldBasis = readFileSync(join(f.dest, '기준그림.png'))
    const oldRecord = f.record()
    changePixel(join(f.production, basis))
    expect(f.preview()?.state).toBe('update')
    const addMotion = () => writeFileSync(join(f.dest, 'roll.png'), oldBasis)
    const result = registerMake(f.game, 'archive_hero', point === 'beforeWrite' ? { beforeWrite: addMotion }
      : { checkpoint: reached => { if (reached === point) addMotion() } })
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('roll') })
    expect(f.record()).toEqual(oldRecord)
    if (point === 'before-publish') expect(restoreAssetRegistration(f.game, 'archive_hero')).toEqual({ ok: true })
    expect(readFileSync(join(f.dest, '기준그림.png'))).toEqual(oldBasis)
    expect(readFileSync(join(f.dest, 'roll.png'))).toEqual(oldBasis)
  })

  it('blocks pose repair when the game path belongs to an independent motion normal map', () => {
    const f = fixture('ink-archive', 'archive_hero')
    f.migrate()
    const path = 'walk_n.png'
    const pose = readFileSync(join(f.production, basis))
    writeFileSync(join(f.production, path), pose)
    setPose(f.dest, path, 'idle')
    const previous = f.record()!
    previous.files[path] = { role: 'reference', writer: 'make', source: path, origin: 'installed', state: 'active',
      sha256: createHash('sha256').update(pose).digest('hex') }
    writeJson(join(f.production, 'registered-v2.json'), previous)
    expect(existsSync(join(f.dest, 'walk.png'))).toBe(true)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: expect.stringMatching(/다른 동작의 PNG.*walk_n\.png/) })
    expect(f.register().ok).toBe(false)
    expect(existsSync(join(f.dest, path))).toBe(false)
  })

  it('keeps a game-edited editor or backs it up according to the approved choice', () => {
    const f = fixture('ink-archive', 'archive_hero')
    f.migrate()
    const gameEditor = emptyAseprite()
    gameEditor.writeUInt16LE(48, 8)
    writeFileSync(join(f.dest, editor), gameEditor)
    writeFileSync(join(f.production, editor), emptyAseprite())
    expect(f.preview()).toMatchObject({ state: 'update', choicePaths: [editor], keepApproval: expect.any(String) })
    expect(f.register(f.preview()?.keepApproval)).toEqual({ ok: true })
    expect(readFileSync(join(f.dest, editor))).toEqual(gameEditor)
    expect(f.preview()?.state).toBe('current')
    const nextEditor = emptyAseprite()
    nextEditor.writeUInt16LE(64, 8)
    writeFileSync(join(f.production, editor), nextEditor)
    const review = f.preview()?.fileChoices
    expect(review?.files).toEqual([{ path: editor, keep: true, replace: true }])
    const result = f.register(JSON.stringify({ token: review?.token, files: { [editor]: 'replace' } }))
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, backups: [{ path: editor }] })
    expect(readFileSync(join(f.dest, editor))).toEqual(nextEditor)
    const backup = result.ok && result.backups?.[0]?.backup
    expect(backup && readFileSync(join(f.game, backup))).toEqual(gameEditor)
  })
})

const rigFile = '06-parts/rig.json'
const arm = 'arm_near_lo'
const armLayer = `06-parts/layers/${arm}.png`
const armPart = `06-parts/parts/${arm}.json`
const nestedPose = 'references/run/front.png'
const writeJson = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value))
const wick = () => fixture('ember-miner', 'wick_hero')
const readRig = (folder: string) => JSON.parse(readFileSync(join(folder, rigFile), 'utf8')) as {
  slots: { name: string; bone: string; part: string | null }[]
}
function setPose(dest: string, file: string, motion = 'run') {
  const path = join(dest, 'asset.json')
  const layout = JSON.parse(readFileSync(path, 'utf8'))
  layout.motions[motion].keyPoses = { file, columns: 1, frames: [1] }
  writeJson(path, layout)
}
function startMotionRequest(game: string, motion: string) {
  return createAnimation(game, 'wick_hero', { motion, sourceMotion: '기준그림', sourceFrame: 0, frameCount: 4,
    durationMs: 100, loop: true, route: 'sheet', direction: '오른쪽', brief: '제자리 걷기' })
}
function motionRequest(game: string, motion: string) {
  const result = startMotionRequest(game, motion)
  expect(result).toMatchObject({ ok: true, id: expect.any(String) })
  if (!result.ok) throw new Error(result.message)
  const key = createHash('sha256').update('wick_hero').digest('hex').slice(0, 16)
  return join(game, 'art/make/.animations', key, result.id, 'rig')
}

describe.skipIf(skipUnlessRegistrationGames('ember-miner'))('wick_hero character registration', () => {
  it('writes the resting rig hand and preserves a hand marked in the game on re-registration', () => {
    const f = wick()
    f.migrate()
    const specPath = join(f.production, 'spec.json')
    const manifestPath = join(f.dest, 'asset.json')
    const layout = () => JSON.parse(readFileSync(manifestPath, 'utf8'))
    writeJson(specPath, { ...JSON.parse(readFileSync(specPath, 'utf8')), weapon: 'item' })
    expect(f.preview()).toMatchObject({ state: 'update', files: expect.arrayContaining([expect.objectContaining({ path: 'asset.json' })]) })
    expect(f.register(f.preview()?.approval)).toMatchObject({ ok: true })
    expect(layout()).toMatchObject({ swapWeapon: true, motions: { '기준그림': {
      hand: { version: 1, source: 'rig', frames: [{ at: [42, 44], pose: 'held', layer: 'front' }] },
    } } })

    const marked = { version: 1, source: 'marked', frames: [{ at: [40, 44], pose: 'held', layer: 'front' }] }
    const manifest = layout()
    manifest.motions['기준그림'].hand = marked
    writeJson(manifestPath, manifest)
    const rigPath = join(f.production, rigFile)
    const rig = JSON.parse(readFileSync(rigPath, 'utf8'))
    rig.ik.arm_near.end = [43, 44]
    writeJson(rigPath, rig)
    expect(f.register(f.preview()?.approval)).toMatchObject({ ok: true })
    expect(layout().motions['기준그림'].hand).toEqual(marked)
  })

  it('migrates in place, republishes changed parts, and preserves nested motion poses and effects', () => {
    const f = wick()
    mkdirSync(join(f.dest, 'references/run'), { recursive: true })
    writeFileSync(join(f.dest, nestedPose), readFileSync(join(f.dest, armLayer)))
    setPose(f.dest, nestedPose)
    const before = f.snapshot()
    f.migrate()
    const { '.workbench-registration': marker, ...legacy } = f.snapshot()
    expect(marker).toBeDefined()
    expect(legacy).toEqual(before)
    expect(f.record()?.files[nestedPose]).toBeUndefined()
    expect(f.preview()?.state).toBe('current')
    const part = JSON.parse(readFileSync(join(f.production, armPart), 'utf8'))
    part.at[0] += 1
    writeJson(join(f.production, armPart), part)
    changePixel(join(f.production, armLayer))
    expect(f.preview()?.state).toBe('update')
    expect(f.register()).toEqual({ ok: true,
      notice: '이미 만든 동작 attack, idle, run에는 바뀐 부위가 반영되지 않습니다. 반영하려면 그 동작을 다시 만드세요.' })
    expect(f.snapshot()).toEqual({ ...before, '.workbench-registration': marker,
      [armPart]: readFileSync(join(f.production, armPart)), [armLayer]: readFileSync(join(f.production, armLayer)) })
    expect(readFileSync(join(motionRequest(f.game, 'roll'), 'parts', arm + '.json'))).toEqual(readFileSync(join(f.dest, armPart)))
  }, 20_000)

  it('leaves a kept touch editor in the game when parts replace the touch output', () => {
    const f = wick()
    f.migrate()
    const path = '04-touch/base.aseprite'
    const makerEditor = emptyAseprite()
    const gameEditor = Buffer.from(makerEditor)
    gameEditor.writeUInt16LE(48, 8)
    const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
    const previous = f.record()!
    previous.files[path] = { role: 'editor', writer: 'make', source: path, origin: 'installed', state: 'active',
      sha256: hash(makerEditor) }
    previous.retainedFileHashes = { [path]: { maker: hash(makerEditor), game: hash(gameEditor) } }
    const recordPath = join(f.production, 'registered-v2.json')
    writeJson(recordPath, previous)
    mkdirSync(join(f.dest, '04-touch'), { recursive: true })
    writeFileSync(join(f.dest, path), gameEditor)
    const inode = statSync(join(f.dest, path)).ino
    const preview = f.preview()
    expect(preview).toMatchObject({ state: 'update', files: expect.arrayContaining([
      { path, detail: '게임 파일 보존 · 등록 관리 종료' }
    ]) })
    expect(preview?.fileChoices).toBeUndefined()
    expect(f.register()).toMatchObject({ ok: true })
    expect(f.record()?.files[path]).toBeUndefined()
    expect(f.record()?.retainedFileHashes?.[path]).toBeUndefined()
    expect(readFileSync(join(f.dest, path))).toEqual(gameEditor)
    expect(statSync(join(f.dest, path)).ino).toBe(inode)
    expect(f.preview()?.state).toBe('current')
  })

  it('keeps the arm used by an old pose and reactivates it only at the recorded hash', () => {
    const f = wick()
    setPose(f.dest, armLayer)
    f.migrate()
    const armPng = readFileSync(join(f.dest, armLayer))
    const armJson = readFileSync(join(f.dest, armPart))
    const fullRig = readRig(f.production)
    const withoutArm = { ...fullRig, slots: fullRig.slots.map(slot => slot.part === arm ? { ...slot, part: null } : slot) }
    writeJson(join(f.production, rigFile), withoutArm)
    rmSync(join(f.production, armLayer))
    rmSync(join(f.production, armPart))
    expect(f.register()).toEqual({ ok: true })
    expect(f.record()?.files[armLayer]).toMatchObject({ state: 'referenced' })
    expect(readFileSync(join(f.dest, armLayer))).toEqual(armPng)
    expect(readFileSync(join(f.dest, armPart))).toEqual(armJson)

    writeFileSync(join(f.dest, '06-parts/parts/patches.json'), '{"work":true}')
    const request = motionRequest(f.game, 'roll')
    expect(existsSync(join(request, 'parts', arm + '.json'))).toBe(false)
    expect(existsSync(join(request, 'parts/patches.json'))).toBe(false)
    expect(JSON.parse(readFileSync(join(request, 'rig.json'), 'utf8')).slots).toEqual(withoutArm.slots)
    writeJson(join(f.production, rigFile), fullRig)
    writeFileSync(join(f.production, armPart), armJson)
    writeFileSync(join(f.production, armLayer), armPng)
    changePixel(join(f.production, armLayer))
    writeFileSync(join(f.dest, armLayer), readFileSync(join(f.production, armLayer)))
    const blocked = f.snapshot()
    expect(f.register()).toMatchObject({ ok: false, message: expect.stringContaining(armLayer) })
    expect(f.snapshot()).toEqual(blocked)
    writeFileSync(join(f.dest, armLayer), armPng)
    writeFileSync(join(f.production, armLayer), armPng)
    expect(f.register()).toEqual({ ok: true })
    expect(f.record()?.files[armLayer]).toMatchObject({ state: 'active' })
    expect(f.record()?.files[armPart]).toMatchObject({ state: 'active' })
    rmSync(join(f.dest, armLayer))
    const repair = f.preview()
    expect(repair).toMatchObject({ state: 'repair', approval: expect.any(String),
      files: [{ path: armLayer, detail: '마지막 설치본으로 복구' }] })
    expect(f.register(repair?.approval)).toEqual({ ok: true })
    expect(readFileSync(join(f.dest, armLayer))).toEqual(armPng)
  }, 20_000)

  it.each(['unchanged', 'keep', 'replace'])('reactivates a redrawn arm unused by poses when the game file choice is %s', choice => {
    const f = wick()
    f.migrate()
    const layoutPath = join(f.dest, 'asset.json')
    const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
    layout.motions = { 기준그림: layout.motions['기준그림'] }
    writeJson(layoutPath, layout)
    for (const motion of ['attack', 'idle', 'run']) rmSync(join(f.dest, motion + '.png'))

    const rig = readRig(f.production)
    const originalPart = readFileSync(join(f.production, armPart))
    const originalLayer = readFileSync(join(f.production, armLayer))
    writeJson(join(f.production, rigFile), { ...rig, slots: rig.slots.map(slot => slot.part === arm ? { ...slot, part: null } : slot) })
    rmSync(join(f.production, armPart))
    rmSync(join(f.production, armLayer))
    expect(f.preview()?.files).toContainEqual({ path: armLayer, detail: '현재 리그에서 빠진 부위 보존' })
    expect(f.register()).toEqual({ ok: true })
    expect(f.record()?.files[armLayer]?.state).toBe('referenced')

    writeJson(join(f.production, rigFile), rig)
    writeFileSync(join(f.production, armPart), originalPart)
    writeFileSync(join(f.production, armLayer), originalLayer)
    changePixel(join(f.production, armLayer))
    changePixel(join(f.production, '06-parts/recompose.png'))
    const nextLayer = readFileSync(join(f.production, armLayer))
    if (choice !== 'unchanged') {
      const part = JSON.parse(originalPart.toString('utf8'))
      part.at[0] += 1
      writeJson(join(f.dest, armPart), part)
      const png = PNG.sync.read(originalLayer)
      png.data[0] ^= 32
      writeFileSync(join(f.dest, armLayer), PNG.sync.write(png))
    }
    const before = f.snapshot()
    const preview = f.preview()
    expect(preview?.state).toBe('update')
    if (choice === 'unchanged') {
      expect(preview?.files).toContainEqual({ path: armLayer, detail: '교체' })
      expect(preview?.approval).toBeUndefined()
      expect(f.register()).toEqual({ ok: true })
    } else {
      expect(preview).toMatchObject({ choicePaths: expect.arrayContaining([armPart, armLayer]),
        approval: expect.any(String), keepApproval: expect.any(String) })
      expect(f.todo()?.item).toMatchObject({ group: 'review', task: '게임 파일 처리를 고르세요' })
      expect(f.register()).toMatchObject({ ok: false })
      expect(f.snapshot()).toEqual(before)
      expect(f.record()?.files[armLayer]?.state).toBe('referenced')
      expect(f.register(choice === 'keep' ? preview?.keepApproval : preview?.approval)).toMatchObject({ ok: true })
    }
    expect(readFileSync(join(f.dest, armLayer))).toEqual(choice === 'keep' ? before[armLayer] : nextLayer)
    expect(readFileSync(join(f.dest, armPart))).toEqual(choice === 'keep' ? before[armPart] : originalPart)
    expect(f.record()?.files[armLayer]?.state).toBe('active')
    expect(f.record()?.files[armPart]?.state).toBe('active')
    expect(f.preview()?.state).toBe('current')
    if (choice === 'replace') for (const path of [armLayer, armPart]) {
      const backup = f.preview()?.backups?.find(file => file.path === path)
      expect(backup && readFileSync(join(f.game, backup.backup))).toEqual(before[path])
    }
  }, 20_000)

  it('adopts identical game and maker bytes for a returning part', () => {
    const f = wick()
    f.migrate()
    const rig = readRig(f.production)
    const makerLayer = join(f.production, armLayer)
    const gameLayer = join(f.dest, armLayer)
    writeJson(join(f.production, rigFile), { ...rig, slots: rig.slots.map(slot => slot.part === arm ? { ...slot, part: null } : slot) })
    expect(f.register()).toEqual({ ok: true })
    expect(f.record()?.files[armLayer]?.state).toBe('referenced')

    changePixel(makerLayer)
    const matching = readFileSync(makerLayer)
    writeFileSync(gameLayer, matching)
    const inode = statSync(gameLayer).ino
    writeJson(join(f.production, rigFile), rig)
    const preview = f.preview()
    expect(preview?.fileChoices?.files).toEqual([{ path: armLayer, keep: true, replace: true }])
    expect(f.register(JSON.stringify({ token: preview?.fileChoices?.token, files: { [armLayer]: 'replace' } }))).toEqual({ ok: true })

    changePixel(makerLayer)
    expect(f.preview()?.state).toBe('update')
    expect(f.record()?.files[armLayer]).toMatchObject({ state: 'active', sha256: createHash('sha256').update(matching).digest('hex') })
    expect(f.record()?.retainedMakerHashes?.[armLayer]).toBeUndefined()
    expect(preview?.choicePaths).toBeUndefined()
    expect(statSync(gameLayer).ino).toBe(inode)
    expect(readFileSync(gameLayer)).toEqual(matching)
    expect(f.preview()?.files).toContainEqual({ path: armLayer, detail: '교체' })
    expect(f.register()).toMatchObject({ ok: true })
    expect(readFileSync(gameLayer)).toEqual(readFileSync(makerLayer))
  }, 20_000)

  it('requires approval to fill an empty basis pose path with a different layer', () => {
    const f = wick()
    setPose(f.dest, armLayer, '기준그림')
    f.migrate()
    const rig = readRig(f.production)
    writeJson(join(f.production, rigFile), { ...rig, slots: rig.slots.map(slot => slot.part === arm ? { ...slot, part: null } : slot) })
    expect(f.register()).toEqual({ ok: true })
    expect(f.record()?.files[armLayer]?.state).toBe('referenced')
    rmSync(join(f.dest, armLayer))
    writeJson(join(f.production, rigFile), rig)
    changePixel(join(f.production, armLayer))

    const preview = f.preview()
    expect(preview).toMatchObject({ state: 'update', approval: expect.any(String),
      files: expect.arrayContaining([{ path: armLayer, detail: expect.stringContaining('교체') }]) })
    const before = f.snapshot()
    expect(f.register()).toMatchObject({ ok: false })
    expect(f.snapshot()).toEqual(before)
    expect(f.register(preview?.approval)).toMatchObject({ ok: true })
    expect(readFileSync(join(f.dest, armLayer))).toEqual(readFileSync(join(f.production, armLayer)))
  }, 20_000)

  it.each([false, true])('repairs a motion pose layer from the installed hash with slot restored = %s', restoreSlot => {
    const f = wick()
    setPose(f.dest, armLayer)
    f.migrate()
    const installed = readFileSync(join(f.dest, armLayer))
    const rig = readRig(f.production)
    writeJson(join(f.production, rigFile), { ...rig, slots: rig.slots.map(slot => slot.part === arm ? { ...slot, part: null } : slot) })
    expect(f.register()).toEqual({ ok: true })
    const record = f.record()
    rmSync(join(f.dest, armLayer))
    if (restoreSlot) writeJson(join(f.production, rigFile), rig)

    const preview = f.preview()
    expect(preview).toMatchObject({ state: 'repair', approval: expect.any(String),
      files: [{ path: armLayer, detail: '마지막 설치본으로 복구' }] })
    expect(f.register(preview?.approval)).toEqual({ ok: true })
    expect(readFileSync(join(f.dest, armLayer))).toEqual(installed)
    expect(f.record()?.files).toEqual(record?.files)
    if (restoreSlot) {
      expect(f.register()).toEqual({ ok: true })
      expect(f.record()?.files[armLayer]?.state).toBe('active')
    }
  }, 20_000)

  it('publishes another part while warning about an unrecoverable pose from a removed slot', () => {
    const f = wick()
    setPose(f.dest, armLayer)
    f.migrate()
    const rig = readRig(f.production)
    writeJson(join(f.production, rigFile), { ...rig, slots: rig.slots.map(slot => slot.part === arm ? { ...slot, part: null } : slot) })
    rmSync(join(f.production, armPart))
    rmSync(join(f.production, armLayer))
    expect(f.register()).toEqual({ ok: true })
    const previous = f.record()
    expect(previous?.files[armLayer]?.state).toBe('referenced')
    rmSync(join(f.dest, armLayer))

    const torso = '06-parts/parts/torso.json'
    const part = JSON.parse(readFileSync(join(f.production, torso), 'utf8'))
    part.at[0] += 1
    writeJson(join(f.production, torso), part)
    const warning = { path: armLayer, detail: '기존 선택 자세 누락' }
    expect(f.preview()).toMatchObject({ state: 'update', files: expect.arrayContaining([warning, { path: torso, detail: '교체' }]) })
    expect(f.register()).toEqual({ ok: true })
    expect(readFileSync(join(f.dest, torso))).toEqual(readFileSync(join(f.production, torso)))
    expect(existsSync(join(f.dest, armLayer))).toBe(false)
    expect(f.record()?.files[armLayer]).toEqual(previous?.files[armLayer])
    expect(f.preview()).toMatchObject({ state: 'current', files: expect.arrayContaining([warning]) })
  }, 20_000)

  it('offers the archived pose layer before replacing it with a redrawn layer', () => {
    const f = wick()
    setPose(f.dest, armLayer)
    f.migrate()
    const installed = readFileSync(join(f.dest, armLayer))
    const previous = f.record()
    const archive = join(f.production, '06-parts/_attempt-1/layers')
    mkdirSync(archive, { recursive: true })
    writeFileSync(join(archive, arm + '.png'), installed)
    changePixel(join(f.production, armLayer))
    rmSync(join(f.dest, armLayer))

    const preview = f.preview()
    expect(preview).toMatchObject({ state: 'repair', approval: expect.any(String),
      files: [{ path: armLayer, detail: '마지막 설치본으로 복구' }] })
    expect(preview?.replacesReferencedPose).toBeUndefined()
    expect(f.register(preview?.approval)).toEqual({ ok: true })
    expect(readFileSync(join(f.dest, armLayer))).toEqual(installed)
    expect(f.record()?.files).toEqual(previous?.files)
  }, 20_000)

  it('waits for registration recovery before copying a new animation rig', () => {
    const f = wick()
    f.migrate()
    const rig = readRig(f.production)
    writeJson(join(f.production, rigFile), { ...rig, slots: rig.slots.map(slot => slot.part === arm ? { ...slot, part: null } : slot) })
    expect(registerMake(f.game, 'wick_hero', { checkpoint: point => {
      if (point === 'after-originals') throw new Error('interrupted')
    } })).toMatchObject({ ok: false, message: 'interrupted' })
    expect(existsSync(join(f.dest, rigFile))).toBe(false)
    expect(startMotionRequest(f.game, 'roll')).toMatchObject({ ok: false, message: expect.stringContaining('복구') })
    expect(existsSync(join(f.game, 'art/make/.animations'))).toBe(false)
    expect(restoreAssetRegistration(f.game, 'wick_hero')).toEqual({ ok: true })
    const request = motionRequest(f.game, 'roll')
    expect(readFileSync(join(request, 'rig.json'))).toEqual(readFileSync(join(f.dest, rigFile)))
    expect(readFileSync(join(request, 'parts', arm + '.json'))).toEqual(readFileSync(join(f.dest, armPart)))
  }, 20_000)

  it('publishes an actual patches part and reports an already missing pose without blocking it', () => {
    const f = wick()
    setPose(f.dest, nestedPose)
    f.migrate()
    function warnMissingPose() {
      expect(f.preview()?.files).toContainEqual({ path: nestedPose, detail: '기존 선택 자세 누락' })
    }
    warnMissingPose()
    const patches = '06-parts/parts/patches.json'
    const otherRig = readRig(f.production)
    otherRig.slots.push({ name: 'patches', part: 'patches', bone: arm })
    writeJson(join(f.production, rigFile), otherRig)
    writeFileSync(join(f.production, patches), '{}')
    writeFileSync(join(f.production, '06-parts/layers/patches.png'), readFileSync(join(f.production, armLayer)))
    expect(f.register()).toMatchObject({ ok: false, message: expect.stringContaining(patches) })
    expect(existsSync(join(f.dest, patches))).toBe(false)
    const part = readFileSync(join(f.production, armPart))
    writeFileSync(join(f.production, patches), part)
    warnMissingPose()
    expect(f.register()).toMatchObject({ ok: true })
    expect(readFileSync(join(motionRequest(f.game, 'roll'), 'parts/patches.json'))).toEqual(part)
    expect(existsSync(join(f.dest, nestedPose))).toBe(false)
    warnMissingPose()
  }, 20_000)
})


describe.skipIf(skipUnlessRegistrationGames('ember-miner'))('restoring and copying revised characters', () => {
  const stage = '06-parts'
  const basis = stage + '/recompose.png'
  const editor = stage + '/wick_hero.aseprite'
  const inputsFile = '_attempt-character-inputs.json'
  function revisedWick(beforeMigration?: (f: ReturnType<typeof wick>) => void) {
    const f = wick()
    beforeMigration?.(f)
    f.migrate()
    const folder = join(f.production, stage)
    const statusPath = join(f.production, 'status.json')
    const status: StatusFile = JSON.parse(readFileSync(statusPath, 'utf8'))
    const latest = status.steps[stage]
    function archive() {
      const attempt = join(folder, '_attempt-' + latest.attempt++)
      mkdirSync(attempt)
      for (const name of readdirSync(folder).filter(name => !name.startsWith('_attempt-'))) {
        cpSync(join(folder, name), join(attempt, name), { recursive: true })
      }
      writeJson(join(attempt, inputsFile), { version: 1, inputs: latest.inputs })
      writeJson(statusPath, status)
      return attempt
    }
    const original = archive()
    function review() {
      const view = getMake(createMakeStore(f.game), 'wick_hero', new Date().toISOString())!
      return characterRegistrationReview(f.game, view)?.basis
    }
    return { ...f, folder, status, statusPath, latest, original, archive, review,
      restore: (checkpoint?: Parameters<typeof restoreCharacterBasis>[2]) =>
        restoreCharacterBasis(f.game, 'wick_hero', checkpoint),
      copy: (name: string, checkpoint?: Parameters<typeof copyCharacterForRegistration>[3]) =>
        copyCharacterForRegistration(f.game, 'wick_hero', name, checkpoint) }
  }

  it.each(['.workbench/character-edits', '.workbench', 'art/make/installed'])('refuses registration with overlapping folders (%s)', root => {
    const f = wick()
    rmSync(f.dest, { recursive: true })
    rmSync(join(f.production, 'registered.json'))
    writeJson(join(f.game, '.workbench/settings.json'), { characterDir: root })
    const message = expect.stringMatching(/등록 폴더.*작업 폴더.*겹칩니다/)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: message })
    expect(f.register()).toMatchObject({ ok: false, message })
    expect(existsSync(join(f.game, root, 'wick_hero'))).toBe(false)
  })

  it('refuses a registration root aliased to the character work folder', () => {
    const f = wick()
    mkdirSync(join(f.game, '.workbench/character-edits'))
    symlinkSync(join(f.game, '.workbench/character-edits'), join(f.game, 'installed'))
    writeJson(join(f.game, '.workbench/settings.json'), { characterDir: 'installed' })
    const message = expect.stringMatching(/등록 폴더.*작업 폴더.*겹칩니다/)
    expect(f.preview()).toMatchObject({ state: 'blocked', reason: message })
    expect(f.register()).toMatchObject({ ok: false, message })
  })

  it.each([true, false])('leaves other folders intact when starting recovery (overlap: %s)', overlap => {
    const f = wick()
    const root = '.workbench/character-edits'
    if (overlap) writeJson(join(f.game, '.workbench/settings.json'), { characterDir: root })
    mkdirSync(join(f.game, root))
    const unowned = join(f.game, root, 'wick_hero')
    renameSync(f.dest, unowned)
    const original = readFileSync(join(unowned, 'asset.json'))
    recoverCharacterEdits([{ path: f.game }])
    expect(readFileSync(join(unowned, 'asset.json'))).toEqual(original)
  })

  it('refuses an otherwise matching attempt without its registered key pose', () => {
    const pose = `${stage}/poses/run.png`
    const f = revisedWick(f => {
      const bytes = readFileSync(join(f.dest, armLayer))
      for (const folder of [f.dest, f.production]) {
        mkdirSync(join(folder, stage, 'poses'), { recursive: true })
        writeFileSync(join(folder, pose), bytes)
      }
      setPose(f.dest, pose)
      const path = join(f.production, 'registered.json')
      const v1 = JSON.parse(readFileSync(path, 'utf8'))
      v1.files[pose.slice(stage.length + 1)] = createHash('sha256').update(bytes).digest('hex')
      writeJson(path, v1)
    })
    expect(f.record()?.files[pose]).toMatchObject({ role: 'reference', state: 'active', source: pose })
    const reference = join(f.original, 'poses/run.png')
    const bytes = readFileSync(reference)
    rmSync(reference)
    changePixel(join(f.production, basis))
    expect(f.review()).toMatchObject({ canRestore: false, restoreProblem: expect.stringContaining(pose) })
    expect(f.restore()).toMatchObject({ ok: false })
    writeFileSync(reference, bytes)
    expect(f.restore()).toMatchObject({ ok: true })
    expect(readFileSync(join(f.production, pose))).toEqual(bytes)
  }, 20_000)

  it.each([false, true])('checks the touch editor export before restoring parts (interrupted: %s)', interrupted => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const revised = readFileSync(join(f.production, basis))
    const touch = join(f.production, '04-touch/base.aseprite')
    const touchRecord = join(f.production, '04-touch/touch.json')
    const exported = readFileSync(touch)
    writeJson(touchRecord, { aseprite: createHash('sha256').update(exported).digest('hex') })
    if (interrupted) {
      expect(f.restore(point => { if (point === 'after-publish') throw new Error('interrupted') }))
        .toMatchObject({ ok: false, problems: [{ message: 'interrupted' }] })
    }
    writeFileSync(touch, emptyAseprite())
    if (interrupted) recoverCharacterEdits([{ path: f.game }])
    expect(f.review()).toMatchObject({ canRestore: false, restoreProblem: expect.stringContaining('04-touch/base.aseprite') })
    expect(f.restore()).toMatchObject({ ok: false })
    expect(readFileSync(join(f.production, basis))).toEqual(revised)
    writeFileSync(touch, exported)
    expect(f.restore()).toMatchObject({ ok: true })
  }, 20_000)

  it('skips a newer matching composite with uninstalled parts or editor and explains either mismatch', () => {
    const f = revisedWick()
    changePixel(join(f.production, armLayer))
    writeFileSync(join(f.production, editor), emptyAseprite())
    const unregistered = f.archive()
    changePixel(join(f.production, basis))
    const previous = f.snapshot()
    const record = f.record()
    // No complete match remains while this older attempt is set aside.
    const saved = join(f.production, 'saved-attempt')
    renameSync(f.original, saved)
    const mismatch = expect.stringContaining(armLayer)
    expect(f.review()).toMatchObject({ canRestore: false, restoreProblem: mismatch })
    expect(f.restore()).toMatchObject({ ok: false, problems: [{ message: mismatch }] })
    cpSync(join(saved, 'layers', arm + '.png'), join(unregistered, 'layers', arm + '.png'))
    expect(f.review()).toMatchObject({ canRestore: false, restoreProblem: expect.stringContaining(editor) })
    renameSync(saved, f.original)

    expect(f.review()).toMatchObject({ canRestore: true })
    expect(f.restore()).toMatchObject({ ok: true })
    for (const path of [armLayer, editor]) expect(readFileSync(join(f.production, path))).toEqual(readFileSync(join(f.dest, path)))
    expect(f.snapshot()).toEqual(previous)
    expect(f.record()).toEqual(record)
  }, 20_000)

  it('keeps current hand edits when the archived input picture and joints differ and restores the original input hashes when they match', () => {
    const f = revisedWick()
    const base = join(f.production, '04-touch/base.png')
    const fit = join(f.production, '05-joints/fit.json')
    const oldBase = readFileSync(base)
    const oldFit = readFileSync(fit)
    const registeredInputs = { ...f.latest.inputs }
    changePixel(base)
    writeFileSync(fit, oldFit.toString() + '\n')
    f.latest.inputs = { ...f.latest.inputs,
      '04-touch/base.png': createHash('sha256').update(readFileSync(base)).digest('hex'),
      '05-joints/fit.json': createHash('sha256').update(readFileSync(fit)).digest('hex') }
    writeJson(f.statusPath, f.status)
    changePixel(join(f.production, basis))
    const current = readFileSync(join(f.production, basis))
    const status = readFileSync(f.statusPath)
    expect(f.review()).toMatchObject({ canRestore: false, restoreProblem: expect.stringMatching(/04-touch\/base.png.*05-joints\/fit.json/) })
    expect(f.restore()).toMatchObject({ ok: false })
    expect(readFileSync(join(f.production, basis))).toEqual(current)
    expect(readFileSync(f.statusPath)).toEqual(status)

    writeFileSync(base, oldBase)
    writeFileSync(fit, oldFit)
    expect(f.restore()).toMatchObject({ ok: true })
    expect(JSON.parse(readFileSync(f.statusPath, 'utf8')).steps[stage]).toMatchObject({ state: 'done', inputs: registeredInputs })
    expect(JSON.parse(readFileSync(join(f.folder, '_attempt-2', inputsFile), 'utf8')).inputs).toEqual(f.latest.inputs)
  }, 20_000)

  it.each(['after-originals', 'after-publish'] as const)('recovers a restore interrupted at %s', point => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const changed = readFileSync(join(f.production, basis))
    expect(f.restore(reached => { if (reached === point) throw new Error('interrupted') }))
      .toMatchObject({ ok: false, problems: [{ message: 'interrupted' }] })
    expect(readFileSync(f.statusPath, 'utf8')).toContain('"attempt":2')
    expect(existsSync(f.folder)).toBe(point === 'after-publish')

    recoverCharacterEdits([{ path: f.game }])
    recoverCharacterEdits([{ path: f.game }])
    expect(readFileSync(join(f.production, basis))).toEqual(readFileSync(join(f.dest, '기준그림.png')))
    expect(readFileSync(join(f.folder, '_attempt-2/recompose.png'))).toEqual(changed)
    expect(existsSync(join(f.original, 'rig.json'))).toBe(true)
    expect(JSON.parse(readFileSync(f.statusPath, 'utf8')).steps[stage]).toMatchObject({ state: 'done', attempt: 3 })
    expect(f.preview()?.state).toBe('current')
  }, 20_000)

  it('rolls back a published restore on reopen if a joint input changed before the status was saved', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const changed = readFileSync(join(f.production, basis))
    const status = readFileSync(f.statusPath)
    expect(f.restore(point => {
      if (point === 'after-publish') throw new Error('interrupted')
    })).toMatchObject({ ok: false, problems: [{ message: 'interrupted' }] })
    const fit = join(f.production, '05-joints/fit.json')
    writeFileSync(fit, readFileSync(fit, 'utf8') + '\n')
    const lateSave = emptyAseprite()
    writeFileSync(join(f.production, editor), lateSave)

    recoverCharacterEdits([{ path: f.game }])
    expect(readFileSync(join(f.production, basis))).toEqual(changed)
    expect(readFileSync(f.statusPath)).toEqual(status)
    const recovered = readdirSync(f.production, { recursive: true, encoding: 'utf8' }).filter(path => path.startsWith('_recovered-character-edits/'))
      .find(path => path.endsWith('/wick_hero.aseprite'))!
    expect(recovered).toBeDefined()
    expect(readFileSync(join(f.production, recovered))).toEqual(lateSave)
    expect(existsSync(join(f.folder, '_attempt-2'))).toBe(false)
    expect(existsSync(join(f.game, '.workbench/character-edits/wick_hero'))).toBe(false)
    const redo = spawnSync('python3', ['-c', `import status, sys
from decisions import archive
d = sys.argv[1]
archive(d, '06-parts', status.read_status(d)['steps']['06-parts'], {})`, f.production],
    { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(import.meta.dirname, '../../../tools/make'), encoding: 'utf8' })
    expect(redo.status, redo.stderr).toBe(0)
    expect(readFileSync(join(f.production, recovered))).toEqual(lateSave)
    expect(existsSync(join(f.folder, '_attempt-2/wick_hero.aseprite'))).toBe(true)
  }, 20_000)

  it('cancels a restore when the published editor alone changes and shows where it was saved', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const changed = readFileSync(join(f.production, basis))
    const record = f.record()
    const status = readFileSync(f.statusPath)
    expect(f.restore(point => { if (point === 'after-publish') throw new Error('interrupted') }))
      .toMatchObject({ ok: false, problems: [{ message: 'interrupted' }] })
    const lateSave = emptyAseprite()
    writeFileSync(join(f.production, editor), lateSave)
    recoverCharacterEdits([{ path: f.game }])
    expect(readFileSync(f.statusPath)).toEqual(status)
    expect(readFileSync(join(f.production, basis))).toEqual(changed)
    expect(f.record()).toEqual(record)
    const view = getMake(createMakeStore(f.game), 'wick_hero', new Date().toISOString())!
    const notice = characterRegistrationReview(f.game, view)
    expect(notice).toMatchObject({ recoveryNotice: expect.stringMatching(/wick_hero\.aseprite.*_recovered-character-edits\//) })
    const recovered = readdirSync(f.production, { recursive: true, encoding: 'utf8' }).filter(path => path.startsWith('_recovered-character-edits/'))
      .find(path => path.endsWith('/wick_hero.aseprite'))!
    expect(readFileSync(join(f.production, recovered))).toEqual(lateSave)
  }, 20_000)

  it('finishes archiving after a heartbeat rewrites the already published status', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const changed = readFileSync(join(f.production, basis))
    expect(f.restore(point => { if (point === 'after-status') throw new Error('interrupted') }))
      .toMatchObject({ ok: false, problems: [{ message: 'interrupted' }] })
    expect(JSON.parse(readFileSync(f.statusPath, 'utf8')).steps[stage]).toMatchObject({ state: 'done', attempt: 3 })
    const heartbeat = spawnSync('python3', ['-c', 'import status, sys; status.heartbeat(sys.argv[1], now="2070-01-01T00:00:00Z")', f.production],
      { timeout: 30_000, killSignal: 'SIGKILL', cwd: join(import.meta.dirname, '../../../tools/make'), encoding: 'utf8' })
    expect(heartbeat.status, heartbeat.stderr).toBe(0)
    const liveStatus = readFileSync(f.statusPath)
    recoverCharacterEdits([{ path: f.game }])
    expect(readFileSync(f.statusPath)).toEqual(liveStatus)
    expect(readFileSync(join(f.folder, '_attempt-2/recompose.png'))).toEqual(changed)
    expect(existsSync(join(f.game, '.workbench/character-edits/wick_hero'))).toBe(false)
  }, 20_000)

  it('archives an Aseprite save made after staging and before moving the previous step', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const lateSave = emptyAseprite()
    expect(f.restore(point => {
      if (point === 'before-originals') writeFileSync(join(f.production, editor), lateSave)
    })).toMatchObject({ ok: true })
    expect(readFileSync(join(f.folder, '_attempt-2/wick_hero.aseprite'))).toEqual(lateSave)
    expect(readFileSync(join(f.production, editor))).toEqual(readFileSync(join(f.dest, editor)))
  }, 20_000)

  it('copies the new name into the skeleton and active and archived rigs that drive editor export', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const name = 'wick_copy'
    const dest = join(f.game, 'art/make', name)
    expect(f.copy(name)).toEqual({ ok: true })
    const read = (path: string) => JSON.parse(readFileSync(join(dest, path), 'utf8'))
    for (const path of ['skeleton.json', rigFile, stage + '/_attempt-1/rig.json']) {
      expect(read(path).char).toBe(name)
    }
    const newSkeleton = createHash('sha256').update(readFileSync(join(dest, 'skeleton.json'))).digest('hex')
    const progress = read('status.json') as StatusFile
    expect(progress.steps['05-joints'].inputs?.['skeleton.json']).toBe(newSkeleton)
    expect(progress.steps[stage].inputs?.['skeleton.json']).toBe(newSkeleton)
    expect(read(stage + '/_attempt-1/' + inputsFile).inputs['skeleton.json']).toBe(newSkeleton)
    for (const folder of [stage, stage + '/_attempt-1']) {
      expect(existsSync(join(dest, folder, name + '.aseprite'))).toBe(true)
      expect(existsSync(join(dest, folder, 'wick_hero.aseprite'))).toBe(false)
    }
    expect(getMake(createMakeStore(f.game), name, new Date().toISOString())?.stale).toBeFalsy()
    rmSync(join(dest, stage, name + '.aseprite'))
    const recut = spawnSync('python3', [join(import.meta.dirname, '../../../tools/make/split.py'), dest, '--recut'],
      { encoding: 'utf8', timeout: 25_000 })
    expect(existsSync(join(dest, stage, name + '.aseprite')), recut.error?.message || recut.stderr || recut.stdout).toBe(true)
    expect(existsSync(join(dest, editor))).toBe(false)
  }, 30_000)

  it('carries the shown name, takes the source out of To Do and moves its role when the copy goes in the game', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    writeJson(join(f.production, '_display.json'), { name: '심지 광부' })
    const assetJson = join(f.dest, 'asset.json')
    writeJson(assetJson, { ...JSON.parse(readFileSync(assetJson, 'utf8')), displayName: '심지 광부', role: 'player' })
    expect(f.review()).toMatchObject({ role: 'player' })
    expect(f.review()?.copiedTo).toBeUndefined()
    expect(f.todo()?.place).toBe('todo')

    const name = 'wick_copy'
    expect(copyCharacterForRegistration(f.game, 'wick_hero', name, undefined, { moveRole: true })).toEqual({ ok: true })
    const copy = join(f.game, 'art/make', name)
    expect(JSON.parse(readFileSync(join(copy, '_display.json'), 'utf8'))).toEqual({ name: '심지 광부' })
    expect(JSON.parse(readFileSync(join(copy, '_copy.json'), 'utf8'))).toMatchObject({ version: 1, from: 'wick_hero', role: 'player',
      fromDir: 'assets/characters/wick_hero' })
    expect(getMake(createMakeStore(f.game), name, new Date().toISOString())?.stale).toBeFalsy()
    expect(f.review()?.copiedTo).toBe(name)
    expect(f.todo()?.place).toBe('registered')

    // A later change to the source's picture is new work again.
    changePixel(join(f.production, basis))
    expect(f.review()?.copiedTo).toBeUndefined()
    expect(f.todo()?.place).toBe('todo')

    const registered = registerMake(f.game, name, { metadata: { role: 'player' } })
    expect(registered, JSON.stringify(registered)).toMatchObject({ ok: true, notice: expect.stringContaining('심지 광부의 역할(주인공)을 이 에셋으로 옮겼습니다') })
    expect(JSON.parse(readFileSync(assetJson, 'utf8')).role).toBeUndefined()
    expect(JSON.parse(readFileSync(join(f.game, 'assets/characters', name, 'asset.json'), 'utf8'))).toMatchObject({ role: 'player', displayName: '심지 광부' })
  }, 30_000)

  it('moves the role only from the registered folder the copy was made from', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const assetJson = join(f.dest, 'asset.json')
    writeJson(assetJson, { ...JSON.parse(readFileSync(assetJson, 'utf8')), role: 'player' })
    expect(copyCharacterForRegistration(f.game, 'wick_hero', 'wick_copy', undefined, { moveRole: true })).toEqual({ ok: true })
    // The game now keeps its assets elsewhere, with an imported hero of the same name.
    const imported = join(f.game, 'assets/imported/wick_hero')
    mkdirSync(imported, { recursive: true })
    writeJson(join(imported, 'asset.json'), { version: 1, kind: 'character', role: 'player', motions: {} })
    writeJson(join(f.game, '.workbench/settings.json'), { ...JSON.parse(readFileSync(join(f.game, '.workbench/settings.json'), 'utf8')), characterDir: 'assets/imported' })
    const registered = registerMake(f.game, 'wick_copy', { metadata: { role: 'player' } })
    expect(registered, JSON.stringify(registered)).toMatchObject({ ok: true, notice: expect.stringContaining('등록 폴더가 복사할 때와 달라 역할을 옮기지 않았습니다') })
    expect(JSON.parse(readFileSync(join(imported, 'asset.json'), 'utf8')).role).toBe('player')
    expect(JSON.parse(readFileSync(assetJson, 'utf8')).role).toBe('player')
  }, 30_000)

  it('keeps the source role when the copy is not told to move it', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const assetJson = join(f.dest, 'asset.json')
    writeJson(assetJson, { ...JSON.parse(readFileSync(assetJson, 'utf8')), role: 'player' })
    expect(f.copy('wick_copy')).toEqual({ ok: true })
    expect(JSON.parse(readFileSync(join(f.game, 'art/make/wick_copy/_copy.json'), 'utf8')).role).toBeUndefined()
    expect(registerMake(f.game, 'wick_copy', { metadata: { role: 'player' } })).toMatchObject({ ok: true })
    expect(JSON.parse(readFileSync(assetJson, 'utf8')).role).toBe('player')
  }, 30_000)

  it('copies a corrupt old rig byte for byte without disabling valid attempts', () => {
    const f = revisedWick()
    const broken = f.archive()
    const bytes = Buffer.from('{"char":"wick_hero","slots":[')
    writeFileSync(join(broken, 'rig.json'), bytes)
    changePixel(join(f.production, basis))
    const name = 'wick_copy'
    expect(f.copy(name)).toEqual({ ok: true })
    const copied = join(f.game, 'art/make', name, stage)
    expect(readFileSync(join(copied, '_attempt-2/rig.json'))).toEqual(bytes)
    for (const path of ['rig.json', '_attempt-1/rig.json']) {
      expect(JSON.parse(readFileSync(join(copied, path), 'utf8')).char).toBe(name)
    }
    expect(f.restore()).toMatchObject({ ok: true })
  }, 20_000)

  it.skipIf(skipUnlessRegistrationGames('ink-archive'))('reserves the name of an interrupted install even when its maker and game folders are absent', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const name = 'archive_hero'
    const production = join(f.game, 'art/make', name)
    const destination = join(f.game, 'assets/characters', name)
    copyV1RegistrationGame('ink-archive', f.game, name, ['art/make/' + name, 'assets/characters/' + name])
    const approval = registrationPreview(f.game, name)?.approval
    expect(approval).toBeDefined()
    expect(registerMake(f.game, name, { approval, checkpoint: point => {
      if (point === 'after-originals') throw new Error('interrupted')
    } })).toMatchObject({ ok: false, message: 'interrupted' })
    renameSync(production, join(f.game, 'previous-maker'))
    renameSync(destination, join(f.game, 'previous-game'))
    expect(f.copy(name)).toMatchObject({ ok: false, problems: [{ message: expect.stringContaining('복구') }] })
    expect(existsSync(production)).toBe(false)
    expect(existsSync(destination)).toBe(false)
  }, 20_000)

  it('cleans an interrupted partial copy on reopen without touching the source', () => {
    const f = revisedWick()
    changePixel(join(f.production, basis))
    const original = readFileSync(join(f.production, basis))
    const name = 'wick_partial'
    const dest = join(f.game, 'art/make', name)
    const work = join(f.game, '.workbench/character-edits', name)
    expect(f.copy(name, point => { if (point === 'during-copy') throw new Error('interrupted') }))
      .toMatchObject({ ok: false, problems: [{ message: 'interrupted' }] })
    expect(readdirSync(join(work, 'staged'))).toHaveLength(1)
    expect(existsSync(dest)).toBe(false)
    recoverCharacterEdits([{ path: f.game }])
    expect(existsSync(work)).toBe(false)
    expect(existsSync(dest)).toBe(false)
    expect(readFileSync(join(f.production, basis))).toEqual(original)
    expect(f.copy(name)).toEqual({ ok: true })
    expect(readFileSync(join(dest, basis))).toEqual(original)
  }, 20_000)
})
