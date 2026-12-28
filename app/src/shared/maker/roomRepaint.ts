import { isDesignBackground, mapCellPosition, mapTileHeight, type MapPicture } from './map'
import type { RoomPlacement } from './room'
import type { RoomImage } from './roomGround'
import type { Point } from './projection'

export function repaintSource(map: RoomPlacement) {
  const backs = map.pictures?.filter(p => p.layer === 'back' && !p.prop) ?? []
  if (map.view === 'side' && (backs.length > 1 || map.pictures?.some(p => p.background))) return 'paint'
  return backs.find(p => isDesignBackground(p.id)) ?? (backs.length === 1 ? backs[0] : undefined)
}

export function replaceRepaint(map: RoomPlacement, id: string, result: MapPicture): RoomPlacement {
  const pictures = map.pictures?.map(p => {
    if (p.id !== id) return p
    const { singleBackground: _link, ...keep } = p
    return { ...keep, id: result.id, file: result.file }
  })
  return { ...map, pictures }
}

export function repaintEdges(map: RoomPlacement, picture: MapPicture, before: RoomImage, after: RoomImage) {
  const w = map.tileSize, h = mapTileHeight(map), diamond = map.view === 'quarter'
  const [cx, cy, width, height] = picture.crop ?? [0, 0, before.width, before.height]
  const resolution = picture.resolution ?? 1
  const cells: Point[] = []
  let path = ''
  // Use the room's own walkable and hazardous floor colours. Ignore ambiguous palettes.
  function samples(image: RoomImage, x: number, y: number) {
    const [left, top] = mapCellPosition(map, x, y)
    const colors: number[][] = []
    for (let i = 1; i <= 4; i++) for (let j = 1; j <= 4; j++) {
      const u = diamond ? (5 + i - j) / 10 : i / 5, v = diamond ? (i + j) / 10 : j / 5
      const px = Math.floor((left + u * w - picture.at[0]) * resolution)
      const py = Math.floor((top + v * h - picture.at[1]) * resolution)
      if (px < 0 || py < 0 || px >= width || py >= height) continue
      const k = ((py + cy) * image.width + px + cx) * 4
      if (image.data[k + 3] >= 128) colors.push([image.data[k], image.data[k + 1], image.data[k + 2]])
    }
    return colors
  }
  const walk = [0, 0, 0, 0], hazard = [0, 0, 0, 0]
  const boundary: Point[] = []
  map.pass.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const [a, b] = mapCellPosition(map, x, y)
      const right = row[x + 1], down = map.pass[y + 1]?.[x]
      if (right && right !== row[x]) path += diamond ? `M${a+w} ${b+h/2}l${-w/2} ${h/2}` : `M${a+w} ${b}v${h}`
      if (down && down !== row[x]) path += diamond ? `M${a} ${b+h/2}l${w/2} ${h/2}` : `M${a} ${b+h}h${w}`
      if (row[x] !== '.' && row[x] !== '!') continue
      const total = row[x] === '.' ? walk : hazard
      for (const color of samples(before, x, y)) {
        color.forEach((c, i) => total[i] += c)
        total[3]++
      }
      if (row[x] === '!' && [right, down, row[x-1], map.pass[y-1]?.[x]].includes('.')) boundary.push([x, y])
    }
  })
  if (!walk[3] || !hazard[3]) return { path, cells }
  const direction = [0, 1, 2].map(i => walk[i] / walk[3] - hazard[i] / hazard[3])
  const distance = Math.hypot(...direction)
  if (distance < 65) return { path, cells }
  const likeLand = (c: number[]) => c.reduce((sum, v, i) => sum + (v - hazard[i] / hazard[3]) * direction[i], 0) > distance ** 2 * 0.85
  for (const point of boundary) {
    const old = samples(before, ...point)
    if (old.length >= 12 && old.filter(likeLand).length <= 4 && samples(after, ...point).filter(likeLand).length >= 10) cells.push(point)
  }
  return { path, cells }
}

export type RepaintRequest = {
  action: 'start'; revision: string; prompt: string; hash: string; heroHash?: string
} | { action: 'status' } | { action: 'discard'; token: string } | { action: 'apply'; revision: string; token: string }

export type RepaintJob = { token: string; revision: string; picture: MapPicture; hash: string; prompt: string }
export type RepaintState = { status: 'idle' } | { status: 'failed'; message: string; token: string } |
  (RepaintJob & ({ status: 'running' } | { status: 'ready'; image: RoomImage; restoredPercent: number; size: Point })) |
  { status: 'applied'; result: import('./room').RoomPictureImport }

export function repaintPrompt(text: string, width: number, height: number, hero: boolean) {
  return text.trim() + `\n\n첫 그림과 같은 ${width}×${height} 비율의 배경 한 장만 만듭니다. 통행과 배치는 이미 정해졌습니다. 카메라, 배율, 기울기, 여백과 투명 영역을 유지하고 지형과 물가, 바닥과 발판, 장애물의 위치와 크기를 그대로 지켜 주세요.${hero ? ' 두 번째 그림은 그림체만 참고하세요.' : ''} 인물, 글자, 테두리, 격자, 새 물건이나 그림자를 추가하지 마세요.`
}
