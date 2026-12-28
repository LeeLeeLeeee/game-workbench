import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { describeRecovery, folderSummary, installedAixel, readLibraryView, readManagedLock, readNotices } from '../../src/main/aixel/library'
import { writeProfile } from '../../src/main/aixel/profile'
import { assetOverview } from '../../src/main/assets/overview'
import { makeTarget } from '../../src/main/maker/agentTarget'
import { newEffectLayer, TEMPLATES } from '../../src/shared/playAssets'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
const D = '44444444-4444-4444-8444-444444444444'
let root = ''
let game = ''
let library = ''

const json = (file: string, value: unknown): void => {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, JSON.stringify(value))
}
const png = (): Buffer => {
  const image = new PNG({ width: 4, height: 4 })
  image.data.set([200, 40, 40, 255], 0)
  return PNG.sync.write(image)
}
function bundle(assetId: string, exportVersion: number, profile: { gameId: string; version: number } | null = null, libraryId = 'lib-1', version = 1): void {
  json(join(library, 'exports', assetId, 'export.json'), {
    version, libraryId, assetId, exportVersion, kind: 'character', name: `에셋 ${assetId.slice(0, 1)}`,
    motions: {}, files: { '기준그림.png': 'x' }, profile, rig: { body: null, weaponPart: false, hasPartRig: false }
  })
}
/** A finished import as aixelImport.ts records it. */
function installed(assetId: string, exportVersion: number, libraryId = 'lib-1', folder = `aixel_${assetId.slice(0, 4)}`): void {
  const dir = `assets/characters/${folder}`
  mkdirSync(join(game, dir), { recursive: true })
  writeFileSync(join(game, dir, '.workbench-registration'), '{}')
  json(join(game, dir, 'asset.json'), { version: 1, kind: 'character', displayName: `게임 ${assetId.slice(0, 1)}`, motions: {} })
  json(join(game, '.workbench/aixel-imports', assetId, 'registered-v2.json'), {
    version: 2, asset: `aixel_${assetId.slice(0, 4)}`, dir, at: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
    source: { type: 'asset-tool', libraryId, assetId, exportVersion }
  })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aixel-library-'))
  game = join(root, 'game')
  library = join(root, 'library')
  json(join(game, '.workbench/settings.json'), { characterDir: 'assets/characters', palette: null })
  writeFileSync(join(game, 'project.godot'), '')
  json(join(library, 'library.json'), { schemaVersion: 1, libraryId: 'lib-1', name: '작업실', createdAt: '2026-12-01T00:00:00.000Z' })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('readLibraryView', () => {
  it('says why when no library is set or the folder is not a library', () => {
    expect(readLibraryView({ path: game }, { gameId: 'g' })).toEqual({ state: 'no-library' })
    const view = readLibraryView({ path: game, aixelLibrary: game }, { gameId: 'g' })
    expect(view.state).toBe('unreadable')
  })

  it('lists v1 to v4 and skips v5', () => {
    bundle(A, 4, null, 'lib-1', 2)
    bundle(B, 1, null, 'lib-1', 4)
    bundle(C, 10, null, 'lib-1', 5)
    bundle(D, 1, null, 'lib-1', 3)
    const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })
    if (view.state !== 'ready') throw new Error(view.state)
    expect(view.entries.map(entry => entry.source.assetId).sort()).toEqual([A, B, D])
  })

  it.each(['aixel-paint', 'aixel-3d', 'aixel'])('identifies a single library from %s without tabs', app => {
    json(join(library, 'library.json'), { schemaVersion: 1, libraryId: 'lib-1', name: '그림', createdAt: '2026-12-01T00:00:00.000Z', app })
    bundle(D, 1, { gameId: 'other', version: 1 })
    const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })
    expect(view).toMatchObject({ state: 'ready', app })
    expect(view.links).toBeUndefined()
  })

  it('names an adopted character by its existing folder when it has no display name', () => {
    bundle(A, 2)
    installed(A, 1, 'lib-1', 'knight')
    json(join(game, 'assets/characters/knight/asset.json'), { version: 1, kind: 'character', motions: {} })
    const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })
    if (view.state !== 'ready') throw new Error(view.state)
    expect(view.entries[0]).toMatchObject({ status: 'newer', installed: { asset: 'aixel_1111', displayName: 'knight' } })
  })

  it('lists this game\'s bundles as new, newer, same or blocked and counts the others', () => {
    bundle(A, 1)
    bundle(B, 3, { gameId: 'g', version: 1 })
    bundle(C, 2)
    bundle(D, 1, { gameId: 'other', version: 1 })
    installed(B, 2)
    installed(C, 2, 'lib-old')
    const knight = join(game, 'assets/characters/knight')
    mkdirSync(knight, { recursive: true })
    const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })
    if (view.state !== 'ready') throw new Error(view.state)
    expect(view.entries.map((entry) => [entry.source.assetId, entry.status])).toEqual([[B, 'newer'], [A, 'new'], [C, 'blocked']])
    expect(view.entries[0].installed).toMatchObject({ exportVersion: 2, displayName: '게임 2', base: 'import' })
    expect(view.otherProfiles).toEqual([{ assetId: D, name: '에셋 4', kind: 'character', profile: '이름 없는 게임', sendable: true }])
    expect(view.gameOnly).toEqual({ count: 1, names: ['knight'] })
    expect(readNotices({ id: 'g', path: game, aixelLibrary: library })).toMatchObject({
      fresh: 1, newVersions: [{ assetId: B, installedVersion: 2, latestVersion: 3 }]
    })
  })
})

