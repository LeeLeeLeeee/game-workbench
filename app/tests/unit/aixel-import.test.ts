import { randomUUID } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { availableSkills } from '../../src/shared/characterStage'
import { movedSkillTimes } from '../../src/main/assets/aixelSkills'
import { applyAixelImport, importAixelBundle, planAixelImport, recoverAixelImports } from '../../src/main/assets/aixelImport'
import {
  createBlankRoom, findAixelRooms, keepRoomDraft, openRoom, publishRoom, refreshAixelRoom, saveRoom
} from '../../src/main/maker/roomEditor'
import * as registration from '../../src/main/assets/registrationTransaction'
import { keepMotionNames } from '../../src/main/assets/aixelRoomMotions'
import { readAixelBundle } from '../../src/main/assets/aixelBundle'
import { installedAixelProfileCandidate, readLibraryView } from '../../src/main/aixel/library'
import { migrationBusyText } from '../../src/main/aixel/migrationFiles'
import { adoptMigration } from '../../src/main/aixel/migrationRegistration'
import { assetOverview } from '../../src/main/assets/overview'
import type { CharacterDirections } from '../../src/shared/contracts/assets'
import type { AixelImportApply, AixelImportPlan } from '../../src/shared/aixelImport'
import type { MigrationEntry, MigrationPlan } from '../../src/shared/migration'
import { registrationJournalPaths, registrationRecordPath, registrationWorkPath, type RegistrationV2 } from '../../src/main/assets/registrationState'
import { roomResources } from '../../src/main/maker/roomResources'
import { defaultMotion, toCandidate } from '../../src/renderer/gym/effects'
import { CHARACTER_MOTION_DEFAULTS } from '../../src/shared/characterMotions'
import { gameConnection, idleMotion } from '../../src/shared/motionUse'
import { arenaRules } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/play/types'
import { getCharacter, registeredAssets, registeredBasePicture, registeredThumb } from '../../src/main/assets/scan'
import { parseMotionLayout } from '../../src/main/assets/layout'
import { recoverAssetRegistrations } from '../../src/main/assets/transfer'
import { sha256 } from '../../src/main/infra/jsonStore'
import { listPlayAssets, repairSkillMotion } from '../../src/main/assets/playAssets'
import { newSkill, parseSkill, skillDefinition } from '../../src/shared/playAssets'
import { proposeSkillBoxes, skillBoxParts } from '../../src/main/gym/skillBoxProposal'
import { readSettings, writeSettings } from '../../src/main/workbench'
import { productionSettings, saveGameMake } from '../../src/main/productionFiles'
import { ASSET_NAME } from '../../src/shared/validators'
import { itemHandFrame, isMotionHand, type MotionHand } from '../../src/shared/weapon'
import fixture from '../fixtures/aixel-bundle/export.json'
import layout from '../fixtures/aixel-bundle/asset.json'
import weaponFixture from '../fixtures/weapon-tip.json'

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

function addExistingPlayer() {
  writeSettings(game, { characterDir: 'assets/characters', palette: null })
  const other = join(game, 'assets/characters/other')
  mkdirSync(other, { recursive: true })
  cpSync(join(bundle, png), join(other, png))
  writeFileSync(join(other, 'asset.json'), JSON.stringify({ ...layout, role: 'player' }))
}

function writeManifest(changes: Partial<Record<keyof typeof fixture | 'rigConfiguration' | 'creationHeight' | 'targetProfile' | 'targetCamera' | 'sourceCamera' | 'bodySize' | 'goal' | 'shadow' | 'groundY', unknown>> = {}) {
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

it('skips startup recovery when a game directory is absent', () => {
  const missing = join(root, 'missing')
  const file = join(root, 'file')
  const brokenLink = join(root, 'broken-link')
  writeFileSync(file, 'ordinary file')
  symlinkSync(missing, brokenLink, 'dir')
  const paths = [missing, file, brokenLink]
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    expect(() => recoverAssetRegistrations(paths.map(path => ({ path })))).not.toThrow()
    for (const path of paths) {
      expect(recoverAixelImports(path)).toEqual([])
      expect(info).toHaveBeenCalledWith(expect.stringContaining('건너뜁니다'), path)
    }
    expect(info).toHaveBeenCalledTimes(paths.length * 2)
    expect(warn).not.toHaveBeenCalled()
    expect(existsSync(missing)).toBe(false)
    expect(readFileSync(file, 'utf8')).toBe('ordinary file')
  } finally {
    info.mockRestore()
    warn.mockRestore()
  }
})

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
    { name: shortName, title: fixture.name, kind: 'character', detail: '기준 그림', hasPictures: true, aixelManaged: true }
  ])
  expect(getCharacter(game, shortName)).toMatchObject({ ...fixture.rig, motions: [{ sheet: { ...layout.motions.기준그림 } }] })
})

it.each([
  ['biped', 57 / 48],
  ['quadruped', 57 / 96],
  [null, 57 / 48]
] as const)('suggests and saves the first scale for body %s', (body, gameScale) => {
  writeProfileBundle(57, body)

  addExistingPlayer()
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'first-install', suggested: { gameScale } })
  expect(apply(plan)).toMatchObject({ status: 'installed' })
  expect(JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8'))).toMatchObject({ gameScale })
})

/** A library bundle whose game profile sets the reference height; the basis picture draws a 48-row body in a 64-row frame. */
function writeProfileBundle(referenceHeight: number, body: 'biped' | 'quadruped' | null, version?: number) {
  const library = join(root, 'library')
  bundle = join(library, 'exports', fixture.assetId)
  cpSync(fixtureDir, bundle, { recursive: true })
  mkdirSync(join(library, 'profiles'))
  const gameId = 'size-reference'
  writeFileSync(join(library, 'profiles', gameId + '.json'), JSON.stringify({ gameId, version, referenceHeight }))
  writeManifest({ rig: { ...fixture.rig, body }, profile: { gameId, version: 1 } })
}

it.each(['biped', 'quadruped'] as const)('suggests original size for a %s drawn against the current game height', body => {
  expect(saveGameMake(productionSettings(game), 'side', 20, 2)).toEqual({ ok: true })
  writeProfileBundle(40, body, 1)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'first-install', suggested: { gameScale: 1 } })
})

it('uses the creation height when it is recorded, even after the profile changes edition', () => {
  expect(saveGameMake(productionSettings(game), 'side', 20, 2)).toEqual({ ok: true })
  writeProfileBundle(40, 'quadruped', 2)
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 40 / 96 } })
  const profile = { gameId: 'size-reference', version: 1 }
  writeManifest({ profile, bodySize: { measure: 'length', times: 1.5, cells: 60, personHeight: 40 } })
  const digest = readAixelBundle(bundle).hash
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 1 } })
  writeManifest({ profile, bodySize: { measure: 'length', times: 1.5, cells: 72, personHeight: 48 } })
  expect(readAixelBundle(bundle).hash).toBe(digest)
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 40 * 1.5 / 58 } })
})

/** What aixel keeps next to the character: the profile edition it was made with, the 사람 기준 키 included. */
function writeCreationRecord(referenceHeight: number, version = 1, folder = '') {
  const dir = join(root, 'library/assets', fixture.assetId, folder)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'character-request.json'), JSON.stringify({ profile: { gameId: 'size-reference', version, referenceHeight } }))
}

it.each([['aixel-paint', 384], [undefined, 32]] as const)('compares a smooth character of a %s library with the height that library was told', (app, told) => {
  expect(saveGameMake(productionSettings(game), 'side', 16, 2, undefined, 384)).toEqual({ ok: true })
  writeProfileBundle(told, 'biped', 1)
  writeFileSync(join(root, 'library/library.json'), JSON.stringify({ schemaVersion: 1, libraryId: fixture.libraryId, name: 'L', app }))
  const bytes = Buffer.from(JSON.stringify({ ...layout, display: 'smooth' }))
  writeFileSync(join(bundle, 'asset.json'), bytes)
  writeManifest({ profile: { gameId: 'size-reference', version: 1 }, files: { ...fixture.files, 'asset.json': sha256(bytes) } })
  expect(planAixelImport(bundle, game).roleScales?.player.gameScale).toBe(told / 48)
  addExistingPlayer()
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ suggested: { gameScale: 1 } })
  expect(plan.files.find(file => file.images?.bundle)?.images?.bundle?.smooth).toBe(true)
})

it('uses the creation height sent with a Paint character without a target profile', () => {
  expect(saveGameMake(productionSettings(game), 'side', 16, 2, undefined, 384)).toEqual({ ok: true })
  writeProfileBundle(384, 'biped', 1)
  writeFileSync(join(root, 'library/library.json'), JSON.stringify({ schemaVersion: 1, libraryId: fixture.libraryId, name: 'L', app: 'aixel-paint' }))
  const bytes = Buffer.from(JSON.stringify({ ...layout, display: 'smooth' }))
  writeFileSync(join(bundle, 'asset.json'), bytes)
  const profile = { gameId: 'size-reference', version: 1 }
  const files = { ...fixture.files, 'asset.json': sha256(bytes) }
  writeManifest({ profile, files, creationHeight: 256 })
  expect(planAixelImport(bundle, game).roleScales?.other.gameScale).toBe(1.5)
  writeManifest({ profile, files, creationHeight: 0 })
  expect(() => readAixelBundle(realpathSync(bundle))).toThrow('제작 당시 사람 기준 키')
})

it.each(['biped', 'quadruped', null] as const)('W138: keeps the drawn size of a %s when only the profile edition moved on', body => {
  expect(saveGameMake(productionSettings(game), 'side', 16, 2)).toEqual({ ok: true })
  writeProfileBundle(32, body, 7)
  addExistingPlayer()
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: body === 'quadruped' ? 32 / 96 : 32 / 48 },
    scaleWhy: `만들 때 기준 키 기록 없음 · 그림 키 48px를 기준 키 32px${body === 'quadruped' ? '의 절반으로' : '로'} 맞춤` })
  writeCreationRecord(32)
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ suggested: { gameScale: 1 } })
  expect(plan).not.toHaveProperty('scaleWhy')
})

it('W138: scales by the changed reference height, not the drawn height, and says so', () => {
  expect(saveGameMake(productionSettings(game), 'side', 16, 2)).toEqual({ ok: true })
  writeProfileBundle(32, 'biped', 7)
  writeCreationRecord(64)
  addExistingPlayer()
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 0.5 }, scaleWhy: '만들 때 기준 키 64px → 이 게임 32px' })
  // A record of another edition does not describe this bundle.
  writeCreationRecord(32, 2)
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 32 / 48 } })
})

it('W138: reads the record of the bundle\'s own rig configuration', () => {
  expect(saveGameMake(productionSettings(game), 'side', 16, 2)).toEqual({ ok: true })
  writeProfileBundle(32, 'biped', 7)
  writeManifest({ rigConfiguration: 2, profile: { gameId: 'size-reference', version: 1 } })
  writeCreationRecord(64)
  writeCreationRecord(32, 1, 'rig-configurations/2')
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 1 } })
})

it('W138: still sizes a lying body by its length when the reference height changed', () => {
  expect(saveGameMake(productionSettings(game), 'side', 16, 2)).toEqual({ ok: true })
  writeProfileBundle(32, 'quadruped', 7)
  writeManifest({ profile: { gameId: 'size-reference', version: 1 }, bodySize: { measure: 'length', times: 1.5, cells: 72, personHeight: 48 } })
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 32 * 1.5 / 58 }, scaleWhy: '몸길이 58px를 기준 키 32px의 1.5배로 맞춤' })
})

// W75 size 리뷰 1: aixel fits a lying body (물개) by its length, so the game sizes it by that measure and not its height.
it.each([
  [{ measure: 'length', times: 1, cells: 58, personHeight: 48 }, 'quadruped', 57 / 58],
  [{ measure: 'length', times: 2, cells: 96, personHeight: 48 }, null, 57 * 2 / 58],
  [{ measure: 'height', times: 1.5, cells: 72, personHeight: 48 }, null, 57 * 1.5 / 48]
] as const)('W75: suggests the scale that makes the measured side the bundle\'s multiple of the reference height (%o)', (bodySize, body, gameScale) => {
  writeProfileBundle(57, body)
  writeManifest({ rig: { ...fixture.rig, body }, profile: { gameId: 'size-reference', version: 1 }, bodySize })
  addExistingPlayer()
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale } })
})

// W75real2-11: 방에서의 크기 and the 게임 배율 field said 「키 17px」 for a seal sized by its length.
it('W75real2-11: tells the screen that a bundle is sized by its length, and only then', () => {
  writeProfileBundle(57, null)
  expect(planAixelImport(bundle, game).bundleSummary).not.toHaveProperty('measure')
  writeManifest({ profile: { gameId: 'size-reference', version: 1 }, bodySize: { measure: 'height', times: 1.5, cells: 72, personHeight: 48 } })
  expect(planAixelImport(bundle, game).bundleSummary).not.toHaveProperty('measure')
  writeManifest({ profile: { gameId: 'size-reference', version: 1 }, bodySize: { measure: 'length', times: 1, cells: 58, personHeight: 48 } })
  expect(planAixelImport(bundle, game).bundleSummary).toMatchObject({ measure: 'length' })
})

it('W75 두 번째 리뷰: a bundle without bodySize keeps the hash it had before W75, and bodySize changes it', () => {
  // The fixture's hash as game-workbench e50c9319 (before W75) worked it out.
  expect(readAixelBundle(realpathSync(bundle)).hash).toBe('722b10737a7d9a28c75ad6d700d4589a03f0f82f9068d4d236be2411a9d74df3')
  expect(readAixelBundle(realpathSync(bundle))).not.toHaveProperty('bodySize')
  writeManifest({ bodySize: { measure: 'length', times: 1, cells: 58, personHeight: 48 } })
  expect(readAixelBundle(realpathSync(bundle)).hash).not.toBe('722b10737a7d9a28c75ad6d700d4589a03f0f82f9068d4d236be2411a9d74df3')
})

it('W75 두 번째 리뷰 3: a body size without a profile is scaled by the game\'s own reference height', () => {
  expect(saveGameMake(productionSettings(game), 'side', 16, 2)).toEqual({ ok: true })
  writeManifest({ profile: null, bodySize: { measure: 'length', times: 1, cells: 58, personHeight: 48 } })
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 32 / 58 } })
  writeManifest({ profile: null })
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 1 } })
})

it('W75 두 번째 리뷰 7: rejects a changed body size under the same edition', () => {
  importAixelBundle(bundle, game)
  writeManifest({ bodySize: { measure: 'length', times: 1, cells: 58, personHeight: 48 } })
  expect(() => importAixelBundle(bundle, game)).toThrow('같은 묶음에 다른 내용')
})

it('rejects a different rig configuration under the same edition', () => {
  writeManifest({ rigConfiguration: 1 })
  importAixelBundle(bundle, game)
  writeManifest({ rigConfiguration: 2 })
  expect(() => importAixelBundle(bundle, game)).toThrow('같은 묶음에 다른 내용')
  writeManifest({ rigConfiguration: 0 })
  expect(() => importAixelBundle(bundle, game)).toThrow('몸 설정')
})

it('W75: refuses a body size it cannot read', () => {
  writeProfileBundle(57, null)
  writeManifest({ profile: { gameId: 'size-reference', version: 1 }, bodySize: { measure: 'width', times: 1 } })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('bodySize') })
})

it('W58: suggests scale 1 when the body is as tall as the reference height, not the frame', () => {
  writeProfileBundle(48, 'biped')
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 1 } })
})

it('W58: falls back to the frame height when the basis picture is blank', () => {
  const image = PNG.sync.read(readFileSync(join(fixtureDir, png)))
  image.data.fill(0)
  const bytes = PNG.sync.write(image)
  writeProfileBundle(48, 'biped')
  writeFileSync(join(bundle, png), bytes)
  writeManifest({ rig: { ...fixture.rig, body: 'biped' }, profile: { gameId: 'size-reference', version: 1 }, files: { ...fixture.files, [png]: sha256(bytes) } })
  addExistingPlayer()
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { gameScale: 48 / 64 } })
})

it('imports in a copied game while honoring its own migration reservations', () => {
  const planId = '00000000-0000-0000-0000-000000000001'
  const planDir = `.workbench/aixel-migrations/${planId}`
  const pending = {
    version: 1, planId, createdAt: '2026-12-01T00:00:00.000Z', source: { root: realpathSync(game) },
    entries: [{ assetId: fixture.assetId, status: { state: 'pending' },
      source: { destination: { mode: 'registered', registeredDir: destination, makerDir: null } } }]
  }
  const originalPlan = JSON.stringify(pending)
  mkdirSync(join(game, planDir), { recursive: true })
  writeFileSync(join(game, planDir, 'plan.json'), originalPlan)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: migrationBusyText })

  const copy = join(root, 'copied game')
  cpSync(game, copy, { recursive: true })
  game = copy
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'first-install' })
  const damagedDir = join(game, '.workbench/aixel-migrations/00000000-0000-0000-0000-000000000002')
  mkdirSync(damagedDir)
  writeFileSync(join(damagedDir, 'plan.json'), '{')
  const importPlan = planAixelImport(bundle, game)
  expect(importPlan.status).toBe('first-install')

  const localPlan = join(game, planDir, 'plan.json')
  writeFileSync(localPlan, JSON.stringify({ ...pending, source: { root: realpathSync(game) } }))
  expect(apply(importPlan)).toMatchObject({ status: 'failed', why: expect.stringContaining(migrationBusyText) })
  expect(existsSync(join(game, destination))).toBe(false)
  writeFileSync(localPlan, originalPlan)
  expect(apply(importPlan)).toMatchObject({ status: 'installed', dir: destination })
  expect(readFileSync(localPlan, 'utf8')).toBe(originalPlan)
  expect(readFileSync(join(damagedDir, 'plan.json'), 'utf8')).toBe('{')
})

