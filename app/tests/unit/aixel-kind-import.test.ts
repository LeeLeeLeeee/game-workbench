import { createHash, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installedAixelProfileCandidate, readLibraryView } from '../../src/main/aixel/library'
import { aixelAssetName, aixelEffectName } from '../../src/main/assets/aixelIdentity'
import { applyAixelImport, importAixelBundle, planAixelImport, recoverAixelImports } from '../../src/main/assets/aixelImport'
import { readAixelBundle } from '../../src/main/assets/aixelBundle'
import { aixelMaker } from '../../src/main/assets/aixelInstalled'
import { assetOverview } from '../../src/main/assets/overview'
import { weaponItem } from '../../src/main/assets/equipment'
import { listPlayAssets, readEffect } from '../../src/main/assets/playAssets'
import { registrationRecordPath, registrationWorkPath } from '../../src/main/assets/registrationState'
import { getCharacter } from '../../src/main/assets/scan'
import { sha256 } from '../../src/main/infra/jsonStore'
import { blankRoom } from '../../src/shared/maker/blankRoom'
import { writeMapOutput } from '../../src/shared/maker/map'
import { roomResources } from '../../src/main/maker/roomResources'
import { exitPicturesNote, exitSideFrames, registeredExitFrameProps } from '../../src/shared/maker/roomWalls'
import { RoomPalette } from '../../src/renderer/assets/maker/RoomPlacementPanel'
import type { AixelImportApply } from '../../src/shared/aixelImport'
import { materialLife, newEffectLayer, TEMPLATES } from '../../src/shared/playAssets'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import character from '../fixtures/aixel-bundle/export.json'
import { fixturePng } from '../fixtures/png'

vi.setConfig({ testTimeout: 30_000 })

let root: string
let game: string
let library: string
let assetId: string
let bundle: string
const data = (value: unknown) => Buffer.from(JSON.stringify(value))
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const palette = { file: null, colors: ['#123456', '#abcdef'] }
const rig = { body: null, weaponPart: false, hasPartRig: false }
const image = (width: number, height: number, shade = 32) => fixturePng(width, height, pixels => {
  pixels.fill(shade)
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255
})

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-aixel-kinds-'))
  game = join(root, 'game')
  library = join(root, 'library')
  assetId = randomUUID()
  bundle = join(library, 'exports', assetId)
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '')
  mkdirSync(bundle, { recursive: true })
  writeFileSync(join(library, 'library.json'), data({ schemaVersion: 1, libraryId: character.libraryId, name: '시험 라이브러리' }))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function publish(kind: 'item' | 'prop' | 'effect', version: number, outputs: Record<string, Buffer>, extra: Record<string, unknown> = {}) {
  const files = { 'asset.json': data({ version: 1, kind, palette }), ...outputs }
  for (const [path, bytes] of Object.entries(files)) {
    const target = join(bundle, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
  writeFileSync(join(bundle, 'export.json'), data({
    version: 2, libraryId: character.libraryId, assetId, exportVersion: version, kind, name: '작은 그림', profile: null,
    motions: {}, rig, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)])), ...extra
  }))
}

function apply(answers: AixelImportApply['answers'] = {}) {
  const plan = planAixelImport(bundle, game)
  return applyAixelImport(game, { bundle, planHash: plan.planHash, answers })
}

it('W75 두 번째 리뷰 2: an item, prop or effect bundle has no bodySize, so its hash is the one it was installed with', () => {
  const prop = { footprint: [2, 1], tileSize: 16, anchor: [16, 16], collision: { x: 0, y: 8, width: 32, height: 8 },
    light: { color: '#ffcc88', radius: 12, at: [16, 4] } }
  publish('prop', 1, { 'prop.json': data(prop), 'prop.png': image(32, 16) })
  expect(readAixelBundle(realpathSync(bundle))).not.toHaveProperty('bodySize')
})

it('keeps the entire floor of a large quarter-view building from import through room passage', () => {
  const prop = { tileSize: 64, anchor: [315, 712], collision: { x: 26, y: 390, width: 589, height: 276 } }
  const send = (footprint: number[]) => publish('prop', 1, { 'prop.json': data({ ...prop, footprint }), 'prop.png': image(677, 712) })
  for (const invalid of [[0, 1], [10.8, 9.5], [33, 1], [1, 33]]) {
    send(invalid)
    expect(() => readAixelBundle(realpathSync(bundle))).toThrow(/prop.json/)
  }
  send([32, 32])
  expect(() => readAixelBundle(realpathSync(bundle))).not.toThrow()
  send([11, 10])
  const name = basename(importAixelBundle(bundle, game).dir)
  const map = blankRoom({ view: 'quarter', size: [40, 40], tileSize: 64 }, {}, null)
  map.props = [{ name, x: 2, y: 3, pass: 'block' }]
  const room = roomResources(game, { view: map.view, size: map.size, tileSize: map.tileSize, tilesets: [], props: [], description: '' },
    { terrains: [], tilesets: [], props: map.props, actors: [] }, [])
  expect(room.props[name].footprint).toEqual([11, 10])
  const { pass } = writeMapOutput(map, { [name]: room.props[name].footprint })
  expect(pass.slice(3, 13)).toEqual(Array(10).fill('..' + '#'.repeat(11) + '.'.repeat(27)))
  expect(pass[13]).toBe('.'.repeat(40))
})

it('imports an explicit platform hint only when true', () => {
  const prop = { footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 8, width: 16, height: 8 } }
  const send = (platform: unknown) => publish('prop', 1, { 'prop.json': data({ ...prop, platform }), 'prop.png': image(16, 16) })
  send('true')
  expect(() => readAixelBundle(realpathSync(bundle))).toThrow(/prop.json/)
  send(true)
  expect(read(join(game, importAixelBundle(bundle, game).dir, 'prop.json'))).toEqual({ ...prop, platform: true })
})

it('accepts only booleans for bakedShadow and preserves the prop shadow choice', () => {
  const prop = { footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 8, width: 16, height: 8 } }
  const send = (bakedShadow: unknown) => publish('prop', 1, { 'prop.json': data({ ...prop, bakedShadow }), 'prop.png': image(16, 16) })
  for (const invalid of ['false', 1, null]) {
    send(invalid)
    expect(() => readAixelBundle(realpathSync(bundle))).toThrow(/prop.json/)
  }
  send(false)
  expect(() => readAixelBundle(realpathSync(bundle))).not.toThrow()
  send(true)
  expect(read(join(game, importAixelBundle(bundle, game).dir, 'prop.json'))).toEqual({ ...prop, bakedShadow: true })
})

it('keeps a smooth prop through import and room loading and rejects an unknown display', () => {
  const prop = { footprint: [2, 1], tileSize: 16, anchor: [16, 16], collision: { x: 0, y: 8, width: 32, height: 8 } }
  const send = (display: string) => publish('prop', 1, { 'prop.json': data({ ...prop, display }), 'prop.png': image(32, 16) })
  send('other')
  expect(() => readAixelBundle(realpathSync(bundle))).toThrow(/prop.json/)
  send('pixel')
  expect(() => readAixelBundle(realpathSync(bundle))).not.toThrow()
  send('smooth')
  const dir = join(game, importAixelBundle(bundle, game).dir)
  expect(read(join(dir, 'prop.json'))).toEqual({ ...prop, display: 'smooth' })
  const name = basename(dir)
  const room = roomResources(game, { view: 'side', size: [4, 4], tileSize: 16, tilesets: [], props: [], description: '' },
    { terrains: [], tilesets: [], props: [{ name, x: 0, y: 0 }], actors: [] }, [])
  expect(room.props[name].display).toBe('smooth')
})

it('installs a prop in the sprite directory and offers a choice for a prop file edited on both sides', () => {
  const prop = { footprint: [2, 1], tileSize: 16, anchor: [16, 16], collision: { x: 0, y: 8, width: 32, height: 8 },
    light: { color: '#ffcc88', radius: 12, at: [16, 4] } }
  const picture = image(32, 16)
  publish('prop', 1, { 'prop.json': data(prop), 'prop.png': picture })
  let plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'first-install', suggested: null, bundleSummary: { detail: '소품 바닥 2×1칸 · 그림 32×16px · 빛 냄' } })
  const result = apply()
  expect(result.status).toBe('installed')
  if (result.status !== 'installed') throw new Error(JSON.stringify(result))
  const dir = join(game, result.dir)
  const name = basename(dir)
  expect(read(join(dir, 'asset.json'))).toMatchObject({ kind: 'prop', palette, motions: { [name]: { frameCount: 1, frameWidth: 32, frameHeight: 16 } } })
  expect(readFileSync(join(dir, name + '.png'))).toEqual(picture)
  expect(getCharacter(game, name)).toMatchObject({ aixelManaged: true })
  expect(assetOverview('game', game, () => null).registered).toMatchObject([{ name, kind: 'prop', aixelManaged: true }])

  const gameProp = { ...prop, anchor: [12, 16] }
  writeFileSync(join(dir, 'prop.json'), data(gameProp))
  writeFileSync(join(dir, 'game-notes.txt'), 'keep')
  const next = { ...prop, anchor: [18, 16] }
  publish('prop', 2, { 'prop.json': data(next), 'prop.png': picture })
  plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'file', id: 'file:prop.json' }])
  expect(apply({ 'file:prop.json': { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated', to: 2 })
  expect(read(join(dir, 'prop.json'))).toEqual(gameProp)
  expect(readFileSync(join(dir, 'game-notes.txt'), 'utf8')).toBe('keep')

  publish('prop', 3, { 'prop.json': data({ ...prop, anchor: [33, 16] }), 'prop.png': picture })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('충돌 영역') })
  publish('prop', 3, { 'prop.json': data({ ...prop, collision: { ...prop.collision, width: 0 } }), 'prop.png': picture })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('충돌 영역') })
  publish('prop', 3, { 'prop.json': data(prop), 'prop.png': picture, 'extra.png': picture })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked' })
})

