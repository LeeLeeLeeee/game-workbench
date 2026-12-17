import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { aixelMaker } from '../../src/main/assets/aixelIdentity'
import { applyAixelImport, importAixelBundle, planAixelImport } from '../../src/main/assets/aixelImport'
import { registrationRecordPath, registrationWorkPath } from '../../src/main/assets/registrationState'
import { captureRoomMaterialRevisions } from '../../src/main/maker/roomMaterialRevisions'
import { roomMaterialChoices, roomResources } from '../../src/main/maker/roomResources'
import type { AixelImportApply } from '../../src/shared/aixelImport'
import type { MapSettings, MapV2 } from '../../src/shared/maker/map'
import { motionStrip, motionTilesetFiles, publishTileBundle, TILE_ASSETS, TILE_LIBRARY, TILE_MATERIALS, tileImage, tileJson, tilesetFiles } from '../fixtures/aixel-tiles'

vi.setConfig({ testTimeout: 30_000 })

let root: string
let game: string
let library: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-tile-motion-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(library)
  writeFileSync(join(game, 'project.godot'), '')
  writeFileSync(join(game, '.workbench', 'settings.json'), tileJson({ characterDir: 'assets/characters', palette: null }))
  writeFileSync(join(library, 'library.json'), tileJson({ schemaVersion: 1, libraryId: TILE_LIBRARY, name: '지도 그림' }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const read = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, 'utf8'))
const publish = (version: number, files: Record<string, Buffer>) => publishTileBundle(library, 'tileset', version, files)
function apply(bundle: string, answers: AixelImportApply['answers'] = {}) {
  return applyAixelImport(game, { bundle, planHash: planAixelImport(bundle, game).planHash, answers })
}
const motionPaths = (dir: string) => existsSync(join(dir, 'motion')) ? readdirSync(join(dir, 'motion')).sort() : []

it('installs the first cuts and motion strips together, keeping motion/ out of asset.json motions', () => {
  const files = motionTilesetFiles({ variantCount: 2 })
  const bundle = publish(1, files)
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'first-install', bundleSummary: { detail: expect.stringContaining('물결 4컷') } })
  const { dir } = importAixelBundle(bundle, game)
  const dest = join(game, dir)
  for (const [path, bytes] of Object.entries(files)) expect(readFileSync(join(dest, path))).toEqual(bytes)
  expect(Object.keys(read(join(dest, 'asset.json')).motions as object).sort()).toEqual(['lower', 'tiles'])
  const record = read(join(game, registrationRecordPath(aixelMaker(TILE_ASSETS.tileset.id))))
  expect(Object.keys(record.files as object)).toEqual(expect.arrayContaining(['motion/tiles.png', 'motion/lower.png', 'motion/variants.png']))
  expect(planAixelImport(bundle, game).status).toBe('same')
})

it.each([
  ['cut count', (files: Record<string, Buffer>) => {
    const json = JSON.parse(files['tileset.json'].toString('utf8'))
    return { ...files, 'tileset.json': tileJson({ ...json, motion: { ...json.motion, cuts: 5, durations: [20, 20, 20, 20, 20] } }) }
  }, '물결 컷 수와 시간'],
  ['duration range', (files: Record<string, Buffer>) => {
    const json = JSON.parse(files['tileset.json'].toString('utf8'))
    return { ...files, 'tileset.json': tileJson({ ...json, motion: { ...json.motion, durations: [19, 400, 400, 400] } }) }
  }, '물결 컷 수와 시간'],
  ['strip height', (files: Record<string, Buffer>) => ({ ...files, 'motion/lower.png': tileImage(16, 48) }), 'motion/lower.png의 크기'],
  ['first cut', (files: Record<string, Buffer>) => ({ ...files, 'motion/tiles.png': motionStrip(tileImage(128, 96, 9), 4) }), '첫 컷이 tiles.png와 다릅니다'],
  ['strips without motion', (files: Record<string, Buffer>) => ({ ...tilesetFiles(), 'motion/tiles.png': files['motion/tiles.png'] }), 'export.json']
] as const)('rejects a bundle with a broken %s', (_name, broken, why) => {
  const bundle = publish(1, broken(motionTilesetFiles()))
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining(why) })
})

