import { DESIGN_BACKGROUND_ID, mapCanvas, mapCellAt, mapCellPosition, mapTileHeight, type MapSettings, type MapV2, type MapV3, type QuarterFloor } from './map'
import type { RoomPlacement } from './room'
import { roomResizeSource, roomResizeSteps } from './roomResize'
import { chooseTilesetVariant, diamondPixel, normalizeBlob, type QuarterSides, type TilesetLayout, type TilesetSide } from './tileset'
import rules from './tilesetRules.json'

export interface RoomImage { width: number; height: number; data: Uint8Array; floor?: QuarterFloor }
export type RegisteredRoomGround = RoomImage & {
  hiddenTerrains: string[]
  designBackground?: boolean
  side?: Pick<MapV2, 'size' | 'terrain' | 'terrains'>
}
export interface RoomTileFrame { tiles: Record<number, RoomImage>; lowerImage: RoomImage; variants?: Record<TilesetSide, { images: RoomImage[]; weights: number[] }> }

export interface RoomTiles extends RoomTileFrame {
  upper: string; lower: string | null; lowerEmpty?: true; layout: TilesetLayout; quarterSides?: QuarterSides
  motion?: { durations: number[]; cuts: RoomTileFrame[] }
}

type PairedRoomTiles = RoomTiles & { lower: string }

