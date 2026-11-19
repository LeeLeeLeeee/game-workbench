import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cloneElement, createElement, isValidElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getGameMake, getMake, previewRequests, saveCriteria, saveGameMake, saveSetup, sendToAgent } from '../../src/main/maker/usecases'
import { NewAsset } from '../../src/renderer/assets/home/NewAsset'
import { DetailSettings } from '../../src/renderer/assets/home/DetailSettings'
import { CriteriaForm } from '../../src/renderer/assets/maker/CriteriaForm'
import { KindPicker } from '../../src/renderer/assets/maker/KindPicker'
import { screenOf } from '../../src/renderer/assets/maker/kindScreens'
import { ART_STYLES } from '../../src/shared/maker/artStyles'
import type { AssetSetup, SpecStart } from '../../src/shared/maker/spec'
import type { Criteria } from '../../src/shared/maker/files'
import type { CameraView, ReadyAssetKind } from '../../src/shared/maker/kinds'
import type { MakerActionResult, MakerView } from '../../src/shared/types'

// Deterministic component lifecycle, including keyed remounts and effect cleanups.
// Actual component handlers and filesystem use cases run; this is not a DOM/focus test.
type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }
type Instance = { slots: Slot[]; alive: boolean }
const hooks = vi.hoisted(() => ({ cursor: 0, active: null as Instance | null, instances: new Map<string, Instance>(), effects: [] as (() => void)[], dirty: false }))
vi.mock('react', async (original) => {
  const slot = (): Slot => {
    const instance = hooks.active!
    return instance.slots[hooks.cursor++] ??= {}
  }
  const memo = (fn: () => unknown, deps?: readonly unknown[]): unknown => {
    const state = slot()
    if (!deps || !state.deps || deps.length !== state.deps.length || deps.some((d, i) => !Object.is(d, state.deps![i]))) {
      state.value = fn(); state.deps = deps
    }
    return state.value
  }
  return { ...await original<typeof import('react')>(),
    useId: () => memo(() => `test-${hooks.instances.size}-${hooks.cursor}`, []),
    useMemo: memo,
    useCallback: (fn: unknown, deps: readonly unknown[]) => memo(() => fn, deps),
    useRef: (initial: unknown) => memo(() => ({ current: initial }), []),
    useState: (initial: unknown) => {
      const state = slot(), instance = hooks.active!
      if (!('value' in state)) state.value = typeof initial === 'function' ? initial() : initial
      return [state.value, (next: unknown) => {
        if (!instance.alive) return
        state.value = typeof next === 'function' ? next(state.value) : next; hooks.dirty = true
      }]
    },
    useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
      const state = slot()
      if (deps && state.deps && deps.length === state.deps.length && deps.every((d, i) => Object.is(d, state.deps![i]))) return
      state.deps = deps
      hooks.effects.push(() => { state.cleanup?.(); state.cleanup = fn() || undefined })
    }
  }
})
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Icon: 'i', FloatingPanel: 'floating-panel' }))
vi.mock('../../src/renderer/ui/useAutoContinue', () => ({ useAutoContinue: () => true }))

