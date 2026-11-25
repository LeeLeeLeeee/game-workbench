import { describe, expect, it } from 'vitest'
import { diagnoseAlpha } from '../../src/renderer/assets/maker/progress/imageDiagnostics'

const pixels = (alphas: number[]) => new Uint8ClampedArray(alphas.flatMap((a) => [0, 0, 0, a]))

describe('display-only alpha diagnosis', () => {
  it('finds near-transparent and near-opaque pixels while allowing empty character backgrounds', () => {
    const data = pixels([0, 1, 2, 253, 254, 255])
    const original = data.slice()
    expect(diagnoseAlpha(data, 6, 1, 'binary')).toEqual({ semi: 4, empty: 0, positions: ['(1, 0)', '(2, 0)', '(3, 0)', '(4, 0)'], path: 'M1,0h4v1h-4z', limited: false })
    expect(data).toEqual(original)
  })

  it('marks holes for fully opaque materials and keeps coordinates across rows', () => {
    const result = diagnoseAlpha(pixels([255, 0, 254, 255]), 2, 2, 'opaque')
    expect(result).toMatchObject({ semi: 1, empty: 1, positions: ['(1, 0)', '(0, 1)'], path: 'M1,0h1v1h-1zM0,1h1v1h-1z' })
  })

  it('limits overlay size without truncating the error count', () => {
    const result = diagnoseAlpha(pixels(Array.from({ length: 10002 }, (_, i) => i % 2 ? 255 : 1)), 10002, 1, 'binary')
    expect(result.semi).toBe(5001)
    expect(result.limited).toBe(true)
    expect(result.path.split('M')).toHaveLength(5001)
    expect(result.positions).toHaveLength(8)
  })
})