it('installs part positions with their sheet and uses them in proposals until the PNG is replaced', () => {
  const box = { x: 40, y: 20, width: 9, height: 5 }
  const partRig = { version: 1, groundY: 57, weapon: { partId: 'hand_near', tipId: 'weapon' }, frames: [{ parts: [
    { id: 'hand_near', name: '가까운 손', box, pivot: [37, 21], tips: { wrist: [39, 21], weapon: [40, 21] } },
    { id: 'torso', name: '몸통', box: { x: 28, y: 31, width: 16, height: 10 } }
  ] }] }
  const manifest = JSON.stringify({ ...layout, motions: { 기준그림: { ...layout.motions.기준그림, partRig } } })
  writeFileSync(join(bundle, 'asset.json'), manifest)
  writeManifest({ files: { ...fixture.files, 'asset.json': sha256(manifest) } })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const installed = join(game, destination)
  const motion = () => JSON.parse(readFileSync(join(installed, 'asset.json'), 'utf8')).motions.기준그림
  expect(motion()).toMatchObject({ partRig, partRigSheetSha256: fixture.files[png] })

  const skill = newSkill('strike', 'Strike', shortName, '기준그림', 1, 0, 'melee')
  const job = join(game, 'art/make/.animations', sha256(shortName).slice(0, 16), 'old')
  const legacy = join(job, 'parts-rig/body')
  mkdirSync(join(legacy, 'parts'), { recursive: true })
  mkdirSync(join(legacy, 'motions'))
  const put = (path: string, value: object) => writeFileSync(path, JSON.stringify(value))
  put(join(job, 'published.json'), { motion: skill.motion })
  put(join(job, 'request.json'), { motion: skill.motion })
  put(join(job, 'result.json'), { pngSha256: fixture.files[png] })
  put(join(legacy, 'parts/parts.json'), { canvas: [72, 64], base_tag: 'idle', ground_y: 63, symbols: {} })
  put(join(legacy, 'motions/idle.json'), { frames: [{ parts: [{ part: 'old_torso', variant: 'idle', pos: [1, 2] }] }] })
  expect(skillBoxParts(game, skill)).toMatchObject({ ok: true, parts: {
    source: 'rig', attackPart: 'hand_near', hurtPart: 'torso', parts: [{ id: 'hand_near', label: '가까운 손' }, { id: 'torso', label: '몸통' }]
  } })
  // Where each part is drawn, for pressing it on the picture.
  expect(skillBoxParts(game, skill, true)).toMatchObject({ ok: true, parts: { areas: { torso: [{ x: -8, y: -26, width: 16, height: 10 }] } } })
  expect(proposeSkillBoxes(game, { skill })).toEqual({ ok: true, frames: [{ frame: 0,
    attack: { x: 4, y: -37, width: 9, height: 5, groundY: 57 }, hurt: { x: -8, y: -26, width: 16, height: 10, groundY: 57 }, ground: { frame: 0, x: 9, y: 0 }
  }] })

  const image = PNG.sync.read(readFileSync(join(installed, png)))
  image.data.set([48, 25, 100, 255], 0)
  const local = PNG.sync.write(image)
  writeFileSync(join(installed, png), local)
  expect(skillBoxParts(game, skill)).toMatchObject({ ok: true, parts: { source: 'frames' } })
  put(join(job, 'result.json'), { pngSha256: sha256(local) })
  expect(skillBoxParts(game, skill)).toMatchObject({ ok: true, parts: { source: 'rig', attackPart: 'old_torso' } })

  const next = writeEdition2()
  writeManifest({ exportVersion: 2, files: { ...fixture.files, [png]: sha256(next), 'asset.json': sha256(manifest) } })
  const plan = planAixelImport(bundle, game)
  expect(apply(plan, { ['file:' + png]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  expect(readFileSync(join(installed, png))).toEqual(local)
  expect(motion()).not.toHaveProperty('partRig')
  expect(motion()).not.toHaveProperty('partRigSheetSha256')
})

it('keeps weapon identification on install and reopen only while the sheet hash matches', () => {
  const partRig = { version: 1, weapon: { partId: 'sword', tipId: 'weapon' }, frames: [{ parts: [
    { id: 'sword', name: '검', box: { x: 1, y: 1, width: 8, height: 12 }, tips: { weapon: [8, 13] } }
  ] }] }
  const manifest = JSON.stringify({ ...layout, motions: { 기준그림: { ...layout.motions.기준그림, partRig } } })
  writeFileSync(join(bundle, 'asset.json'), manifest)
  writeManifest({ files: { ...fixture.files, 'asset.json': sha256(manifest) } })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const motion = () => getCharacter(game, shortName)?.motions.find(entry => entry.name === '기준그림')
  expect(motion()?.partRig).toEqual(partRig)
  const imagePath = join(game, destination, png)
  const image = PNG.sync.read(readFileSync(imagePath))
  image.data.set([12, 34, 56, 255], 0)
  writeFileSync(imagePath, PNG.sync.write(image))
  expect(motion()?.partRig).toBeUndefined()
})

it('drops only an invalid frame tip or an unknown weapon part', () => {
  const motion = { frameWidth: 72, frameHeight: 64, frameCount: 4, partRig: weaponFixture.partRig }
  const frames = structuredClone(motion.partRig.frames)
  frames[2].parts[0] = { ...frames[2].parts[0], tips: { weapon: [-1, 7] } }
  Object.assign(frames[2].parts[0].tips!, { other: [-4, 80] })
  const rig = parseMotionLayout('attack', { ...motion, partRig: { ...motion.partRig, frames } }).partRig
  expect(rig?.weapon).toEqual({ partId: 'sword', tipId: 'weapon' })
  expect(rig?.frames[2].parts[0].tips?.weapon).toBeUndefined()
  expect(rig?.frames[2].parts[0].tips?.other).toEqual([-4, 80])
  expect(rig?.frames[1].parts[0].tips?.weapon).toEqual([8, 13])
  const bad = parseMotionLayout('attack', { ...motion, partRig: { ...motion.partRig, weapon: { partId: 'missing', tipId: 'weapon' } } }).partRig
  expect(bad?.weapon).toBeUndefined()
  expect(bad?.frames).toEqual(motion.partRig.frames)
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
  expect(JSON.parse(readFileSync(join(game, 'game-assets', shortName, 'asset.json'), 'utf8'))).toMatchObject({ role: 'player', gameScale: 1 })
})

it.each([false, true])('uses the aixel rig summary (rig: %s) and leaves old game parts untouched', hasPartRig => {
  writeSettings(game, { characterDir: 'assets/characters', palette: null, view: 'top' })
  const { picture, bytes } = writeMotionEdition(1, 'attack', 4)
  const { target } = writeMigration(picture, bytes)
  const parts = join(target, '06-parts')
  mkdirSync(parts)
  const oldRig = JSON.stringify({ body: 'custom', slots: [{ name: 'right-hand', part: 'long-sword' }] })
  writeFileSync(join(parts, 'rig.json'), oldRig)
  expect(getCharacter(game, 'old-slime')).toMatchObject({ aixelManaged: true, hasPartRig: false })

  const summary = { body: hasPartRig ? 'biped' : null, weaponPart: false, hasPartRig }
  writeMotionEdition(2, 'attack', 4)
  addBundleFiles({}, { rig: summary })
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  const label = hasPartRig ? '부위 리그 · 두발' : '부위 리그 없음'
  expect(getCharacter(game, 'old-slime')).toMatchObject({ ...summary, aixelManaged: true, summary: expect.stringContaining(label) })
  expect(assetOverview('test', game, () => null).registered).toContainEqual(expect.objectContaining({ name: 'old-slime', rigLabel: label }))
  expect(readFileSync(join(parts, 'rig.json'), 'utf8')).toBe(oldRig)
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
  expect(() => importAixelBundle(bundle, game)).toThrow('같은 묶음에 다른 내용')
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

/** A game received through git has the record and the marker, but not the ignored install journals. */
const dropJournals = () => rmSync(join(game, '.workbench/registration'), { recursive: true })
const compared = () => ({ ...planAixelImport(bundle, game), planHash: null, comparison: null })

it('updates an untouched install from its record and marker when the journal is gone', () => {
  importAixelBundle(bundle, game)
  dropJournals()
  const next = writeEdition2()
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated', from: 1, to: 2 })
  expect(readFileSync(join(game, destination, png))).toEqual(next)
  expect(record()).toMatchObject({ revision: 2, source: { exportVersion: 2 } })
})

it('never overwrites a hand-edited picture without the journal', () => {
  importAixelBundle(bundle, game)
  const picture = join(game, destination, png)
  const edited = PNG.sync.read(readFileSync(picture))
  edited.data.set([10, 20, 30, 255], 0)
  const local = PNG.sync.write(edited)
  writeFileSync(picture, local)
  writeEdition2()
  const withJournal = compared()
  dropJournals()
  expect(compared()).toEqual(withJournal)
  const plan = planAixelImport(bundle, game)
  expect(plan.files).toContainEqual(expect.objectContaining({ path: png, state: 'both-changed', pixels: { game: 1, bundle: 1, overlap: 1 } }))
  expect(() => importAixelBundle(bundle, game)).toThrow('가져오기 화면에서')
  expect(readFileSync(picture)).toEqual(local)
  expect(apply(plan, { ['file:' + png]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  expect(readFileSync(picture)).toEqual(local)
})

it('keeps values set in the game without the journal', () => {
  writeCutEdition(1, ['a', 'b'])
  importAixelBundle(bundle, game)
  editGameAttack({ sound: 'strike', hurtboxes: [{ from: 1, to: 1, box: { x: 0, y: 0, width: 1, height: 1 } }] })
  writeCutEdition(2, ['b', 'a', 'c'])
  const withJournal = compared()
  dropJournals()
  expect(compared()).toEqual(withJournal)
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(gameAttack()).toMatchObject({ frameCount: 3, sound: 'strike', hurtboxes: [{ from: 0, to: 0 }] })
})

it.each([
  ['the marker lists no files', (marker: Json) => { delete marker.files }, undefined],
  ['the marker misses the layout hash', (marker: Json) => { delete (marker.files as Json)['asset.json'] }, undefined],
  ['the marker has another picture hash', (marker: Json) => { (marker.files as Json)[png] = sha256('edited') }, undefined],
  ['the marker lists a file the record does not', (marker: Json) => { (marker.files as Json)['extra.png'] = sha256('extra') }, undefined],
  ['the marker is from another edition', (marker: Json) => { (marker.source as Json).exportVersion = 7 }, undefined],
  ['the record has another picture hash', undefined, (record: Json) => { ((record.files as Json)[png] as Json).sha256 = sha256('edited') }],
  ['an old record has no installed layout', undefined, (record: Json) => { delete record.aixelLayout }],
  ['an old record has no motion IDs', undefined, (record: Json) => { delete record.aixelMotions }]
] as const)('stops a newer edition without the journal when %s', (_, editMarker, editRecord) => {
  importAixelBundle(bundle, game)
  dropJournals()
  const recordFile = join(game, registrationRecordPath(`.workbench/aixel-imports/${fixture.assetId}`))
  const markerFile = join(game, destination, '.workbench-registration')
  if (editMarker) rewrite(markerFile, editMarker)
  if (editRecord) rewrite(recordFile, editRecord)
  writeEdition2()
  expect(() => importAixelBundle(bundle, game)).toThrow('지난 설치 일지를 찾지 못해')
  expect(readFileSync(join(game, destination, png)).equals(readFileSync(join(fixtureDir, png)))).toBe(true)
  expect(record()).toMatchObject({ revision: 1, source: { exportVersion: 1 } })
})

it('stops without the journal when the marker hides an edited layout', () => {
  importAixelBundle(bundle, game)
  dropJournals()
  const layoutFile = join(game, destination, 'asset.json')
  rewrite(layoutFile, layout => { layout.gameScale = 3 })
  rewrite(join(game, destination, '.workbench-registration'), marker => {
    (marker.files as Json)['asset.json'] = sha256(readFileSync(layoutFile))
  })
  writeEdition2()
  expect(() => importAixelBundle(bundle, game)).toThrow('지난 설치 일지를 찾지 못해')
})

it('stops when the journal is there but unfinished, even though the record and marker agree', () => {
  importAixelBundle(bundle, game)
  const [journal] = registrationJournalPaths(game)
  rewrite(join(game, journal), raw => { raw.nextHash = sha256('other') })
  writeEdition2()
  expect(() => importAixelBundle(bundle, game)).toThrow('지난 설치 일지를 찾지 못해')
})

type Json = Record<string, unknown>
function rewrite(path: string, edit: (raw: Json) => void) {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Json
  edit(raw)
  writeFileSync(path, JSON.stringify(raw))
}

it('stops an older edition after a newer one', () => {
  writeEdition2()
  importAixelBundle(bundle, game)
  writeManifest()
  writeFileSync(join(bundle, png), readFileSync(join(fixtureDir, png)))
  expect(() => importAixelBundle(bundle, game)).toThrow('게임에 2번째 묶음이 이미 들어 있습니다.')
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

it('keeps the recorded game picture byte-for-byte after an editor saves in place', () => {
  const published = readFileSync(join(bundle, png))
  importAixelBundle(bundle, game)
  const journalPath = [...registrationJournalPaths(game)][0]
  const work = dirname(join(game, journalPath))
  const journal: { files: { path: string }[] } = JSON.parse(readFileSync(join(game, journalPath), 'utf8'))
  const staged = join(work, 'staged', String(journal.files.findIndex(({ path }) => path === png)))
  const baseline = join(game, '.workbench/aixel-imports', fixture.assetId, 'pictures', sha256(published) + '.png')
  const live = join(game, destination, png)
  const edited = writeEdition2()
  writeFileSync(live, edited)
  expect(readFileSync(staged)).toEqual(published)
  expect(readFileSync(baseline)).toEqual(published)
  expect(statSync(live).nlink).toBe(1)
})

it('finishes a committed import when a private publication link has already been cleaned up', () => {
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === 'after-commit') throw new Error('interrupted')
  })).toThrow('interrupted')
  const work = dirname(join(game, [...registrationJournalPaths(game)][0]))
  const staged = join(work, 'staged')
  const publication = readdirSync(staged).find(name => name.startsWith('publish-'))
  if (!publication) throw new Error('missing publication')
  rmSync(join(staged, publication))
  expect(recoverAixelImports(game)).toEqual([{ assetId: fixture.assetId, state: 'complete' }])
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'already-installed' })
  expect(statSync(join(game, destination, png)).nlink).toBe(1)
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

it('suggests a role only on the first install and ignores the goal in the bundle digest', () => {
  const waiting = planAixelImport(bundle, game)
  expect(waiting).toMatchObject({ suggested: { role: 'player' }, roleWhy: 'aixel 목표 모름 · 게임에 주인공 없음' })
  const digest = readAixelBundle(bundle).hash
  writeManifest({ goal: 'unknown' })
  expect(planAixelImport(bundle, game).roleWhy).toBe('aixel 목표 모름 · 게임에 주인공 없음')
  writeManifest({ goal: 'move' })
  expect(readAixelBundle(bundle).hash).toBe(digest)
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { role: 'player' }, roleWhy: 'aixel 목표 움직임까지 · 걷기 없음 · 게임에 주인공 없음' })

  writeMotionEdition(1, 'walk', 2)
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8'))
  writeManifest({ ...manifest, goal: 'stand' })
  expect(planAixelImport(bundle, game)).toMatchObject({ suggested: { role: 'player' }, roleWhy: 'aixel 목표 서 있기만 · 게임에 주인공 없음' })
  addExistingPlayer()
  expect(planAixelImport(bundle, game).suggested?.role).toBe('enemy')
  writeManifest({ ...manifest, goal: 'move' })
  expect(planAixelImport(bundle, game)).toMatchObject({
    suggested: { role: 'player' }, roleWhy: 'aixel 목표 움직임까지 · 걷기 있음 · 게임에 주인공 1명 있음'
  })
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  expect(JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8')).role).toBe('player')
  writeManifest({ ...manifest, goal: 'stand' })
  const installed = planAixelImport(bundle, game)
  expect(installed).toMatchObject({ status: 'same', suggested: null, gameKeeps: { role: 'player' } })
  expect(installed).not.toHaveProperty('roleWhy')
})

it('applies character display changes even when the sheet stays the same', () => {
  const send = (exportVersion: number, display?: string) => {
    const bytes = Buffer.from(JSON.stringify({ ...layout, display }))
    writeFileSync(join(bundle, 'asset.json'), bytes)
    writeManifest({ exportVersion, files: { ...fixture.files, 'asset.json': sha256(bytes) } })
  }
  const installed = join(game, destination, 'asset.json')
  send(1, 'linear')
  expect(() => readAixelBundle(bundle)).toThrow('display')
  send(1, 'smooth')
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  expect(JSON.parse(readFileSync(installed, 'utf8')).display).toBe('smooth')
  for (const [i, value] of ['pixel', 'smooth', undefined].entries()) {
    send(i + 2, value)
    expect(planAixelImport(bundle, game).notes).toEqual([expect.stringContaining(value === 'smooth' ? '도트에서 매끈한 그림으로' : '매끈한 그림에서 도트로')])
    expect(importAixelBundle(bundle, game).status).toBe('updated')
    expect(JSON.parse(readFileSync(installed, 'utf8')).display).toBe(value === 'smooth' ? value : undefined)
  }
})

it('keeps the bundle digest when the baked hint changes and installs or clears the hint on newer editions', () => {
  expect(planAixelImport(bundle, game).shadowChange).toBeUndefined()
  const digest = readAixelBundle(bundle).hash
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  writeManifest({ shadow: 'baked' })
  expect(readAixelBundle(bundle)).toMatchObject({ bakedShadow: true, hash: digest })
  expect(planAixelImport(bundle, game).status).toBe('same')
  expect(planAixelImport(bundle, game).shadowChange).toBeUndefined()
  const installed = join(game, destination, 'asset.json')
  writeManifest({ shadow: 'baked', exportVersion: 2 })
  expect(planAixelImport(bundle, game).shadowChange).toContain('이번 묶음에만')
  expect(importAixelBundle(bundle, game).status).toBe('updated')
  expect(JSON.parse(readFileSync(installed, 'utf8')).bakedShadow).toBe(true)
  writeManifest({ exportVersion: 3 })
  expect(planAixelImport(bundle, game).shadowChange).toContain('게임 쪽에만')
  expect(importAixelBundle(bundle, game).status).toBe('updated')
  expect(JSON.parse(readFileSync(installed, 'utf8'))).not.toHaveProperty('bakedShadow')
})

it.each([true, false])('locks edited game pixels when a newer edition changes bakedShadow to %s', baked => {
  if (!baked) writeManifest({ shadow: 'baked' })
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const dir = join(game, destination)
  const path = join(dir, png)
  const image = PNG.sync.read(readFileSync(path))
  image.data.set([10, 20, 30, 255], 0)
  const local = PNG.sync.write(image)
  writeFileSync(path, local)
  const next = writeEdition2()
  writeManifest({ exportVersion: 2, shadow: baked ? 'baked' : undefined, files: { ...fixture.files, [png]: sha256(next) } })

  const plan = planAixelImport(bundle, game)
  const id = 'file:' + png
  expect(plan.choices).toContainEqual(expect.objectContaining({ id,
    keepGameDisabledReason: expect.stringContaining('발밑 그림자가 있는 그림과 없는 그림을 섞을 수 없습니다') }))
  expect(apply(plan, { [id]: { kind: 'file', pick: 'keep-game' } }).status).not.toBe('updated')
  expect(readFileSync(path)).toEqual(local)
  expect(apply(plan, { [id]: { kind: 'file', pick: 'take-bundle' } }).status).toBe('updated')
  expect(readFileSync(path)).toEqual(next)
  const installed = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
  expect(installed.bakedShadow).toBe(baked ? true : undefined)
})

it.each([
  { shadow: 'baked', row: 'manifest', height: 53 },
  { shadow: 'baked', row: 'direction', baseY: 17, height: 8 },
  { shadow: 'baked', row: 'motion', height: 8 },
  { shadow: 'baked', row: 'rig', height: 8 },
  { shadow: 'baked', row: undefined, height: 53 },
  { shadow: undefined, row: 'direction', baseY: 17, height: 53 },
  { shadow: 'baked', row: 'motion', baseY: 22, height: 8 },
  { shadow: 'baked', row: 'rig', baseY: 22, height: 8 },
  { shadow: undefined, row: 'motion', baseY: 22, height: 53 }
])('first scale measures $height rows with shadow $shadow, source $row and base direction $baseY', ({ shadow, row, baseY, height }) => {
  writeProfileBundle(57, 'biped')
  const image = new PNG({ width: 72, height: 64 })
  for (const y of [10, 17, 22, 62]) image.data[(72 * y) * 4 + 3] = 255
  const bytes = PNG.sync.write(image)
  const asset = Buffer.from(JSON.stringify({ ...layout,
    ...(baseY !== undefined && { directions: { set: 'top-down', base: 's', drawn: ['s'], flip: {}, groundY: { s: baseY } } }),
    motions: { 기준그림: { ...layout.motions.기준그림,
      ...(row === 'motion' && { directionGroundY: 17 }),
      ...(row === 'rig' && { partRig: { version: 1, groundY: 17,
        frames: [{ parts: [{ id: 'body', name: '몸', box: { x: 0, y: 10, width: 1, height: 8 } }] }] } })
    } }
  }))
  writeFileSync(join(bundle, png), bytes)
  writeFileSync(join(bundle, 'asset.json'), asset)
  writeManifest({ shadow, ...(row === 'manifest' && { groundY: 17 }), profile: { gameId: 'size-reference', version: 1 },
    ...(baseY !== undefined && { version: 2, motions: { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] } } }),
    files: { ...fixture.files, [png]: sha256(bytes), 'asset.json': sha256(asset) } })
  addExistingPlayer()
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'first-install', suggested: { gameScale: 57 / height } })
  expect(plan.bundleSummary.bodyHeight).toBe(height === 8 ? height : undefined)
  if (baseY === undefined) return
  expect(apply(plan)).toMatchObject({ status: 'installed' })
  const basis = JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8')).motions.기준그림
  expect(basis.directionGroundY).toBe(shadow === 'baked' && row === 'motion' ? 17 : baseY)
  if (row === 'rig') expect(basis.partRig.groundY).toBe(17)
})

it('describes the game motion and idle fallback for side, top and quarter views', () => {
  const idle = { name: '서 있기' }
  const topPicture = { name: '기준그림-e', of: '기준그림', dir: 'e' as const }
  const quarterPicture = { name: '기준그림-ne', of: '기준그림', dir: 'ne' as const }
  const topIdle = { name: 'stand-n', of: idle.name, dir: 'n' as const }
  const motions = [idle, topIdle, topPicture, quarterPicture, { name: 'walk' }]
  const top: CharacterDirections = { set: 'top-down', base: 's', drawn: ['s', 'e', 'n'], flip: { w: 'e' } }
  const quarter: CharacterDirections = { set: 'quarter', base: 'se', drawn: ['se', 'ne'], flip: { sw: 'se', nw: 'ne' } }
  expect(idleMotion(motions, top, 'e')).toBe(topPicture)
  expect(idleMotion(motions, top, 'n')).toBe(topIdle)
  expect(idleMotion(motions, quarter, 'nw')).toBe(quarterPicture)
  expect(idleMotion(motions, quarter, 'sw')).toBe(idle)
  expect(gameConnection(motions)).toBe('대기 서 있기 · 이동 없음(기준 그림) · 공격은 스킬에서 정함')
  const names = { ...CHARACTER_MOTION_DEFAULTS, move: 'walk', attack: idle.name }
  expect(gameConnection(motions, undefined, names)).toBe('대기 서 있기 · 이동 walk · 공격 서 있기')
  expect(gameConnection([...motions, { name: '뛰기' }], top, undefined, true)).toContain('이동 뛰기')
  expect(gameConnection(motions, top, names)).toContain('공격 서 있기 s n · e는 s로 대신 · w는 s 뒤집기')
  expect(gameConnection(motions, top)).toContain('대기 서 있기 s n · e는 기준그림-e · w는 기준그림-e 뒤집기')
  expect(gameConnection(motions, top, names)).toContain('이동 walk s · e는 s로 대신 · n은 s로 대신 · w는 s 뒤집기')
  expect(gameConnection(motions, quarter)).toContain('대기 서 있기 se · ne는 기준그림-ne · sw는 se 뒤집기 · nw는 기준그림-ne 뒤집기')
  const four: CharacterDirections = { ...quarter, drawn: ['se', 'ne', 'sw', 'nw'], flip: {} }
  const farWalk = { name: 'walk-back', of: 'walk', dir: 'ne' as const }
  const leftWalk = { name: 'walk-left', of: 'walk', dir: 'nw' as const }
  expect(gameConnection([...motions, farWalk], four, names)).toContain('이동 walk se ne · sw는 se 뒤집기 · nw는 ne 뒤집기')
  expect(gameConnection([...motions, leftWalk], four, names)).toContain('이동 walk se nw · ne는 nw 뒤집기 · sw는 se 뒤집기')
  expect(gameConnection([...motions, farWalk, leftWalk], four, names)).toContain('이동 walk se ne nw · sw는 se 뒤집기')
  const bothSides: CharacterDirections = { ...top, drawn: ['s', 'e', 'n', 'w'], flip: {} }
  const westPicture = { name: '기준그림-w', of: '기준그림', dir: 'w' as const }
  const eastWalk = { name: 'walk-east', of: 'walk', dir: 'e' as const }
  const westWalk = { name: 'walk-west', of: 'walk', dir: 'w' as const }
  expect(idleMotion([...motions, westPicture], bothSides, 'w')).toBe(westPicture)
  const eastIdle = { name: 'stand-e', of: idle.name, dir: 'e' as const }
  expect(idleMotion([...motions, westPicture, eastIdle], bothSides, 'w')).toBe(eastIdle)
  expect(gameConnection([...motions, westPicture, eastIdle], bothSides)).toContain('대기 서 있기 s e n · w는 e 뒤집기')
  expect(gameConnection([...motions, eastWalk], bothSides, names)).toContain('이동 walk s e · n은 s로 대신 · w는 e 뒤집기')
  expect(gameConnection([...motions, westWalk], bothSides, names)).toContain('이동 walk s w · e는 w 뒤집기 · n은 s로 대신')
})

function apply(plan: AixelImportPlan, answers: AixelImportApply['answers'] = {}) {
  return applyAixelImport(game, { bundle: plan.bundle, planHash: plan.planHash, comparison: plan.comparison, rejoins: plan.rejoins, answers, gameValues: plan.suggested ?? undefined })
}

function sendStrike(version: number, hit: number | null, firstMs = 70, reach = 20, smooth = false) {
  const image = new PNG({ width: 64 * 5, height: 16 })
  image.data.fill(0)
  for (let cut = 0; cut < 5; cut++) for (let y = 0; y < 16; y++) for (let x = 26; x < 32 + (cut === hit ? reach : 10); x++) {
    image.data[4 * (image.width * y + cut * 64 + x) + 3] = 255
  }
  const motion = { frameWidth: 64, frameHeight: 16, frameCount: 5, durations: [firstMs, 60, 80, 50, 60],
    frameIntents: Array.from({ length: 5 }, (_, i) => ({ intent: i === hit ? '타격' : '준비', next: '다음' })) }
  const bytes = JSON.stringify({ ...layout, ...(smooth && { display: 'smooth' }), motions: { ...layout.motions, attack: motion } })
  const strip = PNG.sync.write(image)
  writeFileSync(join(bundle, 'attack.png'), strip)
  writeFileSync(join(bundle, 'asset.json'), bytes)
  writeManifest({ exportVersion: version, motions: { ...fixture.motions, attack: { motionId: attackId } },
    files: { ...fixture.files, 'attack.png': sha256(strip), 'asset.json': sha256(bytes) } })
}

function strikeSkill(kind: 'melee' | 'projectile' | 'dash' | 'area' = 'melee') {
  const path = skillFile()
  const skill = newSkill('slime-strike', '별', shortName, 'attack', 5, 3, kind)
  if (kind === 'melee') skill.hitboxes![0].box = { x: 3, y: -7, width: 15, height: 9 }
  writeFileSync(path, JSON.stringify(skillDefinition(skill)))
  return path
}

it.each([[22, false], [31, true]] as const)('warns only for a large change of reach to %ipx and keeps the custom box', (reach, warn) => {
  sendStrike(1, 3)
  const first = planAixelImport(bundle, game)
  applyAixelImport(game, { bundle, planHash: first.planHash, answers: {}, gameValues: { ...first.suggested!, gameScale: 1 } })
  const path = strikeSkill()
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  sendStrike(2, 3, 70, reach)
  const plan = planAixelImport(bundle, game)
  expect(!!plan.notes?.some(note => note.includes('그림과 상자가 다릅니다'))).toBe(warn)
  expect(applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {} }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(saved)
})

it.each([false, true])('offers the strike and a custom reach separately, smooth=%s', smooth => {
  sendStrike(1, 3, 70, 20, smooth)
  // Compare reach at the same scale, independent of the first-install suggestion.
  const first = planAixelImport(bundle, game)
  expect(applyAixelImport(game, { bundle, planHash: first.planHash, answers: {},
    gameValues: { ...first.suggested!, gameScale: 1 } }).status).toBe('installed')
  const path = strikeSkill()
  sendStrike(2, 1, 70, 26, smooth)
  const plan = planAixelImport(bundle, game)
  const [strike] = plan.motions.flatMap(m => m.strikes ?? [])
  expect(strike).toMatchObject({ before: { frame: 3, ms: 210 }, after: { frame: 1, ms: 70 },
    range: { custom: true, before: 18, after: smooth ? 31 : 26 } })
  expect(applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {},
    strikes: { [strike.id]: { timing: true, range: true } } }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ hitFrame: 1, activeStart: 1, activeEnd: 1,
    hitboxes: [{ from: 1, to: 1, box: { x: 3, y: -7, width: smooth ? 28 : 23, height: 9 } }] })
})

