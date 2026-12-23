import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it, vi } from 'vitest'
import { saveRegistrationSettings } from '../../src/main/assets/registrationTransaction'
import { readManagedLock } from '../../src/main/aixel/library'
import { createMigration, migrationView, type MigrationCli } from '../../src/main/aixel/migration'
import { migrationReplay, migrationReplaySites } from '../../src/main/aixel/migrationReplay'
import { assetOverview } from '../../src/main/assets/overview'
import { migrationReservation } from '../../src/main/aixel/migrationFiles'
import { saveHand } from '../../src/main/assets/hand'
import { saveHurtboxes } from '../../src/main/assets/hurtboxes'
import { saveItemCombat } from '../../src/main/assets/itemCombat'
import { saveReactions } from '../../src/main/assets/reactions'
import { renameMake } from '../../src/main/maker/management'
import type { MigrationCommandResult, MigrationCompareRequest, MigrationEntry, MigrationEntrySource, MigrationPlan, MigrationPlannedCheck, MigrationPrepareRequest, MigrationReleaseRequest } from '../../src/shared/migration'
import { writeMapOutput, type MapOutput } from '../../src/shared/maker/map'
import { copyRoomExample, floor, lava, legacyRoom, placementPath, registeredRoomPath, roomTiles } from '../fixtures/rooms'

const styleFs = vi.hoisted(() => ({
  afterRead: undefined as ((path: unknown) => void) | undefined,
  beforeRmdir: undefined as ((path: unknown) => void) | undefined
}))
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    readFileSync: (...args: Parameters<typeof fs.readFileSync>) => {
      const result = fs.readFileSync(...args)
      styleFs.afterRead?.(args[0])
      return result
    },
    rmdirSync: (...args: Parameters<typeof fs.rmdirSync>) => {
      styleFs.beforeRmdir?.(args[0])
      return fs.rmdirSync(...args)
    }
  }
})

const ink = { schemaVersion: 1, styleId: 'ink', name: '먹선', description: '', representativeImages: [],
  pixelization: { outline: { mode: 'keep' }, dithering: 'off', edgeMidtones: true }, paletteRef: null, updatedAt: '2026-12-08' }

function styleMigrationFixture() {
  const root = mkdtempSync(join(tmpdir(), 'wb-migration-style-review-'))
  const game = join(root, 'copy')
  const library = { root: join(root, 'library'), libraryId: 'migration-test' }
  const styles = join(library.root, 'styles')
  const current = join(styles, 'ink.json')
  const archive = join(styles, 'ink', 'v1.json')
  const profile = join(library.root, 'profiles', 'copy.json')
  mkdirSync(game)
  mkdirSync(dirname(archive), { recursive: true })
  writeFileSync(join(library.root, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: library.libraryId, name: '작업실', createdAt: '2026-12-08T00:00:00.000Z' }))
  writeFileSync(current, JSON.stringify({ ...ink, version: 2 }))
  writeFileSync(archive, JSON.stringify({ ...ink, version: 1 }))
  saveRegistrationSettings(game, { aixelStyle: { styleId: 'ink', version: 1, name: '먹선' } })
  const cli: MigrationCli = async <T>() => ({ ok: true, value: { retained: [], entries: [] } as T })
  return { root, game, styles, current, archive, profile, copy: { source: { mode: 'game' as const, root: game, gameId: 'copy' }, library },
    migration: createMigration({ cli, replay: async () => [] }),
    clean: () => {
      styleFs.afterRead = undefined
      styleFs.beforeRmdir = undefined
      rmSync(root, { recursive: true, force: true })
    } }
}

