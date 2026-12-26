import { MapGuide } from '../../src/renderer/assets/maker/MapSetup'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getGameMake, getMake, previewRequests, saveCriteria, saveGameMake, saveSetup, sendToAgent } from '../../src/main/maker/usecases'
import { RoomSettings } from '../../src/renderer/assets/home/RoomSettings'
import { NewAsset } from '../../src/renderer/assets/home/NewAsset'
import { DetailSettings } from '../../src/renderer/assets/home/DetailSettings'
import { CriteriaForm } from '../../src/renderer/assets/maker/CriteriaForm'
import type { FinishedMaterial } from '../../src/shared/maker/tileset'
import { KindPicker } from '../../src/renderer/assets/maker/KindPicker'
import { screenOf } from '../../src/renderer/assets/maker/kindScreens'
import { ART_STYLES } from '../../src/shared/maker/artStyles'
import type { AssetSetup, SpecStart } from '../../src/shared/maker/spec'
import type { Criteria, SpecOptions } from '../../src/shared/maker/files'
import type { CameraView, ReadyAssetKind } from '../../src/shared/maker/kinds'
import type { ChangedEvent, MakerActionResult, MakerView } from '../../src/shared/types'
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

const kinds = ['map'] as const
const expand = new Set<unknown>([NewAsset, RoomSettings, DetailSettings, CriteriaForm, KindPicker, MapGuide])
let game = '', draft: string | null = null
const opened = vi.fn(), back = vi.fn()
const NOW = '2026-11-15T00:00:00Z'
const store = () => createMakeStore(game)
const view = (): MakerView => ({ ...getMake(store(), 'asset_test', NOW)!, runCommands: { claude: '', codex: '', agy: '' } })
let onChanged: ((event: ChangedEvent) => void) | null = null
const api = {
  getAgentSettings: async (): Promise<AgentSettingsView> => ({ settings: DEFAULT_AGENT_SETTINGS, found: { claude: { path: null, problem: null }, codex: { path: null, problem: null }, agy: { path: null, problem: null } } }),
  onChanged: (fn: (event: ChangedEvent) => void) => {
    onChanged = fn
    return () => { onChanged = null }
  },
  makerDefaults: async () => ({ view: getGameMake(store()).view, tileSize: getGameMake(store()).tileSize ?? 16, artStyle: null, palette: { file: null, colors: ['#000000', '#ffffff', '#ff0000', '#00ff00'] }, outline: 'darkest', from: { kind: 'game' } }),
  makerPresets: async () => [], makerMaterials: async (): Promise<FinishedMaterial[]> => [], makerMapAssets: async () => ({ tilesets: [], props: [] }),
  makerStyleRefs: async () => [],
  makerGameSettings: async () => getGameMake(store()),
  makerSaveGameSettings: vi.fn(async (_id: string, camera: CameraView, size?: number) => saveGameMake(store(), camera, size)),
  makerGet: async () => view(),
  makerCreate: vi.fn(async (_id: string, char: string, spec: SpecStart, options?: SpecOptions) => createAsset(store(), char, spec, NOW, options)),
  makerSaveSetup: vi.fn(async (_id: string, char: string, spec: AssetSetup) => saveSetup(store(), char, spec)),
  makerSaveCriteria: vi.fn(async (_id: string, char: string, criteria: Criteria) => saveCriteria(store(), char, criteria)),
  makerSend: vi.fn(async (_id: string, char: string) => sendToAgent(store(), char, NOW)),
  makerPreviewRequests: vi.fn(async (_id: string, char: string) => previewRequests(store(), char))
}
const harness = createDraftHarness(() => createElement(NewAsset, { gameId: 'g', draft, onOpen: opened, onBack: back }), expand, hooks)
const { render, unmount, button, click, change, labeled, drain } = harness
function resize(size: [number, number], held = false): void {
  const grid = elements(harness.tree).find((node) => 'onSize' in node.props)
  if (!grid) throw new Error('missing the size grid')
  ;(grid.props.onSize as (size: [number, number], held: boolean) => void)(size, held)
  render()
}
async function mount(kind: ReadyAssetKind, saved = true): Promise<void> {
  render(); await drain()
  change(labeled('파일 ID'), 'asset_test'); change(labeled('설명'), '처음 설명')
  click('자세히 정하기')
  if (!saved) return
  click('초안으로 저장하고 자세히 정하기'); await drain()
  expect(view().spec.criteria.palette.colors).toHaveLength(4)
}
const { setKeep } = harness
const fail = (): MakerActionResult => ({ ok: false, problems: [{ field: 'file', message: '독립 테스트: 디스크 저장 실패' }] })

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'codex-final-')); draft = null
  hooks.instances.clear(); hooks.effects = []; hooks.dirty = false; vi.clearAllMocks()
  vi.stubGlobal('window', { wb: api, setTimeout, clearTimeout })
  vi.stubGlobal('requestAnimationFrame', () => 1)
})
afterEach(async () => { unmount(); for (let n = 0; n < 30; n++) await Promise.resolve(); vi.unstubAllGlobals(); rmSync(game, { recursive: true, force: true }) })

