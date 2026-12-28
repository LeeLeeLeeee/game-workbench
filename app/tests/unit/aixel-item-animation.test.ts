import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyAixelImport, importAixelBundle, planAixelImport } from '../../src/main/assets/aixelImport'
import { aixelMaker } from '../../src/main/assets/aixelInstalled'
import { weaponItem } from '../../src/main/assets/equipment'
import { registrationRecordPath } from '../../src/main/assets/registrationState'
import { sha256 } from '../../src/main/infra/jsonStore'
import { roomResources } from '../../src/main/maker/roomResources'
import type { AixelImportApply } from '../../src/shared/aixelImport'
import { propLayerFrame } from '../../src/shared/maker/propLayers'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import character from '../fixtures/aixel-bundle/export.json'
import { fixturePng } from '../fixtures/png'

vi.setConfig({ testTimeout: 30_000 })

let root: string, game: string, assetId: string, bundle: string
const data = (value: unknown) => Buffer.from(JSON.stringify(value))
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const image = (width: number, height: number, shade = 32) => fixturePng(width, height, pixels => {
  pixels.fill(shade)
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
})
const moves = (durations = [100, 150, 100], loop = true) => ({ sheet: 'item.animation.png', frameCount: durations.length, durations, loop })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-item-animation-'))
  game = join(root, 'game')
  assetId = randomUUID()
  bundle = join(root, 'library/exports', assetId)
  mkdirSync(game)
  mkdirSync(bundle, { recursive: true })
  writeFileSync(join(game, 'project.godot'), '')
  writeFileSync(join(root, 'library/library.json'), data({ schemaVersion: 1, libraryId: character.libraryId, name: '시험 라이브러리' }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function publish(version: number, item: Record<string, unknown>, sheet?: Buffer, others: Record<string, Buffer> = {}, extra = {}) {
  const files: Record<string, Buffer> = {
    'asset.json': data({ version: 1, kind: 'item', palette: { file: null, colors: ['#123456', '#abcdef'] } }),
    'item.json': data({ size: 16, grip: null, ...item }), 'item.png': image(16, 16), ...(sheet && { 'item.animation.png': sheet }), ...others
  }
  for (const [path, bytes] of Object.entries(files)) writeFileSync(join(bundle, path), bytes)
  writeFileSync(join(bundle, 'export.json'), data({
    version: 2, libraryId: character.libraryId, assetId, exportVersion: version, kind: 'item', name: '횃불', profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)])), ...extra
  }))
}
function apply(answers: AixelImportApply['answers'] = {}) {
  return applyAixelImport(game, { bundle, planHash: planAixelImport(bundle, game).planHash, answers })
}
function install() {
  const result = apply()
  if (result.status !== 'installed') throw new Error(JSON.stringify(result))
  const dir = join(game, result.dir), name = basename(dir)
  return { dir, name, json: join(dir, 'item.json'), sheet: join(dir, name + '.animation.png') }
}
const record = () => read(join(game, registrationRecordPath(aixelMaker(assetId))))
const room = (withLayers = true) => roomResources(game, { size: [2, 2], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' },
  { terrains: [], tilesets: [], props: [] }, [], withLayers)

it('installs the cuts beside a still icon and hands them to the room preview', () => {
  publish(1, { animation: moves([100, 150, 100], false) }, image(48, 16, 60))
  expect(planAixelImport(bundle, game).bundleSummary).toMatchObject({ detail: '아이템 16×16 · 잡는 점 없음 · 움직임 3컷 · 한 번 재생',
    motions: [{ frames: 3, durations: [100, 150, 100], once: true, sheet: { frameCount: 3, frameWidth: 16, frameHeight: 16 } }] })
  const { dir, name, json, sheet } = install()
  expect(read(json).animation).toEqual({ ...moves([100, 150, 100], false), sheet: name + '.animation.png' })
  expect(readFileSync(sheet)).toEqual(image(48, 16, 60))
  expect(readFileSync(join(dir, name + '.png'))).toEqual(image(16, 16))
  expect(read(join(dir, 'asset.json')).motions[name].frameCount).toBe(1)
  expect(room().items[name]).toMatchObject({ image: { width: 16, height: 16 },
    layers: [{ cellWidth: 16, cellHeight: 16, columns: 3, durations: [100, 150, 100], once: true, sheet: { width: 48, height: 16 } }] })
  expect(room(false).items[name]).not.toHaveProperty('layers')
  writeFileSync(sheet, image(32, 16))
  expect(room().items[name]).not.toHaveProperty('layers')
  expect([0, 99, 100, 249, 250, 350, 9000].map(ms => propLayerFrame([100, 250, 350], ms, true))).toEqual([0, 0, 1, 1, 2, 2, 2])
  expect(planAixelImport(bundle, game).status).toBe('same')
})

it('keeps smooth icons and cuts through installation and removes the flag on a pixel update', () => {
  publish(1, { display: 'smooth', animation: moves() }, image(48, 16))
  const { name, json } = install()
  expect(read(json).display).toBe('smooth')
  expect(room(false).items[name].display).toBe('smooth')
  expect(room().items[name]).toMatchObject({ display: 'smooth', layers: [{ columns: 3 }] })
  publish(2, { animation: moves() }, image(48, 16))
  expect(apply().status).toBe('updated')
  expect(read(json)).not.toHaveProperty('display')
  expect(room().items[name]).not.toHaveProperty('display')
})

it('rejects an unknown item display mode', () => {
  publish(1, { display: 'linear' })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('item.json') })
})

