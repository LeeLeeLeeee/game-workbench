// skeleton-ref.png: the reference picture magnified like the 01 frame on its output canvas (requests.ts magnification), in the
// shared colours (REF_COLORS on white): grey flesh, dark bones, a blue weapon, red joints.
import { PNG } from 'pngjs'
import { REF_COLORS, type ReferenceFigure, type RefTone } from '../../shared/maker/stickFigure'

const rgba = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255)
const COLORS = Object.fromEntries(Object.entries(REF_COLORS).map(([tone, hex]) => [tone, rgba(hex)])) as Record<RefTone, number[]>

export function stickFigurePng(figure: ReferenceFigure, scale: number): Buffer {
  const png = new PNG({ width: figure.width * scale, height: figure.height * scale })
  png.data.fill(255)
  for (const p of figure.pixels) {
    const color = COLORS[p.tone]
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) png.data.set(color, ((p.y * scale + dy) * png.width + p.x * scale + dx) * 4)
    }
  }
  return PNG.sync.write(png)
}
