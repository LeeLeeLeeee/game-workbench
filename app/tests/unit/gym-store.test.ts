import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gymCodeHash } from '../../src/main/gym/codeHash'
import { loadItem, projectHasGymState, readAddonInfo } from '../../src/main/gym/item'
import {
  isRunResult,
  listItemNames,
  listRunMetas,
  listSavedInputs,
  listSessions,
  nextInputName,
  paths,
  readGymJudgments,
  readRunResult,
  runId,
  sessionId,
  sessionStartIso,
  snapshotFile,
  upsertGymJudgment,
  writableRunResult
} from '../../src/main/gym/store'
import { fingerprint } from '../../src/main/gym/tscn'
import { ensureWorkbenchDir, judgmentsPath, writeJsonAtomic } from '../../src/main/workbench'
import type { RunMeta, SavedInput } from '../../src/shared/types'

const fixtures = join(__dirname, 'fixtures', 'gym')
let game = ''

function put(rel: string, text: string): void {
  mkdirSync(join(game, rel, '..'), { recursive: true })
  writeFileSync(join(game, rel), text)
}

function savedInput(name: string, fp: string): SavedInput {
  return {
    version: 1,
    item: 'coyote_time',
    fps: 60,
    seed: 1234,
    frames: 108,
    actions: ['jump'],
    presses: [['jump', 98, 101]],
    name,
    savedFrom: { session: '20261031-140200', attempt: 2 },
    fingerprint: fp,
    savedAt: '2026-10-31T05:05:00.000Z'
  }
}

function meta(id: string, at: string, extra: Partial<RunMeta> = {}): RunMeta {
  return {
    version: 1,
    runId: id,
    item: 'coyote_time',
    input: 'coyote_time-1',
    kind: 'auto',
    at,
    outcome: 'fail',
    judgeFrame: 101,
    error: null,
    log: [],
    pairId: null,
    fingerprint: 'x',
    ...extra
  }
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-gym-'))
  put('gym/coyote_time.tscn', readFileSync(join(fixtures, 'coyote_time.tscn'), 'utf8'))
  put('gym/coyote_time.gd', readFileSync(join(fixtures, 'coyote_time.gd'), 'utf8'))
  put('maps/ledge_small.tscn', readFileSync(join(fixtures, 'ledge_small.tscn'), 'utf8'))
  put('gym/wall_slide.tscn', readFileSync(join(fixtures, 'template_item.tscn'), 'utf8'))
  put('gym/wall_slide.gd', readFileSync(join(fixtures, 'template_item.gd'), 'utf8'))
  put('gym/sub/ignored.tscn', '')
})

afterEach(() => {
  rmSync(game, { recursive: true, force: true })
})

describe('items', () => {
  it('lists top-level gym/*.tscn only', async () => {
    expect(await listItemNames(game)).toEqual(['coyote_time', 'wall_slide'])
  })

  it('loads a configured item with fingerprint over item + map text', async () => {
    const def = await loadItem(game, 'coyote_time')
    expect(def).not.toBeNull()
    expect(def?.hasJudge).toBe(true)
    expect(def?.configured).toBe(true)
    expect(def?.scriptRel).toBe('gym/coyote_time.gd')
    expect(def?.mapDescription).toBe('발판 끝이 있는 작은 맵')
    expect(def?.fingerprint).toBe(
      fingerprint(readFileSync(join(game, 'gym/coyote_time.tscn'), 'utf8'), readFileSync(join(game, 'maps/ledge_small.tscn'), 'utf8'))
    )
  })

  it('changes the fingerprint when the map changes', async () => {
    const before = (await loadItem(game, 'coyote_time'))?.fingerprint
    put('maps/ledge_small.tscn', '[gd_scene format=3]\n\n[node name="ledge_small" type="Node2D"]\n')
    expect((await loadItem(game, 'coyote_time'))?.fingerprint).not.toBe(before)
  })

  it('loads a template item as not configured and without judge', async () => {
    const def = await loadItem(game, 'wall_slide')
    expect(def?.configured).toBe(false)
    expect(def?.hasJudge).toBe(false)
    expect(await loadItem(game, 'missing')).toBeNull()
  })

  it('takes placement from the map when the item has none', async () => {
    put('gym/enemy_chase.tscn', readFileSync(join(fixtures, 'enemy_chase.tscn'), 'utf8'))
    put('maps/maze_small.tscn', readFileSync(join(fixtures, 'maze_small.tscn'), 'utf8'))
    const def = await loadItem(game, 'enemy_chase')
    expect(def?.configured).toBe(true)
    expect(def?.placement.map((a) => a.name)).toEqual(['Enemy', 'Hero'])
  })

  it('greps project scripts for gym_state(), skipping addons', async () => {
    expect(await projectHasGymState(game)).toBe(false)
    put('addons/gym/gym_item.gd', 'func gym_state():\n\tpass\n')
    expect(await projectHasGymState(game)).toBe(false)
    put('actors/hero.gd', 'extends CharacterBody2D\nfunc gym_state() -> Dictionary:\n\treturn {}\n')
    expect(await projectHasGymState(game)).toBe(true)
  })

  it('checks add-on presence and version', async () => {
    expect(await readAddonInfo(game)).toEqual({ present: false, version: null })
    const project = readFileSync(join(fixtures, 'project.godot'), 'utf8')
    put('project.godot', project)
    put('addons/gym/plugin.cfg', '[plugin]\n')
    put('addons/gym/plugin.gd', 'extends EditorPlugin\n')
    put('addons/gym/gym.gd', 'extends Node\nconst VERSION := "0.1.0"\n')
    expect(await readAddonInfo(game)).toEqual({ present: false, version: '0.1.0' })
    put('project.godot', project + '\n[editor_plugins]\nenabled=PackedStringArray("res://addons/gym/plugin.cfg")\n')
    expect(await readAddonInfo(game)).toEqual({ present: true, version: '0.1.0' })
  })
})