describe('final draft adversarial saves with actual persistence', () => {


  it.each(kinds)('%s: saves four-colour palette and immediate last criteria edit before start', async (kind) => {
    await mount(kind); setKeep('시작 직전 마지막 편집'); click('만들기 시작'); await drain()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('시작 직전 마지막 편집')
    expect(view().spec.criteria.palette.colors).toHaveLength(4)
    expect(opened).toHaveBeenCalledWith('asset_test')
  })
  it.each(['map'] as const)('%s: refuses to send after the last detail save failed', async (kind) => {
    await mount(kind); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('저장에 실패할 마지막 편집'); click('만들기 시작'); await drain()
    expect(api.makerSend, 'must not send a request made from the older criteria').not.toHaveBeenCalled()
    expect(textOf(harness.tree)).toContain('디스크 저장 실패')
  })
  it('does not preview old criteria when the last detail save failed', async () => {
    await mount('map'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('미저장 설명'); click('요청문 보기'); await drain()
    expect(api.makerPreviewRequests).not.toHaveBeenCalled()
  })
  it('a draft saved by 요청문 보기 keeps its file ID when the room is renamed before 만들기 시작 (W66e review 1)', async () => {
    const original = api.makerGet
    // The draft here is saved under its own file ID, not asset_test.
    Object.assign(api, { makerGet: async (_id: string, char: string) => ({ ...getMake(store(), char, NOW)!, runCommands: { claude: '', codex: '', agy: '' } }) as MakerView })
    const named = api as typeof api & { makerRename?: unknown }
    named.makerRename = vi.fn(async () => ({ ok: true }))
    try {
      render(); await drain()
      change(labeled('보이는 이름'), 'bell room'); change(labeled('설명'), '처음 설명')
      click('요청문 보기 · 작성 중으로 저장'); await drain()
      const saved = api.makerCreate.mock.calls[0]?.[1]
      expect(saved).toBe('bell_room')
      expect(labeled('파일 ID').props).toMatchObject({ value: 'bell_room', disabled: true })
      change(labeled('보이는 이름'), 'other hall')
      click('만들기 시작'); await drain()
      expect(api.makerSend).toHaveBeenCalledWith('g', 'bell_room')
      expect(opened).toHaveBeenCalledWith('bell_room')
    } finally {
      Object.assign(api, { makerGet: original })
      delete named.makerRename
    }
  })
  it('shows the requests in their own panel; 요청문 닫기 closes it', async () => {
    await mount('map'); click('요청문 보기'); await drain()
    expect(api.makerPreviewRequests).toHaveBeenCalled()
    const panel = (): Element | undefined => elements(harness.tree).find((node) => node.type === 'floating-panel' && node.props.id === 'new-asset-request')
    expect(panel()?.props.title).toBe('에이전트에게 보낼 요청문')
    expect(elements(panel()).some((node) => node.props['aria-label'] === '요청문')).toBe(true)
    click('요청문 닫기')
    expect(panel()).toBeUndefined()
  })
  it('persists edits made on a reopened draft even when the form immediately unmounts', async () => {
    await mount('map'); unmount(); draft = 'asset_test'; render(); await drain()
    change(labeled('설명'), '다시 연 뒤 고친 설명')
    click('팔레트 4색 · 바꾸기')
    const swatches = elements(harness.tree).find((node) => Array.isArray(node.props.colors) && 'onChange' in node.props)!
    ;(swatches.props.onChange as (colors: string[]) => void)(['#112233', '#445566']); render()
    click('그림체 지정 안 함 · 바꾸기'); change(labeled('그림체'), ART_STYLES[0].id)
    resize([48, 32])
    unmount()
    for (let n = 0; n < 40; n++) await Promise.resolve()
    expect(view().spec.criteria).toMatchObject({ description: '다시 연 뒤 고친 설명', artStyle: ART_STYLES[0].id,
      artStyleOverrides: {}, palette: { colors: ['#112233', '#445566'] } })
    expect(view().spec).toMatchObject({ map: { size: [48, 32] } })
    expect(api.makerSend).not.toHaveBeenCalled()
  })
  it('keeps new edits local until the first draft save and reports a failed write beside its field', async () => {
    await mount('map', false)
    expect(api.makerCreate).not.toHaveBeenCalled()
    expect(api.makerSaveCriteria).not.toHaveBeenCalled()
    click('초안으로 저장하고 자세히 정하기'); await drain()
    api.makerSaveCriteria.mockRejectedValueOnce(new Error('디스크 저장 실패'))
    change(labeled('설명'), '첫 수정'); await drain()
    const description = () => elements(harness.tree).find((node) => node.type === 'label'
      && elements(node).some((child) => child.props['aria-label'] === '설명'))
    expect(textOf(description())).toContain('설명을 저장하지 못했습니다. 디스크 저장 실패')
    expect(view().spec.criteria.description).toBe('처음 설명')
    change(labeled('설명'), '마지막 수정'); await drain()
    expect(textOf(description())).not.toContain('디스크 저장 실패')
    expect(view().spec.criteria.description).toBe('마지막 수정')
  })
  it('draws the new map dimensions, also while an edge is pulled, and saves them when it is let go', async () => {
    await mount('map')
    resize([8, 10]); await drain()
    const preview = elements(harness.tree).find((node) => node.type === 'svg' && node.props.role === 'img')
    expect(elements(preview).filter((node) => node.type === 'path')).toHaveLength(80)
    resize([9, 10], true); await drain()
    expect(elements(elements(harness.tree).find((node) => node.type === 'svg' && node.props.role === 'img')).filter((node) => node.type === 'path')).toHaveLength(90)
    expect(view().spec).toMatchObject({ map: { size: [8, 10] } })
  })
  it('flushes the last criteria edit on navigation unmount', async () => {
    await mount('map'); setKeep('다른 에셋으로 가기 직전'); unmount()
    for (let n = 0; n < 25; n++) await Promise.resolve()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('다른 에셋으로 가기 직전')
  })
  it.each(['map'] as const)('%s: immediate start waits for the game tile-size save', async (kind) => {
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
  it.each(['map'] as const)('%s: backend blocks odd quarter tile after an external game setting change', async (kind) => {
    await mount(kind, false); store().writeGame({ version: 1, view: 'quarter', tileSize: 17 })
    click('만들기 시작'); await drain()
    expect(api.makerSend).not.toHaveBeenCalled()
    expect(getMake(store(), 'asset_test', NOW)).toBeNull()
    expect(textOf(harness.tree)).toContain('짝수')
  })
  it.each(['map'] as const)('%s: invalid tile input cannot silently start with the previous valid value', async (kind) => {
    await mount(kind, false); change(labeled('한 칸 크기 (px)'), '0')
    ;(labeled('한 칸 크기 (px)').props.onBlur as () => void)(); await drain()
    expect(textOf(harness.tree)).toContain('8–64px')
    expect(button('만들기 시작').props.disabled).toBe(true)
  })
  it.each(kinds)('%s: draft roundtrip preserves style, palette and the settled game settings', async (kind) => {
    await mount(kind, false)
    click('그림체 지정 안 함 · 바꾸기')
    change(labeled('그림체'), ART_STYLES[0].id)
    const tiled = true
    if (tiled) {
      change(labeled('한 칸 크기 (px)'), '32')
      ;(labeled('한 칸 크기 (px)').props.onBlur as () => void)(); await drain()
    }
    {
      const quarter = elements(harness.tree).find((node) => node.type === 'label' && textOf(node).startsWith('쿼터뷰'))!
      ;(elements(quarter).find((node) => node.type === 'input')!.props.onChange as () => void)(); render(); await drain()
    }
    click('초안으로 저장하고 자세히 정하기'); await drain()
    expect(view().spec.criteria.artStyle).toBe(ART_STYLES[0].id)
    expect(view().spec.criteria.palette.colors).toHaveLength(4)
    if (tiled) {
      expect(getGameMake(store())).toMatchObject({ view: 'quarter', tileSize: 32 })
      expect((view().spec as unknown as Record<string, unknown>)[kind]).toMatchObject({ view: 'quarter', tileSize: 32 })
    }
  })
  it.each(['', ' ', '한글', 'two words', '../escape', 'UPPER', 'a'.repeat(33)])('single filename rejects %j before creating', async (name) => {
    await mount('map', false); change(labeled('파일 ID'), name)
    expect(button('만들기 시작').props.disabled).toBe(true)
    expect(api.makerCreate).not.toHaveBeenCalled()
  })
  it('turns a hyphen in the file ID into an underscore', async () => {
    await mount('map', false); change(labeled('파일 ID'), 'a-b')
    expect(labeled('파일 ID').props.value).toBe('a_b')
  })
})