type Element = ReactElement<Record<string, unknown>>
const kinds = ['character', 'item', 'prop', 'material', 'tileset', 'map'] as const
const expand = new Set<unknown>([NewAsset, DetailSettings, CriteriaForm, KindPicker, ...kinds.map((kind) => screenOf(kind).setup)])
let tree: unknown, game = '', draft: string | null = null
const opened = vi.fn(), back = vi.fn()
const NOW = '2026-11-15T00:00:00Z'
const store = () => createMakeStore(game)
const view = (): MakerView => ({ ...getMake(store(), 'asset_test', NOW)!, runCommands: { claude: '', codex: '' } })
const api = {
  makerDefaults: async () => ({ view: getGameMake(store()).view, tileSize: getGameMake(store()).tileSize ?? 16, artStyle: null, palette: { file: null, colors: ['#000000', '#ffffff', '#ff0000', '#00ff00'] }, outline: 'darkest', from: { kind: 'game' } }),
  makerPresets: async () => [], makerMaterials: async () => [], makerMapAssets: async () => ({ tilesets: [], props: [] }),
  makerStyleRefs: async () => [],
  makerGameSettings: async () => getGameMake(store()),
  makerSaveGameSettings: vi.fn(async (_id: string, camera: CameraView, size?: number) => saveGameMake(store(), camera, size)),
  makerGet: async () => view(),
  makerCreate: vi.fn(async (_id: string, char: string, spec: SpecStart) => createAsset(store(), char, spec, NOW)),
  makerSaveSetup: vi.fn(async (_id: string, char: string, spec: AssetSetup) => saveSetup(store(), char, spec)),
  makerSaveCriteria: vi.fn(async (_id: string, char: string, criteria: Criteria) => saveCriteria(store(), char, criteria)),
  makerSend: vi.fn(async (_id: string, char: string) => sendToAgent(store(), char, NOW)),
  makerPreviewRequests: vi.fn(async (_id: string, char: string) => previewRequests(store(), char))
}
function render(): void {
  const live = new Set<string>()
  const walk = (node: unknown, path: string): unknown => {
    if (Array.isArray(node)) return node.map((child, i) => walk(child, `${path}/${isValidElement(child) ? child.key ?? i : i}`))
    if (!isValidElement<Record<string, unknown>>(node)) return node
    if (expand.has(node.type) || (typeof node.type === 'function' && node.type.name === 'KindSettings')) {
      const key = `${path}/${typeof node.type === 'function' ? node.type.name : String(node.type)}/${node.key ?? ''}`
      live.add(key)
      let instance = hooks.instances.get(key)
      if (!instance) { instance = { slots: [], alive: true }; hooks.instances.set(key, instance) }
      hooks.active = instance; hooks.cursor = 0
      return walk((node.type as (props: Record<string, unknown>) => unknown)(node.props), `${key}/render`)
    }
    return cloneElement(node, {}, walk(node.props.children, `${path}/children`) as never)
  }
  for (let n = 0; n < 10; n++) {
    hooks.dirty = false; live.clear()
    tree = walk(createElement(NewAsset, { gameId: 'g', draft, onOpen: opened, onBack: back }), 'root')
    for (const [key, instance] of hooks.instances) {
      if (live.has(key)) continue
      instance.alive = false; for (const state of instance.slots) state.cleanup?.(); hooks.instances.delete(key)
    }
    for (const effect of hooks.effects.splice(0)) effect()
    if (!hooks.dirty) return
  }
  throw new Error('render did not settle')
}
function unmount(): void {
  for (const instance of hooks.instances.values()) {
    instance.alive = false; for (const state of instance.slots) state.cleanup?.()
  }
  hooks.instances.clear()
}
function elements(root: unknown): Element[] {
  if (Array.isArray(root)) return root.flatMap((child: unknown) => elements(child))
  return isValidElement<Record<string, unknown>>(root) ? [root, ...elements(root.props.children)] : []
}
function textOf(root: unknown): string {
  if (Array.isArray(root)) return root.map(textOf).join('')
  if (isValidElement<Record<string, unknown>>(root)) return textOf(root.props.children)
  return typeof root === 'string' || typeof root === 'number' ? String(root) : ''
}
function button(label: string): Element {
  const found = elements(tree).find((node) => node.type === 'button' && textOf(node) === label)
  if (!found) throw new Error(`missing button ${label}`)
  return found
}
function click(label: string): void { (button(label).props.onClick as () => void)(); render() }
function change(node: Element, value: string): void {
  ;(node.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } }); render()
}
function labeled(label: string, root: unknown = tree): Element {
  const nodes = elements(root)
  const direct = nodes.find((node) => node.props['aria-label'] === label && ['input', 'textarea', 'select'].includes(String(node.type)))
  if (direct) return direct
  const target = nodes.find((node) => node.type === 'label' && textOf(node).startsWith(label))
  const found = target?.props.htmlFor ? nodes.find((node) => node.props.id === target.props.htmlFor) : elements(target).find((node) => ['input', 'textarea', 'select'].includes(String(node.type)))
  if (!found) throw new Error(`missing field ${label}`)
  return found
}
const drain = async (): Promise<void> => { for (let n = 0; n < 25; n++) { await Promise.resolve(); render() } }
async function mount(kind: ReadyAssetKind, saved = true): Promise<void> {
  render(); await drain(); click(screenOf(kind).label)
  change(labeled('이름'), 'asset_test'); change(labeled('설명'), '처음 설명')
  if (kind === 'tileset') { change(labeled('위쪽 재질 설명'), '초록 풀'); change(labeled('아래쪽 재질 설명'), '갈색 흙') }
  click('자세히 정하기 (뼈대와 자세 · 종류별 세부 값 · 기준 전체 · 게임 시점)')
  if (!saved) return
  click('초안으로 저장하고 자세히 정하기'); await drain()
  expect(view().spec.criteria.palette.colors).toHaveLength(4)
}
const criteriaRoot = (): Element => elements(tree).find((node) => node.props.className === 'mk-criteria')!
const lastCriteriaDescription = (): Element => elements(criteriaRoot()).find((node) => node.type === 'textarea')!
const fail = (): MakerActionResult => ({ ok: false, problems: [{ field: 'file', message: '독립 테스트: 디스크 저장 실패' }] })

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'codex-final-')); draft = null
  hooks.instances.clear(); hooks.effects = []; hooks.dirty = false; vi.clearAllMocks()
  vi.stubGlobal('window', { wb: api, setTimeout, clearTimeout })
})
afterEach(async () => { unmount(); for (let n = 0; n < 30; n++) await Promise.resolve(); vi.unstubAllGlobals(); rmSync(game, { recursive: true, force: true }) })

