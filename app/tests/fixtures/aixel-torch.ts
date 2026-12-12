import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { publishAixelBundle } from './aixel-publish'
import { fixturePng } from './png'

const libraryId = 'b98592f9-f9f5-4e23-9a24-54dfcef76965'
const assetId = '337a34b3-6d1e-4fdb-9329-ebc676404a89'

export function aixelTorchFixture(root: string) {
  const game = join(root, 'game')
  const library = join(root, 'library')
  const bundle = join(library, 'exports', assetId)
  const json = (value: unknown) => Buffer.from(JSON.stringify(value))
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Torch test"\n')
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), json({ schemaVersion: 1, libraryId, name: '시험 라이브러리' }))
  return {
    game, bundle,
    publish(exportVersion: number, height: number, anchorX = 8) {
      publishAixelBundle(bundle, libraryId, { assetId, exportVersion, kind: 'prop', name: 'Torch' }, {
        'asset.json': json({ version: 1, kind: 'prop', palette: { file: null, colors: ['#123456', '#ffffff'] } }),
        'prop.json': json({ footprint: [1, 1], tileSize: 16, anchor: [anchorX, height], collision: { x: 0, y: height - 8, width: 16, height: 8 } }),
        'prop.png': fixturePng(16, height, data => data.fill(255))
      })
    }
  }
}
