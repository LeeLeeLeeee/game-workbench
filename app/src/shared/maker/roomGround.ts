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
  name?: string
  upper: string; lower: string | null; lowerEmpty?: true; layout: TilesetLayout; quarterSides?: QuarterSides
  motion?: { durations: number[]; cuts: RoomTileFrame[] }
}

type PairedRoomTiles = RoomTiles & { lower: string }
type GroundBlockReason = 'layout47' | 'directMaterial'
/** Reasons a used 47-tile pair stays out of the layers, in the order the diagnostics list them. */
export type Layer47Stop = 'emptyLower' | 'hidden' | 'material' | 'motion' | 'pure' | 'reversed' | 'several' | 'translucent' | 'view'

type GroundBounds = [left: number, top: number, right: number, bottom: number]
interface GroundRenderOptions {
  bounds?: GroundBounds
  used?: Map<RoomTiles, GroundBounds>
  cut?: { set: RoomTiles; frame: RoomTileFrame }
  hiddenPixels?: Map<RoomImage, Uint32Array>
  // Tile-sized masks, keyed by the pixel index of each block's top-left corner.
  motionOverlapBlocks?: Map<number, Uint8Array>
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

// Opacity is measured once per tile image because the editor redraws the ground on every stroke.
const opaqueImages = new WeakMap<RoomImage, boolean>()
const opaqueImage = (image: RoomImage): boolean => {
  let opaque = opaqueImages.get(image)
  if (opaque === undefined) {
    opaque = true
    for (let i = 3; i < image.data.length && opaque; i += 4) opaque = image.data[i] === 255
    opaqueImages.set(image, opaque)
  }
  return opaque
}
const opaqueTiles = (set: RoomTiles): boolean => [...Object.values(set.tiles), set.lowerImage,
  ...(set.variants ? [...set.variants.upper.images, ...set.variants.lower.images] : [])].every(opaqueImage)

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
  missingJunctionOverlays: { terrain: string; corners: number }[]
  blockedCorners: number; blockedCells: number; blockedReasons: GroundBlockReason[]
  blockedTilesets: { reason: GroundBlockReason; name: string }[]
  motionOverlaps: number
  layer47: string | null; stops47: { name: string; reasons: Layer47Stop[] }[]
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
  const mask = Uint8Array.from({ length: w * h }, (_, i) =>
    Number(settings.view !== 'quarter' || diamondPixel(i % w, Math.floor(i / w), w, h)))
  const designBack = hasDesignBackground(map.pictures)
  for (const t of designBack ? [] : map.terrains) {
    const block = roomImage(w, h)
    const rgb = parseInt(t.color.slice(1), 16)
    mask.forEach((inside, i) => { if (inside) block.data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], i * 4) })
    blocks.set(t.id, block)
  }
  type MaterialTexture = { name: string; source: RoomImage; tiles: Map<number, RoomImage> }
  const direct = new Map<string, MaterialTexture>()
  for (const { id, material } of map.terrains) {
    if (!material || hidden.has(id)) continue
    const source = materials?.[material]
    if (source) direct.set(id, { name: material, source, tiles: new Map() })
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
  // The signs of the inverse diamond axes identify the nearest of the four cells.
  // Pixels on an axis belong to its positive side.
  const cornerBits = owners && Uint8Array.from(mask, (_, i) => {
    const dx = (2 * (i % w) + 1 - w) * h
    const dy = (2 * Math.floor(i / w) + 1 - h) * w
    return dx + dy >= 0 ? (dy - dx >= 0 ? 4 : 2) : (dy - dx >= 0 ? 8 : 1)
  })
  const pairedOwner = (upperId: string, lowerId: string, bitmask: number) => {
    if (!owners || !cornerBits) return undefined
    const upper = ranks.get(upperId)!, lower = ranks.get(lowerId)!
    return (pixel: number, source: number) => { owners[pixel] = bitmask & cornerBits[source] ? upper : lower }
  }
  const overlays = new Map<string, RoomTiles>()
  if (order) for (const set of sets) {
    if (set.layout === 16 && (set.lower === null || set.lowerEmpty) && !overlays.has(set.upper)) overlays.set(set.upper, set)
  }
  const paired = sets.filter((set): set is PairedRoomTiles => set.lower !== null)
  const directedPairs = new Map<string, Map<string, PairedRoomTiles>>()
  for (const set of paired) {
    const key = pairKey([set.upper, set.lower])
    if (!pairs.has(key)) pairs.set(key, set)
    if (order && set.lowerEmpty) continue
    if (order && set.layout === 16) {
      let below = directedPairs.get(set.upper)
      if (!below) directedPairs.set(set.upper, below = new Map())
      if (!below.has(set.lower)) below.set(set.lower, set)
    }
    if (!pure.has(set.upper)) pure.set(set.upper, { set, side: 'upper' })
    if (!pure.has(set.lower)) pure.set(set.lower, { set, side: 'lower' })
  }

  for (const [id, set] of overlays) {
    const material = pure.get(id)
    if (!material || material.set.layout === 47) pure.set(id, { set, side: 'upper' })
  }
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
  const missingJunctionOverlays = new Map<string, number>()
  const blockedNames = new Map<GroundBlockReason, Set<string>>()
  const markBlocked = (reason: GroundBlockReason, name?: string): void => {
    let names = blockedNames.get(reason)
    if (!names) blockedNames.set(reason, names = new Set())
    if (name) names.add(name)
  }
  type MotionStamp = { left: number; top: number; id: number; coverage: Uint8Array }
  type MotionTiles = { id: number; frames: RoomTileFrame[]; varied: boolean; coverage: Map<string, Uint8Array> }
  const motionSets = new Map<RoomTiles, MotionTiles>()
  if (order && !options?.cut) for (const set of sets) {
    if (!set.motion) continue
    const frames = [set, ...set.motion.cuts]
    motionSets.set(set, { id: motionSets.size + 1, frames, varied: frames.some((frame) => !!frame.variants), coverage: new Map() })
  }
  const motionBlocks = new Map<number, MotionStamp[]>()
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
  const blobPairs = new Map([...pairs].filter(([, set]) => {
    if (set.layout !== 47) return false
    if (!order || direct.has(set.upper) || direct.has(set.lower)) return true
    // A 47-tile set can supply pure tiles even when its boundary is replaced by an overlay.
    const [below, above] = ranks.get(set.upper)! < ranks.get(set.lower)! ? [set.upper, set.lower] : [set.lower, set.upper]
    return !overlays.has(above) || !(hidden.has(below) || pure.has(below))
  }))
  const blobsByUpper = new Map<string, PairedRoomTiles[]>()
  for (const set of blobPairs.values()) {
    let list = blobsByUpper.get(set.upper)
    if (!list) blobsByUpper.set(set.upper, list = [])
    list.push(set)
  }
  // A layered 47-tile pair keeps its painted lower band and is drawn as one layer (design 4.2).
  let layer47: PairedRoomTiles | undefined
  const stops47: { name: string; reasons: Layer47Stop[] }[] = []
  if (order && blobPairs.size) {
    const painted = new Set(map.terrain.flat())
    const candidates = [...blobPairs.values()].filter(({ upper }) => painted.has(upper))
    const translucentBase = (id: string): boolean => {
      const material = pure.get(id)
      if (!material || material.set.layout !== 47 || hidden.has(id) || direct.has(id)) return false
      const { set, side } = material
      return [set, ...(set.motion?.cuts ?? [])].some((frame) => {
        const tile = side === 'upper' ? frame.tiles[255] : frame.lowerImage
        return !opaqueImage(tile) || frame.variants?.[side].images.some((image) => !opaqueImage(image))
      })
    }
    const translucentPaintedBase = candidates.length > 0 && [...painted].some(translucentBase)
    for (const set of candidates) {
      const { upper, lower } = set
      // An unpainted lower terrain can still provide the base of a mixed corner.
      const translucent = !opaqueTiles(set) || translucentPaintedBase || (painted.size > 1 && translucentBase(lower))
      const checks: [Layer47Stop, boolean][] = [
        ['emptyLower', !!set.lowerEmpty],
        ['hidden', hidden.has(upper) || hidden.has(lower)],
        ['material', direct.has(upper) || direct.has(lower)],
        ['motion', !!set.motion],
        ['pure', pure.get(upper)?.set !== set],
        ['reversed', ranks.get(upper)! < ranks.get(lower)!],
        ['several', candidates.length > 1],
        ['translucent', translucent],
        ['view', settings.view !== 'top-down']
      ]
      const reasons = checks.filter(([, failed]) => failed).map(([reason]) => reason)
      if (reasons.length) stops47.push({ name: set.name || '', reasons })
      else layer47 = set
    }
  }
  const layerUpper = layer47?.upper, layerLower = layer47?.lower
  const upperRank = layerUpper === undefined ? -1 : ranks.get(layerUpper)!
  const lowerRank = layerLower === undefined ? -1 : ranks.get(layerLower)!
  const layerBlobs = new Int16Array(rows * cols).fill(-1)
  // Neighbors above the upper material continue it underneath.
  const layerBlob = (x: number, y: number): number => {
    const i = y * cols + x
    if (layerBlobs[i] < 0) layerBlobs[i] = normalizeBlob(rules.neighbors.reduce((sum, { dx, dy, bit }) =>
      ranks.get(terrainAt(coords(x + dx, y + dy)))! >= upperRank ? sum + bit : sum, 0))
    return layerBlobs[i]
  }
  if (layer47 && layerLower !== undefined && overlays.has(layerLower) && pure.get(layerLower)?.set === overlays.get(layerLower)
    && map.terrain.some((row, y) => row.some((id, x) => id === layerUpper && layerBlob(x, y) !== 255))) {
    pure.set(layerLower, { set: layer47, side: 'lower' })
  }
  const drawnBlobs = new Set<PairedRoomTiles>()
  // A legacy blob tile has one lower material for its entire eight-neighbor mask.
  for (let y = 0; y < (layer47 ? 0 : rows); y++) {
    for (let x = 0; x < cols; x++) {
      const own = map.terrain[y][x]
      const blobs = blobsByUpper.get(own)
      if (!blobs || direct.has(own)) continue
      const neighbors = adjacent(x, y)
      const ids = new Set([own, ...neighbors.filter((id) => !direct.has(id))])
      const hasDirect = neighbors.some((id) => direct.has(id))
      if (ids.size <= 2 && !(order && hasDirect)) {
        if (!overlays.size || hasDirect || ids.size !== 2) continue
        const set = blobs.find(({ lower }) => ids.has(lower))
        if (set) drawnBlobs.add(set)
        continue
      }
      const matching = blobs.filter((set) => ids.has(set.lower))
      if (!matching.length) continue
      blocked.add(y * cols + x)
      junctions++
      if (order) {
        for (const set of matching) markBlocked('layout47', set.name)
        for (const id of neighbors) {
          const texture = direct.get(id)
          if (texture) markBlocked('directMaterial', texture.name)
        }
      }
    }
  }
  // Match the lower layer to its first drawn 47-tile boundary in tileset order.
  for (const set of blobPairs.values()) {
    if (!drawnBlobs.has(set)) continue
    const upperIsBelow = ranks.get(set.upper)! < ranks.get(set.lower)!
    const below = upperIsBelow ? set.upper : set.lower
    const overlay = overlays.get(below)
    if (overlay && pure.get(below)?.set === overlay) pure.set(below, { set, side: upperIsBelow ? 'upper' : 'lower' })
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
  const stampMotion = (stamp: MotionStamp): void => {
    const { left, top } = stamp
    for (let by = Math.max(0, Math.floor(top / h) * h); by < Math.min(height, top + h); by += h) {
      for (let bx = Math.max(0, Math.floor(left / w) * w); bx < Math.min(width, left + w); bx += w) {
        const key = by * width + bx
        const stamps = motionBlocks.get(key)
        if (stamps) stamps.push(stamp)
        else if (stamp.id) motionBlocks.set(key, [stamp])
      }
    }
  }
  // Rounding a half-row can put two adjacent diamonds on the same pixel.
  // Replace the preceding stack once, then blend the distinct layers of this corner.
  const sharedEdges = order && settings.view === 'quarter' && h % 2 === 1
  const clear = (left: number, top: number, layer?: RoomImage): void => {
    // An erased cell no longer contributes motion beneath the replacement corner.
    if (motionBlocks.size) stampMotion({ left, top, id: 0, coverage: mask })
    footprint(left, top, (i) => {
      // The corner layer is clipped to the field and cannot replace pixels outside it.
      if (layer && !field[i]) return
      if (sharedEdges && layer) layer.data.fill(0, i * 4, i * 4 + 4)
      image.data.fill(0, i * 4, i * 4 + 4)
      if (owners) owners[i] = -1
    })
  }
  const inside = (x: number, y: number) => field[y * width + x] !== 0
  const hiddenPixels = options?.hiddenPixels ?? new Map<RoomImage, Uint32Array>()
  const markMotion = (set: RoomTiles, source: number | TilesetSide, x: number, y: number, left: number, top: number,
    clip?: [number, number, number, number]): void => {
    if (motionSets.size < 2 || !overlaps(left, top)) return
    const motion = motionSets.get(set)
    if (!motion) return
    // Reuse the union across cuts, including pixels that first appear in a later cut.
    let key = String(source)
    if (typeof source === 'string' && motion.varied) for (const frame of motion.frames) {
      const weights = frame.variants?.[source].weights
      key += ':' + (weights ? chooseTilesetVariant(seed, x, y, weights) : 0)
    }
    if (clip) key += '/' + clip.join()
    let coverage = motion.coverage.get(key)
    if (!coverage) {
      coverage = new Uint8Array(w * h)
      const [x0, y0, x1, y1] = clip ?? [0, 0, w, h]
      for (const frame of motion.frames) {
        const tile = typeof source === 'string' ? pureTile(set, frame, source, seed, x, y)
          : source === -1 ? frame.lowerImage : frame.tiles[source]
        for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
          const i = py * w + px
          if (mask[i] && tile.data[i * 4 + 3]) coverage[i] = 1
        }
      }
      if (typeof source === 'number' && source >= 0) {
        const stripped = hiddenPixels.get(set.tiles[source])
        if (stripped) for (const offset of stripped) coverage[offset / 4] = 0
      }
      motion.coverage.set(key, coverage)
    }
    stampMotion({ left, top, id: motion.id, coverage })
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const id = map.terrain[y][x], block = blocks.get(id)
      const [left, top] = localPosition(x, y)
      if (options?.bounds && !overlaps(left, top)) continue
      footprint(left, top, (i) => { field[i] = 255 })
      if (hidden.has(id)) continue
      if (sharedEdges) clear(left, top)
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
        markMotion(set, useVariant ? side : side === 'lower' ? -1 : bitmask, x, y, left, top)
      }
      if (tile) compositeRoomImage(image, tile, left, top, undefined, pick(bitmask), owner(id))
      if (layer47 && id === layerUpper) {
        const blob = layerBlob(x, y)
        if (blob !== 255) compositeRoomImage(image, layer47.tiles[blob], left, top, undefined, pick(blob), owner(id))
      }
    }
  }

  const stripped = new Map<RoomImage, RoomImage>()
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
  for (let y = 0; y < rows && blobPairs.size && !layer47; y++) {
    for (let x = 0; x < cols; x++) {
      const [left, top] = localPosition(x, y)
      if (options?.bounds && !overlaps(left, top)) continue
      if (blocked.has(y * cols + x)) continue
      const own = map.terrain[y][x], neighbors = adjacent(x, y)
      if (direct.has(own) || neighbors.some((id) => direct.has(id))) continue
      const set = blobPairs.get(pairKey([own, ...neighbors]))
      if (!set || own !== set.upper) continue
      const bitmask = normalizeBlob(rules.neighbors.reduce((sum, { bit }, i) => sum + (neighbors[i] === own ? bit : 0), 0))
      const hasHidden = hidden.has(set.upper) || hidden.has(set.lower)
      if (hasHidden) clear(left, top)
      used(set, left, top)
      // A 47-tile blob uses its center cell for the side style.
      const tile = hasHidden ? stripHidden(set, bitmask) : frameAt(set).tiles[bitmask]
      markMotion(set, bitmask, x, y, left, top)
      compositeRoomImage(image, tile, left, top, undefined, pick(bitmask), owner(own))
    }
  }
  // In top-down view a fragment is the part of a cell's tile inside the corner box.
  const paintFragments = (target: RoomImage, left: number, top: number, x: number, y: number, set: RoomTiles,
    side?: TilesetSide, bits = 15): void => {
    for (const i of [0, 1, 3, 2]) {
      const { dx, dy, bit } = corners[i]
      const cx = x + dx, cy = y + dy
      if (!(bits & bit) || cx < 0 || cx >= cols || cy < 0 || cy >= rows) continue
      const [cellLeft, cellTop] = localPosition(cx, cy)
      const x0 = Math.max(left, cellLeft), y0 = Math.max(top, cellTop)
      const x1 = Math.min(left + w, cellLeft + w), y1 = Math.min(top + h, cellTop + h)
      const blob = side ? (side === 'upper' ? 255 : -1) : layerBlob(cx, cy)
      const frame = frameAt(set)
      const tile = !side ? set.tiles[blob] : side === 'lower' ? pureTile(set, frame, side, seed, cx, cy) : upperTile(set, frame)
      if (side) markMotion(set, side === 'lower' ? side : blob, cx, cy, cellLeft, cellTop,
        [x0 - cellLeft, y0 - cellTop, x1 - cellLeft, y1 - cellTop])
      compositeRoomImage(target, tile, cellLeft, cellTop, (px, py) => px >= x0 && px < x1 && py >= y0 && py < y1 && inside(px, py), pick(blob))
    }
  }
  const cornerSets = paired.filter((set) => set.layout === 16)
  if (order || cornerSets.length) {
    const layer = roomImage(width, height)
    const cells = new Array<number>(4), ids = new Array<string>(4), cellRanks = new Array<number>(4)
    const sortedRanks: number[] = []
    const layers: RoomTiles[] = [], layerMasks: number[] = []
    // Below its own layer an upper 47-tile cell counts as its painted lower material.
    const layerMask = (rank: number) => corners.reduce((mask, { bit }, i) =>
      (layer47 && cellRanks[i] === upperRank && rank < upperRank ? lowerRank : cellRanks[i]) >= rank ? mask | bit : mask, 0)
    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= cols; x++) {
        const left = Math.round(settings.view === 'quarter' ? (x - y + rows - 1) * w / 2 : (x - 0.5) * w) - originX
        const top = Math.round(settings.view === 'quarter' ? (x + y - 1) * h / 2 : (y - 0.5) * h) - originY
        if (options?.bounds && !overlaps(left, top)) continue
        let set: RoomTiles | undefined
        let count: number
        if (order) {
          sortedRanks.length = 0
          let hasDirect = false, nonDirect = 0
          for (let i = 0; i < corners.length; i++) {
            const { dx, dy } = corners[i]
            const cell = coords(x + dx, y + dy), id = terrainAt(cell), rank = ranks.get(id)!
            ids[i] = id
            cellRanks[i] = rank
            const isDirect = direct.has(id)
            hasDirect ||= isDirect
            // Insert at most four distinct ranks in order, reusing the same array.
            let index = 0
            while (index < sortedRanks.length && sortedRanks[index] < rank) index++
            if (sortedRanks[index] === rank) continue
            for (let j = sortedRanks.length; j > index; j--) sortedRanks[j] = sortedRanks[j - 1]
            sortedRanks[index] = rank
            if (!isDirect) nonDirect++
          }
          count = sortedRanks.length
          let lowest = order[sortedRanks[0]]
          const upper = order[sortedRanks[1]]
          let hasBlob = false
          if (count > 1 && blobPairs.size && !layer47) for (const rank of sortedRanks) {
            for (const blob of blobsByUpper.get(order[rank]) ?? []) {
              if (!ids.includes(blob.lower)) continue
              hasBlob = true
              markBlocked('layout47', blob.name)
            }
          }
          if (hasDirect || hasBlob) {
            if (count > 1) {
              blockedCorners++
              if (nonDirect > 2) junctions++
              if (hasDirect) for (const id of ids) {
                const texture = direct.get(id)
                if (texture) markBlocked('directMaterial', texture.name)
              }
            }
            continue
          }
          if (count === 1) {
            const material = pure.get(lowest)
            // Existing paired textures use the same pure corner as before.
            if (!material || material.set.layout !== 16 || hidden.has(lowest)) continue
            set = material.set
          } else {
            if (layer47 && count === 2 && lowest === layerLower && upper === layerUpper) continue
            if (count === 2) set = directedPairs.get(upper)?.get(lowest)
            if (count !== 2 || overlays.has(upper) || !set) {
              layers.length = 0
              layerMasks.length = 0
              let incomplete = false
              let basePair: PairedRoomTiles | undefined
              // The upper 47-tile cells lay their lower material under the corner too.
              let present = sortedRanks
              if (layer47 && ids.includes(layerUpper!) && !ids.includes(layerLower!)) {
                present = [...sortedRanks, lowerRank].sort((a, b) => a - b)
                lowest = order[present[0]]
              }
              for (let index = 1; index < present.length; index++) {
                const rank = present[index], id = order[rank]
                if (hidden.has(id)) continue
                const ts = id === layerUpper ? layer47 : overlays.get(id)
                if (ts) {
                  layers.push(ts)
                  layerMasks.push(layerMask(rank))
                  continue
                }
                if (count > 2) {
                  missingJunctionOverlays.set(id, (missingJunctionOverlays.get(id) ?? 0) + 1)
                  // Keep the side-view silhouette beneath the covers that can already be drawn.
                  if (index === 1 && settings.view === 'side') {
                    basePair = directedPairs.get(id)?.get(lowest)
                    if (basePair) continue
                  }
                } else {
                  const under = layer47 ? order[present[index - 1]] : lowest
                  missingOverlays.set(JSON.stringify([id, under]), { terrain: id, under })
                  const key = pairKey([under, id])
                  // A lower material laid under a 47-tile cell is not painted there.
                  if (!pairs.has(key) && (!layer47 || key === pairKey(ids))) {
                    const [a, b] = terrainOrder(under, id) < 0 ? [under, id] : [id, under]
                    missing.set(key, { a, b })
                  }
                }
                incomplete = true
              }
              if (incomplete) {
                blockedCorners++
                if (count > 2) junctions++
                continue
              }
              clear(left, top, layer)
              if (basePair) {
                const bitmask = layerMask(sortedRanks[1])
                const tile = hidden.has(lowest) ? stripHidden(basePair, bitmask) : frameAt(basePair).tiles[bitmask]
                used(basePair, left, top)
                markMotion(basePair, bitmask, x, y, left, top)
                compositeRoomImage(layer, tile, left, top, inside, pick(bitmask))
              } else if (!hidden.has(lowest)) {
                const material = pure.get(lowest)
                if (material) {
                  const { set: ts, side } = material
                  const bitmask = ts.layout === 47 ? (side === 'upper' ? 255 : -1) : (side === 'upper' ? 15 : 0)
                  // 47-tile patterns are aligned to cells, so the base keeps them in cell positions.
                  used(ts, left, top)
                  if (layer47 && ts.layout === 47) paintFragments(layer, left, top, x, y, ts, side)
                  else {
                    markMotion(ts, side, x, y, left, top)
                    compositeRoomImage(layer, pureTile(ts, frameAt(ts), side, seed, x, y), left, top, inside, pick(bitmask), owner(lowest))
                  }
                } else {
                  const block = blocks.get(lowest)
                  if (block) compositeRoomImage(layer, block, left, top, inside, pick(-2), owner(lowest))
                }
              }
              for (let i = 0; i < layers.length; i++) {
                const ts = layers[i], bitmask = layerMasks[i]
                if (ts === layer47) {
                  paintFragments(layer, left, top, x, y, ts, undefined, bitmask)
                  continue
                }
                const frame = frameAt(ts)
                used(ts, left, top)
                markMotion(ts, bitmask === 15 ? 'upper' : bitmask, x, y, left, top)
                const tile = bitmask === 15 ? pureTile(ts, frame, 'upper', seed, x, y) : frame.tiles[bitmask]
                compositeRoomImage(layer, tile, left, top, inside, pick(bitmask), owner(ts.upper))
              }
              continue
            }
          }
        } else {
          for (let i = 0; i < corners.length; i++) {
            const { dx, dy } = corners[i]
            cells[i] = coords(x + dx, y + dy)
            ids[i] = terrainAt(cells[i])
          }
          if (cells.some((cell, i) => blocked.has(cell) || direct.has(ids[i]))) continue
          const unique = new Set(ids)
          count = unique.size
          set = count === 1 ? cornerSets.find((candidate) => candidate.upper === ids[0] || candidate.lower === ids[0])
            : pairs.get(pairKey(unique))
        }
        if (set?.layout !== 16) continue
        const bitmask = corners.reduce((sum, { bit }, i) => sum + (ids[i] === set.upper ? bit : 0), 0)
        const hasHidden = hidden.has(set.upper) || (set.lower !== null && hidden.has(set.lower))
        const pureCorner = order && count === 1 && (settings.view === 'quarter' || set.lowerEmpty || set === overlays.get(ids[0]))
        if (hasHidden || pureCorner || sharedEdges) clear(left, top, layer)
        if (hasHidden && ids.every((id) => hidden.has(id))) continue
        const frame = frameAt(set)
        const source = count === 1 && frame.variants ? (bitmask === 15 ? 'upper' : 'lower') : bitmask
        const tile = typeof source === 'string' ? pureTile(set, frame, source, seed, x, y)
          : hasHidden && count > 1 ? stripHidden(set, bitmask) : frame.tiles[bitmask]
        used(set, left, top)
        markMotion(set, source, x, y, left, top)
        const track = count === 1 || set.lower === null ? owner(ids[0]) : pairedOwner(set.upper, set.lower, bitmask)
        compositeRoomImage(layer, tile, left, top, order ? inside : undefined, pick(bitmask), track)
      }
    }
    for (let i = 0; i < field.length; i++) layer.data[i * 4 + 3] = Math.min(layer.data[i * 4 + 3], field[i])
    compositeRoomImage(image, layer, 0, 0)
  }
  // Stamps touch at most four blocks. Visit only blocks shared by distinct moving sets.
  // The same tile-sized owner buffer also catches overlaps between adjacent diamonds.
  let movingOwner: Int32Array | undefined
  for (const [key, stamps] of motionBlocks) {
    const canOverlap = stamps.some(({ left, top, id }, i) => {
      if (!id) return false
      for (let j = 0; j < i; j++) {
        const other = stamps[j]
        if (other.id && id !== other.id && Math.abs(left - other.left) < w && Math.abs(top - other.top) < h) return true
      }
      return false
    })
    if (!canOverlap) continue
    movingOwner ??= new Int32Array(w * h)
    movingOwner.fill(0)
    const bx = key % width, by = Math.floor(key / width)
    let collision: Uint8Array | undefined
    // Read back to the last clear at each pixel. A clear stops earlier stamps without counting a collision.
    for (const { left, top, id, coverage } of stamps.reverse()) {
      for (let y = Math.max(by, top); y < Math.min(by + h, top + h, height); y++) {
        for (let x = Math.max(bx, left); x < Math.min(bx + w, left + w, width); x++) {
          if (!field[y * width + x] || !coverage[(y - top) * w + x - left]) continue
          const i = (y - by) * w + x - bx
          const previous = movingOwner[i]
          if (!id) {
            movingOwner[i] = -1
            continue
          }
          if (previous === id || previous === -1) continue
          movingOwner[i] = previous ? -1 : id
          if (previous) {
            motionOverlaps++
            if (options?.motionOverlapBlocks) {
              collision ??= new Uint8Array(w * h)
              collision[i] = 1
            }
          }
        }
      }
    }
    if (collision) options?.motionOverlapBlocks?.set(key, collision)
  }
  const missingTilesets = [...missing.values()].sort((l, r) => terrainOrder(l.a, r.a) || terrainOrder(l.b, r.b))
  const blockedReasons = [...blockedNames.keys()].sort()
  if (floor) {
    image.floor = floor
    paintSides(image, settings, map, floor, owners && ((i) => order?.[owners[i]]))
  }
  return {
    image, missingTilesets, junctions, blockedCorners, blockedCells: order ? blocked.size : 0, motionOverlaps,
    missingJunctionOverlays: [...missingJunctionOverlays].sort(([a], [b]) => terrainOrder(a, b)).map(([terrain, corners]) => ({ terrain, corners })),
    missingOverlays: [...missingOverlays.values()].sort((a, b) => terrainOrder(a.terrain, b.terrain) || terrainOrder(a.under, b.under)),
    blockedReasons,
    blockedTilesets: blockedReasons.flatMap((reason) => [...blockedNames.get(reason)!].sort(terrainOrder).map((name) => ({ reason, name }))),
    layer47: layer47 ? layer47.name || '' : null, stops47
  }
}