type GroundBounds = [left: number, top: number, right: number, bottom: number]
interface GroundRenderOptions {
  bounds?: GroundBounds
  used?: Map<RoomTiles, GroundBounds>
  cut?: { set: RoomTiles; frame: RoomTileFrame }
  hiddenPixels?: Map<RoomImage, Uint32Array>
  motionOverlapPixels?: Uint8Array
}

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
  includes?: (x: number, y: number) => boolean, pick?: { tiles: Int16Array; mask: number },
  painted?: (destination: number, source: number) => void): void {
  const dst = target.data, src = source.data
  const divide255 = (n: number): number => ((n >> 8) + n) >> 8
  for (let y = Math.max(0, -top); y < Math.min(source.height, target.height - top); y++) {
    for (let x = Math.max(0, -left); x < Math.min(source.width, target.width - left); x++) {
      const s = (y * source.width + x) * 4, d = ((y + top) * target.width + x + left) * 4
      const alpha = src[s + 3]
      if (alpha === 0 || (includes && !includes(x + left, y + top))) continue
      if (pick) pick.tiles[d / 4] = pick.mask
      painted?.(d / 4, s / 4)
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
const upperTile = (set: RoomTiles, frame: RoomTileFrame = set): RoomImage => frame.tiles[set.layout === 47 ? 255 : 15]

function pureTile(set: RoomTiles, frame: RoomTileFrame, side: TilesetSide, seed: number, x: number, y: number): RoomImage {
  const variants = frame.variants?.[side]
  const index = variants ? chooseTilesetVariant(seed, x, y, variants.weights) : 0
  return variants?.images[index - 1] ?? (side === 'upper' ? upperTile(set, frame) : frame.lowerImage)
}

/** Python sorts strings by code point, including characters outside the BMP. */
export function terrainOrder(a: string, b: string): number {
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

type GroundMap = Pick<MapV2, 'terrain' | 'terrains'> & Partial<Pick<MapV3, 'seed' | 'pictures' | 'heights' | 'stairs' | 'terrainOrder'>>

export function quarterFloor(settings: Pick<MapSettings, 'view' | 'floorThickness'>, map: Pick<MapV2, 'terrain' | 'terrains' | 'terrainOrder'>,
  sets: readonly RoomTiles[]): QuarterFloor | undefined {
  if (settings.view !== 'quarter' || !settings.floorThickness) return
  const usedTerrains = new Set(map.terrain.flat())
  const styles = map.terrains.flatMap(({ id, material }) => {
    if (!usedTerrains.has(id) || material) return []
    const style = map.terrainOrder
      ? sets.find(({ upper, lower, lowerEmpty, quarterSides }) => quarterSides && (id === upper || (id === lower && !lowerEmpty)))?.quarterSides
      : sets.find(({ upper, lower }) => lower !== null && (id === upper || id === lower))?.quarterSides
    return style ? [[id, style] as const] : []
  })
  if (styles.length) return { thickness: settings.floorThickness, styles: Object.fromEntries(styles) }
}

/** RGB8, round half up. The lip repeats the unmodified edge before tint and lighting. */
export function sidePixel(out: Uint8Array, i: number, source: Uint8Array, j: number, style: QuarterSides, left: boolean, depth: number) {
  const color = depth > style.drop && style.color ? parseInt(style.color.slice(1), 16) : undefined
  const light = depth <= style.drop ? 100 : left ? style.left : style.right
  for (let c = 0; c < 3; c++) {
    const channel = color === undefined ? source[j + c] : (color >> (16 - 8 * c)) & 255
    out[i + c] = Math.floor((channel * light + 50) / 100)
  }
  out[i + 3] = source[j + 3]
}

/** Only a run of empty pixels immediately below the final top can receive a side. */
function paintSides(image: RoomImage, settings: MapSettings, map: GroundMap, floor: QuarterFloor, ownerAt?: (pixel: number) => string | undefined): void {
  const { data, width, height } = image
  const stairs = new Set(map.stairs?.map(({ cell }) => cell.join()))
  const hidden = new Set(map.terrains.filter(({ draw }) => draw === false).map(({ id }) => id))
  const neighbors = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const
  const raised = ([x, y]: [number, number]) => Number(map.heights?.[y]?.[x]) > 0 || stairs.has(`${x},${y}`)
  const styleAt = (x: number, y: number) => {
    const id = map.terrain[y]?.[x]
    return id !== undefined && !hidden.has(id) && Object.hasOwn(floor.styles, id) && !raised([x, y]) ? floor.styles[id] : undefined
  }
  const stride = width * 4
  const topHeight = height - floor.thickness
  // Save the original bottom edges before any side pixels can affect the slope.
  const edges = new Uint8Array(width * topHeight)
  for (let i = 0, alpha = 3; i < edges.length; i++, alpha += 4) {
    edges[i] = data[alpha] && !data[alpha + stride] ? 1 : 0
  }
  const nearestEdgeY = (x: number, y: number): number | undefined => {
    if (x < 0 || x >= width) return
    if (edges[y * width + x]) return y
    for (let d = 1; d <= 3; d++) {
      if (y - d >= 0 && edges[(y - d) * width + x]) return y - d
      if (y + d < topHeight && edges[(y + d) * width + x]) return y + d
    }
  }
  for (let y = topHeight - 1; y >= 0; y--) {
    for (let x = 0, j = y * stride; x < width; x++, j += 4) {
      if (!edges[y * width + x]) continue
      const cell = mapCellAt(settings, x + 0.5, y + 0.5) ?? mapCellAt(settings, x + 0.5, y)
      const next = mapCellAt(settings, x + 0.5, y + 1.5)
      if (!cell || raised(cell) || (next && raised(next))) continue
      const owner = ownerAt?.(j / 4)
      let style = owner !== undefined && Object.hasOwn(floor.styles, owner) ? floor.styles[owner] : undefined
      if (!ownerAt) {
        style = styleAt(...cell)
        // A curved edge can put solid pixels inside the nominal empty cell.
        for (const [dx, dy] of neighbors) {
          if (style) break
          style = styleAt(cell[0] + dx, cell[1] + dy)
        }
      }
      if (!style) continue
      const yl = nearestEdgeY(x - 1, y), yr = nearestEdgeY(x + 1, y)
      const left = yl !== undefined && yr !== undefined && yl !== yr
        ? yr > yl : x < mapCellPosition(settings, ...cell)[0] + settings.tileSize / 2
      for (let d = 1; d <= floor.thickness && !data[j + d * stride + 3]; d++) {
        sidePixel(data, j + d * stride, data, j, style, left, d)
      }
    }
  }
}

/** Mirrors tools/map/map_geometry.py::render_ground. The parity test covers both implementations. */
export function renderRoomGround(settings: MapSettings, map: GroundMap, sets: readonly RoomTiles[], tileAtPixel?: Int16Array, materials?: Readonly<Record<string, RoomImage>>, options?: GroundRenderOptions): {
  image: RoomImage; missingTilesets: MapV2['missingTilesets']; junctions: number
  missingOverlays: { terrain: string; under: string }[]
  blockedCorners: number; blockedCells: number; blockedReasons: ('layout47' | 'directMaterial')[]
  motionOverlaps: number
} {
  const [canvasWidth, canvasHeight] = mapCanvas(settings)
  const [originX, originY, right, bottom] = options?.bounds ?? [0, 0, canvasWidth, canvasHeight]
  const width = right - originX, height = bottom - originY
  const [cols, rows] = settings.size
  const w = settings.tileSize, h = mapTileHeight(settings)
  // Motion cuts are cropped samples of the top only. Sides use the still frame.
  const floor = options ? undefined : quarterFloor(settings, map, sets)
  const image = roomImage(width, height + (floor?.thickness ?? 0))
  const frameAt = (set: RoomTiles): RoomTileFrame => options?.cut?.set === set ? options.cut.frame : set
  const overlaps = (left: number, top: number): boolean => left < width && top < height && left + w > 0 && top + h > 0
  const used = (set: RoomTiles, left: number, top: number): void => {
    if (!options?.used || !set.motion || !overlaps(left, top)) return
    const previous = options.used.get(set)
    const l = Math.max(0, left + originX), t = Math.max(0, top + originY)
    const r = Math.min(canvasWidth, left + originX + w), b = Math.min(canvasHeight, top + originY + h)
    options.used.set(set, previous ? [Math.min(previous[0], l), Math.min(previous[1], t), Math.max(previous[2], r), Math.max(previous[3], b)] : [l, t, r, b])
  }
  tileAtPixel?.fill(-2)
  const pick = (mask: number) => tileAtPixel && { tiles: tileAtPixel, mask }
  const hidden = new Set(map.terrains.filter((t) => t.draw === false).map((t) => t.id))
  const pairs = new Map<string, PairedRoomTiles>(), pure = new Map<string, { set: RoomTiles; side: TilesetSide }>()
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
  const order = map.terrainOrder
  const ranks = new Map(order?.map((id, rank) => [id, rank]))
  const owners = order && floor ? new Int32Array(width * height).fill(-1) : undefined
  const owner = (id: string) => owners && ((pixel: number) => { owners[pixel] = ranks.get(id)! })
  const pairedOwner = (set: RoomTiles, bitmask: number) => owners && ((pixel: number, source: number) => {
    const lower = set.lowerImage.data
    const reference = set.tiles[bitmask].data
    const isLower = [0, 1, 2, 3].every((c) => lower[source * 4 + c] === reference[source * 4 + c])
    owners[pixel] = ranks.get(isLower && set.lower !== null ? set.lower : set.upper)!
  })
  const overlays = new Map<string, RoomTiles>()
  if (order) for (const set of sets) {
    if (set.layout === 16 && (set.lower === null || set.lowerEmpty) && !overlays.has(set.upper)) overlays.set(set.upper, set)
  }
  const paired = sets.filter((set): set is PairedRoomTiles => set.lower !== null)
  for (const set of paired) {
    const key = pairKey([set.upper, set.lower])
    if (!pairs.has(key)) pairs.set(key, set)
    if (order && set.lowerEmpty) continue
    if (!pure.has(set.upper)) pure.set(set.upper, { set, side: 'upper' })
    if (!pure.has(set.lower)) pure.set(set.lower, { set, side: 'lower' })
  }

  for (const [id, set] of overlays) if (!pure.has(id)) pure.set(id, { set, side: 'upper' })
  if (order) for (const set of paired) {
    if (set.lowerEmpty && !pure.has(set.lower)) pure.set(set.lower, { set, side: 'lower' })
  }

  const coords = (x: number, y: number): number => Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))
  const terrainAt = (i: number): string => map.terrain[Math.floor(i / cols)][i % cols]
  const adjacent = (x: number, y: number): string[] => rules.neighbors.map(({ dx, dy }) => terrainAt(coords(x + dx, y + dy)))
  const cornerCells = (x: number, y: number): number[] => corners.map(({ dx, dy }) => coords(x + dx, y + dy))
  const blocked = new Set<number>()
  const missing = new Map<string, { a: string; b: string }>()
  const missingOverlays = new Map<string, { terrain: string; under: string }>()
  const blockedReasons = new Set<'layout47' | 'directMaterial'>()
  const motionSets = order ? [...overlays.values()].filter((set) => set.motion) : []
  const movingOwner = motionSets.length > 1 && !options?.cut ? new Int32Array(width * height) : undefined
  const motionCoverage = new Map<RoomTileFrame, Map<string, Uint8Array>>()
  let motionOverlaps = 0, blockedCorners = 0, junctions = 0
  if (!order) for (let y = 0; y <= rows; y++) {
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
  const blobUppers = new Set((order ? sets.filter(({ layout }) => layout === 47) : blobPairs).map(({ upper }) => upper))
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const own = map.terrain[y][x]
      if (!blobUppers.has(own) || direct.has(own)) continue
      const neighbors = adjacent(x, y)
      const ids = new Set([own, ...neighbors.filter((id) => !direct.has(id))])
      const hasBlob = blobPairs.some((set) => set.upper === own && ids.has(set.lower))
      const mixedBlob = ids.size > 2 && hasBlob
      const hasDirect = neighbors.some((id) => direct.has(id))
      if (mixedBlob || (order && hasDirect && hasBlob)) {
        blocked.add(y * cols + x)
        junctions++
        if (order) {
          blockedReasons.add('layout47')
          if (hasDirect) blockedReasons.add('directMaterial')
        }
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
  const localPosition = (x: number, y: number): [number, number] => {
    const [left, top] = mapCellPosition(settings, x, y)
    return [left - originX, top - originY]
  }
  const clear = (left: number, top: number): void => footprint(left, top, (i) => {
    image.data.fill(0, i * 4, i * 4 + 4)
    if (owners) owners[i] = -1
  })
  const inside = (x: number, y: number) => field[y * width + x] !== 0
  const markMotion = (set: RoomTiles, bitmask: number, variant: boolean, x: number, y: number, left: number, top: number): void => {
    if (!movingOwner || !set.motion || overlays.get(set.upper) !== set || !overlaps(left, top)) return
    // Include pixels that first appear in a later cut.
    const maskAt = (frame: RoomTileFrame) => {
      const index = variant ? chooseTilesetVariant(seed, x, y, frame.variants?.upper.weights ?? [1]) : 0
      const key = bitmask + ":" + index
      let masks = motionCoverage.get(frame)
      if (!masks) motionCoverage.set(frame, masks = new Map())
      let coverage = masks.get(key)
      if (!coverage) {
        const tile = variant ? pureTile(set, frame, 'upper', seed, x, y) : frame.tiles[bitmask]
        coverage = Uint8Array.from(mask, (inside, i) => inside && tile.data[i * 4 + 3] ? 1 : 0)
        masks.set(key, coverage)
      }
      return coverage
    }
    const coverage = [set, ...set.motion.cuts].map(maskAt)
    const setId = motionSets.indexOf(set) + 1
    footprint(left, top, (i) => {
      if (!field[i] || movingOwner[i] === setId || movingOwner[i] === -1) return
      const local = (Math.floor(i / width) - top) * w + i % width - left
      if (!coverage.some((pixels) => pixels[local])) return
      if (movingOwner[i] === 0) {
        movingOwner[i] = setId
      } else {
        movingOwner[i] = -1
        if (options?.motionOverlapPixels) options.motionOverlapPixels[i] = 1
        motionOverlaps++
      }
    })
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const id = map.terrain[y][x], block = blocks.get(id)
      const [left, top] = localPosition(x, y)
      if (options?.bounds && !overlaps(left, top)) continue
      footprint(left, top, (i) => { field[i] = 255 })
      if (hidden.has(id)) continue
      const texture = direct.get(id)
      if (texture) {
        compositeRoomImage(image, materialTile(texture, left + originX, top + originY), left, top, undefined, pick(-2), owner(id))
        continue
      }
      const material = pure.get(id)
      let tile = block, bitmask = -2
      if (material && !blocked.has(y * cols + x)) {
        const { set, side } = material
        const frame = frameAt(set)
        const useVariant = set.layout === 47 && frame.variants &&
          (side === 'lower' || adjacent(x, y).every((neighbor) => neighbor === id))
        tile = useVariant ? pureTile(set, frame, side, seed, x, y) : side === 'upper' ? upperTile(set, frame) : frame.lowerImage
        used(set, left, top)
        bitmask = side === 'upper' ? (set.layout === 47 ? 255 : 15) : (set.layout === 47 ? -1 : 0)
      }
      if (tile) compositeRoomImage(image, tile, left, top, undefined, pick(bitmask), owner(id))
    }
  }

  const stripped = new Map<RoomImage, RoomImage>()
  const hiddenPixels = options?.hiddenPixels ?? new Map<RoomImage, Uint32Array>()
  const stripHidden = (set: RoomTiles, bitmask: number): RoomImage => {
    const source = set.tiles[bitmask]
    const tile = frameAt(set).tiles[bitmask]
    const cached = stripped.get(tile)
    if (cached) return cached
    let cleared = hiddenPixels.get(source)
    if (!cleared) {
      const references = [hidden.has(set.upper) ? upperTile(set).data : null, set.lower !== null && hidden.has(set.lower) ? set.lowerImage.data : null]
      const matches = []
      for (let i = 0; i < source.data.length; i += 4) {
        if (references.some((ref) => ref && [0, 1, 2, 3].every((c) => ref[i + c] === source.data[i + c]))) matches.push(i)
      }
      cleared = Uint32Array.from(matches)
      hiddenPixels.set(source, cleared)
    }
    const data = tile.data.slice()
    for (const i of cleared) data.fill(0, i, i + 4)
    const result = { ...tile, data }
    stripped.set(tile, result)
    return result
  }
  for (let y = 0; y < rows && blobPairs.length; y++) {
    for (let x = 0; x < cols; x++) {
      const [left, top] = localPosition(x, y)
      if (options?.bounds && !overlaps(left, top)) continue
      if (blocked.has(y * cols + x)) continue
      const own = map.terrain[y][x], neighbors = adjacent(x, y)
      if (direct.has(own) || neighbors.some((id) => direct.has(id))) continue
      const set = pairs.get(pairKey([own, ...neighbors]))
      if (set?.layout !== 47 || own !== set.upper) continue
      const bitmask = normalizeBlob(rules.neighbors.reduce((sum, { bit }, i) => sum + (neighbors[i] === own ? bit : 0), 0))
      const hasHidden = hidden.has(set.upper) || hidden.has(set.lower)
      if (hasHidden) clear(left, top)
      used(set, left, top)
      compositeRoomImage(image, hasHidden ? stripHidden(set, bitmask) : frameAt(set).tiles[bitmask], left, top, undefined, pick(bitmask), pairedOwner(set, bitmask))
    }
  }
  const cornerSets = paired.filter((set) => set.layout === 16)
  if (order || cornerSets.length) {
    const layer = roomImage(width, height)
    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= cols; x++) {
        const left = Math.round(settings.view === 'quarter' ? (x - y + rows - 1) * w / 2 : (x - 0.5) * w) - originX
        const top = Math.round(settings.view === 'quarter' ? (x + y - 1) * h / 2 : (y - 0.5) * h) - originY
        if (options?.bounds && !overlaps(left, top)) continue
        const cells = cornerCells(x, y)
        const ids = cells.map(terrainAt)
        const unique = new Set(ids)
        let set: RoomTiles | undefined = unique.size === 1
          ? cornerSets.find((candidate) => candidate.upper === ids[0] || candidate.lower === ids[0])
          : pairs.get(pairKey(unique))
        if (order) {
          const sorted = [...unique].sort((a, b) => ranks.get(a)! - ranks.get(b)!)
          const [lowest, upper] = sorted
          const hasDirect = ids.some((id) => direct.has(id))
          const hasBlob = ids.some((id) => blobUppers.has(id)) || set?.layout === 47 || cells.some((i) => blocked.has(i))
          if (hasDirect || hasBlob) {
            if (unique.size > 1) {
              blockedCorners++
              if ([...unique].filter((id) => !direct.has(id)).length > 2) junctions++
              if (hasDirect) blockedReasons.add('directMaterial')
              if (hasBlob) blockedReasons.add('layout47')
            }
            continue
          }
          if (unique.size === 1) {
            const material = pure.get(lowest)
            // Existing paired textures use the same pure corner as before.
            if (!material || material.set.layout !== 16) continue
            set = material.set
            if (hidden.has(lowest)) continue
          } else if (unique.size !== 2 || overlays.has(upper) || set?.upper !== upper || set?.lower !== lowest) {
            const layers = sorted.slice(1).flatMap((id, index) => {
              if (hidden.has(id)) return []
              const ts = overlays.get(id)
              if (ts) return [{ ts, bitmask: corners.reduce((sum, { bit }, i) => sum + (ranks.get(ids[i])! >= ranks.get(id)! ? bit : 0), 0) }]
              const under = sorted[index]
              missingOverlays.set(JSON.stringify([id, under]), { terrain: id, under })
              if (unique.size === 2 && !set) {
                const [a, b] = [lowest, id].sort(terrainOrder)
                missing.set(pairKey([a, b]), { a, b })
              }
              return [null]
            })
            if (layers.some((entry) => entry === null)) {
              blockedCorners++
              if (unique.size > 2) junctions++
              continue
            }
            clear(left, top)
            if (!hidden.has(lowest)) {
              const material = pure.get(lowest)
              if (material) {
                const { set: ts, side } = material
                const bitmask = side === 'upper' ? 15 : 0
                used(ts, left, top)
                if (side === 'upper') markMotion(ts, bitmask, true, x, y, left, top)
                compositeRoomImage(layer, pureTile(ts, frameAt(ts), side, seed, x, y), left, top, inside, pick(bitmask), owner(lowest))
              } else {
                const block = blocks.get(lowest)
                if (block) compositeRoomImage(layer, block, left, top, inside, pick(-2), owner(lowest))
              }
            }
            for (const entry of layers) {
              if (!entry) continue
              const { ts, bitmask } = entry
              const frame = frameAt(ts)
              used(ts, left, top)
              markMotion(ts, bitmask, bitmask === 15, x, y, left, top)
              const tile = bitmask === 15 ? pureTile(ts, frame, 'upper', seed, x, y) : frame.tiles[bitmask]
              compositeRoomImage(layer, tile, left, top, inside, pick(bitmask), owner(ts.upper))
            }
            continue
          }
        } else if (cells.some((i) => blocked.has(i) || direct.has(terrainAt(i)))) {
          continue
        }
        if (set?.layout !== 16) continue
        const bitmask = corners.reduce((sum, { bit }, i) => sum + (ids[i] === set.upper ? bit : 0), 0)
        const hasHidden = hidden.has(set.upper) || (set.lower !== null && hidden.has(set.lower))
        if (hasHidden) {
          clear(left, top)
          if (ids.every((id) => hidden.has(id))) continue
        }
        const frame = frameAt(set)
        const tile = unique.size === 1 && frame.variants ? pureTile(set, frame, bitmask === 15 ? 'upper' : 'lower', seed, x, y)
          : hasHidden && unique.size > 1 ? stripHidden(set, bitmask) : frame.tiles[bitmask]
        used(set, left, top)
        if (order && unique.size === 1 && (set.lowerEmpty || set === overlays.get(ids[0]))) {
          clear(left, top)
          if (bitmask === 15) markMotion(set, bitmask, true, x, y, left, top)
        }
        const track = unique.size === 1 ? owner(ids[0]) : pairedOwner(set, bitmask)
        compositeRoomImage(layer, tile, left, top, order ? inside : undefined, pick(bitmask), track)
      }
    }
    for (let i = 0; i < field.length; i++) layer.data[i * 4 + 3] = Math.min(layer.data[i * 4 + 3], field[i])
    compositeRoomImage(image, layer, 0, 0)
  }
  const missingTilesets = [...missing.values()].sort((l, r) => terrainOrder(l.a, r.a) || terrainOrder(l.b, r.b))
  if (floor) {
    image.floor = floor
    paintSides(image, settings, map, floor, owners && ((i) => order?.[owners[i]]))
  }
  return {
    image, missingTilesets, junctions, blockedCorners, blockedCells: order ? blocked.size : 0, motionOverlaps,
    missingOverlays: [...missingOverlays.values()].sort((a, b) => terrainOrder(a.terrain, b.terrain) || terrainOrder(a.under, b.under)),
    blockedReasons: [...blockedReasons].sort()
  }
}
