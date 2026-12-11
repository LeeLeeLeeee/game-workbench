import { describe, expect, it } from 'vitest'
import { paletteCaption } from '../../src/renderer/assets/player/PaletteCard'

describe('palette caption (1-8)', () => {
  it('names an aixel production palette that has no file instead of saying there is none', () => {
    expect(paletteCaption({ paletteName: null, paletteSource: 'production', paletteSwatches: ['#000000', '#ffffff'] })).toBe('제작 팔레트 2색')
    expect(paletteCaption({ paletteName: null, paletteSource: 'game', paletteSwatches: [] })).toBe('팔레트 없음')
    expect(paletteCaption({ paletteName: 'game.gpl', paletteSource: 'game', paletteSwatches: [] })).toBe('game.gpl')
  })
})
