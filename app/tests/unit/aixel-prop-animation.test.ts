import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyAixelImport, importAixelBundle, planAixelImport, recoverAixelImports } from '../../src/main/assets/aixelImport'
import { aixelMaker } from '../../src/main/assets/aixelInstalled'
import { readPropAnimation } from '../../src/main/assets/propAnimation'
import { registrationRecordPath } from '../../src/main/assets/registrationState'
import { sha256 } from '../../src/main/infra/jsonStore'
import { roomResources } from '../../src/main/maker/roomResources'
import type { AixelImportApply } from '../../src/shared/aixelImport'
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
/** A clock of 16×48: taller than wide, unlike an item. */
const clock = { footprint: [1, 1], tileSize: 16, anchor: [8, 48], collision: { x: 0, y: 32, width: 16, height: 16 } }
const moves = (durations = [100, 150, 100]) => ({ sheet: 'prop.animation.png', frameCount: durations.length, durations, loop: false })
const cuts = (count = 3, shade = 60) => image(16 * count, 48, shade)
const keep = { kind: 'file' as const, pick: 'keep-game' as const }
const take = { kind: 'file' as const, pick: 'take-bundle' as const }

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-prop-animation-'))
  game = join(root, 'game')
  assetId = randomUUID()
  bundle = join(root, 'library/exports', assetId)
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '')
  mkdirSync(join(root, 'library/exports'), { recursive: true })
  writeFileSync(join(root, 'library/library.json'), data({ schemaVersion: 1, libraryId: character.libraryId, name: '시험 라이브러리' }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function publish(version: number, prop: Record<string, unknown>, sheet?: Buffer, others: Record<string, Buffer> = {}) {
  const files: Record<string, Buffer> = {
    'asset.json': data({ version: 1, kind: 'prop', palette: { file: null, colors: ['#123456', '#abcdef'] } }),
    'prop.json': data({ ...clock, ...prop }), 'prop.png': image(16, 48), ...(sheet && { 'prop.animation.png': sheet }), ...others
  }
  rmSync(bundle, { recursive: true, force: true })
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(bundle, path)), { recursive: true })
    writeFileSync(join(bundle, path), bytes)
  }
  writeFileSync(join(bundle, 'export.json'), data({
    version: 2, libraryId: character.libraryId, assetId, exportVersion: version, kind: 'prop', name: '괘종시계', profile: null, motions: {},
    rig: { body: null, weaponPart: false, hasPartRig: false },
    files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)]))
  }))
}
const plan = () => planAixelImport(bundle, game)
const apply = (answers: AixelImportApply['answers'] = {}) => applyAixelImport(game, { bundle, planHash: plan().planHash, answers })
function install() {
  const result = apply()
  if (result.status !== 'installed') throw new Error(JSON.stringify(result))
  const dir = join(game, result.dir), name = basename(dir)
  return { dir, name, json: join(dir, 'prop.json'), picture: join(dir, name + '.png'), sheet: join(dir, name + '.animation.png') }
}
const record = () => read(join(game, registrationRecordPath(aixelMaker(assetId))))
const loaded = (dir: string) => readPropAnimation(read(join(dir, 'prop.json')), 16, 48, file => readFileSync(join(dir, file)))
const roomProp = (name: string) => roomResources(game, { size: [2, 4], tileSize: 16, view: 'side', tilesets: [], props: [], description: '' },
  { terrains: [], tilesets: [], props: [{ name, x: 0, y: 3 }] }, [], true)