it('moves between still and moving versions without leaving motion files behind', () => {
  const bundle = publish(1, tilesetFiles({ variantCount: 2 }))
  const dest = join(game, importAixelBundle(bundle, game).dir)
  publish(2, motionTilesetFiles({ variantCount: 2 }))
  expect(apply(bundle)).toMatchObject({ status: 'updated', from: 1, to: 2 })
  expect(motionPaths(dest)).toEqual(['lower.png', 'tiles.png', 'variants.png'])

  publish(3, motionTilesetFiles())
  expect(apply(bundle)).toMatchObject({ status: 'updated', to: 3 })
  expect(motionPaths(dest)).toEqual(['lower.png', 'tiles.png'])
  expect(existsSync(join(dest, 'variants.png'))).toBe(false)

  const still = tilesetFiles()
  publish(4, still)
  expect(planAixelImport(bundle, game).choices).toEqual([])
  expect(apply(bundle)).toMatchObject({ status: 'updated', to: 4 })
  expect(motionPaths(dest)).toEqual([])
  expect(readFileSync(join(dest, 'tileset.json'))).toEqual(still['tileset.json'])
  expect(planAixelImport(bundle, game).status).toBe('same')
})

it('reports and removes motion files when replacing a hand-edited moving tileset with a still one', () => {
  const bundle = publish(1, motionTilesetFiles())
  const dest = join(game, importAixelBundle(bundle, game).dir)
  const still = tilesetFiles()
  writeFileSync(join(dest, 'tiles.png'), tileImage(128, 96, 77))
  publish(2, still)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toMatchObject([{ kind: 'file', tileMotion: { metadataChanged: true, deletedMotionFiles: 2 } }])
  expect(apply(bundle, { [plan.choices[0].id]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated', to: 2 })
  expect(motionPaths(dest)).toEqual([])
  expect(readFileSync(join(dest, 'tileset.json'))).toEqual(still['tileset.json'])
  expect(planAixelImport(bundle, game).status).toBe('same')
})

it('keeps a hand-edited tileset whole by default and replaces the entire group by choice', () => {
  const bundle = publish(1, tilesetFiles())
  const dest = join(game, importAixelBundle(bundle, game).dir)
  const edited = tileImage(128, 96, 77)
  writeFileSync(join(dest, 'tiles.png'), edited)
  const next = motionTilesetFiles()
  publish(2, next)
  const plan = planAixelImport(bundle, game)
  expect(plan.choices).toEqual([expect.objectContaining({ kind: 'file', path: 'tiles.png',
    related: ['lower.png', 'motion/lower.png', 'motion/tiles.png', 'tileset.json'], tileMotion: { metadataChanged: true, deletedMotionFiles: 0, deletesVariants: false, picturesEdited: true, bundleMoves: true } })])
  expect(apply(bundle)).toMatchObject({ status: 'kept-installed', from: 1, to: 1, received: [],
    kept: ['게임에서 고친 타일 그림이 있어 움직임을 받지 않았습니다'] })
  expect(readFileSync(join(dest, 'tiles.png'))).toEqual(edited)
  expect(motionPaths(dest)).toEqual([])
  expect(planAixelImport(bundle, game).planHash).toBe(plan.planHash)

  expect(apply(bundle, { [plan.choices[0].id]: { kind: 'file', pick: 'take-bundle' } })).toMatchObject({ status: 'updated', from: 1, to: 2 })
  for (const [path, bytes] of Object.entries(next)) expect(readFileSync(join(dest, path))).toEqual(bytes)
  const { registrationId, transactionId } = read(join(game, registrationRecordPath(aixelMaker(TILE_ASSETS.tileset.id)))) as Record<string, string>
  const originals = join(game, registrationWorkPath(registrationId, transactionId), 'originals')
  expect(readdirSync(originals).some(file => readFileSync(join(originals, file)).equals(edited))).toBe(true)
})

const settings: MapSettings = { size: [4, 4], view: 'top-down', tileSize: 16, tilesets: [], props: [], description: '' }
const map: Pick<MapV2, 'terrains' | 'tilesets' | 'props'> = { terrains: [], tilesets: [], props: [] }
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

it('gives the room every cut and hashes the motion strips the same way in both material checks', () => {
  const files = motionTilesetFiles({ variantCount: 2 })
  const dir = importAixelBundle(publish(1, files), game).dir
  const name = dir.split('/').at(-1)!
  const room = roomResources(game, { ...settings, tilesets: [name] }, map, [])
  expect(room.warnings).toEqual([])
  const set = room.tiles[name]
  expect(set.motion?.durations).toEqual([400, 400, 400, 400])
  expect(set.motion?.cuts).toHaveLength(4)
  expect(set.motion?.cuts[0].tiles[0].data).toEqual(set.tiles[0].data)
  expect(set.motion?.cuts[0].lowerImage.data).toEqual(set.lowerImage.data)
  expect(set.motion?.cuts[2].tiles[0].data).not.toEqual(set.tiles[0].data)
  expect(set.motion?.cuts[3].variants?.lower.images).toHaveLength(1)
  const order = ['tileset.json', 'tiles.png', 'lower.png', 'variants.png', 'motion/tiles.png', 'motion/lower.png', 'motion/variants.png']
  const expected = sha(Buffer.from(JSON.stringify(order.map(path => sha(files[path])))))
  expect(room.materialRevisions.tilesets[name]).toBe(expected)
  expect(captureRoomMaterialRevisions(game, { ...map, walls: [], tilesets: [{ name, upper: 'a', lower: 'b' }] }).tilesets[name]).toBe(expected)

  rmSync(join(game, dir, 'motion/lower.png'))
  const still = roomResources(game, { ...settings, tilesets: [name] }, map, [])
  expect(still.tiles[name].motion).toBeUndefined()
  expect(still.warnings).toEqual([])
  expect(still.tiles[name].motionProblem).toBe('『강가 타일셋』 물결 그림을 읽지 못해 멈춘 채로 보입니다.')
})

it.each([16, 47] as const)('checks every lower cut in layout %s before offering an empty link', (layout) => {
  const cuts = 4
  const files = motionTilesetFiles({ layout, cuts })
  const clear = new PNG({ width: 16, height: 16 })
  const clearAtlas = (bytes: Buffer, frames: number) => {
    const atlas = PNG.sync.read(bytes)
    for (let cut = 0; cut < frames; cut++) {
      PNG.bitblt(clear, atlas, 0, 0, 16, 16, 0, cut * atlas.height / frames)
    }
    return PNG.sync.write(atlas)
  }
  if (layout === 16) files['tiles.png'] = clearAtlas(files['tiles.png'], 1)
  files['lower.png'] = PNG.sync.write(clear)
  files['motion/tiles.png'] = motionStrip(files['tiles.png'], cuts)
  files['motion/lower.png'] = motionStrip(files['lower.png'], cuts)
  // The 16 layout also has a lower tile in each atlas band. Exercise that path independently.
  if (layout === 16) files['motion/lower.png'] = PNG.sync.write(new PNG({ width: 16, height: 16 * cuts }))
  const explicitEmpty = { materials: { ...TILE_MATERIALS, lower: { source: 'empty' } } }
  expect(planAixelImport(publishTileBundle(library, 'tileset', 1, files, explicitEmpty), game)).toMatchObject({
    status: 'blocked', why: expect.stringContaining('모든 컷에서 투명')
  })
  const { dir } = importAixelBundle(publish(2, files), game)
  const name = basename(dir)
  const markerPath = join(game, dir, '.workbench-registration')
  const marker = read(markerPath)
  expect(marker.lowerEmpty).toBeUndefined()
  writeFileSync(markerPath, tileJson({ ...marker, lowerEmpty: true }))
  const resources = () => roomResources(game, { ...settings, tilesets: [name] }, map, []).tiles[name]
  expect(resources().motion?.cuts).toHaveLength(cuts)
  expect(resources().lowerEmpty).toBeUndefined()
  expect(roomMaterialChoices(game).tilesets).toMatchObject([{ name, lowerEmpty: false }])

  if (layout === 16) files['motion/tiles.png'] = clearAtlas(files['motion/tiles.png'], cuts)
  files['motion/lower.png'] = PNG.sync.write(new PNG({ width: 16, height: 16 * cuts }))
  const bundle = publishTileBundle(library, 'tileset', 3, files, explicitEmpty)
  expect(importAixelBundle(bundle, game)).toMatchObject({ status: 'updated' })
  expect(read(markerPath).lowerEmpty).toBe(true)
  expect(resources().lowerEmpty).toBe(true)
  expect(roomMaterialChoices(game).tilesets).toMatchObject([{ name, lowerEmpty: true }])
})
