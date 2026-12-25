import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { applyAixelImport, importAixelBundle, planAixelImport } from '../../src/main/assets/aixelImport'
import { aixelMaker } from '../../src/main/assets/aixelInstalled'
import { assetOverview } from '../../src/main/assets/overview'
import { registrationRecordPath } from '../../src/main/assets/registrationState'
import { readNotices } from '../../src/main/aixel/library'
import { sha256 } from '../../src/main/infra/jsonStore'
import type { AixelImportApply, AixelImportPlan } from '../../src/shared/aixelImport'
import { exportModels } from '../../src/shared/overview'
import fixture from '../fixtures/aixel-bundle/export.json'
import layout from '../fixtures/aixel-bundle/asset.json'

// W201: a 모형 (mannequin) motion comes in a v3 bundle, is played in the game, and gives way to the drawn picture.
const fixtureDir = fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url))
const attackId = '3c1f9d52-6a0e-4b7c-9d15-0e8a7b6c5d41'
const shortName = 'aixel_2vf0nqje8094qauf01sebn48t6'
const dir = `assets/characters/${shortName}`
let root: string, game: string, bundle: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-model-'))
  game = join(root, 'game')
  bundle = join(root, 'bundle')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

type Cut = [id: string, ms: number]
interface Attack { cuts: Cut[]; model?: boolean; color?: number; width?: number; height?: number; groundY?: number; hand?: unknown }

function sheet({ cuts, color = 10, width = 4, height = 4 }: Attack): Buffer {
  const png = new PNG({ width: width * cuts.length, height })
  for (let i = 0; i < png.width * height; i++) png.data.set([color, Math.floor((i % png.width) / width), 0, 255], i * 4)
  return PNG.sync.write(png)
}

/** Edition `edition` with the basis picture and, when given, an attack; `change` edits the manifest and the layout last. */
function send(edition: number, attack: Attack | null, { version = attack?.model ? 3 : 2, asset = {}, shadow }: { version?: number; asset?: Record<string, unknown>; shadow?: 'baked' } = {}): void {
  rmSync(bundle, { recursive: true, force: true })
  cpSync(fixtureDir, bundle, { recursive: true })
  const { width = 4, height = 4 } = attack ?? {}
  const picture = attack && sheet(attack)
  const motions = { ...layout.motions, ...(attack && { attack: { frameWidth: width, frameHeight: height, frameCount: attack.cuts.length,
    durations: attack.cuts.map(([, ms]) => ms), ...(attack.model && { pictureSource: 'model' }), ...(attack.hand !== undefined && { hand: attack.hand }),
    ...(attack.groundY !== undefined && { directionGroundY: attack.groundY }) } }) }
  const bytes = JSON.stringify({ ...layout, motions, ...asset })
  writeFileSync(join(bundle, 'asset.json'), bytes)
  if (picture) writeFileSync(join(bundle, 'attack.png'), picture)
  writeFileSync(join(bundle, 'export.json'), JSON.stringify({ ...fixture, version, exportVersion: edition, ...(shadow && { shadow }),
    motions: { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] }, ...(attack && { attack: { motionId: attackId, cutIds: attack.cuts.map(([id]) => id) } }) },
    files: { ...fixture.files, 'asset.json': sha256(bytes), ...(picture && { 'attack.png': sha256(picture) }) } }))
}

const read = (path: string) => JSON.parse(readFileSync(join(game, path), 'utf8')) as Record<string, unknown>
const attackInGame = () => (read(dir + '/asset.json').motions as Record<string, Record<string, unknown>>).attack
const record = () => read(registrationRecordPath(aixelMaker(fixture.assetId)))
const apply = (plan: AixelImportPlan, answers: AixelImportApply['answers'] = {}) => applyAixelImport(game, { bundle: plan.bundle,
  planHash: plan.planHash, comparison: plan.comparison, answers, gameValues: plan.suggested ?? undefined })
const skillPath = 'assets/skills/slash/skill.json'
/** Hits on the third cut (frame 2) with 7 damage. */
const skill = { version: 1, name: '베기', character: shortName, motion: 'attack', damage: 7, activeStart: 1, activeEnd: 2, hitFrame: 2,
  hitboxes: [{ from: 2, to: 2, group: 1, box: { x: 3, y: -9, width: 20, height: 8 } }] }
