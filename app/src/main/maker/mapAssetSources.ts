import { roomMapMaterials, type MapMaterialBlocker } from '../../shared/maker/room'
import { PNG } from 'pngjs'
import { MAP_ASSET_FIELDS, fitsMap, mapAssetChoices, readRoomMapOutput, type MapAssets, type MapSettings, type MapTerrain } from '../../shared/maker/map'
import { isRecord } from '../../shared/validators'
import { isPropFix, propCanvas, propFixProblem } from '../../shared/maker/prop'
import { readTilesetOutput, tileDimensions, type TilesetOutput, type TilesetSettings } from '../../shared/maker/tileset'
import { pngThumbnail } from '../infra/pngThumb'
import type { MakeAssetRepo, MakeMediaPort, RegisteredMapMaterialReader, RegisteredPropLister } from './ports'

export type MapAssetSources = Pick<MakeAssetRepo, 'listChars' | 'readSpec' | 'readStatus' | 'readJson'> & Pick<MakeMediaPort, 'readImage'>
  & Partial<RegisteredMapMaterialReader & RegisteredPropLister>

export type MapMaterialSources = MapAssetSources & RegisteredMapMaterialReader

export function mapMaterialBlockers(store: MapMaterialSources, map: MapSettings): MapMaterialBlocker[] {
  const names = [...new Set([...map.tilesets, ...(map.wallSets ?? [])])]
  if (!names.length) return []
  const makerNames = new Set(store.listChars())
  const assets = listMapAssets(store, names.filter((name) => makerNames.has(name)))
  const options = mapAssetChoices(assets, map)
  return MAP_ASSET_FIELDS.flatMap(({ key, label }) => {
    if (key === 'props') return []
    return (map[key] ?? []).flatMap((name) => {
      const asset = options[key].find((entry) => entry.name === name)
      if (asset) return asset.pending ? [{ name, pending: true as const, message: `${label} ${name}이 아직 확정 전입니다.` }] : []
      // An exported map can keep using a registered material after its maker folder is gone.
      if (!makerNames.has(name) && hasRegisteredMaterial(store, name, key, map)) return []
      return [{ name, message: `${label} ${name}을 다시 완성한 뒤 맵을 확정하세요.` }]
    })
  })
}

export function mapOutputMaterialBlockers(store: MapMaterialSources, name: string, settings: MapSettings): MapMaterialBlocker[] {
  let raw: unknown
  try { raw = store.readJson(name, 'map.json') } catch { /* The registration preview reports unreadable output. */ }
  const output = readRoomMapOutput(raw, settings, { allowDuplicateExitCells: true })
  if (!output || output.version === 1) return mapMaterialBlockers(store, settings)
  let placement: unknown
  try { placement = store.readJson(name, '05-map/placement.json') } catch { /* Registration validates the placement separately. */ }
  const unused = isRecord(placement) && Array.isArray(placement.unusedTilesets)
    ? placement.unusedTilesets.filter((value): value is string => typeof value === 'string') : []
  return mapMaterialBlockers(store, roomMapMaterials(settings, { ...output, unusedTilesets: unused }))
}

export function requireMapOutputMaterials(store: MapMaterialSources, name: string): void {
  const spec = store.readSpec(name)
  if (spec?.kind !== 'map') return
  const blockers = mapOutputMaterialBlockers(store, name, spec.map)
  if (blockers.length) throw new Error(blockers.map(({ message }) => message).join(' '))
}

