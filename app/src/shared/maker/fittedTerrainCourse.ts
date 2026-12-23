// Keep the stagger on long rows and use wide stones in the gaps left at their ends.
export function fittedSurfaceWidth(x: number, rowOffset: number, open: (x: number, width: number) => boolean): number {
  let left = x, right = x
  while (x - left < 4 && open(left - 1, 1)) left--
  while (right - left < 4 && open(right + 1, 1)) right++
  const span = right - left + 1
  if (open(x, 1) && span === 3) return x === left ? 3 : 0
  if (open(x, 1) && span === 4) return (x - left) % 2 === 0 ? 2 : 0
  const preferred = (col: number) => {
    const phase = ((col + rowOffset) % 5 + 5) % 5
    const width = phase === 0 ? 2 : phase === 2 ? 3 : 0
    return width && open(col, width) ? width : 0
  }
  const gap = (col: number) => open(col, 1) && ![0, 1, 2].some(offset => preferred(col - offset) > offset)
  const width = preferred(x)
  if (width) return width
  if (!gap(x)) return 0
  let start = x
  while (gap(start - 1)) start--
  let end = x
  while (gap(end + 1)) end++
  const length = end - start + 1
  if (length === 4) return (x - start) % 2 === 0 ? 2 : 0
  return x === start ? length : 0
}

export function fittedSurfaceVariant(x: number, width: number, rowOffset: number, open: (x: number, width: number) => boolean): number {
  let start = x
  while (width > 1 && fittedSurfaceWidth(start - width, rowOffset, open) === width) start -= width
  return Math.floor((start + rowOffset) / 5) + (x - start) / width
}