function writeSkill(): void {
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  writeFileSync(join(game, skillPath), JSON.stringify(skill))
}
function editAttack(fields: Record<string, unknown>): void {
  const value = read(dir + '/asset.json') as { motions: Record<string, Record<string, unknown>> }
  Object.assign(value.motions.attack, fields)
  writeFileSync(join(game, dir, 'asset.json'), JSON.stringify(value))
}
const model: Attack = { cuts: [['a', 100], ['b', 200], ['c', 80], ['d', 300]], model: true }
const drawn = (attack: Partial<Attack> = {}): Attack => ({ cuts: model.cuts, color: 90, ...attack })

it('installs a 모형 motion from v3 with its mark, cut IDs and times', () => {
  send(1, model)
  const plan = planAixelImport(bundle, game)
  expect(plan.status).toBe('first-install')
  expect(plan.motions.find(({ bundleName }) => bundleName === 'attack')).toMatchObject({ state: 'new', bundleModel: true })
  expect(plan.bundleSummary.motions.map(({ name, model }) => [name, model])).toEqual([['기준그림', undefined], ['attack', true]])
  expect(apply(plan)).toMatchObject({ status: 'installed', received: expect.arrayContaining(['attack 동작의 모형']) })
  expect(attackInGame()).toMatchObject({ pictureSource: 'model', durations: [100, 200, 80, 300] })
  expect(record()).toMatchObject({ aixelCutIds: { attack: ['a', 'b', 'c', 'd'] }, aixelLayout: { motions: { attack: { pictureSource: 'model' } } } })
})

it.each([
  ['v3 without a 모형', () => send(1, drawn(), { version: 3 }), '모형 표시'],
  ['a 모형 in v2', () => send(1, model, { version: 2 }), '모형 표시'],
  ['an unknown mark', () => send(1, model, { asset: { motions: { ...layout.motions, attack: { frameWidth: 4, frameHeight: 4, frameCount: 4, pictureSource: 'sketch' } } } }), 'pictureSource'],
  ['a 모형 basis', () => send(1, model, { asset: { motions: { 기준그림: { ...layout.motions.기준그림, pictureSource: 'model' },
    attack: { frameWidth: 4, frameHeight: 4, frameCount: 4, pictureSource: 'model' } } } }), '기준 그림이 모형'],
  ['a 모형 in v4', () => send(1, model, { version: 4 }), '모형 표시'],
  ['a later version', () => send(1, model, { version: 5 }), 'v1, v2, v3이나 v4']
])('refuses %s and writes nothing', (_name, write, why) => {
  write()
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining(why) })
  expect(existsSync(join(game, dir))).toBe(false)
})

it('puts the drawn picture in the same place and leaves the skill as it was', () => {
  send(1, model)
  importAixelBundle(bundle, game)
  writeSkill()
  send(2, drawn())
  const plan = planAixelImport(bundle, game)
  const pair = plan.motions.find(({ gameName }) => gameName === 'attack')
  expect(pair).toMatchObject({ state: 'changed', gameModel: true, frameMap: [0, 1, 2, 3] })
  expect([pair?.bundleModel, pair?.times, pair?.reshaped]).toEqual([undefined, undefined, undefined])
  expect(plan.choices).toEqual([])
  expect(apply(plan)).toMatchObject({ status: 'updated', received: expect.arrayContaining(['attack 동작의 모형을 그림으로 바꿨습니다.']) })
  expect(attackInGame()).not.toHaveProperty('pictureSource')
  expect(readFileSync(join(game, dir, 'attack.png'))).toEqual(sheet(drawn()))
  expect(read(skillPath)).toEqual(skill)
})

it('moves the hit with its cut and says beforehand which times change', () => {
  send(1, model)
  importAixelBundle(bundle, game)
  writeSkill()
  // One cut added in front, the wind-up shorter; the total stays 680ms.
  send(2, drawn({ cuts: [['new', 50], ['a', 100], ['b', 150], ['c', 80], ['d', 300]] }))
  const plan = planAixelImport(bundle, game)
  expect(plan.motions.find(({ gameName }) => gameName === 'attack')).toMatchObject({ gameDurations: [100, 200, 80, 300], frameMap: [1, 2, 3, 4],
    times: [{ label: '발동 구간 · 베기', game: [100, 380], bundle: [150, 380] }] })
  expect(apply(plan)).toMatchObject({ status: 'updated' })
  expect(read(skillPath)).toEqual({ ...skill, activeStart: 2, activeEnd: 3, hitFrame: 3, hitboxes: [{ ...skill.hitboxes[0], from: 3, to: 3 }] })
})

