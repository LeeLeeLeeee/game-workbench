import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, describe, expect, it } from 'vitest'
import { createAnimation } from '../../src/main/assets/animation'
import { readV2 } from '../../src/main/assets/registrationState'
import { registerMake, registrationPreview } from '../../src/main/assets/transfer'
import { makeEntries } from '../../src/main/maker/agentTarget'
import { copyV1RegistrationGame } from '../fixtures/registration-game'
import { emptyAseprite } from '../fixtures/aseprite'

const copies: string[] = []
afterEach(() => {
  for (const game of copies.splice(0)) rmSync(game, { recursive: true, force: true })
})

function fixture(source: string, asset: string) {
  const game = mkdtempSync(join(tmpdir(), 'wb-character-registration-'))
  copies.push(game)
  const maker = 'art/make/' + asset
  const destination = 'assets/characters/' + asset
  const dest = join(game, destination)
  const production = join(game, maker)
  copyV1RegistrationGame(join(homedir(), 'agent-lab/games', source), game, asset,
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

function changePixel(path: string) {
  const png = PNG.sync.read(readFileSync(path))
  png.data[0] ^= 16
  writeFileSync(path, PNG.sync.write(png))
}

describe.skipIf(process.env.WB_REGISTRATION_GAMES !== '1')('archive_hero character registration', () => {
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
    const result = f.register(f.preview()?.approval)
    expect(result).toMatchObject({ ok: true, backups: [{ path: editor }] })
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
function runPose(dest: string, file: string) {
  const path = join(dest, 'asset.json')
  const layout = JSON.parse(readFileSync(path, 'utf8'))
  layout.motions.run.keyPoses = { file, columns: 1, frames: [1] }
  writeJson(path, layout)
}
function motionRequest(game: string, motion: string) {
  const result = createAnimation(game, 'wick_hero', { motion, sourceMotion: '기준그림', sourceFrame: 0, frameCount: 4,
    durationMs: 100, loop: true, route: 'sheet', direction: '오른쪽', brief: '제자리 걷기' })
  expect(result).toMatchObject({ ok: true, id: expect.any(String) })
  if (!result.ok) throw new Error(result.message)
  const key = createHash('sha256').update('wick_hero').digest('hex').slice(0, 16)
  return join(game, 'art/make/.animations', key, result.id, 'rig')
}

describe.skipIf(process.env.WB_REGISTRATION_GAMES !== '1')('wick_hero character registration', () => {
  it('migrates in place, republishes changed parts, and preserves nested motion poses and effects', () => {
    const f = wick()
    mkdirSync(join(f.dest, 'references/run'), { recursive: true })
    writeFileSync(join(f.dest, nestedPose), readFileSync(join(f.dest, armLayer)))
    runPose(f.dest, nestedPose)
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
    expect(f.register()).toEqual({ ok: true })
    expect(f.snapshot()).toEqual({ ...before, '.workbench-registration': marker,
      [armPart]: readFileSync(join(f.production, armPart)), [armLayer]: readFileSync(join(f.production, armLayer)) })
    expect(readFileSync(join(motionRequest(f.game, 'roll'), 'parts', arm + '.json'))).toEqual(readFileSync(join(f.dest, armPart)))
  }, 20_000)

  it('keeps the arm used by an old pose and reactivates it only at the recorded hash', () => {
    const f = wick()
    runPose(f.dest, armLayer)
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

  it('publishes an actual patches part and reports an already missing pose without blocking it', () => {
    const f = wick()
    runPose(f.dest, nestedPose)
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
    expect(f.register()).toEqual({ ok: true })
    expect(readFileSync(join(motionRequest(f.game, 'roll'), 'parts/patches.json'))).toEqual(part)
    expect(existsSync(join(f.dest, nestedPose))).toBe(false)
    warnMissingPose()
  }, 20_000)
})
