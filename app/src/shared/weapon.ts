import { isRecord } from './validators'
import type { MotionPartRig } from './contracts/assets'
import type { EffectAttach } from './play/types'

export const WEAPON_POSES = ['held', 'raised', 'swing_a', 'swing_b'] as const
export type WeaponPose = typeof WEAPON_POSES[number]

/** Degrees counterclockwise from screen right. */
export const WEAPON_POSE_ANGLES: Readonly<Record<WeaponPose, number>> = {
  held: -30, raised: 110, swing_a: 20, swing_b: -70
}

export type WeaponPoint = [number, number]

/** The most recent tip in this motion, with no carry-over from another cast. */
export function weaponTip(rig: MotionPartRig | undefined, frame: number, item?: Equipped | null, hand?: MotionHand): WeaponPoint | null {
  if (item) {
    for (let i = frame; i >= 0; i--) {
      const point = itemHandFrame(hand, i, item.hold)
      if (!point) continue
      const { grip, tip } = item.poseSet.poses[point.pose]
      if (!tip) return null
      return [point.at[0] + tip[0] - grip[0], point.at[1] + tip[1] - grip[1]]
    }
    return null
  }
  if (!rig?.weapon) return null
  const { partId, tipId } = rig.weapon
  for (let index = Math.min(frame, rig.frames.length - 1); index >= 0; index--) {
    const point = rig.frames[index].parts.find(part => part.id === partId)?.tips?.[tipId]
    if (point) return point
  }
  return null
}

/** Pixel center in the same world-space rectangle as the drawn character. */
export function weaponTipPosition(rig: MotionPartRig | undefined, frame: number,
  sprite: { x: number; y: number; width: number; scale: number; flip: boolean }, item?: Equipped | null, hand?: MotionHand): { x: number; y: number } | null {
  const point = weaponTip(rig, frame, item, hand)
  if (!point) return null
  return { x: sprite.x + (sprite.flip ? sprite.width - point[0] - 0.5 : point[0] + 0.5) * sprite.scale,
    y: sprite.y + (point[1] + 0.5) * sprite.scale }
}

export function effectAttach(layer: EffectAttach | undefined, selected: EffectAttach): EffectAttach {
  if (selected === 'weapon' && (layer === undefined || layer === 'attacker')) return 'weapon'
  return layer ?? selected
}
export interface WeaponPoseCell {
  cell: number
  grip: WeaponPoint
  tip?: WeaponPoint
  angle: number
}

type Equipped = { poseSet: WeaponPoseSet; hold?: ItemHold }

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

export type HoldSide = 'left' | 'right'

export interface ItemHold {
  hand?: HoldSide
  layer?: HandFrame['layer']
}

export function isItemHold(value: unknown): value is ItemHold {
  if (!isRecord(value) || (value.hand === undefined && value.layer === undefined)) return false
  return Object.keys(value).every(key => key === 'hand' || key === 'layer') &&
    (value.hand === undefined || value.hand === 'left' || value.hand === 'right') &&
    (value.layer === undefined || value.layer === 'front' || value.layer === 'back')
}

export interface MotionHand {
  version: 1
  source: 'rig' | 'hold' | 'marked'
  frames: (HandFrame | null)[]
  hands?: Partial<Record<HoldSide, (HandFrame | null)[]>>
  sideUnknown?: boolean[]
  /** The hands of a marked one that were set in the game; 'any' is `frames`. Without this it is one hand for every weapon. */
  edited?: HandTrack[]
}

export type HandTrack = HoldSide | 'any'
const handTrack = (hand: MotionHand, hold?: ItemHold): HandTrack => hold?.hand && hand.hands ? hold.hand : 'any'

export function itemHandFrame(hand: MotionHand | undefined, index: number, hold?: ItemHold): HandFrame | null {
  if (!hand) return null
  const fallback = hand.frames[index]
  if (hand.source === 'marked') {
    const track = handTrack(hand, hold)
    if (!hand.edited || track === 'any' && hand.edited.includes(track)) return fallback ?? null
    if (track !== 'any' && hand.edited.includes(track)) return hand.hands?.[track]?.[index] ?? null
  }
  if (!hold) return fallback ?? null
  const frame = hold.hand && hand.hands
    ? hand.hands[hold.hand]?.[index] ?? (hand.sideUnknown?.[index] ? fallback : null)
    : fallback
  return frame ? (hold.layer ? { ...frame, layer: hold.layer } : frame) : null
}

