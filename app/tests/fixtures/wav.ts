/** A 22,050 Hz mono WAV of a 441 Hz tone, which joins its own start after whole tenths of a second. */
export function wav(seconds: number): Buffer {
  const rate = 22050, count = Math.round(rate * seconds), data = Buffer.alloc(44 + count * 2)
  data.write('RIFF')
  data.writeUInt32LE(36 + count * 2, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(rate, 24)
  data.writeUInt32LE(rate * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(count * 2, 40)
  for (let at = 0; at < count; at++) data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 441 * at / rate) * 16000), 44 + at * 2)
  return data
}
