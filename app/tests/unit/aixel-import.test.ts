import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { applyAixelImport, importAixelBundle, planAixelImport, recoverAixelImports } from '../../src/main/assets/aixelImport'
import type { AixelImportApply, AixelImportPlan } from '../../src/shared/aixelImport'
import { registrationRecordPath } from '../../src/main/assets/registrationState'
import { getCharacter, registeredAssets } from '../../src/main/assets/scan'
import { recoverAssetRegistrations } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { writeSettings } from '../../src/main/workbench'
import { ASSET_NAME } from '../../src/shared/validators'
import fixture from '../fixtures/aixel-bundle/export.json'
import layout from '../fixtures/aixel-bundle/asset.json'

const fixtureDir = fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url))
const png = '기준그림.png'
const shortName = 'aixel_2vf0nqje8094qauf01sebn48t6'
const destination = `assets/characters/${shortName}`
let root: string
let game: string
let bundle: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-aixel-'))
  game = join(root, 'game')
  bundle = join(root, 'bundle')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  cpSync(fixtureDir, bundle, { recursive: true })
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function writeManifest(changes: Partial<Record<keyof typeof fixture, unknown>> = {}) {
  writeFileSync(join(bundle, 'export.json'), JSON.stringify({ ...fixture, ...changes }))
}

/** The second edition: one cell of the basis picture repainted. */
function writeEdition2() {
  const image = PNG.sync.read(readFileSync(join(fixtureDir, png)))
  image.data[0] = 255 - image.data[0]
  image.data[3] = 255
  const bytes = PNG.sync.write(image)
  writeFileSync(join(bundle, png), bytes)
  writeManifest({ exportVersion: 2, files: { ...fixture.files, [png]: sha256(bytes) } })
  return bytes
}

const record = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(game, registrationRecordPath(`.workbench/aixel-imports/${fixture.assetId}`)), 'utf8'))

it('registers the basis PNG with provenance, installed hashes and its list entry', () => {
  expect(shortName).toMatch(ASSET_NAME)
  expect(importAixelBundle(bundle, game)).toEqual({ status: 'installed', dir: destination })
  const dir = join(game, destination)
  const image = readFileSync(join(dir, png))
  const manifest = readFileSync(join(dir, 'asset.json'))
  const marker: unknown = JSON.parse(readFileSync(join(dir, '.workbench-registration'), 'utf8'))
  expect(image.equals(readFileSync(join(bundle, png)))).toBe(true)
  expect(marker).toMatchObject({
    source: { type: 'asset-tool', libraryId: fixture.libraryId, assetId: fixture.assetId, exportVersion: 1 },
    files: { [png]: sha256(image), 'asset.json': sha256(manifest) },
    motions: fixture.motions
  })
  expect(registeredAssets(game).assets).toEqual([
    { name: shortName, title: fixture.name, kind: 'character', detail: '기준 그림', hasPictures: true }
  ])
  expect(getCharacter(game, shortName)).toMatchObject({ ...fixture.rig, motions: [{ sheet: { ...layout.motions.기준그림 } }] })
})

it('installs into the configured directory and reads the exported rig and production palette', () => {
  writeSettings(game, { characterDir: 'game-assets', palette: null, view: 'top' })
  const rig = { body: 'biped', weaponPart: true, hasPartRig: true }
  const palette = { file: null, colors: ['#112233', '#aabbcc'] }
  const bytes = JSON.stringify({ ...layout, palette, role: 'boss', gameScale: 4 })
  writeFileSync(join(bundle, 'asset.json'), bytes)
  writeManifest({ rig, files: { ...fixture.files, 'asset.json': sha256(bytes) },
    profile: { gameId: 'sprite-lab', version: 2 } })
  expect(importAixelBundle(bundle, game).dir).toBe(`game-assets/${shortName}`)
  expect(getCharacter(game, shortName)).toMatchObject({ ...rig, paletteSource: 'production', paletteSwatches: palette.colors })
  expect(JSON.parse(readFileSync(join(game, 'game-assets', shortName, 'asset.json'), 'utf8'))).toMatchObject({ role: 'enemy', gameScale: 1 })
})

it('prefers the current game rig to the rig summary in the registration marker', () => {
  const summary = { body: 'biped', weaponPart: false, hasPartRig: false }
  writeManifest({ rig: summary })
  importAixelBundle(bundle, game)
  expect(getCharacter(game, shortName)).toMatchObject(summary)

  const parts = join(game, destination, '06-parts')
  mkdirSync(parts)
  writeFileSync(join(parts, 'rig.json'), JSON.stringify({
    body: 'custom', slots: [{ name: 'right-hand', part: 'long-sword' }]
  }))
  expect(getCharacter(game, shortName)).toMatchObject({ body: 'custom', weaponPart: true, hasPartRig: true })
})

it('returns the same registration after a game-side rename and hand edit', () => {
  importAixelBundle(bundle, game)
  const renamed = 'assets/characters/edited-slime'
  renameSync(join(game, destination), join(game, renamed))
  const file = join(game, renamed, 'asset.json')
  const contents = JSON.stringify({ ...layout, displayName: '게임에서 고친 이름', role: 'boss' })
  writeFileSync(file, contents)
  writeManifest()
  const mtime = statSync(file).mtimeMs
  expect(importAixelBundle(bundle, game)).toEqual({ status: 'already-installed', dir: renamed })
  expect(readFileSync(file, 'utf8')).toBe(contents)
  expect(statSync(file).mtimeMs).toBe(mtime)
  expect(readdirSync(join(game, 'assets/characters'))).toEqual(['edited-slime'])
})

it('rejects changed content under the same edition', () => {
  importAixelBundle(bundle, game)
  writeManifest({ name: '같은 판의 새 이름' })
  expect(() => importAixelBundle(bundle, game)).toThrow('같은 판에 다른 내용')
})

