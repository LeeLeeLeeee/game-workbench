import type { RoomImage } from './roomGround'

export interface RoomPropLayer {
  sheet: RoomImage
  cellWidth: number
  cellHeight: number
  columns: number
  durations: number[]
  x: number
  y: number
  blend: 'normal' | 'add'
}

/** Each layer loops its own SpriteFrames durations, as in Godot's _prop_layer_sprite. */
export function propLayerFrame(ends: readonly number[], elapsed: number): number {
  if (ends.length === 1) return 0
  const phase = elapsed % ends[ends.length - 1]
  return ends.findIndex((end) => phase < end)
}
