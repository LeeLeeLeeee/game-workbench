import { isValidElement, type ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AssetsHome } from '../../src/renderer/assets/home/AssetsHome'
import type { AssetOverview, MakeOverviewRow } from '../../src/shared/overview'

const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[] }))
vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(),
  useEffect: () => undefined, useMemo: (fn: () => unknown) => fn(),
  useState: (initial: unknown) => {
    const at = hooks.cursor++
    if (!(at in hooks.slots)) hooks.slots[at] = initial
    return [hooks.slots[at], (value: unknown) => { hooks.slots[at] = value }]
  },
  useRef: (initial: unknown) => {
    const at = hooks.cursor++
    if (!(at in hooks.slots)) hooks.slots[at] = { current: initial }
    return hooks.slots[at]
  }
}))
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Icon: 'i', Badge: 'small', ScreenHeader: 'header', HelpSlot: 'aside', useScreenHelp: () => undefined }))
vi.mock('../../src/renderer/assets/sprite', () => ({ FrameCanvas: 'canvas', fitScale: () => 1, useSheetBitmap: () => null }))
type Element = ReactElement<Record<string, unknown>>
function elements(root: unknown): Element[] {
  if (Array.isArray(root)) return root.flatMap(elements)
  if (!isValidElement<Record<string, unknown>>(root)) return []
  return [root, ...elements(root.props.children)]
}
function textOf(root: unknown): string {
  if (Array.isArray(root)) return root.map(textOf).join('')
  if (isValidElement<Record<string, unknown>>(root)) return textOf(root.props.children)
  return typeof root === 'string' || typeof root === 'number' ? String(root) : ''
}
const open = vi.fn(), draft = vi.fn()
let tree: unknown
function render(): void {
  hooks.cursor = 0
  tree = AssetsHome({ gameId: 'g', onNew: () => undefined, onMake: open, onDraft: draft, onRegistered: open, onOpenSettings: () => undefined })
}
const cards = () => elements(tree).filter((e) => 'row' in e.props)
const names = () => cards().map((e) => (e.props.row as MakeOverviewRow).char)
function search(value: string): void {
  const input = elements(tree).find((e) => e.type === 'input')!
  ;(input.props.onChange as (event: { target: { value: string } }) => void)({ target: { value } }); render()
}
function filter(label: string): void {
  const button = elements(tree).find((e) => e.type === 'button' && textOf(e).startsWith(`${label} `))!
  ;(button.props.onClick as () => void)(); render()
}
beforeEach(() => {
  const rows: MakeOverviewRow[] = [
    { char: 'red_potion', title: '빨간 물약', kind: 'item', state: 'review' },
    { char: 'hero_knight', title: 'Blue Knight', kind: 'character', state: 'running' },
    { char: 'tree', title: '큰 나무', kind: 'prop', state: 'queued' },
    { char: 'grass', title: '잔디', kind: 'material', state: 'stopped' },
    { char: 'tiles', title: '잔디 경계', kind: 'tileset', state: 'draft' },
    { char: 'forest_map', title: '숲 맵', kind: 'map', state: 'review' },
    { char: 'broken', title: '읽기 실패', kind: null, state: 'stopped' }
  ].map((row) => ({ ...row, stage: null, task: '할 일', updatedAt: '' })) as MakeOverviewRow[]
  const overview: AssetOverview = { gameId: 'g', makes: rows, registered: [], characterDir: 'assets/characters', dirExists: true }
  hooks.slots = [overview]; hooks.cursor = 0; vi.clearAllMocks(); render()
})
describe('asset list rendering handlers without a DOM', () => {
  it('renders every maker row once, and combines running and queued in 작업 중', () => {
    expect(cards()).toHaveLength(7)
    expect(new Set(names()).size).toBe(7)
    const section = elements(tree).find((e) => e.type === 'section' && e.props['aria-label'] === '작업 중')!
    expect(elements(section).filter((e) => 'row' in e.props).map((e) => (e.props.row as MakeOverviewRow).char)).toEqual(['hero_knight', 'tree'])
  })
  it.each([['물약', ['red_potion']], ['POTION', ['red_potion']], ['  blue KNIGHT  ', ['hero_knight']], ['  ', ['red_potion', 'forest_map', 'hero_knight', 'tree', 'grass', 'broken', 'tiles']], ['없는 이름', []]])('searches %j', (query, expected) => {
    search(query as string); expect(names()).toEqual(expected)
  })
  it('combines search with the material/tileset chip', () => {
    filter('재질·타일셋'); expect(names()).toEqual(['grass', 'tiles'])
    search('경계'); expect(names()).toEqual(['tiles'])
  })
  it('kind chip counts sum to the all count even with an unreadable spec', () => {
    const counts = elements(tree).filter((e) => e.type === 'button' && e.props['aria-pressed'] !== undefined).map((e) => Number(textOf(e).match(/\d+$/)?.[0]))
    expect(counts.slice(1).reduce((sum, n) => sum + n, 0)).toBe(counts[0])
  })
  it('routes an unsent draft to editing and a review item to the shared decision page', () => {
    for (const char of ['tiles', 'red_potion']) (cards().find((e) => (e.props.row as MakeOverviewRow).char === char)!.props.onOpen as () => void)()
    expect(draft).toHaveBeenCalledWith('tiles'); expect(open).toHaveBeenCalledWith('red_potion')
  })
})
