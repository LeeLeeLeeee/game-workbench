import { placedFootprint } from '../../../shared/maker/propFootprint'
// 맵 미리보기의 바탕 빼기 (G-112): map-preview.png fills the background cells with the tileset's lower tile, so a black
// outline dot left on a tile edge vanishes into a black background. The game lays the tiles over its own backdrop and
// drops the pixels equal to that tile at the same place (ember-miner scripts/mine_room.gd); this does the same here.
import { isRecord } from '../../../shared/validators'
import { mapCellPosition, mapTileHeight, type MapSettings } from '../../../shared/maker/map'
import { isPropFootprint } from '../../../shared/maker/prop'
import { tilesetMasks } from '../../../shared/maker/tileset'
import type { Point } from '../../../shared/maker/projection'
import { dataUrlToBlob } from '../sprite'

export interface Rgba { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }

/** A background tile and the top-left of every place the preview drew a tile of its set. */
export interface BackgroundLayer { tile: Rgba; places: readonly Point[] }
/** A prop's picture and its top-left in the preview, in the order map.py drew them (back to front). */
export interface PropSprite { image: Rgba; at: Point; flip?: boolean }

/**
 * Clears every preview pixel that equals the background tile's pixel at the same place in a drawn tile, then lays the
 * props on again: map.py drew them last, and a prop pixel of the background's colour is not background (T7 review
 * P2-5). Returns how many pixels stay clear; what stays is what the game shows over its own backdrop.
 */
export function clearBackground(preview: Rgba, layers: readonly BackgroundLayer[], sprites: readonly PropSprite[] = []): number {
  const { data, width, height } = preview
  let cleared = 0
  for (const { tile, places } of layers) {
    for (const [cx, cy] of places) {
      for (let ty = 0; ty < tile.height; ty++) {
        const py = cy + ty
        if (py < 0 || py >= height) continue
        for (let tx = 0; tx < tile.width; tx++) {
          const px = cx + tx
          if (px < 0 || px >= width) continue
          const t = (ty * tile.width + tx) * 4
          const p = (py * width + px) * 4
          if (tile.data[t + 3] === 0 || data[p + 3] === 0) continue
          if (data[p] !== tile.data[t] || data[p + 1] !== tile.data[t + 1] || data[p + 2] !== tile.data[t + 2] || data[p + 3] !== tile.data[t + 3]) continue
          data[p + 3] = 0
          cleared += 1
        }
      }
    }
  }
  for (const { image, at: [sx, sy], flip } of sprites) {
    for (let y = 0; y < image.height; y++) {
      const py = sy + y
      if (py < 0 || py >= height) continue
      for (let x = 0; x < image.width; x++) {
        const px = sx + x
        if (px < 0 || px >= width) continue
        const s = (y * image.width + (flip ? image.width - 1 - x : x)) * 4
        const p = (py * width + px) * 4
        const a = image.data[s + 3]
        if (a === 0) continue
        if (data[p + 3] === 0) cleared -= 1
        // "Over" with straight alpha, as PIL's alpha_composite.
        const below = data[p + 3] * (255 - a) / 255
        const out = a + below
        for (let c = 0; c < 3; c++) data[p + c] = Math.round((image.data[s + c] * a + data[p + c] * below) / out)
        data[p + 3] = Math.round(out)
      }
    }
  }
  return cleared
}

/** Where map.py's prop_position puts a prop's picture: its anchor on the bottom centre of its footprint's box. */
export function propPlace(settings: MapSettings, at: { x: number; y: number; swapFootprint?: boolean }, prop: { footprint: Point; anchor: Point }): Point {
  const w = settings.tileSize, h = mapTileHeight(settings)
  const [cols, rows] = placedFootprint(at, prop.footprint)
  const round = (n: number): number => Math.floor(n + 0.5)
  if (settings.view !== 'quarter') return [round(at.x * w + Math.floor(cols * w / 2) - prop.anchor[0]), round((at.y + rows) * h - prop.anchor[1])]
  const left = (at.x - at.y + settings.size[1] - rows) * w / 2
  const width = Math.ceil((cols + rows) * w / 2)
  const bottom = (at.x + at.y + cols + rows) * h / 2
  return [round(left + Math.floor(width / 2) - prop.anchor[0]), round(bottom - prop.anchor[1])]
}