describe('aixel migration', () => {
  it('writes the same snapshot of the game style that it validated', async () => {
    const fixture = styleMigrationFixture()
    try {
      styleFs.afterRead = path => {
        if (path !== fixture.archive) return
        styleFs.afterRead = undefined
        saveRegistrationSettings(fixture.game, { aixelStyle: { styleId: 'new', version: 1, name: '새 화풍' } })
      }
      await fixture.migration.survey(fixture.copy)
      expect(JSON.parse(readFileSync(fixture.profile, 'utf8')).styleRef).toEqual({ styleId: 'ink', version: 1 })
    } finally {
      fixture.clean()
    }
  })

  it('can migrate a game copy without its unavailable style after explicit selection', async () => {
    const fixture = styleMigrationFixture()
    try {
      rmSync(fixture.archive)
      await expect(fixture.migration.survey(fixture.copy)).rejects.toThrow('화풍 없이 이전')
      const withoutStyle = { ...fixture.copy, withoutStyle: true as const }
      const plan = await fixture.migration.survey(withoutStyle)
      expect(plan).toHaveProperty('withoutStyle', true)
      await fixture.migration.run(fixture.game, plan.planId, 'execute')
      expect(JSON.parse(readFileSync(fixture.profile, 'utf8')).styleRef).toBeNull()
    } finally {
      fixture.clean()
    }
  })

  it.each(['current', 'archive'] as const)('rejects a style with an invalid %s file', async file => {
    const fixture = styleMigrationFixture()
    try {
      const malformed = file === 'current' ? { updatedAt: undefined } : { paletteRef: { paletteId: '../outside', version: 1 } }
      writeFileSync(fixture[file], JSON.stringify({ ...ink, version: file === 'current' ? 2 : 1, ...malformed }))
      await expect(fixture.migration.survey(fixture.copy)).rejects.toThrow('먹선')
      expect(existsSync(fixture.profile)).toBe(false)
    } finally {
      fixture.clean()
    }
  })

  it('reports an unexpected style lock cleanup failure', async () => {
    const fixture = styleMigrationFixture()
    try {
      styleFs.beforeRmdir = path => {
        if (typeof path === 'string' && path.startsWith(join(fixture.styles, '.lock', String(process.pid)))) {
          throw Object.assign(new Error('잠금 해제에 실패했습니다.'), { code: 'EACCES' })
        }
      }
      await expect(fixture.migration.survey(fixture.copy)).rejects.toThrow('잠금 해제에 실패했습니다.')
    } finally {
      fixture.clean()
    }
  })


  it.each([false, true])('waits for the style lock and verifies the selected archived version (deleted: %s)', async (deleted) => {
    const root = mkdtempSync(join(tmpdir(), 'wb-migration-style-'))
    try {
      const game = join(root, 'copy')
      const library = { root: join(root, 'library'), libraryId: 'migration-test' }
      const styles = join(library.root, 'styles')
      mkdirSync(game)
      mkdirSync(join(styles, 'ink'), { recursive: true })
      writeFileSync(join(library.root, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: library.libraryId, name: '작업실', createdAt: '2026-12-08T00:00:00.000Z' }))
      const profile = join(library.root, 'profiles', 'copy.json')
      writeFileSync(join(styles, 'ink.json'), JSON.stringify({ ...ink, version: 2 }))
      writeFileSync(join(styles, 'ink', 'v1.json'), JSON.stringify({ ...ink, version: 1 }))
      saveRegistrationSettings(game, { aixelStyle: { styleId: 'ink', version: 1, name: '먹선' } })
      const surveyed = vi.fn()
      const cli: MigrationCli = async <T>() => {
        surveyed()
        return { ok: true, value: { retained: [], entries: [] } as T }
      }
      const migration = createMigration({ cli, replay: async () => [] })
      const lock = join(styles, '.lock')
      mkdirSync(join(lock, `${process.pid}-387f2472-a70b-45a2-aabd-07a8a58dd9c1`), { recursive: true })
      const outcome = Promise.allSettled([migration.survey({ source: { mode: 'game', root: game, gameId: 'copy' }, library })])
      try {
        await new Promise(done => setTimeout(done, 120))
        expect.soft(existsSync(profile)).toBe(false)
        expect.soft(surveyed).not.toHaveBeenCalled()
      } finally {
        if (deleted) rmSync(join(styles, 'ink.json'))
        rmSync(lock, { recursive: true })
      }
      const [result] = await outcome
      if (deleted) {
        expect(result).toMatchObject({ status: 'rejected', reason: expect.objectContaining({ message: expect.stringContaining('먹선') }) })
        expect(existsSync(profile)).toBe(false)
      } else {
        expect(result.status).toBe('fulfilled')
        expect(JSON.parse(readFileSync(profile, 'utf8')).styleRef).toEqual({ styleId: 'ink', version: 1 })
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.each([false, true])('replays a room with its own links (empty lower: %s) and still requires the linked tileset', async (emptyLower) => {
    const root = mkdtempSync(join(tmpdir(), 'wb-migration-tileset-'))
    try {
      copyRoomExample(process.cwd(), root)
      const installed = join(registeredRoomPath(root, legacyRoom), 'map.json')
      const work = placementPath(root, legacyRoom)
      mkdirSync(dirname(work), { recursive: true })
      const metadata = join(registeredRoomPath(root, roomTiles), 'tileset.json')
      const tileset = JSON.parse(readFileSync(metadata, 'utf8'))
      const tilesetJson = JSON.stringify({ ...tileset, materials: { upper: floor, lower: lava } })
      writeFileSync(metadata, tilesetJson)
      if (emptyLower) {
        const atlasPath = join(registeredRoomPath(root, roomTiles), 'tiles.png')
        const atlas = PNG.sync.read(readFileSync(atlasPath))
        const clear = new PNG({ width: 16, height: 8 })
        PNG.bitblt(clear, atlas, 0, 0, clear.width, clear.height, 0, 0)
        writeFileSync(atlasPath, PNG.sync.write(atlas))
      }
      const legacy: MapOutput = JSON.parse(readFileSync(installed, 'utf8'))
      const [upper, lower] = legacy.terrains.map(({ color }) => `color:${color}`)
      const placement = writeMapOutput({
        ...legacy,
        terrains: legacy.terrains.map((terrain) => ({ ...terrain, id: `color:${terrain.color}` })),
        terrain: legacy.terrain.map(row => row.map(id => id === floor ? upper : lower)),
        missingTilesets: []
      }, {}, [{ name: roomTiles, upper, lower: emptyLower ? null : lower }])
      writeFileSync(installed, JSON.stringify(placement))
      writeFileSync(work, JSON.stringify(placement))
      const registeredDir = `assets/characters/${roomTiles}`
      const entry: MigrationEntry = {
        entryId: 'tiles', source: {
          originalPath: registeredDir, kind: 'tileset', name: roomTiles, references: [], files: {}, absentPaths: [],
          basis: { checks: [], evidence: [], inputs: [] }, destination: { mode: 'registered', registeredDir, makerDir: null }
        },
        assetId: 'tiles-id', status: { state: 'pending' }, prepared: null, comparison: null, ownership: null, published: null,
        registration: { state: 'installed', installedAt: '2026-12-08T00:00:00.000Z', transactionId: 'install',
          registeredDir, files: { 'tiles.png': 'hash' } }
      }
      const plan: MigrationPlan = {
        version: 1, planId: 'plan', createdAt: '2026-12-08T00:00:00.000Z', source: { mode: 'game', root, gameId: 'copy' },
        library: { root: join(root, 'library'), libraryId: 'library' }, entries: [entry], retained: []
      }
      const godot = join(root, 'godot')
      writeFileSync(godot, '#!/bin/sh\necho WORKBENCH_MIGRATION_REPLAY_STARTED >&2\n', { mode: 0o755 })
      const replay = migrationReplay(godot)
      const roomChecks = migrationReplaySites(plan, entry)
      const ownCheck: MigrationPlannedCheck = { check: 'game-replay', site: { originalPath: registeredDir } }
      expect(roomChecks.map(({ check }) => check)).toEqual(['room-replay', 'room-replay'])
      expect(await replay(plan, entry, [...roomChecks, ownCheck])).toMatchObject([
        { result: 'same' }, { result: 'same' }, { result: 'same' }
      ])

      rmSync(metadata)
      expect(await replay(plan, entry, roomChecks)).toMatchObject([
        { result: 'unavailable', message: expect.stringContaining(roomTiles) },
        { result: 'unavailable', message: expect.stringContaining(roomTiles) }
      ])

      writeFileSync(metadata, tilesetJson)
      for (const file of [installed, work]) writeFileSync(file, JSON.stringify({ ...placement, tilesets: [] }))
      expect(migrationReplaySites(plan, entry)).toEqual([])
      expect(await replay(plan, entry, [ownCheck])).toMatchObject([{ result: 'same' }])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('finds terrain references in both the room in production and the registered room', () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-migration-replay-'))
    try {
      const made = 'art/make/marsh/05-map'
      const installed = 'assets/characters/bridge'
      mkdirSync(join(root, made), { recursive: true })
      mkdirSync(join(root, installed), { recursive: true })
      const plan: MigrationPlan = {
        version: 1, planId: 'plan', createdAt: '2026-12-08T00:00:00.000Z', source: { mode: 'game', root, gameId: 'copy' },
        library: { root: join(root, 'library'), libraryId: 'library' }, entries: [], retained: []
      }
      const entry: MigrationEntry = {
        entryId: 'entry', source: {
          originalPath: 'assets/characters/stone', kind: 'material', name: '돌', references: [], files: {}, absentPaths: [],
          basis: { checks: [], evidence: [], inputs: [] },
          destination: { mode: 'registered', registeredDir: 'assets/characters/stone', makerDir: null }
        }, assetId: 'stone-id', status: { state: 'pending' }, prepared: null, comparison: null,
        registration: null, ownership: null, published: null
      }
      writeFileSync(join(root, made, 'placement.json'), JSON.stringify({ terrains: [{ id: 'mud', material: 'stone' }] }))
      writeFileSync(join(root, installed, 'map.json'), JSON.stringify({ terrains: [{ id: 'aixel:library/stone-id' }] }))
      expect(migrationReplaySites(plan, entry)).toEqual(expect.arrayContaining([
        { check: 'room-replay', site: { originalPath: installed + '/map.json' } },
        { check: 'room-replay', site: { originalPath: made + '/placement.json' } }
      ]))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('prepares the character an item is held by, and materials, before the entries that link to them', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-migration-order-'))
    try {
      const library = { root: join(root, 'library'), libraryId: 'migration-test' }
      const game = join(root, 'copy')
      mkdirSync(game, { recursive: true })
      mkdirSync(library.root)
      writeFileSync(join(library.root, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: library.libraryId, name: '작업실', createdAt: '2026-12-08T00:00:00.000Z' }))
      const source = (name: string, kind: MigrationEntrySource['kind'], links: string[] = []): MigrationEntrySource => ({
        originalPath: `assets/characters/${name}`, name, kind, files: {}, absentPaths: [],
        references: links.map(value => ({ file: `assets/characters/${name}/item.json`, kind: 'asset' as const, value })),
        destination: { mode: 'registered', registeredDir: `assets/characters/${name}`, makerDir: `art/make/${name}` },
        basis: { inputs: [], evidence: [], checks: [] }
      })
      const sources = [source('sword', 'item', ['hero']), source('tiles', 'tileset', ['stone']), source('bricks', 'wall'), source('hero', 'character'), source('stone', 'material')]
      const prepared: string[] = []
      const cli: MigrationCli = async <T>(command: Parameters<MigrationCli>[0], _library: string, request: object): Promise<MigrationCommandResult<T>> => {
        if (command === 'survey') return { ok: true, value: { retained: [], entries: sources.map(item => ({ source: item, status: { state: 'pending' } })) } as T }
        if (command === 'prepare') prepared.push((request as MigrationPrepareRequest).source.name)
        if (command === 'release') return { ok: true, value: null as T }
        return { ok: false, deferred: { state: 'deferred', step: 'prepare', reason: 'missing-source', message: '시험', fix: '시험' } }
      }
      const migration = createMigration({ cli, replay: async () => [] })
      const plan = await migration.survey({ source: { mode: 'game', root: game, gameId: 'copy' }, library })
      expect(plan.entries.map(entry => [entry.source.kind, entry.status.state])).toEqual([['item', 'pending'], ['tileset', 'pending'], ['wall', 'pending'], ['character', 'pending'], ['material', 'pending']])
      await migration.run(game, plan.planId, 'execute')
      expect(prepared).toEqual(['hero', 'stone', 'sword', 'tiles', 'bricks'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('replaces the survey checks when a hand edit is chosen and leaves a draft ownership record', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-migration-unit-'))
    try {
      const maker = 'art/make/sword'
      const library = { root: join(root, 'library'), libraryId: 'migration-test' }
      const date = '2026-12-08T00:00:00.000Z'
      const game = join(root, 'copy')
      mkdirSync(join(game, maker), { recursive: true })
      writeFileSync(join(game, maker, '_display.json'), JSON.stringify({ name: '손질한 검' }))
      mkdirSync(library.root)
      writeFileSync(join(library.root, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: library.libraryId, name: '작업실', createdAt: date }))
      const first = `${maker}/first.aseprite`
      const last = `${maker}/last.aseprite`
      const source: MigrationEntrySource = {
        originalPath: maker, name: '검', kind: 'item', files: {}, absentPaths: [], references: [],
        destination: { mode: 'draft', makerDir: maker }, basis: {
          inputs: [], evidence: [], checks: [{ check: 'pixels', site: { originalPath: first } }]
        }
      }
      const replacement = { ...source.basis, checks: [{ check: 'pixels' as const, site: { originalPath: last } }] }
      const prepared = { preparedAt: date, heads: [], bundle: null, lastEdit: last, basis: replacement }
      const calls: string[] = []
      const cli: MigrationCli = async <T>(command: Parameters<MigrationCli>[0], _library: string, request: object): Promise<MigrationCommandResult<T>> => {
        calls.push(command)
        const ok = (value: unknown) => ({ ok: true as const, value: value as T })
        switch (command) {
          case 'survey': return ok({ retained: [], entries: [{ source, status: {
            state: 'deferred', step: 'prepare', reason: 'comparison-differs', candidates: [first, last],
            message: '손질본이 둘입니다.', fix: '하나를 고르세요.'
          } }] })
          case 'prepare':
            expect((request as MigrationPrepareRequest).recheck?.lastEdit).toBe(last)
            expect(migrationReservation(game, { maker })).toBe(true)
            return ok(prepared)
          case 'compare':
            expect((request as MigrationCompareRequest).source.basis).toEqual(replacement)
            return ok({ checkedAt: date, prepared: { heads: [], bundleFiles: null },
              results: [{ check: 'pixels', originalPath: last, result: 'same' }] })
          case 'release':
            expect((request as MigrationReleaseRequest).outcome).toBe('complete')
            return ok(null)
          case 'publish': throw new Error('Drafts have no bundle.')
        }
      }
      const migration = createMigration({ cli, replay: async () => { throw new Error('Drafts have no game playback.') } })
      const plan = await migration.survey({ source: { mode: 'game', root: game, gameId: 'copy' }, library })
      expect(migrationView(plan, false).counts).toMatchObject({ total: 1, deferred: 1 })
      const [{ entryId }] = plan.entries
      // s2-F12 (W99): 「다시 조사」 only surveys again and queues the entry; nothing moves until 「옮기기」.
      const queued = await migration.run(game, plan.planId, 'recheck', [{ entryId, lastEdit: last }])
      expect(queued.entries[0].status).toEqual({ state: 'pending' })
      expect(calls).toEqual(['survey', 'survey'])
      expect(readManagedLock(game, 'sword')).toBeNull()
      // Review b1: while it waits, the entry keeps what it was held for, and its pick can be changed again.
      expect(queued.entries[0]).toMatchObject({ queuedFrom: { state: 'deferred', reason: 'comparison-differs', candidates: [first, last] }, recheck: { lastEdit: last } })
      const changed = await migration.run(game, plan.planId, 'recheck', [{ entryId, lastEdit: first }])
      expect(changed.entries[0]).toMatchObject({ status: { state: 'pending' }, recheck: { lastEdit: first } })
      await migration.run(game, plan.planId, 'recheck', [{ entryId, lastEdit: last }])
      expect(calls).toEqual(['survey', 'survey', 'survey', 'survey'])
      const result = await migration.run(game, plan.planId, 'execute')
      expect(migrationView(result, false).counts).toMatchObject({ total: 1, deferred: 0, complete: 1 })
      expect(readManagedLock(game, 'sword')).toMatchObject({ state: 'draft', assetId: result.entries[0].assetId, entryId, planId: plan.planId })
      expect(migrationReservation(game, { maker })).toBe(false)
      expect(assetOverview('copy', game, () => null).makes).toMatchObject([
        { char: 'sword', title: '손질한 검', state: 'moved', task: expect.stringContaining('aixel') }
      ])
      expect(calls).toEqual(['survey', 'survey', 'survey', 'survey', 'prepare', 'compare', 'release'])
      expect(result.entries[0]).not.toHaveProperty('queuedFrom')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('drops an entry 「다시 조사」 queued, before 「옮기기」 (review b1)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-migration-unit-'))
    try {
      const maker = 'art/make/sword'
      const library = { root: join(root, 'library'), libraryId: 'migration-test' }
      const game = join(root, 'copy')
      mkdirSync(join(game, maker), { recursive: true })
      mkdirSync(library.root)
      writeFileSync(join(library.root, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: library.libraryId, name: '작업실', createdAt: '2026-12-08T00:00:00.000Z' }))
      const first = `${maker}/first.aseprite`
      const last = `${maker}/last.aseprite`
      const source: MigrationEntrySource = {
        originalPath: maker, name: '검', kind: 'item', files: {}, absentPaths: [], references: [],
        destination: { mode: 'draft', makerDir: maker }, basis: { inputs: [], evidence: [], checks: [] }
      }
      const cli: MigrationCli = async <T>(command: Parameters<MigrationCli>[0]): Promise<MigrationCommandResult<T>> => {
        if (command === 'survey') return { ok: true, value: { retained: [], entries: [{ source, status: {
          state: 'deferred', step: 'prepare', reason: 'comparison-differs', candidates: [first, last], message: '손질본이 둘입니다.', fix: '하나를 고르세요.'
        } }] } as T }
        if (command === 'release') return { ok: true, value: null as T }
        throw new Error(`no ${command} before 옮기기`)
      }
      const migration = createMigration({ cli, replay: async () => { throw new Error('no playback') } })
      const plan = await migration.survey({ source: { mode: 'game', root: game, gameId: 'copy' }, library })
      const [{ entryId }] = plan.entries
      await migration.run(game, plan.planId, 'recheck', [{ entryId, lastEdit: last }])
      expect(migrationReservation(game, { maker })).toBe(true)
      // While it waits, nothing of the asset is changed under it.
      mkdirSync(join(game, 'assets/characters/sword'), { recursive: true })
      saveRegistrationSettings(game, { characterDir: 'assets/characters' })
      const asset = join(game, 'assets/characters/sword/asset.json')
      writeFileSync(asset, JSON.stringify({ version: 1, motions: { idle: { frameWidth: 8, frameHeight: 8, frameCount: 1, fps: 1 } } }))
      const before = readFileSync(asset, 'utf8')
      const busy = expect.stringContaining('일괄 이전 진행 중')
      for (const save of [() => saveHand(game, 'sword', 'idle', null), () => saveHurtboxes(game, 'sword', 'idle', []),
        () => saveItemCombat(game, 'sword', { damage: { add: 0, multiply: 1 }, skills: [] }), () => saveReactions(game, 'sword', {})]) {
        expect(save()).toEqual({ ok: false, message: busy })
      }
      expect(renameMake(game, 'sword', '새 검')).toMatchObject({ ok: false, problems: [{ message: busy }] })
      expect(readFileSync(asset, 'utf8')).toBe(before)
      const dropped = await migration.run(game, plan.planId, 'abandon', [], entryId)
      expect(dropped.entries[0].abandonedAt).toEqual(expect.any(String))
      expect(migrationReservation(game, { maker })).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
