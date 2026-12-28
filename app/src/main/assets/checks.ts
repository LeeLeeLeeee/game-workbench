import { PNG } from 'pngjs'
import { SHOWN_COLORS, checkBadge, normalCheck, type NormalFacts } from '../../shared/assetsStatus'
import type { AutoCheck, CheckId, CheckStatus, ColorUse, MotionView, OffPaletteColor, PixelPos, SheetLayout } from '../../shared/types'

// Pure asset checks (spec §3): size, frame count, palette, transparency, colors used, normal map
// (docs/asset-light-preview.md). No file I/O.

/** 8-bit RGBA pixels, row-major (pngjs output). */
export interface Rgba {
  width: number
  height: number
  data: Uint8Array
}

export interface SheetAnalysis extends Pick<MotionView, 'colorStats' | 'checkColors' | 'gamePaletteDifference'> {
  /** This motion's frame width (or the whole PNG when unknown) × sheet height. */
  frameWidth: number
  frameHeight: number
  /** Frames to play (at least 1). */
  frameCount: number
  expectedFrames: number | null
  hasVisibleFrames: boolean
  paintedTop?: number
  /** `8 / 8`, `5 / 6`, or `8`. */
  framesLabel: string
  checks: AutoCheck[]
  colors: ColorUse[]
  offPalette: OffPaletteColor[]
  offPixels: PixelPos[]
  offSummary: string | null
}

const LABELS: Record<CheckId, string> = {
  size: '크기',
  frameCount: '프레임 수',
  palette: '팔레트',
  transparency: '투명 배경',
  normal: '노멀맵'
}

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

/**
 * A wall set's shade strip is half-transparent by contract and takes no palette check; its size is the
 * one `wall.json` sets (`size` null: the set could not be read for it).
 */
export function shadeChecks(checks: AutoCheck[], image: { width: number; height: number }, size: { width: number; height: number }): AutoCheck[] {
  const want = `${size.width}×${size.height}`
  const sizeOk = image.width === size.width && image.height === size.height
  return checks.flatMap((row) => row.id === 'palette' ? []
    : row.id === 'size' ? [check('size', sizeOk ? 'pass' : 'fail', `${image.width}×${image.height} · 그늘 규격 ${want}`)]
    : row.id === 'transparency' ? [check('transparency', 'pass', `그늘 · 반투명 허용 · ${row.detail}`)]
    : [row])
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
  layout: SheetLayout,
  palette: string[] | null,
  paletteIssue: string | null,
  layoutIssue: string | null = null,
  collectPositions = true,
  options: { limit?: boolean; inspection?: boolean; gamePalette?: string[] | null } = {}
): SheetAnalysis {
  const { width, height, data } = image
  const frameWidth = layout.frameWidth === null || layout.frameWidth > width ? width : layout.frameWidth
  const actualFrames = Math.floor(width / frameWidth)
  const expectedFrames = layout.frameCount
  // Columns right of the last whole frame belong to no frame the player can show.
  const framedWidth = Math.max(1, actualFrames) * frameWidth

  const rgb = (hex: string): number => parseInt(hex.slice(1), 16)
  const hex = (color: number): string => '#' + color.toString(16).padStart(6, '0')
  const counts = new Map<number, number>()
  const paletteSet = palette ? new Set(palette.map(rgb)) : null
  // A single complete frame needs only its frequency table. No sets or coordinate arrays per colour.
  const simple = !collectPositions && frameWidth === width
  const off = new Map<number, OffColorAcc>()
  const frames = new Set<number>()
  let pixels = 0
  let semiTransparent = 0
  let paintedTop: number | undefined
  const playableWidth = Math.min(expectedFrames ?? actualFrames, actualFrames) * frameWidth
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const alpha = data[i + 3]
      if (paintedTop === undefined && alpha > 0 && x < playableWidth) paintedTop = y
      if (alpha > 0 && alpha < 255) semiTransparent++
      if (alpha !== 255) continue
      const color = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
      pixels++
      counts.set(color, (counts.get(color) ?? 0) + 1)
      if (simple || !paletteSet || paletteSet.has(color) || x >= framedWidth) continue
      const frame = Math.floor(x / frameWidth) + 1
      frames.add(frame)
      const acc = off.get(color) ?? { pixels: 0, frames: new Set<number>(), positions: [] }
      acc.pixels++
      acc.frames.add(frame)
      if (collectPositions) acc.positions.push({ frame, x: x % frameWidth, y })
      off.set(color, acc)
    }
  }

  const byCount = ([a, n]: [number, number], [b, m]: [number, number]): number => m - n || a - b
  const sorted = [...counts].sort(byCount)
  const limit = options.limit ? SHOWN_COLORS : sorted.length
  const colors = sorted.slice(0, limit).map(([color, count]) => ({ hex: hex(color), count }))
  const outside = simple
    ? paletteSet ? sorted.filter(([color]) => !paletteSet.has(color)) : []
    : Array.from(off, ([color, acc]): [number, number] => [color, acc.pixels]).sort(byCount)
  if (simple && outside.length) frames.add(1)
  const offPalette = outside.slice(0, limit).map(([color, pixels]) => {
    const acc = off.get(color)
    const frames = acc ? [...acc.frames].sort((a, b) => a - b) : [1]
    return { hex: hex(color), pixels, frames, detail: `${pixels}픽셀 · ${frameList(frames)}`, positions: acc?.positions ?? [] }
  })
  const offPixels = offPalette.flatMap((c) => c.positions)
  const offFrames = [...frames].sort((a, b) => a - b)
  const sum = (entries: [number, number][]): number => entries.reduce((total, [, n]) => total + n, 0)
  const offCount = sum(outside)
  const offSummary = outside.length ? `팔레트 밖 ${outside.length}색 · ${offCount}픽셀` : null
  const game = options.gamePalette ? new Set(options.gamePalette.map(rgb)) : null
  const different = game ? sorted.filter(([color]) => !game.has(color)) : null
  const pack = (entries: [number, number][]): string => entries.map(([color]) => hex(color)).join('')
  const truncated = sorted.length > limit

  return {
    frameWidth,
    frameHeight: height,
    frameCount: Math.max(1, actualFrames),
    expectedFrames,
    hasVisibleFrames: paintedTop !== undefined,
    paintedTop,
    framesLabel: expectedFrames === null ? `${actualFrames}` : `${actualFrames} / ${expectedFrames}`,
    checks: [
      sizeCheck(width, height, layout, layoutIssue),
      frameCountCheck(actualFrames, expectedFrames),
      paletteCheck(paletteSet !== null, paletteIssue, offSummary, offFrames),
      check('transparency', semiTransparent > 0 ? 'fail' : 'pass', `반투명 픽셀 ${semiTransparent}개`)
    ],
    ...(truncated && { colorStats: { colors: sorted.length, pixels, offColors: outside.length, offPixels: offCount, offFrames } }),
    ...(truncated && options.inspection && { checkColors: { off: pack(outside), game: different ? pack(different) : undefined } }),
    gamePaletteDifference: different ? { colors: different.length, pixels: sum(different) } : undefined,
    colors,
    offPalette,
    offPixels,
    offSummary
  }
}