describe('readLibraryView: what is left out and what goes together (1-2, 1-6)', () => {
  it('names each bundle made for another game with that game\'s name', () => {
    bundle(D, 1, { gameId: 'other', version: 1 })
    json(join(library, 'profiles', 'other.json'), { schemaVersion: 1, gameId: 'other', name: '잉걸 광부', version: 1 })
    const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })
    if (view.state !== 'ready') throw new Error(view.state)
    expect(view.otherProfiles).toEqual([{ assetId: D, name: '에셋 4', kind: 'character', profile: '잉걸 광부', sendable: true }])
    const gameLabels = new Map([['other', '잉걸 광부 · 여름']])
    expect(readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g', gameLabels }))
      .toMatchObject({ otherProfiles: [{ profile: '잉걸 광부 · 여름' }] })
  })

  it('marks an effect that a listed 스킬 그림 묶음 carries', () => {
    const effect = (assetId: string, name: string) => json(join(library, 'exports', assetId, 'export.json'), {
      version: 2, libraryId: 'lib-1', assetId, exportVersion: 1, kind: 'effect', name, motions: {}, files: { 'effect.json': 'x' }, profile: { gameId: 'g', version: 1 }
    })
    effect(A, '맞음')
    effect(B, '따로 만든 불꽃')
    json(join(library, 'exports', C, 'export.json'), {
      version: 2, libraryId: 'lib-1', assetId: C, exportVersion: 1, kind: 'effect-set', name: '마법진 내려찍기', motions: {},
      files: { 'asset.json': 'x', 'set.json': 'x', [`effects/${A}/export.json`]: 'x', [`effects/${A}/effect.json`]: 'x' }, profile: { gameId: 'g', version: 1 }
    })
    const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })
    if (view.state !== 'ready') throw new Error(view.state)
    const byId = Object.fromEntries(view.entries.map((entry) => [entry.source.assetId, entry.partOf]))
    expect(byId).toEqual({ [A]: { assetId: C, name: '마법진 내려찍기' }, [B]: undefined, [C]: undefined })
  })
})

