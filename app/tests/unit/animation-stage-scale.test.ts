import { expect, it } from 'vitest'
import { stageScale } from '../../src/renderer/assets/AnimationPanel'
import type { SpriteSheet } from '../../src/shared/types'

const sheet = (w: number, h: number): SpriteSheet => ({ image: '', sheetWidth: w * 4, sheetHeight: h, frameWidth: w, frameHeight: h, frameCount: 4 })

it('fills the review stage: a 72×64 character at 4× in an 806×655 stage, not 2× as with a fixed 200px box (G-064)', () => {
  // 806 − 28 (gap) − 100 (실제 크기 + gap) = 678 across two 72px pictures → 4.7; (655 − 24) / 64 → 9.8.
  expect(stageScale([806, 655], sheet(72, 64), sheet(72, 64))).toBe(4)
})

it('keeps whole numbers, is bounded by the height, and shrinks below 1× only when even 1× does not fit', () => {
  expect(stageScale([2000, 200], sheet(16, 16), sheet(16, 16))).toBe(11)
  expect(stageScale([4000, 4000], sheet(16, 16), sheet(16, 16))).toBe(12)
  expect(stageScale([300, 300], sheet(400, 400), sheet(400, 400))).toBeCloseTo((300 - 28) / 800)
})

it('fits the weapon margins around the output and the actual-size view', () => {
  expect(stageScale([806, 655], sheet(72, 64), sheet(72, 64), 32)).toBe(2)
  expect(stageScale([2000, 200], sheet(72, 64), sheet(72, 64), 32)).toBe(1)
})
