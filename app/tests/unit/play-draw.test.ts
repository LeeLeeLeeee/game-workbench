import { expect, it, vi } from 'vitest'
import { thumbSheetScale } from '../../src/renderer/assets/play/EffectThumb'
import { drawEffect, effectImageSources, effectSheetKey } from '../../src/renderer/gym/playDraw'
import { newEffectLayer, TEMPLATES, type EffectFile } from '../../src/shared/playAssets'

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

it('samples a smooth sheet at its game size', () => {
  const game = { clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: false }
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(readonly width: number, readonly height: number) {}
    getContext() { return game }
  })
  try {
    const ctx = { save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), canvas: { width: 128, height: 128 },
      getTransform: () => ({ a: 2, d: 2, e: 0, f: 0 }) }
    const smooth = { ...effect, sheet: { ...effect.sheet, frameWidth: 72, frameHeight: 64, display: 'smooth', resolution: 2.5 } } as const
    const sheet = {} as ImageBitmap
    drawEffect(ctx as unknown as CanvasRenderingContext2D, smooth, 0, { x: 4, y: 8 },
      { seed: 0, scale: 1, flip: false, targetColors: [], sheet })
    expect(game.drawImage).toHaveBeenCalledExactlyOnceWith(sheet, 0, 0, 72, 64, 0, 0, expect.closeTo(28.8), expect.closeTo(25.6))
    expect(game.imageSmoothingEnabled).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('draws each layer from its own sheet and completes the last cycle past the cast', () => {
  const rune = {} as ImageBitmap
  const flash = {} as ImageBitmap
  const sheets = new Map([[effectSheetKey('pillar', 'layers/rune.png'), rune], [effectSheetKey('pillar', 'layers/flash.png'), flash]])
  const long = { ...newEffectLayer('rune', { style: 'sheet', sheet: { ...effect.sheet, file: 'layers/rune.png',
    durations: [200, 280], anchor: { x: -8, y: 20 } } }), lasts: { ms: 3000 }, blend: 'add' as const, order: -1 }
  const short = { ...newEffectLayer('flash', { style: 'sheet', sheet: { ...effect.sheet, file: 'layers/flash.png' } }), lasts: 'once' as const }
  const ring = { ...newEffectLayer('ring', TEMPLATES.ring), blend: 'add' as const }
  const layered: EffectFile = { ...effect, version: 2, id: 'pillar', layers: [short, long, ring] }
  const modes: string[] = []
  const translate = vi.fn()
  const drawImage = vi.fn((bitmap: ImageBitmap, x: number) => [bitmap, x, ctx.globalCompositeOperation])
  const fillRect = vi.fn(() => ctx.globalCompositeOperation)
  const ctx = {
    translate, drawImage, fillRect, globalCompositeOperation: 'source-over',
    save: () => modes.push(ctx.globalCompositeOperation), restore: () => { ctx.globalCompositeOperation = modes.pop()! }
  }
  const paint = (age: number) => drawEffect(ctx as unknown as CanvasRenderingContext2D, layered, age, { x: 20, y: 30 },
    { seed: 1, scale: 1, flip: false, targetColors: [], sheets, untilEnd: 85, castEnd: 85 })
  expect(effectImageSources({ id: 'pillar', sheetImage: 'legacy', layerImages: { 'layers/rune.png': 'rune' } }))
    .toEqual([['e:pillar', 'legacy'], ['e:pillar:layers/rune.png', 'rune']])
  paint(50)
  expect(drawImage.mock.results.map(result => result.value)).toEqual([[rune, 0, 'lighter'], [flash, 14, 'source-over']])
  expect(translate.mock.calls).toEqual([[28, 10], [16, 22]])
  expect(fillRect).toHaveBeenCalled()
  expect(fillRect.mock.results.every(result => result.value === 'lighter')).toBe(true)
  expect(ctx.globalCompositeOperation).toBe('source-over')
  drawImage.mockClear()
  paint(3359)
  paint(3360)
  expect(drawImage.mock.results.map(result => result.value)).toEqual([[rune, 14, 'lighter']])
})
