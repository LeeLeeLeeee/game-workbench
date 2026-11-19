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
import type { AssetSetup, SpecStart } from '../../src/shared/maker/spec'
import type { CriteriaPatch } from '../../src/shared/maker/files'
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
  makerGet: vi.fn(async () => view()),
  makerCreate: vi.fn(async (_id: string, char: string, spec: SpecStart) => createAsset(store(), char, spec, NOW)),
  makerSaveSetup: vi.fn(async (_id: string, char: string, spec: AssetSetup) => saveSetup(store(), char, spec)),
  makerSaveCriteria: vi.fn(async (_id: string, char: string, criteria: CriteriaPatch) => saveCriteria(store(), char, criteria)),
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

const originalCriteriaSave = api.makerSaveCriteria.getMockImplementation()!
const originalGameSave = api.makerSaveGameSettings.getMockImplementation()!
const originalGet = api.makerGet.getMockImplementation()!
const originalCreate = api.makerCreate.getMockImplementation()!
beforeEach(() => {
  api.makerSaveCriteria.mockReset().mockImplementation(originalCriteriaSave)
  api.makerSaveGameSettings.mockReset().mockImplementation(originalGameSave)
  api.makerGet.mockReset().mockImplementation(originalGet)
  api.makerCreate.mockReset().mockImplementation(originalCreate)
  game = mkdtempSync(join(tmpdir(), 'codex-final-')); draft = null
  hooks.instances.clear(); hooks.effects = []; hooks.dirty = false; vi.clearAllMocks()
  vi.stubGlobal('window', { wb: api, setTimeout, clearTimeout })
})
afterEach(async () => { vi.useRealTimers(); unmount(); for (let n = 0; n < 30; n++) await Promise.resolve(); vi.unstubAllGlobals(); rmSync(game, { recursive: true, force: true }) })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const tileInput = (): Element => labeled('한 칸 크기 (px)')
function radio(label: string, root: unknown = tree): void {
  const target = elements(root).find((node) => node.type === 'label' && textOf(node).startsWith(label))
  const input = elements(target).find((node) => node.type === 'input')!
  ;(input.props.onChange as () => void)(); render()
}
const detailToggle = '자세히 정하기 (뼈대와 자세 · 종류별 세부 값 · 기준 전체 · 게임 시점)'