it('installs the cuts beside the still picture and reads them for the room', () => {
  publish(1, { animation: moves() }, cuts())
  expect(plan().bundleSummary).toMatchObject({ detail: '소품 바닥 1×1칸 · 그림 16×48px · 성공 연출 3컷',
    motions: [{ name: '성공 연출', frames: 3, durations: [100, 150, 100], once: true, sheet: { frameCount: 3, frameWidth: 16, frameHeight: 48 } }] })
  const { dir, name, json, picture, sheet } = install()
  expect(read(json)).toEqual({ ...clock, animation: { ...moves(), sheet: name + '.animation.png' } })
  expect(readFileSync(sheet)).toEqual(cuts())
  expect(readFileSync(picture)).toEqual(image(16, 48))
  expect(read(join(dir, 'asset.json')).motions[name]).toMatchObject({ frameCount: 1, frameWidth: 16, frameHeight: 48 })
  expect(loaded(dir)).toMatchObject({ cellWidth: 16, cellHeight: 48, columns: 3, durations: [100, 150, 100], x: 0, y: 0, blend: 'normal',
    once: true, sheet: { width: 48, height: 48 } })
  // The room shows the still picture; only the goal plays the cuts.
  expect(roomProp(name).props[name]).toMatchObject({ image: { width: 16, height: 48 }, goalMotion: { columns: 3, once: true } })
  expect(roomProp(name).props[name]).not.toHaveProperty('layers')
  expect(plan().status).toBe('same')

  const meta = read(json)
  for (const wrong of [{ layers: 1 }, { exitFrame: true }, { animation: undefined }, { animation: { ...meta.animation, loop: true } },
    { animation: { ...meta.animation, frameCount: 2, durations: [1, 1] } }]) {
    writeFileSync(json, data({ ...meta, ...wrong }))
    expect(loaded(dir), JSON.stringify(wrong)).toBeUndefined()
  }
  writeFileSync(json, data(meta))
  rmSync(sheet)
  expect(loaded(dir)).toBeUndefined()
  expect(roomProp(name)).toMatchObject({ warnings: [], props: { [name]: { image: { width: 16 } } } })
  expect(roomProp(name).props[name]).not.toHaveProperty('goalMotion')
})

it('leaves a still prop and its record exactly as before', () => {
  publish(1, {})
  const { dir, name, json } = install()
  expect(read(json)).toEqual(clock)
  expect(record().aixelProduction).toEqual({ installed: expect.any(String), bundle: expect.any(String) })
  expect(Object.keys(record().files).sort()).toEqual([name + '.png', 'prop.json'].sort())
  expect(plan().bundleSummary).toMatchObject({ motions: [], detail: '소품 바닥 1×1칸 · 그림 16×48px' })
  publish(2, { anchor: [7, 48] })
  expect(apply()).toMatchObject({ status: 'updated', received: ['prop.json'], kept: [] })
  expect(record().aixelProduction).toEqual({ installed: expect.any(String), bundle: expect.any(String) })
  expect(loaded(dir)).toBeUndefined()
})

const box = { x: 2, y: 40, width: 12, height: 8 }
const art = (shade: number) => ({ 'prop.png': image(16, 48, shade) })

it.each(['picture', 'prop.json'] as const)('asks before a still prop\'s new version replaces a %s edited in the game, however many updates kept it', part => {
  publish(1, {})
  const { name, json, picture } = install()
  const inPicture = part === 'picture', path = inPicture ? picture : json, id = 'file:' + (inPicture ? name + '.png' : 'prop.json')
  writeFileSync(path, inPicture ? image(16, 48, 99) : data({ ...clock, collision: box }))
  const edited = () => inPicture ? readFileSync(picture).equals(image(16, 48, 99)) : read(json).collision.y === box.y
  const next = (version: number, change: number) => inPicture ? publish(version, { anchor: [7, 48] }, undefined, art(change))
    : publish(version, { anchor: [change % 16, 48] }, undefined, art(50))

  // Only the other part is new: both stay without a question.
  if (inPicture) publish(2, { anchor: [7, 48] })
  else publish(2, {}, undefined, art(50))
  expect(plan().choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 2, kept: [id.slice(5)] })
  expect(edited()).toBe(true)

  // aixel changes the edited part: asked now, and again after the game's was kept.
  for (const version of [3, 4]) {
    next(version, version)
    expect(plan().choices).toMatchObject([{ kind: 'file', id }])
    expect(apply()).toMatchObject({ status: 'needs-choices', missing: [id] })
    expect(edited()).toBe(true)
    expect(apply({ [id]: keep })).toMatchObject({ status: 'updated', to: version })
    expect(edited()).toBe(true)
  }
  next(5, 5)
  expect(apply({ [id]: take })).toMatchObject({ status: 'updated', to: 5 })
  expect(edited()).toBe(false)
  // The game has aixel's again, so the next one comes in without a question.
  next(6, 6)
  expect(plan().choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 6, kept: [] })
})

