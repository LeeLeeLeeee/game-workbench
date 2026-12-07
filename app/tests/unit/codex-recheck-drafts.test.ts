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
import { TilesetMaterialInput } from '../../src/renderer/assets/maker/TilesetSetup'
import { screenOf } from '../../src/renderer/assets/maker/kindScreens'
import type { AssetSetup, SpecStart } from '../../src/shared/maker/spec'
import { ART_STYLES } from '../../src/shared/maker/artStyles'
import type { Criteria } from '../../src/shared/maker/files'
import type { CameraView, ReadyAssetKind } from '../../src/shared/maker/kinds'
import type { MakerActionResult, MakerView } from '../../src/shared/types'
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

const expand = new Set<unknown>([NewAsset, KindSettings, DetailSettings, CriteriaForm, KindPicker, TilesetMaterialInput])
let game = '', draft: string | null = null
const opened = vi.fn(), back = vi.fn()
const NOW = '2026-11-15T00:00:00Z'
const store = () => createMakeStore(game)
const view = (): MakerView => ({ ...getMake(store(), 'asset_test', NOW)!, runCommands: { claude: '', codex: '', agy: '' } })
const api = {
  getAgentSettings: async (): Promise<AgentSettingsView> => ({ settings: DEFAULT_AGENT_SETTINGS, found: { claude: { path: null, problem: null }, codex: { path: null, problem: null }, agy: { path: null, problem: null } } }),
  onChanged: () => () => undefined,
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
const harness = createDraftHarness(() => createElement(NewAsset, { gameId: 'g', draft, onOpen: opened, onBack: back }), expand, hooks)
const { render, unmount, button, click, change, labeled, drain } = harness
async function mount(kind: ReadyAssetKind, saved = true): Promise<void> {
  render(); await drain(); click(screenOf(kind).label)
  change(labeled('파일 ID'), 'asset_test'); change(labeled('설명'), '처음 설명')
  if (kind === 'tileset') { change(labeled('위 재질(땅) 설명'), '초록 풀'); change(labeled('아래 재질(빈 곳) 설명'), '갈색 흙') }
  click('자세히 정하기')
  if (!saved) return
  click('초안으로 저장하고 자세히 정하기'); await drain()
  expect(view().spec.criteria.palette.colors).toHaveLength(4)
}
const propSpec = () => { const spec = view().spec; if (!('prop' in spec)) throw new Error('not a prop'); return spec.prop }
const materialSpec = () => { const spec = view().spec; if (!('material' in spec)) throw new Error('not a material'); return spec.material }
const criteriaRoot = (): Element => elements(harness.tree).find((node) => node.props.className === 'mk-criteria')!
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
function radio(label: string, root: unknown = harness.tree): void {
  const target = elements(root).find((node) => node.type === 'label' && textOf(node).startsWith(label))
  const input = elements(target).find((node) => node.type === 'input')!
  ;(input.props.onChange as () => void)(); render()
}
const detailToggle = '자세히 정하기'

describe('recheck 1: save failure recovery and edit preservation', () => {
  it('retries a transient failed save when the user follows the message and presses start again', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('재시도할 편집'); click('만들기 시작'); await drain()
    expect(api.makerSend).not.toHaveBeenCalled()
    expect(keptText()).toBe('재시도할 편집')
    click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('재시도할 편집')
  })
  it('a new edit recovers from a failed save without reopening', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('실패'); click('만들기 시작'); await drain()
    setKeep('다시 편집'); click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('다시 편집')
  })
  it('folding and reopening after failure preserves the unsaved edit', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('잃으면 안 되는 편집'); click('만들기 시작'); await drain()
    click('자세히 정하기 접기'); click(detailToggle); await drain()
    expect(keptText()).toBe('잃으면 안 되는 편집')
  })
  it('자세히 정하기 opens in its own panel; closing the panel folds it like the toggle and keeps the unsaved edit', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('패널을 닫아도 남는 편집'); click('만들기 시작'); await drain()
    const panel = (): Element | undefined => elements(harness.tree).find((node) => node.type === 'floating-panel' && node.props.id === 'new-asset-detail')
    expect(panel()?.props.title).toBe('자세히 정하기')
    expect(elements(panel()).some((node) => node.props.className === 'mk-criteria')).toBe(true)
    ;(panel()!.props.onClose as () => void)(); render()
    expect(panel()).toBeUndefined()
    expect(button(detailToggle).props['aria-expanded']).toBe(false)
    click(detailToggle); await drain()
    expect(keptText()).toBe('패널을 닫아도 남는 편집')
  })
  it('reopening removes old failure state and allows a subsequent new edit', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('실패'); click('만들기 시작'); await drain()
    click('자세히 정하기 접기'); click(detailToggle); await drain()
    expect(textOf(harness.tree)).not.toContain('독립 테스트: 디스크 저장 실패')
    setKeep('복구'); click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
  })
  it('a pending save keeps actions disabled but leaves the editor and navigation usable', async () => {
    await mount('item'); const pending = deferred<MakerActionResult>()
    api.makerSaveCriteria.mockReturnValueOnce(pending.promise)
    setKeep('대기 중 편집'); click('만들기 시작'); await drain()
    expect(button('시작하는 중…').props.disabled).toBe(true)
    expect(button('요청문 보기').props.disabled).toBe(true)
    // The 화면 머리's back (2026-11-25: 에셋, a prop of ScreenHeader) is offered as always: no disabled state there.
    expect((elements(harness.tree).find((node) => node.type === 'header')?.props.back as { label: string } | undefined)?.label).toBe('에셋')
    expect(keptText()).toBe('대기 중 편집')
    expect(api.makerSend).not.toHaveBeenCalled()
    pending.resolve(fail()); await drain()
    expect(button('만들기 시작').props.disabled).toBe(false)
  })
})