describe('last: kept game settings and late replies', () => {
  it('retries a failed game save when start is pressed while details are folded', async () => {
    await mount('item')
    api.makerSaveGameSettings.mockResolvedValueOnce(fail())
    radio('옆모습'); await drain()
    expect(api.makerSaveGameSettings).toHaveBeenCalledTimes(1)
    click('자세히 정하기 접기'); click('만들기 시작'); await drain()
    expect(api.makerSaveGameSettings).toHaveBeenCalledTimes(2)
    expect(api.makerSend).toHaveBeenCalledTimes(1)
  })
  it('keeps one save line across folding, so an old failure cannot replace a newer saved view', async () => {
    await mount('item')
    const old = deferred<MakerActionResult>()
    api.makerSaveGameSettings.mockReturnValueOnce(old.promise)
    radio('옆모습'); await drain()
    click('자세히 정하기 접기'); click(detailToggle); await drain()
    radio('쿼터뷰'); await drain()
    old.resolve(fail()); await drain()
    expect(api.makerSaveGameSettings).toHaveBeenCalledTimes(2)
    click('자세히 정하기 접기'); click(detailToggle); await drain()
    const quarterLabel = elements(tree).find((n) => n.type === 'label' && textOf(n).startsWith('쿼터뷰'))!
    expect(elements(quarterLabel).find((n) => n.type === 'input')?.props.checked).toBe(true)
  })
  it('preserves a typed game setting without a draft', async () => {
    await mount('item', false)
    change(tileInput(), '35')
    click('자세히 정하기 접기'); click(detailToggle); await drain()
    expect(tileInput().props.value).toBe('35')
    expect(api.makerCreate).not.toHaveBeenCalled()
  })
  it.each([true, false])('waits at most ten seconds and does not auto-start on late result ok=%s', async (ok) => {
    await mount('item')
    vi.useFakeTimers(); vi.stubGlobal('window', { wb: api, setTimeout, clearTimeout })
    const pending = deferred<MakerActionResult>()
    api.makerSaveCriteria.mockReturnValueOnce(pending.promise)
    change(lastCriteriaDescription(), '遅い保存'); click('만들기 시작'); await drain()
    await vi.advanceTimersByTimeAsync(10001); await drain()
    expect(button('만들기 시작').props.disabled).toBe(false)
    expect(api.makerSend).not.toHaveBeenCalled()
    pending.resolve(ok ? { ok: true } : fail()); await drain()
    expect(api.makerSend).not.toHaveBeenCalled()
    expect(button('만들기 시작').props.disabled).toBe(false)
    vi.useRealTimers()
  })
  it.each([true, false])('a late game response ok=%s after ten seconds preserves the newer view and allows retry', async (ok) => {
    await mount('item')
    vi.useFakeTimers(); vi.stubGlobal('window', { wb: api, setTimeout, clearTimeout })
    const pending = deferred<MakerActionResult>()
    api.makerSaveGameSettings.mockReturnValueOnce(pending.promise)
    radio('옆모습'); await drain()
    click('만들기 시작'); await drain()
    await vi.advanceTimersByTimeAsync(10001); await drain()
    expect(button('만들기 시작').props.disabled).toBe(false)
    expect(api.makerSend).not.toHaveBeenCalled()
    radio('쿼터뷰'); await drain()
    pending.resolve(ok ? saveGameMake(store(), 'side') : fail()); await drain()
    const quarterLabel = elements(tree).find((node) => node.type === 'label' && textOf(node).startsWith('쿼터뷰'))!
    expect(elements(quarterLabel).find((node) => node.type === 'input')?.props.checked).toBe(true)
    expect(getGameMake(store()).view).toBe('quarter')
    expect(api.makerSend).not.toHaveBeenCalled()
    click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
  it('main merges grid patches against the latest disk value, replaces array cells, and clears text', async () => {
    await mount('item')
    const first = saveCriteria(store(), 'asset_test', { grid: { cols: 24 }, mustKeep: [{ text: '帽子', color: null }] })
    expect(first.ok).toBe(true)
    expect(saveCriteria(store(), 'asset_test', { description: '', equipment: [], mustKeep: [] }).ok).toBe(true)
    expect(view().spec.criteria.grid.cols).toBe(24)
    expect(view().spec.criteria.mustKeep).toEqual([])
    expect(view().spec.criteria.description).toBe('')
    expect(saveCriteria(store(), 'asset_test', { palette: { file: null, colors: ['#112233', '#445566'] } }).ok).toBe(true)
    expect(view().spec.criteria.palette).toEqual({ file: null, colors: ['#112233', '#445566'] })
  })
  it('same-cell writes use last arrival, optional values clear, and invalid deletion leaves the file intact', async () => {
    await mount('item')
    expect(saveCriteria(store(), 'asset_test', { description: '첫 창' }).ok).toBe(true)
    expect(saveCriteria(store(), 'asset_test', { description: '둘째 창', artStyle: null }).ok).toBe(true)
    expect(view().spec.criteria.description).toBe('둘째 창')
    expect(view().spec.criteria.artStyle).toBeNull()
    const before = view().spec.criteria
    expect(saveCriteria(store(), 'asset_test', JSON.parse('{"grid":{"cols":null}}') as CriteriaPatch).ok).toBe(false)
    expect(view().spec.criteria).toEqual(before)
    expect(saveCriteria(store(), 'asset_test', { palette: { file: null, colors: [] } }).ok).toBe(true)
    expect(view().spec.criteria.palette.colors).toEqual([])
  })
  it('a deleted asset and a fresh mount do not inherit retained detail edits', async () => {
    await mount('item')
    change(tileInput(), '35')
    change(lastCriteriaDescription(), '지운 에셋의 미저장 기준')
    unmount(); rmSync(join(game, 'art/make/asset_test'), { recursive: true, force: true })
    draft = null
    await mount('item', false)
    expect(tileInput().props.value).toBe('16')
    expect(elements(tree).some((node) => node.props.value === '지운 에셋의 미저장 기준')).toBe(false)
  })
  it.each([true, false])('a late criteria response ok=%s preserves an edit made after the timeout', async (ok) => {
    await mount('item')
    vi.useFakeTimers(); vi.stubGlobal('window', { wb: api, setTimeout, clearTimeout })
    const pending = deferred<MakerActionResult>()
    api.makerSaveCriteria.mockReturnValueOnce(pending.promise)
    change(lastCriteriaDescription(), '늦은 기준'); click('만들기 시작'); await drain()
    await vi.advanceTimersByTimeAsync(10001); await drain()
    change(lastCriteriaDescription(), '새 기준')
    pending.resolve(ok ? saveCriteria(store(), 'asset_test', { description: '늦은 기준' }) : fail()); await drain()
    expect(lastCriteriaDescription().props.value).toBe('새 기준')
    click('만들기 시작'); await drain()
    expect(view().spec.criteria.description).toBe('새 기준')
    expect(api.makerSend).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