function hasRegisteredMaterial(store: RegisteredMapMaterialReader, name: string, key: 'wallSets' | 'tilesets', map: MapSettings): boolean {
  const image = (file: string): PNG | null => {
    const bytes = store.readRegisteredMapMaterial(name, file)
    return bytes ? PNG.sync.read(bytes) : null
  }
  try {
    const bytes = store.readRegisteredMapMaterial(name, key === 'wallSets' ? 'wall.json' : 'tileset.json')
    if (!bytes) return false
    const raw: unknown = JSON.parse(bytes.toString('utf8'))
    if (key === 'wallSets') {
      const wall = mapWallChoice(raw, image)
      return wall !== null && fitsMap(wall, map)
    }
    if (!isRecord(raw) || (raw.layout !== 16 && raw.layout !== 47)) return false
    const material = { source: 'words', description: '' } as const
    const settings: TilesetSettings = { tileSize: map.tileSize, view: map.view, layout: raw.layout, upper: material, lower: material }
    const output = readTilesetOutput(raw, settings)
    return output !== null && tilesetImagesMatch(output, image)
  } catch {
    return false
  }
}

function tilesetImagesMatch({ tileWidth: w, tileHeight: h, layout, variants }: TilesetOutput, image: (file: string) => PNG | null): boolean {
  const atlas = image('tiles.png')
  if (atlas?.width !== 8 * w || atlas.height !== Math.ceil(layout / 8) * h) return false
  if (variants) {
    const strip = image(variants.file)
    if (strip?.width !== w * (variants.upper + variants.lower) || strip.height !== h) return false
  }
  if (layout === 16) return true
  const lower = image('lower.png')
  return lower?.width === w && lower.height === h
}

const ready = (state: unknown): boolean => state === 'done' || state === 'needs_review'

function mapWallChoice(
  raw: unknown, image: (file: string) => PNG | null
): { tileSize: number; view: 'quarter'; atlas: PNG; pieceHeight: number } | null {
  if (!isRecord(raw) || raw.version !== 1 || raw.view !== 'quarter' || typeof raw.tileSize !== 'number' ||
      !Number.isSafeInteger(raw.tileSize) || raw.tileSize < 8 || raw.tileSize > 64 || raw.tileSize % 2 ||
      raw.tileWidth !== raw.tileSize || raw.tileHeight !== raw.tileSize / 2 || typeof raw.columns !== 'number' ||
      !Number.isSafeInteger(raw.columns) || raw.columns < 1 || !isRecord(raw.high) || !isRecord(raw.low) ||
      typeof raw.high.height !== 'number' || typeof raw.low.height !== 'number' ||
      !Number.isSafeInteger(raw.high.height) || !Number.isSafeInteger(raw.low.height) ||
      raw.high.height < raw.low.height || raw.low.height < 1 || !Array.isArray(raw.pieces)) return null
  if (raw.high.file !== 'walls.png' || raw.low.file !== 'walls-low.png') return null
  const high = image(raw.high.file), low = image(raw.low.file)
  const width = raw.tileSize * raw.columns, highStep = raw.tileHeight + raw.high.height, lowStep = raw.tileHeight + raw.low.height
  if (!high || !low || high.width !== width || low.width !== width ||
      high.height % highStep || low.height % lowStep) return null
  const indices = new Set<number>(), masks = new Map<number, number>()
  for (const piece of raw.pieces) {
    if (!isRecord(piece) || typeof piece.index !== 'number' || !Number.isSafeInteger(piece.index) || piece.index < 0 ||
        typeof piece.mask !== 'number' || !Number.isSafeInteger(piece.mask) || piece.mask < 0 || piece.mask > 85 ||
        !Array.isArray(piece.atlas) || piece.atlas.length !== 2) return null
    const [x, y] = piece.atlas
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isSafeInteger(x) || !Number.isSafeInteger(y) ||
        x < 0 || x >= raw.columns || y < 0 || (y + 1) * highStep > high.height || (y + 1) * lowStep > low.height ||
        indices.has(piece.index) || masks.has(piece.mask)) return null
    indices.add(piece.index)
    masks.set(piece.mask, piece.index)
  }
  return masks.has(65) && masks.get(65) === raw.fallback ? { tileSize: raw.tileSize, view: raw.view, atlas: high, pieceHeight: highStep } : null
}