function sizeCheck(width: number, height: number, layout: SheetLayout, issue: string | null): AutoCheck {
  const sheet = `시트 ${width}×${height}`
  if (issue !== null) return check('size', 'fail', issue)
  const { frameWidth, frameHeight } = layout
  if (frameWidth === null || frameHeight === null) return check('size', 'no_baseline', `${sheet} · 프레임 정보 없음 · 원본 전체 표시`)
  const ok = height === frameHeight && width % frameWidth === 0
  return check('size', ok ? 'pass' : 'fail', `프레임 ${frameWidth}×${frameHeight} · ${sheet}`)
}

function frameCountCheck(actual: number, expected: number | null): AutoCheck {
  if (expected === null) return check('frameCount', 'no_baseline', `${actual}개`)
  return check('frameCount', actual === expected ? 'pass' : 'fail', `${actual}개 · 기대 ${expected}개`)
}

function paletteCheck(hasPalette: boolean, issue: string | null, offSummary: string | null, offFrames: number[]): AutoCheck {
  if (!hasPalette) return check('palette', 'no_baseline', issue ?? '기준 팔레트 없음')
  if (offSummary === null) return check('palette', 'pass', '팔레트 밖 색 없음')
  return check('palette', 'fail', `${offSummary} (${frameList(offFrames)})`)
}

/** Transparent 4-neighbours → outward direction (+y up), as normal_lab.py rim_stats. */
const NEIGHBOURS = [
  { dx: 0, dy: -1, ox: 0, oy: 1 },
  { dx: 0, dy: 1, ox: 0, oy: -1 },
  { dx: -1, dy: 0, ox: -1, oy: 0 },
  { dx: 1, dy: 0, ox: 1, oy: 0 }
] as const

/** x, y (green up, B unused; normalized when longer than 1, as Godot does) and the raw x² + y². */
function normalXY(data: Uint8Array, i: number): [number, number, number] {
  const x = (data[i] / 255) * 2 - 1
  const y = (data[i + 1] / 255) * 2 - 1
  const length2 = x * x + y * y
  if (length2 <= 1) return [x, y, length2]
  const length = Math.sqrt(length2)
  return [x / length, y / length, length2]
}

