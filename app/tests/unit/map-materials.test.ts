import { legacyStaticSpec } from '../fixtures/maker'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mapMaterialBlockers } from '../../src/main/maker/mapAssetSources'
import { createMakeStore } from '../../src/main/maker/store'
import { confirmGate as confirmMake, listMapAssets, sendToAgent, type MakeStore } from '../../src/main/maker/usecases'
import type { MapSpecFile, StatusFile, StepRecord } from '../../src/shared/maker/files'
import { mapAssetChoices, type MapSettings } from '../../src/shared/maker/map'
import { newSpec } from '../../src/shared/maker/spec'
import { MAP_STEPS } from '../../src/shared/maker/steps'
import { tileEntries, type TilesetSettings } from '../../src/shared/maker/tileset'

const NOW = '2026-11-05T12:00:00.000Z'
const CHAR = 'forest_map'
const SETTINGS: MapSettings = { size: [8, 12], tileSize: 16, view: 'side', tilesets: [], props: [], description: '마을을 잇는 숲길' }
const TILESET: TilesetSettings = { tileSize: 16, view: 'side', layout: 16, upper: { source: 'words', description: '푸른 풀' }, lower: { source: 'words', description: '갈색 흙' } }
function spec(settings = SETTINGS): MapSpecFile {
  const result = newSpec(CHAR, { kind: 'map', map: settings }, NOW)
  if (!result.ok) throw new Error('map fixture')
  return { ...result.value, criteria: { ...result.value.criteria, palette: { file: null, colors: ['#205020', '#805030'] } } }
}
function reviewed(): StatusFile {
  return { version: 1, char: CHAR, updatedAt: NOW, manifestSha256: 'a'.repeat(64), steps: Object.fromEntries(MAP_STEPS.map((s): [string, StepRecord] => [s.id, {
    state: s.id === '05-map' ? 'needs_review' : 'done', attempt: 1, startedAt: NOW, endedAt: NOW, handled: [], candidates: [], outputs: [], checks: [], message: null
  }])) }
}