it('preserves a box time when Paint shortens its cut below the saved limit and lengthens it again', () => {
  sendStrike(1, 0, 240)
  importAixelBundle(bundle, game)
  const path = skillFile()
  const skill = newSkill('slime-strike', '별', shortName, 'attack', 5, 0, 'melee')
  skill.hitboxes![0].hitMs = 100
  const bytes = JSON.stringify(skillDefinition(skill))
  writeFileSync(path, bytes)
  for (const [version, ms] of [[2, 70], [3, 240]]) {
    sendStrike(version, 0, ms)
    const plan = planAixelImport(bundle, game)
    expect(applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {} }).status).toBe('updated')
    expect(readFileSync(path, 'utf8')).toBe(bytes)
  }
})

it('tells the time a shortened box really hits when a cut changes', () => {
  const raw = { hitFrame: 1, activeStart: 1, activeEnd: 1, hitboxes: [{ from: 1, to: 1, hitMs: 100 }] }
  const boxes = (after: number[]) => movedSkillTimes({ path: '', id: 's', raw, motion: 'm', name: '별' }, frame => frame, [60, 240, 60], after).filter(({ label }) => label.startsWith('타격 영역'))
  expect(boxes([60, 180, 60])).toEqual([])
  expect(boxes([60, 70, 60])).toEqual([{ label: '타격 영역 1 · 별', game: [60, 160], bundle: [60, 130] }])
})

it('keeps the original skill bytes without a pick and ignores a sheet with no strike', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill()
  const original = readFileSync(path)
  sendStrike(2, 1, 80, 25)
  expect(apply(planAixelImport(bundle, game)).status).toBe('updated')
  expect(readFileSync(path)).toEqual(original)
  sendStrike(3, null)
  expect(planAixelImport(bundle, game).motions.flatMap(m => m.strikes ?? [])).toEqual([])
})

it('keeps a locally touched-up strike picture when only the timing is sent again', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  strikeSkill()
  const path = join(game, destination, 'attack.png')
  const image = PNG.sync.read(readFileSync(path))
  image.data[26 * 4] = 200
  const edited = PNG.sync.write(image)
  writeFileSync(path, edited)
  sendStrike(2, 3, 110)
  const plan = planAixelImport(bundle, game)
  expect(plan.motions.find(m => m.bundleName === 'attack')).toMatchObject({
    keepsStrikePicture: true, strikes: [{ before: { ms: 210 }, after: { ms: 250 } }]
  })
  expect(apply(plan).status).toBe('updated')
  expect(readFileSync(path)).toEqual(edited)
})

it('shows a timing-only change and moves the projectile launch when chosen', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill('projectile')
  sendStrike(2, 3, 100)
  const timed = planAixelImport(bundle, game)
  expect(timed.motions.flatMap(m => m.strikes ?? [])).toMatchObject([{ before: { ms: 210 }, after: { ms: 240 } }])
  expect(apply(timed).status).toBe('updated')
  sendStrike(3, 1, 100, 26)
  const plan = planAixelImport(bundle, game)
  const [strike] = plan.motions.flatMap(m => m.strikes ?? [])
  expect(strike.range).toBeUndefined()
  expect(applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {},
    strikes: { [strike.id]: { timing: true } } }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ hitFrame: 1, activeStart: 1, activeEnd: 1, hitboxes: [] })
})

it('keeps picks local to each skill and does not ask again for an installed edition', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill()
  const dir = join(game, 'assets/skills/shot')
  mkdirSync(dir, { recursive: true })
  const shot = join(dir, 'skill.json')
  writeFileSync(shot, JSON.stringify(skillDefinition(newSkill('shot', '발사', shortName, 'attack', 5, 3, 'projectile'))))
  sendStrike(2, 1, 70, 26)
  const plan = planAixelImport(bundle, game)
  const cards = plan.motions.flatMap(m => m.strikes ?? [])
  expect(cards.map(s => s.id).sort()).toEqual(['shot', 'slime-strike'])
  expect(cards.find(s => s.kind === 'projectile')?.boxes).toEqual([])
  expect(applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {},
    strikes: { 'slime-strike': { range: true }, shot: { timing: true } } }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ hitFrame: 3, hitboxes: [{ from: 3, box: { width: 23 } }] })
  expect(JSON.parse(readFileSync(shot, 'utf8'))).toMatchObject({ activeStart: 1, hitboxes: [] })
  expect(planAixelImport(bundle, game).motions.flatMap(m => m.strikes ?? [])).toEqual([])
  sendStrike(3, 1, 70, 26)
  expect(planAixelImport(bundle, game).motions.flatMap(m => m.strikes ?? [])).toEqual([])
})

it('restores the skill and its picture together if the update stops before commit', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill()
  const snapshot = () => [path, join(game, destination, 'attack.png'), join(game, destination, 'asset.json')].map(p => readFileSync(p))
  const previous = snapshot()
  sendStrike(2, 1, 70, 26)
  const plan = planAixelImport(bundle, game)
  let published: number | undefined
  const run = registration.executeRegistration
  const cut = vi.spyOn(registration, 'executeRegistration').mockImplementationOnce((root, tx) => run(root, tx, point => {
    if (point !== 'after-publish') return
    published = JSON.parse(readFileSync(path, 'utf8')).hitFrame
    throw new Error('interrupted')
  }))
  try {
    applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {}, strikes: { 'slime-strike': { timing: true, range: true } } })
    expect(published).toBe(1)
    expect(snapshot()).toEqual(previous)
  } finally { cut.mockRestore() }
})

/** Edits the bundle written by sendStrike, with cut IDs or other motion fields. */
function resendStrike(cuts: string[] | null, change: (motion: Record<string, unknown>, sheet: Record<string, unknown>) => void = () => {}) {
  const sheet = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
  change(sheet.motions.attack, sheet)
  const bytes = JSON.stringify(sheet)
  writeFileSync(join(bundle, 'asset.json'), bytes)
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8'))
  if (cuts) Object.assign(manifest, { version: 2, motions: { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] }, attack: { motionId: attackId, cutIds: cuts } } })
  manifest.files['asset.json'] = sha256(bytes)
  writeFileSync(join(bundle, 'export.json'), JSON.stringify(manifest))
}
const strikesOf = (plan: AixelImportPlan) => plan.motions.flatMap(m => m.strikes ?? [])
const pickStrike = (plan: AixelImportPlan, pick: { timing?: boolean; range?: boolean; warning?: boolean }) =>
  applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {}, strikes: { 'slime-strike': pick } })
const intents = (...hits: number[]) => Array.from({ length: 5 }, (_, i) => ({ intent: hits.includes(i) ? '타격' : '준비', next: '다음' }))

it('W299: counts the strike from where the cut IDs move the skill, and moves it once', () => {
  sendStrike(1, 3)
  resendStrike(['a', 'b', 'c', 'd', 'e'])
  importAixelBundle(bundle, game)
  const path = strikeSkill()
  // Cut d, the old strike, is now the second; the strike note is on the fourth again.
  sendStrike(2, 3)
  resendStrike(['a', 'd', 'b', 'c', 'e'])
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)).toMatchObject([{ skillFrame: 1, follows: true, after: { frame: 3 } }])
  expect(pickStrike(plan, { timing: true }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ hitFrame: 3, activeStart: 3, activeEnd: 3, hitboxes: [{ from: 3, to: 3 }] })
})

it('W299: shows the followed cut, not a second move, when the strike note went with its picture', () => {
  sendStrike(1, 3)
  resendStrike(['a', 'b', 'c', 'd', 'e'])
  importAixelBundle(bundle, game)
  const path = strikeSkill()
  sendStrike(2, 1)
  resendStrike(['a', 'd', 'b', 'c', 'e'])
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)).toMatchObject([{ skillFrame: 1, follows: true, after: { frame: 1 } }])
  expect(pickStrike(plan, { timing: true }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ hitFrame: 1, hitboxes: [{ from: 1, to: 1 }] })
})

it('W299: changes only the box that ends the reach on the hit cut', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill()
  const skill = JSON.parse(readFileSync(path, 'utf8'))
  const [first] = skill.hitboxes
  Object.assign(skill, { activeEnd: 4, hitboxes: [first,
    { ...first, id: 'back', box: { x: -20, y: -7, width: 12, height: 9 } },
    { ...first, id: 'late', from: 4, to: 4, group: 2, box: { x: 30, y: -7, width: 10, height: 9 } }] })
  writeFileSync(path, JSON.stringify(skill))
  sendStrike(2, 3, 70, 26)
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)).toMatchObject([{ range: { before: 18, after: 26, custom: true } }])
  expect(pickStrike(plan, { range: true }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8')).hitboxes.map((b: { box: { x: number; width: number } }) => [b.box.x, b.box.width]))
    .toEqual([[3, 23], [-20, 12], [30, 10]])
})

it('W299: matches the skill of a second strike with the second strike', () => {
  sendStrike(1, 3)
  resendStrike(null, motion => { motion.frameIntents = intents(1, 3) })
  importAixelBundle(bundle, game)
  strikeSkill()
  sendStrike(2, 3)
  resendStrike(null, motion => { motion.frameIntents = intents(0, 2) })
  expect(strikesOf(planAixelImport(bundle, game))).toMatchObject([{ before: { frame: 3 }, after: { frame: 2 }, skillFrame: 3 }])
})

it('W299: carries what hangs on the launch cut, and the place the shot leaves from', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill('projectile')
  const skill = JSON.parse(readFileSync(path, 'utf8'))
  const effect = { effect: 'puff', at: 'frame', frame: 3, when: 'always', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 1, flip: false }
  Object.assign(skill, { activeEnd: 4, hitFrame: 4, effects: [effect, { ...effect, frame: 0 }],
    sounds: [{ sound: 'pop', at: 'frame', frame: 3, when: 'always', volume: 80 }],
    anchors: { muzzle: [{ frame: 3, x: 12, y: -9 }] }, motionEvents: [{ id: 'release', frame: 3, anchor: 'muzzle' }] })
  skill.combat.delivery.origin = 'muzzle'
  writeFileSync(path, JSON.stringify(skill))
  sendStrike(2, 1)
  const plan = planAixelImport(bundle, game)
  expect(pickStrike(plan, { timing: true }).status).toBe('updated')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  expect(saved).toMatchObject({ activeStart: 1, hitFrame: 1, activeEnd: 2, effects: [{ frame: 1 }, { frame: 0 }], sounds: [{ frame: 1 }],
    motionEvents: [{ frame: 1 }], anchors: { muzzle: [{ frame: 1, x: 12, y: -9 }, { frame: 3, x: 12, y: -9 }] } })
  expect(parseSkill(saved).ok).toBe(true)
})

it('W299: offers no reach read from a picture that faces the screen', () => {
  const facing = (_: unknown, sheet: Record<string, unknown>) => { sheet.directions = { set: 'top-down', base: 's', drawn: ['s'], flip: {} } }
  sendStrike(1, 3)
  resendStrike(['a', 'b', 'c', 'd', 'e'], facing)
  importAixelBundle(bundle, game)
  strikeSkill()
  sendStrike(2, 3, 90, 26)
  resendStrike(['a', 'b', 'c', 'd', 'e'], facing)
  const [strike] = strikesOf(planAixelImport(bundle, game))
  expect(strike).toMatchObject({ before: { ms: 210 }, after: { ms: 230 } })
  expect(strike.range).toBeUndefined()
})

it.each([1, 2] as const)('W299: measures an old-format skill at the character scale %s in the combat view', scale => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const asset = join(game, destination, 'asset.json')
  writeFileSync(asset, JSON.stringify({ ...JSON.parse(readFileSync(asset, 'utf8')), gameScale: scale }))
  writeSettings(game, { ...readSettings(game), view: 'top' })
  const path = skillFile()
  writeFileSync(path, JSON.stringify({ ...newSkill('slime-strike', '별', shortName, 'attack', 5, 3), hitbox: { x: 2, y: -10, width: 20 * scale - 2, height: 8 } }))
  sendStrike(2, 3, 70, 26)
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)).toMatchObject([{ scale, boxes: [{ y: -4 }], range: { before: 20 * scale, after: 26 * scale } }])
  expect(pickStrike(plan, { range: true }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8')).hitbox).toEqual({ x: 2, y: -10, width: 26 * scale - 2, height: 8 })
})

it('W299: tells where a strike left as it was can be changed later', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  strikeSkill()
  sendStrike(2, 1, 70, 26)
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ kept: expect.arrayContaining([
    '별 스킬의 타격 4컷(새 그림은 2컷), 공격 범위 18px(새 그림은 26px) · 스킬 화면에서 맞출 수 있습니다.']) })
})

function skillFile() {
  const path = join(game, 'assets/skills/slime-strike')
  mkdirSync(path, { recursive: true })
  return join(path, 'skill.json')
}

it('names the earlier character registration when two first previews overlap', () => {
  const earlier = join(root, 'earlier')
  cpSync(fixtureDir, earlier, { recursive: true })
  writeFileSync(join(earlier, 'export.json'), JSON.stringify({
    ...fixture, assetId: '737ba706-195e-4b09-a72d-913d135fa888', name: '먼저 등록한 캐릭터'
  }))
  const plan = planAixelImport(bundle, game)
  const registered = importAixelBundle(earlier, game)
  expect(registered.status).toBe('installed')
  const stale = applyAixelImport(game, { bundle, planHash: plan.planHash, comparison: plan.comparison, answers: {}, gameValues: plan.suggested! })
  expect(stale).toMatchObject({ status: 'stale', why: expect.stringContaining(registered.dir + '/asset.json') })
  expect(existsSync(join(game, destination))).toBe(false)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
})

it('rejects a plan when the game file changes after preview', () => {
  importAixelBundle(bundle, game)
  writeEdition2()
  const plan = planAixelImport(bundle, game)
  writeFileSync(join(game, destination, 'asset.json'), JSON.stringify({ ...layout, role: 'boss' }))
  expect(apply(plan)).toMatchObject({ status: 'stale', gameChanged: true, why: expect.stringContaining(destination + '/asset.json 변경') })
  expect(record()).toHaveProperty('revision', 1)
})

it.each(['after-probe-link', 'after-originals', 'after-publish', 'after-commit'] as const)(
  'recovers a renamed motion and its skill together after an interruption at %s', phase => {
    const { picture } = writeMotionEdition(1, 'attack', 4)
    importAixelBundle(bundle, game)
    const skill = skillFile()
    writeFileSync(skill, JSON.stringify({ version: 1, character: shortName, motion: 'attack', hitFrame: 3 }))
    const settings = join(game, 'workbench-characters.json')
    const moves = (motion: string) => ({ version: 1, characters: { [shortName]: { hp: 7, motions: { move: motion } } } })
    writeFileSync(settings, JSON.stringify(moves('attack')))
    const judgments = join(game, '.workbench/judgments.json')
    const speeds = (motion: string) => ({ version: 1, fps: { [shortName + '/' + motion]: 17, 'other/attack': 8 }, gym: { test: [] } })
    writeFileSync(judgments, JSON.stringify(speeds('attack')))
    const file = motionRoom('yard', 'attack')
    const old = JSON.parse(readFileSync(file, 'utf8'))
    const draft = join(game, keepRoomDraft(game, 'yard', '12345678-1234-1234-1234-123456789012', { ...old, seed: 1 }, old))
    const effects = join(game, destination, 'asset-effects.json')
    writeFileSync(effects, JSON.stringify({ version: 1, targets: { attack: [] } }))
    const normal = readFileSync(join(game, destination, 'attack.png'))
    writeFileSync(join(game, destination, 'attack_n.png'), normal)
    const broken = motionRoom('broken', 'attack')
    writeFileSync(broken, '{')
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
    expect(JSON.parse(readFileSync(file, 'utf8')).actors[0].idleMotion).toBe(committed ? 'slash' : 'attack')
    expect(JSON.parse(readFileSync(draft, 'utf8')).placement.actors[0].idleMotion).toBe(committed ? 'slash' : 'attack')
    expect(Object.keys(JSON.parse(readFileSync(effects, 'utf8')).targets)).toEqual([committed ? 'slash' : 'attack'])
    expect(JSON.parse(readFileSync(judgments, 'utf8'))).toEqual(speeds(committed ? 'slash' : 'attack'))
    expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual(moves(committed ? 'slash' : 'attack'))
    expect(existsSync(join(game, destination, 'attack.png'))).toBe(!committed)
    expect(existsSync(join(game, destination, 'slash.png'))).toBe(committed)
    expect(readFileSync(join(game, destination, committed ? 'slash_n.png' : 'attack_n.png'))).toEqual(normal)
    expect(existsSync(join(game, destination, committed ? 'attack_n.png' : 'slash_n.png'))).toBe(false)
    expect(readFileSync(broken, 'utf8')).toBe('{')
    expect(importAixelBundle(bundle, game)).toMatchObject({ status: phase === 'after-commit' ? 'already-installed' : 'updated' })
    expect(JSON.parse(readFileSync(skill, 'utf8'))).toMatchObject({ motion: 'slash', hitFrame: 3 })
    expect(existsSync(join(game, destination, 'attack.png'))).toBe(false)
    expect(readFileSync(join(game, destination, 'slash.png'))).toEqual(picture)
  }
)

function motionRoom(name: string, idleMotion: string, asset = shortName) {
  const file = join(game, 'art/make', name, '05-map/placement.json')
  mkdirSync(dirname(file), { recursive: true })
  const after = { speakerIdle: idleMotion, hero: { asset, idle: idleMotion, move: idleMotion } }
  const row = { line: '안녕', motion: idleMotion, speakerMotion: idleMotion, heroMotion: idleMotion, after }
  const actors = [{ tag: 'player', asset, idleMotion },
    { tag: 'npc', asset: 'other', idleMotion, talk: { face: asset, lines: ['안녕'], lineMotions: [row] } }]
  writeFileSync(file, JSON.stringify({ version: 2, actors }))
  return file
}