/** Sum of the outward directions of transparent 4-neighbours; outside the frame counts as transparent. */
function outwardAt(inFrameOpaque: (x: number, y: number) => boolean, x: number, y: number): [number, number] {
  let [ox, oy] = [0, 0]
  for (const n of NEIGHBOURS) {
    if (inFrameOpaque(x + n.dx, y + n.dy)) continue
    ox += n.ox
    oy += n.oy
  }
  return [ox, oy]
}

function noProblems(): NormalFacts {
  return {
    sizes: null,
    silhouette: { pixels: 0, frames: [] },
    direction: { pixels: 0, frames: [] },
    greenDownFrames: [],
    rimOutward: 1,
    rimInward: 0,
    rimFrames: []
  }
}

/** The 노멀맵 row for an `_n.png` that cannot be read or decoded. */
export function unreadableNormal(): { check: AutoCheck; issuePixels: PixelPos[] } {
  return { check: check('normal', 'fail', '파일을 읽을 수 없음'), issuePixels: [] }
}

/**
 * The 노멀맵 row for a motion sheet and its `_n.png` (docs/asset-light-preview.md "자동 검사: 노멀맵 줄").
 * Normals as Godot reads them: x = R, y = G (green up), B unused; an xy longer than 1 is normalized.
 * Rim pixels are opaque pixels (color alpha 255) with a transparent 4-neighbour inside their frame.
 * issuePixels: silhouette mismatches, invalid directions and inward-facing rim pixels.
 */
export function analyzeNormal(color: Rgba, normal: Rgba, frameWidth: number): { check: AutoCheck; issuePixels: PixelPos[] } {
  const { width, height } = color
  if (normal.width !== width || normal.height !== height) {
    const { status, detail } = normalCheck({ ...noProblems(), sizes: { color: [width, height], normal: [normal.width, normal.height] } })
    return { check: check('normal', status, detail), issuePixels: [] }
  }
  const opaque = (data: Uint8Array, x: number, y: number): boolean => data[(y * width + x) * 4 + 3] === 255
  const facts = noProblems()
  const issuePixels: PixelPos[] = []
  const frames = Math.max(1, Math.floor(width / frameWidth))
  for (let f = 0; f < frames; f++) {
    const x0 = f * frameWidth
    const x1 = Math.min(x0 + frameWidth, width)
    const inFrameOpaque = (x: number, y: number): boolean => x >= x0 && x < x1 && y >= 0 && y < height && opaque(color.data, x, y)
    let [silhouette, direction, rim, outward, inward, top, topY] = [0, 0, 0, 0, 0, 0, 0]
    for (let y = 0; y < height; y++) {
      for (let x = x0; x < x1; x++) {
        const pos = { frame: f + 1, x: x - x0, y }
        const colorOpaque = opaque(color.data, x, y)
        const normalOpaque = opaque(normal.data, x, y)
        if (colorOpaque !== normalOpaque) {
          silhouette++
          issuePixels.push(pos)
        }
        if (!colorOpaque) continue
        const [nx, ny, length2] = normalXY(normal.data, (y * width + x) * 4)
        const invalid = normalOpaque && length2 > 1.02
        if (invalid) direction++
        const [ox, oy] = outwardAt(inFrameOpaque, x, y)
        const length = Math.hypot(ox, oy)
        const dot = length > 0 ? (nx * ox + ny * oy) / length : 0
        const facesIn = length > 0 && dot < -0.25
        if ((invalid || facesIn) && normalOpaque) issuePixels.push(pos)
        if (length === 0) continue
        rim++
        if (dot > 0.25) outward++
        if (facesIn) inward++
        if (oy <= 0) continue
        top++
        topY += ny
      }
    }
    if (silhouette > 0) facts.silhouette.frames.push(f + 1)
    if (direction > 0) facts.direction.frames.push(f + 1)
    facts.silhouette.pixels += silhouette
    facts.direction.pixels += direction
    if (top > 0 && topY / top <= 0) facts.greenDownFrames.push(f + 1)
    if (rim === 0) continue
    facts.rimOutward = Math.min(facts.rimOutward, outward / rim)
    facts.rimInward = Math.max(facts.rimInward, inward / rim)
    if (outward / rim < 0.9 || inward / rim > 0.05) facts.rimFrames.push(f + 1)
  }
  const { status, detail } = normalCheck(facts)
  return { check: check('normal', status, detail), issuePixels }
}