const states = { states: { open: { file: 'states/open.png' } } }
const open = (shade = 80) => ({ 'states/open.png': image(16, 48, shade) })
const layers = {
  'layers/layers.json': data({ version: 1, canvas: { width: 16, height: 48 }, layers: [{ id: 'water', name: '물', order: 0, file: 'layers/water.png',
    blend: 'normal', x: 0, y: 0, cellWidth: 2, cellHeight: 2, frameCount: 1, columns: 1, durations: [100] }] }),
  'layers/water.png': image(2, 2)
}

it.each<[string, Record<string, unknown>, Buffer | undefined, Record<string, Buffer>?]>([
  ['one cut', { animation: moves([100]) }, cuts(1)],
  ['a cut without time', { animation: moves([100, 0]) }, cuts(2)],
  ['a broken time', { animation: moves([100, 1.5]) }, cuts(2)],
  ['fewer times than cuts', { animation: { ...moves([100, 100]), frameCount: 3 } }, cuts(3)],
  ['a sheet with other cuts', { animation: moves([100, 100]) }, cuts(3)],
  ['cells of another height', { animation: moves([100, 100]) }, image(32, 47)],
  ['a repeating animation', { animation: { ...moves([100, 100]), loop: true } }, cuts(2)],
  ['no loop value', { animation: { ...moves([100, 100]), loop: undefined } }, cuts(2)],
  ['another file name', { animation: { ...moves([100, 100]), sheet: 'other.png' } }, cuts(2)],
  ['an unknown field', { animation: { ...moves([100, 100]), speed: 2 } }, cuts(2)],
  ['no sheet', { animation: moves([100, 100]) }, undefined],
  ['a sheet nothing uses', {}, cuts(2)],
  ['layers too', { layers: 1, animation: moves([100, 100]) }, cuts(2), layers],
  ['a door frame', { exitFrame: true, animation: moves([100, 100]) }, cuts(2)]
])('refuses a bundle with %s', (_name, prop, sheet, others) => {
  publish(1, prop, sheet, others)
  expect(plan()).toMatchObject({ status: 'blocked', why: expect.stringMatching(/성공 연출|prop\.animation\.png|파일 목록/) })
})

it('adds, updates and removes the cuts without asking about a collision box the game edited', () => {
  publish(1, {})
  const { json, name, sheet } = install()
  const collision = { x: 2, y: 40, width: 12, height: 8 }
  writeFileSync(json, data({ ...read(json), collision }))
  publish(2, { animation: moves() }, cuts())
  expect(plan().choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', received: ['소품의 성공 연출'], kept: ['prop.json'] })
  expect(read(json)).toEqual({ ...clock, collision, animation: { ...moves(), sheet: name + '.animation.png' } })
  publish(3, { animation: moves([80, 80]) }, cuts(2, 70))
  expect(apply()).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json)).toMatchObject({ collision, animation: { frameCount: 2 } })
  publish(4, {})
  expect(plan().choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 4, received: ['소품의 성공 연출을 지웠습니다.'] })
  expect(read(json)).toEqual({ ...clock, collision })
  expect(existsSync(sheet)).toBe(false)
  // Kept through three updates, and still asked about when aixel changes the box itself.
  publish(5, { collision: { ...clock.collision, y: 33, height: 15 } })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'file:prop.json' }])
  expect(apply({ 'file:prop.json': keep })).toMatchObject({ status: 'updated', to: 5 })
  expect(read(json)).toMatchObject({ collision })
})

it('asks before a new still picture replaces one edited in the game, after an update that only brought cuts', () => {
  publish(1, { animation: moves() }, cuts())
  const { name, picture } = install()
  const edited = image(16, 48, 99), id = 'file:' + name + '.png'
  writeFileSync(picture, edited)
  publish(2, { animation: moves([80, 80]) }, cuts(2))
  expect(plan().choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 2, kept: [name + '.png'] })
  publish(3, { animation: moves([80, 80]) }, cuts(2), { 'prop.png': image(16, 48, 50) })
  expect(plan().choices).toMatchObject([{ kind: 'file', id, pixels: { game: 768, bundle: 768 } }])
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: [id] })
  expect(readFileSync(picture)).toEqual(edited)
  expect(apply({ [id]: take })).toMatchObject({ status: 'updated', to: 3 })
  expect(readFileSync(picture)).toEqual(image(16, 48, 50))
})

