import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getGameMake, getMake, previewRequests, saveCriteria, saveGameMake, saveSetup, sendToAgent } from '../../src/main/maker/usecases'
import { KindSettings } from '../../src/renderer/assets/home/KindSettings'
import { NewAsset } from '../../src/renderer/assets/home/NewAsset'
import { DetailSettings } from '../../src/renderer/assets/home/DetailSettings'
import { CriteriaForm } from '../../src/renderer/assets/maker/CriteriaForm'
import { KindPicker } from '../../src/renderer/assets/maker/KindPicker'
import { screenOf } from '../../src/renderer/assets/maker/kindScreens'
import type { AssetSetup, SpecStart } from '../../src/shared/maker/spec'
import type { CriteriaPatch } from '../../src/shared/maker/files'
import type { CameraView, ReadyAssetKind } from '../../src/shared/maker/kinds'
import type { MakerActionResult, MakerView, NewAssetDefaults } from '../../src/shared/types'
import type { ChangedEvent } from '../../src/shared/contracts/shell'
import { createDraftHarness, elements, textOf, type Element, type Instance, type Slot } from './draft-form-harness'
import { DEFAULT_AGENT_SETTINGS, type AgentSettingsView } from '../../src/shared/agents'

// Deterministic component lifecycle, including keyed remounts and effect cleanups.
// Actual component handlers and filesystem use cases run; this is not a DOM/focus test.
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
    useContext: (context: { _currentValue: unknown }) => context._currentValue, // no provider here: React gives the default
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
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Icon: 'i', FloatingPanel: 'floating-panel', Spinner: 'span', ScreenHeader: 'header', SidePanel: 'aside', SideSlotHost: 'div', useSideSlot: () => null, useScreenHelp: () => undefined }))
// 에셋 관리 (2026-11-25): the draft's management menu; its hooks are not what these tests render.
vi.mock('../../src/renderer/assets/maker/MakerActions', () => ({ useMakerActions: () => ({ items: [], aseprite: null, dialog: null }) }))
vi.mock('../../src/renderer/ui/useAutoContinue', () => ({ useAutoContinue: () => true }))

const expand = new Set<unknown>([NewAsset, KindSettings, DetailSettings, CriteriaForm, KindPicker])
let game = '', draft: string | null = null
const opened = vi.fn(), back = vi.fn()
const NOW = '2026-11-15T00:00:00Z'
const store = () => createMakeStore(game)
const view = (): MakerView => ({ ...getMake(store(), 'asset_test', NOW)!, runCommands: { claude: '', codex: '', agy: '' } })
const changeListeners = new Set<(event: ChangedEvent) => void>()
const api = {
  getAgentSettings: async (): Promise<AgentSettingsView> => ({ settings: DEFAULT_AGENT_SETTINGS, found: { claude: { path: null, problem: null }, codex: { path: null, problem: null }, agy: { path: null, problem: null } } }),
  onChanged: (listener: (event: ChangedEvent) => void) => {
    changeListeners.add(listener)
    return () => { changeListeners.delete(listener) }
  },
  makerDefaults: vi.fn(async (): Promise<NewAssetDefaults> => ({ view: getGameMake(store()).view, tileSize: getGameMake(store()).tileSize ?? 16, artStyle: null, palette: { file: null, colors: ['#000000', '#ffffff', '#ff0000', '#00ff00'] }, outline: 'darkest', from: { kind: 'game' } })),
  makerPickPalette: async () => ({ ok: true, file: 'mine.gpl', colors: ['#010101', '#f1f1f1'], copied: false }),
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
const harness = createDraftHarness(() => createElement(NewAsset, { gameId: 'g', draft, onOpen: opened, onBack: back }), expand, hooks)
const { render, unmount, button, click, change, labeled, drain } = harness
async function mount(kind: ReadyAssetKind, saved = true): Promise<void> {
  render(); await drain(); click(screenOf(kind).label)
  change(labeled('파일 ID'), 'asset_test'); change(labeled('설명'), '처음 설명')
  if (kind === 'tileset') { change(labeled('위 재질 설명'), '초록 풀'); change(labeled('아래 재질 설명'), '갈색 흙') }
  click('자세히 정하기')
  if (!saved) return
  click('초안으로 저장하고 자세히 정하기'); await drain()
  expect(view().spec.criteria.palette.colors).toHaveLength(4)
}
const { setKeep, keptText } = harness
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
  vi.stubGlobal('requestAnimationFrame', () => 1)
})
afterEach(async () => { vi.useRealTimers(); unmount(); for (let n = 0; n < 30; n++) await Promise.resolve(); vi.unstubAllGlobals(); rmSync(game, { recursive: true, force: true }) })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const tileInput = (): Element => labeled('한 칸 크기 (px)')
function radio(label: string, root: unknown = harness.tree): void {
  const target = elements(root).find((node) => node.type === 'label' && textOf(node).startsWith(label))
  const input = elements(target).find((node) => node.type === 'input')!
  ;(input.props.onChange as () => void)(); render()
}
const detailToggle = '자세히 정하기'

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
    const quarterLabel = elements(harness.tree).find((n) => n.type === 'label' && textOf(n).startsWith('쿼터뷰'))!
    expect(elements(quarterLabel).find((n) => n.type === 'input')?.props.checked).toBe(true)
  })
  it('preserves a typed game setting without a draft', async () => {
    await mount('prop', false)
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
    setKeep('遅い保存'); click('만들기 시작'); await drain()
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
    const quarterLabel = elements(harness.tree).find((node) => node.type === 'label' && textOf(node).startsWith('쿼터뷰'))!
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
    setKeep('지운 에셋의 미저장 기준')
    unmount(); rmSync(join(game, 'art/make/asset_test'), { recursive: true, force: true })
    draft = null
    await mount('item')
    expect(keptText()).toBeUndefined()
  })
  it.each([true, false])('a late criteria response ok=%s preserves an edit made after the timeout', async (ok) => {
    await mount('item')
    vi.useFakeTimers(); vi.stubGlobal('window', { wb: api, setTimeout, clearTimeout })
    const pending = deferred<MakerActionResult>()
    api.makerSaveCriteria.mockReturnValueOnce(pending.promise)
    setKeep('늦은 기준'); click('만들기 시작'); await drain()
    await vi.advanceTimersByTimeAsync(10001); await drain()
    setKeep('새 기준')
    pending.resolve(ok ? saveCriteria(store(), 'asset_test', { mustKeep: [{ text: '늦은 기준', color: null }] }) : fail()); await drain()
    expect(keptText()).toBe('새 기준')
    click('만들기 시작'); await drain()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('새 기준')
    expect(api.makerSend).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})


it('refreshes the game palette on a fresh open form and preserves a manually picked palette', async () => {
  const defaults = await api.makerDefaults()
  api.makerDefaults.mockResolvedValueOnce({ ...defaults, palette: null, from: null })
  render()
  await drain()
  click('캐릭터')
  change(labeled('파일 ID'), 'asset_test')
  change(labeled('설명'), '첫 캐릭터')
  expect(button('만들기 시작').props.disabled).toBe(true)
  const settingsChanged = () => changeListeners.forEach((fn) => fn({ gameId: 'g', scope: 'settings' }))
  settingsChanged()
  await drain()
  expect(button('게임 팔레트 4색 · 바꾸기')).toBeDefined()
  expect(button('만들기 시작').props.disabled).toBe(false)

  click('게임 팔레트 4색 · 바꾸기')
  click('팔레트 파일 고르기')
  await drain()
  settingsChanged()
  await drain()
  expect(button('팔레트 2색 · 바꾸기').props.title).toBe('mine.gpl')
})