it('leaves a still item exactly as before', () => {
  publish(1, {})
  const { name, dir } = install()
  expect(read(join(dir, 'item.json'))).toEqual({ size: 16, grip: null })
  expect(record().aixelProduction).toEqual({ installed: expect.any(String), bundle: expect.any(String), bundleHold: null })
  expect(Object.keys(record().files).sort()).toEqual([name + '.png', 'item.json'].sort())
  expect(room().items[name]).not.toHaveProperty('layers')
  expect(planAixelImport(bundle, game).bundleSummary).toMatchObject({ motions: [] })
})

it.each([
  ['one cut', moves([100]), image(16, 16)],
  ['a cut without time', moves([100, 0]), image(32, 16)],
  ['a broken time', moves([100, 1.5]), image(32, 16)],
  ['fewer times than cuts', { ...moves([100, 100]), frameCount: 3 }, image(48, 16)],
  ['a wrong sheet size', moves([100, 100]), image(48, 16)],
  ['a tall sheet', moves([100, 100]), image(32, 32)],
  ['no loop value', { ...moves([100, 100]), loop: undefined }, image(32, 16)],
  ['another file name', { ...moves([100, 100]), sheet: 'other.png' }, image(32, 16)],
  ['an unknown field', { ...moves([100, 100]), speed: 2 }, image(32, 16)],
  ['no sheet', moves([100, 100]), undefined],
  ['a sheet nothing uses', undefined, image(32, 16)]
])('refuses a bundle with %s', (_name, animation, sheet) => {
  publish(1, { animation }, sheet)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringMatching(/움직임 컷 수|item\.animation\.png|파일 목록/) })
})

it('adds, updates and removes the cuts without asking about the grip the game edited', () => {
  publish(1, { grip: [2, 4] })
  const { name, json, sheet } = install()
  writeFileSync(json, data({ ...read(json), grip: [5, 6] }))
  publish(2, { grip: [2, 4], animation: moves() }, image(48, 16, 60))
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', received: ['아이템 움직임'] })
  expect(read(json)).toEqual({ size: 16, grip: [5, 6], animation: { ...moves(), sheet: name + '.animation.png' } })
  publish(3, { grip: [2, 4], animation: moves([80, 80]) }, image(32, 16, 70))
  expect(apply()).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json)).toMatchObject({ grip: [5, 6], animation: { frameCount: 2 } })
  rmSync(join(bundle, 'item.animation.png'))
  publish(4, { grip: [2, 4] })
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 4 })
  expect(read(json)).toEqual({ size: 16, grip: [5, 6] })
  expect(existsSync(sheet)).toBe(false)
})

