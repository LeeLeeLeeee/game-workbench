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
  makerGet: vi.fn(async () => view()),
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
const propSpec = () => { const spec = view().spec; if (!('prop' in spec)) throw new Error('not a prop'); return spec.prop }
const materialSpec = () => { const spec = view().spec; if (!('material' in spec)) throw new Error('not a material'); return spec.material }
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
afterEach(async () => { unmount(); for (let n = 0; n < 30; n++) await Promise.resolve(); vi.unstubAllGlobals(); rmSync(game, { recursive: true, force: true }) })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const waitSave = async (): Promise<void> => { await new Promise((done) => setTimeout(done, 450)); await drain() }
const tileInput = (): Element => labeled('한 칸 크기 (px)')
function blurTile(): void { (tileInput().props.onBlur as () => void)(); render() }
function radio(label: string, root: unknown = tree): void {
  const target = elements(root).find((node) => node.type === 'label' && textOf(node).startsWith(label))
  const input = elements(target).find((node) => node.type === 'input')!
  ;(input.props.onChange as () => void)(); render()
}
const detailToggle = '자세히 정하기 (뼈대와 자세 · 종류별 세부 값 · 기준 전체 · 게임 시점)'

describe('recheck 1: save failure recovery and edit preservation', () => {
  it('retries a transient failed save when the user follows the message and presses start again', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    change(lastCriteriaDescription(), '재시도할 편집'); click('만들기 시작'); await drain()
    expect(api.makerSend).not.toHaveBeenCalled()
    expect(lastCriteriaDescription().props.value).toBe('재시도할 편집')
    click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
    expect(view().spec.criteria.description).toBe('재시도할 편집')
  })
  it('a new edit recovers from a failed save without reopening', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    change(lastCriteriaDescription(), '실패'); click('만들기 시작'); await drain()
    change(lastCriteriaDescription(), '다시 편집'); click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
    expect(view().spec.criteria.description).toBe('다시 편집')
  })
  it('folding and reopening after failure preserves the unsaved edit', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    change(lastCriteriaDescription(), '잃으면 안 되는 편집'); click('만들기 시작'); await drain()
    click('자세히 정하기 접기'); click(detailToggle); await drain()
    expect(lastCriteriaDescription().props.value).toBe('잃으면 안 되는 편집')
  })
  it('자세히 정하기 opens in its own panel; closing the panel folds it like the toggle and keeps the unsaved edit', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    change(lastCriteriaDescription(), '패널을 닫아도 남는 편집'); click('만들기 시작'); await drain()
    const panel = (): Element | undefined => elements(tree).find((node) => node.type === 'floating-panel' && node.props.id === 'new-asset-detail')
    expect(panel()?.props.title).toBe('자세히 정하기')
    expect(elements(panel()).some((node) => node.props.className === 'mk-criteria')).toBe(true)
    ;(panel()!.props.onClose as () => void)(); render()
    expect(panel()).toBeUndefined()
    expect(button(detailToggle).props['aria-expanded']).toBe(false)
    click(detailToggle); await drain()
    expect(lastCriteriaDescription().props.value).toBe('패널을 닫아도 남는 편집')
  })
  it('reopening removes old failure state and allows a subsequent new edit', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    change(lastCriteriaDescription(), '실패'); click('만들기 시작'); await drain()
    click('자세히 정하기 접기'); click(detailToggle); await drain()
    expect(textOf(tree)).not.toContain('독립 테스트: 디스크 저장 실패')
    change(lastCriteriaDescription(), '복구'); click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
  })
  it('a pending save keeps actions disabled but leaves the editor and navigation usable', async () => {
    await mount('item'); const pending = deferred<MakerActionResult>()
    api.makerSaveCriteria.mockReturnValueOnce(pending.promise)
    change(lastCriteriaDescription(), '대기 중 편집'); click('만들기 시작'); await drain()
    expect(button('시작하는 중…').props.disabled).toBe(true)
    expect(button('에이전트에게 보낼 요청문 보기').props.disabled).toBe(true)
    expect(button('에셋으로 돌아가기').props.disabled).toBeUndefined()
    expect(lastCriteriaDescription().props.value).toBe('대기 중 편집')
    expect(api.makerSend).not.toHaveBeenCalled()
    pending.resolve(fail()); await drain()
    expect(button('만들기 시작').props.disabled).toBe(false)
  })
})