it('warns only for published uses and never republishes other changes with a motion rename', { timeout: 20000 }, () => {
  writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  cpSync('../godot/addons/workbench_play', join(game, 'addons/workbench_play'), { recursive: true })
  function room(idleMotion?: string) {
    const made = createBlankRoom(game, { view: 'side', tileSize: 16, size: [40, 14] }, 'right')
    if (!made.ok) throw new Error(made.message)
    const opened = openRoom(game, made.room)
    const saved = saveRoom(game, made.room, randomUUID(), opened.revision, {
      ...opened.placement, actors: [
        { tag: 'player', asset: shortName, at: [116, 192], scale: 1, order: 0 },
        { tag: 'npc', asset: shortName, at: [300, 192], scale: 1, order: 1, idleMotion }
      ]
    }, false)
    if (!saved.ok) throw new Error(saved.message)
    const result = publishRoom(game, made.room, openRoom(game, made.room).revision)
    if (!result.ok) throw new Error(result.message)
    return made.room
  }
  const named = room('attack')
  const plain = room()
  const edited = room('attack')
  const active = room('attack')
  const session = randomUUID()
  const opened = openRoom(game, active)
  const next = structuredClone(opened.placement)
  next.actors[1].at = [318, 192]
  const draft = keepRoomDraft(game, active, session, next, opened.placement)
  const file = join(game, 'assets/characters', named, 'map.json')
  const before = readFileSync(file)
  const placement = join(game, 'art/make', edited, '05-map/placement.json')
  const other = JSON.parse(readFileSync(placement, 'utf8'))
  other.actors[1].at[0] += 8
  writeFileSync(placement, JSON.stringify(other))
  const targets = () => findAixelRooms(game, [{ kind: 'character', asset: shortName }])
  writeMotionEdition(2, 'attack', 4)
  expect(importAixelBundle(bundle, game).status).toBe('updated')
  expect(targets().some(room => room.renamedMotions)).toBe(false)
  expect(readFileSync(placement, 'utf8')).toBe(JSON.stringify(other))
  writeMotionEdition(3, 'slash', 4)
  expect(importAixelBundle(bundle, game).status).toBe('updated')
  expect(readFileSync(file)).toEqual(before)
  const rooms = targets()
  expect(rooms.find(room => room.name === plain)?.renamedMotions).toBeUndefined()
  expect(rooms.filter(room => room.renamedMotions).map(room => room.name).sort()).toEqual([named, edited, active].sort())
  expect(saveRoom(game, active, session, opened.revision, next, false)).toMatchObject({ ok: false, message: expect.stringContaining('동작 이름') })
  expect(refreshAixelRoom(game, rooms.find(room => room.name === active)!, true)).toMatchObject({ ok: false })
  expect(openRoom(game, active, draft).placement.actors[1]).toMatchObject({ idleMotion: 'slash', at: [318, 192] })
  expect(refreshAixelRoom(game, rooms.find(room => room.name === edited)!, true)).toMatchObject({ ok: false })
  expect(refreshAixelRoom(game, rooms.find(room => room.name === named)!, true)).toMatchObject({ ok: true })
  expect(JSON.parse(readFileSync(file, 'utf8')).actors[1].idleMotion).toBe('slash')
  expect(targets().filter(room => room.renamedMotions).map(room => room.name).sort()).toEqual([edited, active].sort())
})

it('renames by actor and face, preserves history and keeps queued edits from the old session under the new names', () => {
  writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  const file = motionRoom('yard', 'attack')
  const other = motionRoom('elsewhere', 'attack', 'other')
  const original = readFileSync(file, 'utf8')
  const untouched = readFileSync(other)
  const history = join(dirname(file), '001.json')
  writeFileSync(history, original)
  const session = '12345678-1234-1234-1234-123456789012'
  const old = JSON.parse(original)
  const draft = join(game, keepRoomDraft(game, 'yard', session, { ...old, seed: 1 }, old))
  const names = keepMotionNames(game, [shortName])
  writeMotionEdition(2, 'slash', 4)
  expect(planAixelImport(bundle, game).notes).toContain('대사 1곳, 방 1곳, 방 초안 1개의 동작 이름도 함께 바꿉니다.')
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  expect(saved.actors[0].idleMotion).toBe('slash')
  expect(saved.actors[1]).toMatchObject({ idleMotion: 'attack', talk: { lineMotions: [{ motion: 'slash',
    speakerMotion: 'attack', heroMotion: 'slash', after: { speakerIdle: 'attack', hero: { idle: 'slash', move: 'slash' } } }] } })
  expect(readFileSync(other)).toEqual(untouched)
  expect(readFileSync(history, 'utf8')).toEqual(original)
  keepRoomDraft(game, 'yard', session, { ...old, seed: 2 }, old, names)
  expect(saveRoom(game, 'yard', session, 'old', old, false)).toMatchObject({ ok: false })
  expect(JSON.parse(readFileSync(draft, 'utf8'))).toMatchObject({ base: saved, placement: { ...saved, seed: 2 } })
})

it.each([['block', 'attack'], ['block', 'dodge']])('moves both motion IDs at once to %s and %s', (a, b) => {
  function edition(exportVersion: number, first: string, second: string) {
    const { motion, picture } = writeMotionEdition(exportVersion, first, 4)
    const image = PNG.sync.read(picture)
    image.data[0] = 200
    const other = PNG.sync.write(image)
    const bytes = JSON.stringify({ ...layout, motions: { ...layout.motions, [first]: motion, [second]: motion } })
    writeFileSync(join(bundle, second + '.png'), other)
    writeFileSync(join(bundle, 'asset.json'), bytes)
    writeManifest({ exportVersion, motions: { ...fixture.motions, [first]: { motionId: attackId },
      [second]: { motionId: 'd6992034-e6b0-4060-9a4b-0ee63b471193' } },
      files: { ...fixture.files, [first + '.png']: sha256(picture), [second + '.png']: sha256(other), 'asset.json': sha256(bytes) } })
    return [picture, other]
  }
  const [first, second] = edition(1, 'attack', 'block')
  importAixelBundle(bundle, game)
  const one = motionRoom('one', 'attack')
  const two = motionRoom('two', 'block')
  edition(2, a, b)
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  expect(readFileSync(join(game, destination, a + '.png'))).toEqual(first)
  expect(readFileSync(join(game, destination, b + '.png'))).toEqual(second)
  expect(JSON.parse(readFileSync(one, 'utf8')).actors[0].idleMotion).toBe(a)
  expect(JSON.parse(readFileSync(two, 'utf8')).actors[0].idleMotion).toBe(b)
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'already-installed' })
})

it('follows a renamed motion in the character game settings and leaves the rest of the file', () => {
  writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  const settings = join(game, 'workbench-characters.json')
  const other = { hp: 9, motions: { move: 'attack' } }
  writeFileSync(settings, JSON.stringify({ version: 1, note: 'mine', characters: {
    other, [shortName]: { hp: 7, motions: { move: 'attack', idle: 'flinch' }, later: 1 } } }))
  writeMotionEdition(2, 'slash', 4)
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual({ version: 1, note: 'mine', characters: {
    other, [shortName]: { hp: 7, motions: { move: 'slash', idle: 'flinch' }, later: 1 } } })
})

it('imports a renamed motion when the character settings file cannot be read, and leaves that file', () => {
  writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  const settings = join(game, 'workbench-characters.json')
  writeFileSync(settings, '{broken')
  writeMotionEdition(2, 'slash', 4)
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  expect(readFileSync(settings, 'utf8')).toBe('{broken')
})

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
function writeCutEdition(edition: number, cuts: string[], hand?: MotionHand) {
  const frames = cuts.length
  const motion = { frameWidth: 2, frameHeight: 2, frameCount: frames, durations: Array.from({ length: frames }, () => 75), hand }
  const picture = cutPicture(cuts)
  const bytes = JSON.stringify({ ...layout, motions: { ...layout.motions, attack: motion } })
  writeFileSync(join(bundle, 'attack.png'), picture)
  writeFileSync(join(bundle, 'asset.json'), bytes)
  writeManifest({ version: 2, exportVersion: edition,
    motions: { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] }, attack: { motionId: attackId, cutIds: cuts } },
    files: { ...fixture.files, 'attack.png': sha256(picture), 'asset.json': sha256(bytes) } })
}

it.each([
  { repainted: false, handEdit: false },
  { repainted: true, handEdit: false },
  { repainted: false, handEdit: true },
  { repainted: false, handEdit: false, journal: false },
  { repainted: true, handEdit: false, journal: false },
  { repainted: false, handEdit: true, journal: false }
])('installs the basis and any pending hand edits on the first update after adoption (%j)', ({ repainted, handEdit, journal = true }) => {
  const registeredDir = 'assets/characters/knight'
  const target = join(game, registeredDir)
  mkdirSync(target, { recursive: true })
  writeCutEdition(1, ['a', 'b'])
  const basis = readFileSync(join(bundle, png))
  const attack = readFileSync(join(bundle, 'attack.png'))
  const assetJson = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
  delete assetJson.motions.기준그림
  writeFileSync(join(target, 'asset.json'), JSON.stringify(assetJson))
  const gameSheet = PNG.sync.read(attack)
  gameSheet.data.set([255, 0, 0, 255], 0)
  const gameAttack = handEdit ? PNG.sync.write(gameSheet) : attack
  writeFileSync(join(target, 'attack.png'), gameAttack)
  const at = '2026-12-08T00:00:00.000Z'
  const preparedDir = `assets/${fixture.assetId}/migration/bundle`
  const library = join(root, 'library')
  cpSync(bundle, join(library, preparedDir), { recursive: true })
  const entry: MigrationEntry = {
    entryId: 'knight', assetId: fixture.assetId, status: { state: 'pending' },
    source: {
      originalPath: registeredDir, name: 'knight', kind: 'character', files: {}, absentPaths: [`${registeredDir}/${png}`],
      references: [], basis: { inputs: [], evidence: [], checks: [] },
      destination: { mode: 'registered', registeredDir, makerDir: null }
    },
    prepared: { preparedAt: at, heads: [], ...(handEdit ? { lastEdit: 'art/attack.aseprite' } : {}), bundle: {
      dir: preparedDir, exportVersion: 1, files: Object.fromEntries(readdirSync(bundle).map(file => [file, sha256(readFileSync(join(bundle, file)))]))
    } },
    comparison: null, registration: null, ownership: null, published: null
  }
  const migration: MigrationPlan = {
    version: 1, planId: 'plan', createdAt: at, source: { mode: 'game', root: game, gameId: 'copy' },
    library: { root: library, libraryId: fixture.libraryId }, entries: [entry], retained: []
  }
  adoptMigration(migration, entry, 'adoption')
  expect(existsSync(join(target, png))).toBe(false)
  expect(record()).not.toHaveProperty('aixelMotions.기준그림')
  expect(readFileSync(join(target, 'attack.png'))).toEqual(gameAttack)
  if (handEdit) {
    expect(record()).toMatchObject({ aixelMigrationHandEdits: ['attack.png'] })
    expect(planAixelImport(bundle, game).notes).toEqual([expect.stringContaining('aixel 1번째 묶음에는 고른 손질본이 들어 있습니다')])
  }
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'same' })

  writeCutEdition(2, ['a', 'b'])
  let expected: Buffer = basis
  if (repainted) {
    const image = PNG.sync.read(basis)
    image.data.set([255, 0, 0, 255], 0)
    expected = PNG.sync.write(image)
    writeFileSync(join(bundle, png), expected)
    const manifestPath = join(bundle, 'export.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.files[png] = sha256(expected)
    writeFileSync(manifestPath, JSON.stringify(manifest))
  }
  if (!journal) {
    const withJournal = compared()
    dropJournals()
    expect(compared()).toEqual(withJournal)
  }
  const update = planAixelImport(bundle, game)
  expect(update).toMatchObject({ status: 'update', choices: [] })
  expect(apply(update)).toMatchObject({ status: 'updated' })
  expect(readFileSync(join(target, png))).toEqual(expected)
  expect(readFileSync(join(target, 'attack.png'))).toEqual(attack)
  expect(record()).toMatchObject({ source: { exportVersion: 2 }, aixelMotions: fixture.motions })
  expect(record()).not.toHaveProperty('aixelMigrationHandEdits')
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'same' })
  if (journal) return

  // A picture painted in the game after adoption is still asked about.
  dropJournals()
  const painted = cutPicture(['a', 'b'], 90)
  writeFileSync(join(target, 'attack.png'), painted)
  writeCutEdition(3, ['c', 'd'])
  const manifestPath = join(bundle, 'export.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  writeFileSync(join(bundle, png), expected)
  manifest.files[png] = sha256(expected)
  writeFileSync(manifestPath, JSON.stringify(manifest))
  expect(planAixelImport(bundle, game).files).toContainEqual(expect.objectContaining({ path: 'attack.png', state: 'both-changed' }))
  expect(() => importAixelBundle(bundle, game)).toThrow('가져오기 화면에서')
  expect(readFileSync(join(target, 'attack.png'))).toEqual(painted)
})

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

it('fills where the body can be hit on the first import only, and keeps what was set in the game (W176)', () => {
  writeCutEdition(1, ['a', 'b'])
  importAixelBundle(bundle, game)
  const filled = gameAttack().hurtboxes as { id: string; from: number; to: number }[]
  expect([filled[0].id, filled[0].from, filled.at(-1)?.to]).toEqual(['body', 0, 1])
  // Another edition brings a cut: nothing is asked, and the new cut can be hit too.
  writeCutEdition(2, ['a', 'b', 'c'])
  expect(planAixelImport(bundle, game).choices).toEqual([])
  importAixelBundle(bundle, game)
  expect((gameAttack().hurtboxes as typeof filled).at(-1)?.to).toBe(2)
  // A range set by hand stays, and a character that was in the game without any gets none.
  const own = [{ id: 'head', from: 0, to: 2, box: { x: -1, y: -2, width: 1, height: 1 } }]
  editGameAttack({ hurtboxes: own })
  writeCutEdition(3, ['a', 'b', 'c', 'd'])
  importAixelBundle(bundle, game)
  expect(gameAttack().hurtboxes).toEqual(own)
  editGameAttack({ hurtboxes: undefined })
  writeCutEdition(4, ['a', 'b', 'c', 'd', 'e'])
  importAixelBundle(bundle, game)
  expect(gameAttack().hurtboxes).toBeUndefined()
})

it.each(['top-down', 'quarter'] as const)('fills the floor under the body, which does not turn, in a %s game (W176)', (view) => {
  expect(saveGameMake(productionSettings(game), view, 16, 2)).toEqual({ ok: true })
  writeCutEdition(1, ['a', 'b'])
  expect(planAixelImport(bundle, game).bodyView).toBe('top')
  importAixelBundle(bundle, game)
  expect(gameAttack().hurtboxes).toMatchObject([{ id: 'body', from: 0, to: 1, box: { x: -8, y: -8, width: 16, height: 16, turn: false } }])
})

it('takes the sounds on cuts along by cut ID, and asks about those of cuts that are gone (W202)', () => {
  writeCutEdition(1, ['a', 'b', 'c', 'd'])
  importAixelBundle(bundle, game)
  const step = (cut: number, volume = 60) => ({ cut, sound: 'step', volume })
  mkdirSync(join(game, 'assets/sounds/step'), { recursive: true })
  writeFileSync(join(game, 'assets/sounds/step/sound.json'), JSON.stringify({ version: 1, id: 'step', name: '발소리', file: 'source.wav', loop: false }))
  editGameAttack({ sounds: [step(0), step(2, 30)] })
  // Every cut is still there: nothing is asked.
  writeCutEdition(2, ['x', 'c', 'a', 'b', 'd'])
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  expect(gameAttack().sounds).toEqual([step(2), step(1, 30)])

  const lost = (edition: number, cuts: string[]) => {
    writeCutEdition(edition, cuts)
    const plan = planAixelImport(bundle, game), choice = plan.choices.find(({ kind }) => kind === 'lost-frames')
    if (choice?.kind !== 'lost-frames') throw new Error('expected lost sounds')
    return { plan, choice }
  }
  const moved = lost(3, ['x', 'c', 'b', 'd'])
  expect(moved.choice.values).toMatchObject([{ where: 'motion-sound', label: '컷 소리 · 발소리', from: 2, to: 2 }])
  expect(apply(moved.plan, { [moved.choice.id]: { kind: 'lost-frames', pick: 'move', moves: { [moved.choice.values[0].id]: 3 } } })).toMatchObject({ status: 'updated' })
  expect(gameAttack().sounds).toEqual([step(3), step(1, 30)])
  const dropped = lost(4, ['x', 'c'])
  expect(apply(dropped.plan, { [dropped.choice.id]: { kind: 'lost-frames', pick: 'drop' } })).toMatchObject({ status: 'updated' })
  expect(gameAttack().sounds).toEqual([step(1, 30)])
  const last = lost(5, ['x'])
  expect(apply(last.plan, { [last.choice.id]: { kind: 'lost-frames', pick: 'drop' } })).toMatchObject({ status: 'updated' })
  expect(gameAttack()).not.toHaveProperty('sounds')
})

it('moves all three game hand tracks on deleted cuts across two bundle updates', () => {
  writeCutEdition(1, ['a', 'b', 'c', 'd'])
  importAixelBundle(bundle, game)
  const left = { at: [0, 1], pose: 'raised', layer: 'back' }
  const right = { at: [1, 0], pose: 'held', layer: 'front' }
  const basic = { at: [1, 1], pose: 'swing_a', layer: 'back' }
  const edit = (frames: unknown[], leftTrack: unknown[], rightTrack: unknown[], sideUnknown: boolean[]) =>
    ({ version: 1, source: 'rig', frames, hands: { left: leftTrack, right: rightTrack }, sideUnknown })
  editGameAttack({ hand: edit([null, null, null, basic], [null, left, null, null], [null, null, null, right], [false, false, false, true]) })
  const move = (edition: number, cuts: string[], picks: [number, number][]) => {
    writeCutEdition(edition, cuts)
    const plan = planAixelImport(bundle, game)
    const choice = plan.choices.find(choice => choice.kind === 'lost-frames')
    expect(choice?.values.map(value => [value.where, value.from])).toEqual(picks.map(([from]) => ['hand', from]))
    if (!choice) throw new Error('expected lost hand cuts')
    const moves = Object.fromEntries(choice.values.map((value, index) => [value.id, picks[index][1]]))
    expect(apply(plan, { [choice.id]: { kind: 'lost-frames', pick: 'move', moves } })).toMatchObject({ status: 'updated' })
  }
  move(2, ['c', 'a'], [[1, 0], [3, 1]])
  expect(gameAttack().hand).toEqual(edit([null, basic], [left, null], [null, right], [false, true]))
  move(3, ['a', 'e'], [[0, 1]])
  expect(gameAttack().hand).toEqual(edit([basic, null], [null, left], [right, null], [true, false]))
})

it.each(['deleted cut only', 'surviving cut also edited'] as const)('keeps an explicit move on later imports (%s)', edits => {
  const original: NonNullable<MotionHand['frames'][number]> = { at: [0, 0], pose: 'held', layer: 'front' }
  const moved: typeof original = { at: [1, 1], pose: 'held', layer: 'back' }
  const hand = (...frames: MotionHand['frames']): MotionHand => ({ version: 1, source: 'rig', frames, hands: {} })
  writeCutEdition(1, ['a', 'b'], hand(original, null))
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const survivor = edits === 'deleted cut only' ? original : { ...original, pose: 'raised' as const }
  editGameAttack({ hand: hand(survivor, moved) })
  for (const edition of [2, 3, 4]) {
    writeCutEdition(edition, ['a'], hand(original))
    const plan = planAixelImport(bundle, game)
    if (edition === 2) {
      expect(plan.choices.map(choice => choice.kind)).toEqual(edits === 'deleted cut only' ? ['lost-frames'] : ['lost-frames', 'hand'])
      const choice = plan.choices.find(choice => choice.kind === 'lost-frames')
      const handChoice = plan.choices.find(choice => choice.kind === 'hand')
      if (!choice) throw new Error('expected lost hand cut')
      expect(choice.values.map(value => [value.where, value.from])).toEqual([['hand', 1]])
      expect(apply(plan, {
        [choice.id]: { kind: 'lost-frames', pick: 'move', moves: { [choice.values[0].id]: 0 } },
        ...(handChoice && { [handChoice.id]: { kind: 'hand', pick: 'take-bundle' } })
      })).toMatchObject({ status: 'updated' })
    } else {
      expect(plan.choices).toEqual([])
      expect(apply(plan)).toMatchObject({ status: 'updated' })
    }
    expect(gameAttack().hand).toEqual(hand(moved))
  }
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
  // aixel's sheet changed again, so the kept one is asked about again (W222).
  expect(next.choices).toMatchObject([{ kind: 'file', id: 'file:attack.png' }])
  expect(apply(next, { 'file:attack.png': { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  expect(gameAttack().hurtboxes).toEqual([{ id: 'torso', from: 0, to: 0 }])
})

it('W139: a game hand position moves with a sheet that grew by the same columns on both sides', () => {
  writeMotionEdition(1, 'attack', 2, 4, 4)
  importAixelBundle(bundle, game)
  const grip = { at: [1, 2], pose: 'held', layer: 'front' }
  const hand = { version: 1, source: 'marked', frames: [grip, null], hands: { left: [null, grip] } }
  editGameAttack({ hand })
  writeMotionEdition(2, 'attack', 2, 10, 4)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  const moved = { ...grip, at: [4, 2] }
  expect(gameAttack()).toMatchObject({ frameWidth: 10, hand: { ...hand, frames: [moved, null], hands: { left: [null, moved] } } })
})

function smoothAttack(edition: number, width: number, groundY: number) {
  const { bytes } = writeMotionEdition(edition, 'attack', 2, width, 400)
  const asset = JSON.parse(bytes)
  asset.display = 'smooth'
  asset.motions.attack.directionGroundY = groundY
  addBundleFiles({ 'asset.json': JSON.stringify(asset) })
}

it('keeps marked hands and custom boxes relative to the feet on a smooth canvas', () => {
  smoothAttack(1, 41, 387)
  importAixelBundle(bundle, game)
  const grip = { at: [17, 182], pose: 'held', layer: 'front' }
  const hand = { version: 1, source: 'marked', frames: [grip, null], hands: { left: [null, grip] } }
  const torso = { id: 'torso', from: 0, to: 1, box: { x: -8, y: -40, width: 16, height: 40, groundY: 387 } }
  editGameAttack({ hand, hurtboxes: [torso] })
  smoothAttack(2, 44, 357)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  const moved = { ...grip, at: [19, 152] }
  expect(gameAttack()).toMatchObject({ hand: { ...hand, frames: [moved, null], hands: { left: [null, moved] } },
    hurtboxes: [{ ...torso, box: { ...torso.box, groundY: 357 } }] })
  smoothAttack(3, 44, 367)
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(gameAttack().hand).toMatchObject({ frames: [{ at: [19, 162] }, null] })
})

it('warns before keeping a marked hand that would move above a smooth canvas', () => {
  smoothAttack(1, 40, 387)
  importAixelBundle(bundle, game)
  const grip = { at: [17, 20], pose: 'held', layer: 'front' }
  editGameAttack({ hand: { version: 1, source: 'marked', frames: [grip, null] } })
  smoothAttack(2, 40, 357)
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'hand', keepGameDisabledReason: expect.any(String) }])
})

const flatPicture = (width: number, height: number, value: number) => {
  const image = new PNG({ width, height })
  image.data.fill(value)
  return PNG.sync.write(image)
}

/** Without rows of their own both pictures stand on the bottom of the base picture. */
function smoothPair(edition: number, base: [number, number], tint: number, groundY?: number) {
  writeMotionEdition(edition, 'attack', 2, 44, 60)
  const asset = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
  asset.display = 'smooth'
  Object.assign(asset.motions.기준그림, { frameWidth: base[0], frameHeight: base[1] })
  if (groundY !== undefined) asset.motions.attack.directionGroundY = groundY
  addBundleFiles({ 'asset.json': JSON.stringify(asset), [png]: flatPicture(...base, tint), 'attack.png': flatPicture(88, 60, tint) })
}

it('keeps a marked hand in place on every update while the game keeps its own base picture', () => {
  smoothPair(1, [40, 60], 100)
  importAixelBundle(bundle, game)
  const grip = { at: [20, 30], pose: 'held', layer: 'front' }
  const torso = { id: 'torso', from: 0, to: 1, box: { x: -8, y: -20, width: 16, height: 20 } }
  editGameAttack({ hand: { version: 1, source: 'marked', frames: [grip, null] }, hurtboxes: [torso] })
  writeFileSync(join(game, destination, png), flatPicture(40, 60, 33))
  for (const edition of [2, 3]) {
    smoothPair(edition, [41, 70], 100 + edition)
    expect(apply(planAixelImport(bundle, game), { ['file:' + png]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
    expect(gameAttack()).toMatchObject({ hand: { frames: [grip, null] }, hurtboxes: [torso] })
  }
})

it('writes the old row on a box without one when only the base picture grows', () => {
  smoothPair(1, [40, 60], 100, 55)
  importAixelBundle(bundle, game)
  const torso = { id: 'torso', from: 0, to: 1, box: { x: -8, y: -20, width: 16, height: 20 } }
  editGameAttack({ hurtboxes: [torso] })
  smoothPair(2, [40, 70], 101, 55)
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(gameAttack().hurtboxes).toEqual([{ ...torso, box: { ...torso.box, groundY: 60 } }])
})

it('moves a hand marked on a direction picture with that picture\'s own row', () => {
  const directions = { set: 'quarter', base: 'se', drawn: ['se', 'ne'], flip: { sw: 'se', nw: 'ne' } }
  const path = '기준그림-ne.png'
  const send = (edition: number, ne: number) => {
    smoothPair(edition, [40, 60], 100)
    const asset = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
    addBundleFiles({ 'asset.json': JSON.stringify({ ...asset, directions: { ...directions, groundY: { se: 55, ne } } }), [path]: flatPicture(40, 60, 90) },
      { version: 2, motions: { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] }, attack: { motionId: attackId, cutIds: ['a', 'b'] } } })
  }
  send(1, 55)
  importAixelBundle(bundle, game)
  const file = join(game, destination, 'asset.json')
  const current = JSON.parse(readFileSync(file, 'utf8'))
  current.motions['기준그림-ne'].hand = { version: 1, source: 'marked', frames: [{ at: [20, 30], pose: 'held', layer: 'front' }] }
  writeFileSync(file, JSON.stringify(current))
  send(2, 45)
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(file, 'utf8')).motions['기준그림-ne']).toMatchObject({ directionGroundY: 45, hand: { frames: [{ at: [20, 20] }] } })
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
  expect(plan.suggested).toBeNull()
  expect(plan).not.toHaveProperty('roleWhy')
  expect(apply(plan)).toMatchObject({ status: 'updated', from: 1, to: 2, dir })
  expect(planAixelImport(bundle, game).status).toBe('same')
  expect(existsSync(join(game, destination))).toBe(false)
  expect(record()).toMatchObject({ dir, revision: 1, source: { exportVersion: 2 } })
})