it('keeps cuts edited in the game, and asks only when aixel changed them too', () => {
  publish(1, { grip: [2, 4], animation: moves() }, image(48, 16, 60))
  const { name, json, sheet } = install()
  const id = 'file:' + name + '.animation.png'
  const edited = image(48, 16, 90)
  writeFileSync(sheet, edited)
  writeFileSync(json, data({ ...read(json), animation: { ...read(json).animation, durations: [10, 20, 30] } }))
  publish(2, { grip: [3, 4], animation: moves() }, image(48, 16, 60))
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', kept: expect.arrayContaining(['게임에서 고친 아이템 움직임']) })
  expect(read(json)).toMatchObject({ grip: [3, 4], animation: { durations: [10, 20, 30] } })
  expect(readFileSync(sheet)).toEqual(edited)

  publish(3, { grip: [4, 4], animation: moves([50, 50]) }, image(32, 16, 60))
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'file', id, itemAnimation: true }])
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: [id] })
  expect(apply({ [id]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json)).toMatchObject({ grip: [4, 4], animation: { durations: [10, 20, 30] } })
  // What was kept stays kept while aixel's cuts are the same.
  publish(4, { grip: [5, 4], animation: moves([50, 50]) }, image(32, 16, 60))
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 4 })
  expect(readFileSync(sheet)).toEqual(edited)

  // Edited again and gone from the bundle: deleting it is the person's choice.
  writeFileSync(sheet, image(48, 16, 91))
  rmSync(join(bundle, 'item.animation.png'))
  publish(5, { grip: [5, 4] })
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ id, itemAnimation: true, pixels: null }])
  expect(apply({ [id]: { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated', to: 5 })
  publish(6, { grip: [6, 4] })
  expect(apply()).toMatchObject({ status: 'updated', to: 6 })
  expect(read(json)).toMatchObject({ grip: [6, 4], animation: { durations: [10, 20, 30] } })
  expect(readFileSync(sheet)).toEqual(image(48, 16, 91))
})

it('takes the icon and the cuts from one side when the size changes', () => {
  publish(1, { animation: moves() }, image(48, 16, 60))
  const { name, json, sheet } = install()
  const edited = image(48, 16, 90)
  writeFileSync(sheet, edited)
  publish(2, { size: 24, animation: moves() }, image(72, 24, 60), { 'item.png': image(24, 24) })
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'file', id: 'kind-art',
    related: expect.arrayContaining([name + '.animation.png']) }])
  expect(apply({ 'kind-art': { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated', to: 2 })
  expect(read(json)).toMatchObject({ size: 16, animation: { frameCount: 3 } })
  expect(readFileSync(sheet)).toEqual(edited)
  publish(3, { size: 32, animation: moves() }, image(96, 32, 60), { 'item.png': image(32, 32) })
  expect(apply({ 'kind-art': { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json)).toMatchObject({ size: 32 })
  expect(readFileSync(sheet)).toEqual(image(96, 32, 60))
  publish(4, { size: 16, animation: moves() }, image(48, 16, 60))
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 4 })
})

const keep = { kind: 'file' as const, pick: 'keep-game' as const }
const take = { kind: 'file' as const, pick: 'take-bundle' as const }

it('asks before a new icon replaces one edited in the game, also after updates that only brought cuts', () => {
  publish(1, { grip: [2, 4], animation: moves() }, image(48, 16, 60))
  const { dir, name, json, sheet } = install()
  const icon = join(dir, name + '.png'), id = 'file:' + name + '.png'
  const edited = image(16, 16, 99)
  writeFileSync(icon, edited)
  publish(2, { grip: [2, 4], animation: moves([80, 80]) }, image(32, 16, 70))
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', received: ['아이템 움직임'], kept: [name + '.png'] })
  expect(readFileSync(icon)).toEqual(edited)

  const next = { 'item.png': image(16, 16, 50) }
  publish(3, { grip: [2, 4], animation: moves([80, 80]) }, image(32, 16, 70), next)
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'file', id, pixels: { game: 256, bundle: 256 } }])
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: [id] })
  expect(readFileSync(icon)).toEqual(edited)
  expect(apply({ [id]: keep })).toMatchObject({ status: 'updated', to: 3 })
  expect(readFileSync(icon)).toEqual(edited)
  // The same animation sent again, then new cuts: the icon aixel already offered is not asked about twice.
  publish(4, { grip: [2, 4], animation: moves([80, 80]) }, image(32, 16, 70), next)
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 4 })
  publish(5, { grip: [2, 4], animation: moves() }, image(48, 16, 80), next)
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 5 })
  expect(readFileSync(icon)).toEqual(edited)
  expect(readFileSync(sheet)).toEqual(image(48, 16, 80))

  publish(6, { grip: [2, 4], animation: moves() }, image(48, 16, 80), { 'item.png': image(16, 16, 40) })
  expect(apply({ [id]: take })).toMatchObject({ status: 'updated', to: 6 })
  expect(readFileSync(icon)).toEqual(image(16, 16, 40))
  // Taking aixel's icon ends the edit: the next one comes in without a question.
  publish(7, { grip: [2, 4], animation: moves() }, image(48, 16, 80), { 'item.png': image(16, 16, 41) })
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 7 })
  expect(readFileSync(icon)).toEqual(image(16, 16, 41))
  expect(read(json)).toMatchObject({ grip: [2, 4], animation: { frameCount: 3 } })
})