describe('recheck 2: concurrent criteria edits', () => {
  it('preserves an external change to a field never touched in this form', async () => {
    await mount('item')
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, outline: 'none' }).ok).toBe(true)
    change(lastCriteriaDescription(), '내 설명'); await waitSave()
    expect(view().spec.criteria.outline).toBe('none')
    expect(view().spec.criteria.description).toBe('내 설명')
  })
  it('preserves an external edit made between fetching the criteria and writing it', async () => {
    await mount('item'); const read = deferred<void>()
    api.makerGet.mockImplementationOnce(async () => { const snapshot = view(); await read.promise; return snapshot })
    change(lastCriteriaDescription(), '내 설명'); await waitSave()
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, outline: 'none' }).ok).toBe(true)
    read.resolve(); await drain()
    expect(view().spec.criteria.outline).toBe('none')
  })
  it('does not reclaim a previously saved field on a later unrelated edit', async () => {
    await mount('item'); change(lastCriteriaDescription(), '첫 저장'); await waitSave()
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, description: '다른 창의 새 설명' }).ok).toBe(true)
    radio('외곽선 없음', criteriaRoot()); await waitSave()
    expect(view().spec.criteria.description).toBe('다른 창의 새 설명')
    expect(view().spec.criteria.outline).toBe('none')
  })
  it('changing grid columns preserves externally changed grid rows', async () => {
    await mount('item')
    const base = view().spec.criteria
    expect(saveCriteria(store(), 'asset_test', { ...base, grid: { ...base.grid, rows: 48 } }).ok).toBe(true)
    change(labeled('가로 칸', criteriaRoot()), '64'); await waitSave()
    expect(view().spec.criteria.grid).toEqual({ cols: 64, rows: 48 })
  })
  it('the last explicit local edit wins when both windows change the same field', async () => {
    await mount('item'); change(lastCriteriaDescription(), '내 마지막 수정')
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, description: '그 사이 외부 수정' }).ok).toBe(true)
    await waitSave()
    expect(view().spec.criteria.description).toBe('내 마지막 수정')
  })
  it('clearing a style writes null and preserves other externally changed fields', async () => {
    await mount('item'); change(labeled('그림체', criteriaRoot()), ART_STYLES[0].id); await waitSave()
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, outline: 'none' }).ok).toBe(true)
    change(labeled('그림체', criteriaRoot()), ''); await waitSave()
    expect(view().spec.criteria.artStyle).toBeNull()
    expect(view().spec.criteria.outline).toBe('none')
  })
  it('serializes two criteria saves even when the first response is delayed', async () => {
    await mount('item'); const first = deferred<MakerActionResult>()
    api.makerSaveCriteria.mockImplementationOnce(() => first.promise)
    change(lastCriteriaDescription(), '첫 변경'); await waitSave()
    change(lastCriteriaDescription(), '두 번째 변경'); await waitSave()
    expect(api.makerSaveCriteria).toHaveBeenCalledTimes(2) // initial draft and first edit only
    first.resolve({ ok: true }); await drain()
    expect(view().spec.criteria.description).toBe('두 번째 변경')
  })
})

