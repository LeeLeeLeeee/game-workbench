// W222: a picture or a value edited in the game stays the game's edit over any number of updates.
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyAixelImport, planAixelImport } from '../../src/main/assets/aixelImport'
import { sha256 } from '../../src/main/infra/jsonStore'
import type { AixelImportApply } from '../../src/shared/aixelImport'
import { newEffectLayer, TEMPLATES } from '../../src/shared/playAssets'
import fixture from '../fixtures/aixel-bundle/export.json'
import layout from '../fixtures/aixel-bundle/asset.json'
import { fixturePng } from '../fixtures/png'
import { snakePicture } from '../fixtures/aixel-snake'

vi.setConfig({ testTimeout: 30_000 })

const basis = readFileSync(new URL('../fixtures/aixel-bundle/기준그림.png', import.meta.url))
const data = (value: unknown) => Buffer.from(JSON.stringify(value))
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
let root: string, game: string, bundle: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-hand-edits-'))
  game = join(root, 'game')
  bundle = join(root, 'bundle')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function publish(files: Record<string, Buffer>, manifest: Record<string, unknown>) {
  rmSync(bundle, { recursive: true, force: true })
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(bundle, path)), { recursive: true })
    writeFileSync(join(bundle, path), bytes)
  }
  writeFileSync(join(bundle, 'export.json'), data({ ...fixture, ...manifest,
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, sha256(bytes)])) }))
}
const plan = () => planAixelImport(bundle, game)
function apply(answers: AixelImportApply['answers'] = {}) {
  const { planHash, suggested } = plan()
  return applyAixelImport(game, { bundle, planHash, answers, gameValues: suggested ?? undefined })
}

// ── motions ──
const walkId = '11111111-2222-4333-8444-555555555555'
const walk = (red: number, frames = 1) => snakePicture(32 * frames, 32, red)
interface Sent { red?: number; frames?: number; bytes?: Buffer; pose?: number }
function sendWalk(exportVersion: number, { red = 10, frames = 1, bytes = walk(red, frames), pose }: Sent = {}) {
  publish({ '기준그림.png': basis, 'walk.png': bytes, ...(pose === undefined ? {} : { 'references/walk.png': walk(pose) }),
    'asset.json': data({ ...layout, motions: { ...layout.motions, walk: { frameWidth: 32, frameHeight: 32, frameCount: frames,
      ...(pose === undefined ? {} : { keyPoses: { file: 'references/walk.png', columns: 1, frames: [1] } }) } } }) },
  { version: 2, exportVersion, motions: { 기준그림: { ...fixture.motions.기준그림, cutIds: ['base'] },
    walk: { motionId: walkId, cutIds: Array.from({ length: frames }, (_, i) => 'cut' + i) } } })
}
const characterFile = (name: string) => join(game, 'assets/characters/aixel_2vf0nqje8094qauf01sebn48t6', name)
const state = (path: string) => plan().files.find(file => file.path === path)?.state

it.each([1, 3])('asks before a motion picture edited in the game is replaced after %i updates that left it alone', updates => {
  sendWalk(1)
  apply()
  writeFileSync(characterFile('walk.png'), walk(200))
  for (let version = 2; version < 2 + updates; version++) {
    sendWalk(version)
    expect(plan().choices).toEqual([])
    expect(apply()).toMatchObject({ status: 'updated', kept: expect.arrayContaining(['walk 동작의 게임 그림']) })
  }
  sendWalk(9, { red: 77 })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'file:walk.png', motion: 'walk', pixels: { game: expect.any(Number) } }])
  expect(plan().files.find(file => file.path === 'walk.png')?.images?.base).not.toBeNull()
  expect(apply()).toMatchObject({ status: 'needs-choices' })
  expect(readFileSync(characterFile('walk.png'))).toEqual(walk(200))

  expect(apply({ 'file:walk.png': { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated' })
  sendWalk(10, { red: 77 })
  expect(plan().choices).toEqual([])
  apply()
  expect(readFileSync(characterFile('walk.png'))).toEqual(walk(200))
  sendWalk(11, { red: 78 })
  expect(apply({ 'file:walk.png': { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  sendWalk(12, { red: 79 })
  expect(plan().choices).toEqual([])
  apply()
  expect(readFileSync(characterFile('walk.png'))).toEqual(walk(79))
})

it('asks before an edited motion is given another number of cuts', () => {
  sendWalk(1)
  apply()
  writeFileSync(characterFile('walk.png'), walk(200))
  sendWalk(2)
  apply()
  sendWalk(3, { red: 77, frames: 2 })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'file:walk.png' }])
  apply({ 'file:walk.png': { kind: 'file', pick: 'keep-game' } })
  expect(readFileSync(characterFile('walk.png'))).toEqual(walk(200))
  expect(read(characterFile('asset.json')).motions.walk.frameCount).toBe(1)
  sendWalk(4, { red: 78, frames: 2 })
  expect(plan().files.find(file => file.path === 'walk.png')?.images?.base).toMatchObject({ frameCount: 2 })
  expect(plan().choices).toMatchObject([{ id: 'file:walk.png' }])
})

it('asks before an edited pose picture is replaced', () => {
  sendWalk(1, { pose: 20 })
  apply()
  writeFileSync(characterFile('references/walk.png'), walk(200))
  sendWalk(2, { pose: 20 })
  apply()
  sendWalk(3, { pose: 21 })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'file:references/walk.png' }])
})