describe('saved inputs', () => {
  it('lists <item>-<n>.json in n order and picks the next n', async () => {
    expect(await nextInputName(game, 'coyote_time')).toBe('coyote_time-1')
    await writeJsonAtomic(paths.input(game, 'coyote_time-10'), savedInput('coyote_time-10', 'a'))
    await writeJsonAtomic(paths.input(game, 'coyote_time-2'), savedInput('coyote_time-2', 'a'))
    await writeJsonAtomic(paths.input(game, 'coyote-1'), savedInput('coyote-1', 'a'))
    put('gym/inputs/coyote_time-3.json', '{ broken')
    expect((await listSavedInputs(game, 'coyote_time')).map((i) => i.name)).toEqual(['coyote_time-2', 'coyote_time-10'])
    expect(await nextInputName(game, 'coyote_time')).toBe('coyote_time-11')
    expect(readFileSync(paths.input(game, 'coyote_time-2'), 'utf8')).toMatch(/^\{\n {2}"version": 1,/)
  })

  it('never reuses the name of a deleted input that has runs', async () => {
    await writeJsonAtomic(paths.input(game, 'coyote_time-1'), savedInput('coyote_time-1', 'a'))
    await writeJsonAtomic(paths.runMeta(game, 'coyote_time', 'r2'), meta('r2', '2026-10-31T05:05:00.000Z', { input: 'coyote_time-2' }))
    expect(await nextInputName(game, 'coyote_time')).toBe('coyote_time-3')
  })
})

describe('sessions', () => {
  it('formats ids and reads the newest session with attempts first', async () => {
    const d = new Date(2026, 9, 31, 14, 2, 5, 7)
    expect(sessionId(d)).toBe('20261031-140205')
    expect(runId(d, null)).toBe('20261031-140205-007-noinput')
    expect(runId(d, 'coyote_time-1')).toBe('20261031-140205-007-coyote_time-1')
    expect(new Date(sessionStartIso('20261031-140205')).getTime()).toBe(new Date(2026, 9, 31, 14, 2, 5).getTime())

    const attempt = readFileSync(join(fixtures, 'attempt-2.json'), 'utf8')
    put('.workbench/attempts/coyote_time/20261031-140200/attempt-2.json', attempt)
    put('.workbench/attempts/coyote_time/20261031-140200/attempt-1.json', attempt.replace('"attempt": 2', '"attempt": 1'))
    mkdirSync(join(game, '.workbench/attempts/coyote_time/20261031-150000'), { recursive: true })
    const sessions = await listSessions(game, 'coyote_time')
    expect(sessions.map((s) => s.session)).toEqual(['20261031-140200'])
    expect(sessions[0].attempts.map((a) => a.attempt)).toEqual([1, 2])
  })
})

describe('runs', () => {
  it('lists sidecars newest first and reads valid results only', async () => {
    await writeJsonAtomic(paths.runMeta(game, 'coyote_time', 'r1'), meta('r1', '2026-10-31T05:05:00.000Z'))
    await writeJsonAtomic(paths.runMeta(game, 'coyote_time', 'r2'), meta('r2', '2026-10-31T05:20:00.000Z'))
    put('.workbench/runs/coyote_time/r1.json', readFileSync(join(fixtures, 'run-fail.json'), 'utf8'))
    put('.workbench/runs/coyote_time/r2.json', '{"version": 1}')
    expect((await listRunMetas(game, 'coyote_time')).map((m) => m.runId)).toEqual(['r2', 'r1'])
    expect((await readRunResult(game, 'coyote_time', 'r1'))?.judgeFrame).toBe(101)
    expect(await readRunResult(game, 'coyote_time', 'r2')).toBeNull()
  })

  it('validates failure fields and restricts snapshots and result writes to regular files in the run', async () => {
    const scene = 'coyote_time'
    const id = '20261031-140200-001-coyote_time-1'
    const snap = `.workbench/runs/${scene}/${id}.frames/100-deadbeef0012.png`
    const run = JSON.parse(readFileSync(join(fixtures, 'run-fail.json'), 'utf8'))
    const evidence = { ...run, failedFrame: 101, expected: { velocity_y: { op: '<', value: 0 } }, actual: { velocity_y: 160, missing: null }, snapshotPath: snap }
    expect(isRunResult(evidence)).toBe(true)
    expect(isRunResult({ ...evidence, verdict: 'pass' })).toBe(false)
    expect(isRunResult({ ...evidence, failedFrame: run.frames })).toBe(false)
    expect(isRunResult({ ...evidence, expected: { velocity_y: { op: '<', value: false } } })).toBe(false)
    expect(isRunResult({ ...evidence, snapshotPath: snap.replace('100-', '../100-') })).toBe(false)
    put(snap, 'image')
    const realSnap = await snapshotFile(game, scene, id, snap)
    expect(realSnap && readFileSync(realSnap, 'utf8')).toBe('image')
    expect(await snapshotFile(game, scene, id.replace('001', '002'), snap)).toBeNull()
    const result = paths.runResult(game, scene, id)
    symlinkSync(join(game, snap), result)
    expect(await writableRunResult(game, scene, id, snap)).toBeNull()
    rmSync(result)
    writeFileSync(result, JSON.stringify(evidence))
    const realResult = await writableRunResult(game, scene, id, snap)
    expect(realResult && JSON.parse(readFileSync(realResult, 'utf8'))).toEqual(evidence)
    rmSync(join(game, snap))
    symlinkSync(result, join(game, snap))
    expect(await snapshotFile(game, scene, id, snap)).toBeNull()
    expect(await snapshotFile(game, scene, id, snap, true)).toBeNull()
  })

  it('hashes game script contents and paths separately from maps and generated files', async () => {
    const before = await gymCodeHash(game)
    for (const dir of ['.godot', '.workbench', 'addons', 'node_modules']) put(`${dir}/generated.gd`, 'new script')
    put('maps/ledge_small.tscn', 'new map')
    expect(await gymCodeHash(game)).toBe(before)
    put('actors/hero.gd', 'extends CharacterBody2D')
    const hero = await gymCodeHash(game)
    expect(hero).not.toBe(before)
    rmSync(join(game, 'actors/hero.gd'))
    put('actors/renamed.gd', 'extends CharacterBody2D')
    expect(await gymCodeHash(game)).not.toBe(hero)
  })

  it('creates .workbench/.gitignore once', () => {
    ensureWorkbenchDir(game)
    expect(readFileSync(join(game, '.workbench/.gitignore'), 'utf8')).toBe('runs/\nattempts/\n')
    writeFileSync(join(game, '.workbench/.gitignore'), 'custom\n')
    ensureWorkbenchDir(game)
    expect(readFileSync(join(game, '.workbench/.gitignore'), 'utf8')).toBe('custom\n')
  })
})

describe('gym judgments', () => {
  it('keeps one entry per session and every other key of judgments.json', async () => {
    put('.workbench/judgments.json', JSON.stringify({ version: 1, assets: { 'knight/walk': { verdict: 'fix' } }, fps: { 'knight/walk': 8 }, gym: {} }))
    await upsertGymJudgment(game, 'coyote_time', 's1', 'fix', '', '2026-10-31T05:02:00.000Z')
    await upsertGymJudgment(game, 'coyote_time', 's1', 'fix', '떨어지고', '2026-10-31T05:03:00.000Z')
    let list = await readGymJudgments(game, 'coyote_time')
    expect(list).toEqual([{ at: '2026-10-31T05:02:00.000Z', session: 's1', verdict: 'fix', memo: '떨어지고' }])
    await upsertGymJudgment(game, 'coyote_time', 's1', 'good', '떨어지고', '2026-10-31T05:04:00.000Z')
    await upsertGymJudgment(game, 'coyote_time', 's2', null, 'memo', '2026-10-31T06:00:00.000Z')
    list = await readGymJudgments(game, 'coyote_time')
    expect(list.map((j) => [j.session, j.verdict, j.at])).toEqual([
      ['s1', 'good', '2026-10-31T05:04:00.000Z'],
      ['s2', null, '2026-10-31T06:00:00.000Z']
    ])
    const file = JSON.parse(readFileSync(judgmentsPath(game), 'utf8')) as Record<string, unknown>
    expect(file.assets).toEqual({ 'knight/walk': { verdict: 'fix' } })
    expect(file.fps).toEqual({ 'knight/walk': 8 })
  })

  it('throws on an unreadable judgments.json instead of showing no verdict', async () => {
    put('.workbench/judgments.json', '<<<<<<< HEAD')
    await expect(readGymJudgments(game, 'coyote_time')).rejects.toThrow()
  })

  it('creates judgments.json when missing', async () => {
    await upsertGymJudgment(game, 'coyote_time', 's1', 'good', '', '2026-10-31T05:02:00.000Z')
    expect(existsSync(judgmentsPath(game))).toBe(true)
    expect(await readGymJudgments(game, 'coyote_time')).toHaveLength(1)
  })
})