export interface Equipment {
  version: 1
  held: Record<string, string>
}

/** Who holds what in the app's pictures: the weapon a character starts the game with, else the one picked only for previews. */
export interface HeldWeapons {
  held: Record<string, string>
  previewOnly: Record<string, string>
}

/** Every cut's hand for this item; a motion without any has none on every cut. */
export function handFrames(hand: MotionHand | undefined, count: number, hold?: ItemHold): (HandFrame | null)[] {
  return Array.from({ length: count }, (_, index) => itemHandFrame(hand, index, hold))
}

/** The motion's hand with these frames for this weapon. Hands that other weapons use stay as they were received. */
export function editHand(hand: MotionHand | undefined, frames: MotionHand['frames'], hold?: ItemHold): MotionHand | null {
  if (!hand) return frames.some(Boolean) ? { version: 1, source: 'marked', frames } : null
  if (!hand.hands || hand.source === 'marked' && !hand.edited) return { ...hand, source: 'marked', frames }
  const track = handTrack(hand, hold)
  const edited = [...new Set([...hand.edited ?? [], track])]
  return track === 'any' ? { ...hand, source: 'marked', frames, edited }
    : { ...hand, source: 'marked', hands: { ...hand.hands, [track]: frames }, edited }
}

/** The hand put on one cut. The first one of a motion goes on all its cuts; a new one takes the pose of the cut before it. */
export function placeHand(frames: readonly (HandFrame | null)[], cut: number, at: WeaponPoint): (HandFrame | null)[] {
  if (!frames.some(Boolean)) return frames.map(() => ({ at, pose: 'held', layer: 'front' }))
  const like = frames[cut] ?? frames.slice(0, cut).findLast(Boolean) ?? { pose: 'held', layer: 'front' }
  return frames.map((frame, index) => index === cut ? { ...like, at } : frame)
}

function pixelPoint(value: unknown, width?: number, height?: number): value is WeaponPoint {
  if (!Array.isArray(value) || value.length !== 2) return false
  const [x, y] = value
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 &&
    (width === undefined || x < width) && (height === undefined || y < height)
}

export function isWeaponPoseSet(value: unknown, size: number, legacy = false): value is WeaponPoseSet {
  if (!isRecord(value) || value.version !== 1 ||
      typeof value.sheet !== 'string' || !/^[^/\\:\x00]+\.poses\.png$/i.test(value.sheet) ||
      typeof value.madeFor !== 'string' || !value.madeFor.trim() || !isRecord(value.poses)) return false
  const { poses } = value
  return WEAPON_POSES.every((pose, cell) => {
    const entry = poses[pose]
    return isRecord(entry) && entry.cell === cell && entry.angle === WEAPON_POSE_ANGLES[pose] &&
      pixelPoint(entry.grip, size, size) && (legacy && entry.tip === undefined || pixelPoint(entry.tip, size, size))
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
      (value.source !== 'rig' && value.source !== 'hold' && value.source !== 'marked')) return false
  const validTrack = (track: unknown) => Array.isArray(track) && track.length === frameCount &&
    [...track].every(frame => frame === null || (
      isRecord(frame) && pixelPoint(frame.at, width, height) &&
      WEAPON_POSES.some(pose => pose === frame.pose) && (frame.layer === 'front' || frame.layer === 'back')
    ))
  return validTrack(value.frames) && (value.hands === undefined || isRecord(value.hands) &&
    Object.entries(value.hands).every(([side, frames]) => (side === 'left' || side === 'right') && validTrack(frames))) &&
    (value.sideUnknown === undefined || Array.isArray(value.sideUnknown) && value.sideUnknown.length === frameCount &&
      [...value.sideUnknown].every(flag => typeof flag === 'boolean')) &&
    (value.edited === undefined || Array.isArray(value.edited) &&
      [...value.edited].every(track => track === 'left' || track === 'right' || track === 'any'))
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
