import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { PNG } from 'pngjs'
import { ASSET_NAME, isRecord } from '../../shared/validators'
import { mapTileHeight, type MapSettings, type MapV2 } from '../../shared/maker/map'
import { propPoint } from '../../shared/maker/prop'
import type { RoomSnapshot } from '../../shared/maker/room'
import { readTilesetOutput, type TilesetMaterial } from '../../shared/maker/tileset'
import { registeredDirectory } from '../assets/transfer'
import { readJsonOptional } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'
import { createMakeStore } from './store'

const materialId = (m: TilesetMaterial): string => m.source === 'asset' ? `asset:${m.name}` : `words:${m.description.trim()}`
const unknownMaterial = { source: 'words', description: '' } as const

export function roomResources(game: string, settings: MapSettings, map: Pick<MapV2, 'terrains' | 'tilesets' | 'props'>, orphan: boolean) {
  const store = createMakeStore(game)
  const registeredRoot = dirname(registeredDirectory(game, 'room'))
  const candidates = orphan && existsSync(registeredRoot)
    ? readdirSync(resolveInside(game, relative(game, registeredRoot), { allowSymlink: true }), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && ASSET_NAME.test(entry.name)).map((entry) => entry.name)
    : []
  const names = new Set([...settings.tilesets, ...map.tilesets.map((pair) => pair.name), ...candidates])
  const declared = new Set([...settings.tilesets, ...map.tilesets.map((pair) => pair.name)])
  const terrainIds = new Set(map.terrains.map((t) => t.id))
  const tiles: RoomSnapshot['tiles'] = {}
  const inferred: MapV2['tilesets'] = []
  const warnings: string[] = []
  const props: RoomSnapshot['props'] = {}
  const [w, h] = [settings.tileSize, mapTileHeight(settings)]

  const source = (name: string, metadata: string, step: string): string | null => {
    if (!ASSET_NAME.test(name)) return null
    const dir = registeredDirectory(game, name)
    const maker = join('art', 'make', name)
    // Python's map builder reads approved tiles from art/make. Old rooms may only have the registered copy.
    const useMaker = step === '05-tileset' && existsSync(join(game, maker))
    if (!useMaker && existsSync(join(dir, metadata))) return relative(game, dir)
    const spec = store.readSpec(name)
    if (spec?.kind !== step.slice(3) || store.readStatus(name)?.steps[step]?.state !== 'done') return null
    return maker
  }
  const file = (from: string, name: string): string => resolveInside(game, join(from, name), { mustBeFile: true })
  const png = (from: string, name: string): PNG => PNG.sync.read(readFileSync(file(from, name)))

  for (const name of names) {
    try {
      const from = source(name, 'tileset.json', '05-tileset')
      if (!from) throw new Error()
      const raw = readJsonOptional(file(from, 'tileset.json'))
      if (!isRecord(raw) || (raw.layout !== 16 && raw.layout !== 47)) throw new Error()
      const meta = readTilesetOutput(raw, { tileSize: w, view: settings.view, layout: raw.layout, upper: unknownMaterial, lower: unknownMaterial })
      if (!meta) throw new Error()
      const atlas = png(from, 'tiles.png')
      if (atlas.width !== 8 * w || atlas.height !== Math.ceil(meta.layout / 8) * h) throw new Error()
      const images: Record<number, PNG> = {}
      for (const { bitmask, atlas: [x, y] } of meta.tiles) {
        const image = new PNG({ width: w, height: h })
        PNG.bitblt(atlas, image, x * w, y * h, w, h, 0, 0)
        images[bitmask] = image
      }
      const lowerImage = meta.layout === 16 ? images[0] : png(from, 'lower.png')
      if (lowerImage.width !== w || lowerImage.height !== h) throw new Error()
      // Strip PNG instances before IPC structured cloning.
      const pixels = ({ width, height, data }: PNG) => ({ width, height, data: new Uint8Array(data) })
      tiles[name] = {
        layout: meta.layout, upper: '', lower: '', lowerImage: pixels(lowerImage),
        tiles: Object.fromEntries(Object.entries(images).map(([mask, image]) => [mask, pixels(image)]))
      }
      if (!declared.has(name)) continue
      const spec = store.readSpec(name)
      const materials = spec?.kind === 'tileset'
        ? { upper: materialId(spec.tileset.upper), lower: materialId(spec.tileset.lower) }
        : raw.materials
      if (isRecord(materials) && typeof materials.upper === 'string' && typeof materials.lower === 'string' &&
          materials.upper !== materials.lower && terrainIds.has(materials.upper) && terrainIds.has(materials.lower)) {
        inferred.push({ name, upper: materials.upper, lower: materials.lower })
      }
    } catch {
      if (declared.has(name)) warnings.push(`${name} 타일셋 그림을 읽을 수 없습니다.`)
    }
  }

  for (const name of new Set(map.props.map((p) => p.name))) {
    try {
      const from = source(name, 'prop.json', '05-prop')
      if (!from) throw new Error()
      const meta = readJsonOptional(file(from, 'prop.json'))
      if (!isRecord(meta) || meta.tileSize !== w || !propPoint(meta.anchor) ||
          !propPoint(meta.footprint) || meta.footprint.some((n) => n < 1 || n > 8)) throw new Error()
      const { width, height, data } = png(from, `${name}.png`)
      props[name] = { image: { width, height, data: new Uint8Array(data) }, footprint: meta.footprint, anchor: meta.anchor }
    } catch {
      warnings.push(`${name} 프롭 그림을 읽을 수 없습니다.`)
    }
  }
  return { tiles, props, inferred, warnings }
}