const layerProp = { footprint: [2, 1], tileSize: 16, anchor: [16, 16], collision: { x: 0, y: 8, width: 32, height: 8 }, layers: 1 }
const layerRow = (id: string, order: number) => ({
  id, name: id, order, file: `layers/${id}.png`, blend: 'normal', x: -2, y: 3, cellWidth: 2, cellHeight: 2,
  frameCount: 1, columns: 1, durations: [100]
})
const layerManifest = { version: 1, canvas: { width: 32, height: 16 }, layers: [layerRow('rock', 0), layerRow('water', 1)] }

function layeredOutputs(shade = 32) {
  return {
    'prop.json': data(layerProp), 'prop.png': image(32, 16, shade),
    'layers/layers.json': data(layerManifest), 'layers/rock.png': image(2, 2, shade), 'layers/water.png': image(2, 2, shade)
  }
}

it('defaults to the installed prop group when its first cut was edited, then replaces the entire group by choice', () => {
  const first = layeredOutputs()
  publish('prop', 1, first)
  expect(planAixelImport(bundle, game).bundleSummary?.detail).toContain('움직임 있음')
  const result = apply()
  expect(result.status).toBe('installed')
  if (result.status !== 'installed') throw new Error(JSON.stringify(result))
  const dir = join(game, result.dir)
  const firstCut = join(dir, basename(dir) + '.png')
  const edited = image(32, 16, 77)
  writeFileSync(firstCut, edited)
  writeFileSync(join(dir, 'layers/game-notes.png'), image(2, 2))
  const next = layeredOutputs(111)
  publish('prop', 2, next)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'file', propLayers: { firstCutEdited: true } }])
  const choice = plan.choices[0]
  expect(apply()).toMatchObject({ status: 'kept-installed', from: 1, to: 1, received: [],
    kept: ['게임에서 고친 첫 컷이 있어 새 레이어를 받지 않았습니다'] })
  expect(readFileSync(firstCut)).toEqual(edited)
  expect(readFileSync(join(dir, 'layers/water.png'))).toEqual(first['layers/water.png'])
  expect(planAixelImport(bundle, game).planHash).toBe(plan.planHash)

  expect(apply({ [choice.id]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated', from: 1, to: 2 })
  expect(readFileSync(firstCut)).toEqual(next['prop.png'])
  expect(readFileSync(join(dir, 'layers/water.png'))).toEqual(next['layers/water.png'])
  expect(existsSync(join(dir, 'layers/game-notes.png'))).toBe(true)
  const { registrationId, transactionId } = read(join(game, registrationRecordPath(aixelMaker(assetId))))
  const originals = join(game, registrationWorkPath(registrationId, transactionId), 'originals')
  expect(readdirSync(originals).some(file => readFileSync(join(originals, file)).equals(edited))).toBe(true)
})

const stateProp = { footprint: [2, 1], tileSize: 16, anchor: [16, 16], collision: { x: 0, y: 8, width: 32, height: 8 } }
const states = (...names: string[]) => ({ states: Object.fromEntries(names.map(name => [name, { file: `states/${name}.png` }])) })

it('W159 H1: installs the state pictures of a prop and takes a new version of them', () => {
  publish('prop', 1, { 'prop.json': data({ ...stateProp, ...states('open', 'broken') }), 'prop.png': image(32, 16),
    'states/open.png': image(32, 16, 60), 'states/broken.png': image(32, 16, 90) })
  expect(planAixelImport(bundle, game).bundleSummary?.detail).toBe('소품 바닥 2×1칸 · 그림 32×16px · 상태 그림 2')
  const dir = join(game, importAixelBundle(bundle, game).dir)
  expect(read(join(dir, 'prop.json'))).toEqual({ ...stateProp, ...states('open', 'broken') })
  expect(readFileSync(join(dir, 'states/open.png'))).toEqual(image(32, 16, 60))

  const placed = (to: 'open' | 'flipped') => roomResources(game, { view: 'side', size: [4, 4], tileSize: 16, tilesets: [], props: [], description: '' },
    { terrains: [], tilesets: [], props: [{ name: basename(dir), x: 0, y: 0, change: { to } }], actors: [] }, [])
  expect(placed('open').props[basename(dir)].states).toEqual(['open', 'broken'])
  expect(placed('open')).toMatchObject({ warnings: [], notices: [] })
  expect(placed('flipped').warnings).toEqual([])
  expect(placed('flipped').notices).toEqual(['작은 그림에 뒤집힌 그림이 없습니다. 게임에서는 원래 그림으로 보입니다.'])

  // One picture changed, the other no longer sent.
  rmSync(join(bundle, 'states/broken.png'))
  publish('prop', 2, { 'prop.json': data({ ...stateProp, ...states('open') }), 'prop.png': image(32, 16), 'states/open.png': image(32, 16, 61) })
  expect(apply()).toMatchObject({ status: 'updated', from: 1, to: 2, received: ['states/open.png', 'states/broken.png 지움', 'prop.json'] })
  expect(readFileSync(join(dir, 'states/open.png'))).toEqual(image(32, 16, 61))
  expect(existsSync(join(dir, 'states/broken.png'))).toBe(false)

  // A state picture edited in the game stays, with the rest of the prop, until the person takes the bundle.
  writeFileSync(join(dir, 'states/open.png'), image(32, 16, 200))
  publish('prop', 3, { 'prop.json': data({ ...stateProp, ...states('open') }), 'prop.png': image(32, 16, 33), 'states/open.png': image(32, 16, 62) })
  const [choice] = planAixelImport(bundle, game).choices
  expect(choice).toMatchObject({ kind: 'file', propLayers: { firstCutEdited: false, deletedLayers: 0, states: true } })
  expect(apply()).toMatchObject({ status: 'kept-installed', kept: ['게임에서 고친 소품 그림이나 정보가 있어 게임 쪽을 유지했습니다'] })
  expect(readFileSync(join(dir, 'states/open.png'))).toEqual(image(32, 16, 200))
  expect(apply({ [choice.id]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated', to: 3 })
  expect(readFileSync(join(dir, 'states/open.png'))).toEqual(image(32, 16, 62))
})

it('W159: says why a prop made for another cell size cannot be used in a room', () => {
  publish('prop', 1, { 'prop.json': data(stateProp), 'prop.png': image(32, 16) })
  const name = basename(importAixelBundle(bundle, game).dir)
  const room = (tileSize: number) => roomResources(game, { view: 'side', size: [4, 4], tileSize, tilesets: [], props: [], description: '' },
    { terrains: [], tilesets: [], props: [], actors: [] }, [])
  expect(room(16)).toMatchObject({ props: { [name]: {} }, unusableProps: {} })
  expect(room(32).props).toEqual({})
  expect(room(32).unusableProps).toMatchObject({ [name]: { displayName: '작은 그림', why: '한 칸 16px 소품 · 이 방은 32px', image: { width: 32, height: 16 } } })
})

it('W159 H1: refuses state pictures with layers or a door frame, of another size, or written otherwise', () => {
  const refused = (json: object, extra: Record<string, Buffer> = {}) => {
    publish('prop', 1, { 'prop.json': data(json), 'prop.png': image(32, 16), 'states/open.png': image(32, 16, 60), ...extra })
    expect(planAixelImport(bundle, game).status, JSON.stringify(json)).toBe('blocked')
  }
  refused({ ...stateProp, layers: 1, ...states('open') }, layeredOutputs())
  refused({ ...stateProp, footprint: [1, 1], exitFrame: true, ...states('open') })
  refused({ ...stateProp, ...states('open') }, { 'states/open.png': image(32, 17) })
  for (const value of [{}, [], { closed: { file: 'states/closed.png' } }, { open: 'states/open.png' }, { open: { file: 'open.png' } },
    { open: { file: 'states/open.png', frames: 2 } }, { open: { file: 'states/open.png' }, broken: { file: 'states/broken.png' } }]) {
    refused({ ...stateProp, states: value })
  }
  publish('prop', 1, { 'prop.json': data({ ...stateProp, ...states('open') }), 'prop.png': image(32, 16), 'states/open.png': image(32, 16, 60) })
  expect(planAixelImport(bundle, game).status).toBe('first-install')
  writeFileSync(join(bundle, 'states/open.png'), image(32, 16, 61))
  expect(planAixelImport(bundle, game).status).toBe('blocked')
})

it('marks a registered prop as animated in the room palette when it gains layers', () => {
  const { layers: _layers, ...staticProp } = layerProp
  publish('prop', 1, { 'prop.json': data(staticProp), 'prop.png': image(32, 16) })
  const asset = basename(importAixelBundle(bundle, game).dir)
  const renderPalette = () => {
    const map = blankRoom({ view: 'side', size: [4, 4], tileSize: 16 }, {}, null)
    const room = roomResources(game, { view: 'side', size: [4, 4], tileSize: 16, tilesets: [], props: [], description: '' }, map, [])
    expect(room.props[asset].image).toMatchObject({ width: 32, height: 16 })
    return renderToStaticMarkup(createElement(RoomPalette, { room, map, selected: { kind: 'prop', name: asset },
      disabled: false, onSelect: () => {}, onDragEnd: () => {} }))
  }
  const before = renderPalette()
  expect(before).not.toContain('움직임 있음')
  expect(before).toContain('5개 이은 모습 · 다닐 수 있음')
  expect(before.match(/class="room-bitmap"/g)).toHaveLength(5)
  publish('prop', 2, layeredOutputs())
  expect(apply()).toMatchObject({ status: 'updated', from: 1, to: 2 })
  expect(renderPalette()).toContain('바닥 2×1칸 · 그림 32×16px · 움직임 있음')
})

it('W93: brings a door frame\'s side, state and set into the room, and blocks a frame with only some of them', () => {
  const frame = { footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 8, width: 16, height: 8 }, exitFrame: true, exitSide: 'side', exitState: 'open', exitSet: 'top_door' }
  publish('prop', 1, { 'prop.json': data({ ...frame, exitSet: undefined }), 'prop.png': image(16, 16) })
  expect(planAixelImport(bundle, game).status).toBe('blocked')
  publish('prop', 1, { 'prop.json': data(frame), 'prop.png': image(16, 16) })
  const asset = basename(importAixelBundle(bundle, game).dir)
  const room = roomResources(game, { view: 'top-down', size: [4, 4], tileSize: 16, tilesets: [], props: [], description: '' },
    { terrains: [], tilesets: [], props: [], actors: [] }, [])
  expect(room.props[asset]).toMatchObject({ exitFrame: true, exitSide: 'side', exitState: 'open', exitSet: 'top_door' })
})

// B08 (W99): each cell of a 문틀 벌 is its own prop bundle; export.json's doorSet ties the cells to their set, whose name
// is the bundle name before 「 · 」 (export-bundle-spec.md 「문틀 벌 (W96)」).
it('reads which 문틀 벌 a door cell bundle belongs to', () => {
  const frame = { footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 8, width: 16, height: 8 }, exitFrame: true, exitSide: 'down', exitState: 'closed', exitSet: 'cave_door', exitLayer: 'floor' }
  const set = randomUUID()
  publish('prop', 1, { 'prop.json': data(frame), 'prop.png': image(16, 16) }, { name: '굴 문틀 · 아래 낮게 닫힘', doorSet: { assetId: set, side: 'down', state: 'closed', height: 'low' } })
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })).toMatchObject({
    state: 'ready', entries: [{ kind: 'prop', doorSet: { assetId: set, name: '굴 문틀' } }]
  })
  publish('prop', 1, { 'prop.json': data(frame), 'prop.png': image(16, 16) }, { doorSet: { side: 'down' } })
  const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })
  expect(view.state === 'ready' && view.entries[0].doorSet).toBeUndefined()
})