describe('recheck 4: game settings save ordering and creation', () => {
  for (const kind of ['prop', 'material', 'tileset', 'map'] as const) {
    it.each(['만들기 시작', '초안으로 저장하고 자세히 정하기', '에이전트에게 보낼 요청문 보기'])(`${kind}: blocks %s after a fresh game settings save failure`, async (action) => {
      await mount(kind, false); api.makerSaveGameSettings.mockResolvedValueOnce(fail())
      change(tileInput(), '32'); blurTile(); click(action); await drain()
      expect(api.makerCreate).not.toHaveBeenCalled()
      expect(api.makerSend).not.toHaveBeenCalled()
      expect(api.makerPreviewRequests).not.toHaveBeenCalled()
    })
  }
  it('switching to batch mode does not bypass a failed detail game save', async () => {
    // 2026-11-15: a start now sends a failed game save again even with 자세히 정하기 closed (codex-last-drafts), so the
    // retry fails here too; the start must still stop rather than make the batch without the game's tile size.
    await mount('prop', false); api.makerSaveGameSettings.mockResolvedValueOnce(fail()).mockResolvedValueOnce(fail())
    change(tileInput(), '32'); blurTile(); await drain()
    click('같은 기준으로 여러 개 한꺼번에 만들기 (이름과 설명만 다르게)')
    change(labeled('한 줄에 하나씩'), 'prop_one: 첫 프롭\nprop_two: 두 번째 프롭')
    click('2개 만들기 시작'); await drain()
    expect(api.makerSaveGameSettings).toHaveBeenCalledTimes(2)
    expect(api.makerCreate).not.toHaveBeenCalled()
    expect(api.makerSend).not.toHaveBeenCalled()
  })
  it('two tile edits wait for both replies and retain the latest disk value', async () => {
    await mount('prop', false)
    const first = deferred<void>(), second = deferred<void>()
    // Main's actual save handler writes synchronously. Delay replies, not disk writes.
    api.makerSaveGameSettings.mockImplementationOnce(async (id, camera, size) => { const result = await originalGameSave(id, camera, size); await first.promise; return result })
    api.makerSaveGameSettings.mockImplementationOnce(async (id, camera, size) => { const result = await originalGameSave(id, camera, size); await second.promise; return result })
    change(tileInput(), '32'); blurTile(); change(tileInput(), '48'); blurTile()
    click('만들기 시작'); await drain(); expect(api.makerCreate).not.toHaveBeenCalled()
    second.resolve(); await drain(); expect(api.makerCreate).not.toHaveBeenCalled()
    first.resolve(); await drain()
    expect(getGameMake(store()).tileSize).toBe(48)
    expect(propSpec().tileSize).toBe(48)
  })
  it('two view edits wait for both replies and retain the latest disk value', async () => {
    await mount('prop', false)
    const first = deferred<void>(), second = deferred<void>()
    api.makerSaveGameSettings.mockImplementationOnce(async (id, camera, size) => { const result = await originalGameSave(id, camera, size); await first.promise; return result })
    api.makerSaveGameSettings.mockImplementationOnce(async (id, camera, size) => { const result = await originalGameSave(id, camera, size); await second.promise; return result })
    radio('쿼터뷰'); radio('옆모습'); click('만들기 시작'); await drain()
    second.resolve(); await drain(); first.resolve(); await drain()
    expect(getGameMake(store()).view).toBe('side')
    expect(propSpec().view).toBe('side')
  })
  it('a successful view-only save does not hide an unsaved tile size failure', async () => {
    await mount('material', false); api.makerSaveGameSettings.mockResolvedValueOnce(fail())
    change(tileInput(), '32'); blurTile(); await drain()
    radio('쿼터뷰'); await drain(); click('만들기 시작'); await drain()
    // Either retry the unsaved size or keep creation blocked; silently using 16 is incorrect.
    if (api.makerCreate.mock.calls.length === 0) return
    expect.soft(getGameMake(store()).tileSize).toBe(32)
    expect.soft(materialSpec().tileSize).toBe(32)
  })
  it('failed view save followed by successful tile save is recoverable', async () => {
    await mount('prop', false); api.makerSaveGameSettings.mockResolvedValueOnce(fail())
    radio('쿼터뷰'); await drain()
    change(tileInput(), '32'); blurTile(); click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
    expect(propSpec().tileSize).toBe(32)
  })
  it('ordinary second click is disabled before a fresh creation finishes', async () => {
    await mount('prop', false); const pending = deferred<MakerActionResult>()
    api.makerCreate.mockImplementationOnce(() => pending.promise)
    click('만들기 시작'); await drain()
    expect(button('시작하는 중…').props.disabled).toBe(true)
    expect(api.makerCreate).toHaveBeenCalledTimes(1)
    pending.resolve(fail()); await drain()
  })
})

describe('recheck 6: tile size boundaries', () => {
  for (const kind of ['prop', 'material', 'tileset', 'map'] as const) {
    it.each(['7', '8', '64', '65', '', '8.5', '-1'])(`${kind}: boundary %j controls all three actions and recovers immediately`, async (value) => {
      await mount(kind, false); change(tileInput(), value)
      const valid = value === '8' || value === '64'
      expect(button('만들기 시작').props.disabled).toBe(!valid)
      expect(button('초안으로 저장하고 자세히 정하기').props.disabled).toBe(!valid)
      expect(button('에이전트에게 보낼 요청문 보기').props.disabled).toBe(!valid)
      change(tileInput(), '16')
      expect(button('만들기 시작').props.disabled).toBe(false)
      expect(button('초안으로 저장하고 자세히 정하기').props.disabled).toBe(false)
      expect(button('에이전트에게 보낼 요청문 보기').props.disabled).toBe(false)
    })
  }
  it.each(['character', 'item'] as const)('%s creation is unaffected by an invalid game tile size', async (kind) => {
    await mount(kind, false); change(tileInput(), '7')
    expect(button('만들기 시작').props.disabled).toBe(false)
    click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
  })
})