describe('final draft adversarial saves with actual persistence', () => {
  it.each(kinds)('%s: saves four-colour palette and immediate last criteria edit before start', async (kind) => {
    await mount(kind); change(lastCriteriaDescription(), '시작 직전 마지막 편집'); click('만들기 시작'); await drain()
    expect(view().spec.criteria.description).toBe('시작 직전 마지막 편집')
    expect(view().spec.criteria.palette.colors).toHaveLength(4)
    expect(opened).toHaveBeenCalledWith('asset_test')
  })
  it.each(['item', 'prop', 'material', 'tileset', 'map'] as const)('%s: refuses to send after the last detail save failed', async (kind) => {
    await mount(kind); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    change(lastCriteriaDescription(), '저장에 실패할 마지막 편집'); click('만들기 시작'); await drain()
    expect(api.makerSend, 'must not send a request made from the older description').not.toHaveBeenCalled()
    expect(textOf(tree)).toContain('디스크 저장 실패')
  })
  it('does not preview an old description when the last detail save failed', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    change(lastCriteriaDescription(), '미저장 설명'); click('에이전트에게 보낼 요청문 보기'); await drain()
    expect(api.makerPreviewRequests).not.toHaveBeenCalled()
  })
  it('shows the requests in their own panel; 요청문 닫기 closes it', async () => {
    await mount('item'); click('에이전트에게 보낼 요청문 보기'); await drain()
    expect(api.makerPreviewRequests).toHaveBeenCalled()
    const panel = (): Element | undefined => elements(tree).find((node) => node.type === 'floating-panel' && node.props.id === 'new-asset-request')
    expect(panel()?.props.title).toBe('에이전트에게 보낼 요청문')
    expect(elements(panel()).some((node) => node.props['aria-label'] === '요청문')).toBe(true)
    click('요청문 닫기')
    expect(panel()).toBeUndefined()
  })
  it('preserves both pending criteria text and the new item grid when setup finishes first', async () => {
    await mount('item'); change(lastCriteriaDescription(), '기준과 크기를 함께 수정')
    const group = elements(tree).find((node) => node.props['aria-label'] === '아이콘 크기' && node.props.className === 'mk-field')!
    const labels = elements(group).filter((node) => node.type === 'label')
    const size48 = elements(labels.find((node) => textOf(node) === '48px')).find((node) => node.type === 'input')!
    ;(size48.props.onChange as () => void)(); render(); await drain()
    expect(view().spec.criteria.description).toBe('기준과 크기를 함께 수정')
    expect(view().spec.criteria.grid).toEqual({ cols: 48, rows: 48 })
  })
  it('flushes the last criteria edit on navigation unmount', async () => {
    await mount('item'); change(lastCriteriaDescription(), '다른 에셋으로 가기 직전'); unmount()
    for (let n = 0; n < 25; n++) await Promise.resolve()
    expect(view().spec.criteria.description).toBe('다른 에셋으로 가기 직전')
  })
  it.each(['prop', 'material', 'tileset', 'map'] as const)('%s: immediate start waits for the game tile-size save', async (kind) => {
    await mount(kind, false)
    let finish: (() => void) | undefined
    api.makerSaveGameSettings.mockImplementationOnce((_id, camera, size) => new Promise((resolve) => { finish = () => resolve(saveGameMake(store(), camera, size)) }))
    change(labeled('한 칸 크기 (px)'), '32')
    ;(labeled('한 칸 크기 (px)').props.onBlur as () => void)()
    click('만들기 시작'); await drain()
    const prematurelyCreated = api.makerCreate.mock.calls.length
    finish!(); await drain()
    expect(prematurelyCreated, 'must not create using old 16px while 32px is being saved').toBe(0)
    const spec = view().spec
    expect(kind in spec && (spec as unknown as Record<string, { tileSize: number }>)[kind].tileSize).toBe(32)
  })
  it.each(['tileset', 'map'] as const)('%s: backend blocks odd quarter tile after an external game setting change', async (kind) => {
    await mount(kind, false); saveGameMake(store(), 'quarter', 17)
    click('만들기 시작'); await drain()
    expect(api.makerSend).not.toHaveBeenCalled()
    expect(getMake(store(), 'asset_test', NOW)).toBeNull()
    expect(textOf(tree)).toContain('짝수')
  })
  it.each(['prop', 'material', 'tileset', 'map'] as const)('%s: invalid tile input cannot silently start with the previous valid value', async (kind) => {
    await mount(kind, false); change(labeled('한 칸 크기 (px)'), '0')
    ;(labeled('한 칸 크기 (px)').props.onBlur as () => void)(); await drain()
    expect(textOf(tree)).toContain('8–64px')
    expect(button('만들기 시작').props.disabled).toBe(true)
  })
  it.each(kinds)('%s: draft roundtrip preserves style, palette and the settled game settings', async (kind) => {
    await mount(kind, false)
    click('그림체 지정 안 함 · 바꾸기'); change(labeled('그림체'), ART_STYLES[0].id)
    change(labeled('한 칸 크기 (px)'), '32')
    ;(labeled('한 칸 크기 (px)').props.onBlur as () => void)(); await drain()
    const quarter = elements(tree).find((node) => node.type === 'label' && textOf(node).startsWith('쿼터뷰'))!
    ;(elements(quarter).find((node) => node.type === 'input')!.props.onChange as () => void)(); render(); await drain()
    click('초안으로 저장하고 자세히 정하기'); await drain()
    expect(view().spec.criteria.artStyle).toBe(ART_STYLES[0].id)
    expect(view().spec.criteria.palette.colors).toHaveLength(4)
    expect(getGameMake(store())).toMatchObject({ view: 'quarter', tileSize: 32 })
    if (['prop', 'material', 'tileset', 'map'].includes(kind)) {
      expect((view().spec as unknown as Record<string, unknown>)[kind]).toMatchObject({ view: 'quarter', tileSize: 32 })
    }
  })
  it.each(['', ' ', '한글', 'two words', 'a-b', '../escape', 'UPPER', 'a'.repeat(33)])('single filename rejects %j before creating', async (name) => {
    await mount('item', false); change(labeled('이름'), name)
    expect(button('만들기 시작').props.disabled).toBe(true)
    expect(api.makerCreate).not.toHaveBeenCalled()
  })
})
