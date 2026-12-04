export function polygonMask(points: readonly { x: number; y: number }[], width: number, height: number): Uint8Array {
  const selected = new Uint8Array(width * height)
  // Intersect scanlines at pixel centers. Including the lower endpoint only avoids toggling twice at a vertex.
  const hits = new Map<number, number[]>()
  let previous = points[points.length - 1]
  for (const next of points) {
    const top = Math.min(previous.y, next.y), bottom = Math.max(previous.y, next.y)
    for (let y = top; y < bottom; y++) {
      const x = previous.x + (y + 0.5 - previous.y) * (next.x - previous.x) / (next.y - previous.y)
      const row = hits.get(y) ?? []
      row.push(x)
      hits.set(y, row)
    }
    previous = next
  }
  for (const [y, row] of hits) {
    row.sort((a, b) => a - b)
    for (let i = 0; i + 1 < row.length; i += 2) {
      selected.fill(1, y * width + Math.ceil(row[i] - 0.5), y * width + Math.ceil(row[i + 1] - 0.5))
    }
  }
  return selected
}
