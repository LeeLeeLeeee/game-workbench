import { expect, it, vi } from 'vitest'
import { thumbSheetScale } from '../../src/renderer/assets/play/EffectThumb'
import { drawEffect } from '../../src/renderer/gym/playDraw'
import type { EffectFile } from '../../src/shared/playAssets'

const effect: EffectFile = {
  version: 1, id: 'swipe', name: 'Swipe', description: '', style: 'sheet',
  sheet: { file: 'sheet.png', frameWidth: 14, frameHeight: 10, frameCount: 2, durations: [40, 130], loop: true, anchor: { x: 4, y: 8 } }
}

it('fits smooth thumbnails by their game size', () => expect(thumbSheetScale({ ...effect.sheet, frameWidth: 256, frameHeight: 256, display: 'smooth', resolution: 8 })).toBe(1))

it.each([
  { flip: false, x: 14, mirror: [] },
  { flip: true, x: 26, mirror: [[-1, 1]] }
])('keeps the old sheet draw calls with flip $flip', ({ flip, x, mirror }) => {
  const ctx = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: false }
  const sheet = {} as ImageBitmap
  drawEffect(ctx as unknown as CanvasRenderingContext2D, effect, 50, { x: 20.25, y: 13.5 },
    { seed: 0, scale: 1.5, flip, targetColors: [], sheet })
  expect(ctx.save).toHaveBeenCalledTimes(1)
  expect(ctx.translate).toHaveBeenCalledExactlyOnceWith(x, 2)
  expect(ctx.scale.mock.calls).toEqual(mirror)
  expect(ctx.drawImage).toHaveBeenCalledExactlyOnceWith(sheet, 14, 0, 14, 10, 0, 0, 21, 15)
  expect(ctx.imageSmoothingEnabled).toBe(false)
  expect(ctx.restore).toHaveBeenCalledTimes(1)
})
