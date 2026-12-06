import { DESIGN_BACKGROUND_ID, mapCanvas, mapCellPosition, mapTileHeight, type MapSettings, type MapV2 } from './map'
import type { RoomPlacement } from './room'
import { roomResizeSource, roomResizeSteps } from './roomResize'
import { chooseTilesetVariant, diamondPixel, normalizeBlob, type TilesetLayout, type TilesetSide } from './tileset'
import rules from './tilesetRules.json'

export interface RoomImage { width: number; height: number; data: Uint8Array }
export type RegisteredRoomGround = RoomImage & {
  hiddenTerrains: string[]
  designBackground?: boolean
  side?: Pick<MapV2, 'size' | 'terrain' | 'terrains'>
}
export interface RoomTiles { upper: string; lower: string; layout: TilesetLayout; tiles: Record<number, RoomImage>; lowerImage: RoomImage; variants?: Record<TilesetSide, { images: RoomImage[]; weights: number[] }> }

export function roomImage(width: number, height: number): RoomImage {
  return { width, height, data: new Uint8Array(width * height * 4) }
}

type GroundPlacement = Pick<RoomPlacement, 'terrain' | 'terrains' | 'resizeChanges' | 'tilesets' | 'pictures'>

export function hasDesignBackground(pictures: MapV2['pictures']): boolean {
  return pictures?.some(({ id, layer }) => id === DESIGN_BACKGROUND_ID && layer === 'back') ?? false
}

function resizedSideGround(settings: MapSettings, map: GroundPlacement, source: RoomImage, side: NonNullable<RegisteredRoomGround['side']>,
  fallback?: RoomImage): RoomImage | null {
  const steps = roomResizeSteps(settings.size, map.resizeChanges ?? []).reverse()
  const originalSize = steps.at(-1)?.before ?? settings.size
  if (originalSize.some((length, axis) => length !== side.size[axis])) return null
  const oldStyles = new Map(side.terrains.map(({ id, color, draw }) => [id, draw === false ? null : color]))
  const styles = new Map(map.terrains.map(({ id, color, draw }) => [id, draw === false ? null : color]))
  if (!steps.length && map.terrain.every((row, y) => row.every((id, x) =>
    id === side.terrain[y][x] && oldStyles.get(id) === styles.get(id)))) return source
  const t = settings.tileSize
  const base = fallback ?? renderRoomGround(settings, map, []).image
  const image = { ...base, data: base.data.slice() }
  map.terrain.forEach((row, y) => row.forEach((id, x) => {
    let at: [number, number] | null = [x, y]
    for (const { change, before } of steps) {
      at = roomResizeSource(at, before, change)
      if (!at) return
    }
    const [sx, sy] = at
    if (id !== side.terrain[sy]?.[sx] || oldStyles.get(id) !== styles.get(id)) return
    for (let line = 0; line < t; line++) {
      const start = ((sy * t + line) * source.width + sx * t) * 4
      const dest = ((y * t + line) * image.width + x * t) * 4
      image.data.set(source.data.subarray(start, start + t * 4), dest)
    }
  }))
  return image
}

/** Reuses registered pixels when no tiles or materials are linked. */
export function registeredRoomGround(settings: MapSettings, map: GroundPlacement, source: RegisteredRoomGround | null,
  fallback?: RoomImage): RoomImage | null {
  if (!source || map.tilesets.length || map.terrains.some(({ material }) => material) || !!source.designBackground !== hasDesignBackground(map.pictures)) return null
  if (source.side) return resizedSideGround(settings, map, source, source.side, fallback)
  const hidden = map.terrains.filter(({ draw }) => draw === false).map(({ id }) => id)
  if (source.hiddenTerrains.some((id) => !hidden.includes(id))) return null
  const newlyHidden = new Set(hidden.filter((id) => !source.hiddenTerrains.includes(id)))
  if (newlyHidden.size === 0) return source
  if (settings.view !== 'side') return null
  const { tileSize } = settings
  const [width, height] = mapCanvas(settings)
  if (source.width !== width || source.height !== height) return null
  const data = source.data.slice()
  map.terrain.forEach((row, y) => row.forEach((id, x) => {
    if (!newlyHidden.has(id)) return
    for (let dy = 0; dy < tileSize; dy++) {
      const start = ((y * tileSize + dy) * width + x * tileSize) * 4
      data.fill(0, start, start + tileSize * 4)
    }
  }))
  return { width, height, data }
}