it('asks before a new grip replaces one edited in the game, also after updates that only brought cuts', () => {
  publish(1, { grip: [2, 4], animation: moves() }, image(48, 16, 60))
  const { json } = install()
  writeFileSync(json, data({ ...read(json), grip: [5, 6] }))
  publish(2, { grip: [2, 4], animation: moves([80, 80]) }, image(32, 16, 70))
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  publish(3, { grip: [3, 4], animation: moves([80, 80]) }, image(32, 16, 70))
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'file', id: 'file:item.json' }])
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: ['file:item.json'] })
  expect(apply({ 'file:item.json': keep })).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json)).toMatchObject({ grip: [5, 6] })
  publish(4, { grip: [3, 4], animation: moves() }, image(48, 16, 60))
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 4 })
  expect(read(json)).toMatchObject({ grip: [5, 6], animation: { frameCount: 3 } })
  publish(5, { grip: [4, 4], animation: moves() }, image(48, 16, 60))
  expect(apply({ 'file:item.json': take })).toMatchObject({ status: 'updated', to: 5 })
  expect(read(json)).toMatchObject({ grip: [4, 4] })
})

it('asks about an edited icon when a later bundle also changes the size', () => {
  publish(1, {})
  const { dir, name } = install()
  const icon = join(dir, name + '.png'), edited = image(16, 16, 99)
  writeFileSync(icon, edited)
  publish(2, {}, undefined, {}, { name: '횃불 2' })
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  publish(3, { size: 24 }, undefined, { 'item.png': image(24, 24) })
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ id: 'kind-art' }])
  expect(apply({ 'kind-art': keep })).toMatchObject({ status: 'updated', to: 3 })
  expect(readFileSync(icon)).toEqual(edited)
})

it('does not ask about an icon nobody edited when aixel only wrote the same pixels again', () => {
  const again = (bytes: Buffer) => PNG.sync.write(PNG.sync.read(bytes), { deflateLevel: 0 })
  publish(1, {})
  const { dir, name } = install()
  publish(2, {}, undefined, { 'item.png': again(image(16, 16)) })
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  publish(3, {}, undefined, { 'item.png': image(16, 16, 50) })
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 3 })
  expect(readFileSync(join(dir, name + '.png'))).toEqual(image(16, 16, 50))
})

it('asks about a grip edited together with the hand, and still merges a hand edited alone', () => {
  publish(1, { grip: [2, 4], hold: { hand: 'right' } })
  const { json } = install()
  writeFileSync(json, data({ ...read(json), hold: { hand: 'left' } }))
  publish(2, { grip: [2, 4], hold: { hand: 'right' }, animation: moves() }, image(48, 16, 60))
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  publish(3, { grip: [3, 4], hold: { hand: 'right' }, animation: moves() }, image(48, 16, 60))
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json)).toMatchObject({ grip: [3, 4], hold: { hand: 'left' } })
  writeFileSync(json, data({ ...read(json), grip: [7, 7] }))
  publish(4, { grip: [3, 4], hold: { hand: 'right' }, animation: moves([80, 80]) }, image(32, 16, 60))
  expect(apply()).toMatchObject({ status: 'updated', to: 4 })
  publish(5, { grip: [4, 4], hold: { hand: 'right' }, animation: moves([80, 80]) }, image(32, 16, 60))
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: ['file:item.json'] })
  expect(read(json)).toMatchObject({ grip: [7, 7], hold: { hand: 'left' } })
})