it('fast-forwards an untouched install to a newer edition, keeping a game-side rename', () => {
  importAixelBundle(bundle, game)
  const renamed = 'assets/characters/edited-slime'
  renameSync(join(game, destination), join(game, renamed))
  const bytes = writeEdition2()
  expect(importAixelBundle(bundle, game)).toEqual({ status: 'updated', dir: renamed, from: 1, to: 2 })
  const dir = join(game, renamed)
  expect(readFileSync(join(dir, png)).equals(bytes)).toBe(true)
  const marker: unknown = JSON.parse(readFileSync(join(dir, '.workbench-registration'), 'utf8'))
  expect(marker).toMatchObject({ source: { exportVersion: 2 }, files: { [png]: sha256(bytes) } })
  expect(record()).toMatchObject({ dir: renamed, revision: 2, source: { exportVersion: 2 },
    files: { [png]: { sha256: sha256(bytes) } } })
  expect(importAixelBundle(bundle, game)).toEqual({ status: 'already-installed', dir: renamed })
  expect(registeredAssets(game).assets).toMatchObject([{ name: 'edited-slime', hasPictures: true }])
})

it('updates production fields and preserves the game role, scale and display name', () => {
  importAixelBundle(bundle, game)
  const file = join(game, destination, 'asset.json')
  const values = { role: 'boss', gameScale: 2, displayName: '게임 이름' }
  writeFileSync(file, JSON.stringify({ ...layout, ...values }))
  const next = writeEdition2()
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject(values)
  expect(readFileSync(join(game, destination, png))).toEqual(next)
})

it('uses the journal baseline even when the game marker hash is edited', () => {
  importAixelBundle(bundle, game)
  const dir = join(game, destination)
  const picture = join(dir, png)
  const original = readFileSync(picture)
  const edited = PNG.sync.read(original)
  edited.data.set([10, 20, 30, 255], 0)
  const local = PNG.sync.write(edited)
  writeFileSync(picture, local)
  const markerFile = join(dir, '.workbench-registration')
  const marker = JSON.parse(readFileSync(markerFile, 'utf8')) as { files: Record<string, string> }
  writeFileSync(markerFile, JSON.stringify({ ...marker, files: { ...marker.files, [png]: sha256(local) } }))
  writeEdition2()
  const plan = planAixelImport(bundle, game)
  expect(plan.files).toContainEqual(expect.objectContaining({
    path: png, state: 'both-changed', base: sha256(original), pixels: { game: 1, bundle: 1, overlap: 1 }
  }))
  expect(() => importAixelBundle(bundle, game)).toThrow('가져오기 화면에서')
  expect(readFileSync(picture)).toEqual(local)
  expect(record()).toHaveProperty('revision', 1)
  expect(apply(plan, { ['file:' + png]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  expect(readFileSync(picture)).toEqual(local)

  const next = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8')) as { files: unknown }
  writeManifest({ exportVersion: 3, files: next.files })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  expect(readFileSync(picture)).toEqual(local)
})

it('stops a newer edition when the last install journal is gone', () => {
  importAixelBundle(bundle, game)
  rmSync(join(game, '.workbench/registration'), { recursive: true })
  writeEdition2()
  expect(() => importAixelBundle(bundle, game)).toThrow('지난 설치 일지를 찾지 못해')
  expect(readFileSync(join(game, destination, png)).equals(readFileSync(join(fixtureDir, png)))).toBe(true)
  expect(record()).toMatchObject({ revision: 1, source: { exportVersion: 1 } })
})

it('stops an older edition after a newer one', () => {
  writeEdition2()
  importAixelBundle(bundle, game)
  writeManifest()
  writeFileSync(join(bundle, png), readFileSync(join(fixtureDir, png)))
  expect(() => importAixelBundle(bundle, game)).toThrow('더 새 판(2)이 이미 들어 있습니다.')
})

it('rejects a replaced file or incorrect frame layout before installing', () => {
  const bytes = JSON.stringify({ ...layout, motions: { 기준그림: { ...layout.motions.기준그림, frameCount: 2 } } })
  writeFileSync(join(bundle, 'asset.json'), bytes)
  expect(() => importAixelBundle(bundle, game)).toThrow('SHA-256')
  writeManifest({ files: { ...fixture.files, 'asset.json': sha256(bytes) } })
  expect(() => importAixelBundle(bundle, game)).toThrow('프레임 수와 크기')
  expect(readdirSync(game)).toEqual(['project.godot'])
})

it('leaves an existing asset in the destination folder alone', () => {
  const path = join(game, destination, 'asset.json')
  mkdirSync(join(game, destination), { recursive: true })
  writeFileSync(path, '{}')
  expect(() => importAixelBundle(bundle, game)).toThrow('같은 ID의 등록 에셋')
  expect(readFileSync(path, 'utf8')).toBe('{}')
})

it.each([
  ['after-publish', 'installed'],
  ['after-commit', 'already-installed']
] as const)('recovers an interrupted import at %s and converges on one registration', (phase, status) => {
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === phase) throw new Error('interrupted')
  })).toThrow('interrupted')
  expect(importAixelBundle(bundle, game)).toEqual({ status, dir: destination })
  expect(registeredAssets(game).assets).toMatchObject([{ name: shortName, hasPictures: true }])
})

it('recovers interrupted imports across assets without opening their bundles', () => {
  writeSettings(game, { characterDir: 'assets/characters', palette: null })
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === 'after-publish') throw new Error('interrupted')
  })).toThrow('interrupted')

  const committedAssetId = '3da88447-0da6-5471-b47c-db97869812b4'
  writeManifest({ assetId: committedAssetId })
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === 'after-commit') throw new Error('interrupted')
  })).toThrow('interrupted')
  rmSync(bundle, { recursive: true })

  recoverAssetRegistrations([{ path: game }])
  const recovered = recoverAixelImports(game)
  expect(recovered).toHaveLength(2)
  expect(recovered).toEqual(expect.arrayContaining([
    { assetId: fixture.assetId, state: 'restored' },
    { assetId: committedAssetId, state: 'complete' }
  ]))
  expect(existsSync(join(game, destination, 'asset.json'))).toBe(false)
  expect(registeredAssets(game).assets).toHaveLength(1)
  expect(recoverAixelImports(game)).toEqual([])
})

it.each([
  ['after-originals', 'updated'],
  ['after-publish', 'updated'],
  ['after-commit', 'already-installed']
] as const)('recovers an interrupted fast-forward at %s and ends on the newer edition', (phase, status) => {
  importAixelBundle(bundle, game)
  const bytes = writeEdition2()
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === phase) throw new Error('interrupted')
  })).toThrow('interrupted')
  expect(importAixelBundle(bundle, game)).toMatchObject({ status, dir: destination })
  expect(readFileSync(join(game, destination, png)).equals(bytes)).toBe(true)
  const marker: unknown = JSON.parse(readFileSync(join(game, destination, '.workbench-registration'), 'utf8'))
  expect(marker).toMatchObject({ source: { exportVersion: 2 }, files: { [png]: sha256(bytes) } })
  expect(record()).toMatchObject({ revision: 2, source: { exportVersion: 2 } })
})

