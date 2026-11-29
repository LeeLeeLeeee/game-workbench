// A 1×1, 32-bit Aseprite file with one empty frame.
export function emptyAseprite() {
  const headerSize = 128
  const frameSize = 16
  const bytes = Buffer.alloc(headerSize + frameSize)
  bytes.writeUInt32LE(bytes.length, 0)
  bytes.writeUInt16LE(0xa5e0, 4)
  bytes.writeUInt16LE(1, 6)
  bytes.writeUInt16LE(1, 8)
  bytes.writeUInt16LE(1, 10)
  bytes.writeUInt16LE(32, 12)
  bytes.writeUInt32LE(frameSize, headerSize)
  bytes.writeUInt16LE(0xf1fa, headerSize + 4)
  return bytes
}