it('asks where the hit goes when the cuts share no ID, never matching them by number', () => {
  send(1, model)
  importAixelBundle(bundle, game)
  writeSkill()
  send(2, drawn({ cuts: [['w', 100], ['x', 200], ['y', 80], ['z', 300]] }))
  const plan = planAixelImport(bundle, game)
  expect(plan.motions.find(({ gameName }) => gameName === 'attack')?.frameMap).toEqual([null, null, null, null])
  expect(plan.choices).toMatchObject([{ kind: 'lost-frames', lostFrames: [0, 1, 2, 3] }])
  expect(apply(plan)).toMatchObject({ status: 'needs-choices' })
  const id = plan.choices[0].id
  expect(apply(plan, { [id]: { kind: 'lost-frames', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  expect(attackInGame()).toMatchObject({ pictureSource: 'model' })
  expect(read(skillPath)).toEqual(skill)
})

it('asks as well when the game changed the number of cuts of the 모형', () => {
  send(1, model)
  importAixelBundle(bundle, game)
  writeSkill()
  const three: Attack = { ...model, cuts: model.cuts.slice(0, 3) }
  writeFileSync(join(game, dir, 'attack.png'), sheet(three))
  editAttack({ frameCount: 3, durations: [100, 200, 80] })
  send(2, drawn())
  const plan = planAixelImport(bundle, game)
  expect(plan.motions.find(({ gameName }) => gameName === 'attack')?.frameMap).toEqual([null, null, null])
  expect(plan.choices).toMatchObject([{ kind: 'lost-frames' }])
})

const grip = { at: [1, 1], pose: 'held', layer: 'front' }
const hand = { version: 1, source: 'marked', frames: [null, grip, null, null] }

it('keeps the 모형 while an ordinary bundle leaves it out, then takes the picture with the hand set in the game', () => {
  send(1, model)
  importAixelBundle(bundle, game)
  writeSkill()
  editAttack({ hand })
  // Two ordinary sends without it: nothing has to be chosen.
  for (const edition of [2, 3]) {
    send(edition, null)
    const plan = planAixelImport(bundle, game)
    expect(plan.choices).toMatchObject([{ kind: 'removed-motion', gameName: 'attack', model: true }])
    expect(apply(plan)).toMatchObject({ status: 'updated', kept: expect.arrayContaining(['attack 동작을 남겼습니다.']) })
    expect(attackInGame()).toMatchObject({ pictureSource: 'model', hand })
    expect(record()).toMatchObject({ aixelMotions: { attack: { motionId: attackId } }, aixelCutIds: { attack: ['a', 'b', 'c', 'd'] } })
  }
  send(4, drawn({ cuts: [['b', 200], ['a', 100], ['c', 80], ['d', 300]] }))
  const plan = planAixelImport(bundle, game)
  // The active range spanned cuts b and c, which no longer sit together; the hand and the hit follow their cuts.
  expect(plan.choices.map(({ kind }) => kind)).toEqual(['lost-frames'])
  expect(apply(plan, { [plan.choices[0].id]: { kind: 'lost-frames', pick: 'move', moves: Object.fromEntries(
    (plan.choices[0].kind === 'lost-frames' ? plan.choices[0].values : []).map(({ id }) => [id, 2])) } })).toMatchObject({ status: 'updated' })
  expect(attackInGame()).toMatchObject({ hand: { ...hand, frames: [grip, null, null, null] } })
  expect(attackInGame()).not.toHaveProperty('pictureSource')
  expect(read(skillPath)).toMatchObject({ damage: 7, hitFrame: 2, hitboxes: skill.hitboxes })
})

it('imports an ordinary bundle without the screen while a 모형 stays, and deletes it only when asked', () => {
  send(1, model)
  importAixelBundle(bundle, game)
  send(2, null)
  importAixelBundle(bundle, game)
  expect(attackInGame()).toMatchObject({ pictureSource: 'model' })
  send(3, null)
  expect(apply(planAixelImport(bundle, game), { ['removed:' + attackId]: { kind: 'removed-motion', pick: 'delete' } })).toMatchObject({ status: 'updated' })
  expect(attackInGame()).toBeUndefined()
  expect(existsSync(join(game, dir, 'attack.png'))).toBe(false)
})

it('still asks about a drawn motion that a bundle leaves out', () => {
  send(1, drawn())
  importAixelBundle(bundle, game)
  send(2, null)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'removed-motion' }])
  expect(plan.choices[0]).not.toHaveProperty('model')
  expect(apply(plan)).toMatchObject({ status: 'needs-choices' })
})

it('keeps the mark with a 모형 edited in the game, and drops both for the picture', () => {
  send(1, model)
  importAixelBundle(bundle, game)
  const edited = sheet({ ...model, color: 55 })
  writeFileSync(join(game, dir, 'attack.png'), edited)
  send(2, model)
  expect(apply(planAixelImport(bundle, game))).toMatchObject({ status: 'updated' })
  expect(attackInGame()).toMatchObject({ pictureSource: 'model' })
  expect(readFileSync(join(game, dir, 'attack.png'))).toEqual(edited)
  writeFileSync(join(game, dir, 'attack.png'), sheet({ ...model, color: 56 }))
  send(3, drawn())
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'file', path: 'attack.png' }])
  expect(apply(plan, { 'file:attack.png': { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  expect(attackInGame()).not.toHaveProperty('pictureSource')
})

it('points out a frame or foot row that changed under a skill, but not columns added on both sides', () => {
  send(1, { ...model, groundY: 3 })
  importAixelBundle(bundle, game)
  writeSkill()
  const reshaped = (attack: Partial<Attack>) => {
    send(2, drawn(attack))
    return planAixelImport(bundle, game).motions.find(({ gameName }) => gameName === 'attack')?.reshaped
  }
  expect(reshaped({ groundY: 3, width: 8 })).toBeUndefined()
  expect(reshaped({ groundY: 4, height: 6 })).toEqual({ game: { width: 4, height: 4, groundY: 3 }, bundle: { width: 4, height: 6, groundY: 4 } })
})

it('lets the shadow of the drawn pictures change while a 모형 stays', () => {
  send(1, model)
  importAixelBundle(bundle, game)
  send(2, null, { shadow: 'baked' })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'update' })
})

