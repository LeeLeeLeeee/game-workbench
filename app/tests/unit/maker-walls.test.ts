import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { wallReferences } from '../../src/main/maker/wallReference'
import { DEFAULT_WALL, isWallSettings, wallSlots } from '../../src/shared/maker/wall'

import topColumns from './fixtures/maker/wall-top-columns.json'


it('draws each slot with the same cap, sides and solid chroma key gutter', () => {
  const settings = { ...DEFAULT_WALL, tileSize: 18, layout: 10 as const }
  const { width, height, boxes } = wallSlots(settings)
  const sheet = PNG.sync.read(Buffer.from(wallReferences(settings)[0].image.split(',')[1], 'base64'))
  const rgba = (x: number, y: number) => [...sheet.data.subarray((y * sheet.width + x) * 4, (y * sheet.width + x) * 4 + 4)]
  expect([sheet.width, sheet.height]).toEqual([width, height])
  expect(boxes).toHaveLength(10)
  for (const [x, y] of boxes) {
    expect(rgba(x + 9, y)).toEqual([160, 160, 160, 255])
    expect(rgba(x, y + 10)).toEqual([128, 128, 128, 255])
    expect(rgba(x + 17, y + 10)).toEqual([96, 96, 96, 255])
    expect(rgba(x - 1, y + 10)).toEqual([250, 0, 250, 255])
  }
  expect(isWallSettings({ ...settings, layout: 3 })).toBe(false)
})

it('matches the Python faces outline at every even tile size', () => {
  // First top pixel of each column from Python faces(size, 2 * size). The bottom tip mirrors the top.
  for (const [i, row] of topColumns.entries()) {
    const size = 8 + 2 * i
    const [, columns] = row
    if (!Array.isArray(columns)) throw new Error('wall top columns')
    expect(row[0]).toBe(size)
    expect(columns).toHaveLength(size)
    const settings = { ...DEFAULT_WALL, tileSize: size }
    const [[left, top]] = wallSlots(settings).boxes
    const sheet = PNG.sync.read(Buffer.from(wallReferences(settings)[0].image.split(',')[1], 'base64'))
    const height = size / 2 + settings.height * size
    const shades = []
    const expected = []
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const first = columns[x]
        const last = size / 2 - 1 - first
        expected.push(y < first || y >= height - first ? 250 : y <= last ? 160 : x < size / 2 ? 128 : 96)
        shades.push(sheet.data[((top + y) * sheet.width + left + x) * 4])
      }
    }
    expect(shades, `wall slot at ${size}px`).toEqual(expected)
  }
  expect(topColumns).toHaveLength(29)
})