it('asks when a record from before this check does not say what the game edited', () => {
  publish(1, { grip: [2, 4] })
  const { dir, name, json } = install()
  writeFileSync(json, data({ ...read(json), grip: [5, 6] }))
  writeFileSync(join(dir, name + '.png'), image(16, 16, 99))
  publish(2, { grip: [2, 4], animation: moves() }, image(48, 16, 60))
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  const path = join(game, registrationRecordPath(aixelMaker(assetId))), old = record()
  expect(old.aixelProduction.gameEdited).toBe(true)
  delete old.aixelProduction.gameEdited
  writeFileSync(path, data(old))
  rmSync(join(game, '.workbench/registration'), { recursive: true })
  publish(3, { grip: [3, 4], animation: moves() }, image(48, 16, 60), { 'item.png': image(16, 16, 50) })
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: ['file:' + name + '.png', 'file:item.json'] })
})

it('will not keep cuts that no longer fit their information', () => {
  publish(1, { animation: moves() }, image(48, 16, 60))
  const { name, json, sheet } = install()
  rmSync(sheet)
  publish(2, { grip: [1, 1], animation: moves() }, image(48, 16, 60))
  const id = 'file:' + name + '.animation.png'
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ id, keepGameDisabledReason: expect.stringContaining('맞지 않습니다') }])
  expect(apply({ [id]: { kind: 'file', pick: 'keep-game' } }).status).not.toBe('updated')
  expect(apply({ [id]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated', to: 2 })
  expect(readFileSync(sheet)).toEqual(image(48, 16, 60))
  expect(read(json)).toMatchObject({ grip: [1, 1], animation: { frameCount: 3 } })
})

it('keeps poses, their holder and combat beside the cuts, also without the install journal', () => {
  const holderBundle = join(root, 'holder')
  cpSync(fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url)), holderBundle, { recursive: true })
  importAixelBundle(holderBundle, game)
  const poseSet = { version: 1, sheet: 'item.poses.png', poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) =>
    [pose, { cell, angle: WEAPON_POSE_ANGLES[pose], grip: [1, 1], tip: [2, 2] }])) }
  const holder = { madeFor: { assetId: character.assetId, name: '자세의 캐릭터' } }
  const poses = { 'item.poses.png': image(64, 16) }
  publish(1, { grip: [2, 4], poseSet, hold: { hand: 'left' }, animation: moves() }, image(48, 16, 60), poses, holder)
  const { dir, name, json } = install()
  const before = weaponItem(game, name)
  expect(before).toMatchObject({ hold: { hand: 'left' }, poseSet: { sheet: name + '.poses.png' } })
  const combat = { damage: { add: 7, multiply: 2 }, skills: ['dash'] }
  writeFileSync(json, data({ ...read(json), combat }))
  rmSync(join(game, '.workbench/registration'), { recursive: true })
  publish(2, { grip: [2, 4], poseSet, hold: { hand: 'left' }, animation: moves([70, 70]) }, image(32, 16, 60), poses, holder)
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  expect(weaponItem(game, name)).toEqual({ ...before, combat })
  expect(read(json).animation).toMatchObject({ durations: [70, 70] })
  expect(readFileSync(join(dir, name + '.poses.png'))).toEqual(poses['item.poses.png'])

  const edited = image(64, 16, 99), id = 'file:' + name + '.poses.png'
  writeFileSync(join(dir, name + '.poses.png'), edited)
  publish(3, { grip: [2, 4], poseSet, hold: { hand: 'left' }, animation: moves() }, image(48, 16, 60), poses, holder)
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 3 })
  publish(4, { grip: [2, 4], poseSet, hold: { hand: 'left' }, animation: moves() }, image(48, 16, 60), { 'item.poses.png': image(64, 16, 50) }, holder)
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: [id] })
  expect(apply({ [id]: keep })).toMatchObject({ status: 'updated', to: 4 })
  expect(readFileSync(join(dir, name + '.poses.png'))).toEqual(edited)
  expect(weaponItem(game, name)).toEqual({ ...before, combat })
})
