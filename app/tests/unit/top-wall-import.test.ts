import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { importAixelBundle, planAixelImport } from '../../src/main/assets/aixelImport'
import { publishTileBundle, TILE_LIBRARY, tileJson } from '../fixtures/aixel-tiles'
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
  expect(plan).toMatchObject({ status: 'first-install', bundleSummary: { detail: '벽 세트 위에서 봄 · 앞면 1칸 · 조각 12' } })
  const imported = importAixelBundle(bundle, game)
  expect(imported.status).toBe('installed')
  expect(readFileSync(join(game, imported.dir, 'wall.json'))).toEqual(bundleFiles()['wall.json'])
})
