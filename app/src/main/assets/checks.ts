import { PNG } from 'pngjs'
import { checkBadge } from '../../shared/status'
import type { AutoCheck, CheckId, CheckStatus, ColorUse, GameSettings, OffPaletteColor, PixelPos } from '../../shared/types'

// Pure asset checks (spec §3): size, frame count, palette, transparency, colors used. No file I/O.

/** 8-bit RGBA pixels, row-major (pngjs output). */
export interface Rgba {
  width: number
  height: number
  data: Uint8Array
}

export interface SheetAnalysis {
  /** Frame size used to slice the sheet: frameWidth (else sheet height) × sheet height. */
  frameWidth: number
  frameHeight: number
  /** Frames to play (at least 1). */
  frameCount: number
  expectedFrames: number | null
  /** `8 / 8`, `5 / 6`, or `8`. */
  framesLabel: string
  checks: AutoCheck[]
  colors: ColorUse[]
  offPalette: OffPaletteColor[]
  offPixels: PixelPos[]
  offSummary: string | null
}

const LABELS: Record<CheckId, string> = { size: '크기', frameCount: '프레임 수', palette: '팔레트', transparency: '투명 배경' }

export function decodePng(bytes: Buffer): Rgba {
  const png = PNG.sync.read(bytes)
  return { width: png.width, height: png.height, data: png.data }
}

/** GIMP palette: `GIMP Palette` header, optional `Name:` / `Columns:` / `#` lines, then `R G B name`. Lowercase `#rrggbb`, file order, no duplicates. */
export function parseGpl(text: string): string[] {
  const colors: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s|$)/.exec(line)
    if (!match) continue
    const hex = toHex(Number(match[1]), Number(match[2]), Number(match[3]))
    if (!colors.includes(hex)) colors.push(hex)
  }
  return colors
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

function check(id: CheckId, status: CheckStatus, detail: string): AutoCheck {
  return { id, label: LABELS[id], status, badge: checkBadge(status), detail }
}

function frameList(frames: number[]): string {
  return `프레임 ${frames.join(', ')}`
}

interface OffColorAcc {
  pixels: number
  frames: Set<number>
  positions: PixelPos[]
}

/**
 * Runs the four checks on one motion sheet (frames laid out horizontally).
 * `palette` is the list of baseline colors, or null when there is none (→ no_baseline); `paletteIssue` is then
 * the check detail when a palette is set but cannot be used (e.g. `기준 팔레트 x.gpl (파일을 찾을 수 없음)`).
 */
export function analyzeSheet(
  image: Rgba,
  motion: string,
  settings: GameSettings,
  palette: string[] | null,
  paletteIssue: string | null
): SheetAnalysis {
  const { width, height, data } = image
  const frameWidth = settings.frameWidth ?? height
  const actualFrames = Math.floor(width / frameWidth)
  // Own keys only: a motion named `constructor` must not read Object.prototype.
  const expectedFrames = Object.hasOwn(settings.frameCounts, motion) ? settings.frameCounts[motion] : null
  // Columns right of the last whole frame belong to no frame the player can show.
  const framedWidth = Math.max(1, actualFrames) * frameWidth

  const counts = new Map<string, number>()
  const off = new Map<string, OffColorAcc>()
  const paletteSet = palette ? new Set(palette) : null
  let semiTransparent = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const alpha = data[i + 3]
      if (alpha > 0 && alpha < 255) semiTransparent++
      if (alpha !== 255) continue
      const hex = toHex(data[i], data[i + 1], data[i + 2])
      counts.set(hex, (counts.get(hex) ?? 0) + 1)
      if (!paletteSet || paletteSet.has(hex) || x >= framedWidth) continue
      const frame = Math.floor(x / frameWidth) + 1
      const acc = off.get(hex) ?? { pixels: 0, frames: new Set<number>(), positions: [] }
      acc.pixels++
      acc.frames.add(frame)
      acc.positions.push({ frame, x: x % frameWidth, y })
      off.set(hex, acc)
    }
  }

  const colors: ColorUse[] = [...counts]
    .map(([hex, count]) => ({ hex, count }))
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex))

  const offPalette: OffPaletteColor[] = [...off]
    .map(([hex, acc]) => {
      const frames = [...acc.frames].sort((a, b) => a - b)
      return { hex, pixels: acc.pixels, frames, detail: `${acc.pixels}픽셀 · ${frameList(frames)}`, positions: acc.positions }
    })
    .sort((a, b) => b.pixels - a.pixels || a.hex.localeCompare(b.hex))
  const offPixels = offPalette.flatMap((c) => c.positions)
  const offFrames = [...new Set(offPalette.flatMap((c) => c.frames))].sort((a, b) => a - b)
  const offSummary = offPalette.length > 0 ? `기준 밖 ${offPalette.length}색 · ${offPixels.length}픽셀` : null

  return {
    frameWidth,
    frameHeight: height,
    frameCount: Math.max(1, actualFrames),
    expectedFrames,
    framesLabel: expectedFrames === null ? `${actualFrames}` : `${actualFrames} / ${expectedFrames}`,
    checks: [
      sizeCheck(width, height, settings),
      frameCountCheck(actualFrames, expectedFrames),
      paletteCheck(paletteSet !== null, paletteIssue, offSummary, offFrames),
      check('transparency', semiTransparent > 0 ? 'fail' : 'pass', `반투명 픽셀 ${semiTransparent}개`)
    ],
    colors,
    offPalette,
    offPixels,
    offSummary
  }
}

function sizeCheck(width: number, height: number, settings: GameSettings): AutoCheck {
  const sheet = `시트 ${width}×${height}`
  const { frameWidth, frameHeight } = settings
  if (frameWidth === null || frameHeight === null) return check('size', 'no_baseline', sheet)
  const ok = height === frameHeight && width % frameWidth === 0
  return check('size', ok ? 'pass' : 'fail', `프레임 ${frameWidth}×${frameHeight} · ${sheet}`)
}

function frameCountCheck(actual: number, expected: number | null): AutoCheck {
  if (expected === null) return check('frameCount', 'no_baseline', `${actual}개`)
  return check('frameCount', actual === expected ? 'pass' : 'fail', `${actual}개 · 기대 ${expected}개`)
}

function paletteCheck(hasPalette: boolean, issue: string | null, offSummary: string | null, offFrames: number[]): AutoCheck {
  if (!hasPalette) return check('palette', 'no_baseline', issue ?? '기준 팔레트 없음')
  if (offSummary === null) return check('palette', 'pass', '기준 밖 색 없음')
  return check('palette', 'fail', `${offSummary} (${frameList(offFrames)})`)
}
