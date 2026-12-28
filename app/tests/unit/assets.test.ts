import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { analyzeNormal, analyzeSheet, decodePng, parseGpl, type Rgba } from '../../src/main/assets/checks'
import type { SheetLayout } from '../../src/shared/types'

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

const layout = (frameCount: number | null, patch: Partial<SheetLayout> = {}): SheetLayout => ({
  frameWidth: 4,
  frameHeight: 4,
  frameCount,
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
  it('finds the highest painted row across playable cuts only', () => {
    const image = sheet(3, 4, 4, set => set(3, 0, 0, [0, 0, 0, 1]))
    expect(analyzeSheet(image, layout(2), PALETTE, null).paintedTop).toBe(1)
    expect(analyzeSheet(image, layout(3), PALETTE, null).paintedTop).toBe(0)
  })

  it('passes a correct sheet', () => {
    const result = analyzeSheet(sheet(8, 4, 4), layout(8), PALETTE, null)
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
    expect(statusOf(analyzeSheet(sheet(1, 4, 5), layout(4), PALETTE, null), 'size')).toEqual({
      status: 'fail',
      detail: '프레임 4×4 · 시트 4×5'
    })
    const wide = analyzeSheet(sheet(1, 6, 4), layout(4), PALETTE, null)
    expect(statusOf(wide, 'size').status).toBe('fail')
  })

  it('fails frame count with actual / expected', () => {
    const result = analyzeSheet(sheet(5, 4, 4), layout(6), PALETTE, null)
    expect(statusOf(result, 'frameCount')).toEqual({ status: 'fail', detail: '5개 · 기대 6개' })
    expect(result.framesLabel).toBe('5 / 6')
    expect(result.expectedFrames).toBe(6)
  })

  it('reports no_baseline without frame size, expected count or palette', () => {
    const result = analyzeSheet(
      sheet(3, 4, 4),
      layout(null, { frameWidth: null, frameHeight: null }),
      null,
      null
    )
    expect(statusOf(result, 'size')).toEqual({ status: 'no_baseline', detail: '시트 12×4 · 프레임 정보 없음 · 원본 전체 표시' })
    // Missing metadata must preserve the whole image, including rectangular frames.
    expect(statusOf(result, 'frameCount')).toEqual({ status: 'no_baseline', detail: '1개' })
    expect(statusOf(result, 'palette').status).toBe('no_baseline')
    expect(result.framesLabel).toBe('1')
    expect(result.offSummary).toBeNull()
    expect(result.offPalette).toEqual([])
  })

  it('finds off-palette colors with pixel counts, frames and positions', () => {
    const image = sheet(8, 4, 4, (set) => {
      set(5, 1, 2, OFF_A)
      set(6, 3, 1, OFF_A)
      set(5, 0, 3, OFF_B)
    })
    const result = analyzeSheet(image, layout(8), PALETTE, null)
    expect(statusOf(result, 'palette')).toEqual({ status: 'fail', detail: '팔레트 밖 2색 · 3픽셀 (프레임 5, 6)' })
    expect(result.offSummary).toBe('팔레트 밖 2색 · 3픽셀')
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

  it('preserves a rectangular single frame without guessing square tiles', () => {
    const result = analyzeSheet(sheet(1, 96, 84), layout(null, { frameWidth: null, frameHeight: null }), PALETTE, null)
    expect([result.frameWidth, result.frameHeight, result.frameCount]).toEqual([96, 84, 1])
    expect(result.expectedFrames).toBeNull()
  })

  it('shows the whole image when the declared frame is wider, while failing the size check', () => {
    const result = analyzeSheet(sheet(1, 4, 4), layout(1, { frameWidth: 8 }), PALETTE, null)
    expect([result.frameWidth, result.frameCount]).toEqual([4, 1])
    expect(statusOf(result, 'size').status).toBe('fail')
  })

  it('leaves off-palette pixels right of the last whole frame out of the frames', () => {
    // 2 frames of 4 plus a 2-pixel leftover column (sheet 10 wide)
    const image = sheet(2, 5, 4, (set) => {
      set(2, 0, 1, OFF_A) // x 5: frame 2
      set(2, 4, 2, OFF_B) // x 9: leftover
    })
    const result = analyzeSheet(image, layout(8), PALETTE, null)
    expect(result.frameCount).toBe(2)
    expect(result.offPalette.map((c) => [c.hex, c.frames])).toEqual([['#8a95b3', [2]]])
    expect(result.offPixels).toEqual([{ frame: 2, x: 1, y: 1 }])
  })

  it('reports why a set palette is not used', () => {
    const result = analyzeSheet(sheet(1, 4, 4), layout(4), null, '기준 팔레트 p.gpl (파일을 찾을 수 없음)')
    expect(statusOf(result, 'palette')).toEqual({ status: 'no_baseline', detail: '기준 팔레트 p.gpl (파일을 찾을 수 없음)' })
  })

  it('ignores transparent pixels for colors and counts semi-transparent ones', () => {
    const image = sheet(4, 4, 4, (set) => {
      set(1, 0, 1, [0xff, 0, 0, 128])
      set(2, 0, 1, [0xff, 0, 0, 1])
    })
    const result = analyzeSheet(image, layout(4), PALETTE, null)
    expect(statusOf(result, 'transparency')).toEqual({ status: 'fail', detail: '반투명 픽셀 2개' })
    expect(statusOf(result, 'palette').status).toBe('pass')
    expect(result.colors.map((c) => c.hex)).toEqual(['#304050'])
  })
})

describe('analyzeNormal', () => {
  // Two 6×6 frames, each with an opaque 4×4 square at (1..4, 1..4).
  const [W, H, FRAMES] = [6, 6, 2]
  const inSquare = (x: number, y: number): boolean => x >= 1 && x <= 4 && y >= 1 && y <= 4
  const byte = (v: number): number => Math.round(((v + 1) / 2) * 255)

  function image(pixel: (frame: number, x: number, y: number) => Color): Rgba {
    const data = new Uint8Array(FRAMES * W * H * 4)
    for (let f = 0; f < FRAMES; f++) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(pixel(f + 1, x, y), (y * FRAMES * W + f * W + x) * 4)
    }
    return { width: FRAMES * W, height: H, data }
  }

  const color = image((_f, x, y) => (inSquare(x, y) ? BODY : CLEAR))
  /** A dome: normals lean away from the square's centre (3, 3); +y up, so rows above the centre get +y. */
  const dome = (_f: number, x: number, y: number): Color => {
    if (!inSquare(x, y)) return CLEAR
    return [byte((x + 0.5 - 3) / 2.2), byte(-(y + 0.5 - 3) / 2.2), 255, 255]
  }

  it('passes a dome map with the same silhouette: size, silhouette, green up, rim outward', () => {
    const { check, issuePixels } = analyzeNormal(color, image(dome), W)
    expect(check).toMatchObject({ id: 'normal', label: '노멀맵', status: 'pass', detail: '크기·실루엣 같음 · 초록 위 · 가장자리 바깥 100%' })
    expect(check.badge).toEqual({ text: '통과', tier: 'done' })
    expect(issuePixels).toEqual([])
  })

  it('fails a green-down (DirectX) map, which passes size, silhouette and direction', () => {
    const greenDown = image((f, x, y) => {
      const [r, g, b, a] = dome(f, x, y)
      return [r, 255 - g, b, a]
    })
    const { check } = analyzeNormal(color, greenDown, W)
    expect(check.status).toBe('fail')
    expect(check.detail.startsWith('초록이 아래 (프레임 1, 2). DirectX식 노멀맵')).toBe(true)
  })

  it('says 다시 확인 (warn, not fail) for a flat-edged map', () => {
    const flat = image((_f, x, y) => (inSquare(x, y) ? [128, 128, 255, 255] : CLEAR))
    const { check } = analyzeNormal(color, flat, W)
    expect(check).toMatchObject({ status: 'warn', detail: '가장자리 바깥 0% (프레임 1, 2)' })
    expect(check.badge).toEqual({ text: '다시 확인', tier: 'review' })
  })

  it('fails a silhouette mismatch and outlines the pixel', () => {
    const holed = image((f, x, y) => (f === 2 && x === 2 && y === 2 ? CLEAR : dome(f, x, y)))
    const { check, issuePixels } = analyzeNormal(color, holed, W)
    expect(check).toMatchObject({ status: 'fail', detail: '실루엣 다름 1픽셀 (프레임 2)' })
    expect(issuePixels).toEqual([{ frame: 2, x: 2, y: 2 }])
  })

  it('fails invalid directions (x² + y² > 1.02)', () => {
    const bent = image((f, x, y) => (f === 1 && x === 2 && y === 3 ? [255, 0, 255, 255] : dome(f, x, y)))
    const { check, issuePixels } = analyzeNormal(color, bent, W)
    expect(check).toMatchObject({ status: 'fail', detail: '방향 이상 1픽셀 (프레임 1)' })
    expect(issuePixels).toEqual([{ frame: 1, x: 2, y: 3 }])
  })

  it('fails a different sheet size without further checks', () => {
    const half: Rgba = { width: W, height: H, data: new Uint8Array(W * H * 4) }
    expect(analyzeNormal(color, half, W).check).toMatchObject({ status: 'fail', detail: '크기 다름 · 그림 12×6, 노멀맵 6×6' })
  })

  it('passes the Sprite Lab knight walk with its normal-lab map (spec: 바깥 99%)', () => {
    const dir = join(__dirname, 'fixtures', 'light-gate')
    const read = (name: string): Rgba => decodePng(readFileSync(join(dir, name)))
    expect(analyzeNormal(read('walk.png'), read('walk_n.png'), 80).check.detail).toBe('크기·실루엣 같음 · 초록 위 · 가장자리 바깥 99%')
  })
})
