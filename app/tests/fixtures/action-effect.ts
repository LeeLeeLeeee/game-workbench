import { bakeEffect } from '../../src/main/assets/effectBake'
import { newEffectLayer } from '../../src/shared/playAssets'
import { projectFiles } from './project-files'

export function fixtureEffect(game: string): void {
  const { png, write } = projectFiles(game)
  png('assets/effects/burst/layers/star.png', 32, 16)
  const layer = newEffectLayer('star', { style: 'sheet', sheet: { file: 'layers/star.png', frameWidth: 16, frameHeight: 16,
    frameCount: 2, durations: [400, 400], loop: false, anchor: { x: 8, y: 8 } } })
  write('assets/effects/burst/effect.json', JSON.stringify({ version: 2, id: 'burst', name: '별', layers: [{ ...layer, lasts: 'once' }] }))
  if (!bakeEffect(game, { effectId: 'burst', seed: 1, sampleMs: 20 }).ok) throw new Error('Cannot bake test effect')
}
