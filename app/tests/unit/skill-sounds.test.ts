import { describe, expect, it } from 'vitest'
import { newSkill, parseSkill, playWindows, preserveSkillSounds, skillIssues, soundWindows, TEMPLATES, type EffectFile, type SkillSound } from '../../src/shared/playAssets'
import { soundDue } from '../../src/renderer/gym/effects'

const skill = newSkill('skill-1', '공격', 'hero', 'attack', 4, 1)
const ref: SkillSound = { sound: 'sound-1', at: 'hit', frame: 0, when: 'hit', volume: 100 }

describe('skill sounds', () => {
  it('keeps old files absent and preserves omitted connections, with [] as explicit removal', () => {
    const parsed = parseSkill(skill)
    expect(parsed.ok && 'sounds' in parsed.value).toBe(false)
    expect(preserveSkillSounds(skill, { ...skill, sounds: [ref] }).sounds).toEqual([ref])
    expect(preserveSkillSounds({ ...skill, sounds: [] }, { ...skill, sounds: [ref] }).sounds).toEqual([])
  })
  it('checks IDs, volume and frame bounds without clamping', () => {
    expect(parseSkill({ ...skill, sounds: [ref] }).ok).toBe(true)
    for (const change of [{ frame: -1 }, { volume: 101 }, { sound: '../x' }]) {
      expect(parseSkill({ ...skill, sounds: [{ ...ref, ...change }] }).ok).toBe(false)
    }
    expect(skillIssues({ ...skill, sounds: [{ ...ref, at: 'frame', frame: 4 }] }, 4, new Map())).toHaveLength(1)
    expect(skillIssues({ ...skill, sounds: [{ ...ref, at: 'start' }] }, 4, new Map())).toHaveLength(1)
  })
  it('shares effect timing through variable frames, hit-stop, hit-only and misses', () => {
    const effect: EffectFile = { version: 1, id: 'ring-1', name: '고리', description: '', ...TEMPLATES.ring }
    const sounds: SkillSound[] = [{ ...ref, at: 'start', when: 'always' }, ref, { ...ref, at: 'frame', frame: 2, when: 'always' }]
    const s = { ...skill, sounds, effects: sounds.map((r) => ({ ...r, effect: effect.id, attach: 'contact' as const, offsetX: 0, offsetY: 0, scale: 1, flip: false })) }
    for (const contact of [true, false]) {
      const audio = soundWindows(s, [70, 100, 60, 140], 80, contact)
      expect(audio.map((w) => w.t0)).toEqual(playWindows(s, new Map([[effect.id, effect]]), [70, 100, 60, 140], 80, contact).map((w) => w.t0))
      expect(audio.map((w) => w.t0)).toEqual(contact ? [0, 70, 250] : [0, 170])
    }
  })
  it('crosses zero once, and waits for the next tick after a loop boundary', () => {
    expect(soundDue(0, 0, { t: 0, wrapped: false }, 400)).toBe(false)
    expect(soundDue(0, 0, { t: 16, wrapped: false }, 400)).toBe(true)
    expect(soundDue(0, 390, { t: 0, wrapped: true }, 400)).toBe(false)
    expect(soundDue(0, 0, { t: 16, wrapped: false }, 400)).toBe(true)
  })
})
