import { compositeRoomImage, roomImage, type RoomImage } from '../../../shared/maker/roomGround'
import { tileDimensions, tilesetMasks, type TileTransform, type TilesetInspection, type TilesetSettings } from '../../../shared/maker/tileset'
import { dataUrlToBlob, readPixels } from '../sprite'

export const tileName = (tile: number): string => tile === -1 ? '아래 재질' : `타일 ${tile + 1}`

async function decode(src: string): Promise<RoomImage> {
  const bitmap = await createImageBitmap(dataUrlToBlob(src), { colorSpaceConversion: 'none' })
  try {
    const rgba = readPixels(bitmap)
    if (!rgba) throw new Error('타일 그림을 읽을 수 없습니다.')
    return { width: bitmap.width, height: bitmap.height, data: new Uint8Array(rgba) }
  } finally {
    bitmap.close()
  }
}

export async function loadTilesetPixels(settings: TilesetSettings, atlas: string, lower: string | null): Promise<Record<number, RoomImage>> {
  const [sheet, base] = await Promise.all([decode(atlas), lower && settings.layout === 47 ? decode(lower) : null])
  const [w, h] = tileDimensions(settings)
  if (sheet.width !== w * 8 || sheet.height !== h * Math.ceil(settings.layout / 8) ||
      (settings.layout === 47 && (base?.width !== w || base.height !== h))) throw new Error('타일 크기가 맞지 않습니다.')
  const tiles: Record<number, RoomImage> = {}
  for (const index of tilesetMasks(settings.layout).keys()) {
    const tile = roomImage(w, h)
    const x = index % 8 * w, y = Math.floor(index / 8) * h
    for (let row = 0; row < h; row++) {
      const start = ((y + row) * sheet.width + x) * 4
      tile.data.set(sheet.data.subarray(start, start + w * 4), row * w * 4)
    }
    tiles[index] = tile
  }
  if (base) tiles[-1] = base
  return tiles
}

export function drawRoomImage(canvas: HTMLCanvasElement, image: RoomImage): void {
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
}

export function transformTile(tile: RoomImage, transform: TileTransform): RoomImage {
  const { width: w, height: h, data } = tile
  const moved = roomImage(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [rx, ry] = transform.rotate === 90 ? [h - 1 - y, x] : transform.rotate === 180 ? [w - 1 - x, h - 1 - y]
        : transform.rotate === 270 ? [y, w - 1 - x] : [x, y]
      const dx = transform.flipX ? w - 1 - rx : rx
      const dy = transform.flipY ? h - 1 - ry : ry
      const start = (y * w + x) * 4
      moved.data.set(data.subarray(start, start + 4), (dy * w + dx) * 4)
    }
  }
  return moved
}

export type Seam = { a: number; b: number; direction: 'right' | 'bottom' }

export function tileSeams(inspection: TilesetInspection, tile: number): Seam[] {
  return (['right', 'bottom'] as const).flatMap((direction) => inspection.pairs[direction]
    .filter(([a, b]) => a === tile || b === tile).map(([a, b]) => ({ a, b, direction })))
}

export function seamPixels(inspection: TilesetInspection, tiles: Record<number, RoomImage>, { a, b, direction }: Seam): number {
  const left = tiles[a].data, right = tiles[b].data
  return inspection.edges[direction].reduce((total, [first, second]) => {
    const p = first * 4, q = second * 4
    const unlike = left[p + 3] !== right[q + 3] ||
      (left[p + 3] !== 0 && (left[p] !== right[q] || left[p + 1] !== right[q + 1] || left[p + 2] !== right[q + 2]))
    return total + Number(unlike)
  }, 0)
}

export function joinedTiles(settings: TilesetSettings, tiles: Record<number, RoomImage>, { a, b, direction }: Seam): { image: RoomImage; offsets: [[number, number], [number, number]] } {
  const [w, h] = tileDimensions(settings)
  const right = direction === 'right'
  const dx = settings.view === 'quarter' ? (right ? w / 2 : -w / 2) : right ? w : 0
  const dy = settings.view === 'quarter' ? Math.round(h / 2) : right ? 0 : h
  const offsets: [[number, number], [number, number]] = [[Math.max(0, -dx), 0], [Math.max(0, dx), dy]]
  const image = roomImage(w + Math.abs(dx), h + dy)
  compositeRoomImage(image, tiles[a], ...offsets[0])
  compositeRoomImage(image, tiles[b], ...offsets[1])
  return { image, offsets }
}
