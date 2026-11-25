export type AlphaRule = 'binary' | 'opaque'

/** Display-only diagnosis. It never repairs the source or replaces the production checks. */
export function diagnoseAlpha(data: Uint8ClampedArray, width: number, height: number, rule: AlphaRule) {
  let semi = 0
  let empty = 0
  let runs = 0
  const path: string[] = []
  const positions: string[] = []
  for (let y = 0; y < height; y++) {
    let start = -1
    for (let x = 0; x <= width; x++) {
      const alpha = x < width ? data[(y * width + x) * 4 + 3] : 255
      const bad = x < width && (rule === 'opaque' ? alpha !== 255 : alpha > 0 && alpha < 255)
      if (bad) {
        if (alpha === 0) empty++
        else semi++
        if (positions.length < 8) positions.push(`(${x}, ${y})`)
        if (start < 0) start = x
        continue
      }
      if (start < 0) continue
      if (runs++ < 5000) path.push(`M${start},${y}h${x - start}v1h${start - x}z`)
      start = -1
    }
  }
  return { semi, empty, positions, path: path.join(''), limited: runs > 5000 }
}