describe('readLibraryView: effect thumbnails (M53)', () => {
  it('draws a value effect and a 스킬 그림 묶음 from their effect files; a sheet effect keeps its first frame', () => {
    const value = { version: 2, id: 'orb', name: '구슬', description: '', seed: 3, layers: [newEffectLayer('body', TEMPLATES.orb)] }
    const layered = { ...value, layers: [...value.layers, { ...newEffectLayer('glow', TEMPLATES.orb), style: 'sheet',
      sheet: { file: 'layers/glow.png', frameWidth: 2, frameHeight: 2, frameCount: 2, durations: [100, 100], loop: true, anchor: { x: 1, y: 1 } } }] }
    const effect = (folder: string, assetId: string, doc: unknown, extra: Record<string, unknown> = {}) => {
      json(join(folder, 'effect.json'), doc)
      json(join(folder, 'export.json'), { version: 2, libraryId: 'lib-1', assetId, exportVersion: 1, kind: 'effect', name: `이펙트 ${assetId.slice(0, 1)}`,
        motions: {}, files: { 'effect.json': 'x', ...extra }, profile: null })
    }
    effect(join(library, 'exports', A), A, value)
    effect(join(library, 'exports', B), B, { sheet: { file: 'sheet.png', frameWidth: 4, frameHeight: 4, frameCount: 1, durations: [100], loop: true, anchor: { x: 0, y: 0 } } }, { 'sheet.png': 'x' })
    writeFileSync(join(library, 'exports', B, 'sheet.png'), png())
    const set = join(library, 'exports', C)
    effect(join(set, 'effects', D), D, layered)
    mkdirSync(join(set, 'effects', D, 'layers'), { recursive: true })
    writeFileSync(join(set, 'effects', D, 'layers/glow.png'), png())
    json(join(set, 'set.json'), { version: 1, phases: { cast: null, travel: null, hit: D, end: null } })
    json(join(set, 'export.json'), { version: 2, libraryId: 'lib-1', assetId: C, exportVersion: 1, kind: 'effect-set', name: '묶음', motions: {},
      files: { 'asset.json': 'x', 'set.json': 'x', [`effects/${D}/export.json`]: 'x', [`effects/${D}/effect.json`]: 'x' }, profile: null })
    const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })
    if (view.state !== 'ready') throw new Error(view.state)
    const byId = Object.fromEntries(view.entries.map((entry) => [entry.source.assetId, entry]))
    expect(byId[A]).toMatchObject({ thumbnail: null, effect: { file: { name: '구슬', layers: [{ id: 'body' }] }, sheets: {} } })
    expect(byId[B].thumbnail).toMatchObject({ path: join(library, 'exports', B, 'sheet.png') })
    expect(byId[B].effect).toBeUndefined()
    expect(byId[C]).toMatchObject({ thumbnail: null, effect: { file: { layers: [{ id: 'body' }, { id: 'glow' }] },
      sheets: { 'layers/glow.png': join(set, 'effects', D, 'layers/glow.png') } } })
  })
})

describe('readLibraryView: bundle versions', () => {
  it('lists the bundle versions the importer reads (v2 names cuts) and skips others', () => {
    bundle(A, 1)
    bundle(B, 2)
    bundle(C, 1)
    const manifest = (id: string) => join(library, 'exports', id, 'export.json')
    json(manifest(B), { ...JSON.parse(readFileSync(manifest(B), 'utf8')), version: 2 })
    json(manifest(C), { ...JSON.parse(readFileSync(manifest(C), 'utf8')), version: 99 })
    const view = readLibraryView({ path: game, aixelLibrary: library }, { gameId: 'g' })
    if (view.state !== 'ready') throw new Error(view.state)
    expect(view.entries.map((entry) => [entry.source.assetId, entry.source.exportVersion]).sort()).toEqual([[A, 1], [B, 2]].sort())
  })
})

describe('readNotices', () => {
  it('names installed assets whose library has a higher export, and nothing without a library', () => {
    bundle(A, 4)
    bundle(B, 1)
    installed(A, 2)
    installed(B, 1)
    const path = join(library, 'exports', A, 'export.json')
    const args = { id: 'g', path: game, aixelLibrary: library }
    expect(readNotices(args).newVersions).toMatchObject([
      { assetId: A, installedVersion: 2, latestVersion: 4, displayName: '게임 1', exportedAt: statSync(path).mtime.toISOString() }
    ])
    const exportedAt = '2026-11-01T00:00:00.000Z'
    json(path, { ...JSON.parse(readFileSync(path, 'utf8')), exportedAt })
    expect(readNotices(args).newVersions).toMatchObject([{ assetId: A, exportedAt }])
    expect(readNotices({ id: 'g', path: game })).toEqual({ library: null, newVersions: [] })
  })
})