/** Pillow's integer RGBA alpha composite, including its rounding for translucent pixels. */
export function compositeRoomImage(target: RoomImage, source: RoomImage, left: number, top: number,
  includes?: (x: number, y: number) => boolean, pick?: { tiles: Int16Array; mask: number }): void {
  const dst = target.data, src = source.data
  const divide255 = (n: number): number => ((n >> 8) + n) >> 8
  for (let y = Math.max(0, -top); y < Math.min(source.height, target.height - top); y++) {
    for (let x = Math.max(0, -left); x < Math.min(source.width, target.width - left); x++) {
      const s = (y * source.width + x) * 4, d = ((y + top) * target.width + x + left) * 4
      const alpha = src[s + 3]
      if (alpha === 0 || (includes && !includes(x + left, y + top))) continue
      if (pick) pick.tiles[d / 4] = pick.mask
      if (alpha === 255 || dst[d + 3] === 0) {
        for (let c = 0; c < 4; c++) dst[d + c] = src[s + c]
        continue
      }
      const blend = dst[d + 3] * (255 - alpha)
      const outAlpha = alpha * 255 + blend
      const first = Math.floor(alpha * 255 * 255 * 128 / outAlpha), second = 255 * 128 - first
      for (let c = 0; c < 3; c++) dst[d + c] = divide255(src[s + c] * first + dst[d + c] * second + 128 * 128) >> 7
      dst[d + 3] = divide255(outAlpha + 128)
    }
  }
}

const corners = [{ dx: -1, dy: -1, bit: 1 }, { dx: 0, dy: -1, bit: 2 }, { dx: 0, dy: 0, bit: 4 }, { dx: -1, dy: 0, bit: 8 }]
const pairKey = (ids: Iterable<string>): string => JSON.stringify([...new Set(ids)].sort())
const upperTile = (set: RoomTiles): RoomImage => set.tiles[set.layout === 47 ? 255 : 15]

function pureTile(set: RoomTiles, side: TilesetSide, seed: number, x: number, y: number): RoomImage {
  const variants = set.variants?.[side]
  const index = variants ? chooseTilesetVariant(seed, x, y, variants.weights) : 0
  return variants?.images[index - 1] ?? (side === 'upper' ? upperTile(set) : set.lowerImage)
}

/** Python sorts strings by code point, including characters outside the BMP. */
function terrainOrder(a: string, b: string): number {
  let offset = 0
  for (const letter of a) {
    const other = b.codePointAt(offset)
    if (other === undefined) return 1
    const difference = letter.codePointAt(0)! - other
    if (difference) return difference
    offset += letter.length
  }
  return offset - b.length
}