it('uses the bundle timestamp and falls back to the manifest modification time for old bundles', () => {
  const path = join(bundle, 'export.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  manifest.exportedAt = '2026-11-01T00:00:00.000Z'
  writeFileSync(path, JSON.stringify(manifest))
  expect(planAixelImport(bundle, game).exportedAt).toBe(manifest.exportedAt)
  manifest.exportedAt = 'invalid'
  writeFileSync(path, JSON.stringify(manifest))
  expect(planAixelImport(bundle, game).exportedAt).toBeNull()
  delete manifest.exportedAt
  writeFileSync(path, JSON.stringify(manifest))
  expect(planAixelImport(bundle, game).exportedAt).toBe(statSync(path).mtime.toISOString())
})

it('keeps the game palette link on a migrated asset while importing new colors', () => {
  const { picture, bytes } = writeMotionEdition(1, 'attack', 4)
  const palette = { file: 'palettes/sprite-lab.gpl', colors: ['#112233', '#445566'] }
  const { target } = writeMigration(picture, JSON.stringify({ ...JSON.parse(bytes), palette }))
  writeMotionEdition(2, 'attack', 4)
  const incoming = JSON.stringify({ ...JSON.parse(bytes), palette: { file: null, colors: ['#aabbcc', '#ddeeff'] } })
  writeFileSync(join(bundle, 'asset.json'), incoming)
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8'))
  writeManifest({ ...manifest, files: { ...manifest.files, 'asset.json': sha256(incoming) } })
  const plan = planAixelImport(bundle, game)
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(join(target, 'asset.json'), 'utf8')).palette).toEqual({ ...palette, colors: ['#aabbcc', '#ddeeff'] })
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

it('keeps game-marked hands, their rendering priority and registration history across rig-hand imports', () => {
  importAixelBundle(bundle, game)
  const original = record() as unknown as RegistrationV2
  const originalPicture = readFileSync(join(game, destination, png))
  const path = join(game, destination, 'asset.json')
  const localHand: MotionHand = { version: 1, source: 'marked', frames: [{ at: [2, 3], pose: 'held', layer: 'back' }] }
  const nextHand: MotionHand = {
    version: 1, source: 'rig', frames: [{ at: [5, 3], pose: 'held', layer: 'back' }],
    hands: { left: [{ at: [8, 3], pose: 'raised', layer: 'front' }] }
  }
  const hold = { hand: 'left', layer: 'front' } as const
  const withHand = (hand: MotionHand) => JSON.stringify({
    ...layout, motions: { 기준그림: { ...layout.motions.기준그림, hand } }
  })
  writeFileSync(path, withHand(localHand))
  const bytes = withHand(nextHand)
  writeFileSync(join(bundle, 'asset.json'), bytes)
  const files = { ...fixture.files, [png]: sha256(writeEdition2()), 'asset.json': sha256(bytes) }
  writeManifest({ exportVersion: 2, files })
  const plan = planAixelImport(bundle, game)
  const id = 'hand:' + fixture.motions.기준그림.motionId
  expect(plan.choices).toMatchObject([{ id, kind: 'hand' }])
  expect(apply(plan, { [id]: { kind: 'hand', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  const previous = record() as unknown as RegistrationV2
  const originalWork = join(game, registrationWorkPath(original.registrationId, original.transactionId))
  const previousWork = join(game, registrationWorkPath(previous.registrationId, previous.transactionId))
  const historyFiles = [join(originalWork, 'staged', 'record'), join(previousWork, 'staged', 'record')]
  const history = historyFiles.map(file => readFileSync(file))
  const originalsDir = join(previousWork, 'originals')
  const originals = () => readdirSync(originalsDir, { withFileTypes: true }).filter(file => file.isFile())
    .map(file => readFileSync(join(originalsDir, file.name)))
  const previousOriginals = originals()
  expect(previousOriginals).toContainEqual(originalPicture)
  expect(previousOriginals).toContainEqual(Buffer.from(withHand(localHand)))
  writeManifest({ exportVersion: 3, files })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  const hand: unknown = JSON.parse(readFileSync(path, 'utf8')).motions.기준그림.hand
  expect(hand).toEqual(localHand)
  expect(isMotionHand(hand, 1) && itemHandFrame(hand, 0, hold)).toEqual(localHand.frames[0])
  expect(record()).toMatchObject({
    at: original.at, registrationId: original.registrationId, revision: 3, source: { exportVersion: 3 }
  })
  expect(historyFiles.map(file => readFileSync(file))).toEqual(history)
  expect(originals()).toEqual(previousOriginals)
})

it('loads an imported hand track for equipment and keeps the legacy default', () => {
  const hand: MotionHand = {
    version: 1, source: 'rig', frames: [{ at: [5, 3], pose: 'held', layer: 'back' }],
    hands: { left: [{ at: [8, 3], pose: 'raised', layer: 'front' }] }
  }
  const bytes = JSON.stringify({ ...layout, motions: { 기준그림: { ...layout.motions.기준그림, hand } } })
  writeFileSync(join(bundle, 'asset.json'), bytes)
  writeManifest({ files: { ...fixture.files, 'asset.json': sha256(bytes) } })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const installed = getCharacter(game, shortName)?.motions.find(motion => motion.name === '기준그림')?.hand
  expect(installed).toEqual(hand)
  expect(itemHandFrame(installed, 0, { hand: 'left' })).toEqual({ at: [8, 3], pose: 'raised', layer: 'front' })
  expect(itemHandFrame(installed, 0, { hand: 'right', layer: 'front' })).toBeNull()
  expect(itemHandFrame({ ...hand, hands: {} }, 0, { hand: 'right' })).toBeNull()
  const { hands: _hands, ...legacy } = hand
  expect(itemHandFrame(legacy, 0, { hand: 'right', layer: 'front' })).toEqual({ at: [5, 3], pose: 'held', layer: 'front' })
  expect(itemHandFrame(installed, 0)).toEqual({ at: [5, 3], pose: 'held', layer: 'back' })
})

it('loads per-cut side uncertainty without treating a known missing hand as a default', () => {
  const grip: NonNullable<MotionHand['frames'][number]> = { at: [1, 1], pose: 'held', layer: 'back' }
  const base: MotionHand = { version: 1, source: 'rig', frames: [grip, grip],
    hands: { left: [{ at: [0, 1], pose: 'raised', layer: 'front' }, null] }, sideUnknown: [true, false] }
  writeCutEdition(1, ['a', 'b'], base)
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const installed = getCharacter(game, shortName)?.motions.find(motion => motion.name === 'attack')?.hand
  expect(installed).toEqual(base)
  expect(itemHandFrame(installed, 0, { hand: 'left' })).toEqual(base.hands?.left?.[0])
  expect(itemHandFrame(installed, 0, { hand: 'right', layer: 'front' })).toEqual({ ...grip, layer: 'front' })
  expect(itemHandFrame(installed, 1, { hand: 'right' })).toBeNull()
  expect(itemHandFrame(installed, 1)).toEqual(grip)
  expect(isMotionHand({ ...base, sideUnknown: [true] }, 2)).toBe(false)
  expect(isMotionHand({ ...base, sideUnknown: ['true', false] }, 2)).toBe(false)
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

it.each(['keep', 'delete', 'partial'] as const)('asks once for removed attack directions (%s)', pick => {
  const dirs = ['s', 'e', 'n', 'w']
  const ids = dirs.map(() => randomUUID())
  const send = (exportVersion: number, count: number) => {
    const motions = { ...layout.motions } as Record<string, unknown>
    const refs = { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] } } as Record<string, unknown>
    const entries: Record<string, Buffer | string> = {}
    const directions = { set: 'top-down', base: 's', drawn: dirs, flip: {} }
    for (const [i, dir] of dirs.entries()) {
      if (i) entries['기준그림-' + dir + '.png'] = readFileSync(join(bundle, png))
      if (i >= count) continue
      const name = i ? 'attack-' + dir : 'attack'
      motions[name] = { frameWidth: 2, frameHeight: 2, frameCount: 1, durations: [75], ...(i && { of: 'attack', dir }) }
      refs[name] = { motionId: ids[i], cutIds: ['hit'] }
      entries[name + '.png'] = flatPicture(2, 2, 90)
    }
    writeManifest({ version: 2, exportVersion, motions: refs })
    addBundleFiles({ ...entries, 'asset.json': JSON.stringify({ ...layout, motions, directions }) })
  }
  send(1, 4)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const skill = newSkill('slime-strike', '망치 내려치기', shortName, 'attack', 1, 0, 'melee')
  writeFileSync(skillFile(), JSON.stringify(skillDefinition(skill)))
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { [shortName]: { keys: { X: skill.id } } } }))
  const kept = pick === 'partial' ? 2 : 0
  send(2, kept)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'removed-motion', gameName: 'attack', uses: [{ label: '스킬 · 망치 내려치기 · X' }],
    directions: dirs.slice(kept).map((dir, i) => ({ dir, motionId: ids[i + kept] })) }])
  const choice = plan.choices[0]
  expect(choice.kind === 'removed-motion' && choice.uses[0].lostKeys).toEqual(kept ? undefined : ['X'])
  expect(apply(plan, { [choice.id]: { kind: 'removed-motion', pick: pick === 'keep' ? 'keep' : 'delete' } }).status).toBe('updated')
  const dir = join(game, destination)
  const saved = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
  expect(!!listPlayAssets(game).skills[0].removedMotion).toBe(pick === 'delete')
  for (const [i, name] of ['attack', 'attack-e', 'attack-n', 'attack-w'].entries()) {
    expect(existsSync(join(dir, name + '.png'))).toBe(pick === 'keep' || i < kept)
    expect(Object.hasOwn(saved.motions, name)).toBe(pick === 'keep' || i < kept)
  }
  if (pick !== 'delete') return
  const restore = () => repairSkillMotion(game, skill.id, shortName, 'attack', 'restore')
  const conflict = join(dir, 'attack-w.png')
  writeFileSync(conflict, '수정한 그림')
  expect(restore().ok).toBe(false)
  expect(readFileSync(conflict, 'utf8')).toBe('수정한 그림')
  expect(existsSync(join(dir, 'attack.png'))).toBe(false)
  rmSync(conflict)
  expect(restore()).toEqual({ ok: true })
  expect(listPlayAssets(game).skills[0].removedMotion).toBeUndefined()
  for (const name of ['attack', 'attack-e', 'attack-n', 'attack-w'])
    expect(readFileSync(join(dir, name + '.png'))).toEqual(flatPicture(2, 2, 90))
})

it('deletes only the directions named in the row, with those kept earlier when their base picture goes', () => {
  const ids = new Map<string, string>()
  const send = (exportVersion: number, names: string[]) => {
    const motions = { ...layout.motions } as Record<string, unknown>
    const refs = { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] } } as Record<string, unknown>
    const entries: Record<string, Buffer | string> = {}
    const drawn = ['s', 'e', 'n', 'w']
    for (const dir of drawn.slice(1)) entries['기준그림-' + dir + '.png'] = readFileSync(join(bundle, png))
    for (const name of names) {
      const [, of, dir] = /^(.*)-([enw])$/.exec(name) ?? []
      if (!ids.has(name)) ids.set(name, randomUUID())
      motions[name] = { frameWidth: 2, frameHeight: 2, frameCount: 1, durations: [75], ...(of && { of, dir }) }
      refs[name] = { motionId: ids.get(name), cutIds: ['hit'] }
      entries[name + '.png'] = flatPicture(2, 2, 90)
    }
    writeManifest({ version: 2, exportVersion, motions: refs })
    addBundleFiles({ ...entries, 'asset.json': JSON.stringify({ ...layout, motions, directions: { set: 'top-down', base: 's', drawn, flip: {} } }) })
  }
  const file = join(game, destination, 'asset.json')
  const left = () => Object.keys(JSON.parse(readFileSync(file, 'utf8')).motions).filter(name => !name.startsWith('기준그림')).sort()
  const answer = (pick: 'keep' | 'delete') => {
    const plan = planAixelImport(bundle, game)
    expect(apply(plan, Object.fromEntries(plan.choices.map(({ id }) => [id, { kind: 'removed-motion', pick }]))).status).toBe('updated')
    return plan.choices
  }
  const others = ['attack-new', 'attack2', 'attack2-n']
  send(1, ['attack', 'attack-e', 'attack-n', 'attack-w', ...others, 'fall'])
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), reactions: { hit: 'attack' } }))
  send(2, ['attack', 'attack-e', 'attack-w', ...others])
  const [north, fall] = answer('keep')
  expect(north).toMatchObject({ gameName: 'attack', directions: [{ dir: 'n' }], uses: [{ label: '반응 · hit' }] })
  // One picture for every direction: there is no direction to name.
  expect(fall).toMatchObject({ gameName: 'fall' })
  expect(fall).not.toHaveProperty('directions')
  send(3, ['attack', 'attack-e', ...others])
  expect(answer('delete')).toMatchObject([{ gameName: 'attack', directions: [{ dir: 'w' }] }])
  expect(left()).toEqual(['attack', 'attack-e', 'attack-n', ...others, 'fall'])
  send(4, others)
  const [last, ...more] = answer('delete')
  expect(more).toEqual([])
  expect(last.kind === 'removed-motion' && last.directions?.map(({ dir }) => dir).sort()).toEqual(['e', 'n', 's'])
  expect(left()).toEqual([...others, 'fall'])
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

describe('missing attacks outside of a recorded removal', () => {
  const id = 'slime-strike'
  const file = () => join(game, 'workbench-characters.json')
  const set = (settings: object) => writeFileSync(file(), JSON.stringify({ version: 1, characters: { [shortName]: settings } }))
  const entry = () => listPlayAssets(game).skills.find(row => row.id === id)
  beforeEach(() => {
    writeMotionEdition(1, 'attack', 4)
    importAixelBundle(bundle, game)
    writeFileSync(skillFile(), JSON.stringify(skillDefinition(newSkill(id, '센 주먹', shortName, 'attack', 4, 2, 'melee'))))
    rmSync(join(game, destination, 'attack.png'))
  })

  it('skips the missing PNG for default Z, warns for real bindings and leaves work in progress quiet', () => {
    expect(entry()?.playerKeys).toBeUndefined()
    expect(entry()?.motionIssue).toBeUndefined()
    set({ keys: { X: id, C: 'lost' } })
    expect(entry()).toMatchObject({ motionIssue: 'png', playerKeys: ['X'] })
    expect(entry()?.removedMotion).toBeUndefined()
    expect(listPlayAssets(game).missingSkillKeys).toEqual([{ character: shortName, id: 'lost', keys: ['C'] }])
    set({ auto: id })
    expect(entry()).toMatchObject({ motionIssue: 'png', playerUse: ['auto'] })
    const attacks = [{ skill: id, to: 2 }]
    set({ attacks })
    expect(entry()).toMatchObject({ motionIssue: 'png', enemyUse: true })
    set({ phases: [{ belowPercent: 50, attacks }] })
    expect(entry()).toMatchObject({ motionIssue: 'png', enemyUse: true })
    set({})
    writeFileSync(join(game, 'workbench-weapons.json'), JSON.stringify({ version: 1, weapons: { wand: { skill: id } } }))
    rmSync(join(game, destination, 'asset.json'))
    expect(entry()).toMatchObject({ motionIssue: 'motion', playerUse: ['weapon'] })
  })

  it('checks the first remaining direction and does not offer recovery without a journal', () => {
    set({ keys: { X: id } })
    const dir = join(game, destination)
    const file = join(dir, 'asset.json')
    const layout = JSON.parse(readFileSync(file, 'utf8'))
    const timing = layout.motions.attack
    delete layout.motions.attack
    rmSync(join(game, '.workbench/registration'), { recursive: true, force: true })
    writeFileSync(file, JSON.stringify(layout))
    expect(entry()?.motionIssue).toBe('motion')
    expect(entry()?.removedMotion).toBeUndefined()
    layout.motions['attack-e'] = { ...timing, of: 'attack', dir: 'e' }
    writeFileSync(file, JSON.stringify(layout))
    expect(entry()?.motionIssue).toBe('png')
    copyFileSync(join(bundle, 'attack.png'), join(dir, 'attack-e.png'))
    expect(entry()?.motionIssue).toBeUndefined()
    expect(repairSkillMotion(game, id, shortName, 'attack', 'unbind', ['X']).ok).toBe(false)
  })

  it('undoes only the unbound keys and refuses to overwrite later assignments', () => {
    set({ keys: { Z: 'other', X: id, C: id } })
    const change = (action: 'unbind' | 'rebind') => repairSkillMotion(game, id, shortName, 'attack', action, ['X', 'C']).ok
    const keys = () => JSON.parse(readFileSync(file(), 'utf8')).characters[shortName].keys
    expect(change('unbind')).toBe(true)
    expect(keys()).toEqual({ Z: 'other' })
    expect(change('rebind')).toBe(true)
    expect(keys()).toEqual({ Z: 'other', X: id, C: id })
    expect(change('unbind')).toBe(true)
    set({ keys: { C: 'different' } })
    expect(change('rebind')).toBe(false)
    expect(keys()).toEqual({ C: 'different' })
  })

  it('gives Z to the attack the game picks: with its picture and enough cuts for the hit', () => {
    copyFileSync(join(bundle, 'attack.png'), join(game, destination, 'attack.png'))
    const add = (skillId: string, motion: string, cuts: number, active: number) => {
      mkdirSync(join(game, 'assets/skills', skillId), { recursive: true })
      writeFileSync(join(game, 'assets/skills', skillId, 'skill.json'), JSON.stringify(skillDefinition(newSkill(skillId, skillId, shortName, motion, cuts, active, 'melee'))))
    }
    add('a-late', 'attack', 9, 8)
    add('b-none', 'nothing', 4, 2)
    set({})
    const z = () => listPlayAssets(game).skills.filter(row => row.playerKeys).map(row => row.id)
    expect(z()).toEqual([id])
    // The skill screen writes down this same Z when a mouse button is added.
    expect(availableSkills(listPlayAssets(game).skills, shortName).map(skill => skill.id)).toEqual([id])
    expect(listPlayAssets(game).skills.filter(row => row.motionIssue)).toEqual([])
    // Too few cuts is another problem than a missing motion, even on a key.
    set({ keys: { Z: 'a-late' } })
    expect(listPlayAssets(game).skills.filter(row => row.motionIssue)).toEqual([])
  })

  it('warns in the import about Z of the attack the game uses now, not of one already gone', () => {
    copyFileSync(join(bundle, 'attack.png'), join(game, destination, 'attack.png'))
    mkdirSync(join(game, 'assets/skills/a-gone'), { recursive: true })
    writeFileSync(join(game, 'assets/skills/a-gone/skill.json'), JSON.stringify(skillDefinition(newSkill('a-gone', 'a-gone', shortName, 'nothing', 4, 2, 'melee'))))
    set({})
    writeManifest({ exportVersion: 2 })
    copyFileSync(join(fixtureDir, 'asset.json'), join(bundle, 'asset.json'))
    const choice = planAixelImport(bundle, game).choices.find(one => one.kind === 'removed-motion')
    expect(choice?.kind === 'removed-motion' && choice.uses[0]).toMatchObject({ label: '스킬 · 센 주먹 · Z', lostKeys: ['Z'] })
  })

  it('puts the key back after another motion was chosen, and leaves other keys as they are now', () => {
    set({ keys: { X: id } })
    expect(repairSkillMotion(game, id, shortName, 'attack', 'unbind', ['X'])).toEqual({ ok: true })
    writeFileSync(skillFile(), JSON.stringify(skillDefinition(newSkill(id, '센 주먹', shortName, '기준그림', 1, 0, 'melee'))))
    set({ hp: 9, keys: { Z: 'new', C: 'other' } })
    expect(repairSkillMotion(game, id, shortName, 'attack', 'rebind', ['X'])).toEqual({ ok: true })
    expect(JSON.parse(readFileSync(file(), 'utf8')).characters[shortName]).toEqual({ hp: 9, keys: { Z: 'new', C: 'other', X: id } })
  })

  it('does not call a broken skill file or a deleted character a missing skill', () => {
    writeFileSync(skillFile(), '{')
    writeFileSync(file(), JSON.stringify({ version: 1, characters: { [shortName]: { keys: { X: id } }, deleted: { keys: { Z: 'old' } } } }))
    expect(listPlayAssets(game).missingSkillKeys).toBeUndefined()
  })
})

