import { fittedSurfaceVariant, fittedSurfaceWidth } from './fittedTerrainCourse'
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
  surface: boolean
  fittedStone?: true
  /** How many cells a top drawing of continuous ground covers. It carries its top color up to the cell edge. */
  cover?: number
}
interface Candidate extends PlacedDetail { key: string; priority: number; spacedTop: boolean; courseEnd: boolean; cleared?: 'moved' | 'removed' }

const neighbors: Point[] = [[0, -1], [0, 1], [-1, 0], [1, 0]]
const cellKey = ([x, y]: Point) => `${x},${y}`
const siteKey = ({ tileset, terrain, place, at }: DetailSite) => JSON.stringify([tileset, terrain, place, ...at])
const overlaps = ([x, y, w, h]: DetailRect, [a, b, c, d]: DetailRect) =>
  x < a + c && a < x + w && y < b + d && b < y + h

export function afterTerrainPaint<T extends RoomDetailMap>(before: T, after: T): T {
  const edits = after.terrainDetailEdits
  if (!edits) return after
  const sameTerrain = ({ at: [x, y] }: Pick<DetailSite, 'at'>) => before.terrain[y]?.[x] === after.terrain[y]?.[x]
  const hidden = edits.hidden?.filter(sameTerrain)
  const pinned = edits.pinned?.filter(sameTerrain)
  if (hidden?.length === edits.hidden?.length && pinned?.length === edits.pinned?.length) return after
  const terrainDetailEdits = hidden?.length || pinned?.length
    ? { ...(hidden?.length && { hidden }), ...(pinned?.length && { pinned }) }
    : undefined
  return { ...after, terrainDetailEdits }
}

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
  const outside = (x: number, y: number) => x < 0 || y < 0 || x >= cols || y >= rows
  const same = (x: number, y: number, terrain: string, h: number) =>
    map.terrain[y]?.[x] === terrain && level(x, y) === h && !stairs.has(cellKey([x, y]))
  const continues = (x: number, y: number, terrain: string, h: number) =>
    outside(x, y) || same(x, y, terrain, h)
  const edge = (x: number, y: number, terrain: string, h: number) =>
    neighbors.some(([dx, dy]) => !continues(x + dx, y + dy, terrain, h))
  const hidden = new Map(map.terrainDetailEdits?.hidden?.map(entry => [siteKey(entry), entry.moved ? 'moved' as const : 'removed' as const]))
  const occupied = rectangleIndex<{ bounds: DetailRect; exit?: true }>(width)
  for (const exit of map.exits ?? []) {
    const [x, y] = mapCellPosition(settings, ...exit.cell)
    occupied.put({ bounds: [x, y, width, height], exit: true })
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

  const assembled = new Set([...materials.values()].filter(material =>
    material.rule.pieces?.some(piece => piece.depth === 'deep')))

  function candidate(terrain: string, material: DetailMaterial, piece: DetailPiece, at: Point, pinned: boolean): Candidate | undefined {
    if (!material.atlas) return
    const [x, y] = at
    const site = { at, place: piece.place, terrain, tileset: material.tileset }
    const cleared = pinned ? undefined : hidden.get(siteKey(site))
    if (!pinned && !piece.chance) return
    const h = level(x, y)
    const [w, d] = piece.cells
    const fullRow = settings.view === 'side' && w <= 3 && d === 1 &&
      piece.offset[0] === 0 && piece.offset[1] === 0 && piece.rect[2] === w * width && piece.rect[3] === height
    const course = fullRow && piece.place === 'inside'
    if (piece.depth && !course) return
    const fitted = assembled.has(material) && fullRow && (course || piece.place === 'top')
    const courseEnd = (course || fitted) && w === 1
    const cover = fullRow && !fitted && piece.place === 'top' && piece.chance === 100
    // A cleared place only keeps the single cover, which closes the ground after the layout is settled.
    if (cleared && !(cover && w === 1)) return
    if (cover && !pinned && Array.from({ length: w - 1 }, (_, i) => hidden.get(siteKey({ ...site, at: [x + i + 1, y] })))
      .includes('removed')) return
    // Offset the repeating two- and three-cell pattern by one cell per row.
    const rowOffset = y + seed - 1
    const fittedPhase = ((x + rowOffset) % 5 + 5) % 5
    const openSurface = (at: number, span: number) => y > 0 && at >= 0 && at + span <= cols &&
      Array.from({ length: span }, (_, i) => at + i).every(cx => same(cx, y, terrain, h) && !same(cx, y - 1, terrain, h))
    if (fitted && !pinned && w > 1) {
      const selectedWidth = course ? (fittedPhase === 0 ? 2 : fittedPhase === 2 ? 3 : 0) :
        fittedSurfaceWidth(x, rowOffset, openSurface)
      if (selectedWidth !== w) return
    }
    for (let cy = y; cy < y + d; cy++) {
      for (let cx = x; cx < x + w; cx++) {
        if (!same(cx, cy, terrain, h)) return
        if (course) {
          if (piece.depth === 'deep') {
            if (!continues(cx, cy - 1, terrain, h) || !continues(cx, cy - 2, terrain, h)) return
          } else if (!same(cx, cy - 1, terrain, h) || continues(cx, cy - 2, terrain, h)) return
        } else if (piece.place === 'inside' && edge(cx, cy, terrain, h)) return
      }
    }
    if (piece.place === 'top' && y === 0 || piece.place === 'bottom' && y + d === rows) return
    if (piece.place !== 'inside') for (let cx = x; cx < x + w; cx++) {
      if (settings.view === 'quarter') {
        if (piece.place === 'top' && !edge(cx, y, terrain, h)) return
        if (piece.place === 'bottom' && !([[1, 0], [0, 1]] as Point[]).some(([dx, dy]) => {
          const bx = cx + dx, by = y + d - 1 + dy
          if (outside(bx, by)) return false
          return level(bx, by) < h || (thickness > 0 && !same(bx, by, terrain, h))
        })) return
      } else if (piece.place === 'top' ? same(cx, y - 1, terrain, h) : same(cx, y + d, terrain, h)) return
    }
    const [left, top] = mapCellPosition(settings, x, y)
    // A full top drawing also covers the face of solid ground. On a ledge keep room for the underside stones.
    let source = piece.rect
    if (fullRow && w > 1 && piece.place === 'top' && Array.from({ length: w }, (_, i) => x + i)
      .every(cx => !continues(cx, y + 1, terrain, h))) {
      const underside = material.rule.pieces?.find(mark => mark.place === 'bottom' && mark.cells[0] > 1 &&
        mark.cells[1] === 1 && mark.offset[1] > 0 && mark.offset[1] + mark.rect[3] === height)
      if (underside) source = [piece.rect[0], piece.rect[1], piece.rect[2], underside.offset[1]]
    }
    const bounds: DetailRect = [left + piece.offset[0], top + piece.offset[1], source[2], source[3]]
    if (occupied.some(bounds, () => true)) return
    const key = JSON.stringify([seed, material.tileset, terrain, piece.id, x, y])
    if (!pinned && priority(key + ':chance') % 100 >= piece.chance) return
    // A lone one-cell ledge keeps its square drawing. The rounded ground outline would leave only a peak to stand on.
    const joined = same(x - 1, y, terrain, h) || same(x + 1, y, terrain, h)
    const surface = course || fitted || (cover && joined) || (settings.view === 'side' && piece.place !== 'inside' && w > 1 &&
      piece.offset[1] >= 0 && piece.offset[1] + piece.rect[3] <= d * height)
    // Prefer alternating two- and three-cell starts on each row. Competing drawings still use the hash.
    const courseRow = course ? y - 1 : y
    const phase = (x + (course ? 1 : 0) +
      priority(JSON.stringify([seed, material.tileset, terrain, course ? 'top' : piece.place, courseRow])) % 5) % 5
    const preferred = !fitted && surface && (w === 2 && phase === 0 || w === 3 && phase === 2)
    const spacedTop = settings.view === 'side' && piece.place === 'top' && w === 1 && piece.offset[1] < 0
    if (spacedTop && occupied.some([bounds[0] - width, bounds[1], bounds[2] + 2 * width, bounds[3]], entry => entry.exit === true)) return
    const twins = fitted && piece.place === 'top' ? material.rule.pieces?.filter(other => other.place === 'top' &&
      other.cells[0] === w && other.cells[1] === 1 && other.offset[0] === 0 && other.offset[1] === 0 &&
      other.rect[2] === w * width && other.rect[3] === height) : undefined
    const alternate = twins?.length && twins[fittedSurfaceVariant(x, w, rowOffset, openSurface) % twins.length] === piece
    return { ...site, id: piece.id, bounds, source, atlas: material.atlas, pinned, key,
      surface, ...(fitted && { fittedStone: true }), ...(cover && { cover: w }), ...(cleared && { cleared }), spacedTop, courseEnd,
      priority: priority(key) + (preferred || alternate ? 0x200000000 : 0) + (course ? 0x100000000 : 0) }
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
  const byDrawing = new Map<string, Candidate>()
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const terrain = map.terrain[y][x]
      const material = materials.get(terrain)
      if (!material?.atlas) continue
      for (const piece of material.rule.pieces ?? []) {
        const entry = candidate(terrain, material, piece, [x, y], false)
        if (!entry) continue
        candidates.push(entry)
        if (!entry.courseEnd && !entry.cleared) index.put(entry)
        if (entry.place === 'inside' && !entry.surface) byDrawing.set(entry.key, entry)
      }
    }
  }
  const outranks = (other: Candidate, entry: Candidate) =>
    other.priority > entry.priority || (other.priority === entry.priority && other.key < entry.key)
  for (const entry of candidates) {
    if (entry.courseEnd || entry.cleared) continue
    const [x, y] = entry.at
    let repeated = false
    if (entry.place === 'inside' && !entry.surface) {
      for (let dy = -3; dy <= 3 && !repeated; dy++) {
        for (let dx = -3; dx <= 3 && !repeated; dx++) {
          const other = byDrawing.get(JSON.stringify([seed, entry.tileset, entry.terrain, entry.id, x + dx, y + dy]))
          repeated = !!other && outranks(other, entry)
        }
      }
    }
    if (repeated) continue
    if (entry.spacedTop) {
      const [left, top, w, h] = entry.bounds
      if (index.some([left - 2 * width, top, w + 4 * width, h],
        other => other.spacedTop && other.terrain === entry.terrain && other.at[1] === y &&
          Math.abs(other.at[0] - x) < 3 && outranks(other, entry))) continue
    }
    // A defeated neighbor still participates. An edit cannot ripple through it.
    if (!index.some(entry.bounds, other => outranks(other, entry))) placed.push(entry)
  }
  // Fit single stones into the gaps left by wide stones without changing the wide layout.
  for (const entry of placed) occupied.put(entry)
  for (const entry of candidates.filter(entry => entry.courseEnd).sort((a, b) => outranks(a, b) ? -1 : 1)) {
    if (occupied.some(entry.bounds, () => true)) continue
    occupied.put(entry)
    placed.push(entry)
  }
  // A wide cover that lost its place can still have beaten the single one, leaving the cell bare.
  const kept = new Set(placed)
  const bare: PlacedDetail[] = []
  for (const entry of candidates.filter(entry => entry.cover === 1 && !kept.has(entry))
    .sort((a, b) => outranks(a, b) ? -1 : 1)) {
    if (occupied.some(entry.bounds, () => true)) continue
    occupied.put(entry)
    if (entry.cleared === 'removed') bare.push(entry)
    else placed.push(entry)
  }
  /** `bare`: cells the user cleared. They stay without a drawing and only carry on the top line of the ground. */
  return { depthAt, pieces: placed as PlacedDetail[], bare }
}