describe('map material choices', () => {
  let game: string
  let store: MakeStore
  const dir = (name = CHAR) => join(game, 'art/make', name)
  beforeEach(() => { game = mkdtempSync(join(tmpdir(), 'wb-map-materials-')); store = createMakeStore(game) })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

  it('offers a registered prop without a maker folder (an aixel prop) to rooms of its tile size in any view', () => {
    const folder = join(game, 'assets/characters/basalt_rock')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'asset.json'), JSON.stringify({ version: 1, kind: 'prop', displayName: '현무암 바위', motions: {} }))
    writeFileSync(join(folder, 'prop.json'), JSON.stringify({ footprint: [2, 1], tileSize: 16, anchor: [16, 32], collision: { x: 3, y: 30, width: 27, height: 2 } }))
    writeFileSync(join(folder, 'basalt_rock.png'), PNG.sync.write(new PNG({ width: 32, height: 32 })))
    const assets = listMapAssets(store)
    expect(assets.props).toMatchObject([{ name: 'basalt_rock', displayName: '현무암 바위', tileSize: 16, view: null, footprint: [2, 1] }])
    expect(mapAssetChoices(assets, SETTINGS).props.map(({ name }) => name)).toEqual(['basalt_rock'])
    expect(mapAssetChoices(assets, { ...SETTINGS, view: 'quarter' }).props.map(({ name }) => name)).toEqual(['basalt_rock'])
    expect(mapAssetChoices(assets, { ...SETTINGS, tileSize: 32 }).props).toEqual([])
    expect(listMapAssets(store, ['grass_dirt']).props).toEqual([])
  })

  it('uses review-ready materials in requests and blocks only the last confirmation', () => {
    const wall = 'archive_wall'
    const tile = 'grass_dirt'
    const quarter = { ...SETTINGS, view: 'quarter' as const, wallSets: [wall] }
    mkdirSync(dir(wall), { recursive: true })
    writeFileSync(join(dir(wall), 'spec.json'), JSON.stringify({ kind: 'wall', criteria: { description: '서고의 돌벽' } }))
    writeFileSync(join(dir(wall), 'wall.json'), JSON.stringify({
      version: 1, view: 'quarter', tileSize: 16, tileWidth: 16, tileHeight: 8, columns: 1, fallback: 0,
      high: { file: 'walls.png', height: 8 }, low: { file: 'walls-low.png', height: 4 },
      pieces: [{ index: 0, mask: 65, atlas: [0, 0] }]
    }))
    for (const [file, height] of [['walls.png', 16], ['walls-low.png', 12]] as const) {
      writeFileSync(join(dir(wall), file), PNG.sync.write(new PNG({ width: 16, height })))
    }
    const review = reviewed().steps['05-map']
    const status = (name: string, kind: string, state: 'needs_review' | 'done') =>
      writeFileSync(join(dir(name), 'status.json'), JSON.stringify({ ...reviewed(), char: name, steps: { [kind]: { ...review, state } } }))
    status(wall, '05-wall', 'needs_review')
    expect(listMapAssets(store).wallSets).toMatchObject([{ name: wall, pending: true }])
    store.writeSpec(CHAR, spec(quarter))
    expect(sendToAgent(store, CHAR, NOW)).toMatchObject({ ok: true })
    expect(readFileSync(join(dir(), 'requests/01-design.md'), 'utf8')).toContain('서고의 돌벽')
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(reviewed()))
    expect(confirmMake(store, CHAR, '05-map', NOW)).toMatchObject({
      ok: false, problems: [{ message: '벽 세트 archive_wall이 아직 확정 전입니다.' }]
    })
    expect(store.readDecisions(CHAR).decisions).toEqual([])
    status(wall, '05-wall', 'done')
    expect(confirmMake(store, CHAR, '05-map', NOW)).toMatchObject({ ok: true })
    const registeredWall = join(game, 'assets/characters', wall)
    mkdirSync(registeredWall, { recursive: true })
    for (const file of ['wall.json', 'walls.png', 'walls-low.png']) {
      copyFileSync(join(dir(wall), file), join(registeredWall, file))
    }
    rmSync(dir(wall), { recursive: true })
    expect(listMapAssets(store).wallSets).toEqual([])
    expect(mapMaterialBlockers(store, quarter)).toEqual([])

    const tilesetSpec = legacyStaticSpec(tile, { kind: 'tileset', tileset: TILESET }, NOW)
    if (!tilesetSpec.ok) throw new Error('tileset fixture')
    store.writeSpec(tile, tilesetSpec.value)
    writeFileSync(join(dir(tile), 'tileset.json'), JSON.stringify({
      version: 1, ...TILESET, tileWidth: 16, tileHeight: 16, columns: 8, tiles: tileEntries(TILESET), pairs: 128, mismatches: []
    }))
    const atlas = new PNG({ width: 128, height: 32 })
    atlas.data.fill(255)
    writeFileSync(join(dir(tile), 'tiles.png'), PNG.sync.write(atlas))
    const registered = join(game, 'assets/characters', tile)
    mkdirSync(registered, { recursive: true })
    for (const file of ['tileset.json', 'tiles.png']) copyFileSync(join(dir(tile), file), join(registered, file))
    status(tile, '05-tileset', 'needs_review')
    expect(listMapAssets(store).tilesets).toMatchObject([{ name: tile, pending: true }])
    const second = 'another_map'
    const tileSpec = newSpec(second, { kind: 'map', map: { ...SETTINGS, tilesets: [tile] } }, NOW)
    if (!tileSpec.ok) throw new Error('map fixture')
    store.writeSpec(second, { ...tileSpec.value, criteria: spec().criteria })
    expect(sendToAgent(store, second, NOW)).toMatchObject({ ok: true })
    writeFileSync(join(dir(second), 'status.json'), JSON.stringify({ ...reviewed(), char: second }))
    expect(confirmMake(store, second, '05-map', NOW)).toMatchObject({
      ok: false, problems: [{ message: '타일셋 grass_dirt이 아직 확정 전입니다.' }]
    })
    expect(store.readDecisions(second).decisions).toEqual([])
    status(tile, '05-tileset', 'done')
    expect(confirmMake(store, second, '05-map', NOW)).toMatchObject({ ok: true })
  })
})