it('warns only for a deleted motion and unbinds only the chosen skill on request', () => {
  writeMotionEdition(1, 'attack', 4)
  importAixelBundle(bundle, game)
  const skill = newSkill('slime-strike', '센 주먹', shortName, 'attack', 4, 2, 'melee')
  const original = JSON.stringify(skillDefinition(skill))
  writeFileSync(skillFile(), original)
  const shot = newSkill('shot', '발사', shortName, 'shot', 4, 2, 'projectile')
  mkdirSync(join(game, 'assets/skills/shot'))
  writeFileSync(join(game, 'assets/skills/shot/skill.json'), JSON.stringify(skillDefinition(shot)))
  const file = join(game, 'workbench-characters.json')
  const settings = JSON.stringify({ version: 1, characters: { [shortName]: { keys: { Z: shot.id, X: skill.id } } } })
  writeFileSync(file, settings)
  writeManifest({ exportVersion: 2 })
  copyFileSync(join(fixtureDir, 'asset.json'), join(bundle, 'asset.json'))
  const missing = () => listPlayAssets(game).skills.filter(entry => entry.removedMotion).map(entry => entry.id)
  expect(missing()).toEqual([])
  expect(apply(planAixelImport(bundle, game), { ['removed:' + attackId]: { kind: 'removed-motion', pick: 'delete' } }).status).toBe('updated')
  expect(missing()).toEqual([skill.id])
  expect(readFileSync(file, 'utf8')).toBe(settings)
  expect(repairSkillMotion(game, skill.id, shortName, 'shot', 'unbind').ok).toBe(false)
  expect(repairSkillMotion(game, shot.id, shortName, 'shot', 'unbind').ok).toBe(false)
  expect(repairSkillMotion(game, skill.id, shortName, 'attack', 'unbind')).toEqual({ ok: true })
  expect(JSON.parse(readFileSync(file, 'utf8')).characters[shortName].keys).toEqual({ Z: shot.id })
  expect(readFileSync(skillFile(), 'utf8')).toBe(original)
})

it.each([true, false])('leaves Z to the next attack when the first one loses its motion (another attack: %s)', another => {
  writeMotionEdition(1, 'attack', 4)
  const plan = planAixelImport(bundle, game)
  expect(plan.suggested?.role).toBe('player')
  expect(apply(plan).status).toBe('installed')
  const add = (id: string, motion: string) => {
    mkdirSync(join(game, 'assets/skills', id), { recursive: true })
    writeFileSync(join(game, 'assets/skills', id, 'skill.json'), JSON.stringify(skillDefinition(newSkill(id, id, shortName, motion, 1, 0, 'melee'))))
  }
  add('a-first', 'attack')
  if (another) add('b-next', '기준그림')
  const keys = () => Object.fromEntries(listPlayAssets(game).skills.map(entry => [entry.id, entry.playerKeys]))
  expect(keys()['a-first']).toEqual(['Z'])
  writeManifest({ exportVersion: 2 })
  copyFileSync(join(fixtureDir, 'asset.json'), join(bundle, 'asset.json'))
  const next = planAixelImport(bundle, game)
  const choice = next.choices.find(one => one.kind === 'removed-motion')
  expect(choice?.kind === 'removed-motion' && choice.uses[0].lostKeys).toEqual(another ? undefined : ['Z'])
  expect(apply(next, { ['removed:' + attackId]: { kind: 'removed-motion', pick: 'delete' } }).status).toBe('updated')
  expect(keys()).toEqual(another ? { 'a-first': undefined, 'b-next': ['Z'] } : { 'a-first': undefined })
  const settings = readFileSync(join(game, 'workbench-characters.json'), 'utf8')
  expect(repairSkillMotion(game, 'a-first', shortName, 'attack', 'unbind').ok).toBe(false)
  expect(readFileSync(join(game, 'workbench-characters.json'), 'utf8')).toBe(settings)
  expect(repairSkillMotion(game, 'a-first', shortName, 'attack', 'restore')).toEqual({ ok: true })
  expect(keys()['a-first']).toEqual(['Z'])
})

it('restores a deleted motion after a later import and edits, and later editions neither remove nor replace it unasked', () => {
  const { picture } = writeMotionEdition(1, 'attack', 4)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const skill = newSkill('slime-strike', '센 주먹', shortName, 'attack', 4, 2, 'melee')
  writeFileSync(skillFile(), JSON.stringify(skillDefinition(skill)))
  const dir = join(game, destination), layoutFile = join(dir, 'asset.json')
  const without = (exportVersion: number) => {
    copyFileSync(join(fixtureDir, 'asset.json'), join(bundle, 'asset.json'))
    writeManifest({ exportVersion })
  }
  without(2)
  expect(apply(planAixelImport(bundle, game), { ['removed:' + attackId]: { kind: 'removed-motion', pick: 'delete' } }).status).toBe('updated')

  const punch = flatPicture(2, 2, 40), punchId = randomUUID()
  writeManifest({ exportVersion: 3, motions: { ...fixture.motions, punch: { motionId: punchId } } })
  addBundleFiles({ 'punch.png': punch, 'asset.json': JSON.stringify({ ...layout, motions: { ...layout.motions,
    punch: { frameWidth: 2, frameHeight: 2, frameCount: 1, durations: [75] } } }) })
  expect(apply(planAixelImport(bundle, game)).status).toBe('updated')
  const edited = JSON.stringify(skillDefinition({ ...skill, damage: 7 }))
  writeFileSync(skillFile(), edited)
  const settings = JSON.stringify({ version: 1, characters: { [shortName]: { keys: { C: skill.id } } } })
  writeFileSync(join(game, 'workbench-characters.json'), settings)
  const before = JSON.parse(readFileSync(layoutFile, 'utf8'))

  expect(repairSkillMotion(game, skill.id, shortName, 'attack', 'restore')).toEqual({ ok: true })
  const { attack, ...others } = JSON.parse(readFileSync(layoutFile, 'utf8')).motions
  expect(attack).toMatchObject({ frameCount: 4 })
  expect(others).toEqual(before.motions)
  expect(readFileSync(join(dir, 'punch.png'))).toEqual(punch)
  expect(readFileSync(skillFile(), 'utf8')).toBe(edited)
  expect(readFileSync(join(game, 'workbench-characters.json'), 'utf8')).toBe(settings)

  without(4)
  const later = planAixelImport(bundle, game)
  expect(later.choices.map(({ id }) => id)).toEqual(['removed:' + punchId])
  expect(apply(later, { ['removed:' + punchId]: { kind: 'removed-motion', pick: 'keep' } }).status).toBe('updated')
  expect(readFileSync(join(dir, 'attack.png'))).toEqual(picture)
  writeMotionEdition(5, 'attack', 3)
  expect(planAixelImport(bundle, game).rejoin?.motions).toMatchObject([{ name: 'attack', gameName: 'attack' }])
  expect(readFileSync(join(dir, 'attack.png'))).toEqual(picture)
})

it('keeps the last sent sheet through two missing editions and reconnects the same ID to the edited game motion', () => {
  writeMotionEdition(1, 'attack', 4)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const path = join(game, destination, 'attack.png')
  const edited = PNG.sync.read(readFileSync(path))
  edited.data.fill(150)
  const local = PNG.sync.write(edited)
  writeFileSync(path, local)
  const skill = skillFile()
  const settings = JSON.stringify({ version: 1, name: '공격', character: shortName, motion: 'attack' })
  writeFileSync(skill, settings)
  copyFileSync(join(fixtureDir, 'asset.json'), join(bundle, 'asset.json'))
  writeManifest({ exportVersion: 2 })
  expect(apply(planAixelImport(bundle, game), { ['removed:' + attackId]: { kind: 'removed-motion', pick: 'keep' } }).status).toBe('updated')
  writeManifest({ exportVersion: 3 })
  expect(apply(planAixelImport(bundle, game)).status).toBe('updated')
  writeMotionEdition(4, 'attack', 4)
  const plan = planAixelImport(bundle, game)
  expect(plan.motions).toContainEqual(expect.objectContaining({ gameName: 'attack', motionId: attackId }))
  expect(plan.files.find(row => row.path === 'attack.png')?.state).toBe('game-changed')
  expect(apply(plan).status).toBe('updated')
  expect(readFileSync(path)).toEqual(local)
  expect(readFileSync(skill, 'utf8')).toBe(settings)
})

it('asks for a game motion without a recorded ID and protects the local drawing after linking', () => {
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const { motion, picture } = writeMotionEdition(2, '인사', 4)
  const path = join(game, destination, 'asset.json')
  const current = JSON.parse(readFileSync(path, 'utf8'))
  current.motions['인사'] = motion
  writeFileSync(path, JSON.stringify(current))
  const changed = PNG.sync.read(picture)
  changed.data.fill(200)
  const edited = PNG.sync.write(changed)
  const sheet = join(game, destination, '인사.png')
  writeFileSync(sheet, edited)
  const ask = planAixelImport(bundle, game)
  expect(ask.rejoin?.motions).toMatchObject([{ name: '인사', gameName: '인사' }])
  const id = ask.rejoin!.motions[0].id
  const plan = planAixelImport(bundle, game, undefined, { [id]: { pick: 'link' } })
  expect(plan.choices).toContainEqual(expect.objectContaining({ id: 'file:인사.png' }))
  expect(apply(plan, { 'file:인사.png': { kind: 'file', pick: 'keep-game' } }).status).toBe('updated')
  writeMotionEdition(3, '인사', 4)
  expect(apply(planAixelImport(bundle, game)).status).toBe('updated')
  expect(readFileSync(sheet)).toEqual(edited)
})

it.each(['link', 'skip', 'rename'] as const)('asks before merging Jump with jump, then remembers %s', pick => {
  writeMotionEdition(1, 'Jump', 4)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  rmSync(join(bundle, 'Jump.png'))
  const send = (version: number) => {
    writeMotionEdition(version, 'jump', 4)
    const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8'))
    manifest.motions.jump.motionId = 'a124d895-2007-47cb-a563-6cc16ddbbd99'
    writeManifest(manifest)
  }
  send(2)
  const first = planAixelImport(bundle, game)
  expect(first.rejoin?.motions, first.why ?? first.status).toMatchObject([{ name: 'jump', gameName: 'Jump', suggested: 'jump 2', skipped: false }])
  const id = first.rejoin!.motions[0].id
  expect(apply(first).status).toBe('stale')
  expect(planAixelImport(bundle, game, undefined, { [id]: { pick: 'rename', name: 'JUMP' } }).rejoin).toBeDefined()
  const plan = planAixelImport(bundle, game, undefined, { [id]: pick === 'rename' ? { pick, name: '도약' } : { pick } })
  expect(plan.rejoin).toBeUndefined()
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  const names = Object.keys(JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8')).motions)
  expect(names).toContain('Jump')
  expect(names).not.toContain('jump')
  expect(names.includes('도약')).toBe(pick === 'rename')
  expect(planAixelImport(bundle, game).status).toBe('same')
  send(3)
  const next = planAixelImport(bundle, game)
  if (pick === 'skip') {
    expect(next.rejoin?.motions).toMatchObject([{ skipped: true }])
    return
  }
  expect(next.rejoin).toBeUndefined()
  expect(apply(next)).toMatchObject({ status: 'updated' })
})

it('shows published and versioned rooms that pin a removed standing picture', () => {
  writeMotionEdition(1, '서 있기', 1)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const room = 'generated/rooms/plaza'
  const map = JSON.stringify({ actorAssets: { [shortName]: { file: 'res://' + destination + '/서 있기.png' } } })
  mkdirSync(join(game, room, '3'), { recursive: true })
  writeFileSync(join(game, room, '3/map.json'), map)
  writeFileSync(join(game, room, 'published.tscn'), '[node]\nmap_json = ' + JSON.stringify(map) + '\n')
  writeManifest({ exportVersion: 2 })
  writeFileSync(join(bundle, 'asset.json'), readFileSync(join(fixtureDir, 'asset.json')))
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'removed-motion', gameName: '서 있기', uses: [
    { file: room + '/published.tscn' }, { file: room + '/3/map.json' }
  ] }])
})

it('previews the original idle before a newly added one even when the bundle reverses them', () => {
  writeMotionEdition(1, '대기', 1)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const { motion, picture } = writeMotionEdition(2, '대기', 1)
  addBundleFiles({
    'asset.json': JSON.stringify({ ...layout, motions: { ...layout.motions, '서 있기': motion, 대기: motion } }),
    '서 있기.png': picture
  }, { motions: { ...fixture.motions, '서 있기': { motionId: '1d884470-da65-4716-b47c-db97869812b4' }, 대기: { motionId: attackId } } })
  const plan = planAixelImport(bundle, game)
  expect(plan.bundleSummary.motions.map(m => m.name)).toEqual(['기준그림', '대기', '서 있기'])
  expect(apply(plan).status).toBe('updated')
  expect(getCharacter(game, shortName)?.motions.map(m => m.name)).toEqual(['기준그림', '대기', '서 있기'])
})

it('ignores loose idle pictures and skips registered sheets that are missing', () => {
  const { picture } = writeMotionEdition(1, '대기', 2)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const dir = join(game, destination)
  renameSync(join(dir, '대기.png'), join(dir, '서 있기.png'))
  const target = getCharacter(game, shortName)!
  expect(target.motions.find(m => m.name.normalize('NFC') === '서 있기')?.unregistered).toBe(true)
  expect(defaultMotion(toCandidate('character', target), 'target')).toBe('기준그림')
  expect(idleMotion(target.motions)?.name).toBe('기준그림')
  expect(idleMotion(target.motions.filter(m => m.unregistered))).toBeUndefined()
  expect(registeredThumb(game, shortName)?.frameWidth).toBe(64)
  writeFileSync(join(dir, '대기.png'), picture)
  expect(registeredThumb(game, shortName)?.frameWidth).toBe(2)
  expect(arenaRules('side', DEFAULT_SCENE, getCharacter(game, shortName)).idle?.durations).toEqual([75, 75])
})

it('inherits the base hurtbox across idle frames and respects explicit invulnerability', () => {
  const body = { id: 'body', from: 0, to: 0, box: { x: 1, y: 2, width: 3, height: 4 } }
  const base = { name: '기준그림', fps: 10, sheet: { frameCount: 1 }, hurtboxes: [body] }
  const idle = { name: '서 있기', fps: 10, sheet: { frameCount: 2 } }
  expect(arenaRules('side', DEFAULT_SCENE, { motions: [base, idle] }).idle?.hurtboxes).toEqual([{ ...body, to: 1 }])
  expect(arenaRules('side', DEFAULT_SCENE, { motions: [base, { ...idle, hurtboxes: [] }] }).idle?.hurtboxes).toEqual([])
  expect(body.to).toBe(0)
})

function addBundleFiles(entries: Record<string, Buffer | string>, changes: Parameters<typeof writeManifest>[0] = {}) {
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8')) as typeof fixture
  for (const [path, bytes] of Object.entries(entries)) {
    mkdirSync(join(bundle, path, '..'), { recursive: true })
    writeFileSync(join(bundle, path), bytes)
  }
  writeManifest({ ...manifest, ...changes,
    files: { ...manifest.files, ...Object.fromEntries(Object.entries(entries).map(([path, bytes]) => [path, sha256(bytes)])) } })
}

function directionEdition(edition = 1, groundY?: { se: number; ne: number }, picture: Buffer = readFileSync(join(bundle, png))) {
  writeCutEdition(edition, ['a'])
  const current = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8')) as typeof layout
  const directions = { set: 'quarter', base: 'se', drawn: ['se', 'ne'], flip: { sw: 'se', nw: 'ne' } }
  const path = '기준그림-ne.png'
  addBundleFiles({ 'asset.json': JSON.stringify({ ...current, directions: { ...directions, groundY } }), [path]: picture })
  return { path, directions }
}

it.each([true, false])('blocks a shadow switch to baked=%s for omitted sheets even after keeping them', baked => {
  const { path } = directionEdition()
  const shadow = baked ? undefined : 'baked'
  addBundleFiles({}, { shadow })
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const dir = join(game, destination)
  const snapshot = () => ['asset.json', path, 'attack.png', '.workbench-registration'].map(file => readFileSync(join(dir, file)))
  const checkBlocked = (edition: number) => {
    const before = snapshot()
    writeManifest({ exportVersion: edition, shadow: baked ? 'baked' : undefined })
    const plan = planAixelImport(bundle, game)
    expect(plan.status).toBe('blocked')
    expect(plan.why).toContain(path)
    expect(plan.why).toContain('attack.png')
    expect(plan.why).toContain('함께 보내세요')
    expect(plan.shadowChange).toBeUndefined()
    expect(apply(plan)).toMatchObject({ status: 'stale', why: plan.why })
    expect(snapshot()).toEqual(before)
  }
  copyFileSync(join(fixtureDir, 'asset.json'), join(bundle, 'asset.json'))
  checkBlocked(2)
  writeManifest({ exportVersion: 2, shadow })
  expect(apply(planAixelImport(bundle, game), {
    ['removed:' + attackId]: { kind: 'removed-motion', pick: 'keep' },
    ['removed-direction:' + path]: { kind: 'removed-direction', pick: 'keep' }
  }).status).toBe('updated')
  checkBlocked(3)
  // The retained ID now proves the returning motion belongs to this character.
  directionEdition(3)
  addBundleFiles({}, { shadow: baked ? 'baked' : undefined })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'update' })
})

it.each([true, false])('allows a shadow switch to baked=%s with every direction and motion included', baked => {
  directionEdition()
  addBundleFiles({}, { shadow: baked ? undefined : 'baked' })
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  directionEdition(2)
  addBundleFiles({}, { shadow: baked ? 'baked' : undefined })
  expect(importAixelBundle(bundle, game).status).toBe('updated')
  const installed = JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8'))
  expect(installed.bakedShadow).toBe(baked ? true : undefined)
  expect(installed.motions).toMatchObject({ attack: { frameCount: 1 }, '기준그림-ne': { dir: 'ne' } })
})

it('allows a shadow switch with a renamed motion and an unrelated game image', () => {
  writeMotionEdition(1, 'attack', 1)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  const dir = join(game, destination)
  copyFileSync(join(dir, png), join(dir, 'portrait.png'))
  writeMotionEdition(2, 'strike', 1)
  addBundleFiles({}, { shadow: 'baked' })
  expect(importAixelBundle(bundle, game).status).toBe('updated')
  expect(existsSync(join(dir, 'attack.png'))).toBe(false)
  expect(existsSync(join(dir, 'strike.png'))).toBe(true)
  expect(existsSync(join(dir, 'portrait.png'))).toBe(true)
})

it('installs motion foot rows with their sheets and keeps the row of a game-edited sheet', () => {
  const publish = (edition: number, cut: string, directionGroundY?: number) => {
    writeCutEdition(edition, [cut])
    const asset = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
    asset.motions.attack.directionGroundY = directionGroundY
    addBundleFiles({ 'asset.json': JSON.stringify(asset) })
  }
  const dir = join(game, destination)
  const installed = () => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).motions.attack
  publish(1, 'a', 0)
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  expect(installed()).toMatchObject({ directionGroundY: 0 })
  expect(installed()).not.toHaveProperty('hand')
  expect(installed()).not.toHaveProperty('partRig')

  const edit = cutPicture(['a'], 123)
  writeFileSync(join(dir, 'attack.png'), edit)
  publish(2, 'a', 1)
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(readFileSync(join(dir, 'attack.png'))).toEqual(edit)
  expect(installed()).toMatchObject({ directionGroundY: 0 })

  publish(3, 'b')
  const answers = { 'file:attack.png': { kind: 'file', pick: 'take-bundle' } } as const
  expect(apply(planAixelImport(bundle, game), answers)).toMatchObject({ status: 'updated' })
  expect(installed()).not.toHaveProperty('directionGroundY')
})

