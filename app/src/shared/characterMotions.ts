import defaults from './characterMotionDefaults.json'

export const CHARACTER_MOTION_DEFAULTS = defaults
export type CharacterMotionState = keyof typeof CHARACTER_MOTION_DEFAULTS
export type CharacterMotionNames = Record<CharacterMotionState, string>
export const CHARACTER_MOTION_STATES = Object.keys(CHARACTER_MOTION_DEFAULTS) as CharacterMotionState[]