describe('migration lock', () => {
  it('reads aixel-managed.json and counts the migrated asset as installed from migrate', () => {
    json(join(game, 'assets/characters/rock_golem/asset.json'), {
      version: 1, kind: 'character', displayName: '바위 골렘', motions: {}
    })
    const lock = {
      version: 1, managedBy: 'aixel', libraryId: 'lib-1', assetId: A, name: 'rock_golem', registeredDir: 'assets/characters/rock_golem',
      migratedAt: '2026-12-08T03:12:45.120Z', exportVersion: 1, motions: { 기준그림: B }, gameFiles: { 'asset.json': 'h' }
    }
    const todo = () => makeTarget.collectTodoItems('g', game, {
      runOf: () => null, auto: false, now: lock.migratedAt, queued: () => null, repo: game
    })
    json(join(game, 'art/make/old_golem/status.json'), {})
    expect(todo()).toEqual([])
    json(join(game, 'art/make/old_golem/aixel-managed.json'), lock)
    expect(readManagedLock(game, 'old_golem')).toEqual(lock)
    expect(installedAixel(game)).toMatchObject([{ base: 'migrate', asset: 'rock_golem', source: { assetId: A, exportVersion: 1 } }])
    json(join(game, 'art/make/other/aixel-managed.json'), { ...lock, managedBy: 'someone' })
    expect(readManagedLock(game, 'other')).toBeNull()
    const overview = assetOverview('g', game, () => null)
    expect(overview.registered).toContainEqual(expect.objectContaining({ name: 'rock_golem', aixelManaged: true, made: false }))
    expect(overview.makes.some(({ char }) => char === 'old_golem')).toBe(false)
    expect(todo()).toEqual([])
  })
})