it.each(['top-down', 'quarter'] as const)('omits withdrawn locked door cells from %s automatic choice and retains them for direct choice', (view) => {
  const set = randomUUID()
  const quarter = view === 'quarter'
  const slots = ['up', 'down', 'side', 'side-right'].map(side => ({ side, height: quarter ? 'high' : undefined }))
  if (quarter) slots.push({ side: 'down', height: 'low' }, { side: 'side-right', height: 'low' })
  const target = slots.at(-1)!
  const folder = (id: string) => join(library, 'exports', id)
  function cellId(side: string, state: string, height?: string) {
    const hash = createHash('sha1').update(Buffer.from('652e61a6c5f44e86a1fbd171a5bf4350', 'hex'))
      .update(set + ':' + side + ':' + state + (height === 'low' ? ':low' : '')).digest()
    hash[6] = (hash[6] & 15) | 0x50
    hash[8] = (hash[8] & 63) | 0x80
    return hash.subarray(0, 16).toString('hex').replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5')
  }
  const targetId = (state: string) => cellId(target.side, state, target.height)
  const name = (state: string) => aixelAssetName(targetId(state))
  const publication = join(library, 'exports', '.door-sets', set + '.json')
  function send(version: number, hasLocked: boolean, declareCells = false, committed = declareCells) {
    const cells = slots.flatMap(({ side, height }) =>
      (hasLocked ? ['closed', 'open', 'locked'] : ['closed', 'open']).map(state => cellId(side, state, height)))
    for (const { side, height } of slots) {
      for (const state of ['closed', 'open', 'locked']) {
        assetId = cellId(side, state, height)
        bundle = folder(assetId)
        if (state === 'locked' && !hasLocked) {
          rmSync(bundle, { recursive: true, force: true })
          continue
        }
        const frame = { footprint: [1, 1], tileSize: 16, anchor: [8, quarter ? 28 : 16],
          collision: { x: 0, y: quarter ? 24 : 8, width: 16, height: 8 },
          exitFrame: true, exitSide: side, exitState: state, exitSet: 'door_test',
          ...(quarter ? { exitWallHeight: height } : { exitLayer: 'floor' }) }
        publish('prop', version, { 'prop.json': data(frame), 'prop.png': image(16, quarter ? 32 : 16) },
          { doorSet: { assetId: set, side, state, height, ...(declareCells && { cells }) } })
      }
    }
    if (committed) {
      mkdirSync(dirname(publication), { recursive: true })
      writeFileSync(publication, data({ version: 1, libraryId: character.libraryId, assetId: set, exportVersion: version, cells }))
    }
  }
  const install = (state: string) => importAixelBundle(folder(targetId(state)), game)
  function room() {
    return roomResources(game, { view, size: [4, 4], tileSize: 16, tilesets: [], props: [], description: '' },
      { terrains: [], tilesets: [], props: [], actors: [] }, [])
  }
  const pick = () => exitSideFrames(registeredExitFrameProps(room().props), 'door_test', target.side, target.height as 'low' | undefined)

  send(1, true)
  install('locked')
  install('open')
  install('closed')
  expect(pick()?.lockedFrame).toBe(name('locked'))
  send(2, true)
  install('closed')
  expect(pick()?.lockedFrame).toBe(name('locked'))

  send(3, false)
  // A partial publication cannot certify that the locked column was removed.
  const missing = folder(cellId(slots[0].side, 'open', slots[0].height))
  rmSync(missing, { recursive: true })
  install('open')
  expect(pick()?.lockedFrame).toBe(name('locked'))
  send(3, false)
  const closed = install('closed')
  expect.soft(pick()?.lockedFrame, 'a partial copy with all closed and open cells must not hide an installed lock').toBe(name('locked'))

  const marker = join(game, closed.dir, '.workbench-registration')
  const { aixelDoorSet: _priorEvidence, ...oldMarker } = read(marker)
  writeFileSync(marker, data(oldMarker))
  const localPicture = join(game, closed.dir, name('closed') + '.png')
  const localPixels = image(16, quarter ? 32 : 16, 111)
  writeFileSync(localPicture, localPixels)
  send(3, false, true, false)
  expect(install('closed').status).toBe('already-installed')
  expect.soft(read(marker).aixelDoorSet, 'a cell exposed before the set commits must not certify removal').toBeUndefined()
  expect.soft(pick()?.lockedFrame).toBe(name('locked'))
  send(3, false, true)
  expect(install('closed').status).toBe('already-installed')
  expect.soft(read(marker)).toMatchObject({ ...oldMarker, aixelDoorSet: { hasLocked: false } })
  expect(readFileSync(localPicture)).toEqual(localPixels)
  expect(pick()).toEqual({ frame: name('closed'), openFrame: name('open'), lockedFrame: name('closed') })
  const props = room().props
  expect(props[name('locked')].exitState).toBe('locked')
  const exit = { ...pick(), opens: 'key' as const }
  expect(exitPicturesNote(view, exit, props)).toContain('이 벌에 잠김 그림 없음 · 직접 고르기')
  expect(exitPicturesNote(view, { ...exit, lockedFrame: name('locked') }, props)).not.toContain('직접 고르기')

  send(4, true)
  rmSync(folder(cellId(slots[0].side, 'open', slots[0].height)), { recursive: true })
  install('closed')
  expect.soft(read(marker).aixelDoorSet).toMatchObject({ hasLocked: false, exportVersion: 3 })
  expect.soft(pick()?.lockedFrame, 'a newer partial copy without a confirmed list must preserve removal').toBe(name('closed'))
  send(4, true, true)
  expect(install('closed').status).toBe('already-installed')
  expect(pick()?.lockedFrame).toBe(name('locked'))
})

it.each([['after-publish', 'restored'], ['after-commit', 'complete']] as const)(
  'recovers the whole prop group when a layer-removing update stops at %s', (checkpoint, state) => {
    const first = layeredOutputs()
    publish('prop', 1, first)
    const result = importAixelBundle(bundle, game)
    const dir = join(game, result.dir)
    const { layers: _layers, ...staticProp } = layerProp
    publish('prop', 2, { 'prop.json': data(staticProp), 'prop.png': image(32, 16, 53) })
    expect(() => importAixelBundle(bundle, game, point => {
      if (point === checkpoint) throw new Error('interrupted')
    })).toThrow('interrupted')
    expect(recoverAixelImports(game)).toEqual([{ assetId, state }])
    expect(read(join(dir, 'prop.json')).layers).toBe(state === 'complete' ? undefined : 1)
    expect(existsSync(join(dir, 'layers/layers.json'))).toBe(state === 'restored')
    expect(existsSync(join(dir, 'layers/water.png'))).toBe(state === 'restored')
    if (state === 'restored') expect(readFileSync(join(dir, 'layers/water.png'))).toEqual(first['layers/water.png'])
  })