const attackId = '9d884470-da65-4716-b47c-db97869812b4'
function writeMotionEdition(edition: number, name: string, frames: number, frameWidth = 2, frameHeight = 2) {
  const motion = { frameWidth, frameHeight, frameCount: frames, durations: Array.from({ length: frames }, () => 75) }
  const image = new PNG({ width: frames * motion.frameWidth, height: motion.frameHeight })
  image.data.fill(100)
  const picture = PNG.sync.write(image)
  const bytes = JSON.stringify({ ...layout, motions: { ...layout.motions, [name]: motion } })
  writeFileSync(join(bundle, name + '.png'), picture)
  writeFileSync(join(bundle, 'asset.json'), bytes)
  writeManifest({ exportVersion: edition, motions: { ...fixture.motions, [name]: { motionId: attackId } },
    files: { ...fixture.files, [name + '.png']: sha256(picture), 'asset.json': sha256(bytes) } })
  return { motion, bytes, picture }
}

function apply(plan: AixelImportPlan, answers: AixelImportApply['answers'] = {}) {
  return applyAixelImport(game, { bundle: plan.bundle, planHash: plan.planHash, answers, gameValues: plan.suggested ?? undefined })
}

function skillFile() {
  const path = join(game, 'assets/skills/slime-strike')
  mkdirSync(path, { recursive: true })
  return join(path, 'skill.json')
}

it('rejects a plan when the game file changes after preview', () => {
  importAixelBundle(bundle, game)
  writeEdition2()
  const plan = planAixelImport(bundle, game)
  writeFileSync(join(game, destination, 'asset.json'), JSON.stringify({ ...layout, role: 'boss' }))
  expect(apply(plan)).toMatchObject({ status: 'stale' })
  expect(record()).toHaveProperty('revision', 1)
})

it.each(['after-probe-link', 'after-originals', 'after-publish', 'after-commit'] as const)(
  'recovers a renamed motion and its skill together after an interruption at %s', phase => {
    const { picture } = writeMotionEdition(1, 'attack', 4)
    importAixelBundle(bundle, game)
    const skill = skillFile()
    writeFileSync(skill, JSON.stringify({ version: 1, character: shortName, motion: 'attack', hitFrame: 3 }))
    writeMotionEdition(2, 'slash', 4)
    const plan = planAixelImport(bundle, game)
    expect(plan.motions).toContainEqual(expect.objectContaining({
      state: 'renamed', gameName: 'attack', bundleName: 'slash', frameMap: [0, 1, 2, 3]
    }))
    expect(() => importAixelBundle(bundle, game, point => {
      if (point === phase) throw new Error('interrupted')
    })).toThrow('interrupted')
    const committed = phase === 'after-commit'
    expect(recoverAixelImports(game)).toEqual([
      { assetId: fixture.assetId, state: committed ? 'complete' : 'restored' }
    ])
    expect(JSON.parse(readFileSync(skill, 'utf8')).motion).toBe(committed ? 'slash' : 'attack')
    expect(existsSync(join(game, destination, 'attack.png'))).toBe(!committed)
    expect(existsSync(join(game, destination, 'slash.png'))).toBe(committed)
    expect(importAixelBundle(bundle, game)).toMatchObject({ status: phase === 'after-commit' ? 'already-installed' : 'updated' })
    expect(JSON.parse(readFileSync(skill, 'utf8'))).toMatchObject({ motion: 'slash', hitFrame: 3 })
    expect(existsSync(join(game, destination, 'attack.png'))).toBe(false)
    expect(readFileSync(join(game, destination, 'slash.png'))).toEqual(picture)
  }
)

it('lists lost skill and hurtbox frames and keeps a game-only motion and companion image', () => {
  const { motion, picture } = writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  const dir = join(game, destination)
  const current = { ...layout, reactions: { hit: 'flinch' }, motions: { ...layout.motions, flinch: motion,
    attack: { ...motion, hurtboxes: [{ id: 'torso', from: 3, to: 3 }], sound: 'strike' } } }
  writeFileSync(join(dir, 'asset.json'), JSON.stringify(current))
  writeFileSync(join(dir, 'flinch.png'), picture)
  writeFileSync(join(dir, 'attack_n.png'), picture)
  const skill = skillFile()
  writeFileSync(skill, JSON.stringify({ version: 1, name: '공격', character: shortName, motion: 'attack',
    activeStart: 3, activeEnd: 3, hitFrame: 3, hitboxes: [{ from: 3, to: 3, group: 1 }],
    sounds: [{ at: 'frame', frame: 3 }], effects: [{ at: 'frame', frame: 1 }] }))
  writeMotionEdition(2, 'attack', 2)

  const plan = planAixelImport(bundle, game)
  expect(plan.motions).toContainEqual(expect.objectContaining({ gameName: 'attack', frameMap: [0, 1, null, null] }))
  expect(plan.choices).toMatchObject([{ kind: 'lost-frames', id: 'frames:' + attackId, lostFrames: [2, 3] }])
  const choice = plan.choices[0]
  if (choice?.kind !== 'lost-frames') throw new Error('expected lost frames')
  expect(choice.values.map(value => value.where)).toEqual([
    'hurtbox', 'skill-active', 'skill-active', 'skill-active', 'skill-hitbox', 'skill-sound'
  ])
  expect(apply(plan)).toMatchObject({ status: 'needs-choices' })
  expect(apply(plan, { [choice.id]: { kind: 'lost-frames', pick: 'drop' } })).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(skill, 'utf8'))).toMatchObject({
    activeStart: 1, activeEnd: 1, hitFrame: 1, hitboxes: [], sounds: [], effects: [{ frame: 1 }]
  })
  expect(JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))).toMatchObject({
    reactions: current.reactions, motions: { attack: { frameCount: 2, hurtboxes: [], sound: 'strike' }, flinch: motion }
  })
  expect(readFileSync(join(dir, 'attack_n.png'))).toEqual(picture)
  expect(readFileSync(join(dir, 'flinch.png'))).toEqual(picture)
})