describe('recheck 2: concurrent criteria edits', () => {
  it('preserves an external change to a field never touched in this form', async () => {
    await mount('item')
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, outline: 'none' }).ok).toBe(true)
    setKeep('내 설명'); await waitSave()
    expect(view().spec.criteria.outline).toBe('none')
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('내 설명')
  })
  it('preserves an external edit made between fetching the criteria and writing it', async () => {
    await mount('item'); const read = deferred<void>()
    api.makerGet.mockImplementationOnce(async () => { const snapshot = view(); await read.promise; return snapshot })
    setKeep('내 설명'); await waitSave()
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, outline: 'none' }).ok).toBe(true)
    read.resolve(); await drain()
    expect(view().spec.criteria.outline).toBe('none')
  })
  it('does not reclaim a previously saved field on a later unrelated edit', async () => {
    await mount('character'); setKeep('첫 저장'); await waitSave()
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, mustKeep: [{ text: '다른 창의 새 설명', color: '#000000' }] }).ok).toBe(true)
    change(labeled('가로 칸', criteriaRoot()), '64'); await waitSave()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('다른 창의 새 설명')
    expect(view().spec.criteria.grid.cols).toBe(64)
  })
  it('changing grid columns preserves externally changed grid rows', async () => {
    await mount('character')
    const saved = saveCriteria(store(), 'asset_test', { grid: { rows: 48 } })
    expect(saved).toEqual({ ok: true })
    change(labeled('가로 칸', criteriaRoot()), '64'); await waitSave()
    expect(view().spec.criteria.grid).toEqual({ cols: 64, rows: 48 })
  })
  it('the last explicit local edit wins when both windows change the same field', async () => {
    await mount('item'); setKeep('내 마지막 수정')
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, mustKeep: [{ text: '그 사이 외부 수정', color: null }] }).ok).toBe(true)
    await waitSave()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('내 마지막 수정')
  })
  it('clearing a style writes null and preserves other externally changed fields', async () => {
    await mount('item', false)
    click('그림체 지정 안 함 · 바꾸기')
    change(labeled('그림체'), ART_STYLES[0].id)
    click('초안으로 저장하고 자세히 정하기'); await drain()
    expect(view().spec.criteria.artStyle).toBe(ART_STYLES[0].id)
    expect(saveCriteria(store(), 'asset_test', { ...view().spec.criteria, outline: 'none' }).ok).toBe(true)
    change(labeled('그림체'), '')
    click('요청문 보기'); await drain()
    expect(view().spec.criteria.artStyle).toBeNull()
    expect(view().spec.criteria.outline).toBe('none')
  })
  it('serializes two criteria saves even when the first response is delayed', async () => {
    await mount('item'); const first = deferred<MakerActionResult>()
    api.makerSaveCriteria.mockImplementationOnce(() => first.promise)
    setKeep('첫 변경'); await waitSave()
    setKeep('두 번째 변경'); await waitSave()
    expect(api.makerSaveCriteria).toHaveBeenCalledTimes(2) // initial draft and first edit only
    first.resolve({ ok: true }); await drain()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('두 번째 변경')
  })
})