/** The same pure tiles and opaque-pixel means used by map.py, including rounding ties to even. */
export function mapPureTiles(store: Pick<MakeMediaPort, 'readImage'>, name: string, settings: TilesetSettings): { terrain: MapTerrain; tile: PNG }[] {
  const read = (file: string): PNG => {
    const image = store.readImage(name, file)
    if (!image) throw new Error(`${name}을 다시 완성한 뒤 다시 요청하세요.`)
    return PNG.sync.read(Buffer.from(image.split(',')[1], 'base64'))
  }
  const atlas = read('tiles.png')
  const [w, h] = tileDimensions(settings)
  return (['upper', 'lower'] as const).map((part) => {
    const index = part === 'upper' ? settings.layout - 1 : 0
    const tile = new PNG({ width: w, height: h })
    const source = part === 'lower' && settings.layout === 47 ? read('lower.png') : atlas
    PNG.bitblt(source, tile, source === atlas ? index % 8 * w : 0, source === atlas ? Math.floor(index / 8) * h : 0, w, h, 0, 0)
    const sums = [0, 0, 0]
    let count = 0
    for (let i = 0; i < tile.data.length; i += 4) {
      if (tile.data[i + 3] !== 255) continue
      for (let c = 0; c < 3; c++) sums[c] += tile.data[i + c]
      count++
    }
    if (!count) throw new Error(`${name}의 재질 색을 읽을 수 없습니다.`)
    const color = '#' + sums.map((sum) => {
      const mean = sum / count, low = Math.floor(mean)
      const value = mean - low === 0.5 ? low + low % 2 : Math.round(mean)
      return value.toString(16).padStart(2, '0')
    }).join('')
    const choice = settings[part]
    const label = choice.source === 'asset' ? choice.name : choice.description.trim()
    return { tile, terrain: { id: `${choice.source === 'asset' ? 'asset' : 'words'}:${label}`, name: label, color } }
  })
}

export function readAssetDisplayName(store: Pick<MapAssetSources, 'readJson'>, name: string): string {
  const raw = store.readJson(name, '_display.json')
  return isRecord(raw) && typeof raw.name === 'string' && raw.name.trim() ? raw.name : name
}

/**
 * Same-game resources with readable final output. Props still need approval before selection. Registered props without a
 * maker folder (aixel props) are props too: the room editor already places them, and a draft may use them (M6a flaw 18).
 */
