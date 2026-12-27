import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { applyAixelImport, planAixelImport } from '../../src/main/assets/aixelImport'
import { setRegisteredAssetMetadata } from '../../src/main/assets/transfer'
import fixture from '../fixtures/aixel-bundle/export.json'
import layout from '../fixtures/aixel-bundle/asset.json'

let root: string, game: string, bundle: string
const name = 'aixel_2vf0nqje8094qauf01sebn48t6'
const installed = () => JSON.parse(readFileSync(join(game, 'assets/characters', name, 'asset.json'), 'utf8'))
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'face-'))
  game = join(root, 'game')
  bundle = join(root, 'bundle')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  cpSync(fileURLToPath(new URL('../fixtures/aixel-bundle', import.meta.url)), bundle, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function portraitBundle() {
  const data = JSON.stringify({ ...layout, portrait: { face: [8, 8, 40, 32], bottom: 62, facing: 'left' } })
  writeFileSync(join(bundle, 'asset.json'), data)
  writeFileSync(join(bundle, 'export.json'), JSON.stringify({ ...fixture, exportVersion: 2,
    files: { ...fixture.files, 'asset.json': createHash('sha256').update(data).digest('hex') } }))
}

function apply(role: 'enemy' | 'portrait') {
  const plan = planAixelImport(bundle, game)
  return applyAixelImport(game, { bundle, planHash: plan.planHash, comparison: plan.comparison, answers: {},
    gameValues: { displayName: '여우', role, gameScale: 0.25 } }).status
}

it('keeps the installed role until the user chooses portrait on update', () => {
  expect(apply('enemy')).toBe('installed')
  portraitBundle()
  expect(planAixelImport(bundle, game)).toMatchObject({ status: 'update', gameKeeps: { role: 'enemy' }, hasHurtboxes: true })
  expect(apply('portrait')).toBe('updated')
  expect(installed()).toMatchObject({ role: 'portrait', gameScale: 1 })
  expect(installed().motions.기준그림.hurtboxes).toBeUndefined()
})

it('drops boxes when changing the installed role', () => {
  expect(apply('enemy')).toBe('installed')
  expect(installed().motions.기준그림.hurtboxes.length).toBeGreaterThan(0)
  expect(setRegisteredAssetMetadata(game, name, { role: 'portrait' })).toEqual({ ok: true })
  expect(installed()).toMatchObject({ role: 'portrait', gameScale: 1 })
  expect(installed().motions.기준그림.hurtboxes).toBeUndefined()
})

it('makes boxes for an enemy even when portrait is suggested', () => {
  portraitBundle()
  expect(planAixelImport(bundle, game).suggested?.role).toBe('portrait')
  expect(apply('enemy')).toBe('installed')
  expect(installed().motions.기준그림.hurtboxes.length).toBeGreaterThan(0)
})