describe('2026-11-15: a setup or game edit that is not saved survives folding; a saved one is read anew', () => {
  const fold = async (): Promise<void> => { click('자세히 정하기 접기'); click(detailToggle); await drain() }
  const region = (name: string): Element => elements(tree).find((node) => node.props['aria-label'] === name && node.type === 'section')!
  const itemSize = (size: string): Element => {
    const group = elements(tree).find((node) => node.props['aria-label'] === '아이콘 크기' && node.props.className === 'mk-field')!
    return elements(elements(group).filter((node) => node.type === 'label').find((node) => textOf(node) === size)).find((node) => node.type === 'input')!
  }
  const pick = async (size: string): Promise<void> => { (itemSize(size).props.onChange as () => void)(); render(); await drain() }
  const itemSpec = () => { const spec = view().spec; if (!('item' in spec)) throw new Error('not an item'); return spec.item }

  it('item: a refused size stays with why and stops the start; once saved, the saved value is read again', async () => {
    await mount('item'); api.makerSaveSetup.mockResolvedValueOnce(fail())
    await pick('48px')
    await fold()
    expect(itemSize('48px').props.checked).toBe(true)
    expect(textOf(tree)).toContain('독립 테스트: 디스크 저장 실패')
    click('만들기 시작'); await drain()
    expect(api.makerSend).not.toHaveBeenCalled()
    await pick('32px')
    expect(itemSpec().size).toBe(32)
    // Changed on disk and read again (a 기준 save re-reads the asset): the saved value shows, not the kept one.
    expect(saveSetup(store(), 'asset_test', { kind: 'item', item: { size: 24, held: false } }).ok).toBe(true)
    change(lastCriteriaDescription(), '다시 읽기'); await waitSave()
    await fold()
    expect(itemSize('24px').props.checked).toBe(true)
    expect(textOf(tree)).not.toContain('디스크 저장 실패')
  })

  it('prop: a size it cannot save stays over the saved one until a valid one saves', async () => {
    await mount('prop')
    change(labeled('가로 칸 수', region('프롭 크기')), '9'); await drain()
    await fold()
    expect(labeled('가로 칸 수', region('프롭 크기')).props.value).toBe(9)
    expect(textOf(tree)).toContain('차지하는 칸은 1–8칸')
    change(labeled('가로 칸 수', region('프롭 크기')), '2'); await drain()
    expect(propSpec().footprint[0]).toBe(2)
    await fold()
    expect(labeled('가로 칸 수', region('프롭 크기')).props.value).toBe(2)
    expect(textOf(tree)).not.toContain('차지하는 칸은 1–8칸')
  })

  it('map: a refused size stays, while the description saved from 기준 since shows', async () => {
    await mount('map')
    const width = (): Element => labeled('가로 (칸)', region('맵 구성'))
    change(width(), '200'); await drain()
    expect(api.makerSaveSetup).toHaveBeenCalled()
    change(lastCriteriaDescription(), '기준에서 고친 맵 설명'); await waitSave()
    const description = elements(region('맵 구성')).find((node) => node.type === 'textarea')!
    expect(description.props.value).toBe(view().spec.criteria.description)
    expect(width().props.value).toBe(200)
    await fold()
    expect(width().props.value).toBe(200)
  })

  it('game: a typed tile size it cannot save and a refused one stay with why; a saved one is read again', async () => {
    await mount('prop', false)
    change(tileInput(), '7'); await fold()
    expect(tileInput().props.value).toBe('7')
    api.makerSaveGameSettings.mockResolvedValueOnce(fail())
    change(tileInput(), '32'); blurTile(); await drain()
    await fold()
    expect(tileInput().props.value).toBe('32')
    expect(textOf(tree)).toContain('독립 테스트: 디스크 저장 실패')
    // 만들기 시작 sends the refused one again.
    click('만들기 시작'); await drain()
    expect(getGameMake(store()).tileSize).toBe(32)
    expect(saveGameMake(store(), 'side', 40).ok).toBe(true)
    await fold()
    expect(tileInput().props.value).toBe('40')
  })
})
