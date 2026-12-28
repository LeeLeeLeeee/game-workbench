import { FIGHTER_DEFAULTS, fighterStats, type CharacterSettings, type FighterTag, type FighterValues } from '../../../shared/characterSettings'
import { availableSkills, plainDistances } from '../../../shared/characterStage'
import type { SkillEntry } from '../../../shared/contracts/assets'

export type FighterValue = keyof FighterValues

/** What the character fights with in every room, and how near its sight may come: never under its longest attack. */
export interface FighterPlain extends Required<FighterValues> { nearest: number; fly: boolean; noAttack?: true }

export function fighterPlain(tag: FighterTag, character: string, settings: CharacterSettings, skills: readonly SkillEntry[], tile: number): FighterPlain {
  const stats = fighterStats(tag, settings)
  const plain = plainDistances(availableSkills(skills, character), tag, tile)
  // Without its own numbers an enemy that throws notices from as far as it throws.
  const throws = settings.sight === undefined && !settings.attacks && plain.some(({ to }) => to === FIGHTER_DEFAULTS.thrownSight)
  const reaches = [settings.attacks ?? plain, ...(tag === 'boss' ? settings.phases ?? [] : []).map(({ attacks }) => attacks)].flat().map(({ to }) => to)
  return { hp: stats.hp, speed: stats.speed, sight: throws ? stats.thrownSight : stats.sight, nearest: Math.max(0.5, ...reaches), fly: !!settings.fly, ...(!reaches.length && { noAttack: true }) }
}

const fitting = (key: FighterValue, value: number, nearest: number): number =>
  key === 'hp' ? Math.max(1, Math.min(9999, Math.round(value)))
    : key === 'speed' ? Math.max(1, Math.min(600, Math.round(value)))
      : Math.max(nearest, Math.min(99, Math.round(value * 2) / 2))

/** This enemy's own values with one changed. The same as the character's is not its own; none left is no override at all. */
export function withFighterValue(override: FighterValues | undefined, key: FighterValue, value: number, plain: FighterPlain): FighterValues | undefined {
  const { [key]: _, ...rest } = override ?? {}
  const next = fitting(key, value, plain.nearest)
  if (next !== plain[key]) return { ...rest, [key]: next }
  return Object.keys(rest).length ? rest : undefined
}
