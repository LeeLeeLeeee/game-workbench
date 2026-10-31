import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { analyzeSheet, decodePng, parseGpl, type Rgba } from '../../src/main/assets/checks'
import type { GameSettings } from '../../src/shared/types'

type Color = [number, number, number, number]

const BODY: Color = [0x30, 0x40, 0x50, 255]
const OFF_A: Color = [0x8a, 0x95, 0xb3, 255]
const OFF_B: Color = [0xd2, 0x4a, 0x4c, 255]
const CLEAR: Color = [0, 0, 0, 0]

/** In-memory sheet of `frames` frames (w×h each), filled with BODY on a transparent row 0; encoded and decoded through pngjs. */
function sheet(frames: number, w: number, h: number, paint: (set: (frame: number, x: number, y: number, c: Color) => void) => void = () => {}): Rgba {
  const png = new PNG({ width: frames * w, height: h })
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < frames * w; x++) {
      const c = y === 0 ? CLEAR : BODY
      png.data.set(c, (y * frames * w + x) * 4)
    }
  }
  paint((frame, x, y, c) => png.data.set(c, (y * frames * w + (frame - 1) * w + x) * 4))
  return decodePng(PNG.sync.write(png))
}

const settings = (patch: Partial<GameSettings> = {}): GameSettings => ({
  characterDir: 'assets/characters',
  frameWidth: 4,
  frameHeight: 4,
  frameCounts: { idle: 4, walk: 8, attack: 6 },
  palette: 'palettes/p.gpl',
  defaultFps: 12,
  ...patch
})

const PALETTE = ['#304050']

function statusOf(result: ReturnType<typeof analyzeSheet>, id: string): { status: string; detail: string } {
  const found = result.checks.find((c) => c.id === id)
  if (!found) throw new Error(`no check ${id}`)
  return { status: found.status, detail: found.detail }
}

describe('parseGpl', () => {
  it('reads GIMP palette colors, skipping header, Name, Columns and comments', () => {
    const text = [
      'GIMP Palette',
      'Name: pixel-knights-24',
      'Columns: 8',
      '# comment 1 2 3',
      '  0   0   0\tBlack',
      '255 255 255 White',
      '138 149 179',
      '255 255 255 duplicate',
      ''
    ].join('\r\n')
    expect(parseGpl(text)).toEqual(['#000000', '#ffffff', '#8a95b3'])
  })
})

