import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readLibraryView } from '../../src/main/aixel/library'
import { aixelEffectName } from '../../src/main/assets/aixelIdentity'
import { applyAixelImport, importAixelBundle, planAixelImport, recoverAixelImports } from '../../src/main/assets/aixelImport'
import { assetOverview } from '../../src/main/assets/overview'
import { readEffect } from '../../src/main/assets/playAssets'
import { getCharacter } from '../../src/main/assets/scan'
import { sha256 } from '../../src/main/infra/jsonStore'
import type { AixelImportApply } from '../../src/shared/aixelImport'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import character from '../fixtures/aixel-bundle/export.json'

let root: string
let game: string
let library: string
let assetId: string
let bundle: string
const data = (value: unknown) => Buffer.from(JSON.stringify(value))
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const palette = { file: null, colors: ['#123456', '#abcdef'] }
const rig = { body: null, weaponPart: false, hasPartRig: false }
const image = (width: number, height: number, shade = 32) => {
  const png = new PNG({ width, height })
  png.data.fill(shade)
  for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255
  return PNG.sync.write(png)
}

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
  for (const [path, bytes] of Object.entries(files)) writeFileSync(join(bundle, path), bytes)
  writeFileSync(join(bundle, 'export.json'), data({
    version: 2, libraryId: character.libraryId, assetId, exportVersion: version, kind, name: '작은 그림', profile: null,
    motions: {}, rig, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)])), ...extra
  }))
}

function apply(answers: AixelImportApply['answers'] = {}) {
  const plan = planAixelImport(bundle, game)
  return applyAixelImport(game, { bundle, planHash: plan.planHash, answers })
}

it('installs a prop in the sprite directory and offers a choice for a prop file edited on both sides', () => {
  const prop = { footprint: [2, 1], tileSize: 16, anchor: [16, 16], collision: { x: 0, y: 8, width: 32, height: 8 },
    light: { color: '#ffcc88', radius: 12, at: [16, 4] } }
  const picture = image(32, 16)
  publish('prop', 1, { 'prop.json': data(prop), 'prop.png': picture })
  let plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'first-install', suggested: null, bundleSummary: { detail: '소품 2×1칸 · 빛 냄' } })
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
  publish('prop', 3, { 'prop.json': data(prop), 'prop.png': picture, 'extra.png': picture })
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked' })
})

it('resolves item poses by same-library character ID and keeps game combat and the chosen holder on update', () => {
  const poseSet = { version: 1, sheet: 'item.poses.png', poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) => [
    pose, { cell, angle: WEAPON_POSE_ANGLES[pose], grip: [1, 1], tip: [2, 2] }
  ])) }
  const item = { size: 16, grip: [2, 4], poseSet }
  const holder = { madeFor: { assetId: character.assetId, name: '자세의 캐릭터' } }
  const outputs = { 'item.json': data(item), 'item.png': image(16, 16), 'item.poses.png': image(64, 16) }
  publish('item', 1, outputs, holder)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('자세의 캐릭터') })
  const holderBundle = join(root, 'holder')
  cpSync(fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url)), holderBundle, { recursive: true })
  const holderName = basename(importAixelBundle(holderBundle, game).dir)
  const installed = importAixelBundle(bundle, game)
  const dir = join(game, installed.dir)
  const name = basename(dir)
  const itemPath = join(dir, 'item.json')
  expect(read(itemPath)).toMatchObject({ poseSet: { madeFor: holderName, sheet: name + '.poses.png' } })
  expect(readFileSync(join(dir, name + '.poses.png'))).toEqual(outputs['item.poses.png'])
  const combat = { damage: { add: 7, multiply: 2 }, skills: ['dash'] }
  writeFileSync(itemPath, data({ ...read(itemPath), combat, poseSet: { ...read(itemPath).poseSet, madeFor: 'game-holder' } }))
  publish('item', 2, { ...outputs, 'item.json': data({ ...item, grip: [3, 4] }) }, holder)
  expect(planAixelImport(bundle, game).choices).toMatchObject([{ kind: 'item-made-for', gameAsset: 'game-holder', bundleAsset: holderName }])
  expect(apply()).toMatchObject({ status: 'updated', to: 2 })
  expect(read(itemPath)).toMatchObject({ combat, grip: [3, 4], poseSet: { madeFor: 'game-holder' } })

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
}, 15000)

const sheet = (frameWidth: number, frameCount: number) => ({ file: 'sheet.png', frameWidth, frameHeight: 12, frameCount,
  durations: Array.from({ length: frameCount }, (_, index) => index * 20 + 100), loop: true, anchor: { x: 0, y: 0 } })
function publishEffect(version: number, frameWidth: number, frameCount: number) {
  publish('effect', version, { 'effect.json': data({ sheet: sheet(frameWidth, frameCount) }), 'sheet.png': image(frameWidth * frameCount, 12, version) })
}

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
  if (state === 'complete') expect(readEffect(game, id)).toMatchObject({ aixelManaged: true, effect: { id, version: 2 } })
})

it('requires consent to resize other effect layers and preserves their game settings when updating', () => {
  publishEffect(1, 12, 2)
  const { dir } = importAixelBundle(bundle, game)
  const effectPath = join(game, dir, 'effect.json')
  const effect = read(effectPath)
  const trail = { ...effect.layers[0], id: 'trail', sheet: { ...sheet(12, 2), loop: false } }
  const original = { ...effect, name: '게임에서 부르는 이름', description: '전투용', layers: [effect.layers[0], trail] }
  writeFileSync(effectPath, data(original))
  publishEffect(2, 8, 3)
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'update', bundleSummary: { detail: '이펙트 8×12 · 3장 · 반복' },
    choices: [{ kind: 'effect-sheet', layers: ['층 trail: 12×12 2장 → 새 시트 8×12 3장'] }] })
  expect(apply()).toMatchObject({ status: 'needs-choices', missing: ['effect-sheet'] })
  expect(read(effectPath)).toEqual(original)
  expect(apply({ 'effect-sheet': { kind: 'effect-sheet', pick: 'update' } })).toMatchObject({ status: 'updated', to: 2 })
  const next = { ...original, layers: [{ ...original.layers[0], sheet: sheet(8, 3) }, { ...trail, sheet: { ...sheet(8, 3), loop: false } }] }
  expect(read(effectPath)).toEqual(next)
  expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game' })).toMatchObject({
    state: 'ready', entries: [{ kind: 'effect', installed: { dir, exportVersion: 2 }, thumbnail: { frameCount: 3 } }]
  })
  publishEffect(3, 8, 3)
  writeFileSync(effectPath, data({ ...next, version: 1 }))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: '옛 형식 이펙트라 바꿀 수 없습니다.' })
  writeFileSync(effectPath, data({ ...next, layers: [{ ...next.layers[0], id: 'different' }, next.layers[1]] }))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('바꿀 시트 층') })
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