it('counts the pictures that wait for a 모형, and the motions still on a 모형 before an export', () => {
  const library = join(root, 'library')
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: fixture.libraryId, name: '작업실' }))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
  bundle = join(library, 'exports', fixture.assetId)
  const notices = () => readNotices({ id: 'g', path: game, aixelLibrary: library }).newVersions
  const models = () => exportModels(assetOverview('g', game, () => null))
  send(1, model)
  importAixelBundle(bundle, game)
  expect(models()).toEqual([{ name: shortName, title: fixture.name, motions: ['attack'] }])
  // The next 모형, or a bundle without the motion, brings no picture.
  send(2, { ...model, color: 30 })
  expect(notices()).toMatchObject([{ latestVersion: 2 }])
  expect(notices()[0]).not.toHaveProperty('pictures')
  send(2, null)
  expect(notices()[0]).not.toHaveProperty('pictures')
  importAixelBundle(bundle, game)
  send(3, drawn())
  expect(notices()).toMatchObject([{ latestVersion: 3, pictures: ['attack'] }])
  importAixelBundle(bundle, game)
  expect(notices()).toEqual([])
  expect(models()).toEqual([])
})

it('gives a cut the picture adds the hand of the bundle, and keeps the rest as set in the game', () => {
  const at = (x: number) => ({ at: [x, 1], pose: 'held', layer: 'front' })
  const rig = (right: unknown[]) => ({ version: 1, source: 'rig', frames: right, hands: { right } })
  send(1, { cuts: [['a', 100], ['b', 100], ['c', 100]], model: true, hand: rig([at(0), at(0), at(0)]) })
  importAixelBundle(bundle, game)
  const set = [at(3), null, at(3)]
  editAttack({ hand: { ...rig(set), source: 'marked', edited: ['right'] } })
  send(2, { cuts: [['a', 100], ['new', 60], ['b', 100], ['c', 100]], hand: rig([at(1), at(2), at(1), at(1)]) })
  const plan = planAixelImport(bundle, game)
  expect(plan.choices.map(({ kind }) => kind)).toEqual(['hand'])
  expect(apply(plan, { [plan.choices[0].id]: { kind: 'hand', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  // The hand left empty on cut b stays empty.
  const kept = [at(3), at(2), null, at(3)]
  expect(attackInGame().hand).toEqual({ version: 1, source: 'marked', edited: ['right'], frames: kept, hands: { right: kept } })
})
