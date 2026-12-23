import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { saveHand } from '../../src/main/assets/hand'
import { readAssetLayout } from '../../src/main/assets/layout'
import { writeSettings } from '../../src/main/workbench'
import { placeHand, type MotionHand, type WeaponPose } from '../../src/shared/weapon'

it('updates only the requested motion hand, verifies canvas bounds, and reads it back as marked', () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-hand-'))
  try {
    writeSettings(game, { characterDir: 'assets/characters', palette: null })
    const dir = join(game, 'assets/characters/hero')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'asset.json')
    const motion = { frameWidth: 5, frameHeight: 8, frameCount: 2, durations: [80, 100], loop: false, custom: 'keep' }
    const manifest = { version: 1, kind: 'character', swapWeapon: true, motions: { attack: motion, idle: motion } }
    writeFileSync(file, JSON.stringify(manifest))
    const hand: MotionHand = { version: 1, source: 'rig', frames: [{ at: [4, 7], pose: 'swing_a', layer: 'back' }, null] }
    expect(saveHand(game, 'hero', 'attack', hand)).toEqual({ ok: true })
    const marked = { ...hand, source: 'marked' }
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      ...manifest, motions: { attack: { ...motion, hand: marked }, idle: motion }
    })
    expect(readAssetLayout(dir).motions.attack.hand).toEqual(marked)
    const bytes = readFileSync(file)
    expect(saveHand(game, 'hero', 'attack', { ...hand, frames: [{ at: [5, 7], pose: 'held', layer: 'front' }, null] }).ok).toBe(false)
    expect(saveHand(game, 'hero', 'attack', { ...hand, frames: [null] }).ok).toBe(false)
    expect(readFileSync(file)).toEqual(bytes)
    expect(saveHand(game, 'hero', 'attack', null)).toEqual({ ok: true })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(manifest)
  } finally {
    rmSync(game, { recursive: true, force: true })
  }
})

it('puts the first hand of a motion on every cut, and later ones on their own cut in the pose before', () => {
  const at = (x: number, pose: WeaponPose = 'held') => ({ at: [x, 1] as [number, number], pose, layer: 'front' as const })
  const first = placeHand([null, null, null], 1, [4, 1])
  expect(first).toEqual([at(4), at(4), at(4)])
  expect(placeHand([at(4, 'raised'), null, at(4)], 1, [6, 1])).toEqual([at(4, 'raised'), at(6, 'raised'), at(4)])
  expect(placeHand([null, at(2, 'swing_a')], 0, [3, 1])).toEqual([at(3), at(2, 'swing_a')])
})
