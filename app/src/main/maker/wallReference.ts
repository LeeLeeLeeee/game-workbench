import { PNG } from 'pngjs'
import { wallSlots, type WallSettings } from '../../shared/maker/wall'

export function wallReferences(settings: WallSettings) {
  const { tileSize: size, height, layout } = settings
  const tileRows = size / 2
  const rise = height * size
  const { width, height: rows, boxes } = wallSlots(settings)
  const slots = new PNG({ width, height: rows })
  slots.data.fill(Buffer.from([250, 0, 250, 255]))
  const room = new PNG({ width: size * 8, height: rise + size * 4 })
  const cells = layout === 6
    ? [[0, 0], [0, 1], [0, 2], [0, 3], [1, 0], [2, 0], [3, 0], [4, 2], [4, 3], [5, 3]]
    : [[0, 0], [0, 1], [0, 2], [0, 3], [1, 0], [2, 0], [3, 0], [1, 3], [2, 3], [3, 3], [3, 1], [3, 2], [5, 3], [5, 4], [2, 5], [3, 5]]
  const paint = (image: PNG, left: number, top: number) => {
    for (let x = 0; x < size; x++) {
      // Invert wall_geometry.faces: each cap row on the way to a tip loses two pixels per side.
      const first = Math.max(0, Math.floor((tileRows - 1) / 2) - Math.floor(Math.min(x, size - 1 - x) / 2))
      const last = tileRows - first - 1
      for (let y = first; y <= last + rise; y++) {
        const shade = y <= last ? 160 : x < size / 2 ? 128 : 96
        const index = ((top + y) * image.width + left + x) * 4
        image.data.set([shade, shade, shade, 255], index)
      }
    }
  }
  for (const [x, y] of boxes) paint(slots, x, y)
  cells.sort(([x, y], [a, b]) => x + y - a - b)
  for (const [x, y] of cells) paint(room, size * 3 + (x - y) * size / 2, size / 2 + Math.round((x + y) * size / 4))
  return ([['wall-ref.png', slots], ['wall-ref-room.png', room]] as const).map(([file, image]) => ({
    file, image: `data:image/png;base64,${PNG.sync.write(image).toString('base64')}`
  }))
}
