import { isDesignBackground, mapCellPosition, mapTileHeight, type MapPicture } from './map'
import type { RoomPlacement } from './room'
import type { RoomImage } from './roomGround'
import type { Point } from './projection'

export function repaintSource(map: RoomPlacement) {
  const backs = map.pictures?.filter(p => p.layer === 'back' && !p.prop) ?? []
  if (map.view === 'side' && (backs.length > 1 || map.pictures?.some(p => p.background))) return 'paint'
  return backs.find(p => isDesignBackground(p.id)) ?? (backs.length === 1 ? backs[0] : undefined)
}

/** The image model draws no longer than 3:1, so a longer picture always comes back in another shape. */
export const repaintTooLong = (width: number, height: number) => Math.max(width / height, height / width) > 3.03
export const repaintTooLongMessage = '한쪽이 3배보다 긴 배경은 AI가 같은 비율로 그리지 못합니다. aixel Paint에서 고쳐 주세요.'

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
  // Each picture is judged by its own colours, so a brighter or darker repaint alone raises nothing.
  const images = [before, after]
  const totals = images.map(() => ({ walk: [0, 0, 0, 0], hazard: [0, 0, 0, 0] }))
  const boundary: Point[] = []
  map.pass.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const [a, b] = mapCellPosition(map, x, y)
      const right = row[x + 1], down = map.pass[y + 1]?.[x]
      if (right && right !== row[x]) path += diamond ? `M${a+w} ${b+h/2}l${-w/2} ${h/2}` : `M${a+w} ${b}v${h}`
      if (down && down !== row[x]) path += diamond ? `M${a} ${b+h/2}l${w/2} ${h/2}` : `M${a} ${b+h}h${w}`
      if (row[x] !== '.' && row[x] !== '!') continue
      images.forEach((image, k) => {
        const total = totals[k][row[x] === '.' ? 'walk' : 'hazard']
        for (const color of samples(image, x, y)) {
          color.forEach((c, i) => total[i] += c)
          total[3]++
        }
      })
      if (row[x] === '!' && [right, down, row[x-1], map.pass[y-1]?.[x]].includes('.')) boundary.push([x, y])
    }
  })
  const [old, now] = totals.map(({ walk, hazard }) => {
    if (!walk[3] || !hazard[3]) return null
    const direction = [0, 1, 2].map(i => walk[i] / walk[3] - hazard[i] / hazard[3])
    const distance = Math.hypot(...direction)
    if (distance < 65) return null
    return (c: number[]) => c.reduce((sum, v, i) => sum + (v - hazard[i] / hazard[3]) * direction[i], 0) > distance ** 2 * 0.85
  })
  if (!old) return { path, cells }
  // A repaint that lost the contrast has no colours of its own to go by.
  const likeLand = now ?? old
  for (const point of boundary) {
    const colors = samples(before, ...point)
    if (colors.length >= 12 && colors.filter(old).length <= 4 && samples(after, ...point).filter(likeLand).length >= 10) cells.push(point)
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

export function repaintPrompt(text: string, width: number, height: number, hero: boolean, repeat = false) {
  return text.trim() + `\n\n첫 그림과 같은 ${width}×${height} 비율의 배경 한 장만 만듭니다. 통행과 배치는 이미 정해졌습니다. 카메라, 배율, 기울기, 여백과 투명 영역을 유지하고 지형과 물가, 바닥과 발판, 장애물의 위치와 크기를 그대로 지켜 주세요.${repeat ? ' 옆으로 되풀이되는 그림이니 왼쪽 끝과 오른쪽 끝이 이어지게 그려 주세요.' : ''}${hero ? ' 두 번째 그림은 그림체만 참고하세요.' : ''} 인물, 글자, 테두리, 격자, 새 물건이나 그림자를 추가하지 마세요.`
}