/**
 * Where a finished tileset keeps its pure lower tile, as tools/map/map.py reads it: `lower.png` for 47 tiles, the
 * all-lower tile (mask 0) of `tiles.png` for 16. Null when tileset.json is not a finished tileset's.
 */
export function lowerTileSource(meta: unknown): { layout: 16 | 47; file: 'lower.png' | 'tiles.png'; rect: [number, number, number, number] } | null {
  if (!isRecord(meta) || (meta.layout !== 16 && meta.layout !== 47)) return null
  const { tileWidth: w, tileHeight: h, columns } = meta
  if (typeof w !== 'number' || typeof h !== 'number' || typeof columns !== 'number' || w <= 0 || h <= 0 || columns <= 0) return null
  if (meta.layout === 47) return { layout: 47, file: 'lower.png', rect: [0, 0, w, h] }
  const index = tilesetMasks(16).indexOf(0)
  return index < 0 ? null : { layout: 16, file: 'tiles.png', rect: [(index % columns) * w, Math.floor(index / columns) * h, w, h] }
}

/**
 * Where map_geometry.py render() drew a set's tiles: 47 tiles on the cells, 16 tiles on the layer shifted half a tile
 * (its corner_position), which in side view covers every cell. The game compares on that same shifted layer.
 */
export function tilePlaces(settings: MapSettings, layout: 16 | 47): Point[] {
  const [cols, rows] = settings.size
  const w = settings.tileSize, h = mapTileHeight(settings)
  const places: Point[] = []
  if (layout === 47) {
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) places.push(mapCellPosition(settings, x, y))
    return places
  }
  const round = (n: number): number => Math.floor(n + 0.5)
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= cols; x++) {
      places.push(settings.view === 'quarter' ? [round((x - y + rows - 1) * w / 2), round((x + y - 1) * h / 2)] : [round((x - 0.5) * w), round((y - 0.5) * h)])
    }
  }
  return places
}

