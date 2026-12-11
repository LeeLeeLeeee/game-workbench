/**
 * What a character motion is for in the game (대기, 걷기, 공격). aixel names a motion as the person typed it (「걷기」),
 * older bundles and hand-made folders use the English names; both count. The Godot add-on keeps the same list
 * (`workbench_play.gd` IDLE_NAMES).
 */
export type MotionUse = 'idle' | 'walk' | 'attack'

export const MOTION_USES: readonly MotionUse[] = ['idle', 'walk', 'attack']
export const MOTION_USE_LABEL: Record<MotionUse, string> = { idle: '대기', walk: '걷기', attack: '공격' }

const NAMES: Record<MotionUse, readonly string[]> = {
  idle: ['idle', '대기', '서 있기', '서있기'],
  walk: ['walk', '걷기'],
  attack: ['attack', '공격']
}

/** The use of a motion name, or null when the name says none. */
export function motionUse(name: string | null | undefined): MotionUse | null {
  if (!name) return null
  const key = name.normalize('NFC').trim().toLowerCase()
  return MOTION_USES.find((use) => NAMES[use].includes(key)) ?? null
}

/** The first motion used for `use` (by its own name, or by `of` for a direction's motion). */
export function findMotionFor<T extends { name: string; of?: string | null }>(motions: readonly T[], use: MotionUse): T | undefined {
  return motions.find((motion) => motionUse(motion.name) === use) ?? motions.find((motion) => motionUse(motion.of) === use)
}

/** 「대기 있음, 걷기 없음, 공격 있음」 for the asset screen's 「게임이 쓰는 동작」 line. */
export function combatMotionLine(motions: readonly { name: string; of?: string | null }[]): string {
  return MOTION_USES.map((use) => `${MOTION_USE_LABEL[use]} ${findMotionFor(motions, use) ? '있음' : '없음'}`).join(', ')
}