it('blocks malformed layered manifests, sheets and hashes before installation', () => {
  const first = layeredOutputs()
  for (const manifest of [
    { ...layerManifest, canvas: { width: 31, height: 16 } },
    { ...layerManifest, layers: [layerRow('rock', 0), layerRow('water', 0)] },
    { ...layerManifest, layers: [layerRow('rock', 0), layerRow('rock', 1)] },
    { ...layerManifest, layers: [{ ...layerRow('rock', 0), file: 'layers/../prop.png' }] },
    { ...layerManifest, layers: [{ ...layerRow('rock', 0), durations: [19] }] },
  ]) {
    publish('prop', 1, { ...first, 'layers/layers.json': data(manifest) })
    expect(planAixelImport(bundle, game).status).toBe('blocked')
  }
  publish('prop', 1, { ...first, 'layers/water.png': image(3, 2) })
  expect(planAixelImport(bundle, game).status).toBe('blocked')
  publish('prop', 1, { ...first, 'layers/layers.json': data({ ...layerManifest, layers: [layerRow('rock', 0),
    { ...layerRow('water', 1), frameCount: 3, columns: 2, durations: [20, 40, 60] }] }), 'layers/water.png': image(4, 4) })
  expect(planAixelImport(bundle, game).status).toBe('blocked')
  publish('prop', 1, { ...first, 'prop.json': data({ ...layerProp, exitFrame: {} }) })
  expect(planAixelImport(bundle, game).status).toBe('blocked')
  publish('prop', 1, first)
  writeFileSync(join(bundle, 'layers/water.png'), image(2, 2, 44))
  expect(planAixelImport(bundle, game).status).toBe('blocked')
})

it('labels an identical item update only while the game picture and item values still match', () => {
  const outputs = { 'item.json': data({ size: 16, grip: [2, 4] }), 'item.png': image(16, 16) }
  publish('item', 1, outputs)
  expect(apply().status).toBe('installed')
  const preview = () => planAixelImport(bundle, game).bundleSummary
  publish('item', 2, outputs)
  expect(preview().detail).toContain('2번째 묶음 · 그림과 아이템 정보 같음')
  publish('item', 2, { ...outputs, 'item.png': image(16, 16, 45) })
  expect(preview().itemPictureChanged).toBe(true)
  expect(preview().detail).not.toContain('같음')
  publish('item', 2, { ...outputs, 'asset.json': data({ version: 1, kind: 'item', palette: { ...palette, colors: ['#123456', '#000000'] } }) })
  expect(preview().detail).not.toContain('같음')
  publish('item', 2, { ...outputs, 'item.json': data({ size: 16, grip: [3, 4] }) })
  expect(preview().itemPictureChanged).toBeUndefined()
  expect(preview().detail).not.toContain('같음')
})

const poseSet = { version: 1, sheet: 'item.poses.png', poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) => [
  pose, { cell, angle: WEAPON_POSE_ANGLES[pose], grip: [1, 1], tip: [2, 2] }
])) }
const holder = { madeFor: { assetId: character.assetId, name: '자세의 캐릭터' } }

it('keeps the game hand after keep-game, imports a new grip and accepts a later explicit bundle choice', () => {
  const publishItem = (version: number, grip: [number, number], hold: { hand?: string; layer?: string }) => {
    publish('item', version, { 'item.json': data({ size: 16, grip, hold }), 'item.png': image(16, 16) })
  }
  publishItem(1, [2, 4], { hand: 'right' })
  const result = apply()
  if (result.status !== 'installed') throw new Error(JSON.stringify(result))
  const itemPath = join(game, result.dir, 'item.json')
  writeFileSync(itemPath, data({ ...read(itemPath), hold: { hand: 'left' } }))

  publishItem(2, [3, 4], { hand: 'right' })
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ id: 'file:item.json' }])
  expect(apply({ 'file:item.json': { kind: 'file', pick: 'keep-game' } })).toMatchObject({ status: 'updated', to: 2 })
  expect(read(itemPath)).toMatchObject({ grip: [2, 4], hold: { hand: 'left' } })

  publishItem(3, [5, 4], { hand: 'right' })
  expect(apply()).toMatchObject({ status: 'updated', to: 3 })
  expect(read(itemPath)).toMatchObject({ grip: [5, 4], hold: { hand: 'left' } })

  publishItem(4, [6, 4], { hand: 'right', layer: 'back' })
  expect(apply()).toMatchObject({ status: 'updated', to: 4 })
  expect(read(itemPath)).toMatchObject({ grip: [6, 4], hold: { hand: 'left', layer: 'back' } })

  publishItem(5, [7, 4], { layer: 'back' })
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ id: 'file:item.json' }])
  expect(apply({ 'file:item.json': { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated', to: 5 })
  expect(read(itemPath).hold).toEqual({ layer: 'back' })
  publishItem(6, [8, 4], { hand: 'right', layer: 'back' })
  expect(apply()).toMatchObject({ status: 'updated', to: 6 })
  expect(read(itemPath)).toMatchObject({ grip: [8, 4], hold: { hand: 'right', layer: 'back' } })
})

function installHolder() {
  const holderBundle = join(root, 'holder')
  cpSync(fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url)), holderBundle, { recursive: true })
  const dir = join(game, importAixelBundle(holderBundle, game).dir)
  const path = join(dir, 'asset.json')
  writeFileSync(path, data({ ...read(path), displayName: '자세의 기사' }))
  return dir
}

it('resolves item poses by same-library character ID and keeps game combat and the chosen holder on update', () => {
  const item = { size: 16, grip: [2, 4], poseSet }
  const outputs = { 'item.json': data(item), 'item.png': image(16, 16), 'item.poses.png': image(64, 16) }
  publish('item', 1, outputs, holder)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('자세의 캐릭터') })
  const holderDir = installHolder()
  const holderName = basename(holderDir)
  const installed = importAixelBundle(bundle, game)
  const dir = join(game, installed.dir)
  const name = basename(dir)
  const itemPath = join(dir, 'item.json')
  expect(read(itemPath)).toMatchObject({ poseSet: { madeFor: holderName, sheet: name + '.poses.png' } })
  expect(weaponItem(game, name)).not.toHaveProperty('hold')
  expect(readFileSync(join(dir, name + '.poses.png'))).toEqual(outputs['item.poses.png'])
  const combat = { damage: { add: 7, multiply: 2 }, skills: ['dash'] }
  writeFileSync(itemPath, data({ ...read(itemPath), combat, poseSet: { ...read(itemPath).poseSet, madeFor: 'game-holder' } }))
  const gameHolder = join(holderDir, '..', 'game-holder')
  mkdirSync(gameHolder)
  const gameHolderLayout = join(gameHolder, 'asset.json')
  writeFileSync(gameHolderLayout, data({ version: 1, displayName: '다른 기사' }))
  const hold = { hand: 'left', layer: 'back' }
  publish('item', 2, { ...outputs, 'item.json': data({ ...item, grip: [3, 4], hold }) }, holder)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'item-made-for', gameAsset: 'game-holder', bundleAsset: holderName,
    gameName: '다른 기사', bundleName: '자세의 기사' }])
  expect(plan.notes).toEqual([expect.stringContaining('「다른 기사」')])
  writeFileSync(gameHolderLayout, data({ version: 1, displayName: '자세의 기사' }))
  expect(applyAixelImport(game, { bundle, planHash: plan.planHash, answers: {} })).toMatchObject({ status: 'stale' })
  expect(planAixelImport(bundle, game).choices).toMatchObject([{
    gameName: '자세의 기사 (game-holder)', bundleName: `자세의 기사 (${holderName})`
  }])
  writeFileSync(gameHolderLayout, data({ version: 1, displayName: '다른 기사' }))
  expect(apply()).toMatchObject({ status: 'updated', to: 2, kept: expect.arrayContaining(['게임에서 고른 들 캐릭터 「다른 기사」']) })
  expect(read(itemPath)).toMatchObject({ combat, grip: [3, 4], hold, poseSet: { madeFor: 'game-holder' } })
  expect(weaponItem(game, name)).toMatchObject({ hold })

  publish('item', 3, outputs, { madeFor: { assetId: randomUUID(), name: '게임에 없는 캐릭터' } })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'update', notes: [expect.stringContaining('지금 게임 연결')] })
  expect(apply()).toMatchObject({ status: 'updated', to: 3 })
  expect(read(itemPath)).toMatchObject({ combat, poseSet: { madeFor: 'game-holder' } })

  publish('item', 4, { 'item.json': data({ size: 16, grip: null }), 'item.png': outputs['item.png'] })
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'item-poses', id: 'item-poses' }])
  expect(apply({ 'item-poses': { kind: 'item-poses', pick: 'keep' } })).toMatchObject({ status: 'updated', to: 4 })
  publish('item', 5, { 'item.json': data({ size: 16, grip: [0, 0] }), 'item.png': outputs['item.png'] })
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 5 })
  expect(read(itemPath)).toMatchObject({ combat, grip: [0, 0], poseSet: { madeFor: 'game-holder' } })

  publish('item', 6, outputs, holder)
  expect(apply({ 'item-made-for': { kind: 'item-made-for', pick: 'take-bundle' } })).toMatchObject({
    status: 'updated', received: expect.arrayContaining(['들 캐릭터 변경 → 「자세의 기사」'])
  })
  publish('item', 7, { 'item.json': data({ size: 16, grip: null }), 'item.png': outputs['item.png'] })
  expect(apply({ 'item-poses': { kind: 'item-poses', pick: 'delete' } })).toMatchObject({ status: 'updated', to: 7 })
  expect(existsSync(join(dir, name + '.poses.png'))).toBe(false)
  expect(read(itemPath)).not.toHaveProperty('poseSet')
}, 15000)

