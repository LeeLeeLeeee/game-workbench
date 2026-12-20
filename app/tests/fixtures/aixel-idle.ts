import { join } from 'node:path'
import { publishAixelBundle } from './aixel-publish'
import { fixturePng } from './png'

export function publishIdleCharacter(library: string, libraryId: string, standing: boolean): string {
  const assetId = standing ? '7c87dc55-0691-4494-baf0-aa1f98109d71' : '1ff52945-0550-49a6-9bff-ea7625210ae6'
  const bundle = join(library, 'exports', assetId)
  const frame = { frameWidth: 16, frameHeight: 16, frameCount: 1 }
  const motions = { 기준그림: frame, ...(standing ? { '서 있기': frame } : {}) }
  publishAixelBundle(bundle, libraryId, {
    assetId, kind: 'character', name: standing ? '서 있는 기사' : '기준만 있는 기사',
    motions: Object.fromEntries(Object.keys(motions).map((name, i) => [name, { motionId: `1000000${i}-1111-4111-8111-111111111111`, cutIds: [`cut-${i}`] }]))
  }, {
    'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'character', motions })),
    '기준그림.png': fixturePng(16, 16, data => data.fill(255)),
    ...(standing ? { '서 있기.png': fixturePng(16, 16, data => data.fill(Buffer.from([0, 255, 0, 255]))) } : {})
  })
  return bundle
}
