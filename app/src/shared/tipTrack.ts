import type { TimedPoint } from './paths'
import type { MotionHand, WeaponPoseSet } from './weapon'

export function weaponTipTrack(hand: MotionHand, poseSet: WeaponPoseSet, sheet: { frameWidth: number; frameHeight: number },
  durations: readonly number[], left = false): TimedPoint[] {
  const points: TimedPoint[] = []
  let tMs = 0
  for (const [index, frame] of hand.frames.entries()) {
    if (frame) {
      const { grip, tip } = poseSet.poses[frame.pose]
      const x = frame.at[0] + tip[0] - grip[0] - sheet.frameWidth / 2
      const y = frame.at[1] + tip[1] - grip[1] - sheet.frameHeight
      points.push({ x: left ? -x : x, y, tMs })
    }
    tMs += durations[index]
  }
  return points
}
