import { describe, expect, it } from 'vitest'
import { ledgePasses, withTerrainPass, withTerrainSlip } from '../../src/renderer/assets/maker/terrainPaint'
import { readTerrainReviewSettings } from '../../src/shared/maker/map'
import type { RoomPlacement } from '../../src/shared/maker/room'
import { RoomTerrainBar } from '../../src/renderer/assets/maker/RoomTerrainDock'
import { elements } from '../fixtures/react-tree'

const terrains = [{ id: 'air', name: '하늘', color: '#000000', pass: 'walk' }, { id: 'rock', name: '바위', color: '#777777', pass: 'block' }]
const room = (rows: string[], extra: Partial<RoomPlacement> = {}) => ({
  view: 'side', size: [rows[0].length, rows.length], terrains, tilesets: [], passEdits: [],
  terrain: rows.map((row) => [...row].map((mark) => mark === '#' ? 'rock' : 'air')), ...extra
}) as unknown as RoomPlacement
const empty = room(['........', '........', '........', '........', '########'])

it('only marks the chosen colour as hazardous and keeps the other settings unchanged', () => {
  const styles = [{ id: 'air', label: '물', pass: 'walk', hazard: true }, { id: 'rock', label: '바위', pass: 'block' }]
  const settings = { styles, links: [] }
  expect(readTerrainReviewSettings(settings, empty.terrains, 'quarter')).toEqual(settings)
})

describe('ledges in a side room', () => {
  it('a floor painted in the air can be jumped onto from below', () => {
    expect(ledgePasses(empty, room(['........', '........', '..###...', '........', '########']))).toEqual({ platform: [[2, 2], [3, 2], [4, 2]], block: [] })
  })
  it('a single row reaching either side stays a ledge even when extended to the edge', () => {
    const after = room(['........', '........', '###...##', '........', '########'])
    expect(ledgePasses(empty, after).platform).toEqual([[0, 2], [1, 2], [2, 2], [6, 2], [7, 2]])
    const passEdits = [1, 2, 6].map((x) => ({ x, y: 2, pass: 'platform' as const }))
    const before = room(['........', '........', '.##...#.', '........', '########'], { passEdits })
    expect(ledgePasses(before, { ...after, passEdits })).toEqual({ platform: [[0, 2], [7, 2]], block: [] })
  })
  it('the ground, a wall, a ceiling and a thick block keep blocking', () => {
    for (const rows of [['........', '........', '........', '..###...', '########'], ['........', '###.....', '###.....', '........', '########'],
      ['..###...', '........', '........', '........', '########'], ['........', '..##....', '..##....', '..##....', '........']])
      expect(ledgePasses(empty, room(rows)).platform).toEqual([])
  })
  it('a ledge grown into the ground blocks again', () => {
    const passEdits = [2, 3].map((x) => ({ x, y: 2, pass: 'platform' as const }))
    const before = room(['........', '........', '..##....', '........', '########'], { passEdits })
    expect(ledgePasses(before, room(['........', '........', '..##....', '..#.....', '########'], { passEdits }))).toEqual({ platform: [], block: [[2, 2], [3, 2]] })
    // Painted away: nothing is left to stand on.
    expect(ledgePasses(before, room(['........', '........', '..#.....', '........', '########'], { passEdits })).block).toEqual([[3, 2]])
  })
  it('a ledge set to block by hand stays so when it is made longer', () => {
    const passEdits = [{ x: 2, y: 2, pass: 'block' as const }]
    const before = room(['........', '........', '..#.....', '........', '########'], { passEdits })
    expect(ledgePasses(before, room(['........', '........', '..###...', '........', '########'], { passEdits })).platform).toEqual([])
    // A ledge from before this rule blocks without saying so, and also stays.
    const old = room(['........', '........', '..#.....', '........', '########'])
    expect(ledgePasses(old, room(['........', '........', '..##....', '........', '########'])).platform).toEqual([])
  })
})

describe('a pit', () => {
  it('goes under the other floors and is dangerous', () => {
    const top = room(['....', '....'], { view: 'top-down', terrains: [{ id: 'air', name: '구덩이', color: '#000' }, { id: 'rock', name: '바닥', color: '#777' }] })
    const pit = withTerrainPass({ ...top, terrainOrder: ['rock', 'air'] }, 'air', 'hazard')
    expect(pit.terrainOrder).toEqual(['air', 'rock'])
    expect(pit.terrains[0].pass).toBe('hazard')
    expect(withTerrainPass(top, 'air', 'hazard').terrainOrder?.[0]).toBe('air')
    expect(withTerrainPass(top, 'air', 'block').terrainOrder).toBeUndefined()
  })
})

it('sets slip for one or all walkable terrains without changing the underlying colours or hazards', () => {
  const ice = room(['....'], { view: 'quarter', terrains: [...empty.terrains,
    { id: 'snow', name: '눈', color: '#ffffff', pass: 'walk' }, { id: 'sea', name: '바다', color: '#0000ee', pass: 'hazard' }] })
  const one = withTerrainSlip(ice, 'air', 50, false)
  expect(one.terrains.map((t) => t.slip)).toEqual([50, undefined, undefined, undefined])
  const all = withTerrainSlip(one, 'air', 100, true)
  expect(all.terrains.map((t) => t.slip)).toEqual([100, undefined, 100, undefined])
  expect(withTerrainSlip(all, 'air', 0, true)).toEqual(ice)
  expect(withTerrainSlip(empty, 'air', 100, true)).toBe(empty)
})

it('gives the typed slip to every walkable terrain in one press', () => {
  const calls: [number, boolean][] = []
  const nothing = () => undefined
  const bar = elements(RoomTerrainBar({ entry: { id: 'air', name: '바닥', color: '#101010', pass: 'walk', slip: 20 }, tileSize: 32, view: 'quarter', passes: ['walk'],
    disabled: false, detail: false, label: null, onSlip: (value, all) => calls.push([value, all]), onFill: nothing, onPass: nothing, onDraw: nothing, onDetail: nothing }))
  const button = bar.find(({ type, props }) => type === 'button' && props.children === '걸을 수 있는 지형 전체에 적용')!
  let kept = false
  ;(button.props.onMouseDown as (event: unknown) => void)({ preventDefault: () => { kept = true } })
  const press = button.props.onClick as (event: unknown) => void
  for (const valueAsNumber of [70, NaN]) press({ currentTarget: { parentElement: { querySelector: () => ({ valueAsNumber }) } } })
  expect(kept).toBe(true)
  expect(calls).toEqual([[70, true], [20, true]])
})