describe('recheck 4: game settings save ordering and creation', () => {
  for (const kind of ['prop', 'material', 'tileset', 'map'] as const) {
    it.each(['만들기 시작', '초안으로 저장하고 자세히 정하기', '요청문 보기'])(`${kind}: blocks %s after a fresh game settings save failure`, async (action) => {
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
    click('여러 개 한꺼번에 만들기')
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
      expect(button('요청문 보기').props.disabled).toBe(!valid)
      change(tileInput(), '16')
      expect(button('만들기 시작').props.disabled).toBe(false)
      expect(button('초안으로 저장하고 자세히 정하기').props.disabled).toBe(false)
      expect(button('요청문 보기').props.disabled).toBe(false)
    })
  }
  it.each(['character', 'item'] as const)('%s creation is unaffected by an invalid game tile size', async (kind) => {
    await mount('prop', false); change(tileInput(), '7')
    expect(button('만들기 시작').props.disabled).toBe(true)
    click(screenOf(kind).label)
    expect(() => tileInput()).toThrow('missing field')
    expect(button('만들기 시작').props.disabled).toBe(false)
    click('만들기 시작'); await drain()
    expect(api.makerSend).toHaveBeenCalledTimes(1)
  })
})


describe('2026-11-15: a setup or game edit that is not saved survives folding; a saved one is read anew', () => {
  const fold = async (): Promise<void> => { click('자세히 정하기 접기'); click(detailToggle); await drain() }
  it.each(['prop', 'material', 'tileset', 'map'] as const)('%s: a saved draft shows its fixed camera and tile size', async (kind) => {
    await mount(kind)
    expect(textOf(harness.tree)).toContain('이 초안의 시점')
    expect(() => tileInput()).toThrow('missing field')
    await fold()
    expect(textOf(harness.tree)).toContain('한 칸 크기 · 16px')
  })

  it('game: invalid and refused tile sizes survive folding; a saved draft keeps its tile size', async () => {
    await mount('prop', false)
    change(tileInput(), '7'); await fold()
    expect(tileInput().props.value).toBe('7')
    api.makerSaveGameSettings.mockResolvedValueOnce(fail())
    change(tileInput(), '32'); blurTile(); await drain()
    await fold()
    expect(tileInput().props.value).toBe('32')
    expect(textOf(harness.tree)).toContain('독립 테스트: 디스크 저장 실패')
    // 만들기 시작 sends the refused one again.
    click('만들기 시작'); await drain()
    expect(getGameMake(store()).tileSize).toBe(32)
    expect(saveGameMake(store(), 'side', 40).ok).toBe(true)
    await fold()
    expect(textOf(harness.tree)).toContain('한 칸 크기 · 32px')
    expect(() => tileInput()).toThrow('missing field')
  })
})