/** A 2×2-per-cut sheet painting each cut by its ID; `green` paints a game-side edit. */
function cutPicture(cuts: string[], green = 0) {
  const frames = cuts.length
  const image = new PNG({ width: frames * 2, height: 2 })
  for (let pixel = 0; pixel < frames * 4; pixel++) {
    image.data.set([cuts[Math.floor((pixel % (frames * 2)) / 2)].charCodeAt(0), green, 0, 255], pixel * 4)
  }
  return PNG.sync.write(image)
}

/** A v2 bundle whose attack sheet paints each cut by its ID. */
function writeCutEdition(edition: number, cuts: string[]) {
  const frames = cuts.length
  const motion = { frameWidth: 2, frameHeight: 2, frameCount: frames, durations: Array.from({ length: frames }, () => 75) }
  const picture = cutPicture(cuts)
  const bytes = JSON.stringify({ ...layout, motions: { ...layout.motions, attack: motion } })
  writeFileSync(join(bundle, 'attack.png'), picture)
  writeFileSync(join(bundle, 'asset.json'), bytes)
  writeManifest({ version: 2, exportVersion: edition,
    motions: { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] }, attack: { motionId: attackId, cutIds: cuts } },
    files: { ...fixture.files, 'attack.png': sha256(picture), 'asset.json': sha256(bytes) } })
}

function editGameAttack(fields: Record<string, unknown>) {
  const file = join(game, destination, 'asset.json')
  const current = JSON.parse(readFileSync(file, 'utf8')) as { motions: Record<string, Record<string, unknown>> }
  Object.assign(current.motions.attack, fields)
  writeFileSync(file, JSON.stringify(current))
}

const gameAttack = () => (JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8')) as
  { motions: Record<string, Record<string, unknown>> }).motions.attack

it('moves game values with their cuts when a v2 bundle reorders the cuts', () => {
  writeCutEdition(1, ['a', 'b', 'c', 'd'])
  importAixelBundle(bundle, game)
  expect(record()).toMatchObject({ aixelCutIds: { attack: ['a', 'b', 'c', 'd'], 기준그림: ['base'] } })
  editGameAttack({ hurtboxes: [{ id: 'torso', from: 3, to: 3 }] })
  const skill = skillFile()
  writeFileSync(skill, JSON.stringify({ version: 1, name: '공격', character: shortName, motion: 'attack',
    activeStart: 1, activeEnd: 2, hitFrame: 2, hitboxes: [{ from: 1, to: 2, group: 1 }], sounds: [{ at: 'frame', frame: 3 }] }))
  writeCutEdition(2, ['d', 'a', 'b', 'c'])

  const plan = planAixelImport(bundle, game)
  expect(plan.motions).toContainEqual(expect.objectContaining({ gameName: 'attack', frameMap: [1, 2, 3, 0] }))
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated', received: expect.arrayContaining(['attack 동작에 붙인 게임 값을 같은 그림 컷 자리로 옮겼습니다.']) })
  expect(gameAttack().hurtboxes).toEqual([{ id: 'torso', from: 0, to: 0 }])
  expect(JSON.parse(readFileSync(skill, 'utf8'))).toMatchObject({
    activeStart: 2, activeEnd: 3, hitFrame: 3, hitboxes: [{ from: 2, to: 3, group: 1 }], sounds: [{ frame: 0 }]
  })
  expect(record()).toMatchObject({ aixelCutIds: { attack: ['d', 'a', 'b', 'c'] } })
})

it('asks only about the values on a removed middle cut and moves the later ones to their cuts', () => {
  writeCutEdition(1, ['a', 'b', 'c', 'd'])
  importAixelBundle(bundle, game)
  editGameAttack({ hurtboxes: [{ id: 'torso', from: 3, to: 3 }] })
  const skill = skillFile()
  writeFileSync(skill, JSON.stringify({ version: 1, name: '공격', character: shortName, motion: 'attack',
    activeStart: 1, activeEnd: 3, hitFrame: 1, effects: [{ at: 'frame', frame: 2 }] }))
  writeCutEdition(2, ['a', 'b', 'd'])

  const plan = planAixelImport(bundle, game)
  expect(plan.motions).toContainEqual(expect.objectContaining({ gameName: 'attack', frameMap: [0, 1, null, 2] }))
  expect(plan.choices).toMatchObject([{ kind: 'lost-frames', lostFrames: [2], gameFrames: 4, bundleFrames: 3 }])
  const choice = plan.choices[0]
  if (choice?.kind !== 'lost-frames') throw new Error('expected lost frames')
  // The hurtbox on cut d is not lost: it moves to d's new place. Only the effect on the removed cut c is asked about.
  expect(choice.values.map(value => [value.where, value.from])).toEqual([['skill-effect', 2]])
  expect(apply(plan, { [choice.id]: { kind: 'lost-frames', pick: 'move', moves: { [choice.values[0].id]: 1 } } }))
    .toMatchObject({ status: 'updated' })
  expect(gameAttack()).toMatchObject({ frameCount: 3, hurtboxes: [{ id: 'torso', from: 2, to: 2 }] })
  expect(JSON.parse(readFileSync(skill, 'utf8'))).toMatchObject({ activeStart: 1, activeEnd: 2, hitFrame: 1, effects: [{ frame: 1 }] })
})

it('matches frames by position after a v1 install and by cut ID once a v2 bundle is installed', () => {
  writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  expect(record()).not.toHaveProperty('aixelCutIds')
  editGameAttack({ hurtboxes: [{ id: 'torso', from: 2, to: 2 }] })
  writeCutEdition(2, ['b', 'c', 'd'])
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8')) as { motions: { attack: Record<string, unknown> } }
  delete manifest.motions.attack.cutIds
  writeFileSync(join(bundle, 'export.json'), JSON.stringify(manifest))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('attack 동작 cutIds') })

  writeCutEdition(2, ['b', 'c', 'd'])
  const first = planAixelImport(bundle, game)
  expect(first.motions).toContainEqual(expect.objectContaining({ gameName: 'attack', frameMap: [0, 1, 2, null] }))
  expect(first.choices).toEqual([])
  expect(apply(first)).toMatchObject({ status: 'updated' })
  expect(gameAttack().hurtboxes).toEqual([{ id: 'torso', from: 2, to: 2 }])

  writeCutEdition(3, ['d', 'b', 'c'])
  const second = planAixelImport(bundle, game)
  expect(second.motions).toContainEqual(expect.objectContaining({ gameName: 'attack', frameMap: [1, 2, 0] }))
  expect(apply(second)).toMatchObject({ status: 'updated' })
  expect(gameAttack().hurtboxes).toEqual([{ id: 'torso', from: 0, to: 0 }])
})