it('asks for the holder first and says why a migrated holder without its folder cannot come in', () => {
  publish('item', 1, { 'item.json': data({ size: 16, grip: [2, 4], poseSet }), 'item.png': image(16, 16), 'item.poses.png': image(64, 16) }, holder)
  const lock = join(game, 'art/make/old_holder')
  mkdirSync(lock, { recursive: true })
  const hash = sha256(Buffer.from('x'))
  writeFileSync(join(lock, 'aixel-managed.json'), data({ version: 1, managedBy: 'aixel', libraryId: character.libraryId,
    assetId: character.assetId, name: 'old_holder', registeredDir: 'assets/characters/old_holder', exportVersion: 1,
    migratedAt: '2026-12-01T00:00:00.000Z', motions: { 기준그림: character.motions.기준그림.motionId },
    gameFiles: { 'asset.json': hash, '기준그림.png': hash } }))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringMatching(
    /^자세를 만든 캐릭터 「자세의 캐릭터」를 먼저 가져와 주세요\. 「자세의 캐릭터」는 aixel migrate로 옮긴 캐릭터라 .*assets\/characters\/old_holder.*되돌려/) })
})

it('restores skipped item poses from the same edition while preserving game changes', () => {
  publish('item', 1, { 'item.json': data({ size: 16, grip: null }), 'item.png': image(16, 16) })
  const installed = importAixelBundle(bundle, game)
  const dir = join(game, installed.dir)
  const name = basename(dir)
  const iconPath = join(dir, name + '.png')
  const itemPath = join(dir, 'item.json')
  const posePath = join(dir, name + '.poses.png')
  const item = { size: 16, grip: [2, 4], poseSet }
  const poses = image(64, 16)
  const outputs = { 'item.json': data(item), 'item.png': image(16, 16, 45), 'item.poses.png': poses }
  publish('item', 2, outputs, holder)
  expect(apply()).toMatchObject({ status: 'updated', from: 1, to: 2 })
  expect(existsSync(posePath)).toBe(false)
  expect(read(itemPath)).not.toHaveProperty('poseSet')
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'same', notes: [expect.stringContaining('해당 캐릭터를 가져오면')] })
  publish('item', 2, { ...outputs, 'item.png': image(16, 16, 46) }, holder)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('같은 묶음에 다른 내용') })
  publish('item', 2, outputs, holder)

  const combat = { damage: { add: 7, multiply: 2 } }
  const gameIcon = image(16, 16, 60)
  const gamePalette = { ...palette, colors: ['#000000', '#ffffff'] }
  const layoutPath = join(dir, 'asset.json')
  writeFileSync(iconPath, gameIcon)
  writeFileSync(itemPath, data({ size: 16, grip: [3, 6], combat }))
  writeFileSync(layoutPath, data({ ...read(layoutPath), palette: gamePalette }))
  const holderName = basename(installHolder())

  writeFileSync(iconPath, image(20, 20))
  writeFileSync(itemPath, data({ size: 20, grip: [3, 6], combat }))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'update', choices: [{ kind: 'file', id: 'kind-art' }] })
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: ['kind-art'] })
  writeFileSync(iconPath, gameIcon)
  writeFileSync(itemPath, data({ size: 16, grip: [3, 6], combat }))

  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'update', choices: [], files: expect.arrayContaining([
    expect.objectContaining({ path: name + '.png', state: 'game-changed' }),
    expect.objectContaining({ path: name + '.poses.png', state: 'bundle-added' })
  ]) })
  expect(apply()).toMatchObject({ status: 'updated', from: 2, to: 2, received: expect.arrayContaining(['아이템 자세']) })
  expect(read(itemPath)).toMatchObject({ size: 16, grip: [3, 6], combat, poseSet: { madeFor: holderName } })
  expect(read(layoutPath).palette).toEqual(gamePalette)
  expect(readFileSync(iconPath)).toEqual(gameIcon)
  expect(readFileSync(posePath)).toEqual(poses)
  expect(planAixelImport(bundle, game).status).toBe('same')

  publish('item', 3, outputs, holder)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'update', choices: [] })
  expect(apply()).toMatchObject({ status: 'updated', from: 2, to: 3 })
  expect(read(itemPath).grip).toEqual([3, 6])

  publish('item', 4, { ...outputs, 'item.json': data({ ...item, grip: [4, 4] }), 'item.png': image(16, 16, 47) }, holder)
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: ['file:' + name + '.png', 'file:item.json'] })
  expect(read(itemPath).grip).toEqual([3, 6])
  expect(readFileSync(iconPath)).toEqual(gameIcon)
})

const sheet = (frameWidth: number, frameCount: number) => ({ file: 'sheet.png', frameWidth, frameHeight: 12, frameCount,
  durations: Array.from({ length: frameCount }, (_, index) => index * 20 + 100), loop: true, anchor: { x: 0, y: 0 } })
function publishEffect(version: number, frameWidth: number, frameCount: number) {
  publish('effect', version, { 'effect.json': data({ sheet: sheet(frameWidth, frameCount) }), 'sheet.png': image(frameWidth * frameCount, 12, version) })
}

it('keeps the exact cut times for preview before importing an effect', () => {
  publishEffect(1, 12, 3)
  expect(planAixelImport(bundle, game).bundleSummary.effectDurations).toEqual([100, 120, 140])
})

it.each([['after-publish', 'restored'], ['after-commit', 'complete']] as const)('recovers an interrupted effect at %s', (checkpoint, state) => {
  publishEffect(1, 12, 2)
  const id = aixelEffectName(assetId)
  expect(id).toMatch(/^aixel-[a-z0-9]{26}$/)
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === checkpoint) throw new Error('interrupted')
  })).toThrow('interrupted')
  expect(recoverAixelImports(game)).toEqual([{ assetId, state }])
  const dir = join(game, 'assets/effects', id)
  expect(existsSync(join(dir, 'effect.json'))).toBe(state === 'complete')
  expect(recoverAixelImports(game)).toEqual([])
  expect(existsSync(join(dir, 'baked/latest.json'))).toBe(state === 'complete')
  if (state === 'complete') {
    expect(readEffect(game, id)).toMatchObject({ aixelManaged: true, effect: { id, version: 2, layers: [{ follow: 'anchor' }] } })
    const { sourceHash } = read(join(dir, 'baked/latest.json'))
    expect(read(join(dir, 'baked', sourceHash, 'manifest.json')).layers).toMatchObject([{ loop: true }])
  }
})

it('requires consent to resize other effect layers and preserves their game settings when updating', () => {
  publishEffect(1, 12, 2)
  const { dir } = importAixelBundle(bundle, game)
  const effectPath = join(game, dir, 'effect.json')
  const effect = read(effectPath)
  const trail = { ...effect.layers[0], id: 'trail', sheet: { ...sheet(12, 2), durations: [70, 90], loop: false } }
  const alreadyDifferent = { ...trail, id: 'flash', sheet: sheet(6, 4) }
  const original = { ...effect, name: '게임에서 부르는 이름', description: '전투용', layers: [effect.layers[0], trail, alreadyDifferent] }
  writeFileSync(effectPath, data(original))
  publishEffect(2, 8, 3)
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'update', bundleSummary: { detail: '이펙트 8×12 · 3장 · 반복' },
    choices: [{ kind: 'effect-sheet', layers: ['레이어 2 · 게임 12×12 2컷 → aixel 묶음 8×12 3컷 · 컷 재생 시간 2개 바뀜'] }] })
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: ['effect-sheet'] })
  expect(read(effectPath)).toEqual(original)
  expect(apply({ 'effect-sheet': { kind: 'effect-sheet', pick: 'update' } })).toMatchObject({ status: 'updated', to: 2 })
  const next = { ...original, layers: [{ ...original.layers[0], sheet: sheet(8, 3) }, { ...trail, sheet: { ...sheet(8, 3), loop: false } }, alreadyDifferent] }
  expect(read(effectPath)).toEqual(next)
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })).toMatchObject({
    state: 'ready', entries: [{ kind: 'effect', installed: { dir, exportVersion: 2 }, thumbnail: { frameCount: 3 } }]
  })
  publishEffect(3, 8, 3)
  writeFileSync(effectPath, data({ ...next, version: 1 }))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: '옛 형식 이펙트라 바꿀 수 없습니다.' })
  writeFileSync(effectPath, data({ ...next, layers: [{ ...next.layers[0], id: 'different' }, next.layers[1]] }))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('가져올 시트 레이어') })
})

