import { PNG } from 'pngjs'
import type { MapAssets, MapTerrain } from '../../shared/maker/map'
import { isPropFix, propCanvas, propFixProblem } from '../../shared/maker/prop'
import { readTilesetOutput, tileDimensions, type TilesetSettings } from '../../shared/maker/tileset'
import type { MakeAssetRepo, MakeMediaPort } from './ports'

export type MapAssetSources = Pick<MakeAssetRepo, 'listChars' | 'readSpec' | 'readStatus' | 'readJson'> & Pick<MakeMediaPort, 'readImage'>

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

/** Same-game, approved resources only; metadata and images must still be readable. */
export function listMapAssets(store: MapAssetSources): MapAssets {
  const result: MapAssets = { tilesets: [], props: [] }
  const imageMatches = (name: string, file: string, size: readonly number[]): boolean => {
    const image = store.readImage(name, file)
    if (!image) return false
    const png = PNG.sync.read(Buffer.from(image.split(',')[1], 'base64'))
    return png.width === size[0] && png.height === size[1]
  }
  for (const name of store.listChars()) {
    try {
      const spec = store.readSpec(name)
      if (!spec) continue
      const steps = store.readStatus(name)?.steps
      if (spec.kind === 'tileset' && steps?.['05-tileset']?.state === 'done' && readTilesetOutput(store.readJson(name, 'tileset.json'), spec.tileset)) {
        const [w, h] = tileDimensions(spec.tileset)
        if (!imageMatches(name, 'tiles.png', [w * 8, Math.ceil(spec.tileset.layout / 8) * h]) || (spec.tileset.layout === 47 && !imageMatches(name, 'lower.png', [w, h]))) continue
        const describe = (key: 'upper' | 'lower'): string => {
          const choice = spec.tileset[key]
          return choice.source === 'words' ? choice.description : store.readSpec(choice.name)?.criteria.description || choice.name
        }
        result.tilesets.push({ name, settings: spec.tileset, description: spec.criteria.description, upperDescription: describe('upper'), lowerDescription: describe('lower'), terrains: mapPureTiles(store, name, spec.tileset).map((t) => t.terrain) })
      }
      if (spec.kind !== 'prop' || steps?.['05-prop']?.state !== 'done' || !imageMatches(name, `${name}.png`, propCanvas(spec.prop))) continue
      const data = store.readJson(name, 'prop.json')
      if (typeof data !== 'object' || data === null || !('anchor' in data) || !('collision' in data) || !('tileSize' in data) || data.tileSize !== spec.prop.tileSize || !('footprint' in data) || !Array.isArray(data.footprint) || data.footprint.join() !== spec.prop.footprint.join()) continue
      const placement = { anchor: data.anchor, collision: data.collision }
      if (!isPropFix(placement) || propFixProblem(spec.prop, placement)) continue
      result.props.push({ name, description: spec.criteria.description, tileSize: spec.prop.tileSize, view: spec.prop.view ?? 'side' })
    } catch { /* Broken resources cannot be selected. */ }
  }
  return result
}