describe('analyzeSheet', () => {
  it('passes a correct sheet', () => {
    const result = analyzeSheet(sheet(8, 4, 4), 'walk', settings(), PALETTE, null)
    expect(result.checks.map((c) => [c.id, c.label, c.status])).toEqual([
      ['size', '크기', 'pass'],
      ['frameCount', '프레임 수', 'pass'],
      ['palette', '팔레트', 'pass'],
      ['transparency', '투명 배경', 'pass']
    ])
    expect(statusOf(result, 'size').detail).toBe('프레임 4×4 · 시트 32×4')
    expect(statusOf(result, 'frameCount').detail).toBe('8개 · 기대 8개')
    expect(statusOf(result, 'transparency').detail).toBe('반투명 픽셀 0개')
    expect(result.framesLabel).toBe('8 / 8')
    expect(result.frameCount).toBe(8)
    expect(result.checks[0].badge).toEqual({ text: '통과', tier: 'done' })
  })

  it('fails size when the height or the width step is wrong', () => {
    expect(statusOf(analyzeSheet(sheet(1, 4, 5), 'idle', settings(), PALETTE, null), 'size')).toEqual({
      status: 'fail',
      detail: '프레임 4×4 · 시트 4×5'
    })
    const wide = analyzeSheet(sheet(1, 6, 4), 'idle', settings(), PALETTE, null)
    expect(statusOf(wide, 'size').status).toBe('fail')
  })

  it('fails frame count with actual / expected', () => {
    const result = analyzeSheet(sheet(5, 4, 4), 'attack', settings(), PALETTE, null)
    expect(statusOf(result, 'frameCount')).toEqual({ status: 'fail', detail: '5개 · 기대 6개' })
    expect(result.framesLabel).toBe('5 / 6')
    expect(result.expectedFrames).toBe(6)
  })

  it('reports no_baseline without frame size, expected count or palette', () => {
    const result = analyzeSheet(
      sheet(3, 4, 4),
      'jump',
      settings({ frameWidth: null, frameHeight: null, frameCounts: {} }),
      null,
      null
    )
    expect(statusOf(result, 'size')).toEqual({ status: 'no_baseline', detail: '시트 12×4' })
    // frameWidth unset → width / height
    expect(statusOf(result, 'frameCount')).toEqual({ status: 'no_baseline', detail: '3개' })
    expect(statusOf(result, 'palette').status).toBe('no_baseline')
    expect(result.framesLabel).toBe('3')
    expect(result.offSummary).toBeNull()
    expect(result.offPalette).toEqual([])
  })

  it('finds off-palette colors with pixel counts, frames and positions', () => {
    const image = sheet(8, 4, 4, (set) => {
      set(5, 1, 2, OFF_A)
      set(6, 3, 1, OFF_A)
      set(5, 0, 3, OFF_B)
    })
    const result = analyzeSheet(image, 'walk', settings(), PALETTE, null)
    expect(statusOf(result, 'palette')).toEqual({ status: 'fail', detail: '기준 밖 2색 · 3픽셀 (프레임 5, 6)' })
    expect(result.offSummary).toBe('기준 밖 2색 · 3픽셀')
    expect(result.offPalette).toEqual([
      {
        hex: '#8a95b3',
        pixels: 2,
        frames: [5, 6],
        detail: '2픽셀 · 프레임 5, 6',
        positions: [
          { frame: 6, x: 3, y: 1 },
          { frame: 5, x: 1, y: 2 }
        ]
      },
      { hex: '#d24a4c', pixels: 1, frames: [5], detail: '1픽셀 · 프레임 5', positions: [{ frame: 5, x: 0, y: 3 }] }
    ])
    expect(result.offPixels).toHaveLength(3)
    expect(result.colors[0]).toEqual({ hex: '#304050', count: 8 * 4 * 3 - 3 })
    expect(result.colors.map((c) => c.hex)).toEqual(['#304050', '#8a95b3', '#d24a4c'])
  })

  it('reads expected frames from own frameCounts keys only', () => {
    const result = analyzeSheet(sheet(3, 4, 4), 'constructor', settings(), PALETTE, null)
    expect(result.expectedFrames).toBeNull()
    expect(statusOf(result, 'frameCount')).toEqual({ status: 'no_baseline', detail: '3개' })
  })

  it('leaves off-palette pixels right of the last whole frame out of the frames', () => {
    // 2 frames of 4 plus a 2-pixel leftover column (sheet 10 wide)
    const image = sheet(2, 5, 4, (set) => {
      set(2, 0, 1, OFF_A) // x 5: frame 2
      set(2, 4, 2, OFF_B) // x 9: leftover
    })
    const result = analyzeSheet(image, 'walk', settings(), PALETTE, null)
    expect(result.frameCount).toBe(2)
    expect(result.offPalette.map((c) => [c.hex, c.frames])).toEqual([['#8a95b3', [2]]])
    expect(result.offPixels).toEqual([{ frame: 2, x: 1, y: 1 }])
  })

  it('reports why a set palette is not used', () => {
    const result = analyzeSheet(sheet(1, 4, 4), 'idle', settings(), null, '기준 팔레트 p.gpl (파일을 찾을 수 없음)')
    expect(statusOf(result, 'palette')).toEqual({ status: 'no_baseline', detail: '기준 팔레트 p.gpl (파일을 찾을 수 없음)' })
  })

  it('ignores transparent pixels for colors and counts semi-transparent ones', () => {
    const image = sheet(4, 4, 4, (set) => {
      set(1, 0, 1, [0xff, 0, 0, 128])
      set(2, 0, 1, [0xff, 0, 0, 1])
    })
    const result = analyzeSheet(image, 'idle', settings(), PALETTE, null)
    expect(statusOf(result, 'transparency')).toEqual({ status: 'fail', detail: '반투명 픽셀 2개' })
    expect(statusOf(result, 'palette').status).toBe('pass')
    expect(result.colors.map((c) => c.hex)).toEqual(['#304050'])
  })
})
