import { describe, expect, it } from 'vitest'
import { initialTerrainOrder, moveTerrainInOrder, overlayNotice, syncTerrainOrder, withSyncedTerrainOrder } from '../../src/shared/maker/terrainOrder'

const grid = (rows: string[], key: Record<string, string>) => rows.map((row) => [...row].map((letter) => key[letter]))
const key = { s: 'sand', g: 'grass', w: 'water', v: 'void', r: 'rock' }

describe('initialTerrainOrder', () => {
  it('puts hidden terrains first, then follows linked tilesets from lower to upper', () => {
    const room = {
      // sand has the most cells, but grass sits on water and water on sand only through links: links win over cell counts.
      terrain: grid(['ssssw', 'ssssg', 'vvsgg'], key),
      terrains: [{ id: 'grass' }, { id: 'sand' }, { id: 'void', draw: false }, { id: 'water' }],
      tilesets: [{ name: 'gw', upper: 'grass', lower: 'water' }, { name: 'ws', upper: 'water', lower: 'sand' }]
    }
    expect(initialTerrainOrder(room)).toEqual(['void', 'sand', 'water', 'grass'])
  })

  it('puts terrains with more cells lower, then keeps the terrains order', () => {
    const room = {
      terrain: grid(['gggr', 'wwss'], key),
      terrains: [{ id: 'sand' }, { id: 'water' }, { id: 'grass' }, { id: 'rock' }],
      tilesets: []
    }
    expect(initialTerrainOrder(room)).toEqual(['grass', 'sand', 'water', 'rock'])
  })

  it('ignores overlay links (lower: null) and links to hidden terrains', () => {
    const room = {
      terrain: grid(['ggs', 'vvv'], key),
      terrains: [{ id: 'sand' }, { id: 'grass' }, { id: 'void', draw: false }],
      tilesets: [{ name: 'over', upper: 'sand', lower: null }, { name: 'sky', upper: 'void', lower: 'grass' }]
    }
    expect(initialTerrainOrder(room)).toEqual(['void', 'grass', 'sand'])
  })

  it('breaks a cycle of links at the terrain with the most cells', () => {
    const room = {
      terrain: grid(['sgggww', 'rrrrrr'], key),
      terrains: [{ id: 'sand' }, { id: 'grass' }, { id: 'water' }, { id: 'rock' }],
      tilesets: [
        { name: 'a', upper: 'sand', lower: 'grass' }, { name: 'b', upper: 'grass', lower: 'water' },
        { name: 'c', upper: 'water', lower: 'sand' }, { name: 'd', upper: 'sand', lower: 'rock' }
      ]
    }
    // rock is free first; then sand → grass → water → sand is a cycle and grass (3 cells) is cut first.
    expect(initialTerrainOrder(room)).toEqual(['rock', 'grass', 'sand', 'water'])
  })

  it('breaks the cycle nothing links into, so a terrain hanging off it keeps its pair direction', () => {
    // A → B → C → A (lower → upper) with C → D hanging off; D has the most cells but must stay above C.
    const room = {
      terrain: grid(['aaaabbbcccdddddd'], { a: 'A', b: 'B', c: 'C', d: 'D' }),
      terrains: [{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }],
      tilesets: [
        { name: 'ab', upper: 'B', lower: 'A' }, { name: 'bc', upper: 'C', lower: 'B' },
        { name: 'ca', upper: 'A', lower: 'C' }, { name: 'cd', upper: 'D', lower: 'C' }
      ]
    }
    expect(initialTerrainOrder(room)).toEqual(['A', 'B', 'C', 'D'])
  })
})

describe('syncTerrainOrder', () => {
  it('drops removed ids, puts new ids on top and keeps hidden ids at the bottom', () => {
    const terrains = [{ id: 'sand' }, { id: 'grass' }, { id: 'void', draw: false }, { id: 'new' }]
    expect(syncTerrainOrder(['void', 'grass', 'gone', 'sand'], terrains)).toEqual(['void', 'grass', 'sand', 'new'])
  })

  it('sinks a terrain that became hidden and lifts one that is drawn again to the bottom of the drawn ones', () => {
    expect(syncTerrainOrder(['a', 'b', 'c'], [{ id: 'a' }, { id: 'b' }, { id: 'c', draw: false }])).toEqual(['c', 'a', 'b'])
    expect(syncTerrainOrder(['c', 'a', 'b'], [{ id: 'a' }, { id: 'b' }, { id: 'c' }])).toEqual(['c', 'a', 'b'])
  })

  it('keeps the first of duplicate ids', () => {
    expect(syncTerrainOrder(['a', 'b', 'a'], [{ id: 'a' }, { id: 'b' }])).toEqual(['a', 'b'])
  })
})

describe('moveTerrainInOrder', () => {
  const terrains = [{ id: 'void', draw: false }, { id: 'a' }, { id: 'b' }, { id: 'c' }]
  const order = ['void', 'a', 'b', 'c']

  it('moves a drawn terrain up and down', () => {
    expect(moveTerrainInOrder(order, terrains, 'a', 3)).toEqual(['void', 'b', 'c', 'a'])
    expect(moveTerrainInOrder(order, terrains, 'c', 1)).toEqual(['void', 'c', 'a', 'b'])
  })

  it('never moves a terrain below the hidden ones, nor a hidden one at all', () => {
    expect(moveTerrainInOrder(order, terrains, 'c', 0)).toEqual(['void', 'c', 'a', 'b'])
    expect(moveTerrainInOrder(order, terrains, 'void', 3)).toEqual(order)
    expect(moveTerrainInOrder(order, terrains, 'a', 99)).toEqual(['void', 'b', 'c', 'a'])
  })
})

describe('withSyncedTerrainOrder', () => {
  it('leaves rooms without an order and rooms already in step untouched', () => {
    const plain = { terrains: [{ id: 'a' }] }
    expect(withSyncedTerrainOrder(plain)).toBe(plain)
    const ordered = { terrains: [{ id: 'a' }, { id: 'b' }], terrainOrder: ['b', 'a'] }
    expect(withSyncedTerrainOrder(ordered)).toBe(ordered)
    expect(withSyncedTerrainOrder({ ...ordered, terrains: [{ id: 'a' }] }).terrainOrder).toEqual(['a'])
  })
})

describe('overlayNotice', () => {
  it('names the missing overlay for Korean labels and Latin asset names', () => {
    expect(overlayNotice('풀밭', '모래')).toBe('「모래」 위에 「풀밭」 덮개를 그리려면 풀밭 / 빈 곳 타일셋이 필요합니다')
    expect(overlayNotice('바다', '모래')).toBe('「모래」 위에 「바다」 덮개를 그리려면 바다 / 빈 곳 타일셋이 필요합니다')
    expect(overlayNotice('풀밭(잔디밭)', '모래')).toContain('「모래」 위에 「풀밭(잔디밭)」 덮개를')
    expect(overlayNotice('풀밭(잔디)', '모래')).toContain('「모래」 위에 「풀밭(잔디)」 덮개를')
    expect(overlayNotice('mine_rock', '모래')).toBe('「모래」 위에 「mine_rock」 덮개를 그리려면 mine_rock / 빈 곳 타일셋이 필요합니다')
    expect(overlayNotice('archive_floor', '모래')).toBe('「모래」 위에 「archive_floor」 덮개를 그리려면 archive_floor / 빈 곳 타일셋이 필요합니다')
  })
})
