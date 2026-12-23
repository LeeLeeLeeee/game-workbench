import { mapCellPosition, mapTileHeight, type MapSettings, type MapV2, type MapV3 } from './map'
import type { Point } from './projection'
import type { RoomImage } from './roomGround'
import type { DepthPicture, DetailPiece, DetailRect, DetailSide, DetailSite } from './terrainDetail'

export type RoomDetailMap = Pick<MapV2, 'terrain' | 'terrains'> &
  Partial<Pick<MapV3, 'seed' | 'heights' | 'stairs' | 'exits' | 'terrainDetailEdits'>>
export interface DetailMaterial { tileset: string; rule: DetailSide; atlas?: RoomImage; animated?: boolean }
export interface PlacedDetail extends DetailSite {
  id: string
  pinned: boolean
  bounds: DetailRect
  source: DetailRect
  atlas: RoomImage
}
interface Candidate extends PlacedDetail { key: string; priority: number }

const neighbors: Point[] = [[0, -1], [0, 1], [-1, 0], [1, 0]]
const cellKey = ([x, y]: Point) => `${x},${y}`
const siteKey = ({ tileset, terrain, place, at }: DetailSite) => JSON.stringify([tileset, terrain, place, ...at])
const overlaps = ([x, y, w, h]: DetailRect, [a, b, c, d]: DetailRect) =>
  x < a + c && a < x + w && y < b + d && b < y + h

function priority(key: string) {
  let n = 2166136261
  for (let i = 0; i < key.length; i++) n = Math.imul(n ^ key.charCodeAt(i), 16777619)
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return (n ^ (n >>> 16)) >>> 0
}

// Projected rectangles can span several cells. Bucket them so comparison stays local.
function rectangleIndex<T extends { bounds: DetailRect }>(step: number) {
  const buckets = new Map<string, T[]>()
  function keys([x, y, w, h]: DetailRect) {
    const result: string[] = []
    for (let row = Math.floor(y / step); row <= Math.floor((y + h - 1) / step); row++) {
      for (let col = Math.floor(x / step); col <= Math.floor((x + w - 1) / step); col++) result.push(cellKey([col, row]))
    }
    return result
  }
  return {
    put(value: T) {
      for (const key of keys(value.bounds)) {
        const bucket = buckets.get(key)
        if (bucket) bucket.push(value)
        else buckets.set(key, [value])
      }
    },
    some(bounds: DetailRect, test: (value: T) => boolean) {
      return keys(bounds).some(key => buckets.get(key)?.some(value => overlaps(bounds, value.bounds) && test(value)))
    }
  }
}

export function roomTerrainDetail(settings: MapSettings, map: RoomDetailMap, materials: ReadonlyMap<string, DetailMaterial>, thickness = 0) {
  const [cols, rows] = settings.size
  const width = settings.tileSize
  const height = mapTileHeight(settings)
  const seed = map.seed ?? 1
  const level = (x: number, y: number) => Number(map.heights?.[y]?.[x] ?? 0)
  const stairs = new Set(map.stairs?.map(({ cell }) => cellKey(cell)))
  const same = (x: number, y: number, terrain: string, h: number) =>
    map.terrain[y]?.[x] === terrain && level(x, y) === h && !stairs.has(cellKey([x, y]))
  const edge = (x: number, y: number, terrain: string, h: number) =>
    neighbors.some(([dx, dy]) => !same(x + dx, y + dy, terrain, h))
  const hidden = new Set(map.terrainDetailEdits?.hidden?.map(siteKey))
  const occupied = rectangleIndex<{ bounds: DetailRect }>(width)
  for (const exit of map.exits ?? []) {
    const [x, y] = mapCellPosition(settings, ...exit.cell)
    occupied.put({ bounds: [x, y, width, height] })
  }

  function depthAt(x: number, y: number): DepthPicture | undefined {
    const terrain = map.terrain[y][x]
    const material = materials.get(terrain)
    const depth = material?.atlas && !material.animated ? material.rule.depth : undefined
    if (!depth || stairs.has(cellKey([x, y]))) return
    const h = level(x, y)
    if (edge(x, y, terrain, h)) return
    const kind = neighbors.some(([dx, dy]) => edge(x + dx, y + dy, terrain, h)) ? 'near' : 'deep'
    const pictures = depth[kind]
    if (!pictures?.length) return
    let roll = priority(JSON.stringify([seed, material?.tileset, terrain, x, y, kind])) % pictures.reduce((n, picture) => n + picture.weight, 0)
    return pictures.find(({ weight }) => (roll -= weight) < 0)
  }

  function candidate(terrain: string, material: DetailMaterial, piece: DetailPiece, at: Point, pinned: boolean): Candidate | undefined {
    if (!material.atlas) return
    const [x, y] = at
    const site = { at, place: piece.place, terrain, tileset: material.tileset }
    if (!pinned && (hidden.has(siteKey(site)) || !piece.chance)) return
    const h = level(x, y)
    const [w, d] = piece.cells
    for (let cy = y; cy < y + d; cy++) {
      for (let cx = x; cx < x + w; cx++) {
        if (!same(cx, cy, terrain, h)) return
        if (piece.place === 'inside' && edge(cx, cy, terrain, h)) return
      }
    }
    if (piece.place !== 'inside') {
      if (settings.view === 'quarter') {
        if (piece.place === 'top' && !edge(x, y, terrain, h)) return
        if (piece.place === 'bottom' && !([[1, 0], [0, 1]] as Point[]).some(([dx, dy]) => {
          const outside = map.terrain[y + dy]?.[x + dx] === undefined
          return outside ? thickness > 0 || h > 0 : level(x + dx, y + dy) < h
        })) return
      } else if (piece.place === 'top' ? same(x, y - 1, terrain, h) : same(x, y + d, terrain, h)) return
    }
    const [left, top] = mapCellPosition(settings, x, y)
    const bounds: DetailRect = [left + piece.offset[0], top + piece.offset[1], piece.rect[2], piece.rect[3]]
    if (occupied.some(bounds, () => true)) return
    const key = JSON.stringify([seed, material.tileset, terrain, piece.id, x, y])
    if (!pinned && priority(key + ':chance') % 100 >= piece.chance) return
    return { ...site, id: piece.id, bounds, source: piece.rect, atlas: material.atlas, pinned, key, priority: priority(key) }
  }

  const placed: Candidate[] = []
  for (const { tileset, terrain, piece, at } of map.terrainDetailEdits?.pinned ?? []) {
    const material = materials.get(terrain)
    if (!material || material.tileset !== tileset) continue
    const drawing = material.rule.pieces?.find(({ id }) => id === piece)
    const entry = drawing && candidate(terrain, material, drawing, at, true)
    if (!entry) continue
    occupied.put(entry)
    placed.push(entry)
  }

  const candidates: Candidate[] = []
  const index = rectangleIndex<Candidate>(width)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const terrain = map.terrain[y][x]
      const material = materials.get(terrain)
      if (!material?.atlas) continue
      for (const piece of material.rule.pieces ?? []) {
        const entry = candidate(terrain, material, piece, [x, y], false)
        if (!entry) continue
        candidates.push(entry)
        index.put(entry)
      }
    }
  }
  for (const entry of candidates) {
    // A defeated neighbor still participates. An edit cannot ripple through it.
    if (!index.some(entry.bounds, other => other.priority > entry.priority ||
      (other.priority === entry.priority && other.key < entry.key))) placed.push(entry)
  }
  return { depthAt, pieces: placed as PlacedDetail[] }
}