it('keeps the cut IDs of the game sheet when the game picture is kept', () => {
  writeCutEdition(1, ['a', 'b', 'c'])
  importAixelBundle(bundle, game)
  writeFileSync(join(game, destination, 'attack.png'), cutPicture(['a', 'b', 'c'], 50))
  editGameAttack({ hurtboxes: [{ id: 'torso', from: 0, to: 0 }] })
  writeCutEdition(2, ['c', 'a', 'b'])
  const kept = planAixelImport(bundle, game)
  expect(kept.choices).toMatchObject([{ kind: 'file', id: 'file:attack.png' }])
  expect(apply(kept, { 'file:attack.png': { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  expect(record()).toMatchObject({ aixelCutIds: { attack: ['a', 'b', 'c'] }, aixelBundleCutIds: { attack: ['c', 'a', 'b'] } })
  expect(gameAttack().hurtboxes).toEqual([{ id: 'torso', from: 0, to: 0 }])

  // The next edition is back in the game sheet's order: the hurtbox stays on cut a.
  writeCutEdition(3, ['a', 'b', 'c'])
  const next = planAixelImport(bundle, game)
  expect(next.motions).toContainEqual(expect.objectContaining({ gameName: 'attack', frameMap: [0, 1, 2] }))
  expect(apply(next)).toMatchObject({ status: 'updated' })
  expect(gameAttack().hurtboxes).toEqual([{ id: 'torso', from: 0, to: 0 }])
})

it('asks about a game hand position on a removed cut before installing', () => {
  writeCutEdition(1, ['a', 'b', 'c'])
  importAixelBundle(bundle, game)
  const grip = { at: [1, 1], pose: 'held', layer: 'front' }
  editGameAttack({ hand: { version: 1, source: 'marked', frames: [null, grip, null] } })
  writeCutEdition(2, ['a', 'c'])
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'lost-frames', lostFrames: [1] }])
  const choice = plan.choices[0]
  if (choice?.kind !== 'lost-frames') throw new Error('expected lost frames')
  expect(choice.values.map(value => [value.where, value.from])).toEqual([['hand', 1]])
  expect(apply(plan, { [choice.id]: { kind: 'lost-frames', pick: 'move', moves: { [choice.values[0].id]: 1 } } }))
    .toMatchObject({ status: 'updated' })
  expect(gameAttack().hand).toEqual({ version: 1, source: 'marked', frames: [null, grip] })
})

it('asks about a range whose cuts no longer sit together even when no cut is removed', () => {
  writeCutEdition(1, ['a', 'b', 'c'])
  importAixelBundle(bundle, game)
  editGameAttack({ hurtboxes: [{ id: 'torso', from: 0, to: 1 }] })
  const skill = skillFile()
  writeFileSync(skill, JSON.stringify({ version: 1, name: '공격', character: shortName, motion: 'attack',
    activeStart: 0, activeEnd: 1, hitboxes: [{ from: 0, to: 1, group: 1 }] }))
  writeCutEdition(2, ['b', 'c', 'a'])
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'lost-frames', lostFrames: [] }])
  const choice = plan.choices[0]
  if (choice?.kind !== 'lost-frames') throw new Error('expected lost frames')
  expect(choice.values.map(value => value.where)).toEqual(['hurtbox', 'skill-active', 'skill-active', 'skill-hitbox'])
  expect(apply(plan, { [choice.id]: { kind: 'lost-frames', pick: 'drop' } })).toMatchObject({ status: 'updated' })
  expect(gameAttack().hurtboxes).toEqual([])
})

it('moves a range to the same cuts when they still sit together in a new order', () => {
  writeCutEdition(1, ['a', 'b', 'c', 'd'])
  importAixelBundle(bundle, game)
  editGameAttack({ hurtboxes: [{ id: 'torso', from: 0, to: 2 }] })
  writeCutEdition(2, ['b', 'a', 'c', 'd'])
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  expect(gameAttack().hurtboxes).toEqual([{ id: 'torso', from: 0, to: 2 }])
})

function writeMigration(picture: Buffer, bytes: string,
  hashes: { gameFiles?: Record<string, string>; bundleFiles?: Record<string, string> } = {}) {
  const dir = 'assets/characters/old-slime'
  const target = join(game, dir)
  const lockDir = join(game, 'art/make/old-slime')
  const original = readFileSync(join(fixtureDir, png))
  mkdirSync(target, { recursive: true })
  mkdirSync(lockDir, { recursive: true })
  writeFileSync(join(target, 'asset.json'), bytes)
  writeFileSync(join(target, 'attack.png'), picture)
  writeFileSync(join(target, png), original)
  writeFileSync(join(lockDir, 'aixel-managed.json'), JSON.stringify({
    version: 1, managedBy: 'aixel', libraryId: fixture.libraryId, assetId: fixture.assetId,
    name: 'old-slime', registeredDir: dir, exportVersion: 1, migratedAt: '2026-12-01T00:00:00.000Z',
    motions: { 기준그림: fixture.motions.기준그림.motionId, attack: attackId },
    gameFiles: { 'asset.json': sha256(bytes), [png]: sha256(original), 'attack.png': sha256(picture), ...hashes.gameFiles },
    bundleFiles: hashes.bundleFiles
  }))
  return { dir, target }
}

it('starts a migrated registration in the existing game folder using the lock edition and hashes', () => {
  const { picture, bytes } = writeMotionEdition(1, 'attack', 4)
  const { dir } = writeMigration(picture, bytes)
  writeMotionEdition(2, 'attack', 4)
  const plan = planAixelImport(bundle, game)
  expect(plan.installed).toMatchObject({ asset: 'old-slime', dir, exportVersion: 1, base: 'migrate' })
  expect(apply(plan)).toMatchObject({ status: 'updated', from: 1, to: 2, dir })
  expect(planAixelImport(bundle, game).status).toBe('same')
  expect(existsSync(join(game, destination))).toBe(false)
  expect(record()).toMatchObject({ dir, revision: 1, source: { exportVersion: 2 } })
})

