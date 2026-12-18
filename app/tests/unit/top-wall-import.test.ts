import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importAixelBundle, planAixelImport } from '../../src/main/assets/aixelImport'
import { publishTileBundle, TILE_LIBRARY, tileJson } from '../fixtures/aixel-tiles'
import { wallRoomProblem } from '../../src/renderer/assets/aixel/AixelImport'
import { topWallSetFiles, TOP_WALL_SET } from '../fixtures/top-wall'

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
  expect(plan).toMatchObject({ status: 'first-install', bundleSummary: { detail: '벽 세트 위에서 봄 · 앞면 1칸 · 조각 12', wall: { view: 'top-down', tileSize: 32 } } })
  const imported = importAixelBundle(bundle, game)
  expect(imported.status).toBe('installed')
  expect(readFileSync(join(game, imported.dir, 'wall.json'))).toEqual(bundleFiles()['wall.json'])
})

it('says why an imported wall set cannot go in this game\'s rooms, and what to do next (W93 #7)', () => {
  const wall = { view: 'top-down' as const, tileSize: 32 }
  expect(wallRoomProblem(wall, { version: 1, view: 'top-down', tileSize: 32 })).toBeNull()
  expect(wallRoomProblem(wall, { version: 1, view: 'quarter', tileSize: 32 }))
    .toBe('위에서 봄 벽 세트 · 이 게임은 쿼터뷰 · aixel에서 게임 시점으로 다시 만들기')
  expect(wallRoomProblem(wall, { version: 1, view: 'top-down' }))
    .toBe('벽 세트 32px · 이 게임은 16px · aixel에서 게임 칸 크기로 다시 만들기')
  expect(wallRoomProblem(undefined, { version: 1, view: 'quarter' })).toBeNull()
})
