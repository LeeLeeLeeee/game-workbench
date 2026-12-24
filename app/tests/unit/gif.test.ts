import { createHash } from 'node:crypto'
import { expect, test } from 'vitest'
import { encodeGif, type GifFrame } from '../../src/shared/gif'

function rgba(colors: number[]): Uint8Array {
  return Uint8Array.from(colors.flatMap(color =>
    color < 0 ? [41, 33, 11, 0] : [(color >> 16) & 255, (color >> 8) & 255, color & 255, 255]))
}

const small: GifFrame[] = [
  { rgba: rgba([0x123456, -1, 0xfedcba, 0]), ms: 33 },
  { rgba: rgba([-1, 0x123456, 0xfedcba, 0]), ms: 33 },
  { rgba: rgba([0x000102, 0xa0b0c0, -1, 0]), ms: 34 }
]
const local: GifFrame[] = [
  { rgba: rgba(Array.from({ length: 256 }, (_, i) => i)), ms: 50 },
  { rgba: rgba(Array.from({ length: 256 }, (_, i) => (i ? 0x123400 + i : -1))), ms: 50 }
]
const reset: GifFrame[] = [{
  rgba: rgba(Array.from({ length: 129 * 128 }, (_, i) => (Math.imul(i ^ (i >>> 4), 0x8f11bb7) >>> 13) & 255)), ms: 20
}]

test.each([
  { width: 2, height: 2, frames: small, scale: 1 as const, delays: [3, 4, 3], sha256: '1d6e77f97f83ec3025cdcd70858978f8c547098695a6f4f9d6aef9db4f7c90d7' },
  { width: 2, height: 2, frames: small, scale: 2 as const, delays: [3, 4, 3], sha256: 'c3d768f14340556462525bdc5174a4abe6c87efb05f4cbe1dba4d3227c207cda' },
  { width: 2, height: 2, frames: small, scale: 4 as const, delays: [3, 4, 3], sha256: '4790ce2b5c2d788faac097dfcd96f2480fdd55b14ff55e20a6f95cc6428a0f80' },
  { width: 16, height: 16, frames: local, scale: 1 as const, delays: [5, 5], sha256: 'ff75a93f4f3c35f3b446b883f3960597a9677b74f2c115952e44e74ebeebb96f' },
  { width: 129, height: 128, frames: reset, scale: 1 as const, delays: [2], sha256: '72a5bb802be3e1a46f0a059f08e9ebe460c793bafd9877e422994d94962e72b2' }
])('GIF 공유 자료 $width × $height ($scale배)', ({ width, height, frames, scale, delays, sha256 }) => {
  const result = encodeGif({ width, height }, frames, scale)
  expect(result.ok).toBe(true)
  if (!result.ok) return
  expect(result.delays).toEqual(delays)
  expect(createHash('sha256').update(result.bytes).digest('hex')).toBe(sha256)
})

test('문제 컷의 번호를 돌려주고 색과 진하기와 시간을 그대로 둔다', () => {
  const size = { width: 257, height: 1 }
  const valid = { rgba: rgba(Array(257).fill(0x123456)), ms: 20 }
  const tooMany = rgba(Array.from({ length: 257 }, (_, i) => (i ? i : -1)))
  const translucent = valid.rgba.slice()
  translucent[3] = 254
  expect(encodeGif(size, [valid, { ...valid, rgba: tooMany }], 1)).toEqual({ ok: false, reason: 'colors', frame: 1, colors: 257 })
  expect(encodeGif(size, [valid, { ...valid, rgba: translucent }], 1)).toEqual({ ok: false, reason: 'alpha', frame: 1 })
  expect(encodeGif(size, [valid, { ...valid, ms: 19 }], 1)).toEqual({ ok: false, reason: 'duration', frame: 1 })
})