it.each([false, true])('uses bundle hashes for a re-encoded migrated PNG (game edited: %s)', edited => {
  const { picture, bytes } = writeMotionEdition(1, 'attack', 4)
  const image = PNG.sync.read(picture)
  const original = PNG.sync.write(image, { deflateLevel: 0 })
  expect(sha256(original)).not.toBe(sha256(picture))
  expect(PNG.sync.read(original).data).toEqual(image.data)
  const bundleFiles = { ...fixture.files, 'asset.json': sha256(bytes), 'attack.png': sha256(picture) }
  const { dir, target } = writeMigration(original, bytes, { bundleFiles })
  const attack = join(target, 'attack.png')
  if (edited) {
    image.data[0] += 1
    writeFileSync(attack, PNG.sync.write(image))
  }
  const gamePicture = readFileSync(attack)
  writeMotionEdition(2, 'attack', 4)
  const plan = planAixelImport(bundle, game)
  expect(plan.files).toContainEqual(expect.objectContaining({ path: 'attack.png',
    state: edited ? 'game-changed' : 'unchanged', base: sha256(original), game: sha256(gamePicture), bundle: sha256(picture) }))
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated', dir, from: 1, to: 2 })
  expect(readFileSync(attack)).toEqual(gamePicture)
})

it.each(['references/attack.png', 'references/공격.PNG'])('updates %s and keeps game files', pose => {
  const keyPoses = { file: pose, columns: 1, frames: [1] }
  mkdirSync(join(bundle, 'references'))
  function writePoseEdition(edition: number) {
    const { motion, picture } = writeMotionEdition(edition, 'attack', 4)
    const image = PNG.sync.read(picture)
    image.data[0] += edition
    const posePicture = PNG.sync.write(image)
    const bytes = JSON.stringify({ ...layout, motions: {
      ...layout.motions, attack: { ...motion, keyPoses: { ...keyPoses, file: pose.normalize('NFD') } }
    } })
    writeFileSync(join(bundle, pose), posePicture)
    writeFileSync(join(bundle, 'asset.json'), bytes)
    writeManifest({ exportVersion: edition, motions: { ...fixture.motions, attack: { motionId: attackId } },
      files: { ...fixture.files, 'asset.json': sha256(bytes), 'attack.png': sha256(picture), [pose]: sha256(posePicture) } })
    return { posePicture, bytes }
  }
  const first = writePoseEdition(1)
  const attack = readFileSync(join(bundle, 'attack.png'))
  const { dir, target } = writeMigration(attack, first.bytes, { gameFiles: { [pose]: sha256(first.posePicture) } })
  mkdirSync(join(target, 'references'))
  mkdirSync(join(target, '06-parts'))
  writeFileSync(join(target, pose), first.posePicture)
  const kept = { 'references/notes.png': first.posePicture, 'attack.aseprite': Buffer.from('editable source'),
    '06-parts/arm.png': first.posePicture }
  for (const [path, bytes] of Object.entries(kept)) writeFileSync(join(target, path), bytes)

  const next = writePoseEdition(2)
  const plan = planAixelImport(bundle, game)
  expect(plan.files).toContainEqual(expect.objectContaining({ path: pose, state: 'bundle-changed',
    images: { base: expect.any(Object), game: expect.any(Object), bundle: expect.any(Object) } }))
  for (const path of Object.keys(kept)) {
    expect(plan.files).toContainEqual(expect.objectContaining({ path, state: 'game-owned' }))
  }
  expect(apply(plan)).toMatchObject({ status: 'updated', dir })
  expect(readFileSync(join(target, pose))).toEqual(next.posePicture)
  const snapshot = `.workbench/aixel-imports/${fixture.assetId}/pictures/${sha256(next.posePicture)}.png`
  expect(readFileSync(join(game, snapshot))).toEqual(next.posePicture)
  expect(JSON.parse(readFileSync(join(target, 'asset.json'), 'utf8')).motions.attack.keyPoses).toEqual(keyPoses)
  for (const [path, bytes] of Object.entries(kept)) expect(readFileSync(join(target, path))).toEqual(bytes)
})

