import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importAixelBundle } from '../../src/main/assets/aixelImport'
import { registrationRecordPath } from '../../src/main/assets/registrationState'
import { getCharacter, registeredAssets } from '../../src/main/assets/scan'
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
  const bytes = JSON.stringify({ ...layout, palette, role: 'enemy', gameScale: 4 })
  writeFileSync(join(bundle, 'asset.json'), bytes)
  writeManifest({ rig, files: { ...fixture.files, 'asset.json': sha256(bytes) },
    profile: { gameId: 'sprite-lab', version: 2 } })
  expect(importAixelBundle(bundle, game).dir).toBe(`game-assets/${shortName}`)
  expect(getCharacter(game, shortName)).toMatchObject({ ...rig, paletteSource: 'production', paletteSwatches: palette.colors })
  expect(JSON.parse(readFileSync(join(game, 'game-assets', shortName, 'asset.json'), 'utf8'))).not.toHaveProperty('role')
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

it('stops a newer edition when the game edited an installed file', () => {
  importAixelBundle(bundle, game)
  const file = join(game, destination, 'asset.json')
  const contents = JSON.stringify({ ...layout, role: 'boss' })
  writeFileSync(file, contents)
  writeEdition2()
  expect(() => importAixelBundle(bundle, game)).toThrow(`게임에서 고친 파일이 있어 덮지 않습니다: ${destination}/asset.json.`)
  expect(readFileSync(file, 'utf8')).toBe(contents)
  expect(readFileSync(join(game, destination, png)).equals(readFileSync(join(fixtureDir, png)))).toBe(true)
  expect(record()).toMatchObject({ revision: 1, source: { exportVersion: 1 } })
})

it('stops a newer edition when the game edited only the marker rig', () => {
  importAixelBundle(bundle, game)
  const file = join(game, destination, '.workbench-registration')
  const marker = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  const contents = JSON.stringify({ ...marker, rig: { ...(marker.rig as Record<string, unknown>), weaponPart: true } })
  writeFileSync(file, contents)
  writeEdition2()
  expect(() => importAixelBundle(bundle, game)).toThrow(`게임에서 고친 파일이 있어 덮지 않습니다: ${destination}/.workbench-registration.`)
  expect(readFileSync(file, 'utf8')).toBe(contents)
  expect(record()).toMatchObject({ revision: 1, source: { exportVersion: 1 } })
})

it('stops a newer edition when the game edited asset.json and its marker hash together', () => {
  importAixelBundle(bundle, game)
  const layoutFile = join(game, destination, 'asset.json')
  const markerFile = join(game, destination, '.workbench-registration')
  const layoutText = JSON.stringify({ ...layout, role: 'boss' })
  writeFileSync(layoutFile, layoutText)
  const marker = JSON.parse(readFileSync(markerFile, 'utf8')) as { files: Record<string, string> }
  const markerText = JSON.stringify({ ...marker, files: { ...marker.files, 'asset.json': sha256(Buffer.from(layoutText)) } })
  writeFileSync(markerFile, markerText)
  writeEdition2()
  expect(() => importAixelBundle(bundle, game)).toThrow(`${destination}/asset.json, ${destination}/.workbench-registration.`)
  expect(readFileSync(layoutFile, 'utf8')).toBe(layoutText)
  expect(readFileSync(markerFile, 'utf8')).toBe(markerText)
  expect(record()).toMatchObject({ revision: 1, source: { exportVersion: 1 } })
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
