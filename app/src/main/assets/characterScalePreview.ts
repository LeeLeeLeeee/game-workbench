import { PNG } from 'pngjs'
import type { CharacterScalePreview } from '../../shared/contracts/maker'
import { directionInfo } from '../../shared/maker/directions'
import { ASSET_NAME } from '../../shared/validators'
import { createMakeStore } from '../maker/store'
import { readImage } from '../maker/usecases'
import { cropCharacterFrame, registeredCharacterScales, registeredHandoffAssets } from './scan'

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
      const width = Math.min(source.width, 320)
      const height = Math.min(source.height, 144)
      const sample = new PNG({ width, height })
      PNG.bitblt(source, sample, Math.floor((source.width - width) / 2), source.height - height, width, height, 0, 0)
      return [{ name: asset.name, title: asset.info.displayName ?? asset.name,
        image: `data:image/png;base64,${PNG.sync.write(sample).toString('base64')}` }]
    } catch {
      return []
    }
  })
  const gameScale = assets.find(asset => asset.name === name)?.info.gameScale ?? 1
  return { character: { name, title: name, ...crop }, gameScale, player, floors }
}
