import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readLibraryView } from '../../src/main/aixel/library'
import { importAixelBundle, planAixelImport } from '../../src/main/assets/aixelImport'
import { gameRoomFormats } from '../../src/main/maker/roomEditor'
import { publishTileBundle, TILE_LIBRARY, tileJson, tilesetRoom } from '../fixtures/aixel-tiles'
import { topWallSetFiles, TOP_WALL_SET } from '../fixtures/top-wall'
import { BOX_WALL_SET, boxWallSetFiles } from '../fixtures/box-wall'

let root: string, game: string, library: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-top-wall-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(library)
  writeFileSync(join(game, 'project.godot'), '')
  writeFileSync(join(game, '.workbench', 'settings.json'), tileJson({ characterDir: 'assets/characters', palette: null }))
  writeFileSync(join(library, 'library.json'), tileJson({ schemaVersion: 1, libraryId: TILE_LIBRARY, name: '지도 그림' }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const bundleFiles = (frontHeight = 1) => Object.fromEntries(Object.entries(topWallSetFiles(frontHeight))
  .map(([path, bytes]) => [path.slice(`assets/${TOP_WALL_SET}/`.length), bytes]))

it('installs a top-down wall set (wall.json v2) without walls-low.png', () => {
  const bundle = publishTileBundle(library, 'wall', 1, bundleFiles())
  const plan = planAixelImport(bundle, game)
  expect(plan).toMatchObject({ status: 'first-install', bundleSummary: { detail: '벽 세트 위에서 봄 · 앞면 1칸 · 조각 12' } })
  const imported = importAixelBundle(bundle, game)
  expect(imported.status).toBe('installed')
  expect(readFileSync(join(game, imported.dir, 'wall.json'))).toEqual(bundleFiles()['wall.json'])
})

const boxFiles = () => Object.fromEntries(Object.entries(boxWallSetFiles())
  .map(([path, bytes]) => [path.slice(`assets/${BOX_WALL_SET}/`.length), bytes]))

it('installs a box wall atlas and shade, then removes the shade when the new export has none', () => {
  const files = boxFiles()
  const bundle = publishTileBundle(library, 'wall', 1, files)
  expect(planAixelImport(bundle, game)).toMatchObject({
    status: 'first-install', bundleSummary: { detail: expect.stringContaining('변형 4') }
  })
  const imported = importAixelBundle(bundle, game)
  expect(imported.status).toBe('installed')
  const shade = join(game, imported.dir, 'shade.png')
  expect(readFileSync(shade)).toEqual(files['shade.png'])
  const { shade: _shade, ...wall } = JSON.parse(files['wall.json'].toString())
  const next = publishTileBundle(library, 'wall', 2, { 'wall.json': tileJson(wall), 'walls.png': files['walls.png'] })
  expect(importAixelBundle(next, game).status).toBe('updated')
  expect(existsSync(shade)).toBe(false)
})

it.each([
  [{ version: 4 }, 'version=4, view="top-down", shape="box"'],
  [{ shape: 'unknown' }, 'version=3, view="top-down", shape="unknown"'],
  [{ view: 'quarter', shape: undefined }, 'version=3, view="quarter", shape=없음']
])('reports the unsupported wall format %j and how to recover', (override, combination) => {
  const files = boxFiles()
  const wall = JSON.parse(files['wall.json'].toString())
  const unknown = publishTileBundle(library, 'wall', 1, { ...files, 'wall.json': tileJson({ ...wall, ...override }) })
  expect(planAixelImport(unknown, game)).toMatchObject({ status: 'blocked',
    why: expect.stringContaining(`${combination}). 앱을 새로 받으세요. 최신 앱에서도 같은 문제가 나면 aixel에서 다시 내보내세요.`) })
})

it('blocks a shade strip with the wrong dimensions', () => {
  const files = boxFiles()
  const badShade = publishTileBundle(library, 'wall', 1, { ...files, 'shade.png': files['walls.png'] })
  expect(planAixelImport(badShade, game)).toMatchObject({ status: 'blocked', why: expect.stringContaining('shade.png의 크기') })
})

it('offers 방에 놓기 for a wall set that differs from the make settings when an existing room fits it (W93 review 6)', () => {
  mkdirSync(join(game, 'art', 'make'), { recursive: true })
  writeFileSync(join(game, 'art', 'make', '_game.json'), tileJson({ version: 1, tileSize: 32, view: 'quarter' }))
  publishTileBundle(library, 'wall', 1, bundleFiles())
  const view = () => readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'game', roomFormats: () => gameRoomFormats(game) })
  const entry = () => { const read = view(); return read.state === 'ready' ? read.entries[0] : undefined }
  expect(entry()).toMatchObject({ formatWarning: expect.stringContaining('시점(묶음 탑다운, 게임 쿼터뷰)') })
  expect(entry()?.fitsRoom).toBeUndefined()

  const room = join(game, 'assets', 'characters', 'cellar')
  mkdirSync(room, { recursive: true })
  writeFileSync(join(room, 'asset.json'), tileJson({ version: 1, kind: 'map', displayName: '지하실', motions: {} }))
  writeFileSync(join(room, 'map.json'), tileJson(tilesetRoom('floor', 32)))
  expect(entry()).toMatchObject({ formatWarning: expect.any(String), fitsRoom: true })
})
