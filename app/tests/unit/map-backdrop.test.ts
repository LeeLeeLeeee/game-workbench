import { expect, it } from 'vitest'
import { backdropProblem, changedProps, clearBackground, lowerTileSource, propPlace, tilePlaces, type Rgba } from '../../src/renderer/assets/maker/mapBackdrop'
import { tilesetMasks } from '../../src/shared/maker/tileset'

const BLACK = [11, 10, 12, 255], EMBER = [240, 113, 42, 255], ROCK = [110, 100, 92, 255]
function image(width: number, height: number, pick: (x: number, y: number) => number[]): Rgba {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pick(x, y), (y * width + x) * 4)
  return { data, width, height }
}

it('drops the pixels equal to the background tile at the same place in each cell, keeping a black dot on a rock tile (G-112)', () => {
  // A 2×2-px background tile: black with one ember dot at (1, 0).
  const lower = image(2, 2, (x, y) => x === 1 && y === 0 ? EMBER : BLACK)
  // Two cells side by side: the left one is background; the right one is rock with a black dot at the cell's (1, 0),
  // where the background tile is ember, so it is not the background showing through and stays.
  const preview = image(4, 2, (x, y) => x < 2 ? (x === 1 && y === 0 ? EMBER : BLACK) : (x === 3 && y === 0 ? BLACK : ROCK))
  const cleared = clearBackground(preview, [{ tile: lower, places: [[0, 0], [2, 0]] }])
  const alpha = (x: number, y: number) => preview.data[(y * 4 + x) * 4 + 3]
  expect(cleared).toBe(4)
  expect([alpha(0, 0), alpha(1, 0), alpha(0, 1), alpha(1, 1)]).toEqual([0, 0, 0, 0])
  // The rock cell keeps its rock and the black dot where the background tile is ember.
  expect([alpha(2, 0), alpha(3, 0), alpha(2, 1), alpha(3, 1)]).toEqual([255, 255, 255, 255])
})

it('reads the pure lower tile where map.py does: lower.png for 47 tiles, the mask-0 tile of tiles.png for 16', () => {
  expect(lowerTileSource({ layout: 47, tileWidth: 32, tileHeight: 32, columns: 8 })).toEqual({ layout: 47, file: 'lower.png', rect: [0, 0, 32, 32] })
  const index = tilesetMasks(16).indexOf(0)
  expect(lowerTileSource({ layout: 16, tileWidth: 32, tileHeight: 32, columns: 8 })).toEqual({ layout: 16, file: 'tiles.png', rect: [(index % 8) * 32, Math.floor(index / 8) * 32, 32, 32] })
  expect(lowerTileSource({ layout: 12 })).toBeNull()
  expect(lowerTileSource(null)).toBeNull()
})

it('compares where map.py drew the tiles: 47 on the cells, 16 on the layer shifted half a tile', () => {
  const side = { size: [2, 1] as [number, number], tileSize: 32, view: 'side' as const, tilesets: [], props: [], description: '' }
  expect(tilePlaces(side, 47)).toEqual([[0, 0], [32, 0]])
  expect(tilePlaces(side, 16)).toEqual([[-16, -16], [16, -16], [48, -16], [-16, 16], [16, 16], [48, 16]])
})

it('keeps a prop pixel that has the background colour: props go back on after the terrain is cleared (T7 review P2-5)', () => {
  const lower = image(2, 1, () => BLACK)
  // The cart's black wheel sits where the background tile is black too.
  const preview = image(2, 1, () => BLACK)
  const cart = image(1, 1, () => BLACK)
  const cleared = clearBackground(preview, [{ tile: lower, places: [[0, 0]] }], [{ image: cart, at: [1, 0] }])
  expect([preview.data[3], preview.data[7]]).toEqual([0, 255])
  expect(cleared).toBe(1)
})

it('places a prop as map.py does: its anchor on the bottom centre of its footprint', () => {
  const side = { size: [30, 8] as [number, number], tileSize: 32, view: 'side' as const, tilesets: [], props: [], description: '' }
  expect(propPlace(side, { x: 24, y: 6 }, { footprint: [2, 1], anchor: [32, 64] })).toEqual([768, 160])
  const quarter = { ...side, size: [4, 4] as [number, number], view: 'quarter' as const }
  // left (1 − 2 + 4 − 1) × 32 / 2 = 32, width 32, bottom (1 + 2 + 1 + 1) × 16 / 2 = 40 → (48 − 16, 40 − 30)
  expect(propPlace(quarter, { x: 1, y: 2 }, { footprint: [1, 1], anchor: [16, 30] })).toEqual([32, 10])
})

// T7 re-review P2-4, P2-5: where 바탕 재질 빼기 cannot show the game's picture, it is off and says why.
it('turns 바탕 재질 빼기 off for a map with two tilesets, or whose prop pictures changed after it was made', () => {
  const one = { size: [4, 4] as [number, number], tileSize: 32, view: 'side' as const, tilesets: ['ground'], props: ['cart'], description: '' }
  expect(backdropProblem(one, [])).toBeNull()
  expect(backdropProblem({ ...one, tilesets: ['ground', 'water'] }, [])).toBeTruthy()
  expect(backdropProblem(one, ['cart'])).toBeTruthy()
})

it('finds the props whose picture is not the one the map was made from', () => {
  const status = { steps: { '05-map': { inputs: { '../cart/cart.png': 'aaa', '../tree/tree.png': 'bbb' } } } }
  expect(changedProps(status, new Map([['cart', 'aaa'], ['tree', 'ccc']]))).toEqual(['tree'])
  // No record of the pictures: they cannot be shown to be the same.
  expect(changedProps({ steps: {} }, new Map([['cart', 'aaa']]))).toEqual(['cart'])
  expect(changedProps(null, new Map())).toEqual([])
  // A registered (aixel) prop is recorded at its registered folder.
  const registered = { steps: { '05-map': { inputs: { '../../../assets/characters/aixel_rock/aixel_rock.png': 'ddd' } } } }
  expect(changedProps(registered, new Map([['aixel_rock', 'ddd']]))).toEqual([])
  expect(changedProps(registered, new Map([['aixel_rock', 'eee']]))).toEqual(['aixel_rock'])
})

it('restores a mirrored prop in the same direction after removing the lower tile', () => {
  const preview = image(2, 1, () => BLACK)
  const prop = image(2, 1, x => x ? ROCK : EMBER)
  clearBackground(preview, [], [{ image: prop, at: [0, 0], flip: true }])
  expect([...preview.data]).toEqual([...ROCK, ...EMBER])
})