it('installs the walking distances and floor cuts of the picture that stays, and never leaves old ones on a new picture', () => {
  const publish = (edition: number, cuts: string[], values: { strides?: unknown; grounded?: unknown; lifts?: unknown }) => {
    writeCutEdition(edition, cuts)
    const asset = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
    Object.assign(asset.motions.attack, values)
    addBundleFiles({ 'asset.json': JSON.stringify(asset) })
  }
  const dir = join(game, destination)
  const installed = () => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).motions.attack
  publish(1, ['a', 'b'], { strides: [14, 12.5], grounded: [true, false] })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  expect(installed()).toMatchObject({ strides: [14, 12.5], grounded: [true, false] })

  // Only the measurements changed.
  publish(2, ['a', 'b'], { strides: [13, 13], grounded: [true, false], lifts: [0, 0.25] })
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(installed()).toMatchObject({ strides: [13, 13], grounded: [true, false] })
  expect(installed().lifts).toEqual([0, 0.25])

  // The game's own picture stays with its own values.
  writeFileSync(join(dir, 'attack.png'), cutPicture(['a', 'b'], 123))
  publish(3, ['a', 'b'], { strides: [9, 9] })
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(installed()).toMatchObject({ strides: [13, 13], grounded: [true, false] })
  expect(installed().lifts).toEqual([0, 0.25])

  // A new picture without usable values goes by time again, and still installs.
  publish(4, ['a', 'c'], { strides: [9, 0], lifts: [0, 2] })
  const answers = { 'file:attack.png': { kind: 'file', pick: 'take-bundle' } } as const
  expect(apply(planAixelImport(bundle, game), answers)).toMatchObject({ status: 'updated' })
  expect(installed()).not.toHaveProperty('strides')
  expect(installed()).not.toHaveProperty('grounded')
  expect(installed()).not.toHaveProperty('lifts')
})

it('updates or clears the motion foot row when it keeps the same pixels in a different encoding', () => {
  writeCutEdition(1, ['a'])
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const dir = join(game, destination)
  const local = readFileSync(join(dir, 'attack.png'))
  const incoming = PNG.sync.write(PNG.sync.read(local), { deflateLevel: 0 })
  expect(incoming).not.toEqual(local)
  for (const [edition, directionGroundY] of [[2, 1], [3, undefined]] as const) {
    writeCutEdition(edition, ['a'])
    const meta = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
    meta.motions.attack.directionGroundY = directionGroundY
    addBundleFiles({ 'asset.json': JSON.stringify(meta), 'attack.png': incoming })
    expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
    expect(readFileSync(join(dir, 'attack.png'))).toEqual(local)
    expect(JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).motions.attack.directionGroundY).toBe(directionGroundY)
  }
})

it('registers a direction-only v2 bundle with its drawn PNG and cut IDs', () => {
  const { path, directions } = directionEdition()
  expect(importAixelBundle(bundle, game)).toEqual({ status: 'installed', dir: destination })
  expect(readFileSync(join(game, destination, path))).toEqual(readFileSync(join(bundle, path)))
  for (const direction of ['se', 'sw', 'nw']) {
    expect(existsSync(join(game, destination, `기준그림-${direction}.png`))).toBe(false)
  }
  expect(getCharacter(game, shortName)).toMatchObject({ directions, hasPartRig: false, aixelManaged: true })
  expect(registeredAssets(game).assets[0].detail).toBe('동작 1개 · 방향 그림 1개')
  const installed = JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8'))
  expect(installed.motions['기준그림-ne']).toEqual({ ...layout.motions.기준그림, of: '기준그림', dir: 'ne' })
  expect(record()).toMatchObject({ aixelCutIds: { 기준그림: ['base'], attack: ['a'] } })
})

it('registers foot rows for each PNG and retains the row that belongs to a kept game picture', () => {
  const { path } = directionEdition(1, { se: 61, ne: 0 })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const installed = () => JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8')).motions
  expect(installed()['기준그림'].directionGroundY).toBe(61)
  expect(installed()['기준그림-ne'].directionGroundY).toBe(0)
  const target = join(game, destination, path)
  const image = PNG.sync.read(readFileSync(target))
  image.data.set([23, 17, 12, 255], 0)
  const edited = PNG.sync.write(image)
  writeFileSync(target, edited)

  directionEdition(2, { se: 60, ne: 58 })
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(installed()['기준그림'].directionGroundY).toBe(60)
  expect(installed()['기준그림-ne'].directionGroundY).toBe(0)
  expect(readFileSync(target)).toEqual(edited)

  image.data.set([47, 37, 27, 255], 0)
  const replacement = PNG.sync.write(image)
  directionEdition(3, { se: 64, ne: 57 }, replacement)
  const answer = { ['file:' + path]: { kind: 'file', pick: 'take-bundle' } } as const
  expect(apply(planAixelImport(bundle, game), answer)).toMatchObject({ status: 'updated' })
  expect(installed()['기준그림']).not.toHaveProperty('directionGroundY')
  expect(installed()['기준그림-ne'].directionGroundY).toBe(57)
  expect(readFileSync(target)).toEqual(replacement)

  directionEdition(4)
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(installed()['기준그림-ne']).not.toHaveProperty('directionGroundY')
})

it.each([false, true])('installs a re-encoded direction picture and its foot row according to game edits (%s)', gameEdited => {
  const { path } = directionEdition()
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const old = readFileSync(join(game, destination, path))
  const decoded = PNG.sync.read(old)
  const incoming = PNG.sync.write(decoded, { deflateLevel: 0 })
  expect(incoming).not.toEqual(old)
  expect(PNG.sync.read(incoming).data).toEqual(decoded.data)
  const local = gameEdited ? PNG.sync.write(decoded, { deflateLevel: 1 }) : old
  if (gameEdited) {
    expect(local).not.toEqual(old)
    expect(local).not.toEqual(incoming)
    for (const file of [png, path]) writeFileSync(join(game, destination, file), local)
  }

  directionEdition(2, { se: 61, ne: 59 }, incoming)
  addBundleFiles({ [png]: incoming })
  const plan = planAixelImport(bundle, game)
  for (const file of [png, path]) {
    expect(plan.files).toContainEqual(expect.objectContaining({ path: file, state: 'unchanged', base: sha256(old),
      game: sha256(local), bundle: sha256(incoming) }))
  }
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  for (const file of [png, path]) expect(readFileSync(join(game, destination, file))).toEqual(gameEdited ? local : incoming)
  const installed = JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8'))
  expect(installed.motions['기준그림'].directionGroundY).toBe(61)
  expect(installed.motions['기준그림-ne'].directionGroundY).toBe(59)
})

it('W222: asks before a direction picture edited in the game is replaced, also after an update that left it alone', () => {
  const { path } = directionEdition()
  importAixelBundle(bundle, game)
  const file = join(game, destination, path)
  const image = PNG.sync.read(readFileSync(file))
  image.data.set([255, 0, 0, 255], 0)
  const edited = PNG.sync.write(image)
  writeFileSync(file, edited)
  directionEdition(2)
  expect(planAixelImport(bundle, game).choices).toEqual([])
  importAixelBundle(bundle, game)
  expect(readFileSync(file)).toEqual(edited)
  image.data.set([0, 0, 255, 255], 4)
  directionEdition(3, undefined, PNG.sync.write(image))
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'file', id: 'file:' + path }])
})

it('keeps game motion metadata and installs only an in-bounds direction foot row', () => {
  directionEdition(1, { se: 64, ne: 0 })
  const source = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
  source.motions['기준그림'].groundY = 50
  addBundleFiles({ 'asset.json': JSON.stringify(source) })
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'installed' })
  const path = join(game, destination, 'asset.json')
  const installed = JSON.parse(readFileSync(path, 'utf8'))
  expect(installed.motions['기준그림']).not.toHaveProperty('directionGroundY')
  expect(installed.motions['기준그림-ne'].directionGroundY).toBe(0)

  installed.motions['기준그림'].groundY = 51
  installed.motions['기준그림-ne'].groundY = 52
  installed.motions.attack.groundY = 1
  writeFileSync(path, JSON.stringify(installed))
  directionEdition(2, { se: 60, ne: 59 })
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(path, 'utf8')).motions).toMatchObject({
    기준그림: { groundY: 51, directionGroundY: 60 },
    '기준그림-ne': { groundY: 52, directionGroundY: 59 },
    attack: { groundY: 1 }
  })
})

it.each(['keep', 'delete'] as const)('lets the game %s an edited direction picture missing from the new edition', pick => {
  const { path } = directionEdition(1, { se: 61, ne: 59 })
  importAixelBundle(bundle, game)
  const target = join(game, destination, path)
  const image = PNG.sync.read(readFileSync(target))
  image.data.set([23, 17, 12, 255], 0)
  const edited = PNG.sync.write(image)
  writeFileSync(target, edited)
  const directions = { set: 'quarter', base: 'se', drawn: ['se', 'nw'], flip: { sw: 'se', ne: 'nw' } }
  const next = '기준그림-nw.png'
  function publishEdition(edition: number) {
    writeCutEdition(edition, ['a'])
    const current = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
    addBundleFiles({ 'asset.json': JSON.stringify({ ...current, directions }), [next]: readFileSync(join(bundle, png)) })
  }
  publishEdition(2)
  const plan = planAixelImport(bundle, game)
  const id = 'removed-direction:' + path
  expect(plan.choices).toEqual([{ id, kind: 'removed-direction', path, gameName: '기준그림-ne', direction: 'ne' }])
  expect(plan.files).toContainEqual(expect.objectContaining({ path, state: 'bundle-removed' }))
  expect(plan.motions.map(motion => motion.gameName ?? motion.bundleName)).not.toContain('기준그림-ne')
  expect(apply(plan, { [id]: { kind: 'removed-direction', pick } })).toMatchObject({ status: 'updated' })
  expect(existsSync(target)).toBe(pick === 'keep')
  expect(existsSync(join(game, destination, next))).toBe(true)
  const installed = JSON.parse(readFileSync(join(game, destination, 'asset.json'), 'utf8'))
  if (pick === 'keep') {
    expect(readFileSync(target)).toEqual(edited)
    expect(installed.motions['기준그림-ne']).toMatchObject({ of: '기준그림', dir: 'ne', directionGroundY: 59 })
    expect(installed.directions).toEqual({ ...directions, drawn: ['se', 'nw', 'ne'], flip: { sw: 'se' } })
  } else {
    expect(installed.motions).not.toHaveProperty('기준그림-ne')
    expect(installed.directions).toEqual(directions)
  }
  publishEdition(3)
  const later = planAixelImport(bundle, game)
  expect(later.choices).toEqual([])
  expect(apply(later)).toMatchObject({ status: 'updated' })
  expect(getCharacter(game, shortName)?.directions).toEqual(installed.directions)
})

it('rejects directions on a v1 manifest', () => {
  directionEdition()
  addBundleFiles({}, { version: 1 })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('방향') })
})

it('rejects a direction-only v2 bundle when its direction PNG is the wrong size', () => {
  const { path } = directionEdition()
  addBundleFiles({ [path]: cutPicture(['a']) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('기준 그림과 방향 그림의 크기가 다릅니다') })
})

it('rejects a later version before installing any files', () => {
  directionEdition()
  addBundleFiles({}, { version: 5 })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('v1, v2, v3이나 v4') })
  expect(existsSync(join(game, destination))).toBe(false)
})

it('rejects rig files in a v2 bundle', () => {
  directionEdition()
  addBundleFiles({ '06-parts/rig.json': '{}' })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('등록할 파일 목록') })
})

it('rejects a key pose pointing into the game rig directory', () => {
  directionEdition()
  const current = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
  const file = '06-parts/layers/arm.png'
  current.motions.attack.keyPoses = { file, columns: 1, frames: [1] }
  addBundleFiles({ 'asset.json': JSON.stringify(current), [file]: cutPicture(['a']) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining(file) })
})

it.each([false, true])('keeps game references when the single rest picture gets a new cut ID (rig: %s)', hasPartRig => {
  writeCutEdition(1, ['a'])
  importAixelBundle(bundle, game)
  const skill = skillFile()
  writeFileSync(skill, JSON.stringify({ version: 1, character: shortName, motion: '기준그림', hitFrame: 0 }))
  writeCutEdition(2, ['a'])
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8')) as typeof fixture
  const image = PNG.sync.read(readFileSync(join(bundle, png)))
  image.data.set([99, 37, 12, 255], 0)
  addBundleFiles({ [png]: PNG.sync.write(image) }, {
    rig: { body: hasPartRig ? 'biped' : null, weaponPart: false, hasPartRig },
    motions: { ...manifest.motions, 기준그림: { ...fixture.motions.기준그림, cutIds: ['rig-base'] } }
  })
  const plan = planAixelImport(bundle, game)
  expect(plan.motions).toContainEqual(expect.objectContaining({ gameName: '기준그림', frameMap: [0] }))
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  expect(JSON.parse(readFileSync(skill, 'utf8'))).toMatchObject({ motion: '기준그림', hitFrame: 0 })
  expect(record()).toMatchObject({ aixelCutIds: { 기준그림: ['rig-base'] } })
  expect(getCharacter(game, shortName)).toMatchObject({ body: hasPartRig ? 'biped' : null, hasPartRig })
  expect(existsSync(join(game, destination, '06-parts'))).toBe(false)
})

it('M53: a character plan carries each motion sheet with its play times; planning installs nothing', () => {
  writeMotionEdition(1, 'attack', 4)
  const plan = planAixelImport(bundle, game)
  expect(plan.bundleSummary.motions).toContainEqual({ name: 'attack', frames: 4, durations: [75, 75, 75, 75],
    sheet: { path: join(realpathSync(bundle), 'attack.png'), frameWidth: 2, frameHeight: 2, frameCount: 4 } })
  expect(existsSync(join(game, destination))).toBe(false)
  expect(existsSync(join(game, '.workbench/aixel-imports'))).toBe(false)
})

it.each([
  ['서 있기', 1, '서 있기'], ['서있기', 1, '서있기'], ['대기', 2, '대기'], ['IDLE', 1, 'IDLE'], ['stand', 1, 'stand'], ['attack', 1, '기준그림']
] as const)('uses the standing frame in the room, card and arena after importing %s', (name, frames, expected) => {
  writeMotionEdition(1, name, frames)
  const plan = planAixelImport(bundle, game)
  expect(plan.bundleSummary.motions).toContainEqual(expect.objectContaining({
    name, frames, sheet: expect.objectContaining({ path: join(realpathSync(bundle), name + '.png') })
  }))
  expect(apply(plan).status).toBe('installed')
  const room = roomResources(game, { view: 'top-down', size: [4, 4], tileSize: 16, tilesets: [], props: [], description: '' },
    { terrains: [], tilesets: [], props: [] }, [])
  expect(room.actors[shortName].file).toBe(join(destination, expected + '.png'))
  expect(registeredThumb(game, shortName)).toMatchObject({ frameCount: 1, frameWidth: expected === '기준그림' ? 64 : 2 })
  expect(registeredBasePicture(game, shortName)).toBe(join(game, destination, png))

  const target = getCharacter(game, shortName)!
  expect(defaultMotion(toCandidate('character', target), 'target')).toBe(expected)
  const standing = target.motions.find((m) => m.name === expected)!
  expect(arenaRules('side', DEFAULT_SCENE, target).idle?.durations).toEqual(standing.durations ?? [Math.round(1000 / standing.fps)])
})

it.each(['side', 'top-down', 'quarter'] as const)('checks the receiver again on apply and keeps B edits on %s', view => {
  addExistingPlayer()
  expect(saveGameMake(productionSettings(game), view, 20, 2)).toEqual({ ok: true })
  const library = join(root, 'library')
  const receiver = { id: 'B', aixelLibrary: library }
  const wrong = { ...receiver, id: 'A' }
  const profiles = { profile: { gameId: 'A', version: 1 }, targetProfile: { gameId: 'B', version: 2 } }
  const old = join(library, 'exports', fixture.assetId)
  cpSync(fixtureDir, old, { recursive: true })
  expect(planAixelImport(old, game, receiver).status).toBe('first-install')
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: fixture.libraryId, name: '작업실' }))
  bundle = join(library, 'exports-by-game', 'B', fixture.assetId)
  mkdirSync(join(library, 'exports-by-game'))
  writeFileSync(dirname(bundle), 'invalid')
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'B' })).toMatchObject({ entries: [{ bundle: old }] })
  renameSync(dirname(bundle), join(library, 'invalid'))
  cpSync(fixtureDir, bundle, { recursive: true })
  mkdirSync(join(library, 'profiles'))
  writeFileSync(join(library, 'profiles', 'B.json'), JSON.stringify({ ...profiles.targetProfile, referenceHeight: 40 }))
  writeManifest({ ...profiles, profile: profiles.targetProfile })
  expect(planAixelImport(bundle, game, receiver).suggested?.gameScale).toBe(1)
  writeManifest({ ...profiles, creationHeight: 32 })
  expect(planAixelImport(bundle, game, receiver).suggested?.gameScale).toBe(40 / 32)
  writeManifest({ ...profiles, bodySize: { measure: 'length', times: 1.5, cells: 48, personHeight: 32 } })
  expect(planAixelImport(bundle, game, receiver).suggested?.gameScale).toBe(40 / 32)
  writeManifest(profiles)
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'B' })).toMatchObject({ entries: [{ bundle }] })
  expect(planAixelImport(bundle, game, wrong).status).toBe('blocked')
  expect(planAixelImport(old, game, receiver).status).toBe('blocked')
  const backup = join(dirname(bundle), '.old-abc12345')
  renameSync(bundle, backup)
  const other = join(dirname(bundle), '.old-11111111')
  cpSync(backup, other, { recursive: true })
  writeFileSync(join(other, 'export.json'), JSON.stringify({ ...fixture, ...profiles, libraryId: 'other', exportVersion: 9 }))
  cpSync(backup, join(dirname(bundle), '.tmp-22222222'), { recursive: true })
  expect.soft(planAixelImport(other, game, receiver).status).toBe('blocked')
  expect.soft(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'B' })).toMatchObject({ entries: [{ bundle: backup }] })
  expect.soft(planAixelImport(old, game, receiver).status).toBe('blocked')
  expect.soft(planAixelImport(backup, game, receiver).status).toBe('first-install')
  renameSync(backup, bundle)
  cpSync(bundle, backup, { recursive: true })
  expect(planAixelImport(backup, game, receiver).status).toBe('blocked')
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'B' })).toMatchObject({ entries: [{ bundle }] })
  const plan = planAixelImport(bundle, game, receiver)
  expect(plan).toMatchObject({ status: 'first-install', suggested: { gameScale: 40 / 48 }, notes: [expect.stringContaining('정수배')] })
  const request = { bundle, planHash: plan.planHash, comparison: plan.comparison, answers: {}, gameValues: plan.suggested ?? undefined }
  expect(applyAixelImport(game, request, undefined, wrong).status).toBe('stale')
  expect(existsSync(join(game, destination))).toBe(false)
  expect(planAixelImport(bundle, game).status).toBe('blocked')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  const identity = (id: string) => writeFileSync(join(game, '.workbench/game-id.json'), JSON.stringify({ version: 1, id, folder: realpathSync(game) }))
  identity('A')
  expect(() => importAixelBundle(bundle, game)).toThrow('다른 게임')
  expect(applyAixelImport(game, request).status).toBe('stale')
  identity('B')
  expect(planAixelImport(bundle, game).status).toBe('first-install')
  expect(applyAixelImport(game, request).status).toBe('installed')
  expect(installedAixelProfileCandidate(game)).toBe('B')
  expect(() => importAixelBundle(bundle, game)).not.toThrow()
  const path = join(game, destination, png)
  const image = PNG.sync.read(readFileSync(path))
  image.data.set([48, 25, 100, 255], 0)
  const local = PNG.sync.write(image)
  writeFileSync(path, local)
  const next = writeEdition2()
  writeManifest({ ...profiles, exportVersion: 3, files: { ...fixture.files, [png]: sha256(next) } })
  const update = planAixelImport(bundle, game, receiver)
  expect(applyAixelImport(game, { bundle, planHash: update.planHash, comparison: update.comparison,
    answers: { ['file:' + png]: { kind: 'file', pick: 'keep-game' } } }, undefined, receiver).status).toBe('updated')
  expect(readFileSync(path)).toEqual(local)
  expect(planAixelImport(bundle, game, receiver).gameKeeps?.gameScale).toBe(40 / 48)
})

it('keeps a 60px boss taller than a person when the receiving game uses 32px instead of 48px', () => {
  addExistingPlayer()
  expect(saveGameMake(productionSettings(game), 'top-down', 16, 2)).toEqual({ ok: true })
  const library = join(root, 'library')
  bundle = join(library, 'exports-by-game', 'B', fixture.assetId)
  cpSync(fixtureDir, bundle, { recursive: true })
  mkdirSync(join(library, 'profiles'))
  writeFileSync(join(library, 'profiles', 'A.json'), JSON.stringify({ gameId: 'A', version: 1, referenceHeight: 48 }))
  writeFileSync(join(library, 'profiles', 'B.json'), JSON.stringify({ gameId: 'B', version: 1, referenceHeight: 55 }))
  const image = PNG.sync.read(readFileSync(join(bundle, png)))
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    image.data[(y * image.width + x) * 4 + 3] = y < 60 ? 255 : 0
  }
  const bytes = PNG.sync.write(image)
  writeFileSync(join(bundle, png), bytes)
  writeManifest({ profile: { gameId: 'A', version: 1 }, targetProfile: { gameId: 'B', version: 1 }, files: { ...fixture.files, [png]: sha256(bytes) } })
  const scale = () => planAixelImport(bundle, game, { id: 'B', aixelLibrary: library }).suggested?.gameScale
  expect(scale()).toBe(32 / 48)
  writeFileSync(join(library, 'profiles', 'A.json'), JSON.stringify({ gameId: 'A', version: 2, referenceHeight: 80 }))
  expect(scale()).toBe(32 / 60)
})

