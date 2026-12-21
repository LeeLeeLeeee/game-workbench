import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, test } from 'vitest'
import { migrationReplay } from '../../src/main/aixel/migrationReplay'
import type { MigrationEntry, MigrationPlan } from '../../src/shared/migration'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

test.skipIf(!existsSync(godot))('migration checks load scenes without running actors and reject broken resources', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workbench-test-replay-'))
  try {
    writeFileSync(join(root, 'project.godot'), 'config_version=5\n[autoload]\nBroken="*res://unrelated.gd"\n')
    writeFileSync(join(root, 'unrelated.gd'), 'extends Node\nvar missing: UnknownAutoloadType\n')
    writeFileSync(join(root, 'actor.gd'), 'extends Node\nvar maze: Node\nfunc _ready():\n    maze.get_child_count()\n')
    writeFileSync(join(root, 'actor.tscn'), '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://actor.gd" id="1"]\n\n[node name="Actor" type="Node"]\nscript = ExtResource("1")\n')
    writeFileSync(join(root, 'broken.tscn'), '[gd_scene format=3]\n[node')
    const entry: MigrationEntry = {
      entryId: 'prop', source: {
        originalPath: 'assets/props/prop', kind: 'prop', name: 'prop', references: [], files: {}, absentPaths: [],
        basis: { checks: [], inputs: [], evidence: [] },
        destination: { mode: 'registered', registeredDir: 'assets/props/prop', makerDir: null }
      },
      status: { state: 'pending' }, assetId: null, prepared: null, comparison: null, registration: null, ownership: null, published: null
    }
    const plan: MigrationPlan = {
      version: 1, planId: 'plan', createdAt: new Date().toISOString(), source: { mode: 'game', root, gameId: 'game' },
      library: { root, libraryId: 'library' }, entries: [entry], retained: []
    }
    mkdirSync(join(root, 'assets/props/prop'), { recursive: true })
    writeFileSync(join(root, 'assets/props/prop/prop.png'), PNG.sync.write(new PNG({ width: 1, height: 1 })))
    entry.registration = { state: 'installed', installedAt: plan.createdAt, transactionId: 'transaction',
      registeredDir: 'assets/props/prop', files: { 'prop.png': 'hash' } }
    const replay = migrationReplay(godot)
    expect(await replay(plan, entry, [{ check: 'game-replay', site: { originalPath: 'assets/props/prop/prop.png' } }]))
      .toMatchObject([{ result: 'same' }])
    expect(existsSync(join(root, '.godot'))).toBe(false)
    const checks = ['actor.tscn', 'broken.tscn'].map(originalPath => ({ check: 'game-replay' as const, site: { originalPath } }))
    const results = await replay(plan, entry, checks)
    expect(results).toMatchObject([
      { originalPath: 'actor.tscn', result: 'same' },
      { originalPath: 'broken.tscn', result: 'unavailable', message: expect.stringMatching(/^[^\r\n]+$/) }
    ])
    expect(existsSync(join(root, '.godot'))).toBe(false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
