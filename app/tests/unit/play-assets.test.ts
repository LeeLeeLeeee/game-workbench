import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEffect, createSkill, deleteEffect, duplicateEffect, importEffectSheet, listPlayAssets, saveEffect } from '../../src/main/assets/playAssets'
import { listCharacters } from '../../src/main/assets/scan'
import {
  dustAt, newSkill, parseEffect, parseSkill, playWindows, skillIssues, sparksAt, TEMPLATES, type EffectFile, type SkillFile
} from '../../src/shared/playAssets'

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

  it('creates with fresh IDs, protects referenced effects, duplicates with a new ID and lists a broken file without rewriting it', () => {
    const a = createEffect(game, ring)
    const b = createEffect(game, ring)
    expect(a).toEqual({ ok: true, id: 'ring-1' })
    expect(b).toEqual({ ok: true, id: 'ring-2' })
    const skill = createSkill(game, { ...newSkill('x', '내려찍기', 'slime', 'attack', 8, 4), effects: [{ effect: 'ring-1', at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }] })
    expect(skill.ok).toBe(true)
    const blocked = deleteEffect(game, 'ring-1')
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.message).toContain('내려찍기')
    expect(deleteEffect(game, 'ring-2')).toEqual({ ok: true, id: 'ring-2' })
    const copy = duplicateEffect(game, 'ring-1')
    expect(copy).toEqual({ ok: true, id: 'ring-2' })
    // Renaming keeps the id, so the skill reference still resolves.
    expect(saveEffect(game, { ...ring, id: 'ring-1', name: '새 이름' }, false).ok).toBe(true)
    const list = listPlayAssets(game)
    expect(list.effects.find((e) => e.id === 'ring-1')?.usedBy.map((u) => u.name)).toEqual(['내려찍기'])
    expect(list.skills[0].missing).toEqual([])
    const broken = join(game, 'assets/effects/ring-2/effect.json')
    writeFileSync(broken, '{ not json')
    const again = listPlayAssets(game)
    expect(again.effects).toHaveLength(2)
    expect(again.effects.find((e) => e.id === 'ring-2')?.problem).toContain('JSON')
    expect(readFileSync(broken, 'utf8')).toBe('{ not json')
    // An out-of-range save is refused and the file is untouched.
    expect(saveEffect(game, { version: 1, id: 'ring-1', name: '고리', description: '', style: 'ring', params: { color: '#ffffff', lifeMs: 220, startRadius: 2, endRadius: 999, thickness: 1, squash: 80 } }, false).ok).toBe(false)
    expect(readdirSync(join(game, 'assets/effects/ring-1')).filter((f) => f.endsWith('.tmp'))).toEqual([])
    // characterDir `assets`: effects/skills are never characters.
    expect(listCharacters(game).characters.map((c) => c.name)).toEqual([])
  })

  it('keeps a missing reference visible and refuses a symlinked folder that leaves the game', () => {
    createSkill(game, { ...newSkill('x', 's', 'bat', 'attack', 8, 4), effects: [{ effect: 'dust-9', at: 'hit', frame: 0, when: 'hit', attach: 'ground', offsetX: 0, offsetY: 0, scale: 1, flip: false }] })
    expect(listPlayAssets(game).skills[0].missing).toEqual(['dust-9'])
    const outside = mkdtempSync(join(tmpdir(), 'wb-out-'))
    rmSync(join(game, 'assets/skills'), { recursive: true })
    symlinkSync(outside, join(game, 'assets/skills'))
    const result = createSkill(game, newSkill('x', 's', 'bat', 'attack', 8, 4))
    expect(result.ok).toBe(false)
    expect(readdirSync(outside)).toEqual([])
    rmSync(outside, { recursive: true, force: true })
  })

  it('imports a PNG sheet as pending, keeps the source, and saves only when the frames match', () => {
    const created = createEffect(game, { version: 1, id: 'x', name: '불꽃', description: '', style: 'sheet',
      sheet: { file: 'sheet.png', frameWidth: 32, frameHeight: 32, frameCount: 1, durations: [100], loop: false, anchor: { x: 16, y: 16 } } })
    if (!created.ok) throw new Error(created.message)
    const source = join(__dirname, '../../../examples/sprite-lab/assets/characters/slime_lava/attack.png') // 576×64 = 8 × 72×64
    const before = readFileSync(source)
    const imported = importEffectSheet(game, created.id, source)
    expect(imported).toMatchObject({ ok: true, width: 576, height: 64 })
    const wrong = saveEffect(game, { version: 1, id: created.id, name: '불꽃', description: '', style: 'sheet',
      sheet: { file: 'sheet.png', frameWidth: 64, frameHeight: 64, frameCount: 8, durations: Array(8).fill(80), loop: false, anchor: { x: 32, y: 60 } } }, true)
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.message).toContain('576×64')
    expect(existsSync(join(game, 'assets/effects', created.id, 'sheet.png'))).toBe(false)
    const right = saveEffect(game, { version: 1, id: created.id, name: '불꽃', description: '', style: 'sheet',
      sheet: { file: 'sheet.png', frameWidth: 72, frameHeight: 64, frameCount: 8, durations: [100, 180, 60, 50, 150, 90, 120, 200], loop: false, anchor: { x: 36, y: 60 } } }, true)
    expect(right.ok).toBe(true)
    expect(readFileSync(join(game, 'assets/effects', created.id, 'sheet.png'))).toEqual(before)
    expect(readFileSync(source)).toEqual(before)
    expect(listPlayAssets(game).effects[0].problem).toBeNull()
  })
})