it.each(['keep-game', 'take-bundle'] as const)('uses one effect grid for the sheet and its frame metadata when choosing %s', pick => {
  publishEffect(1, 12, 2)
  const { dir } = importAixelBundle(bundle, game)
  const effectPath = join(game, dir, 'effect.json')
  const sheetPath = join(game, dir, 'sheet.png')
  const effect = read(effectPath)
  const trail = { ...effect.layers[0], id: 'trail' }
  const main = { ...effect.layers[0], sheet: { ...sheet(12, 2), anchor: { x: 1, y: 1 } } }
  writeFileSync(effectPath, data({ ...effect, layers: [main, trail] }))

  publishEffect(2, 8, 3) // Same total PNG dimensions, different frame grid.
  expect(planAixelImport(bundle, game).choices).toMatchObject([
    { kind: 'file', id: 'kind-art', path: 'sheet.png', related: ['effect.json'] },
    { kind: 'effect-sheet', id: 'effect-sheet', withBundleOnly: ['kind-art'] }
  ])
  const answers: AixelImportApply['answers'] = { 'kind-art': { kind: 'file', pick } }
  if (pick === 'take-bundle') {
    expect(apply(answers)).toMatchObject({ status: 'needs-choices', missing: ['effect-sheet'] })
    answers['effect-sheet'] = { kind: 'effect-sheet', pick: 'update' }
  }
  expect(apply(answers)).toMatchObject({ status: 'updated', to: 2 })
  expect(readFileSync(sheetPath)).toEqual(image(24, 12, pick === 'keep-game' ? 1 : 2))
  expect(read(effectPath).layers.map((layer: { sheet: unknown }) => layer.sheet))
    .toEqual(pick === 'keep-game' ? [main.sheet, trail.sheet] : [sheet(8, 3), sheet(8, 3)])
})

it.each(['prop', 'item', 'effect'] as const)('accepts an eligible %s without a production palette', kind => {
  const withoutPalette = data({ version: 1, kind })
  const outputs: Record<string, Buffer> = kind === 'prop' ? {
    'prop.json': data({ footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 0, width: 16, height: 16 } }),
    'prop.png': image(16, 16)
  } : kind === 'item' ? {
    'item.json': data({ size: 16, grip: null }),
    'item.png': image(16, 16)
  } : {
    'effect.json': data({ sheet: sheet(12, 1) }),
    'sheet.png': image(12, 12)
  }
  publish(kind, 1, { ...outputs, 'asset.json': data({ version: 1, kind, palette: null }) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('제작 팔레트') })
  publish(kind, 1, { ...outputs, 'asset.json': withoutPalette })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'first-install', bundleSummary: {
    colors: 0, detail: expect.stringContaining('자유 색')
  } })
  const result = importAixelBundle(bundle, game)
  if (kind === 'effect') return
  const layoutPath = join(game, result.dir, 'asset.json')
  expect(read(layoutPath)).not.toHaveProperty('palette')

  publish(kind, 2, outputs)
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  expect(read(layoutPath).palette).toEqual(palette)
  publish(kind, 3, { ...outputs, 'asset.json': withoutPalette })
  expect(apply()).toMatchObject({ status: 'updated', to: 3 })
  expect(read(layoutPath)).not.toHaveProperty('palette')

  const gamePalette = { ...palette, file: 'palette.gpl' }
  writeFileSync(layoutPath, data({ ...read(layoutPath), palette: gamePalette }))
  publish(kind, 4, { ...outputs, 'asset.json': withoutPalette })
  expect(apply()).toMatchObject({ status: 'updated', to: 4 })
  expect(read(layoutPath).palette).toEqual(gamePalette)
})

it.each([8, 16, 48, 64])('W154 E6: installs and updates a %ipx item with every pixel kept', (size) => {
  for (const version of [1, 2]) {
    const icon = image(size, size, 32 * version)
    publish('item', version, { 'item.json': data({ size, grip: [size - 1, size - 1] }), 'item.png': icon })
    const result = version === 1 ? importAixelBundle(bundle, game) : apply()
    if (!('dir' in result)) throw new Error(result.why)
    const { dir } = result
    expect(read(join(game, dir, 'item.json'))).toMatchObject({ size, grip: [size - 1, size - 1] })
    const placed = PNG.sync.read(readFileSync(join(game, dir, `${basename(dir)}.png`)))
    expect([placed.width, placed.height]).toEqual([size, size])
    expect(placed.data).toEqual(PNG.sync.read(icon).data)
  }
})

it('requires a palette for a held item and an effect with multiple frames', () => {
  publish('item', 1, { 'item.json': data({ size: 16, grip: [2, 4] }), 'item.png': image(16, 16),
    'asset.json': data({ version: 1, kind: 'item' }) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('제작 팔레트가 필요합니다') })
  publish('effect', 1, { 'effect.json': data({ sheet: sheet(12, 2) }), 'sheet.png': image(24, 12),
    'asset.json': data({ version: 1, kind: 'effect' }) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('제작 팔레트가 필요합니다') })
})

it('installs a multi-cut 2D drawing without a palette, with its cuts, times and anchor', () => {
  const cuts = { ...sheet(512, 5), frameHeight: 512, durations: [90, 60, 120, 90, 200], loop: false, anchor: { x: 256, y: 400 }, display: 'smooth' }
  publish('effect', 1, { 'asset.json': data({ version: 1, kind: 'effect' }), 'effect.json': data({ sheet: cuts }), 'sheet.png': image(512 * 5, 512) })
  const { dir } = importAixelBundle(bundle, game)
  expect(read(join(game, dir, 'effect.json')).layers[0].sheet).toEqual(cuts)
  publish('effect', 2, { 'asset.json': data({ version: 1, kind: 'effect' }), 'effect.json': data({ sheet: { ...cuts, frameCount: 4, durations: [90, 90, 90, 90] } }), 'sheet.png': image(512 * 5, 512) })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('프레임 크기와 수') })
})

it('installs and updates the bundle display without changing the other effect layers', () => {
  const publishDisplay = (version: number, display: string) => publish('effect', version, {
    'asset.json': data({ version: 1, kind: 'effect' }),
    'effect.json': data({ sheet: { ...sheet(12, 1), display } }), 'sheet.png': image(12, 12)
  })
  publishDisplay(1, 'smooth')
  const { dir } = importAixelBundle(bundle, game)
  const path = join(game, dir, 'effect.json')
  const effect = read(path)
  expect(effect.layers[0].sheet.display).toBe('smooth')
  const trail = { ...effect.layers[0], id: 'trail' }
  writeFileSync(path, data({ ...effect, layers: [effect.layers[0], trail] }))

  publishDisplay(2, 'invalid')
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('display') })
  publishDisplay(2, 'pixel')
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  expect(read(path).layers[0].sheet).toEqual(sheet(12, 1))
  expect(read(path).layers[1]).toEqual(trail)
})

it.each([['after-publish', 'restored'], ['after-commit', 'complete']] as const)('recovers an interrupted item at %s', (checkpoint, state) => {
  publish('item', 1, { 'item.json': data({ size: 16, grip: null }), 'item.png': image(16, 16) })
  expect(() => importAixelBundle(bundle, game, point => {
    if (point === checkpoint) throw new Error('interrupted')
  })).toThrow('interrupted')
  expect(recoverAixelImports(game)).toEqual([{ assetId, state }])
  const name = aixelAssetName(assetId)
  const dir = join(game, 'assets/characters', name)
  for (const file of ['asset.json', 'item.json', name + '.png']) {
    expect(existsSync(join(dir, file))).toBe(state === 'complete')
  }
  expect(planAixelImport(bundle, game).status).toBe(state === 'complete' ? 'same' : 'first-install')
})