describe('writeProfile', () => {
  it('adds UI support to a previous profile without changing its drawing version', () => {
    const path = join(library, 'profiles/g.json')
    writeProfile(game, 'g', library)
    const { uiExtras, ...original } = JSON.parse(readFileSync(path, 'utf8'))
    expect(uiExtras).toBe(true)
    json(path, original)
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 1 })
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ ...original, uiExtras: true })
  })

  it('W278: keeps the player and game scale even after eight enemy folders', () => {
    for (const folder of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'tol']) {
      const dir = join(game, 'assets/characters', folder)
      json(join(dir, 'asset.json'), { version: 1, kind: 'character', role: folder === 'tol' ? 'player' : 'enemy', gameScale: 1.5, motions: {} })
      writeFileSync(join(dir, '기준그림.png'), png())
    }
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 1 })
    const profile = JSON.parse(readFileSync(join(library, 'profiles/g.json'), 'utf8'))
    expect(profile.characters).toHaveLength(8)
    expect(profile.characters[0]).toEqual({ name: 'tol', file: 'g/v1/characters/tol.png', player: true, gameScale: 1.5 })
    expect(profile.characters[1]).toEqual({ name: 'a', file: 'g/v1/characters/a.png', gameScale: 1.5 })
  })

  it('W278: a role or game scale alone keeps the version, so sent assets stay sent', () => {
    const dir = join(game, 'assets/characters/tol')
    const asset = (extra: object) => json(join(dir, 'asset.json'), { version: 1, kind: 'character', motions: {}, ...extra })
    const read = () => JSON.parse(readFileSync(join(library, 'profiles/g.json'), 'utf8'))
    asset({})
    writeFileSync(join(dir, '기준그림.png'), png())
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 1 })
    asset({ role: 'player', gameScale: 1.5 })
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 1 })
    expect(read().characters).toEqual([{ name: 'tol', file: 'g/v1/characters/tol.png', player: true, gameScale: 1.5 }])
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'unchanged', version: 1 })
    asset({})
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 1 })
    expect(read().characters).toEqual([{ name: 'tol', file: 'g/v1/characters/tol.png' }])
  })

  it('W63a: hands on the 사람 기준 키 the game settings show, not the registered characters\' heights', () => {
    for (const [folder, height] of [['small', 24], ['mid', 46], ['tall', 50]] as const) {
      const dir = join(game, 'assets/characters', folder)
      json(join(dir, 'asset.json'), { version: 1, kind: 'character', motions: {} })
      const image = new PNG({ width: 8, height: 96 })
      for (let y = 3; y < 3 + height; y++) image.data[(y * image.width + 2) * 4 + 3] = 255
      writeFileSync(join(dir, '기준그림.png'), PNG.sync.write(image))
    }
    const profile = () => JSON.parse(readFileSync(join(library, 'profiles/g.json'), 'utf8'))
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 1 })
    expect(profile()).toMatchObject({ referenceHeight: 64, tileSize: { width: 16, height: 16 } })
    json(join(game, 'art/make/_game.json'), { version: 1, view: 'side', tileSize: 16, characterHeightRatio: 2 })
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 2 })
    expect(profile()).toMatchObject({ referenceHeight: 32 })
  })

  it('counts a newer import over a game-made asset moved to aixel as migrated', () => {
    const dir = 'assets/characters/small'
    const at = '2026-12-08T03:12:45.120Z'
    json(join(game, dir, 'asset.json'), { version: 1, kind: 'character', motions: {} })
    json(join(game, 'art/make/old_small/aixel-managed.json'), {
      version: 1, managedBy: 'aixel', libraryId: 'lib-1', assetId: B, name: 'old_small', registeredDir: dir,
      exportVersion: 1, migratedAt: at, motions: {}, gameFiles: {}
    })
    json(join(game, dir, '.workbench-registration'), {})
    json(join(game, '.workbench/aixel-imports', B, 'registered-v2.json'), {
      version: 2, asset: 'small', dir, at, updatedAt: at,
      source: { type: 'asset-tool', libraryId: 'lib-1', assetId: B, exportVersion: 2 }
    })
    expect(installedAixel(game)).toContainEqual(expect.objectContaining({ dir, base: 'import', migrated: true }))
  })

  it('M42: writes the game name for aixel lists; a new name alone keeps the version, a call without a name keeps it', () => {
    const profile = () => JSON.parse(readFileSync(join(library, 'profiles/g.json'), 'utf8')) as Record<string, unknown>
    expect(writeProfile(game, 'g', library, '잉걸 광부')).toMatchObject({ status: 'written', version: 1 })
    expect(profile()).toMatchObject({ gameId: 'g', name: '잉걸 광부', version: 1 })
    expect(writeProfile(game, 'g', library, '잉걸 광부')).toMatchObject({ status: 'unchanged', version: 1 })
    expect(writeProfile(game, 'g', library, '잉걸 광산')).toMatchObject({ status: 'written', version: 1 })
    expect(profile()).toMatchObject({ name: '잉걸 광산', version: 1 })
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'unchanged', version: 1 })
    json(join(game, '.workbench/settings.json'), { characterDir: 'assets/characters', palette: null, view: 'top' })
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 2 })
    expect(profile()).toMatchObject({ name: '잉걸 광산', version: 2, view: 'top' })
  })

  it('fills a missing folder name and follows a renamed game folder at the same profile version', () => {
    const path = join(library, 'profiles/g.json')
    const saved = () => JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
    expect(writeProfile(game, 'g', library, '잉걸 광부')).toMatchObject({ status: 'written', version: 1 })
    const legacy = saved()
    expect(legacy.folderName).toBe('game')
    delete legacy.folderName
    json(path, legacy)

    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 1 })
    expect(saved()).toEqual({ ...legacy, folderName: 'game' })
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'unchanged', version: 1 })

    const renamed = join(root, '잉걸 광산')
    renameSync(game, renamed)
    expect(writeProfile(renamed, 'g', library)).toMatchObject({ status: 'written', version: 1 })
    expect(saved()).toEqual({ ...legacy, folderName: '잉걸 광산' })
  })

  it('writes the profile with reference pictures in a folder per version and raises the version only when something changed', () => {
    const knight = join(game, 'assets/characters/knight')
    mkdirSync(knight, { recursive: true })
    writeFileSync(join(knight, '기준그림.png'), png())
    json(join(knight, 'asset.json'), { version: 1, kind: 'character', displayName: '기사', motions: {} })
    expect(writeProfile(game, 'g', null)).toEqual({ status: 'no-library' })
    const first = writeProfile(game, 'g', library)
    expect(first).toMatchObject({ status: 'written', version: 1 })
    const file = JSON.parse(readFileSync(join(library, 'profiles/g.json'), 'utf8')) as Record<string, unknown>
    expect(file).toMatchObject({ schemaVersion: 1, gameId: 'g', view: 'side', camera: 'side', tileSize: { width: 16, height: 16 }, characters: [{ name: '기사', file: 'g/v1/characters/knight.png' }], items: [] })
    expect(readFileSync(join(library, 'profiles/g/v1/characters/knight.png')).equals(png())).toBe(true)
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'unchanged', version: 1 })
    json(join(game, '.workbench/settings.json'), { characterDir: 'assets/characters', palette: null, view: 'top' })
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 2 })
    // The previous version's pictures stay for a reader that still holds the v1 JSON; older ones go.
    expect(existsSync(join(library, 'profiles/g/v1/characters/knight.png'))).toBe(true)
    json(join(game, '.workbench/settings.json'), { characterDir: 'assets/characters', palette: null, view: 'side' })
    expect(writeProfile(game, 'g', library)).toMatchObject({ status: 'written', version: 3 })
    expect(existsSync(join(library, 'profiles/g/v1'))).toBe(false)
    expect(existsSync(join(library, 'profiles/g/v2/characters/knight.png'))).toBe(true)
  })

  it('gives two assets with the same display name their own picture', () => {
    for (const folder of ['knight', 'knight_2']) {
      const dir = join(game, 'assets/characters', folder)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, '기준그림.png'), png())
      json(join(dir, 'asset.json'), { version: 1, kind: 'character', displayName: '기사', motions: {} })
    }
    writeProfile(game, 'g', library)
    const file = JSON.parse(readFileSync(join(library, 'profiles/g.json'), 'utf8')) as { characters: { name: string; file: string }[] }
    expect(file.characters).toEqual([{ name: '기사', file: 'g/v1/characters/knight.png' }, { name: '기사', file: 'g/v1/characters/knight_2.png' }])
  })
})

