import type { MapPicture } from '../../../shared/maker/map'
import type { Point } from '../../../shared/maker/projection'
import type { RoomPictureImage, RoomPlacement } from '../../../shared/maker/room'
import { resizeRoom } from '../../../shared/maker/roomResize'
import type { RoomWallSets } from '../../../shared/maker/roomWalls'

// Both labels share the largest visible gap, above and below the two lines.
export function floorLabelX(left: number, right: number, actors: { x: number; width: number }[], zoom: number) {
  let start = left, widest = 0, center = (left + right) / 2
  for (const actor of [...actors].sort((a, b) => a.x - b.x)) {
    const gap = Math.min(right, actor.x * zoom) - start
    if (gap > widest) {
      center = start + gap / 2
      widest = gap
    }
    start = Math.max(start, (actor.x + actor.width) * zoom)
  }
  return right - start > widest ? (right + start) / 2 : center
}

// Count the surface of the solid ground, not the ledges above it.
// Where there is no solid floor, use the lowest footing in each column.
export function floorHeight(room: RoomPlacement) {
  const [width, height] = room.size
  const votes = Array<number>(height).fill(0)
  const ledges = votes.slice()
  for (let x = 0; x < width; x++) {
    let y = height
    while (y && room.pass[y - 1]?.[x] === '#') y--
    if (y === 0) continue
    if (y < height) {
      votes[y]++
      continue
    }
    while (y && !['#', '='].includes(room.pass[y - 1]?.[x])) y--
    if (y) ledges[y - 1]++
  }
  const rows = votes.some(Boolean) ? votes : ledges
  const count = Math.max(...rows)
  return count ? rows.lastIndexOf(count) * room.tileSize : undefined
}

export function standingLine(picture: MapPicture, height: number, standingY?: number) {
  const top = picture.crop?.[1] ?? 0
  if (standingY === undefined || standingY < top || standingY >= top + (picture.crop?.[3] ?? height)) return
  return picture.at[1] + Math.round((standingY - top) / (picture.resolution ?? 1))
}

export function alignPicture(room: RoomPlacement, picture: MapPicture, pixels: number): RoomPlacement {
  return { ...room, pictures: room.pictures?.map(row => row.id === picture.id
    ? { ...row, at: [row.at[0], row.at[1] + pixels] } : row) }
}

// Trim spare rows on one edge and extend the opposite edge in a single edit.
// Keep the pictures fixed, including the distant layers.
export function alignTerrain(room: RoomPlacement, rows: number, walls: RoomWallSets, footprints: Readonly<Record<string, Point>>) {
  const [width, height] = room.size
  const count = Math.abs(rows)
  if (!count || height - count < 2) return
  const trimmed = (y: number) => rows < 0 ? y < count : y >= height - count
  if (room.passEdits.some(edit => trimmed(edit.y)) || room.exits.some(exit => trimmed(exit.cell[1])) ||
      room.terrainDetailEdits?.hidden?.some(({ at }) => trimmed(at[1])) ||
      room.terrainDetailEdits?.pinned?.some(({ at }) => trimmed(at[1]))) return
  const edge = rows < 0 ? 0 : height - 1
  for (let i = 1; i <= count; i++) {
    const y = rows < 0 ? i : edge - i
    if (room.pass[y] !== room.pass[edge] || room.terrain[y].some((id, x) => id !== room.terrain[edge][x])) return
  }
  // The trimmed rows match the row that stays, so what was painted on them is not lost.
  const plain = room.terrainEdits ? { ...room, terrainEdits: room.terrainEdits.filter(({ y }) => !trimmed(y)) } : room
  const cut = resizeRoom(plain, [width, height - count], { mode: 'side', side: rows < 0 ? 'top' : 'bottom' }, walls, footprints)
  if (cut.removed.size || cut.propsToMove.length || cut.placement.goal?.area[3] !== room.goal?.area[3]) return
  const grown = resizeRoom(cut.placement, room.size, { mode: 'side', side: rows < 0 ? 'bottom' : 'top' }, walls, footprints)
  return { ...grown.placement, pictures: room.pictures }
}

// Only promise cover when one other back layer fills the entire exposed strip,
// including at the far end of a scrolling room.
export function coveredTop(room: RoomPlacement, picture: MapPicture, sources: Record<string, RoomPictureImage>, screen: Point, end: number) {
  const top = Math.max(0, picture.at[1])
  if (end <= top) return true
  const down = Math.min(top, Math.max(0, room.size[1] * room.tileSize - screen[1]))
  return room.pictures?.some(row => {
    const image = sources[row.id]?.image
    if (row.id === picture.id || row.layer !== 'back' || !image) return false
    // A slower layer shows its higher rows behind the strip once the camera has gone down.
    const from = top - down * (1 - (row.parallax ?? 1))
    if (row.at[1] > from) return false
    const [x, y, w, h] = row.crop ?? [0, 0, image.width, image.height]
    const scale = row.resolution ?? 1
    const width = screen[0] + Math.max(0, room.size[0] * room.tileSize - screen[0]) * (row.parallax ?? 1)
    if (!row.repeat && (row.at[0] > 0 || row.at[0] + w / scale < width)) return false
    const limit = Math.ceil((end - row.at[1]) * scale)
    if (limit > h) return false
    for (let i = Math.floor((from - row.at[1]) * scale); i < limit; i++) {
      const offset = ((y + i) * image.width + x) * 4
      for (let j = 0; j < w; j++) if (!image.data[offset + j * 4 + 3]) return false
    }
    return true
  })
}
