import motionNames from './motionNames.json'

/**
 * What a character motion is for in the game (대기, 걷기, 공격). aixel names a motion as the person typed it (「걷기」),
 * older bundles and hand-made folders use the English names; both count. The Godot add-on keeps the same list
 * (`workbench_play.gd` IDLE_NAMES).
 */
export type MotionUse = 'idle' | 'walk' | 'attack'
export type MotionNameKind = MotionUse | 'shoot'
export type MotionNameRules = Record<MotionNameKind, readonly string[]>
export type MotionNameRulesResult = { rules: MotionNameRules } | { error: string }

export const MOTION_USES: readonly MotionUse[] = ['idle', 'walk', 'attack']
export const MOTION_USE_LABEL: Record<MotionUse, string> = { idle: '대기', walk: '걷기', attack: '공격' }
export const normalizeMotionName = (name: string): string => name.normalize('NFC').trim().toLowerCase()

function matches(name: string | null | undefined, names: readonly string[]): boolean {
  return !!name && names.includes(normalizeMotionName(name))
}

/** The use of a motion name, or null when the name says none. */
export function motionUse(name: string | null | undefined, rules: MotionNameRules): MotionUse | null {
  return MOTION_USES.find((use) => matches(name, rules[use]) || (use === 'attack' && matches(name, rules.shoot))) ?? null
}

type NamedMotion = { name: string; of?: string | null; unregistered?: boolean }

/** A motion's own name takes precedence over the base name recorded in `of`. */
export function findNamedMotion<T extends NamedMotion>(motions: readonly T[], names: readonly string[]): T | undefined {
  return motions.find(({ name }) => matches(name, names)) ?? motions.find(({ of }) => matches(of, names))
}

export function findMotionFor<T extends NamedMotion>(motions: readonly T[], use: MotionUse, rules: MotionNameRules = motionNames): T | undefined {
  if (use === 'idle') return findNamedMotion(motions.filter(m => !m.unregistered), rules.idle)
  return (use === 'attack' ? findNamedMotion(motions, rules.shoot) : undefined) ?? findNamedMotion(motions, rules[use])
}

export function idleMotion<T extends NamedMotion>(motions: readonly T[]): T | undefined {
  const registered = motions.filter(m => !m.unregistered)
  return findNamedMotion(registered, motionNames.idle) ?? registered.find(({ name }) => name === '기준그림') ?? registered[0]
}

/** 「대기 있음, 걷기 없음, 공격 있음」 for the asset screen's 「게임이 쓰는 동작」 line. */
export function combatMotionLine(motions: readonly NamedMotion[], rules: MotionNameRules): string {
  return MOTION_USES.map((use) => `${MOTION_USE_LABEL[use]} ${findMotionFor(motions, use, rules) ? '있음' : '없음'}`).join(', ')
}
