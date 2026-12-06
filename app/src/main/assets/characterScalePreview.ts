import { PNG } from 'pngjs'
import type { CharacterScalePreview } from '../../shared/contracts/maker'
import { directionInfo } from '../../shared/maker/directions'
import type { MapOutput } from '../../shared/maker/map'
import { ASSET_NAME } from '../../shared/validators'
import { createMakeStore } from '../maker/store'
import { readImage } from '../maker/usecases'
import { readPresentation } from './metadata'
import { cropCharacterFrame, registeredCharacterScales, registeredHandoffAssets } from './scan'

const FLOOR_DEPTH = 24

function sideFloorSurface(map: MapOutput) {
  if (map.view !== 'side') return null
  const terrains = new Map(map.terrains.map(terrain => [terrain.id, terrain]))
  const blocked = (x: number, y: number) => map.version === 1
    ? terrains.get(map.terrain[y]?.[x])?.pass === 'block'
    : map.pass[y]?.[x] === '#'
  const [columns, rows] = map.size
  let surface: { x: number; y: number; span: number } | null = null
  // Both figures share a baseline. Use the widest exposed stretch of drawn ground.
  for (let y = rows - 1; y >= 0; y--) {
    let span = 0
    for (let x = 0; x < columns; x++) {
      const drawn = terrains.get(map.terrain[y][x])?.draw !== false
      span = drawn && blocked(x, y) && !blocked(x, y - 1) ? span + 1 : 0
      if (!span) continue
      const center = x + 1 - span / 2
      if (!surface || span > surface.span ||
        (span === surface.span && Math.abs(center - columns / 2) < Math.abs(surface.x - columns / 2))) {
        surface = { x: center, y, span }
      }
    }
  }
  return surface && { x: surface.x * map.tileSize, y: surface.y * map.tileSize }
}

export function characterScalePreview(game: string, name: string): CharacterScalePreview | null {
  if (!ASSET_NAME.test(name)) return null
  const store = createMakeStore(game)
  const spec = store.readSpec(name)
  if (spec?.kind !== 'character') return null
  const directions = directionInfo(spec)
  const base = spec.parts === false ? '04-touch/base.png' : '06-parts/recompose.png'
  const image = (directions && readImage(store, name, `07-directions/${directions.layout.base}.png`)) ?? readImage(store, name, base)
  if (!image) return null
  const crop = cropCharacterFrame(PNG.sync.read(Buffer.from(image.split(',')[1], 'base64')))
  if (!crop) return null

  const assets = registeredHandoffAssets(game)
  const players = new Map(assets.filter(asset => asset.name !== name && asset.kind === 'character' && asset.info.role === 'player')
    .map(asset => [asset.name, asset.info.gameScale ?? 1]))
  const reference = players.size ? registeredCharacterScales(game).find(character => players.has(character.name)) : undefined
  const player = reference ? { ...reference, gameScale: players.get(reference.name) ?? 1 } : null
  const floors = assets.flatMap(asset => {
    if (asset.kind !== 'map') return []
    try {
      const bytes = store.readRegisteredMapMaterial(asset.name, 'map-ground.png')
      if (!bytes) return []
      const source = PNG.sync.read(bytes)
      const presentation = readPresentation(asset.dir, 'map')
      const surface = presentation?.kind === 'map' ? sideFloorSurface(presentation.data) : null
      const bottom = surface ? Math.min(source.height, surface.y + FLOOR_DEPTH) : source.height
      const foot = surface?.y ?? Math.max(0, bottom - FLOOR_DEPTH)
      const width = Math.min(source.width, 320)
      const height = Math.min(bottom, 144)
      const left = Math.min(source.width - width, Math.max(0, Math.floor((surface?.x ?? source.width / 2) - width / 2)))
      const top = bottom - height
      const sample = new PNG({ width, height })
      PNG.bitblt(source, sample, left, top, width, height, 0, 0)
      return [{ name: asset.name, title: asset.info.displayName ?? asset.name, width, height, footY: Math.min(bottom, foot) - top,
        image: `data:image/png;base64,${PNG.sync.write(sample).toString('base64')}` }]
    } catch {
      return []
    }
  })
  const gameScale = assets.find(asset => asset.name === name)?.info.gameScale ?? 1
  return { character: { name, title: name, ...crop }, gameScale, player, floors }
}
