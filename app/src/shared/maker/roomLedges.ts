import { pictureAt } from '../display'
import type { MapPicture } from './map'
import type { Point } from './projection'
import type { RoomPictureImage, RoomPlacement } from './room'
import { compositeRoomImage, roomImage, type RoomImage } from './roomGround'
import { cropRoomPicture, lightRoomImage, lightRoomPicture, mixRoomLight, previewPicture, roomBackdrop, type RoomLight } from './roomLight'

const solid = (pass: string) => pass === '#' || pass === '='
const luma = (data: RoomImage['data'], i: number) => data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722

/** Compare four rows on either side of a walkable edge. Sample just these strips, even in long rooms. */
export function faintLedges(map: Pick<RoomPlacement, 'pass' | 'tileSize' | 'backdrop'>, ground: RoomImage,
  pictures: MapPicture[], sources: Record<string, RoomPictureImage>, camera: Point, lights: readonly RoomLight[], brightness: number, lighting: number, viewport?: Point) {
  const tile = map.tileSize
  const rows = Math.min(4, tile)
  const layers = pictures.filter(picture => picture.layer === 'back' && sources[picture.id]).map(picture => {
    const { x, y } = pictureAt({ x: picture.at[0], y: picture.at[1] }, { x: camera[0], y: camera[1] }, picture)
    return { picture, x: Math.round(x), y: Math.round(y), image: cropRoomPicture(sources[picture.id].image, picture.crop) }
  })
  const faint: { x: number; y: number }[] = []
  if (!layers.length && !map.backdrop) return faint
  for (let r = 1; r < map.pass.length; r++) for (let c = 0; c < map.pass[r].length; c++) {
    // Nobody stands under a hazard, as in snapSideRoomFoot.
    if (!solid(map.pass[r][c]) || map.pass[r - 1][c] !== '.') continue
    const x = c * tile, y = r * tile, top = y - rows
    if (viewport && (x + tile <= camera[0] || x >= camera[0] + viewport[0] || y < camera[1] || y >= camera[1] + viewport[1])) continue
    const plain = roomBackdrop({ backdrop: map.backdrop }, x, top, tile, rows, [])
    const back = plain ? mixRoomLight(plain, lightRoomImage(plain, x, top, lights, brightness), lighting)
      : roomImage(tile, rows)
    for (const layer of layers) {
      const { picture, image } = layer
      const { resolution = 1, repeat } = picture
      const left = repeat ? x : Math.max(x, layer.x), start = Math.max(top, layer.y)
      const width = (repeat ? x + tile : Math.min(x + tile, layer.x + Math.ceil(image.width / resolution))) - left
      const height = Math.min(y, layer.y + Math.ceil(image.height / resolution)) - start
      if (width <= 0 || height <= 0) continue
      const strip = previewPicture(image, resolution, { x: left - layer.x, y: start - layer.y, width, height }, !!repeat)
      const lit = lightRoomPicture(strip, { lit: picture.lit, brightness: picture.brightness }, [left, start], lights, brightness, lighting)
      compositeRoomImage(back, lit, left - x, start - top)
    }
    // Water or a back wall drawn in the open cell hides the pictures.
    compositeRoomImage(back, cropRoomPicture(ground, [x, top, tile, rows]), 0, 0)
    let above = 0, below = 0, count = 0
    for (let j = 0; j < rows; j++) for (let i = 0; i < tile; i++) {
      const a = (j * tile + i) * 4
      const b = ((y + j) * ground.width + x + i) * 4
      if (ground.data[b + 3] !== 255 || back.data[a + 3] !== 255) continue
      above += luma(back.data, a)
      below += luma(ground.data, b)
      count++
    }
    if (count < tile * rows / 2) continue
    const gap = Math.abs(above - below) / count
    if (gap < 20) faint.push({ x, y })
  }
  return faint
}