describe('installed summary and recovery lines', () => {
  it('reads the registered folder\'s base picture and motions', () => {
    const dir = join(game, 'assets/characters/aixel_1111')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '기준그림.png'), png())
    json(join(dir, 'asset.json'), { version: 1, kind: 'character', motions: { 기준그림: { frameCount: 1, frameWidth: 4, frameHeight: 4 }, idle: { frameCount: 6 } } })
    expect(folderSummary(dir)).toEqual({ base: { path: join(dir, '기준그림.png'), frameWidth: 4, frameHeight: 4, frameCount: 1 },
      motions: [{ name: '기준그림', frames: 1 }, { name: 'idle', frames: 6 }], colors: 0 })
  })

  it('names finished imports with their new version and rolled-back ones with what stayed', () => {
    bundle(A, 3)
    bundle(B, 1)
    installed(A, 3)
    const lines = describeRecovery({ path: game, aixelLibrary: library }, [{ assetId: A, state: 'complete' }, { assetId: B, state: 'restored' }])
    expect(lines).toEqual({ recovered: [{ assetId: A, displayName: '게임 1', exportVersion: 3 }], rolledBack: [{ assetId: B, displayName: '에셋 2', exportVersion: null }] })
  })
})

it('selects only this game’s latest character over the old bundle for lists and notices', () => {
  bundle(A, 1)
  installed(A, 1)
  const raw = JSON.parse(readFileSync(join(library, 'exports', A, 'export.json'), 'utf8'))
  const target = join(library, 'exports-by-game', 'b', A, 'export.json')
  json(target, { ...raw, profile: { gameId: 'a', version: 1 }, targetProfile: { gameId: 'b', version: 1 }, exportVersion: 3 })
  const args = { path: game, aixelLibrary: library }
  const view = (gameId: string) => readLibraryView(args, { gameId })
  expect(view('b')).toMatchObject({ entries: [{ source: { exportVersion: 3 } }], otherProfiles: [] })
  expect(readNotices({ ...args, id: 'b' }).newVersions).toMatchObject([{ assetId: A, latestVersion: 3 }])
  expect(view('a')).toMatchObject({ entries: [{ source: { exportVersion: 1 } }] })
  json(target, { ...raw, targetProfile: { gameId: 'a', version: 1 }, exportVersion: 4 })
  expect(view('b')).toMatchObject({ entries: [{ source: { exportVersion: 1 } }] })
})

it('keeps a single entry per asset when two games and a legacy profile have the same character', () => {
  bundle(A, 5, { gameId: 'a', version: 1 })
  const raw = JSON.parse(readFileSync(join(library, 'exports', A, 'export.json'), 'utf8'))
  for (const [gameId, exportVersion] of [['a', 7], ['b', 6]] as const) {
    json(join(library, 'exports-by-game', gameId, A, 'export.json'), { ...raw, targetProfile: { gameId, version: 1 }, exportVersion })
  }
  const view = (gameId: string) => readLibraryView({ path: game, aixelLibrary: library }, { gameId })
  expect(view('a')).toMatchObject({ entries: [{ source: { exportVersion: 7 } }], otherProfiles: [] })
  expect(view('b')).toMatchObject({ entries: [{ source: { exportVersion: 6 } }], otherProfiles: [] })
  expect(view('c')).toMatchObject({ entries: [], otherProfiles: [{ assetId: A }] })
})