it('takes a new picture without asking when the game only saved the old one again', () => {
  sendWalk(1)
  apply()
  const saved = PNG.sync.write(PNG.sync.read(walk(10)), { deflateLevel: 0 })
  expect(saved.equals(walk(10))).toBe(false)
  writeFileSync(characterFile('walk.png'), saved)
  sendWalk(2)
  expect(apply()).toMatchObject({ status: 'updated' })
  sendWalk(3, { red: 77 })
  expect([plan().choices, state('walk.png')]).toEqual([[], 'bundle-changed'])
  apply()
  expect(readFileSync(characterFile('walk.png'))).toEqual(walk(77))
})

// ── sheet effects ──
const effectId = randomUUID()
const cuts = (value: Record<string, unknown> = {}) => ({ file: 'sheet.png', frameWidth: 12, frameHeight: 12, frameCount: 2, durations: [100, 120], loop: true,
  anchor: { x: 0, y: 0 }, ...value })
const image = (shade: number, width = 24) => fixturePng(width, 12, pixels => { pixels.fill(shade); for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255 })
const palette = { file: null, colors: ['#123456', '#abcdef'] }
function sendEffect(exportVersion: number, files: Record<string, Buffer>) {
  publish({ 'asset.json': data({ version: 1, kind: 'effect', palette }), ...files },
    { version: 2, exportVersion, assetId: effectId, kind: 'effect', name: '불꽃', profile: null, motions: {}, rig: { body: null, weaponPart: false, hasPartRig: false } })
}
const sendSheet = (version: number, shade: number, sheet: Record<string, unknown> = {}, width = 24) =>
  sendEffect(version, { 'effect.json': data({ sheet: cuts(sheet) }), 'sheet.png': image(shade, width) })
const valueEffect = { version: 2, id: 'fireball', name: '불꽃', description: '', layers: [newEffectLayer('sparks', TEMPLATES.sparks)] }
let effectDir: string
const effectFile = (name: string) => join(game, effectDir, name)
const installEffect = () => { const result = apply(); effectDir = 'dir' in result ? result.dir : '' }
const editLayer = (change: (effect: { layers: { sheet: Record<string, unknown> }[] }) => void) => {
  const effect = read(effectFile('effect.json'))
  change(effect)
  writeFileSync(effectFile('effect.json'), data(effect))
}

