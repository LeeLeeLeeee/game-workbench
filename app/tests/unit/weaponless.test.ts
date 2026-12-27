import { PNG } from 'pngjs'
import { expect, it, vi } from 'vitest'
import { parseMotionLayout } from '../../src/main/assets/layout'
import { decodeSheet, drawEquipped } from '../../src/renderer/assets/sprite'

const png = PNG.sync.write(new PNG({ width: 2, height: 1 })).toString('base64')
const extra = { sheetSha256: 'a'.repeat(64), body: png, hand: png }

it('accepts both matching sheets together or ignores both', () => {
  const read = (weaponless: Partial<typeof extra>, frameCount = 2) =>
    parseMotionLayout('idle', { frameWidth: 1, frameHeight: 1, frameCount, weaponless }).weaponless
  expect(read(extra)).toEqual(extra)
  expect(read(extra, 1)).toBeUndefined()
  expect(read({ ...extra, hand: png.slice(0, 40) })).toBeUndefined()
  expect(read({ ...extra, sheetSha256: '' })).toBeUndefined()
})

it('keeps the replacement body between grips and restores the original without equipment', async () => {
  const original = { id: 1 }, body = { id: 2 }, hand = { id: 3 }
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValueOnce(original).mockResolvedValueOnce(body).mockResolvedValueOnce(hand))
  try {
    const bitmap = await decodeSheet('data:image/png;base64,' + png, extra)
    const draw = (on: boolean, layer?: 'front' | 'back') => {
      const order: (CanvasImageSource | string)[] = []
      drawEquipped(bitmap, on, layer, image => order.push(image), () => order.push('item'))
      return order
    }
    expect(draw(false)[0]).toBe(original)
    expect(draw(true)).toEqual([body])
    expect(draw(true, 'front')).toEqual([body, 'item', hand])
    expect(draw(true, 'back')).toEqual(['item', body])
  } finally {
    vi.unstubAllGlobals()
  }
})
