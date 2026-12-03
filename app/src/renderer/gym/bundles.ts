import { bundleOf, defaultAttach, newSkill, STAGING_SPECS, type EffectFile, type PlayBundle, type SkillEffect, type SkillFile, type SkillStaging } from '../../shared/playAssets'
import { DEFAULT_B, type EffectProfile } from './effects'

/** Skill staging → a lab profile whose fixed ring/dust/sparks/trail are off (the skill's effects play instead). */
export function stagingToProfile(staging: SkillStaging): EffectProfile {
  return { ...DEFAULT_B, ...staging, particles: 0, ring: false, trail: false, dust: false }
}

export function profileToStaging(profile: EffectProfile): SkillStaging {
  const out = { ...STAGING_DEFAULT }
  for (const spec of STAGING_SPECS) out[spec.key] = profile[spec.key]
  return out
}
const STAGING_DEFAULT: SkillStaging = { hitstop: 0, flash: 0, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 }

const ref = (effect: string, at: SkillEffect['at'], when: SkillEffect['when'], attach: SkillEffect['attach']): SkillEffect =>
  ({ effect, at, frame: 0, when, attach, offsetX: 0, offsetY: 0, scale: 1, flip: false })

/**
 * The free lab's fixed effects as a bundle (so an experiment can start from them): ring/sparks at the contact, dust at
 * the target's feet, the trail on the attacker. These are snapshot definitions, not effect assets.
 */
export function freeBundle(profile: EffectProfile, character: string, motion: string, frameCount: number, hitFrame: number, name: string, trial: SkillEffect[] | EffectFile = [], assets: ReadonlyMap<string, EffectFile> = new Map()): PlayBundle {
  if (!Array.isArray(trial)) {
    return { skill: trialSkill([trialEffectRef(trial, hitFrame)], character, motion, frameCount, hitFrame, profileToStaging(profile), name), effects: [trial] }
  }
  if (trial.length) return bundleOf(trialSkill(trial, character, motion, frameCount, hitFrame, profileToStaging(profile), name), assets)
  const effects: EffectFile[] = []
  const refs: SkillEffect[] = []
  const add = (effect: EffectFile, item: SkillEffect): void => { effects.push(effect); refs.push(item) }
  const head = (id: string, label: string): { version: 1; id: string; name: string; description: string } => ({ version: 1, id, name: label, description: '자유 실험 값에서 가져옴' })
  if (profile.ring) add({ ...head('free-ring', '충격파 고리'), style: 'ring', params: { color: '#ffffff', lifeMs: 220, startRadius: 2, endRadius: Math.max(3, profile.ringSize), thickness: 1, squash: 80 } }, ref('free-ring', 'hit', 'hit', 'contact'))
  if (profile.particles > 0) add({ ...head('free-sparks', '접촉 파편'), style: 'sparks', params: { colorSource: 'target', colors: ['#ffffff'], lifeMs: 420, count: profile.particles, speed: 85, gravity: 300, spreadDeg: 160, size: 1, shape: 'square' } }, ref('free-sparks', 'hit', 'hit', 'contact'))
  if (profile.dust) add({ ...head('free-dust', '바닥 먼지'), style: 'dust', params: { color: '#c4bcb0', lifeMs: 450, count: profile.dustCount, spread: 20, rise: 8, size: 2 } }, ref('free-dust', 'hit', 'hit', 'target'))
  if (profile.trail) add({ ...head('free-trail', '이동 잔상'), style: 'trail', params: { lifeMs: 600, count: Math.min(6, profile.trailCount), gapMs: 40, alpha: 35, tint: '#ffffff', tintAmount: 0 } }, ref('free-trail', 'start', 'always', 'attacker'))
  const skill: SkillFile = { ...newSkill('free-lab', name.slice(0, 40) || '자유 실험', character, motion, frameCount, hitFrame), staging: profileToStaging(profile), effects: refs }
  return { skill, effects }
}

/** A saved skill with the effect definitions it references (missing ones are left out; the caller reports them). */
export function skillBundle(skill: SkillFile, effects: ReadonlyMap<string, EffectFile>): PlayBundle {
  return bundleOf(skill, effects)
}

/** A trial opened from an effect uses that effect's default placement. */
export function trialEffectRef(effect: EffectFile, hitFrame: number): SkillEffect {
  const trail = effect.style === 'trail'
  return { ...ref(effect.id, trail ? 'start' : 'hit', trail ? 'always' : 'hit', defaultAttach(effect.style)), frame: hitFrame }
}

export function trialSkill(refs: SkillEffect[], character: string, motion: string, frameCount: number, hitFrame: number, staging: SkillStaging, name = '이펙트 시험'): SkillFile {
  return { ...newSkill('effect-trial', name.slice(0, 40), character, motion, frameCount, hitFrame), staging, effects: refs }
}
