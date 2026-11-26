import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createEffect, createSkill, listPlayAssets, saveSkill } from '../../src/main/assets/playAssets'
import { importSound } from '../../src/main/assets/sounds'
import { adoptAttempt, applyAttempt, createExperiment, getExperiment, listExperiments, saveRequest, setVerdict } from '../../src/main/gym/experiments'
import { newSkill, TEMPLATES, type PlayBundle } from '../../src/shared/playAssets'
import type { AttemptInput, AttemptResult } from '../../src/shared/experiments'

let game: string, bundle: PlayBundle, id: string
const repo = join(__dirname, '../../..')
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'codex-skills-adopt-'))
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  const idle = PNG.sync.write(new PNG({ width: 8, height: 1 }))
  const manifest = JSON.stringify({ version: 1, motions: { idle: { frameWidth: 1, frameHeight: 1, frameCount: 8 } } })
  for (const actor of ['hero', 'target']) {
    mkdirSync(join(game, 'assets/characters', actor), { recursive: true })
    writeFileSync(join(game, 'assets/characters', actor, 'idle.png'), idle)
    writeFileSync(join(game, 'assets/characters', actor, 'asset.json'), manifest)
  }
  const effect = createEffect(game, { version: 1, id: 'unused', name: '고리', description: '', ...TEMPLATES.ring })
  if (!effect.ok) throw new Error(effect.message)
  const skill = createSkill(game, { ...newSkill('unused', '스킬', 'hero', 'idle', 8, 3, 'melee'),
    effects: [{ effect: effect.id, at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }] })
  if (!skill.ok) throw new Error(skill.message)
  const assets = listPlayAssets(game), saved = assets.skills[0].skill
  if (!saved) throw new Error('bad skill fixture')
  bundle = { skill: saved, effects: assets.effects.flatMap((entry) => entry.effect ? [entry.effect] : []) }
  const made = createExperiment(game, { name: '다듬기', kind: 'staging', targetLabel: '스킬', scene: null, importedFrom: null,
    staging: { bundle, conditions: { target: { name: 'target', motion: 'idle', facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 4172 } } })
  if (!made.ok) throw new Error(made.message)
  id = made.id
  expect(saveRequest(game, repo, id, { want: '정지 늘리기', problem: '', keep: '' }, null).ok).toBe(true)
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

function proposal(changeEffect = false): void {
  const dir = join(game, 'gym/experiments', id, 'attempts/a1')
  const input = JSON.parse(readFileSync(join(dir, 'input.json'), 'utf8')) as AttemptInput
  const next: PlayBundle = { skill: { ...bundle.skill, staging: { ...bundle.skill.staging, hitstop: 120 } },
    effects: bundle.effects.map((effect) => changeEffect && effect.style === 'ring' ? { ...effect, params: { ...effect.params, endRadius: 30 } } : effect) }
  const result: AttemptResult = { version: 1, experiment: id, attempt: 'a1', inputHash: input.inputHash, summary: '정지 늘림', changes: [], bundle: next,
    files: input.staging?.files ?? [], savedAt: new Date().toISOString() }
  writeFileSync(join(dir, 'result.json'), JSON.stringify(result))
  expect(getExperiment(game, repo, id).attempts[0].adoptBlock).toBeNull()
}
const adopt = () => setVerdict(game, repo, id, 'a1', { kind: 'adopt' })
const apply = () => applyAttempt(game, repo, id, 'a1', 'skill', '')

describe('independent skill confirmation on real temporary files', () => {
  it('preserves sounds added after an older proposal, and applies an explicit removal', () => {
    proposal()
    const sound = importSound(game, join(__dirname, 'fixtures/sounds/tone.ogg'))
    if (!sound.ok) throw new Error(sound.message)
    const sounds = [{ sound: sound.id, at: 'hit' as const, frame: 0, when: 'hit' as const, volume: 100 }]
    expect(saveSkill(game, { ...bundle.skill, sounds }).ok).toBe(true)
    expect(adopt().ok).toBe(true); expect(apply().ok).toBe(true)
    expect(listPlayAssets(game).skills[0].skill?.sounds).toEqual(sounds)
    const dir = join(game, 'gym/experiments', id, 'attempts/a1/result.json')
    const result = JSON.parse(readFileSync(dir, 'utf8')) as AttemptResult
    if (!result.bundle) throw new Error('missing bundle')
    result.bundle.skill.sounds = []
    writeFileSync(dir, JSON.stringify(result))
    expect(apply().ok).toBe(true)
    expect(listPlayAssets(game).skills[0].skill?.sounds).toEqual([])
  })
  it('preserves a manually saved field the proposal did not change', () => {
    proposal()
    expect(saveSkill(game, { ...bundle.skill, damage: 7 }).ok).toBe(true)
    expect(adopt().ok).toBe(true); expect(apply().ok).toBe(true)
    expect(listPlayAssets(game).skills[0].skill?.damage).toBe(7)
  })
  it('records one adoption when confirmation is submitted twice', () => {
    proposal(); expect(adopt().ok).toBe(true); expect(adopt().ok).toBe(true)
    expect(getExperiment(game, repo, id).experiment.adoptions).toHaveLength(1)
  })
  it('does not create extra effect copies when confirmation is retried', () => {
    proposal(true); expect(adopt().ok).toBe(true); expect(apply().ok).toBe(true)
    const first = listPlayAssets(game)
    expect(apply().ok).toBe(true)
    expect(listPlayAssets(game).effects).toHaveLength(first.effects.length)
  })
  it('leaves no adopted verdict or orphan effects when target writing fails', () => {
    proposal(true)
    rmSync(join(game, 'assets/skills', bundle.skill.id), { recursive: true })
    const before = listPlayAssets(game).effects.length
    expect(adopt().ok).toBe(true)
    expect(apply().ok).toBe(false)
    expect({ adopted: getExperiment(game, repo, id).experiment.adopted, effects: listPlayAssets(game).effects.length })
      .toEqual({ adopted: null, effects: before })
  })
  it('does not overwrite an existing effect with a colliding display name', () => {
    const collision = createEffect(game, { ...bundle.effects[0], name: '고리 · 다듬기' })
    if (!collision.ok) throw new Error(collision.message)
    const original = readFileSync(join(game, 'assets/effects', collision.id, 'effect.json'), 'utf8')
    proposal(true); expect(adopt().ok).toBe(true); expect(apply().ok).toBe(true)
    expect(readFileSync(join(game, 'assets/effects', collision.id, 'effect.json'), 'utf8')).toBe(original)
    const assets = listPlayAssets(game)
    expect(new Set(assets.effects.map((entry) => entry.id)).size).toBe(assets.effects.length)
    expect(assets.skills[0].skill?.effects[0].effect).not.toBe(collision.id)
  })
  it('writes valid complete JSON when confirmation succeeds', () => {
    proposal(true); expect(adopt().ok).toBe(true); expect(apply().ok).toBe(true)
    const skill = JSON.parse(readFileSync(join(game, 'assets/skills', bundle.skill.id, 'skill.json'), 'utf8')) as PlayBundle['skill']
    expect(skill.staging.hitstop).toBe(120)
    expect(listPlayAssets(game).effects.some((entry) => entry.id === skill.effects[0].effect && entry.effect !== null)).toBe(true)
  })
  it('rejects a syntactically damaged experiment.json without rewriting it', () => {
    const path = join(game, 'gym/experiments', id, 'experiment.json')
    writeFileSync(path, '{ damaged')
    expect(() => getExperiment(game, repo, id)).toThrow()
    expect(adopt().ok).toBe(false)
    expect(readFileSync(path, 'utf8')).toBe('{ damaged')
  })
})

// V3 review P1: 확정 is one call that writes the skill first and records the adoption after it, so an experiment whose
// skill did not change is not recorded as adopted and stays in 할 일 (its state stays review).
describe('확정 writes the skill before it records the adoption', () => {
  const confirm = () => adoptAttempt(game, repo, id, 'a1', true)
  const skillFile = (): string => readFileSync(join(game, 'assets/skills', bundle.skill.id, 'skill.json'), 'utf8')
  const undecided = (): void => {
    const view = getExperiment(game, repo, id)
    expect(view.experiment.adopted).toBeNull()
    expect(view.attempts[0].state).toBe('review')
    expect(listExperiments(game).find((row) => row.id === id)?.state).toBe('review')
  }
  it('does not adopt when the skill file cannot be written, and the skill stays as it was', () => {
    proposal()
    const before = skillFile()
    const folder = join(game, 'assets/skills', bundle.skill.id)
    chmodSync(folder, 0o555)
    try {
      const result = confirm()
      expect(result).toMatchObject({ ok: false })
      if (!result.ok) expect(result.message).toContain('스킬 파일에 반영하지 못해 확정하지 않았습니다')
    } finally { chmodSync(folder, 0o755) }
    expect(skillFile()).toBe(before)
    undecided()
  })
  it('does not adopt when the result cannot be read, and the skill stays as it was', () => {
    proposal()
    const before = skillFile()
    writeFileSync(join(game, 'gym/experiments', id, 'attempts/a1/result.json'), '{')
    expect(confirm().ok).toBe(false)
    expect(skillFile()).toBe(before)
    expect(getExperiment(game, repo, id).experiment.adopted).toBeNull()
  })
  it('does not adopt when the pictures it was made with changed, and the skill stays as it was', () => {
    proposal()
    const before = skillFile()
    writeFileSync(join(game, 'assets/characters/hero/idle.png'), PNG.sync.write(new PNG({ width: 8, height: 2 })))
    expect(confirm().ok).toBe(false)
    expect(skillFile()).toBe(before)
    undecided()
  })
  it('says the skill was written when only the adoption failed, and a second 확정 records it with the same skill', () => {
    proposal()
    const folder = join(game, 'gym/experiments', id)
    chmodSync(folder, 0o555)
    try {
      const result = confirm()
      expect(result).toMatchObject({ ok: false })
      if (!result.ok) expect(result.message).toContain('스킬 파일에는 반영했지만 확정을 기록하지 못했습니다')
    } finally { chmodSync(folder, 0o755) }
    expect(listPlayAssets(game).skills[0].skill?.staging.hitstop).toBe(120)
    undecided()
    const written = skillFile()
    expect(confirm().ok).toBe(true)
    expect(skillFile()).toBe(written)
    expect(getExperiment(game, repo, id).experiment.adoptions).toHaveLength(1)
  })
  it('a second 확정 after a failed adoption reuses the effect copy the first one made (V3 re-review P3)', () => {
    proposal()
    // The result changes the shared ring effect, so 확정 makes a copy of it and points the skill there.
    const file = join(game, 'gym/experiments', id, 'attempts/a1/result.json')
    // (A new-format effect keeps its values in its layers.)
    type Layered = { style: string; params: Record<string, unknown>; layers?: { params: Record<string, unknown> }[] }
    const result = JSON.parse(readFileSync(file, 'utf8')) as { bundle: { effects: Layered[] } }
    const bigger = (params: Record<string, unknown>): Record<string, unknown> => ({ ...params, endRadius: 47 })
    result.bundle.effects = result.bundle.effects.map((effect) => effect.style === 'ring' ? { ...effect, params: bigger(effect.params), layers: effect.layers?.map((layer) => ({ ...layer, params: bigger(layer.params) })) } : effect)
    writeFileSync(file, JSON.stringify(result))
    const folder = join(game, 'gym/experiments', id)
    chmodSync(folder, 0o555)
    try { expect(confirm().ok).toBe(false) } finally { chmodSync(folder, 0o755) }
    const first = listPlayAssets(game)
    const reference = first.skills[0].skill?.effects.map((item) => item.effect)
    expect(first.effects).toHaveLength(2)
    expect(reference?.[0]).not.toBe(bundle.effects[0].id)
    expect(confirm().ok).toBe(true)
    const second = listPlayAssets(game)
    expect(second.effects).toHaveLength(2)
    expect(second.skills[0].skill?.effects.map((item) => item.effect)).toEqual(reference)
    expect(getExperiment(game, repo, id).experiment.adopted).toBe('a1')
  })
  it('records the choice only when there is no skill to write', () => {
    proposal()
    const before = skillFile()
    expect(adoptAttempt(game, repo, id, 'a1', false).ok).toBe(true)
    expect(skillFile()).toBe(before)
    expect(getExperiment(game, repo, id).experiment.adopted).toBe('a1')
  })
})