/** A data URL's pixels as stored (no colour-space conversion), or a part of them. */
async function pixelsOf(url: string, rect?: [number, number, number, number]): Promise<Rgba> {
  const bitmap = await createImageBitmap(dataUrlToBlob(url), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const [x, y, width, height] = rect ?? [0, 0, bitmap.width, bitmap.height]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('그림을 읽을 수 없습니다.')
  ctx.drawImage(bitmap, x, y, width, height, 0, 0, width, height)
  return { data: ctx.getImageData(0, 0, width, height).data, width, height }
}

const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number')

export interface PropMetadata { footprint: Point; anchor: Point | null }

/** Footprints suffice for overlap checks, even if a prop's picture or anchor is unavailable. */
const registeredPropJson = (gameId: string, name: string): Promise<unknown> =>
  window.wb.makerJson(gameId, name, 'prop.json', 'registered-prop').catch(() => null)

export async function readPropMetadata(gameId: string, names: readonly string[], selected: readonly string[]): Promise<Map<string, PropMetadata>> {
  const props = new Map<string, PropMetadata>()
  for (const name of new Set(names)) {
    // A selected prop without a maker folder is a registered (aixel) prop: read it from the registered folder.
    const meta = selected.includes(name)
      ? await window.wb.makerJson(gameId, name, 'prop.json').catch(() => null) ?? await registeredPropJson(gameId, name)
      : await registeredPropJson(gameId, name)
    if (!isRecord(meta) || !isPropFootprint(meta.footprint)) continue
    props.set(name, { footprint: meta.footprint, anchor: isPoint(meta.anchor) ? meta.anchor : null })
  }
  return props
}

/** A prop's placement facts and its picture as a data URL. */
export interface PropFiles { footprint: Point; anchor: Point; url: string }

/** Each prop the map places, read once however often it is placed. */
export async function readProps(gameId: string, names: readonly string[], selected: readonly string[], metadata?: ReadonlyMap<string, PropMetadata>): Promise<Map<string, PropFiles>> {
  const facts = metadata ?? await readPropMetadata(gameId, names, selected)
  const props = new Map<string, PropFiles>()
  for (const name of new Set(names)) {
    const meta = facts.get(name)
    const url = selected.includes(name)
      ? await window.wb.makerImage(gameId, name, `${name}.png`).catch(() => null) ?? await window.wb.makerImage(gameId, name, `${name}.png`, 'registered-prop')
      : await window.wb.makerImage(gameId, name, `${name}.png`, 'registered-prop')
    if (!meta?.anchor || !url) throw new Error(`${name}의 소품 그림을 읽을 수 없습니다.`)
    props.set(name, { footprint: meta.footprint, anchor: meta.anchor, url })
  }
  return props
}

/** sha256 of a data URL's bytes, as status.json records a step's input files. */
export async function dataUrlSha256(url: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await dataUrlToBlob(url).arrayBuffer())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The props whose picture is not the one the map step finished from (its `inputs` in status.json): the preview has the
 * old picture in it, and laying the new one on would show both. No record counts as changed.
 * A registered (aixel) prop is recorded at its registered folder, `…/<name>/<name>.png`.
 */
export function changedProps(status: unknown, current: ReadonlyMap<string, string>): string[] {
  const step = isRecord(status) && isRecord(status.steps) ? status.steps['05-map'] : null
  const inputs = isRecord(step) && isRecord(step.inputs) ? step.inputs : {}
  const recorded = (name: string): unknown => inputs[`../${name}/${name}.png`]
    ?? Object.entries(inputs).find(([file]) => file.endsWith(`/${name}/${name}.png`))?.[1]
  return [...current].filter(([name, sha]) => recorded(name) !== sha).map(([name]) => name)
}

/** Why 아래 재질 빼기 is off for this map, or null when it can show what the game shows. */
export function backdropProblem(settings: MapSettings, changed: readonly string[]): string | null {
  // One tileset's lower tile is compared with the whole picture, so it can clear another tileset's ground (P2-4).
  if (settings.tilesets.length > 1) return `타일셋 ${settings.tilesets.length}개 · 다른 지형도 함께 지워질 수 있음`
  if (changed.length > 0) return `소품 그림 ${changed.length}개 변경됨 · 배치 초안 다시 요청`
  return null
}

/** The map preview without its tilesets' lower tiles, as a PNG data URL, and how many pixels went. */
export async function previewWithoutBackground(gameId: string, settings: MapSettings, preview: string, origin: Point,
  placements: readonly { name: string; x: number; y: number; swapFootprint?: boolean }[], read?: Map<string, PropFiles>): Promise<{ url: string; cleared: number }> {
  const layers: BackgroundLayer[] = []
  for (const name of settings.tilesets) {
    const source = lowerTileSource(await window.wb.makerJson(gameId, name, 'tileset.json'))
    const image = source ? await window.wb.makerImage(gameId, name, source.file) : null
    if (!source || !image) throw new Error(`${name}의 바탕 타일을 읽을 수 없습니다.`)
    layers.push({ tile: await pixelsOf(image, source.rect), places: tilePlaces(settings, source.layout).map(([x, y]) => [x + origin[0], y + origin[1]]) })
  }
  // The props as map.py laid them over the terrain, back to front; each read and decoded once.
  const props = read ?? await readProps(gameId, placements.map((p) => p.name), settings.props)
  const pictures = new Map<string, Rgba>()
  const sprites: { depth: number; sprite: PropSprite }[] = []
  for (const placement of placements) {
    const prop = props.get(placement.name)
    if (!prop) throw new Error(`${placement.name}의 소품 그림을 읽을 수 없습니다.`)
    const image = pictures.get(placement.name) ?? await pixelsOf(prop.url)
    pictures.set(placement.name, image)
    const flip = placement.swapFootprint
    const [x, y] = propPlace(settings, placement, flip
      ? { footprint: prop.footprint, anchor: [image.width - prop.anchor[0], prop.anchor[1]] } : prop)
    const [cols, rows] = prop.footprint
    sprites.push({ depth: settings.view === 'quarter' ? placement.x + placement.y + cols + rows : placement.y + rows,
      sprite: { image, flip, at: [x + origin[0], y + origin[1]] } })
  }
  sprites.sort((a, b) => a.depth - b.depth)
  const picture = await pixelsOf(preview)
  const cleared = clearBackground(picture, layers, sprites.map((s) => s.sprite))
  const canvas = document.createElement('canvas')
  canvas.width = picture.width
  canvas.height = picture.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('그림을 만들 수 없습니다.')
  ctx.putImageData(new ImageData(picture.data, picture.width, picture.height), 0, 0)
  return { url: canvas.toDataURL('image/png'), cleared }
}
