import { expect, it } from 'vitest'
import { peakMatch, suggestPeak } from '../../src/shared/skillStage'
import { effectForCast } from '../../src/renderer/skills/stage/skillPicture'
import { effectLife, readSkillEffect, type EffectFile } from '../../src/shared/playAssets'

it('leaves an ambiguous peak for the user', () => {
  expect(suggestPeak([0, 0])).toBeNull()
  expect(suggestPeak([100, 90])).toBeNull()
  expect(suggestPeak([1, 3, 4, 10, 8, 1])).toBe(3)
})

it('matches on the real clock including hitstop and starts as early as possible', () => {
  const cuts = [0, 50, 100, 150, 200, 250, 300, 420]
  expect(peakMatch(cuts, 300, 300, 100)).toEqual({ delta: 100, frame: 4, delayMs: 0 })
  expect(peakMatch(cuts, 200, 300, 100)).toEqual({ delta: 0, frame: null, delayMs: 0 })
  expect(peakMatch(cuts, 420, 300, 0).delta).toBe(120)
  expect(peakMatch(cuts, 300, 300, 320)).toEqual({ delta: 320, frame: 0, delayMs: 0 })
  expect(peakMatch(cuts, 300, 300, 110)).toEqual({ delta: 110, frame: 3, delayMs: 40 })
  expect(peakMatch(cuts, 300, 410, 40)).toEqual({ delta: -70, frame: 6, delayMs: 70 })
  expect(peakMatch([undefined, 300], 300, 300, 100).frame).toBeNull()
})

it('persists a manual layer and cut only when present', () => {
  const ref = { effect: 'star', at: 'frame', frame: 4, when: 'always', attach: 'weapon', offsetX: 0, offsetY: 0, scale: 1, flip: false }
  const problems: string[] = []
  for (const item of [ref, { ...ref, delayMs: 35, peak: { layer: 'aixel', frame: 3 } }]) expect(readSkillEffect(item, 0, problems)).toStrictEqual(item)
  expect(problems).toEqual([])
})

it('finishes a hit loop at 2100ms after ready at 1665ms without changing the source', () => {
  const fx: EffectFile = { version: 1, id: 'wind', name: 'wind', description: '', style: 'sheet',
    sheet: { file: 'sheet.png', frameWidth: 32, frameHeight: 32, frameCount: 6, loop: true, durations: Array(6).fill(100), anchor: { x: 16, y: 28 } } }
  const picture = effectForCast(fx)
  expect(300 + effectLife(picture, 1665 - 300)).toBe(2100)
  expect(300 + effectLife(picture, 1500 - 300)).toBe(1500)
  expect(fx).toMatchObject({ version: 1, sheet: { loop: true } })
  expect(effectLife(effectForCast({ ...fx, sheet: { ...fx.sheet, loop: false } }), 1365)).toBe(600)
})
