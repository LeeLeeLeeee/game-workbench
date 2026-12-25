import { isPropAnimation } from '../../shared/maker/prop'
import type { RoomPropLayer } from '../../shared/maker/propLayers'
import { animationFits } from './aixelKindBundle'
import { readImage } from './registrationOutput'

/**
 * The cuts a room goal plays (prop.json `animation`), as one layer over the still picture. `read` takes a file name beside
 * prop.json. Undefined when the prop has none, cannot have any (layers, a door frame), or the sheet is missing or does not fit.
 */
export function readPropAnimation(meta: Record<string, unknown>, width: number, height: number,
  read: (file: string) => Buffer): RoomPropLayer | undefined {
  const { animation } = meta
  if (!isPropAnimation(animation) || meta.layers !== undefined || meta.exitFrame !== undefined) return undefined
  try {
    const bytes = read(animation.sheet)
    if (!animationFits(animation, width, height, bytes)) return undefined
    const sheet = readImage(bytes, animation.sheet)
    return { sheet: { width: sheet.width, height: sheet.height, data: new Uint8Array(sheet.data) }, cellWidth: width, cellHeight: height,
      columns: animation.frameCount, durations: animation.durations, x: 0, y: 0, blend: 'normal', once: true }
  } catch {
    return undefined
  }
}
