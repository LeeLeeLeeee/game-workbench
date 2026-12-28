import { heightTileSurfaces, insideHeightSurface, projectHeight, unprojectHeight } from './heightGeometry'
import type { MapV3 } from './map'
import type { Point } from './projection'
import { roomImage, sidePixel, smoothCliff, type RoomImage } from './roomGround'
import type { RoomWallSets } from './roomWalls'

function bounds(points: Point[]) {
  return [
    Math.floor(Math.min(...points.map(([x]) => x))), Math.floor(Math.min(...points.map(([, y]) => y))),
    Math.ceil(Math.max(...points.map(([x]) => x))), Math.ceil(Math.max(...points.map(([, y]) => y)))
  ]
}

// Shade the flat ground only. Take the darker sample at joints so nearby edges don't stack.
function shadeEdge(base: RoomImage, source: RoomImage, a: Point, b: Point, direction: -1 | 1, rise = 0) {
  function shade(x: number, y: number, d: number) {
    if (x < 0 || x >= base.width || y < 0 || y >= base.height || d >= 9) return
    const i = (y * base.width + x) * 4
    const light = 500 - (9 - d) ** 2
    for (let c = i; c < i + 3; c++) base.data[c] = Math.min(base.data[c], Math.round(source.data[c] * light / 500))
  }
  const left = Math.max(0, Math.ceil(Math.min(a[0], b[0]) - 0.5))
  const right = Math.min(base.width, Math.ceil(Math.max(a[0], b[0]) - 0.5))
  for (let x = left; x < right; x++) {
    const edge = a[1] + (x + 0.5 - a[0]) * (b[1] - a[1]) / (b[0] - a[0])
    const start = Math.ceil(edge - 0.5) + (direction < 0 ? -1 : 0)
    for (let d = 0; d < 9; d++) shade(x, start + d * direction, d)
  }
  if (!rise) return
  // The outer end of the face joins the rear rim, with a rounded falloff above and below.
  const bottom = Math.ceil(b[1] - 0.5)
  for (let dx = 0; dx < 9; dx++) {
    const x = b[0] > a[0] ? right + dx : left - 1 - dx
    for (let dy = -rise - 8; dy <= 8; dy++) {
      const gap = Math.max(dy, -rise - dy, 0)
      shade(x, bottom + dy, Math.floor(Math.sqrt(dx * dx + gap * gap)))
    }
  }
}

export function roomHeightImages(ground: RoomImage, map: MapV3, wallSets: RoomWallSets, source = ground) {
  const tiles = heightTileSurfaces(map, ground.floor)
  // Stairs over a hole have no tread texture, even if the hidden lower terrain shares a tileset.
  const hidden = new Set(map.terrains.filter(({ draw }) => draw === false).map(({ id }) => id))
  const bareStairs = new Set(map.stairs.filter(({ cell: [x, y] }) => hidden.has(map.terrain[y][x])).map(({ cell }) => cell.join()))
  const base = { ...ground, data: ground.data.slice() }
  const t = map.tileSize
  const lifted = new Set<string>()
  for (const { cell: [u, v] } of tiles) {
    const key = `${u},${v}`
    if (lifted.has(key)) continue
    lifted.add(key)
    const polygon: Point[] = [[u, v], [u + 1, v], [u + 1, v + 1], [u, v + 1]]
    const [x0, y0, x1, y1] = bounds(polygon.map((p) => projectHeight(map, p)))
    for (let y = Math.max(0, y0); y < Math.min(base.height, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(base.width, x1); x++) {
        const [a, b] = unprojectHeight(map, [x + 0.5, y + 0.5])
        if (Math.floor(a) !== u || Math.floor(b) !== v) continue
        const i = (y * base.width + x) * 4
        base.data.fill(0, i, i + 4)
      }
    }
  }
  const set = Object.hasOwn(wallSets, map.heightFaces) ? wallSets[map.heightFaces] : undefined
  // High bank, inner-top-left (8) exposes both faces. Skip the transparent gutters at the sides.
  const box = !!set?.box && map.heightStep * 2 === t
  const corner = box ? set.high[8] : set?.lowHeight === map.heightStep ? set.low[set.masks[65]] : undefined
  const inset = box ? 1 : 0
  const [dark, light] = (map.heightFaceColors ?? ['#262626', '#e6e6e6']).map((color) =>
    [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16)).concat(255))
  const cliff = smoothCliff(ground, map)
  if (cliff) for (const { surfaces } of tiles) for (const surface of surfaces) {
    const p = surface.points
    if (surface.kind !== 'top') {
      if (surface.low === 0) shadeEdge(base, ground, p[2], p[3], 1, surface.rise)
      continue
    }
    for (const edge of surface.rims) {
      if (edge === 0 || edge === 3) shadeEdge(base, ground, p[edge], p[(edge + 1) % 4], -1)
    }
  }
  const sprites = tiles.map(({ cell, surfaces, sortY }) => {
    const id = map.terrain[cell[1]][cell[0]]
    const style = ground.floor && Object.hasOwn(ground.floor.styles, id) && !bareStairs.has(cell.join()) ? ground.floor.styles[id] : cliff
    const [left, top, right, bottom] = bounds(surfaces.flatMap(({ points }) => points))
    const image = roomImage(right - left, bottom - top)
    for (const surface of surfaces) {
      const [x0, y0, x1, y1] = bounds(surface.points)
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const p: Point = [x + 0.5, y + 0.5]
        if (!insideHeightSurface(surface.points, p)) continue
        const i = ((y - top) * image.width + x - left) * 4
        if (surface.kind === 'top') {
          const sy = y + surface.height
          if (sy < 0 || sy >= ground.height || x < 0 || x >= ground.width) continue
          const j = (sy * ground.width + x) * 4
          image.data.set(ground.data.subarray(j, j + 4), i)
          for (const edge of surface.rims) {
            const [ax, ay] = surface.points[edge], [bx, by] = surface.points[(edge + 1) % 4]
            const cross = (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax)
            if (Math.abs(cross) > Math.hypot(bx - ax, by - ay)) continue
            const front = edge === 1 || edge === 2
            if (!cliff) image.data.set(front ? light : dark, i)
            else {
              for (let c = 0; c < 3; c++) image.data[i + c] = Math.round(ground.data[j + c] * 0.8 + 51)
            }
          }
        } else {
          const [ax, ay] = surface.from, [bx, by] = surface.to
          const u = (p[0] - ax) / (bx - ax)
          if (style) {
            const edge = Math.ceil(ay + u * (by - ay) - 0.5) - 1
            sidePixel(image.data, i, source.data, (edge * source.width + x) * 4, style, surface.kind === 'south', y + surface.rise - edge)
            continue
          }
          const f = surface.span[0] + u * (surface.span[1] - surface.span[0])
          // In a box corner the bright left face includes column t/2.
          const column = Math.floor(surface.kind === 'south' ? f * t / 2 : t - f * t / 2)
          const sx = box && column === t / 2 ? column + 1 : Math.min(t - 1 - inset, Math.max(inset, column))
          const sy = (box ? Math.floor(t / 4) : 0) + Math.floor(t / 4 + f * t / 4 + p[1] - (ay + u * (by - ay)) + map.heightStep + surface.low)
          if (!corner) image.data.set(dark, i)
          else if (sy >= 0 && sy < corner.height) {
            const j = (sy * corner.width + sx) * 4
            image.data.set(corner.data.subarray(j, j + 4), i)
          }
        }
      }
    }
    return { image, x: left, y: top, sortY }
  })
  return { ground: base, sprites }
}
