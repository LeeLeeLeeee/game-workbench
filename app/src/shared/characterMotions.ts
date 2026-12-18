export const CHARACTER_MOTION_DEFAULTS = {
  move: '걷기',
  attack: '쏘기',
  hit: '맞음',
  defeat: '쓰러짐'
}
export type CharacterMotionState = keyof typeof CHARACTER_MOTION_DEFAULTS
export type CharacterMotionNames = Record<CharacterMotionState, string>
export const CHARACTER_MOTION_STATES = Object.keys(CHARACTER_MOTION_DEFAULTS) as CharacterMotionState[]
