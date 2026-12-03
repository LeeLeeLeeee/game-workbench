import { isRecord } from './validators'

export const WEAPON_POSES = ['held', 'raised', 'swing_a', 'swing_b'] as const
export type WeaponPose = typeof WEAPON_POSES[number]

/** Degrees counterclockwise from screen right. */
export const WEAPON_POSE_ANGLES: Readonly<Record<WeaponPose, number>> = {
  held: -30, raised: 110, swing_a: 20, swing_b: -70
}

export type WeaponPoint = [number, number]
export interface WeaponPoseCell {
  cell: number
  grip: WeaponPoint
  tip: WeaponPoint
  angle: number
}

export interface WeaponPoseSet {
  version: 1
  sheet: string
  poses: Record<WeaponPose, WeaponPoseCell>
  madeFor: string
}

export interface ItemCombat {
  damage: { add: number; multiply: number }
  skills: string[]
}

export interface HandFrame {
  at: WeaponPoint
  pose: WeaponPose
  layer: 'front' | 'back'
}

export interface MotionHand {
  version: 1
  source: 'rig' | 'hold' | 'marked'
  frames: (HandFrame | null)[]
}

export interface Equipment {
  version: 1
  held: Record<string, string>
}

function pixelPoint(value: unknown, width?: number, height?: number): value is WeaponPoint {
  if (!Array.isArray(value) || value.length !== 2) return false
  const [x, y] = value
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 &&
    (width === undefined || x < width) && (height === undefined || y < height)
}

export function isWeaponPoseSet(value: unknown, size: number): value is WeaponPoseSet {
  if (!isRecord(value) || value.version !== 1 ||
      typeof value.sheet !== 'string' || !/^[^/\\:\x00]+\.poses\.png$/i.test(value.sheet) ||
      typeof value.madeFor !== 'string' || !value.madeFor.trim() || !isRecord(value.poses)) return false
  const { poses } = value
  return WEAPON_POSES.every((pose, cell) => {
    const entry = poses[pose]
    return isRecord(entry) && entry.cell === cell && entry.angle === WEAPON_POSE_ANGLES[pose] &&
      pixelPoint(entry.grip, size, size) && pixelPoint(entry.tip, size, size)
  })
}

export function isItemCombat(value: unknown): value is ItemCombat {
  if (!isRecord(value) || !isRecord(value.damage) || !Array.isArray(value.skills)) return false
  const { add, multiply } = value.damage
  return typeof add === 'number' && Number.isFinite(add) &&
    typeof multiply === 'number' && Number.isFinite(multiply) && multiply >= 0 &&
    [...value.skills].every((name) => typeof name === 'string' && !!name.trim())
}

export function isMotionHand(value: unknown, frameCount: number, width?: number, height?: number): value is MotionHand {
  if (!isRecord(value) || value.version !== 1 ||
      (value.source !== 'rig' && value.source !== 'hold' && value.source !== 'marked') ||
      !Array.isArray(value.frames) || value.frames.length !== frameCount) return false
  return [...value.frames].every((frame) => frame === null || (
    isRecord(frame) && pixelPoint(frame.at, width, height) &&
    WEAPON_POSES.some((pose) => pose === frame.pose) && (frame.layer === 'front' || frame.layer === 'back')
  ))
}

export function nearestWeaponPose(angle: number): WeaponPose {
  const distance = (pose: WeaponPose) =>
    Math.abs((((angle - WEAPON_POSE_ANGLES[pose] + 180) % 360 + 360) % 360) - 180)
  return WEAPON_POSES.reduce((nearest, pose) => distance(pose) < distance(nearest) ? pose : nearest)
}

/** The rig's IK target already uses the resting frame's top-left origin. */
export function restRigHand(rig: unknown, width?: number, height?: number): MotionHand | undefined {
  if (!isRecord(rig) || !isRecord(rig.ik) || !isRecord(rig.ik.arm_near)) return undefined
  const { end } = rig.ik.arm_near
  if (!Array.isArray(end) || end.length !== 2 || !end.every(Number.isFinite)) return undefined
  const at = end.map(Math.round)
  if (!pixelPoint(at, width, height)) return undefined
  return { version: 1, source: 'rig', frames: [{ at, pose: 'held', layer: 'front' }] }
}
