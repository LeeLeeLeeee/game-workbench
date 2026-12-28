import { createHash } from 'node:crypto'
import { fixturePng } from '../fixtures/png'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEffect, createSkill, deleteEffect, listPlayAssets } from '../../src/main/assets/playAssets'
import * as workbench from '../../src/main/workbench'
import { listCharacters } from '../../src/main/assets/scan'
import {
  dustAt, mergeSkillChanges, newEffectLayer, newSkill, parseEffect, parseSkill, playWindows, skillDeliveryConflict, skillIssues, sparksAt, TEMPLATES, withDelivery, withEffectLayers, type EffectFile, type SheetSpec, type SkillFile
} from '../../src/shared/playAssets'

import { DEFAULT_DELIVERY } from '../../src/shared/arena'
import { DEFAULT_COMBAT } from '../../src/shared/combat'

const ring: EffectFile = { version: 1, id: 'ring-1', name: '고리', description: '', ...TEMPLATES.ring }
const dust: EffectFile = { version: 1, id: 'dust-1', name: '먼지', description: '', ...TEMPLATES.dust }
const trail: EffectFile = { version: 1, id: 'trail-1', name: '잔상', description: '', ...TEMPLATES.trail }
const effects = new Map([ring, dust, trail].map((effect) => [effect.id, effect]))

