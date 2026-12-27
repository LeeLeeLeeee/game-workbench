import { roomImage, type RoomImage } from './roomGround'

export interface RoomPropLayer {
  sheet: RoomImage
  cellWidth: number
  cellHeight: number
  columns: number
  durations: number[]
  x: number
  y: number
  blend: 'normal' | 'add'
  /** Stops on its last cut (an item whose animation does not repeat). */
  once?: true
  /** Room effects restart all layers together, leaving gaps before and after a layer. */
  effect?: { delay: number; cycle: number; resolution: number; still: number }
}

/** The first moment as one picture that lets the room through: light added on black has no opaque pixel of its own. */
export function stillPropLayers(layers: readonly RoomPropLayer[], width: number, height: number): RoomImage {
  const image = roomImage(width, height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const light = [0, 0, 0]
    let alpha = 0
    for (const { sheet, x: left, y: top, cellWidth, cellHeight, blend, effect, columns } of layers) {
      const k = effect?.resolution ?? 1, cut = effect?.still ?? 0
      const dx = Math.floor((x - left) * k), dy = Math.floor((y - top) * k)
      if (dx < 0 || dy < 0 || dx >= cellWidth || dy >= cellHeight) continue
      const from = ((dy + Math.floor(cut / columns) * cellHeight) * sheet.width + dx + cut % columns * cellWidth) * 4
      const own = sheet.data[from + 3] / 255
      const keep = blend === 'add' ? 1 : 1 - own
      for (let c = 0; c < 3; c++) light[c] = Math.min(1, light[c] * keep + sheet.data[from + c] / 255 * own)
      alpha = blend === 'add' ? Math.max(alpha, ...light) : own + alpha * keep
    }
    if (alpha) image.data.set([...light.map((value) => Math.round(value / alpha * 255)), Math.round(alpha * 255)], (y * width + x) * 4)
  }
  return image
}

/** Each layer loops its own SpriteFrames durations, as in Godot's _prop_layer_sprite; `once` stays on the last cut. */
export function propLayerFrame(ends: readonly number[], elapsed: number, once = false, effect?: RoomPropLayer['effect']): number {
  if (effect) {
    const phase = (once ? elapsed : elapsed % effect.cycle) - effect.delay
    return phase < 0 || phase >= ends[ends.length - 1] ? -1 : ends.findIndex(end => phase < end)
  }
  if (ends.length === 1) return 0
  if (once && elapsed >= ends[ends.length - 1]) return ends.length - 1
  const phase = elapsed % ends[ends.length - 1]
  return ends.findIndex((end) => phase < end)
}