it('asks before a sheet edited in the game is replaced after an update of the cut times', () => {
  sendSheet(1, 30)
  installEffect()
  writeFileSync(effectFile('sheet.png'), image(200))
  sendSheet(2, 30, { durations: [80, 80] })
  expect(plan().choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', kept: expect.arrayContaining(['sheet.png']) })
  expect(read(effectFile('effect.json')).layers[0].sheet.durations).toEqual([80, 80])
  sendSheet(3, 40, { durations: [80, 80] })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'file:sheet.png', pixels: { game: expect.any(Number) } }])
  expect(apply()).toMatchObject({ status: 'needs-choices' })
  expect(readFileSync(effectFile('sheet.png'))).toEqual(image(200))
  apply({ 'file:sheet.png': { kind: 'file', pick: 'keep-game' } })
  sendSheet(4, 40, { durations: [70, 70] })
  expect(plan().choices).toEqual([])
  apply()
  sendSheet(5, 50, { durations: [70, 70] })
  expect(apply({ 'file:sheet.png': { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated' })
  sendSheet(6, 60, { durations: [70, 70] })
  expect(plan().choices).toEqual([])
  apply()
  expect(readFileSync(effectFile('sheet.png'))).toEqual(image(60))
})

it('asks before cut values edited in the game are replaced after an update of the picture', () => {
  sendSheet(1, 30)
  installEffect()
  editLayer(({ layers }) => { layers[0].sheet.durations = [300, 300] })
  sendSheet(2, 40)
  expect(plan().choices).toEqual([])
  apply()
  expect(read(effectFile('effect.json')).layers[0].sheet.durations).toEqual([300, 300])
  sendSheet(3, 40, { durations: [80, 80] })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'file:effect.json' }])
  apply({ 'file:effect.json': { kind: 'file', pick: 'keep-game' } })
  sendSheet(4, 41, { durations: [80, 80] })
  expect(plan().choices).toEqual([])
  apply()
  expect(read(effectFile('effect.json')).layers[0].sheet.durations).toEqual([300, 300])
})

it('asks once for the sheet and its cuts together when the grid changes after a kept edit', () => {
  sendSheet(1, 30)
  installEffect()
  writeFileSync(effectFile('sheet.png'), image(200))
  sendSheet(2, 30, { durations: [80, 80] })
  apply()
  sendSheet(3, 40, { frameWidth: 8, frameCount: 3, durations: [80, 80, 80] })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'kind-art', path: 'sheet.png', related: ['effect.json'] }])
  apply({ 'kind-art': { kind: 'file', pick: 'keep-game' } })
  expect(readFileSync(effectFile('sheet.png'))).toEqual(image(200))
  expect(read(effectFile('effect.json')).layers[0].sheet).toMatchObject({ frameWidth: 12, frameCount: 2 })
  sendSheet(4, 41, { frameWidth: 8, frameCount: 3, durations: [80, 80, 80] })
  expect(plan().files.find(file => file.path === 'sheet.png')?.images?.base).toMatchObject({ frameWidth: 8, frameCount: 3 })
  expect(plan().choices).toMatchObject([{ id: 'kind-art' }])
})

it('takes updates of a sheet effect nobody edited without asking', () => {
  sendSheet(1, 30)
  installEffect()
  for (const [version, shade, sheet] of [[2, 30, { durations: [80, 80] }], [3, 40, { durations: [80, 80] }], [4, 50, { frameWidth: 8, frameCount: 3, durations: [90, 90, 90] }]] as const) {
    sendSheet(version, shade, sheet)
    expect(plan().choices).toEqual([])
    apply()
  }
  expect(readFileSync(effectFile('sheet.png'))).toEqual(image(50))
})

it.each(['sheet', 'cut times', 'another layer'])('asks before a sheet effect becomes one of values when its %s was edited and kept', edit => {
  sendSheet(1, 30)
  installEffect()
  if (edit === 'sheet') writeFileSync(effectFile('sheet.png'), image(200))
  if (edit === 'cut times') editLayer(({ layers }) => { layers[0].sheet.durations = [300, 300] })
  if (edit === 'another layer') editLayer(effect => { effect.layers.push({ ...effect.layers[0], id: 'glow' } as typeof effect.layers[0]) })
  sendSheet(2, 30)
  expect(plan().choices).toEqual([])
  apply()
  const kept = readFileSync(effectFile('effect.json'))
  sendEffect(3, { 'effect.json': data(valueEffect) })
  expect(plan().choices).toMatchObject([{ kind: 'file', id: 'file:effect.json' }])
  apply({ 'file:effect.json': { kind: 'file', pick: 'keep-game' } })
  expect(readFileSync(effectFile('effect.json'))).toEqual(kept)
})

it('turns a sheet effect nobody edited into one of values without asking', () => {
  sendSheet(1, 30)
  installEffect()
  sendSheet(2, 40)
  apply()
  sendEffect(3, { 'effect.json': data(valueEffect) })
  expect(plan().choices).toEqual([])
})