it('keeps cuts edited in the game, and asks only when aixel changed or dropped them too', () => {
  publish(1, { animation: moves() }, cuts())
  const { name, json, sheet } = install()
  const id = 'file:' + name + '.animation.png', edited = cuts(3, 90)
  writeFileSync(sheet, edited)
  writeFileSync(json, data({ ...read(json), animation: { ...read(json).animation, durations: [10, 20, 30] } }))
  publish(2, { anchor: [7, 48], animation: moves() }, cuts())
  expect(plan().choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', kept: ['게임에서 고친 소품의 성공 연출'] })
  expect(read(json)).toMatchObject({ anchor: [7, 48], animation: { durations: [10, 20, 30] } })
  publish(3, { anchor: [7, 48], animation: moves([50, 50]) }, cuts(2))
  expect(plan().choices).toMatchObject([{ kind: 'file', id, itemAnimation: true }])
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: [id] })
  expect(apply({ [id]: keep })).toMatchObject({ status: 'updated', to: 3 })
  expect(readFileSync(sheet)).toEqual(edited)
  publish(4, { anchor: [7, 48] })
  expect(plan().choices).toMatchObject([{ id, itemAnimation: true, pixels: null }])
  expect(apply({ [id]: take })).toMatchObject({ status: 'updated', to: 4 })
  expect(existsSync(sheet)).toBe(false)
  expect(read(json)).toEqual({ ...clock, anchor: [7, 48] })
})

it('takes the picture and the cuts from one side when the size changes', () => {
  const small = { anchor: [8, 32], collision: { x: 0, y: 16, width: 16, height: 16 } }
  publish(1, { animation: moves() }, cuts())
  const { name, json, picture, sheet } = install()
  const edited = cuts(3, 90)
  writeFileSync(sheet, edited)
  publish(2, { ...small, animation: moves() }, image(48, 32, 60), { 'prop.png': image(16, 32) })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'kind-art', related: expect.arrayContaining([name + '.animation.png']) }])
  expect(apply({ 'kind-art': keep })).toMatchObject({ status: 'updated', to: 2 })
  expect(readFileSync(sheet)).toEqual(edited)
  expect(readFileSync(picture)).toEqual(image(16, 48))
  publish(3, { ...small, animation: moves([70, 70]) }, image(32, 32, 60), { 'prop.png': image(16, 32) })
  expect(apply({ 'kind-art': take })).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json)).toMatchObject({ anchor: [8, 32], animation: { durations: [70, 70] } })
  expect(readFileSync(sheet)).toEqual(image(32, 32, 60))
})

it('will not keep cuts whose sheet is gone', () => {
  publish(1, { animation: moves() }, cuts())
  const { name, sheet } = install()
  rmSync(sheet)
  publish(2, { anchor: [7, 48], animation: moves() }, cuts())
  const id = 'file:' + name + '.animation.png'
  expect(plan().choices).toMatchObject([{ id, keepGameDisabledReason: expect.stringContaining('맞지 않습니다') }])
  expect(apply({ [id]: take })).toMatchObject({ status: 'updated', to: 2 })
  expect(readFileSync(sheet)).toEqual(cuts())
})