it('offers a hand choice for competing edits and keeps the selected hand for the next edition', () => {
  importAixelBundle(bundle, game)
  const path = join(game, destination, 'asset.json')
  const localHand = { version: 1, source: 'marked', frames: [{ at: [2, 3], pose: 'held', layer: 'front' }] }
  const nextHand = { ...localHand, frames: [{ ...localHand.frames[0], at: [5, 3] }] }
  const withHand = (hand: typeof localHand) => JSON.stringify({
    ...layout, motions: { 기준그림: { ...layout.motions.기준그림, hand } }
  })
  writeFileSync(path, withHand(localHand))
  const bytes = withHand(nextHand)
  writeFileSync(join(bundle, 'asset.json'), bytes)
  const files = { ...fixture.files, 'asset.json': sha256(bytes) }
  writeManifest({ exportVersion: 2, files })
  const plan = planAixelImport(bundle, game)
  const id = 'hand:' + fixture.motions.기준그림.motionId
  expect(plan.choices).toMatchObject([{ id, kind: 'hand' }])
  expect(apply(plan, { [id]: { kind: 'hand', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  writeManifest({ exportVersion: 3, files })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ motions: { 기준그림: { hand: localHand } } })
})

it.each([
  { name: 'fewer frames', frameCount: 2, frameWidth: 2, frameHeight: 2, keepMotion: false },
  { name: 'narrower frames', frameCount: 4, frameWidth: 1, frameHeight: 2, keepMotion: false },
  { name: 'shorter frames', frameCount: 4, frameWidth: 2, frameHeight: 1, keepMotion: false },
  { name: 'fewer frames while retaining the game motion', frameCount: 2, frameWidth: 2, frameHeight: 2, keepMotion: true }
])('checks game-only hand edits before applying a bundle with $name', ({ frameCount, frameWidth, frameHeight, keepMotion }) => {
  const { motion, picture } = writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  const dir = join(game, destination)
  const path = join(dir, 'asset.json')
  const hand = { version: 1, source: 'marked', frames: Array.from({ length: 4 }, () => ({ at: [1, 1], pose: 'held', layer: 'front' })) }
  const local = JSON.stringify({ ...layout, motions: { ...layout.motions, attack: { ...motion, hand } } })
  writeFileSync(path, local)
  const otherAnswers: AixelImportApply['answers'] = {}
  if (keepMotion) {
    writeFileSync(skillFile(), JSON.stringify({ version: 1, character: shortName, motion: 'attack', hitFrame: 3 }))
    otherAnswers['frames:' + attackId] = { kind: 'lost-frames', pick: 'keep-game' }
  }
  writeMotionEdition(2, 'attack', frameCount, frameWidth, frameHeight)

  const plan = planAixelImport(bundle, game)
  const id = 'hand:' + attackId
  expect(plan.choices).toContainEqual(expect.objectContaining({ id, kind: 'hand', keepGameDisabledReason: expect.stringMatching(/컷 수나 그림 크기/) }))
  expect(apply(plan, { ...otherAnswers, [id]: { kind: 'hand', pick: 'keep-game' } })).toMatchObject({ status: 'needs-choices', missing: [id] })
  expect(readFileSync(path, 'utf8')).toBe(local)
  expect(readFileSync(join(dir, 'attack.png'))).toEqual(picture)
  expect(apply(plan, { ...otherAnswers, [id]: { kind: 'hand', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  const updated = JSON.parse(readFileSync(path, 'utf8')).motions.attack
  if (keepMotion) expect(updated).toMatchObject({ ...motion, hand })
  else {
    expect(updated).toMatchObject({ frameCount, frameWidth, frameHeight })
    expect(updated).not.toHaveProperty('hand')
  }
})

it.each(['keep', 'delete'] as const)('offers to %s a removed motion and lists the skill that uses it', pick => {
  writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  const skill = skillFile()
  writeFileSync(skill, JSON.stringify({ version: 1, name: '공격', character: shortName, motion: 'attack' }))
  writeManifest({ exportVersion: 2 })
  writeFileSync(join(bundle, 'asset.json'), readFileSync(join(fixtureDir, 'asset.json')))
  const plan = planAixelImport(bundle, game)
  const id = 'removed:' + attackId
  expect(plan.choices).toMatchObject([{ id, kind: 'removed-motion', uses: [{ file: 'assets/skills/slime-strike/skill.json' }] }])
  expect(apply(plan, { [id]: { kind: 'removed-motion', pick } })).toMatchObject({ status: 'updated' })
  const path = join(game, destination, 'attack.png')
  expect(existsSync(path)).toBe(pick === 'keep')
  expect(JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8')).motions.attack !== undefined).toBe(pick === 'keep')
})

const rigFile = '06-parts/rig.json'
const composite = '06-parts/recompose.png'
const armPart = '06-parts/parts/arm.json'
const armLayer = '06-parts/layers/arm.png'

function addBundleFiles(entries: Record<string, Buffer | string>, changes: Parameters<typeof writeManifest>[0] = {}) {
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8')) as typeof fixture
  for (const [path, bytes] of Object.entries(entries)) {
    mkdirSync(join(bundle, path, '..'), { recursive: true })
    writeFileSync(join(bundle, path), bytes)
  }
  writeManifest({ ...manifest, ...changes,
    files: { ...manifest.files, ...Object.fromEntries(Object.entries(entries).map(([path, bytes]) => [path, sha256(bytes)])) } })
}

function rigEdition(edition: number, parts: string[], cuts = ['a', 'b']) {
  writeCutEdition(edition, cuts)
  const base = readFileSync(join(bundle, png))
  const { width, height } = PNG.sync.read(base)
  const rig = { version: 1, base: '../' + png, canvas: [width, height], body: 'biped',
    slots: parts.map(part => ({ name: 'slot-' + part, bone: part, part })) }
  const files: Record<string, string | Buffer> = { [rigFile]: JSON.stringify(rig), [composite]: base }
  for (const part of parts) {
    files[`06-parts/parts/${part}.json`] = JSON.stringify({ at: [0, 0], rows: ['A'] })
    files[`06-parts/layers/${part}.png`] = base
  }
  addBundleFiles(files, { version: 3, rig: { body: 'biped', weaponPart: false, hasPartRig: true } })
  return rig
}

function directionEdition() {
  writeCutEdition(1, ['a'])
  const current = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8')) as typeof layout
  const directions = { set: 'quarter', base: 'se', drawn: ['se', 'ne'], flip: { sw: 'se', nw: 'ne' } }
  const path = '기준그림-ne.png'
  addBundleFiles({ 'asset.json': JSON.stringify({ ...current, directions }), [path]: readFileSync(join(bundle, png)) })
  return { path, directions }
}

it('registers a direction-only v2 bundle with its drawn PNG and cut IDs', () => {
  const { path, directions } = directionEdition()
  expect(importAixelBundle(bundle, game)).toEqual({ status: 'installed', dir: destination })
  expect(readFileSync(join(game, destination, path))).toEqual(readFileSync(join(bundle, path)))
  expect(getCharacter(game, shortName)).toMatchObject({ directions, hasPartRig: false })
  expect(record()).toMatchObject({ aixelCutIds: { 기준그림: ['base'], attack: ['a'] } })
})

it('rejects a direction-only v2 bundle when its direction PNG is the wrong size', () => {
  const { path } = directionEdition()
  addBundleFiles({ [path]: cutPicture(['a']) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('기준 그림과 방향 그림의 크기가 다릅니다') })
})

it('registers a v3 rig and removes retired managed parts while preserving game-only files and motion cut IDs', () => {
  rigEdition(1, ['body', 'arm'])
  expect(importAixelBundle(bundle, game)).toEqual({ status: 'installed', dir: destination })
  expect(getCharacter(game, shortName)).toMatchObject({ body: 'biped', hasPartRig: true })
  expect(record()).toMatchObject({ files: {
    [rigFile]: { role: 'rig' }, [armPart]: { role: 'part' }, [armLayer]: { role: 'layer' }, [composite]: { role: 'output' }
  }, aixelCutIds: { 기준그림: ['base'], attack: ['a', 'b'] } })
  const local = join(game, destination, '06-parts/layers/game-only.png')
  writeFileSync(local, cutPicture(['a']))
  rigEdition(2, ['body'], ['b', 'a'])
  const plan = planAixelImport(bundle, game)
  expect(plan.motions).toContainEqual(expect.objectContaining({ gameName: 'attack', frameMap: [1, 0] }))
  expect(plan.files).toContainEqual(expect.objectContaining({ path: armPart, state: 'bundle-removed' }))
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  expect(existsSync(join(game, destination, armPart))).toBe(false)
  expect(existsSync(join(game, destination, armLayer))).toBe(false)
  expect(readFileSync(local)).toEqual(cutPicture(['a']))
  expect(record()).toMatchObject({ aixelCutIds: { attack: ['b', 'a'] } })
})

it('keeps game references to the single rest picture when v3 gives that picture a new cut ID', () => {
  writeCutEdition(1, ['a'])
  importAixelBundle(bundle, game)
  const skill = skillFile()
  writeFileSync(skill, JSON.stringify({ version: 1, character: shortName, motion: '기준그림', hitFrame: 0 }))
  rigEdition(2, ['body'], ['a'])
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8')) as typeof fixture
  writeManifest({ ...manifest, motions: { ...manifest.motions,
    기준그림: { ...fixture.motions.기준그림, cutIds: ['rig-base'] } } })
  const plan = planAixelImport(bundle, game)
  expect(plan.motions).toContainEqual(expect.objectContaining({ gameName: '기준그림', frameMap: [0] }))
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(skill, 'utf8'))).toMatchObject({ motion: '기준그림', hitFrame: 0 })
  expect(record()).toMatchObject({ aixelCutIds: { 기준그림: ['rig-base'] } })
})

it.each(['keep-game', 'take-bundle'] as const)('resolves an edited and retired v3 part as a whole rig (%s)', pick => {
  rigEdition(1, ['arm', 'body'])
  importAixelBundle(bundle, game)
  const dir = join(game, destination)
  const layer = PNG.sync.read(readFileSync(join(dir, armLayer)))
  layer.data.set([99, 37, 12, 255], 0)
  const edited = PNG.sync.write(layer)
  writeFileSync(join(dir, armLayer), edited)
  rigEdition(2, ['body'])
  const plan = planAixelImport(bundle, game)
  const id = 'file:' + rigFile
  expect(plan.choices).toEqual([expect.objectContaining({
    kind: 'file', id, rigPaths: expect.arrayContaining([png, rigFile, composite, armPart, armLayer])
  })])
  expect(apply(plan, { [id]: { kind: 'file', pick } })).toMatchObject({ status: 'updated' })
  if (pick === 'keep-game') {
    expect(readFileSync(join(dir, armLayer))).toEqual(edited)
    expect(existsSync(join(dir, armPart))).toBe(true)
    rigEdition(3, ['body'])
    expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated', to: 3 })
    expect(readFileSync(join(dir, armLayer))).toEqual(edited)
  } else {
    expect(existsSync(join(dir, armLayer))).toBe(false)
    expect(existsSync(join(dir, armPart))).toBe(false)
    expect(readFileSync(join(dir, rigFile))).toEqual(readFileSync(join(bundle, rigFile)))
  }
})

it('requires replacement when the game rig is incomplete and its bundle also changes', () => {
  rigEdition(1, ['body', 'arm'])
  importAixelBundle(bundle, game)
  rmSync(join(game, destination, armLayer))
  rigEdition(2, ['body', 'arm', 'leg'])
  const plan = planAixelImport(bundle, game)
  const id = 'file:' + rigFile
  expect(plan.choices).toEqual([expect.objectContaining({ id, keepGameDisabledReason: expect.stringContaining(armLayer) })])
  expect(apply(plan, { [id]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'needs-choices', missing: [id] })
  expect(existsSync(join(game, destination, armLayer))).toBe(false)
  expect(apply(plan, { [id]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  expect(existsSync(join(game, destination, armLayer))).toBe(true)
})

it('rejects v3 rigs with a different base reference, missing part, layer size or composite', () => {
  const rig = rigEdition(1, ['body', 'arm'])
  addBundleFiles({ [rigFile]: JSON.stringify({ ...rig, base: '../base.png' }) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('기준 그림 경로') })
  addBundleFiles({ [rigFile]: JSON.stringify({ ...rig, canvas: [1, 1] }) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('캔버스 크기가 기준그림.png와 다릅니다') })
  addBundleFiles({ [rigFile]: JSON.stringify({ ...rig, slots: [...rig.slots, { name: 'another-arm', part: 'arm' }] }) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('부위 이름과 중복') })
  addBundleFiles({ [rigFile]: JSON.stringify({ ...rig, slots: [{ name: 'arm', part: 'missing' }] }) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('06-parts/parts/missing.json') })
  addBundleFiles({ [rigFile]: JSON.stringify(rig), [armLayer]: cutPicture(['a']) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('리그 캔버스와 PNG 크기') })
  const base = readFileSync(join(bundle, png))
  const changed = PNG.sync.read(base)
  changed.data.set([99, 37, 12, 255], 0)
  addBundleFiles({ [armLayer]: base, [composite]: PNG.sync.write(changed) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('픽셀이 기준그림.png와 다릅니다') })
  expect(existsSync(join(game, destination))).toBe(false)
})

it.each(['after-publish', 'after-commit'] as const)('recovers all of a v3 rig update cut off at %s', phase => {
  rigEdition(1, ['arm', 'body'])
  importAixelBundle(bundle, game)
  const dir = join(game, destination)
  const files = [rigFile, armPart, armLayer, composite, png]
  const before = files.map(path => readFileSync(join(dir, path)))
  rigEdition(2, ['leg', 'body'])
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === phase) throw new Error('interrupted')
  })).toThrow('interrupted')
  const committed = phase === 'after-commit'
  expect(recoverAixelImports(game)).toEqual([{ assetId: fixture.assetId, state: committed ? 'complete' : 'restored' }])
  expect(record()).toMatchObject({ source: { exportVersion: committed ? 2 : 1 } })
  expect(existsSync(join(dir, '06-parts/parts/leg.json'))).toBe(committed)
  if (committed) {
    expect(existsSync(join(dir, armPart))).toBe(false)
    expect(existsSync(join(dir, armLayer))).toBe(false)
    expect(readFileSync(join(dir, rigFile))).toEqual(readFileSync(join(bundle, rigFile)))
  } else {
    expect(files.map(path => readFileSync(join(dir, path)))).toEqual(before)
  }
})