/** Mirrors tools/make/map_geometry.py::render_ground. The parity test covers both implementations. */
export function renderRoomGround(settings: MapSettings, map: Pick<MapV2, 'terrain' | 'terrains'> & Partial<Pick<MapV2, 'seed' | 'pictures'>>, sets: readonly RoomTiles[], tileAtPixel?: Int16Array, materials?: Readonly<Record<string, RoomImage>>): {
  image: RoomImage; missingTilesets: MapV2['missingTilesets']; junctions: number
} {
  const [width, height] = mapCanvas(settings)
  const [cols, rows] = settings.size
  const w = settings.tileSize, h = mapTileHeight(settings)
  const image = roomImage(width, height)
  tileAtPixel?.fill(-2)
  const pick = (mask: number) => tileAtPixel && { tiles: tileAtPixel, mask }
  const hidden = new Set(map.terrains.filter((t) => t.draw === false).map((t) => t.id))
  const pairs = new Map<string, RoomTiles>(), pure = new Map<string, { set: RoomTiles; side: TilesetSide }>()
  const seed = map.seed ?? 1
  const blocks = new Map<string, RoomImage>()
  const mask = Array.from({ length: w * h }, (_, i) => settings.view !== 'quarter' || diamondPixel(i % w, Math.floor(i / w), w, h))
  const designBack = hasDesignBackground(map.pictures)
  for (const t of designBack ? [] : map.terrains) {
    const block = roomImage(w, h)
    const rgb = parseInt(t.color.slice(1), 16)
    mask.forEach((inside, i) => { if (inside) block.data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], i * 4) })
    blocks.set(t.id, block)
  }
  type MaterialTexture = { source: RoomImage; tiles: Map<number, RoomImage> }
  const direct = new Map<string, MaterialTexture>()
  for (const { id, material } of map.terrains) {
    const source = material ? materials?.[material] : undefined
    if (source) direct.set(id, { source, tiles: new Map() })
  }
  // Adjacent diamonds see the same texture at a given output pixel.
  const materialTile = ({ source, tiles }: MaterialTexture, left: number, top: number): RoomImage => {
    const phaseX = left % w, phaseY = top % w
    const phase = phaseY * w + phaseX
    const cached = tiles.get(phase)
    if (cached) return cached
    const tile = roomImage(w, h)
    mask.forEach((inside, i) => {
      if (!inside) return
      const x = (phaseX + i % w) % w
      const y = (phaseY + Math.floor(i / w)) % w
      const start = (y * w + x) * 4
      tile.data.set(source.data.subarray(start, start + 4), i * 4)
    })
    tiles.set(phase, tile)
    return tile
  }
  for (const set of sets) {
    const key = pairKey([set.upper, set.lower])
    if (!pairs.has(key)) pairs.set(key, set)
    if (!pure.has(set.upper)) pure.set(set.upper, { set, side: 'upper' })
    if (!pure.has(set.lower)) pure.set(set.lower, { set, side: 'lower' })
  }

  const coords = (x: number, y: number): number => Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))
  const terrainAt = (i: number): string => map.terrain[Math.floor(i / cols)][i % cols]
  const adjacent = (x: number, y: number): string[] => rules.neighbors.map(({ dx, dy }) => terrainAt(coords(x + dx, y + dy)))
  const cornerCells = (x: number, y: number): number[] => corners.map(({ dx, dy }) => coords(x + dx, y + dy))
  const blocked = new Set<number>()
  const missing = new Map<string, { a: string; b: string }>()
  let junctions = 0
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= cols; x++) {
      const around = cornerCells(x, y)
      const ids = [...new Set(around.map(terrainAt))].filter((id) => !direct.has(id)).sort(terrainOrder)
      if (ids.length > 2) {
        junctions++
        around.forEach((i) => blocked.add(i))
      }
      ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => {
        const key = pairKey([a, b])
        if (pairs.has(key)) return
        missing.set(key, { a, b })
        around.forEach((cell) => blocked.add(cell))
      }))
    }
  }
  const blobPairs = [...pairs.values()].filter((set) => set.layout === 47)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const own = map.terrain[y][x]
      const ids = new Set([own, ...adjacent(x, y)].filter((id) => !direct.has(id)))
      if (!direct.has(own) && ids.size > 2 && blobPairs.some((set) => set.upper === own && ids.has(set.lower))) {
        blocked.add(y * cols + x)
        junctions++
      }
    }
  }

  const field = new Uint8Array(width * height)
  const footprint = (left: number, top: number, apply: (i: number) => void): void => {
    for (let y = Math.max(0, -top); y < Math.min(h, height - top); y++) {
      for (let x = Math.max(0, -left); x < Math.min(w, width - left); x++) {
        if (mask[y * w + x]) apply((y + top) * width + x + left)
      }
    }
  }
  const clear = (left: number, top: number): void => footprint(left, top, (i) => image.data.fill(0, i * 4, i * 4 + 4))
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const id = map.terrain[y][x], block = blocks.get(id)
      const [left, top] = mapCellPosition(settings, x, y)
      if (hidden.size) footprint(left, top, (i) => { field[i] = 255 })
      if (hidden.has(id)) continue
      const texture = direct.get(id)
      if (texture) {
        compositeRoomImage(image, materialTile(texture, left, top), left, top, undefined, pick(-2))
        continue
      }
      const material = pure.get(id)
      let tile = block, bitmask = -2
      if (material && !blocked.has(y * cols + x)) {
        const { set, side } = material
        const useVariant = set.layout === 47 && set.variants &&
          (side === 'lower' || adjacent(x, y).every((neighbor) => neighbor === id))
        tile = useVariant ? pureTile(set, side, seed, x, y) : side === 'upper' ? upperTile(set) : set.lowerImage
        bitmask = side === 'upper' ? (set.layout === 47 ? 255 : 15) : (set.layout === 47 ? -1 : 0)
      }
      if (tile) compositeRoomImage(image, tile, left, top, undefined, pick(bitmask))
    }
  }
  if (!hidden.size) for (let i = 0; i < field.length; i++) field[i] = image.data[i * 4 + 3]

  const stripped = new Map<RoomImage, RoomImage>()
  const stripHidden = (set: RoomTiles, bitmask: number): RoomImage => {
    const tile = set.tiles[bitmask]
    const cached = stripped.get(tile)
    if (cached) return cached
    const references = [hidden.has(set.upper) ? upperTile(set).data : null, hidden.has(set.lower) ? set.lowerImage.data : null]
    const data = tile.data.slice()
    for (let i = 0; i < data.length; i += 4) {
      if (references.some((ref) => ref && [0, 1, 2, 3].every((c) => ref[i + c] === data[i + c]))) data.fill(0, i, i + 4)
    }
    const result = { ...tile, data }
    stripped.set(tile, result)
    return result
  }
  for (let y = 0; y < rows && blobPairs.length; y++) {
    for (let x = 0; x < cols; x++) {
      if (blocked.has(y * cols + x)) continue
      const own = map.terrain[y][x], neighbors = adjacent(x, y)
      if (direct.has(own) || neighbors.some((id) => direct.has(id))) continue
      const set = pairs.get(pairKey([own, ...neighbors]))
      if (set?.layout !== 47 || own !== set.upper) continue
      const bitmask = normalizeBlob(rules.neighbors.reduce((sum, { bit }, i) => sum + (neighbors[i] === own ? bit : 0), 0))
      const [left, top] = mapCellPosition(settings, x, y)
      const hasHidden = hidden.has(set.upper) || hidden.has(set.lower)
      if (hasHidden) clear(left, top)
      compositeRoomImage(image, hasHidden ? stripHidden(set, bitmask) : set.tiles[bitmask], left, top, undefined, pick(bitmask))
    }
  }
  const cornerSets = sets.filter((set) => set.layout === 16)
  if (cornerSets.length) {
    const layer = roomImage(width, height)
    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= cols; x++) {
        const cells = cornerCells(x, y)
        if (cells.some((i) => blocked.has(i))) continue
        const ids = cells.map(terrainAt)
        if (ids.some((id) => direct.has(id))) continue
        const unique = new Set(ids)
        const set = unique.size === 1
          ? cornerSets.find((candidate) => candidate.upper === ids[0] || candidate.lower === ids[0])
          : pairs.get(pairKey(unique))
        if (set?.layout !== 16) continue
        const left = Math.round(settings.view === 'quarter' ? (x - y + rows - 1) * w / 2 : (x - 0.5) * w)
        const top = Math.round(settings.view === 'quarter' ? (x + y - 1) * h / 2 : (y - 0.5) * h)
        const bitmask = corners.reduce((sum, { bit }, i) => sum + (ids[i] === set.upper ? bit : 0), 0)
        const hasHidden = hidden.has(set.upper) || hidden.has(set.lower)
        if (hasHidden) {
          clear(left, top)
          if (ids.every((id) => hidden.has(id))) continue
        }
        const tile = unique.size === 1 && set.variants ? pureTile(set, bitmask === 15 ? 'upper' : 'lower', seed, x, y)
          : hasHidden && unique.size > 1 ? stripHidden(set, bitmask) : set.tiles[bitmask]
        compositeRoomImage(layer, tile, left, top, undefined, pick(bitmask))
      }
    }
    for (let i = 0; i < field.length; i++) layer.data[i * 4 + 3] = Math.min(layer.data[i * 4 + 3], field[i])
    compositeRoomImage(image, layer, 0, 0)
  }
  const missingTilesets = [...missing.values()].sort((l, r) => terrainOrder(l.a, r.a) || terrainOrder(l.b, r.b))
  return { image, missingTilesets, junctions }
}