it.each([
  ['a still prop', 'picture', 'states'], ['a still prop', 'prop.json', 'states'], ['a still prop', 'picture', 'layers'],
  ['a still prop', 'prop.json', 'layers'], ['a prop with cuts', 'picture', 'states'], ['a prop with cuts', 'prop.json', 'states'],
  ['a prop with cuts', 'prop.json', 'layers'], ['a still prop', 'picture', 'a new size'], ['a still prop', 'prop.json', 'a new size']
] as const)('asks when %s whose edited %s an earlier update kept gets %s', (from, part, to) => {
  const before = from === 'a prop with cuts' ? { animation: moves() } : {}, sheet = from === 'a prop with cuts' ? cuts() : undefined
  publish(1, before, sheet)
  const { name, json, picture } = install()
  if (part === 'picture') writeFileSync(picture, image(16, 48, 99))
  else writeFileSync(json, data({ ...read(json), collision: box }))
  publish(2, part === 'picture' ? { ...before, anchor: [7, 48] } : before, sheet, part === 'picture' ? {} : art(50))
  expect(apply()).toMatchObject({ status: 'updated', to: 2, kept: [part === 'picture' ? name + '.png' : 'prop.json'] })
  const kept = [readFileSync(json), readFileSync(picture)]
  if (to === 'states') publish(3, { ...before, ...states }, sheet, { ...open(), ...art(50) })
  else if (to === 'layers') publish(3, { layers: 1 }, undefined, { ...layers, ...art(50) })
  else publish(3, { anchor: [8, 32], collision: { x: 0, y: 16, width: 16, height: 16 } }, undefined, { 'prop.png': image(16, 32) })
  expect(plan().choices).toMatchObject([{ id: 'kind-art' }])
  expect(apply().status).toBe(to === 'a new size' ? 'needs-choices' : 'kept-installed')
  expect([readFileSync(json), readFileSync(picture)]).toEqual(kept)
  expect(apply({ 'kind-art': take })).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json).collision).not.toEqual(box)
})

it('stands beside state pictures, and goes with them when the prop is chosen as a whole', () => {
  publish(1, { ...states, animation: moves() }, cuts(), open())
  expect(plan().bundleSummary.detail).toContain('상태 그림 1 · 성공 연출 3컷')
  const { dir, name, json, sheet } = install()
  const edited = cuts(3, 90)
  writeFileSync(sheet, edited)
  // Only the cuts were edited: new state pictures come in and the cuts stay.
  publish(2, { ...states, animation: moves() }, cuts(), open(81))
  expect(plan().choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 2, received: ['states/open.png'], kept: ['게임에서 고친 소품의 성공 연출'] })
  expect(readFileSync(sheet)).toEqual(edited)

  writeFileSync(join(dir, 'states/open.png'), image(16, 48, 200))
  publish(3, { ...states, animation: moves([80, 80]) }, cuts(2), open(82))
  expect(plan().choices).toMatchObject([{ id: 'kind-art', propLayers: { states: true, animation: 'changed' } }])
  expect(apply()).toMatchObject({ status: 'kept-installed', to: 2 })
  expect(readFileSync(sheet)).toEqual(edited)
  expect(apply({ 'kind-art': take })).toMatchObject({ status: 'updated', to: 3 })
  expect(read(json).animation).toEqual({ ...moves([80, 80]), sheet: name + '.animation.png' })
  expect(readFileSync(sheet)).toEqual(cuts(2))
})

it('never leaves the cuts beside layers', () => {
  publish(1, { animation: moves() }, cuts())
  const { json, sheet } = install()
  writeFileSync(sheet, cuts(3, 90))
  publish(2, { layers: 1 }, undefined, layers)
  expect(plan().choices).toMatchObject([{ id: 'kind-art', propLayers: { animation: 'removed' } }])
  expect(apply()).toMatchObject({ status: 'kept-installed', to: 1 })
  expect(read(json)).toHaveProperty('animation')
  expect(apply({ 'kind-art': take })).toMatchObject({ status: 'updated', to: 2 })
  expect(read(json)).toEqual({ ...clock, layers: 1 })
  expect(existsSync(sheet)).toBe(false)
})

it.each([['after-publish', 'restored'], ['after-commit', 'complete']] as const)('recovers an update that drops the cuts and stops at %s', (checkpoint, state) => {
  publish(1, { animation: moves() }, cuts())
  const { json, sheet } = install()
  publish(2, {})
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === checkpoint) throw new Error('interrupted')
  })).toThrow('interrupted')
  expect(recoverAixelImports(game)).toEqual([{ assetId, state }])
  expect(existsSync(sheet)).toBe(state === 'restored')
  expect(read(json).animation !== undefined).toBe(state === 'restored')
})