it('bakes the members of a shared skill picture bundle without suggesting their production profile for the game', () => {
  const cast = randomUUID()
  const travel = randomUUID()
  const layers = [
    { ...newEffectLayer('body', TEMPLATES.orb), follow: 'anchor', order: -1 },
    { ...newEffectLayer('tail', TEMPLATES.streak), delayMs: 32 },
    { ...newEffectLayer('hidden', TEMPLATES.ring), hidden: true }
  ]
  const effect = { version: 2, id: 'fireball', name: '불덩이', description: '', seed: 812, layers }
  const outputs: Record<string, Buffer> = {
    'asset.json': data({ version: 1, kind: 'effect-set' }),
    'set.json': data({ version: 1, phases: { cast, travel, hit: cast, end: null } })
  }
  const members: [string, Record<string, Buffer>][] = [
    [cast, { 'effect.json': data({ sheet: sheet(12, 1) }), 'sheet.png': image(12, 12) }],
    [travel, { 'effect.json': data({ ...effect, layers: [...layers, effectSheetLayer('glow')] }), 'layers/glow.png': image(4, 2) }]
  ]
  const hashes = (files: Record<string, Buffer>) => Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)]))
  for (const [id, files] of members) {
    files['asset.json'] = data({ version: 1, kind: 'effect', ...(id === travel && { palette }) })
    const child = 'effects/' + id + '/'
    outputs[child + 'export.json'] = data({
      version: 2, libraryId: character.libraryId, assetId: id, exportVersion: 1, kind: 'effect', name: id,
      profile: { gameId: 'other-game', version: 1 }, motions: {}, rig, files: hashes(files)
    })
    for (const [name, bytes] of Object.entries(files)) outputs[child + name] = bytes
  }
  for (const [name, bytes] of Object.entries(outputs)) {
    const path = join(bundle, name)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, bytes)
  }
  writeFileSync(join(bundle, 'export.json'), data({
    version: 2, libraryId: character.libraryId, assetId, exportVersion: 1, kind: 'effect-set', name: '불덩이 묶음',
    profile: null, motions: {}, rig, files: hashes(outputs)
  }))
  const memberPath = 'effects/' + travel + '/effect.json'
  writeFileSync(join(bundle, memberPath), data({ ...effect, seed: 10 }))
  expect(planAixelImport(bundle, game).status).toBe('blocked')
  writeFileSync(join(bundle, memberPath), outputs[memberPath])

  expect(apply()).toMatchObject({ status: 'installed' })
  const castId = aixelEffectName(cast)
  const travelId = aixelEffectName(travel)
  expect(listPlayAssets(game)).toMatchObject({ effectSets: [
    { phases: { cast: castId, travel: travelId, hit: castId, end: null } }
  ] })
  const dir = join(game, 'assets/effects', travelId)
  expect(read(join(dir, '.workbench-registration')).profile).toEqual({ gameId: 'other-game', version: 1 })
  expect(installedAixelProfileCandidate(game)).toBeUndefined()
  expect(read(join(dir, 'effect.json'))).toEqual({ ...effect, id: travelId, layers: [...layers, effectSheetLayer('glow')] })
  const pointer = read(join(dir, 'baked/latest.json'))
  expect(pointer).toMatchObject({ nativeValues: true, layerFileHashes: { 'layers/glow.png': sha256(image(4, 2)) } })
  expect(read(join(dir, 'baked', pointer.sourceHash, 'manifest.json')).layers).toMatchObject([
    { id: 'body', loop: true }, { id: 'tail', loop: true }, { id: 'glow', loop: true }
  ])
  expect(existsSync(join(game, 'assets/effects', castId, 'baked/latest.json'))).toBe(true)
  const plan = planAixelImport(bundle, game)
  expect(plan.status).toBe('same')
  const setPath = plan.installed!.dir + '/set.json'
  const edited = { ...read(join(game, setPath)), name: '게임에서 고친 스킬 이름' }
  writeFileSync(join(game, setPath), data(edited))
  expect(applyAixelImport(game, { bundle, planHash: plan.planHash, comparison: plan.comparison, answers: {} }))
    .toMatchObject({ status: 'stale', gameChanged: true, why: expect.stringContaining(setPath + ' 변경') })
  expect(read(join(game, setPath))).toEqual(edited)
})

const effectSheetLayer = (id: string, shade = false) => ({
  ...newEffectLayer(id, { style: 'sheet', sheet: { file: `layers/${id}.png` as const, frameWidth: 2, frameHeight: 2,
    frameCount: 2, durations: [40, 60], loop: !shade, anchor: { x: -4, y: 7 } } }),
  lasts: shade ? 'once' as const : { ms: 270 }, ...(shade && { blend: 'add' as const })
})
const layerEffect = { version: 2, id: 'circle', name: '원 문양', layers: [effectSheetLayer('rune'), effectSheetLayer('glow', true)] }
const layerEffectFiles = { 'effect.json': data(layerEffect), 'layers/rune.png': image(4, 2), 'layers/glow.png': image(4, 2, 99) }
const valueEffectFiles = { 'effect.json': data({ ...layerEffect, layers: [newEffectLayer('ring', TEMPLATES.ring)] }) }

it('installs each sheet, bakes one cycle at its own anchor and invalidates when just a PNG changes', () => {
  publish('effect', 1, layerEffectFiles)
  expect(apply()).toMatchObject({ status: 'installed', received: ['effect.json', 'layers/rune.png', 'layers/glow.png'] })
  const id = aixelEffectName(assetId)
  const dir = join(game, 'assets/effects', id)
  const first = read(join(dir, 'baked/latest.json'))
  expect(first).toMatchObject({ nativeValues: true, layerFileHashes: {
    'layers/rune.png': sha256(layerEffectFiles['layers/rune.png']), 'layers/glow.png': sha256(layerEffectFiles['layers/glow.png'])
  } })
  const manifest = read(join(dir, 'baked', first.sourceHash, 'manifest.json'))
  const firstBake = join(dir, 'baked', first.sourceHash)
  const originalBake = new Map(readdirSync(firstBake).sort().map(file => [file, readFileSync(join(firstBake, file))]))
  expect(manifest.layers).toMatchObject([
    { id: 'rune', frameCount: 2, cellWidth: 2, cellHeight: 2, anchor: { x: -4, y: 7 }, durations: [40, 60], lasts: { ms: 270 }, loop: true },
    { id: 'glow', lasts: 'once', blend: 'add', loop: false }
  ])
  expect(PNG.sync.read(readFileSync(join(dir, manifest.layers[1].png))).data[0]).toBe(99)
  const entry = listPlayAssets(game).effects[0]
  expect(entry).toMatchObject({ id, baked: true, layerImages: {
    'layers/rune.png': expect.stringMatching(/^data:image\/png/), 'layers/glow.png': expect.stringMatching(/^data:image\/png/)
  } })
  expect(materialLife(layerEffect.layers[0], 10)).toBe(300)
  expect(materialLife({ ...layerEffect.layers[0], lasts: 'cast' }, 101)).toBe(200)
  expect(materialLife(layerEffect.layers[1], 901)).toBe(100)

  publish('effect', 2, { ...layerEffectFiles, 'layers/glow.png': image(4, 2, 111) })
  expect(apply()).toMatchObject({ status: 'updated' })
  const second = read(join(dir, 'baked/latest.json'))
  expect(second.sourceHash).not.toBe(first.sourceHash)
  expect(readdirSync(firstBake).sort()).toEqual([...originalBake.keys()])
  for (const [file, bytes] of originalBake) expect(readFileSync(join(firstBake, file)).equals(bytes), file).toBe(true)
  const nextManifest = read(join(dir, 'baked', second.sourceHash, 'manifest.json'))
  expect(PNG.sync.read(readFileSync(join(dir, nextManifest.layers[1].png))).data[0]).toBe(111)
  const updated = listPlayAssets(game).effects[0]
  expect(updated.layerImageHashes).toEqual({ ...entry.layerImageHashes, 'layers/glow.png': sha256(image(4, 2, 111)) })
  expect(updated.layerImageHashes?.['layers/glow.png']).not.toBe(entry.layerImageHashes?.['layers/glow.png'])
  writeFileSync(join(dir, 'layers/glow.png'), image(4, 2, 123))
  expect(listPlayAssets(game).effects[0].baked).toBe(false)
})

it('bakes the Aixel scaled ring at the same anchor-relative pixels as its preview and repeating sheet', () => {
  const ring = {
    ...newEffectLayer('pulse-ring', {
      style: 'ring', params: { color: '#ffffff', lifeMs: 160, startRadius: 1, endRadius: 2, thickness: 1, squash: 100 }
    }),
    order: 1, scale: 1.5, offsetX: 5, offsetY: -5, curves: { opacity: [{ t: 0, value: 1 }, { t: 0.5, value: 1 }, { t: 1, value: 1 }] }
  }
  publish('effect', 1, { 'effect.json': data({ ...layerEffect, layers: [ring] }) })
  const result = apply()
  expect(result.status, 'why' in result ? result.why : undefined).toBe('installed')
  const dir = join(game, 'assets/effects', aixelEffectName(assetId))
  const { sourceHash } = read(join(dir, 'baked/latest.json'))
  const baked = read(join(dir, 'baked', sourceHash, 'manifest.json')).layers[0]
  const png = PNG.sync.read(readFileSync(join(dir, baked.png)))
  const pixels = []
  for (let y = 0; y < baked.cellHeight; y++) {
    for (let x = 0; x < baked.cellWidth; x++) {
      const at = (y * png.width + x) * 4
      if (!png.data[at + 3]) continue
      pixels.push([`${x - baked.anchor.x + ring.offsetX},${y - baked.anchor.y + ring.offsetY}`, [...png.data.subarray(at, at + 4)]])
    }
  }
  const expected = ['4,-4', '4,-5', '4,-6', '5,-3', '5,-6', '6,-4', '6,-6', '7,-5'].map(xy => [xy, [255, 255, 255, 255]])
  expect(pixels.sort()).toEqual(expected)
})

it.each(['prop', 'item', 'effect'] as const)('finds a hand-edited %s picture without the install journal', kind => {
  const outputs = (shade: number): Record<string, Buffer> => kind === 'effect'
    ? { ...layerEffectFiles, 'layers/rune.png': image(4, 2, shade) }
    : kind === 'prop' ? layeredOutputs(shade)
    : { 'item.json': data({ size: 16, grip: [8, 14] }), 'item.png': image(16, 16, shade) }
  publish(kind, 1, outputs(32))
  const { dir } = apply() as { dir: string }
  const picture = join(game, dir, kind === 'effect' ? 'layers/rune.png' : kind === 'prop' ? 'layers/rock.png' : basename(dir) + '.png')
  const { width, height } = PNG.sync.read(readFileSync(picture))
  const edited = image(width, height, 88)
  writeFileSync(picture, edited)
  publish(kind, 2, outputs(77))
  const compared = () => ({ ...planAixelImport(bundle, game), planHash: null, comparison: null })
  const withJournal = compared()
  expect(withJournal.choices).not.toEqual([])
  rmSync(join(game, '.workbench/registration'), { recursive: true })
  expect(compared()).toEqual(withJournal)
  // Layered props and effects default to the game's group; a single picture has to be chosen.
  if (kind === 'item') expect(() => importAixelBundle(bundle, game)).toThrow('가져오기 화면에서')
  else importAixelBundle(bundle, game)
  expect(readFileSync(picture)).toEqual(edited)
})

