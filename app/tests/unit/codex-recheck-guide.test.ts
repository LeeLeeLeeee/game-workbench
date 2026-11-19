import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import screens from '../../src/renderer/guide/screens/screens.json'

const folder = join(import.meta.dirname, '../../src/renderer/guide/screens')
describe('recheck guides: screenshot inventory and actual dimensions', () => {
  it('has exactly one PNG for every manifest entry, with no orphan PNG', () => {
    const files = readdirSync(folder).filter((name) => name.endsWith('.png')).map((name) => name.slice(0, -4)).sort()
    expect(files).toEqual(Object.keys(screens).sort())
  })
  for (const [name, screen] of Object.entries(screens)) {
    it(`${name}: metadata dimensions match the PNG IHDR`, () => {
      const png = readFileSync(join(folder, `${name}.png`))
      expect(png.subarray(1, 4).toString()).toBe('PNG')
      expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual({ width: screen.width, height: screen.height })
    })
  }
})
