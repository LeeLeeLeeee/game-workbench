// T7 re-review P3-3: one 바탕 재질 빼기 reads each prop's files once, however often the map places it.
import { afterEach, expect, it, vi } from 'vitest'
import { previewWithoutBackground, readPropMetadata, readProps } from '../../src/renderer/assets/maker/mapBackdrop'

afterEach(() => { vi.unstubAllGlobals() })

it('reads each valid footprint without reading pictures or requiring an anchor', async () => {
  const makerJson = vi.fn(async (_game: string, name: string, _file: string, source?: string) => {
    if (name === 'lamp') {
      if (source === 'registered-prop') return { footprint: [1, 1] }
      throw new Error('missing maker prop.json')
    }
    return { footprint: name === 'cart' ? [2, 1] : [1.5, 0] }
  })
  const makerImage = vi.fn()
  vi.stubGlobal('window', { wb: { makerJson, makerImage } })
  const props = await readPropMetadata('g', ['cart', 'bad', 'lamp', 'cart'], ['cart', 'bad', 'lamp'])
  expect([...props]).toEqual([['cart', { footprint: [2, 1], anchor: null }], ['lamp', { footprint: [1, 1], anchor: null }]])
  expect(makerJson.mock.calls).toEqual([
    ['g', 'cart', 'prop.json'], ['g', 'bad', 'prop.json'],
    ['g', 'lamp', 'prop.json'], ['g', 'lamp', 'prop.json', 'registered-prop']
  ])
  expect(makerImage).not.toHaveBeenCalled()
})

it('reads the registered prop files for an unselected placement', async () => {
  const png = 'data:image/png;base64,AAAA'
  const makerJson = vi.fn(async () => ({ footprint: [2, 1], anchor: [1, 2] }))
  const makerImage = vi.fn(async () => png)
  vi.stubGlobal('window', { wb: { makerJson, makerImage } })
  const props = await readProps('g', ['cart', 'cart'], [])
  expect([...props]).toEqual([['cart', { footprint: [2, 1], anchor: [1, 2], url: png }]])
  expect(makerJson.mock.calls).toEqual([['g', 'cart', 'prop.json', 'registered-prop']])
  expect(makerImage.mock.calls).toEqual([['g', 'cart', 'cart.png', 'registered-prop']])
})

it('reads a prop placed many times once', async () => {
  const png = 'data:image/png;base64,AAAA'
  const reads: string[] = []
  vi.stubGlobal('window', { wb: {
    makerJson: async (_game: string, name: string, file: string) => {
      reads.push(`${name}/${file}`)
      return file === 'tileset.json' ? { layout: 47, tileWidth: 2, tileHeight: 2, columns: 8 } : { footprint: [1, 1], anchor: [1, 2] }
    },
    makerImage: async (_game: string, name: string, file: string) => { reads.push(`${name}/${file}`); return png }
  } })
  // Pictures decode to blank 2×2 bitmaps; the canvas hands back what was drawn as blank pixels.
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 2 }))
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} })
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, toDataURL: () => png, getContext: () => ({
    drawImage: () => undefined, putImageData: () => undefined,
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) }) }) })
  const settings = { size: [4, 1] as [number, number], tileSize: 2, view: 'side' as const, tilesets: ['ground'], props: ['cart'], description: '' }
  await previewWithoutBackground('g', settings, png, [0, 0], [{ name: 'cart', x: 0, y: 0 }, { name: 'cart', x: 1, y: 0 }, { name: 'cart', x: 2, y: 0 }])
  expect(reads.filter((read) => read.startsWith('cart/'))).toEqual(['cart/prop.json', 'cart/cart.png'])
})