it('stops without the journal when the marker and record disagree about an effect definition', () => {
  publish('effect', 1, layerEffectFiles)
  const { dir } = apply() as { dir: string }
  rmSync(join(game, '.workbench/registration'), { recursive: true })
  const edited = data({ ...read(join(game, dir, 'effect.json')), name: '게임에서 수정' })
  writeFileSync(join(game, dir, 'effect.json'), edited)
  const marker = join(game, dir, '.workbench-registration')
  const raw = read(marker)
  writeFileSync(marker, data({ ...raw, files: { ...raw.files, 'effect.json': sha256(edited) } }))
  publish('effect', 2, { ...layerEffectFiles, 'layers/rune.png': image(4, 2, 77) })
  expect(() => importAixelBundle(bundle, game)).toThrow('지난 설치 일지를 찾지 못해')
})

it('imports a picture layer at its authored game scale with the original source and placement', () => {
  const rune = { ...layerEffect.layers[0], scale: 1.5, offsetX: 3, offsetY: -2 }
  publish('effect', 1, { 'layers/rune.png': layerEffectFiles['layers/rune.png'], 'effect.json': data({ ...layerEffect, layers: [rune] }) })
  expect(apply()).toMatchObject({ status: 'installed' })
  const dir = join(game, 'assets/effects', aixelEffectName(assetId))
  expect(read(join(dir, 'effect.json')).layers).toEqual([rune])
  expect(readFileSync(join(dir, 'layers/rune.png'))).toEqual(layerEffectFiles['layers/rune.png'])
  const { sourceHash } = read(join(dir, 'baked/latest.json'))
  const manifest = read(join(dir, 'baked', sourceHash, 'manifest.json'))
  expect(manifest.layers).toMatchObject([
    { id: 'rune', frameCount: 2, cellWidth: 3, cellHeight: 3, anchor: { x: -6, y: 10 }, durations: [40, 60], loop: true }
  ])
})

it('keeps the edited definition and sheets together by default and backs them up on replacement', () => {
  publish('effect', 1, valueEffectFiles)
  expect(apply().status).toBe('installed')
  publish('effect', 2, layerEffectFiles)
  expect(apply().status).toBe('updated')
  const id = aixelEffectName(assetId)
  const dir = join(game, 'assets/effects', id)
  const effectPath = join(dir, 'effect.json')
  const runePath = join(dir, 'layers/rune.png')
  const edited = data({ ...layerEffect, id, name: '게임에서 수정' })
  const editedPng = image(4, 2, 88)
  writeFileSync(runePath, editedPng)
  writeFileSync(join(dir, 'layers/game-notes.png'), image(2, 2))
  const next = { ...layerEffectFiles, 'layers/rune.png': image(4, 2, 77) }
  publish('effect', 3, next)
  const choice = 'file:effect.json'
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ id: choice, effectLayers: true,
    related: ['effect.json', 'layers/glow.png', 'layers/rune.png'] }])
  writeFileSync(effectPath, edited)
  expect(apply()).toMatchObject({ status: 'updated', received: [] })
  expect(readFileSync(effectPath)).toEqual(edited)
  expect(readFileSync(runePath)).toEqual(editedPng)
  publish('effect', 4, next)
  expect(apply({ [choice]: { kind: 'file', pick: 'take-bundle' } }).status).toBe('updated')
  expect(read(effectPath).name).toBe(layerEffect.name)
  expect(readFileSync(runePath)).toEqual(next['layers/rune.png'])
  const { registrationId, transactionId, files } = read(join(game, registrationRecordPath(aixelMaker(assetId))))
  expect(Object.keys(files).sort()).toEqual(['effect.json', 'layers/glow.png', 'layers/rune.png'])
  const originals = join(game, registrationWorkPath(registrationId, transactionId), 'originals')
  const backups = readdirSync(originals, { withFileTypes: true }).filter(file => file.isFile())
    .map(file => readFileSync(join(originals, file.name)))
  expect(backups.some(bytes => bytes.equals(edited))).toBe(true)
  expect(backups.some(bytes => bytes.equals(editedPng))).toBe(true)

  publish('effect', 5, valueEffectFiles)
  expect(apply().status).toBe('updated')
  expect(readdirSync(join(dir, 'layers'))).toEqual(['game-notes.png'])
  expect(read(join(game, registrationRecordPath(aixelMaker(assetId)))).files).toEqual({})
})

it.each([['after-publish', 'restored'], ['after-commit', 'complete']] as const)(
  'recovers a layers to values update interrupted at %s', (checkpoint, state) => {
    publish('effect', 1, layerEffectFiles)
    expect(apply().status).toBe('installed')
    publish('effect', 2, valueEffectFiles)
    expect(() => importAixelBundle(bundle, game, point => {
      if (point === checkpoint) throw new Error('interrupted')
    })).toThrow('interrupted')
    expect(recoverAixelImports(game)).toEqual([{ assetId, state }])
    const id = aixelEffectName(assetId)
    const dir = join(game, 'assets/effects', id)
    expect(existsSync(join(dir, 'layers/rune.png'))).toBe(state === 'restored')
    expect(readEffect(game, id).problem).toBeNull()
  }
)

it('blocks a wrong-sized, wrong-path or palette-free layered sheet', () => {
  const first = layerEffect.layers[0]
  for (const outputs of [
    { ...layerEffectFiles, 'layers/rune.png': image(5, 2) },
    { ...layerEffectFiles, 'asset.json': data({ version: 1, kind: 'effect' }) },
    { ...layerEffectFiles, 'effect.json': data({ ...layerEffect, layers: [
      { ...first, style: 'sheet', sheet: { ...('sheet' in first ? first.sheet : {}), file: 'layers/../rune.png' } }
    ] }) }
  ]) {
    publish('effect', 1, outputs)
    expect(planAixelImport(bundle, game).status).toBe('blocked')
  }
})

it('W154: a prop sent to two games is listed, installed and updated in each by its own bundle', () => {
  const prop = { footprint: [2, 1], tileSize: 16, anchor: [16, 16], collision: { x: 0, y: 8, width: 32, height: 8 } }
  const picture = image(32, 16)
  const made = bundle
  const toB = join(library, 'exports-by-game', 'b', assetId)
  const profile = { gameId: 'a', version: 1 }
  const games = { a: game, b: join(root, 'game-b') }
  mkdirSync(games.b)
  writeFileSync(join(games.b, 'project.godot'), '')
  const send = (to: 'a' | 'b', version: number, anchor: number) => {
    bundle = to === 'a' ? made : toB
    publish('prop', version, { 'prop.json': data({ ...prop, anchor: [anchor, 16] }), 'prop.png': picture },
      { profile, ...(to === 'b' && { targetProfile: { gameId: 'b', version: 3 } }) })
  }
  const row = (id: 'a' | 'b') => {
    const view = readLibraryView({ path: games[id], aixelLibrary: library }, { gameId: id })
    if (view.state !== 'ready') throw new Error(view.state)
    expect(view.otherProfiles).toEqual([])
    expect(view.entries).toHaveLength(1)
    return view.entries[0]
  }
  const install = (id: 'a' | 'b') => {
    const path = row(id).bundle
    const receiver = { id, aixelLibrary: library }
    const { planHash } = planAixelImport(path, games[id], receiver)
    return applyAixelImport(games[id], { bundle: path, planHash, answers: {} }, undefined, receiver)
  }
  send('a', 1, 16)
  send('b', 2, 16)
  expect(row('a')).toMatchObject({ status: 'new', source: { exportVersion: 1 } })
  expect(row('b')).toMatchObject({ status: 'new', source: { exportVersion: 2 }, profile: { gameId: 'b', version: 3 } })
  const [first, second] = [install('a'), install('b')]
  expect(first).toMatchObject({ status: 'installed', to: 1 })
  expect(second).toMatchObject({ status: 'installed', to: 2 })
  if (second.status !== 'installed') throw new Error('not installed')
  expect(read(join(games.b, second.dir, '.workbench-registration'))).toMatchObject({ profile, targetProfile: { gameId: 'b', version: 3 } })
  expect(installedAixelProfileCandidate(games.b)).toBe('b')

  send('a', 3, 18)
  expect(row('a')).toMatchObject({ status: 'newer', source: { exportVersion: 3 } })
  expect(row('b')).toMatchObject({ status: 'same', source: { exportVersion: 2 } })
  send('b', 4, 20)
  expect(install('b')).toMatchObject({ status: 'updated', from: 2, to: 4, dir: second.dir })
  expect(install('a')).toMatchObject({ status: 'updated', from: 1, to: 3 })
  expect(read(join(games.b, second.dir, 'prop.json')).anchor).toEqual([20, 16])

  expect(planAixelImport(toB, games.a, { id: 'a', aixelLibrary: library })).toMatchObject({ status: 'blocked', why: '다른 게임에 보낸 묶음입니다.' })
})