describe('effect and skill files', () => {
  it('rejects out-of-range values instead of clamping them', () => {
    expect(parseEffect(ring).ok).toBe(true)
    const bad = parseEffect({ ...ring, params: { ...TEMPLATES.ring.params, lifeMs: 99999, color: 'red' } })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.problems.join(' ')).toMatch(/lifeMs.*color|color.*lifeMs/s)
    expect(parseEffect({ ...ring, id: '../x' }).ok).toBe(false)
    const skill = newSkill('skill-1', '내려찍기', 'slime', 'attack', 8, 4)
    expect(parseSkill(skill).ok).toBe(true)
    expect(parseSkill({ ...skill, activeStart: 6 }).ok).toBe(false) // activeStart ≤ hitFrame ≤ activeEnd
  })

  it('uses the game default for an omitted effect flip', () => {
    const skill = newSkill('skill-1', 's', 'bat', 'attack', 8, 4)
    const effect = { effect: 'ring-1', at: 'start', frame: 0, when: 'always', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 1 }
    expect(parseSkill({ ...skill, effects: [effect, { ...effect, flip: false }] })).toMatchObject({
      ok: true, value: { effects: [{ flip: true }, { flip: false }] }
    })
  })

  it('resets delivery on a v2 way change and keeps values for the same way or a v1 conversion', () => {
    const legacy = newSkill('skill-1', 's', 'bat', 'attack', 8, 4)
    const settings = { ...DEFAULT_DELIVERY, kind: 'area' as const, radius: 42, lifetimeMs: 40 }
    const v1 = { ...legacy, combat: { ...DEFAULT_COMBAT, stunMs: 720, delivery: settings } }
    const area = withDelivery(v1, 'area')
    const areaFields = { kind: 'area', radius: 42, lifetimeMs: 40 }
    expect(area.combat?.delivery).toEqual(areaFields)
    expect(withDelivery(area, 'area').combat?.delivery).toEqual(areaFields)
    expect(withDelivery(area, 'projectile').combat).toMatchObject({
      stunMs: 720, delivery: { kind: 'projectile', speed: 160, radius: 6, lifetimeMs: 1600, pierce: false }
    })
  })

  it('merges an attack kind, its settings and its boxes as one when both sides changed the boxes for different kinds', () => {
    const melee = withDelivery(newSkill('skill-1', 's', 'bat', 'attack', 8, 4, 'melee'), 'melee')
    const projectile = withDelivery(melee, 'projectile')
    const wider = { ...melee, hitboxes: melee.hitboxes!.map((entry) => ({ ...entry, box: { ...entry.box, width: entry.box.width + 2 } })), combat: { ...melee.combat!, stunMs: 333 } }
    // The preview (SkillSheet) and 확정 (main) both merge with mergeSkillChanges, so they show and write the same skill.
    expect(skillDeliveryConflict(melee, projectile, wider)).toBe(true)
    const merged = mergeSkillChanges(melee, projectile, wider)
    expect(merged.combat?.delivery?.kind).toBe('projectile')
    expect(merged.hitboxes).toEqual([])
    expect(merged.combat?.stunMs).toBe(333)
    expect(parseSkill(merged)).toMatchObject({ ok: true })
    // Changes within one attack kind still merge field by field.
    const longer = { ...melee, combat: { ...melee.combat!, stunMs: 500 } }
    expect(skillDeliveryConflict(melee, longer, wider)).toBe(false)
    expect(mergeSkillChanges(melee, longer, wider).hitboxes).toEqual(wider.hitboxes)
  })

  it('reports missing effects, wrong attach points, frames beyond the motion and hit-only effects before contact', () => {
    const skill: SkillFile = { ...newSkill('skill-1', 's', 'bat', 'attack', 8, 4), effects: [
      { effect: 'gone', at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false },
      { effect: 'trail-1', at: 'start', frame: 0, when: 'always', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false },
      { effect: 'dust-1', at: 'frame', frame: 9, when: 'always', attach: 'ground', offsetX: 0, offsetY: 0, scale: 1, flip: false },
      { effect: 'ring-1', at: 'frame', frame: 1, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }
    ] }
    const issues = skillIssues(skill, 8, effects)
    expect(issues).toHaveLength(4)
    expect(issues[0]).toContain('gone')
    expect(issues[1]).toContain('잔상')
    expect(issues[2]).toContain('프레임 10')
    expect(issues[3]).toContain('맞는 순간 이후')
  })

  it('times effects on animation time: variable frame durations, held during the hit-stop, hit-only skipped on a miss', () => {
    const durations = [100, 60, 140, 80]
    const skill: SkillFile = { ...newSkill('skill-1', 's', 'bat', 'attack', 4, 2), effects: [
      { effect: 'trail-1', at: 'start', frame: 0, when: 'always', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 1, flip: false },
      { effect: 'dust-1', at: 'frame', frame: 3, when: 'always', attach: 'ground', offsetX: 0, offsetY: 0, scale: 1, flip: false },
      { effect: 'ring-1', at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }
    ] }
    const hit = playWindows(skill, effects, durations, 50, true)
    const [t, d, r] = hit
    expect(t.t0).toBe(0)
    expect(t.t1).toBe(420 + 50) // lives past the 160ms contact, so the 50ms stop is added
    expect(r.t0).toBe(160) // contact: starts at the stop, its age stays 0 until the stop ends
    expect(r.t1).toBe(160 + 50 + 220)
    const delayed = playWindows({ ...skill, effects: [{ ...r.ref, delayMs: 30 }] }, effects, durations, 50, true)
    expect(delayed[0]).toMatchObject({ t0: 190, t1: 410 })
    expect(d.startBase).toBe(300)
    expect(d.t0).toBe(350) // frame 4 begins after the 50ms stop in real time
    const miss = playWindows(skill, effects, durations, 50, false)
    expect(miss.map((w) => w.effect.id)).toEqual(['trail-1', 'dust-1'])
    expect(miss[1].t0).toBe(300) // no stop on a miss
  })

  it('draws the same dust and sparks for the same seed and age without Math.random; dust starts on the floor', () => {
    const random = vi.spyOn(Math, 'random')
    const sparks = TEMPLATES.sparks.style === 'sparks' ? TEMPLATES.sparks.params : null
    const puff = TEMPLATES.dust.style === 'dust' ? TEMPLATES.dust.params : null
    if (!sparks || !puff) throw new Error('templates')
    expect(sparksAt(sparks, 120, 7, 1, false)).toEqual(sparksAt(sparks, 120, 7, 1, false))
    expect(sparksAt(sparks, 120, 8, 1, false)).not.toEqual(sparksAt(sparks, 120, 7, 1, false))
    for (const p of dustAt(puff, 30, 3, 1, false)) expect(p.y).toBeLessThanOrEqual(0)
    expect(random).not.toHaveBeenCalled()
    random.mockRestore()
  })
})