it.each([[84, 48, 2, 1], [28, 42, 2, 3], [84, 20, 2, 1], [50, 48, 2, 2]])('W176: a %ipx hero in a game of %ipx cells × %i is suggested ×%i, whatever height the first game used', (tall, tile, ratio, scale) => {
  expect(saveGameMake(productionSettings(game), 'side', tile, ratio)).toEqual({ ok: true })
  const library = join(root, 'library')
  bundle = join(library, 'exports-by-game', 'B', fixture.assetId)
  cpSync(fixtureDir, bundle, { recursive: true })
  writeMotionEdition(1, 'walk', 2)
  const walking = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8'))
  const size = 96
  const image = new PNG({ width: size, height: size })
  for (let y = size - tall; y < size; y++) for (let x = 0; x < size; x++) image.data.fill(255, (y * size + x) * 4, (y * size + x) * 4 + 4)
  const bytes = PNG.sync.write(image)
  const data = JSON.parse(readFileSync(join(bundle, 'asset.json'), 'utf8'))
  const base = png.replace('.png', '')
  data.motions[base] = { ...data.motions[base], frameWidth: size, frameHeight: size }
  const asset = JSON.stringify(data)
  writeFileSync(join(bundle, png), bytes)
  writeFileSync(join(bundle, 'asset.json'), asset)
  const send = (goal?: string) => writeManifest({ ...walking, goal, creationHeight: 32, profile: { gameId: 'A', version: 1 }, targetProfile: { gameId: 'B', version: 1 },
    files: { ...walking.files, [png]: sha256(bytes), 'asset.json': sha256(asset) } })
  const plan = () => planAixelImport(bundle, game, { id: 'B', aixelLibrary: library })
  send('move')
  expect(plan()).toMatchObject({ suggested: { role: 'player', gameScale: scale }, scaleWhy: `그림 키 ${tall}px · 이 게임 기준 키 ${tile * ratio}px에 가장 가까운 ${scale}배` })
  addExistingPlayer()
  // Not made as a hero, or without a goal: the size keeps its proportion to a person.
  for (const goal of ['stand', undefined]) {
    send(goal)
    expect(plan()).toMatchObject({ suggested: { role: 'enemy', gameScale: tile * ratio / 32 }, roleScales: { player: { gameScale: scale }, other: { gameScale: tile * ratio / 32 } } })
  }
})

function sentToA() {
  const library = join(root, 'library')
  bundle = join(library, 'exports-by-game', 'A', fixture.assetId)
  cpSync(fixtureDir, bundle, { recursive: true })
  const targetProfile = { gameId: 'A', version: 1 }
  writeManifest({ targetProfile })
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, '.workbench/game-id.json'), JSON.stringify({ version: 1, id: 'A', folder: realpathSync(game) }))
  return { library, targetProfile }
}

it('CLI rejects a dedicated send in an unregistered copy but accepts a move', () => {
  sentToA()
  const copy = join(root, 'copy')
  cpSync(game, copy, { recursive: true })
  expect(() => importAixelBundle(bundle, copy)).toThrow('등록')
  expect(existsSync(join(copy, destination))).toBe(false)
  const moved = join(root, 'moved')
  renameSync(game, moved)
  expect(() => importAixelBundle(bundle, moved)).not.toThrow()
})

it('CLI warns before installing a legacy send with an unverifiable profile', () => {
  writeProfileBundle(48, 'biped')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    expect(() => importAixelBundle(bundle, game)).not.toThrow()
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/size-reference.*등록/))
    expect(existsSync(join(game, destination))).toBe(true)
  } finally { warn.mockRestore() }
})

it('lets the same legacy entry through listing and installation when a dedicated edition is invalid', () => {
  const { library, targetProfile } = sentToA()
  writeManifest({ targetProfile, exportVersion: 0 })
  const old = join(library, 'exports', fixture.assetId)
  cpSync(fixtureDir, old, { recursive: true })
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: fixture.libraryId, name: '작업실' }))
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'A' })).toMatchObject({ entries: [{ bundle: old }] })
  expect(planAixelImport(old, game).status).toBe('first-install')
  expect(() => importAixelBundle(old, game)).not.toThrow()
})

it.each(['smooth', 'pixel'] as const)('checks the game palette for targeted %s characters only when needed', display => {
  const { targetProfile } = sentToA()
  expect(saveGameMake(productionSettings(game), 'side', 16, 2)).toEqual({ ok: true })
  writeFileSync(join(game, 'game.gpl'), 'GIMP Palette\n1 2 3\n')
  writeSettings(game, { characterDir: 'assets/characters', palette: 'game.gpl', view: 'side' })
  const sheet = PNG.sync.read(readFileSync(join(bundle, png)))
  for (let i = 0; i < sheet.data.length; i += 4) if (sheet.data[i + 3]) sheet.data[i] = 250
  const bytes = PNG.sync.write(sheet), asset = Buffer.from(JSON.stringify({ ...layout, display }))
  writeFileSync(join(bundle, png), bytes)
  writeFileSync(join(bundle, 'asset.json'), asset)
  writeManifest({ targetProfile, targetCamera: 'side', files: { ...fixture.files, [png]: sha256(bytes), 'asset.json': sha256(asset) } })
  if (display === 'smooth') expect(importAixelBundle(bundle, game).status).toBe('installed')
  else expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('팔레트 밖 색') })
})

it.each(['side', 'quarter', 'top-down'] as const)('rechecks the sent camera and used colors before installing a %s send', view => {
  const { targetProfile } = sentToA()
  const store = productionSettings(game)
  expect(saveGameMake(store, view, 16, 2)).toEqual({ ok: true })
  writeManifest({ targetProfile, targetCamera: view })
  const plan = planAixelImport(bundle, game)
  expect(plan.status).toBe('first-install')
  expect(saveGameMake(store, view === 'quarter' ? 'side' : 'quarter', 16, 2)).toEqual({ ok: true })
  const changed = planAixelImport(bundle, game)
  expect.soft(changed).toMatchObject({ status: 'first-install', notes: expect.arrayContaining([
    expect.stringContaining('캐릭터와 현재 게임의 시점'), expect.stringContaining('보낸 뒤 게임의 시점')
  ]) })
  expect.soft(applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {} })).toMatchObject({ status: 'stale' })
  expect(saveGameMake(store, view, 16, 2)).toEqual({ ok: true })
  writeFileSync(join(game, 'game.gpl'), 'GIMP Palette\n1 2 3\n')
  writeSettings(game, { characterDir: 'assets/characters', palette: 'game.gpl', view: view === 'side' ? 'side' : 'top' })
  expect.soft(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('팔레트') })
  writeManifest({ targetProfile })
  expect(planAixelImport(bundle, game).status).toBe('first-install')
  writeManifest({ targetProfile, targetCamera: view })
  const { data } = PNG.sync.read(readFileSync(join(bundle, png)))
  const colors = new Set<string>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]) colors.add(data.subarray(i, i + 3).join(' '))
  }
  writeFileSync(join(game, 'game.gpl'), ['GIMP Palette', ...colors].join('\n'))
  expect(planAixelImport(bundle, game).status).toBe('first-install')
  expect(existsSync(join(game, destination))).toBe(false)
})

it('installs a character with a different source camera and flags a later destination change', () => {
  const { targetProfile } = sentToA()
  const store = productionSettings(game)
  expect(saveGameMake(store, 'quarter', 16, 2)).toEqual({ ok: true })
  writeManifest({ targetProfile, sourceCamera: 'side', targetCamera: 'quarter' })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'first-install', notes: expect.arrayContaining(['캐릭터와 현재 게임의 시점이 다릅니다 (옆모습 → 쿼터뷰).']) })
  expect(saveGameMake(store, 'side', 16, 2)).toEqual({ ok: true })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'first-install', notes: expect.arrayContaining(['보낸 뒤 게임의 시점이 바뀌었습니다 (쿼터뷰 → 옆모습).']) })
  expect(() => importAixelBundle(bundle, game)).not.toThrow()
  expect(existsSync(join(game, destination))).toBe(true)
})

it('W202: a new character of a side-view game starts with the easy jump, and no one else is given it', () => {
  const file = join(game, 'workbench-characters.json')
  const read = (): Json => JSON.parse(readFileSync(file, 'utf8')) as Json
  const easy = { earlyAttack: true, jump: { lateMs: 100, earlyMs: 100, lowCells: 1.5 } }
  expect(saveGameMake(productionSettings(game), 'top-down').ok).toBe(true)
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  expect(read().characters).toEqual({ [shortName]: { earlyAttack: true } })
  rmSync(file)

  // Registered before the game was seen from the side: a new edition or a role leaves it as it is.
  expect(saveGameMake(productionSettings(game), 'side').ok).toBe(true)
  writeEdition2()
  expect(importAixelBundle(bundle, game).status).toBe('updated')
  expect(existsSync(file)).toBe(false)

  for (const path of [destination, '.workbench/registration', '.workbench/aixel-imports']) rmSync(join(game, path), { recursive: true })
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  expect(read()).toEqual({ version: 1, characters: { [shortName]: easy } })

  for (const path of [destination, '.workbench/registration', '.workbench/aixel-imports']) rmSync(join(game, path), { recursive: true })
  const others = { version: 1, later: true, characters: { hunter: { speed: 160 } } }
  writeFileSync(file, JSON.stringify(others))
  expect(importAixelBundle(bundle, game).status).toBe('installed')
  expect(read()).toEqual({ ...others, characters: { ...others.characters, [shortName]: easy } })
})

function useStrike(settings: Record<string, unknown>) {
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { [shortName]: settings } }))
}

it('W320 shows only the timing that applies to each user, falling back to the role for an unassigned skill', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill('dash')
  const skill = JSON.parse(readFileSync(path, 'utf8'))
  skill.combat.warn = { fromMs: -100, toMs: 210 }
  writeFileSync(path, JSON.stringify(skill))
  sendStrike(2, 1)
  const hints = () => {
    const { warning, delay } = strikesOf(planAixelImport(bundle, game))[0]
    return [warning?.after, delay?.after]
  }
  const attacks = [{ skill: skill.id, to: 3 }]
  expect(hints()).toEqual([undefined, 170])
  useStrike({ attacks })
  expect(hints()).toEqual([70, undefined])
  useStrike({ attacks, keys: { Z: skill.id } })
  expect(hints()).toEqual([70, 170])
  useStrike({ auto: skill.id, attacks: [], phases: [{ belowPercent: 50, attacks }] })
  expect(hints()).toEqual([70, 170])
  useStrike({ attacks })
  writeFileSync(join(game, 'workbench-weapons.json'), JSON.stringify({ version: 1, weapons: { bow: { skill: skill.id } } }))
  expect(hints()).toEqual([70, 170])
})

it.each(['dash', 'area'] as const)('W320 asks before changing %s and leaves unrelated settings intact', kind => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill(kind)
  useStrike({ attacks: [{ skill: 'slime-strike', to: 3 }] })
  const skill = JSON.parse(readFileSync(path, 'utf8'))
  skill.combat.warn = { fromMs: -100, toMs: 210 }
  writeFileSync(path, JSON.stringify(skill))
  sendStrike(2, 1)
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)).toMatchObject([{ kind, skillFrame: 3, warning: { before: 210, after: 70 } }])
  expect(apply(plan)).toMatchObject({ status: 'updated', kept: expect.arrayContaining([expect.stringContaining('별 스킬의')]) })
  expect(readFileSync(path, 'utf8')).toBe(JSON.stringify(skill))
})

it('W320 leaves a non-attacking roll alone and moves a linked warning even if only the cut duration changed', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill('dash')
  const skill = JSON.parse(readFileSync(path, 'utf8'))
  useStrike({ attacks: [{ skill: skill.id, to: 3 }] })
  skill.combat.warn = { fromMs: 0, toMs: 210 }
  writeFileSync(path, JSON.stringify({ ...skill, hitboxes: [] }))
  sendStrike(2, 3, 100)
  expect(strikesOf(planAixelImport(bundle, game))).toEqual([])
  writeFileSync(path, JSON.stringify(skill))
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)).toMatchObject([{ warning: { before: 210, after: 240 } }])
  expect(pickStrike(plan, { warning: true }).status).toBe('updated')
  expect(JSON.parse(readFileSync(path, 'utf8')).combat.warn.toMs).toBe(240)
})

it('W320 moves a dash with its box and departure, preserving the lead and the dash length', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill('dash')
  const skill = JSON.parse(readFileSync(path, 'utf8'))
  useStrike({ attacks: [{ skill: skill.id, to: 3 }] })
  skill.activeStart = 2
  skill.combat.warn = { fromMs: 0, toMs: 130 }
  skill.motionEvents = [{ id: 'launch', frame: 2 }, { id: 'hit', frame: 3 }]
  skill.effects = [{ effect: 'puff', at: 'frame', frame: 3, when: 'always', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 1, flip: false }]
  skill.sounds = [{ sound: 'pop', at: 'frame', frame: 2, when: 'always', volume: 80 }]
  skill.feedbacks = [{ id: 'bump', kind: 'shake', trigger: { kind: 'motion', id: 'hit' }, delayMs: 0, amount: 2, ms: 60 }]
  writeFileSync(path, JSON.stringify(skill))
  sendStrike(2, 4)
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)).toMatchObject([{ kind: 'dash', warning: { before: 130, after: 210 } }])
  expect(pickStrike(plan, { timing: true, warning: true }).status).toBe('updated')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  expect(saved).toMatchObject({ activeStart: 3, hitFrame: 4, activeEnd: 4, hitboxes: [{ from: 4, to: 4 }],
    effects: [{ frame: 4 }], sounds: [{ frame: 3 }], feedbacks: skill.feedbacks,
    motionEvents: [{ frame: 3 }, { frame: 4 }], combat: { ...skill.combat, warn: { fromMs: 0, toMs: 210 } } })
  expect(parseSkill(saved).ok).toBe(true)
  expect(strikesOf(planAixelImport(bundle, game))).toEqual([])
})

it('W320 moves area creation and its origin, keeping radius, lifetime and warning unless requested', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = strikeSkill('area')
  const skill = JSON.parse(readFileSync(path, 'utf8'))
  useStrike({ attacks: [{ skill: skill.id, to: 3 }] })
  skill.combat.warn = { fromMs: -250, toMs: 210 }
  skill.combat.delivery.origin = 'ring'
  skill.anchors = { ring: [{ frame: 3, x: 20, y: -12 }] }
  skill.hitFrame = skill.activeEnd = 4
  writeFileSync(path, JSON.stringify(skill))
  sendStrike(2, 1, 70, 26)
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)[0].range).toBeUndefined()
  expect(pickStrike(plan, { timing: true }).status).toBe('updated')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  expect(saved).toMatchObject({ activeStart: 1, hitFrame: 1, combat: skill.combat,
    anchors: { ring: [{ frame: 1, x: 20, y: -12 }, { frame: 3, x: 20, y: -12 }] } })
  expect(parseSkill(saved).ok).toBe(true)
})

function editStrike(kind: 'melee' | 'projectile' | 'dash' | 'area', change: Record<string, unknown>, warn?: { fromMs: number; toMs: number }) {
  const path = strikeSkill(kind)
  const skill = { ...JSON.parse(readFileSync(path, 'utf8')), ...change }
  if (warn) skill.combat.warn = warn
  writeFileSync(path, JSON.stringify(skill))
  return path
}
const readSkill = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const soundAt = (frame: number, when = 'always') => ({ sound: 'pop', at: 'frame', frame, when, volume: 80 })

it('W320 finds enemies that a room, a missing attack list or a boss body gives the skill', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  editStrike('dash', {}, { fromMs: 0, toMs: 210 })
  sendStrike(2, 4)
  const asked = () => strikesOf(planAixelImport(bundle, game))[0].warning?.after
  const keys = { Z: 'slime-strike' }
  useStrike({ keys })
  expect(asked()).toBeUndefined()
  const room = join(game, 'generated/rooms/yard/published.tscn')
  const place = (actor: Record<string, unknown>) => {
    mkdirSync(dirname(room), { recursive: true })
    const map = JSON.stringify({ version: 2, actors: [{ asset: shortName, at: [0, 0], ...actor }] })
    writeFileSync(room, '[node]\nmap_json = ' + JSON.stringify(map) + '\n')
  }
  place({ tag: 'player' })
  expect(asked()).toBeUndefined()
  // An enemy without a list picks by itself.
  place({ tag: 'enemy' })
  expect(asked()).toBe(260)
  useStrike({ keys, attacks: [{ skill: 'other', to: 3 }] })
  expect(asked()).toBeUndefined()
  place({ tag: 'boss', override: { phases: [{ belowPercent: 50, attacks: [{ skill: 'slime-strike', to: 3 }] }] } })
  expect(asked()).toBe(260)
  rmSync(room)
  writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: {
    [shortName]: { keys }, giant: { parts: [{ character: shortName, at: [0, 0] }] } } }))
  expect(asked()).toBe(260)
})

it('W320 moves the warning of a melee skill that is active before its hit', () => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = editStrike('melee', { activeStart: 2 }, { fromMs: 0, toMs: 130 })
  useStrike({ attacks: [{ skill: 'slime-strike', to: 3 }] })
  sendStrike(2, 4)
  const plan = planAixelImport(bundle, game)
  expect(strikesOf(plan)[0].warning).toMatchObject({ before: 130, after: 210 })
  expect(pickStrike(plan, { timing: true, warning: true }).status).toBe('updated')
  expect(readSkill(path)).toMatchObject({ activeStart: 3, hitFrame: 4, combat: { warn: { fromMs: 0, toMs: 210 } } })
})

it.each(['dash', 'area'] as const)('W320 keeps what %s plays on other cuts in order around the strike', kind => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const box = { x: 0, y: -10, width: 10, height: 10 }
  const path = editStrike(kind, { activeStart: kind === 'dash' ? 1 : 3, activeEnd: 3, hitFrame: 3,
    ...(kind === 'dash' && { hitboxes: [{ id: 'a', from: 3, to: 3, group: 1, box }] }),
    sounds: [soundAt(2), soundAt(4)], motionEvents: [{ id: 'dust', frame: 2 }] })
  sendStrike(2, 1)
  expect(pickStrike(planAixelImport(bundle, game), { timing: true }).status).toBe('updated')
  const early = readSkill(path)
  expect(early).toMatchObject({ hitFrame: 1, sounds: [{ frame: 1 }, { frame: 4 }], motionEvents: [{ frame: 1 }] })
  expect(parseSkill(early).ok).toBe(true)
  // Later again: a sound after the strike does not come before it. The dash now starts on the first cut, so that sound goes along.
  early.sounds = [soundAt(0), soundAt(2)]
  writeFileSync(path, JSON.stringify(early))
  sendStrike(3, 4)
  expect(pickStrike(planAixelImport(bundle, game), { timing: true }).status).toBe('updated')
  expect(readSkill(path)).toMatchObject({ hitFrame: 4, sounds: [{ frame: kind === 'dash' ? 3 : 0 }, { frame: 4 }] })
})

it('W320 says when the hits of a dash end up on one cut, and which windows stay behind', () => {
  sendStrike(1, 2)
  importAixelBundle(bundle, game)
  const box = { x: 0, y: -10, width: 10, height: 10 }
  const path = editStrike('dash', { activeStart: 2, hitFrame: 2, activeEnd: 4,
    hitboxes: [2, 3, 4].map((cut, i) => ({ id: 'h' + i, from: cut, to: cut, group: i + 1, box })) })
  const skill = readSkill(path)
  skill.combat.safe = { fromMs: 130, toMs: 330 }
  writeFileSync(path, JSON.stringify(skill))
  sendStrike(2, 4)
  const result = pickStrike(planAixelImport(bundle, game), { timing: true })
  expect(result).toMatchObject({ status: 'updated', kept: expect.arrayContaining([
    expect.stringMatching(/판정 3개.*5컷/), expect.stringContaining('안 맞음 시작 130ms')]) })
  expect(parseSkill(readSkill(path)).ok).toBe(true)
})

it('W320 keeps a departure and its warning as shown when the old cuts are gone', () => {
  sendStrike(1, 4)
  importAixelBundle(bundle, game)
  const path = editStrike('dash', { activeStart: 3, hitFrame: 4, activeEnd: 4 }, { fromMs: 0, toMs: 210 })
  const skill = readSkill(path)
  skill.hitboxes[0].from = skill.hitboxes[0].to = 4
  writeFileSync(path, JSON.stringify(skill))
  useStrike({ attacks: [{ skill: 'slime-strike', to: 3 }] })
  sendStrike(2, 2)
  const file = join(bundle, 'attack.png'), old = PNG.sync.read(readFileSync(file))
  const strip = new PNG({ width: 64 * 3, height: 16 })
  PNG.bitblt(old, strip, 0, 0, 64 * 3, 16, 0, 0)
  writeFileSync(file, PNG.sync.write(strip))
  resendStrike(null, motion => {
    motion.frameCount = 3
    motion.durations = [70, 60, 80]
    motion.frameIntents = intents(2).slice(0, 3)
  })
  const manifest = JSON.parse(readFileSync(join(bundle, 'export.json'), 'utf8'))
  manifest.files['attack.png'] = sha256(readFileSync(file))
  writeFileSync(join(bundle, 'export.json'), JSON.stringify(manifest))
  const plan = planAixelImport(bundle, game)
  const lost = plan.choices.find(choice => choice.kind === 'lost-frames')!
  const [strike] = strikesOf(plan)
  expect(strike).toMatchObject({ departure: { after: 1 }, warning: { after: 70 } })
  expect(applyAixelImport(game, { bundle, planHash: plan.planHash, answers: { [lost.id]: { kind: 'lost-frames', pick: 'drop' } },
    strikes: { 'slime-strike': { timing: true, warning: true } } }).status).toBe('updated')
  const saved = readSkill(path)
  expect(saved).toMatchObject({ activeStart: 1, hitFrame: 2, activeEnd: 2, combat: { warn: { toMs: 70 } } })
  expect(parseSkill(saved).ok).toBe(true)
})

it.each(['after-originals', 'after-publish', 'after-commit'] as const)('W320 keeps a dash, its warning and its picture together when stopped %s', phase => {
  sendStrike(1, 3)
  importAixelBundle(bundle, game)
  const path = editStrike('dash', {}, { fromMs: 0, toMs: 210 })
  useStrike({ attacks: [{ skill: 'slime-strike', to: 3 }] })
  const picture = join(game, destination, 'attack.png')
  const before = [readFileSync(path), readFileSync(picture)]
  sendStrike(2, 1)
  const plan = planAixelImport(bundle, game)
  const run = registration.executeRegistration
  const cut = vi.spyOn(registration, 'executeRegistration').mockImplementationOnce((root, tx) => run(root, tx, point => {
    if (point === phase) throw new Error('interrupted')
  }))
  try { pickStrike(plan, { timing: true, warning: true }) } finally { cut.mockRestore() }
  const committed = readSkill(path).hitFrame === 1
  expect(committed).toBe(phase === 'after-commit')
  if (!committed) expect([readFileSync(path), readFileSync(picture)]).toEqual(before)
  else {
    expect(readSkill(path)).toMatchObject({ activeStart: 1, combat: { warn: { toMs: 70 } } })
    expect(readFileSync(picture)).toEqual(readFileSync(join(bundle, 'attack.png')))
  }
})