export function listMapAssets(store: MapAssetSources, only?: readonly string[]): MapAssets {
  const names = only ?? store.listChars()
  const wallSets: NonNullable<MapAssets['wallSets']> = []
  const result: MapAssets = { tilesets: [], props: [] }
  const readImage = (name: string, file: string): PNG | null => {
    const image = store.readImage(name, file)
    return image ? PNG.sync.read(Buffer.from(image.split(',')[1], 'base64')) : null
  }
  for (const name of names) {
    try {
      // Wall specifications are also readable while the maker's wall workflow ships separately.
      const raw = store.readJson(name, 'spec.json')
      if (isRecord(raw) && raw.kind === 'wall') {
        const status = store.readJson(name, 'status.json')
        const step = isRecord(status) && isRecord(status.steps) ? status.steps['05-wall'] : null
        if (isRecord(step) && ready(step.state)) {
          const description = isRecord(raw.criteria) && typeof raw.criteria.description === 'string' ? raw.criteria.description : name
          const asset = mapWallChoice(store.readJson(name, 'wall.json'), (file) => readImage(name, file))
          if (!asset) continue
          const { tileSize, view, atlas, pieceHeight } = asset
          wallSets.push({ name, displayName: readAssetDisplayName(store, name), description, tileSize, view,
            image: pngThumbnail(atlas, tileSize, pieceHeight).image, ...(step.state === 'needs_review' ? { pending: true } : {}) })
        }
        continue
      }
      const spec = store.readSpec(name)
      if (!spec) continue
      const steps = store.readStatus(name)?.steps
      const tileState = steps?.['05-tileset']?.state
      if (spec.kind === 'tileset' && ready(tileState)) {
        const output = readTilesetOutput(store.readJson(name, 'tileset.json'), spec.tileset)
        if (!output || !tilesetImagesMatch(output, (file) => readImage(name, file))) continue
        const describe = (key: 'upper' | 'lower'): string => {
          const choice = spec.tileset[key]
          return choice.source === 'words' ? choice.description : store.readSpec(choice.name)?.criteria.description || choice.name
        }
        const materialName = (key: 'upper' | 'lower'): string => {
          const choice = spec.tileset[key]
          return choice.source === 'asset' ? readAssetDisplayName(store, choice.name) : choice.description
        }
        const pure = mapPureTiles(store, name, spec.tileset)
        const { tile } = pure[0]
        result.tilesets.push({ name, displayName: readAssetDisplayName(store, name), settings: spec.tileset, description: spec.criteria.description,
          upperName: materialName('upper'), lowerName: materialName('lower'),
          upperDescription: describe('upper'), lowerDescription: describe('lower'), terrains: pure.map((entry) => entry.terrain),
          image: pngThumbnail(tile, tile.width, tile.height).image, ...(tileState === 'needs_review' ? { pending: true } : {}) })
      }
      if (spec.kind !== 'prop' || steps?.['05-prop']?.state !== 'done') continue
      const sprite = readImage(name, `${name}.png`)
      const [width, height] = propCanvas(spec.prop)
      if (!sprite || sprite.width !== width || sprite.height !== height) continue
      const data = store.readJson(name, 'prop.json')
      if (typeof data !== 'object' || data === null || !('anchor' in data) || !('collision' in data) || !('tileSize' in data) || data.tileSize !== spec.prop.tileSize || !('footprint' in data) || !Array.isArray(data.footprint) || data.footprint.join() !== spec.prop.footprint.join()) continue
      const placement = { anchor: data.anchor, collision: data.collision }
      if (!isPropFix(placement) || propFixProblem(spec.prop, placement)) continue
      result.props.push({ name, displayName: readAssetDisplayName(store, name), description: spec.criteria.description, tileSize: spec.prop.tileSize,
        view: spec.prop.view ?? 'side', footprint: spec.prop.footprint, image: pngThumbnail(sprite, width, height).image })
    } catch { /* Broken resources cannot be selected. */ }
  }
  const makerProps = new Set(result.props.map(({ name }) => name))
  for (const { name, title } of store.listRegisteredProps?.() ?? []) {
    if (makerProps.has(name) || only && !only.includes(name)) continue
    const prop = registeredProp(store, name, title)
    if (prop) result.props.push(prop)
  }
  return { ...result, wallSets: wallSets.sort((a, b) => a.name.localeCompare(b.name)) }
}

const tileCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 8

/** A registered prop the map tool can place: prop.json with a footprint, anchor and tile size, and its picture. */
function registeredProp(store: MapAssetSources, name: string, title: string): MapAssets['props'][number] | null {
  try {
    const meta = store.readRegisteredMapMaterial?.(name, 'prop.json')
    const picture = store.readRegisteredMapMaterial?.(name, `${name}.png`)
    if (!meta || !picture) return null
    const data: unknown = JSON.parse(meta.toString('utf8'))
    if (!isRecord(data) || !Array.isArray(data.footprint) || data.footprint.length !== 2 || !data.footprint.every(tileCount) ||
        !Array.isArray(data.anchor) || data.anchor.length !== 2 || !data.anchor.every(Number.isInteger) ||
        typeof data.tileSize !== 'number' || !Number.isInteger(data.tileSize)) return null
    const [width, height] = data.footprint
    const sprite = PNG.sync.read(picture)
    const displayName = title.trim() || name
    return { name, displayName, description: `${displayName} (registered prop, ${width}x${height} tiles)`, tileSize: data.tileSize,
      view: null, footprint: [width, height], image: pngThumbnail(sprite, sprite.width, sprite.height).image }
  } catch {
    return null
  }
}
