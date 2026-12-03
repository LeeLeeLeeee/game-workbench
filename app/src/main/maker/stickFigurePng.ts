// skeleton-ref.png: the reference picture magnified like the 01 frame on its output canvas (requests.ts magnification), in the
// shared colours (REF_COLORS on white): grey flesh, dark bones, a blue weapon, red joints.
import { PNG } from 'pngjs'
import { REF_COLORS, type ReferenceFigure, type RefTone } from '../../shared/maker/stickFigure'

const rgba = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255)
const COLORS = Object.fromEntries(Object.entries(REF_COLORS).map(([tone, hex]) => [tone, rgba(hex)])) as Record<RefTone, number[]>

const LETTERS: Record<string, string> = {
  A: '010101111101101', D: '110101101101110', E: '111100110100111', F: '111100110100100',
  H: '101101111101101', I: '111010010010111', N: '101111111111101', O: '111101101101111',
  R: '110101110101101', S: '111100111001111', T: '111010010010010', U: '101101101101111',
  V: '101101101101010', W: '101101111111101', '/': '001001010100100',
}

function drawDirectionMarker(png: PNG, marker: NonNullable<ReferenceFigure['marker']>, unit: number) {
  const color = COLORS.bone_near
  const draw = (x: number, y: number, size = unit) => {
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) png.data.set(color, ((y + dy) * png.width + x + dx) * 4)
    }
  }
  const start = Math.floor((png.width - (marker.text.length * 4 - 1) * unit) / 2)
  Array.from(marker.text).forEach((letter, i) => {
    const glyph = LETTERS[letter]
    if (glyph === undefined) return
    Array.from(glyph).forEach((bit, j) => {
      if (bit === '1') draw(start + (i * 4 + j % 3) * unit, (2 + Math.floor(j / 3)) * unit)
    })
  })
  const [dx, dy] = marker.arrow
  const length = Math.hypot(dx, dy)
  const x = dx / length
  const y = dy / length
  const cx = Math.floor(png.width / 2)
  const cy = 13 * unit
  for (let t = -4 * unit; t <= 4 * unit; t++) draw(cx + Math.round(t * x), cy + Math.round(t * y))
  for (let t = 0; t <= 3 * unit; t++) {
    for (const side of [-1, 1]) {
      const along = 4 * unit - t
      draw(cx + Math.round(along * x - t * y * side), cy + Math.round(along * y + t * x * side))
    }
  }
}

export function stickFigurePng(figure: ReferenceFigure, scale: number): Buffer {
  const width = figure.width * scale
  const unit = figure.marker === undefined ? 0 : Math.max(1, Math.min(Math.floor(width / (4 * figure.marker.text.length)), Math.ceil(scale / 2)))
  const outputWidth = figure.marker === undefined ? width : Math.max(width, 4 * figure.marker.text.length * unit)
  const top = 20 * unit
  const left = Math.floor((outputWidth - width) / 2)
  const png = new PNG({ width: outputWidth, height: figure.height * scale + top })
  png.data.fill(255)
  if (figure.marker !== undefined) drawDirectionMarker(png, figure.marker, unit)
  for (const p of figure.pixels) {
    const color = COLORS[p.tone]
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) png.data.set(color, ((top + p.y * scale + dy) * png.width + left + p.x * scale + dx) * 4)
    }
  }
  return PNG.sync.write(png)
}
