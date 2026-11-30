// The room stage must match godot/addons/workbench_play/map.gd pixel for pixel (tests/e2e/room-light.spec.ts).
import rules from './roomLightRules.json'
import { compositeRoomImage, roomImage, type RoomImage } from './roomGround'

type RoomShape = { view: string; size: readonly [number, number] | number[]; tileSize: number }

/** map.gd darkens on the CPU with GDScript's 64-bit floats and roundi, like Math.round here. */
const OUTSIDE = rules.outsideFloor

/**
 * Quarter rooms continue their floor, darker, outside the diamond so the front low walls stand on ground.
 * `stage` is the ground as the stage shows it (with shadows); the copies come from the plain `ground`, as in Godot.
 */
export function roomOutsideFloor(stage: RoomImage, map: RoomShape, ground: RoomImage = stage): RoomImage {
  if (map.view !== 'quarter') return stage
  const [columns, rows] = map.size
  const half = map.tileSize / 2, quarter = map.tileSize / 4
  const dark = roomImage(ground.width, ground.height)
  for (let i = 0; i < ground.data.length; i += 4) {
    for (let c = 0; c < 3; c++) dark.data[i + c] = Math.round(ground.data[i + c] * OUTSIDE)
    dark.data[i + 3] = ground.data[i + 3]
  }
  const image = roomImage(ground.width, ground.height)
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    if (i === 0 && j === 0) continue
    compositeRoomImage(image, dark, i * columns * half - j * rows * half, i * columns * quarter + j * rows * quarter)
  }
  compositeRoomImage(image, stage, 0, 0)
  return image
}
