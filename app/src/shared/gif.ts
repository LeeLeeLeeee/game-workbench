export interface GifFrame {
  rgba: Uint8Array | Uint8ClampedArray
  ms: number
}

// Failure frames are zero-based. Delays are in hundredths of a second.
export type GifResult =
  | { ok: true; bytes: Uint8Array; delays: number[] }
  | { ok: false; reason: 'colors'; frame: number; colors: number }
  | { ok: false; reason: 'alpha'; frame: number }
  | { ok: false; reason: 'duration'; frame: number }

const TRANSPARENT = -1

function colorKey(rgba: GifFrame['rgba'], offset: number): number {
  return rgba[offset + 3] ? (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2] : TRANSPARENT
}

function colorTable(colors: ReadonlySet<number>): Map<number, number> {
  const table = new Map<number, number>()
  if (colors.has(TRANSPARENT)) table.set(TRANSPARENT, 0)
  for (const color of colors) if (color !== TRANSPARENT) table.set(color, table.size)
  return table
}

function tableBits(size: number): number {
  return Math.max(1, Math.ceil(Math.log2(size)))
}

function writeTable(out: number[], table: ReadonlyMap<number, number>, bits: number): void {
  for (const color of table.keys()) {
    const rgb = color === TRANSPARENT ? 0 : color
    out.push(rgb >> 16, (rgb >> 8) & 255, rgb & 255)
  }
  for (let i = table.size; i < 1 << bits; i++) out.push(0, 0, 0)
}

function lzw(indices: Uint8Array, minBits: number): number[] {
  const clear = 1 << minBits
  const end = clear + 1
  const words = new Map<number, number>()
  const packed: number[] = []
  let next = end + 1
  let width = minBits + 1
  let buffer = 0
  let bits = 0

  function write(code: number) {
    buffer |= code << bits
    bits += width
    while (bits >= 8) {
      packed.push(buffer & 255)
      buffer >>>= 8
      bits -= 8
    }
  }

  function writeWord(code: number) {
    write(code)
    // The decoder adds the previous word on reading this code.
    if (next === 1 << width && width < 12) width++
  }

  write(clear)
  let word = indices[0]
  for (let i = 1; i < indices.length; i++) {
    const index = indices[i]
    const key = (word << 8) | index
    const found = words.get(key)
    if (found !== undefined) {
      word = found
      continue
    }
    writeWord(word)
    if (next < 4096) {
      words.set(key, next++)
    } else {
      write(clear)
      words.clear()
      width = minBits + 1
      next = end + 1
    }
    word = index
  }
  writeWord(word)
  write(end)
  if (bits) packed.push(buffer)
  return packed
}

function scaledIndices(
  rgba: GifFrame['rgba'], width: number, height: number, scale: 1 | 2 | 4, table: ReadonlyMap<number, number>
): Uint8Array {
  const stride = width * scale
  const output = new Uint8Array(stride * height * scale)
  for (let y = 0; y < height; y++) {
    const row = y * scale * stride
    for (let x = 0; x < width; x++) {
      const index = table.get(colorKey(rgba, (y * width + x) * 4))!
      output.fill(index, row + x * scale, row + (x + 1) * scale)
    }
    for (let repeat = 1; repeat < scale; repeat++) output.copyWithin(row + repeat * stride, row, row + stride)
  }
  return output
}

export function encodeGif(size: { width: number; height: number }, frames: GifFrame[], scale: 1 | 2 | 4): GifResult {
  const { width, height } = size
  if (![1, 2, 4].includes(scale) || ![width, height].every(value => Number.isInteger(value) && value > 0 && value * scale <= 65535)) {
    throw new RangeError('GIF canvas size or scale is out of range')
  }
  if (!frames.length) throw new RangeError('GIF requires at least one frame')

  const cutColors: Set<number>[] = []
  const allColors = new Set<number>()
  const delays: number[] = []
  let elapsedMs = 0
  let previousEnd = 0
  for (const [frame, { rgba, ms }] of frames.entries()) {
    if (rgba.length !== width * height * 4) throw new RangeError('GIF frame size differs from the canvas')
    if (!Number.isFinite(ms)) throw new RangeError('GIF frame duration is not finite')
    if (ms < 20) return { ok: false, reason: 'duration', frame }
    const colors = new Set<number>()
    for (let offset = 0; offset < rgba.length; offset += 4) {
      const alpha = rgba[offset + 3]
      if (alpha !== 0 && alpha !== 255) return { ok: false, reason: 'alpha', frame }
      colors.add(colorKey(rgba, offset))
    }
    if (colors.size > 256) return { ok: false, reason: 'colors', frame, colors: colors.size }
    cutColors.push(colors)
    // Stop growing the global palette once a local table per cut is required.
    if (allColors.size <= 256) for (const color of colors) allColors.add(color)
    elapsedMs += ms
    const end = Math.round(elapsedMs / 10)
    const delay = end - previousEnd
    if (delay > 65535) throw new RangeError('GIF frame delay exceeds 65535 hundredths of a second')
    delays.push(delay)
    previousEnd = end
  }

  const transparent = cutColors.some(colors => colors.has(TRANSPARENT))
  const global = allColors.size <= 256 ? colorTable(allColors) : null
  const globalBits = global ? tableBits(global.size) : 0
  const out = Array.from('GIF89a', char => char.charCodeAt(0))
  const word = (value: number) => out.push(value & 255, value >> 8)
  word(width * scale)
  word(height * scale)
  out.push(global ? 0xf0 | (globalBits - 1) : 0x70, 0, 0)
  if (global) writeTable(out, global, globalBits)
  out.push(0x21, 0xff, 11, ...Array.from('NETSCAPE2.0', char => char.charCodeAt(0)), 3, 1, 0, 0, 0)

  for (const [frame, { rgba }] of frames.entries()) {
    const colors = cutColors[frame]
    if (!global && transparent && colors.size < 256) colors.add(TRANSPARENT)
    const table = global ?? colorTable(colors)
    const bits = tableBits(table.size)
    out.push(0x21, 0xf9, 4, (transparent ? 2 << 2 : 0) | Number(table.has(TRANSPARENT)))
    word(delays[frame])
    out.push(0, 0)
    out.push(0x2c, 0, 0, 0, 0)
    word(width * scale)
    word(height * scale)
    out.push(global ? 0 : 0x80 | (bits - 1))
    if (!global) writeTable(out, table, bits)
    const minBits = Math.max(2, bits)
    out.push(minBits)
    const compressed = lzw(scaledIndices(rgba, width, height, scale, table), minBits)
    for (let offset = 0; offset < compressed.length; offset += 255) {
      const block = compressed.slice(offset, offset + 255)
      out.push(block.length, ...block)
    }
    out.push(0)
  }
  out.push(0x3b)
  return { ok: true, bytes: Uint8Array.from(out), delays }
}
