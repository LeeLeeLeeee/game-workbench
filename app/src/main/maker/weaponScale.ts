import { basename, dirname, join, relative } from 'node:path'
import { PNG } from 'pngjs'
import { isRecord } from '../../shared/validators'
import { isMotionHand } from '../../shared/weapon'
import type { WeaponScale } from '../../shared/maker/requests'
import { registeredBasePicture } from '../assets/scan'
import { registrationBytes, registrationJson } from '../assets/registrationOutput'

export function readWeaponScale(game: string, name: string): WeaponScale | undefined {
  try {
    const path = registeredBasePicture(game, name)
    if (!path) return undefined
    const bytes = registrationBytes(game, relative(game, path))
    if (!bytes) return undefined
    const png = PNG.sync.read(bytes)
    const asset = registrationJson(game, join(relative(game, dirname(path)), 'asset.json'))
    const motion = isRecord(asset) && isRecord(asset.motions) ? asset.motions[basename(path, '.png')] : null
    const dimension = (value: unknown, full: number) =>
      typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= full ? value : full
    const width = dimension(isRecord(motion) && motion.frameWidth, png.width)
    const height = dimension(isRecord(motion) && motion.frameHeight, png.height)
    const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height &&
      png.data[(y * png.width + x) * 4 + 3] !== 0
    let top = height
    let bottom = -1
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!opaque(x, y)) continue
        top = Math.min(top, y)
        bottom = y
        break
      }
    }
    if (bottom < top) return undefined

    // A connected forearm can extend one run. Estimate the fist from the narrowest
    // cross-section through the hand pixel, including the outline.
    const hand = isRecord(motion) && typeof motion.frameCount === 'number' &&
      isMotionHand(motion.hand, motion.frameCount, width, height) ? motion.hand.frames[0] : null
    const fistWidth = hand && opaque(...hand.at) ? Math.min(...([[1, 0], [0, 1], [1, 1], [1, -1]].map(([dx, dy]) => {
      const [x, y] = hand.at
      let before = 0
      let after = 0
      while (opaque(x - (before + 1) * dx, y - (before + 1) * dy)) before++
      while (opaque(x + (after + 1) * dx, y + (after + 1) * dy)) after++
      return Math.round((before + after) * Math.hypot(dx, dy)) + 1
    }))) : null
    return { height: bottom - top + 1, fistWidth }
  } catch {
    return undefined
  }
}