describe('effect/skill file store', () => {
  let game = ''
  beforeEach(() => {
    game = mkdtempSync(join(tmpdir(), 'wb-play-'))
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets', defaultFps: 10 }))
  })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

  it.each([undefined, 'smooth'])('registers a baked projectile at creation for display %s', display => {
    const layer = { ...newEffectLayer('layer-1', TEMPLATES.ring), ...TEMPLATES.ring }
    expect(createEffect(game, withEffectLayers(ring, [layer]))).toEqual({ ok: true, id: ring.id })
    const dir = join(game, 'assets/effects', ring.id)
    const sourceHash = 'a'.repeat(64)
    const effectFileHash = createHash('sha256').update(readFileSync(join(dir, 'effect.json'))).digest('hex')
    const baked = join(dir, 'baked', sourceHash)
    mkdirSync(baked, { recursive: true })
    writeFileSync(join(dir, 'baked/latest.json'), JSON.stringify({ sourceHash, effectFileHash }))
    writeFileSync(join(baked, 'manifest.json'), JSON.stringify({ sourceHash, effectId: ring.id, layers: [{ id: layer.id }] }))
    for (const ext of ['png', 'tres']) writeFileSync(join(baked, 'layer-1.' + ext), '')
    const attack = { frameWidth: 16, frameHeight: 16, frameCount: 3 }
    mkdirSync(join(game, 'assets/hero'))
    writeFileSync(join(game, 'assets/hero/asset.json'), JSON.stringify({ version: 1, kind: 'character', display, motions: { attack } }))
    writeFileSync(join(game, 'assets/hero/attack.png'), fixturePng(48, 16, data => data.fill(255)))
    const skill = newSkill('new', '발사', 'hero', 'attack', 3, 1, 'projectile')
    Object.assign(skill.combat!.delivery!, { bodyEffect: ring.id })
    const file = join(game, 'workbench-skills.json')
    writeFileSync(file, JSON.stringify({ version: 1, skills: {}, projectileEffects: [] }))
    expect(createSkill(game, skill).ok).toBe(false)
    expect(readdirSync(join(game, 'assets/skills'))).toEqual([])
    writeFileSync(file, JSON.stringify({ version: 1, skills: {} }))
    expect(createSkill(game, skill)).toEqual({ ok: true, id: 'skill-1' })
    expect(JSON.parse(readFileSync(file, 'utf8')).projectileEffects).toEqual({ 'skill-1': ring.id })
  })

  it('creates with fresh IDs, protects referenced effects and lists a broken file without rewriting it', () => {
    const layer = { ...newEffectLayer('layer-1', TEMPLATES.ring), ...TEMPLATES.ring }
    const layeredRing = withEffectLayers(ring, [layer])
    const a = createEffect(game, layeredRing)
    const b = createEffect(game, layeredRing)
    expect(a).toEqual({ ok: true, id: 'ring-1' })
    expect(b).toEqual({ ok: true, id: 'ring-2' })
    expect(listCharacters(game).characters.map((c) => c.name)).toEqual([])
    const source = join(__dirname, '../../../examples/sprite-lab/assets/characters/slime_lava')
    mkdirSync(join(game, 'assets/slime'))
    for (const file of ['attack.png', 'asset.json']) copyFileSync(join(source, file), join(game, 'assets/slime', file))
    const skill = createSkill(game, { ...newSkill('x', '내려찍기', 'slime', 'attack', 8, 4, 'melee'), effects: [{ effect: 'ring-1', at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }] })
    expect(skill.ok).toBe(true)
    const blocked = deleteEffect(game, 'ring-1')
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.message).toContain('내려찍기')
    expect(deleteEffect(game, 'ring-2')).toEqual({ ok: true, id: 'ring-2' })
    expect(createEffect(game, layeredRing)).toEqual({ ok: true, id: 'ring-2' })
    const list = listPlayAssets(game)
    expect(list.effects.find((e) => e.id === 'ring-1')?.usedBy.map((u) => u.name)).toEqual(['내려찍기'])
    expect(list.skills[0].missing).toEqual([])
    const broken = join(game, 'assets/effects/ring-2/effect.json')
    writeFileSync(broken, '{ not json')
    const again = listPlayAssets(game)
    expect(again.effects).toHaveLength(2)
    expect(again.effects.find((e) => e.id === 'ring-2')?.problem).toContain('JSON')
    expect(readFileSync(broken, 'utf8')).toBe('{ not json')
    const legacy = { ...ring, id: 'ring-3' }
    const legacyDir = join(game, 'assets/effects', legacy.id)
    const legacyFile = join(legacyDir, 'effect.json')
    mkdirSync(legacyDir)
    writeFileSync(legacyFile, JSON.stringify(legacy))
    expect(listPlayAssets(game).effects.find((e) => e.id === legacy.id)?.effect?.version).toBe(1)
    expect(readFileSync(legacyFile, 'utf8')).toBe(JSON.stringify(legacy))
    // characterDir `assets`: effects/skills are never characters.
    expect(listCharacters(game).characters.map((c) => c.name)).toEqual(['slime'])
  })

  it.each([false, true])('cleans up after a failed skill save, preserving a nonempty claim (%s)', (occupied) => {
    const source = join(__dirname, '../../../examples/sprite-lab/assets/characters/slime_lava')
    const actor = join(game, 'assets/slime')
    mkdirSync(actor, { recursive: true })
    for (const file of ['attack.png', 'asset.json']) copyFileSync(join(source, file), join(actor, file))
    const skills = join(game, 'assets/skills')
    mkdirSync(join(skills, 'skill-1'), { recursive: true })
    const write = vi.spyOn(workbench, 'writeJsonAtomic').mockImplementationOnce(file => {
      if (occupied) writeFileSync(join(dirname(file), 'note.txt'), 'keep')
      throw new Error('시험 저장 실패')
    })
    try {
      expect(createSkill(game, newSkill('new', '공격', 'slime', 'attack', 8, 4, 'melee')))
        .toEqual({ ok: false, message: '시험 저장 실패' })
      expect(readdirSync(skills).sort()).toEqual(occupied ? ['skill-1', 'skill-2'] : ['skill-1'])
      if (occupied) expect(readFileSync(join(skills, 'skill-2/note.txt'), 'utf8')).toBe('keep')
    } finally {
      write.mockRestore()
    }
  })

  it('keeps a missing reference visible and refuses a symlinked folder that leaves the game', () => {
    const legacy = { ...newSkill('skill-1', 's', 'bat', 'attack', 8, 4), effects: [{ effect: 'dust-9', at: 'hit', frame: 0, when: 'hit', attach: 'ground', offsetX: 0, offsetY: 0, scale: 1, flip: false }] }
    const dir = join(game, 'assets/skills/skill-1')
    mkdirSync(dir, { recursive: true })
    const original = JSON.stringify(legacy)
    writeFileSync(join(dir, 'skill.json'), original)
    expect(listPlayAssets(game).skills[0].missing).toEqual(['dust-9'])
    expect(readFileSync(join(dir, 'skill.json'), 'utf8')).toBe(original)
    const outside = mkdtempSync(join(tmpdir(), 'wb-out-'))
    rmSync(join(game, 'assets/skills'), { recursive: true })
    symlinkSync(outside, join(game, 'assets/skills'))
    const result = createSkill(game, newSkill('x', 's', 'bat', 'attack', 8, 4, 'melee'))
    expect(result.ok).toBe(false)
    expect(readdirSync(outside)).toEqual([])
    rmSync(outside, { recursive: true, force: true })
  })

  it('refuses invalid sheet display metadata and smooth frames above the edge limit', () => {
    const sheet: SheetSpec = {
      file: 'sheet.png', frameWidth: 72, frameHeight: 64, frameCount: 8, durations: Array(8).fill(100),
      loop: false, anchor: { x: 36, y: 60 }
    }
    const parseSheet = (overrides: Record<string, unknown>) =>
      parseEffect({ ...ring, style: 'sheet', sheet: { ...sheet, ...overrides } })
    for (const overrides of [
      { display: 'other' }, { display: null }, { resolution: 2 },
      { display: 'pixel', resolution: 1.5 }, { display: 'smooth', resolution: null },
      { display: 'smooth', resolution: Infinity }, { display: 'smooth', resolution: 16.1 },
      { display: 'smooth', frameWidth: 4097 }
    ]) expect(parseSheet(overrides)).toMatchObject({ ok: false })
    expect(parseSheet({ display: 'smooth', resolution: 16, frameWidth: 4096 })).toMatchObject({ ok: true })
  })
})
