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
import { ArtStylePicker } from '../../src/renderer/assets/maker/ArtStylePicker'
import { MapGuide } from '../../src/renderer/assets/maker/MapSetup'
import { PropGuide } from '../../src/renderer/assets/maker/PropSetup'
import { TilesetGuide, TilesetMaterialInput } from '../../src/renderer/assets/maker/TilesetSetup'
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

const kinds = ['character', 'item', 'prop', 'material', 'tileset', 'map'] as const
const expand = new Set<unknown>([NewAsset, KindSettings, DetailSettings, CriteriaForm, KindPicker, ArtStylePicker, PropGuide, MapGuide, TilesetGuide, TilesetMaterialInput])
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
async function mount(kind: ReadyAssetKind, saved = true): Promise<void> {
  render(); await drain(); click(screenOf(kind).label)
  change(labeled('파일 ID'), 'asset_test'); change(labeled('설명'), '처음 설명')
  if (kind === 'tileset') { change(labeled('위 재질(땅) 설명'), '초록 풀'); change(labeled('아래 재질(빈 곳) 설명'), '갈색 흙') }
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
  it('shows the spider skeleton height and keeps the quarter-view reference at its own size', async () => {
    await mount('character', false)
    click('거미')
    expect(textOf(harness.tree)).toContain('뼈대 키 60px')
    expect(saveGameMake(store(), 'quarter', 24)).toEqual({ ok: true })
    onChanged?.({ gameId: 'g', scope: 'maker' })
    await drain()
    expect(textOf(harness.tree)).toContain('뼈대 키 60px')
    const reference = elements(harness.tree).find((element) => element.props.label === '쿼터뷰 참조 그림: 거미')
    expect(reference?.props.reference).toMatchObject({ width: 297, height: 153 })
  })

  it('uses newly saved game camera settings in an open character form', async () => {
    await mount('character', false)
    expect(labeled('팔다리를 따로 움직일 캐릭터').props.disabled).toBe(false)
    expect(saveGameMake(store(), 'quarter', 24)).toEqual({ ok: true })
    onChanged?.({ gameId: 'g', scope: 'maker' })
    await drain()
    expect(labeled('팔다리를 따로 움직일 캐릭터').props.disabled).toBe(true)
    click('팔다리 없음')
    click('만들기 시작'); await drain()
    expect(opened).toHaveBeenCalledWith('asset_test')
    expect(view().spec).toMatchObject({ skeleton: { from: { template: 'limbless' } }, parts: false, view: 'three-quarter' })
    expect(store().readManifest('asset_test')?.view).toBe('quarter')
  })

  it.each(kinds)('%s: saves four-colour palette and immediate last criteria edit before start', async (kind) => {
    await mount(kind); setKeep('시작 직전 마지막 편집'); click('만들기 시작'); await drain()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('시작 직전 마지막 편집')
    expect(view().spec.criteria.palette.colors).toHaveLength(4)
    expect(opened).toHaveBeenCalledWith('asset_test')
  })
  it.each(['item', 'prop', 'material', 'tileset', 'map'] as const)('%s: refuses to send after the last detail save failed', async (kind) => {
    await mount(kind); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('저장에 실패할 마지막 편집'); click('만들기 시작'); await drain()
    expect(api.makerSend, 'must not send a request made from the older criteria').not.toHaveBeenCalled()
    expect(textOf(harness.tree)).toContain('디스크 저장 실패')
  })
  it('does not preview old criteria when the last detail save failed', async () => {
    await mount('item'); api.makerSaveCriteria.mockResolvedValueOnce(fail())
    setKeep('미저장 설명'); click('요청문 보기'); await drain()
    expect(api.makerPreviewRequests).not.toHaveBeenCalled()
  })
  it('shows the requests in their own panel; 요청문 닫기 closes it', async () => {
    await mount('item'); click('요청문 보기'); await drain()
    expect(api.makerPreviewRequests).toHaveBeenCalled()
    const panel = (): Element | undefined => elements(harness.tree).find((node) => node.type === 'floating-panel' && node.props.id === 'new-asset-request')
    expect(panel()?.props.title).toBe('에이전트에게 보낼 요청문')
    expect(elements(panel()).some((node) => node.props['aria-label'] === '요청문')).toBe(true)
    click('요청문 닫기')
    expect(panel()).toBeUndefined()
  })
  it('preserves both pending criteria text and the new item grid when starting from an edited draft', async () => {
    await mount('item'); setKeep('기준과 크기를 함께 수정')
    const group = elements(harness.tree).find((node) => node.props['aria-label'] === '아이콘 크기' && node.props.role === 'radiogroup')!
    const labels = elements(group).filter((node) => node.type === 'label')
    const size48 = elements(labels.find((node) => textOf(node) === '48px')).find((node) => node.type === 'input')!
    ;(size48.props.onChange as () => void)(); render(); click('만들기 시작'); await drain()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('기준과 크기를 함께 수정')
    expect(view().spec.criteria.grid).toEqual({ cols: 48, rows: 48 })
  })
  it('persists edits made on a reopened draft even when the form immediately unmounts', async () => {
    await mount('item'); unmount(); draft = 'asset_test'; render(); await drain()
    change(labeled('설명'), '다시 연 뒤 고친 설명')
    click('팔레트 4색 · 바꾸기')
    const swatches = elements(harness.tree).find((node) => Array.isArray(node.props.colors) && 'onChange' in node.props)!
    ;(swatches.props.onChange as (colors: string[]) => void)(['#112233', '#445566']); render()
    click('그림체 지정 안 함 · 바꾸기'); change(labeled('그림체'), ART_STYLES[0].id)
    click('외곽선 1px · 바꾸기'); change(labeled('외곽선 없음'), 'none')
    change(labeled('48px'), '48')
    unmount()
    for (let n = 0; n < 40; n++) await Promise.resolve()
    expect(view().spec.criteria).toMatchObject({ description: '다시 연 뒤 고친 설명', artStyle: ART_STYLES[0].id,
      artStyleOverrides: {}, outline: 'none', palette: { colors: ['#112233', '#445566'] }, grid: { cols: 48, rows: 48 } })
    expect(view().spec).toMatchObject({ item: { size: 48 } })
    expect(api.makerSend).not.toHaveBeenCalled()
  })
  it('keeps new edits local until the first draft save and reports a failed write beside its field', async () => {
    await mount('item', false)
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
  it('updates the footprint drawing and preserves the last valid footprint on disk', async () => {
    await mount('prop')
    change(labeled('차지하는 칸 (가로)'), '2'); await drain()
    const preview = () => elements(harness.tree).find((node) => node.props['aria-label'] === '차지하는 칸과 바닥선')
    expect(preview()?.props.viewBox).toMatch(/^-1 -1 34 /)
    change(labeled('차지하는 칸 (가로)'), '0'); await drain()
    expect(textOf(harness.tree)).toContain('차지하는 칸은 1–8칸')
    expect(preview()).toBeUndefined()
    expect(button('만들기 시작').props.disabled).toBe(true)
    expect(view().spec).toMatchObject({ prop: { footprint: [2, 1] } })
  })
  it('shows the selected material tile and blocks matching sides', async () => {
    vi.spyOn(api, 'makerMaterials').mockResolvedValueOnce([
      { name: 'grass', displayName: '초록 풀', tileSize: 16, image: 'grass-swatch.png', colors: [] },
      { name: 'large', displayName: '큰 바위', tileSize: 32, image: 'large-swatch.png', colors: [] }
    ])
    await mount('tileset', false)
    expect(textOf(labeled('위 재질(땅)'))).toContain('초록 풀')
    expect(textOf(labeled('위 재질(땅)'))).not.toContain('큰 바위')
    change(labeled('위 재질(땅)'), 'grass')
    expect(elements(harness.tree).find((node) => node.props.alt === '위 재질(땅) 첫 타일')?.props.src).toBe('grass-swatch.png')
    expect(elements(harness.tree).some((node) => node.props['aria-label'] === '경계 견본')).toBe(true)
    change(labeled('아래 재질(빈 곳)'), 'grass')
    expect(textOf(harness.tree)).toContain('위와 아래에 서로 다른 재질')
    expect(button('만들기 시작').props.disabled).toBe(true)
    change(labeled('아래 재질(빈 곳)'), '')
    change(labeled('아래 재질(빈 곳) 설명'), '붉은 흙')
    expect(button('만들기 시작').props.disabled).toBe(false)
  })
  it('draws the new map dimensions and blocks sizes below eight', async () => {
    await mount('map')
    change(labeled('가로 칸'), '8'); change(labeled('세로 칸'), '10'); await drain()
    const preview = elements(harness.tree).find((node) => node.props['aria-label'] === '맵 칸 구성')
    expect(elements(preview).filter((node) => node.type === 'path')).toHaveLength(80)
    change(labeled('가로 칸'), '7'); await drain()
    expect(textOf(harness.tree)).toContain('가로·세로 8–128칸')
    expect(button('만들기 시작').props.disabled).toBe(true)
    expect(view().spec).toMatchObject({ map: { size: [8, 10] } })
  })
  it('flushes the last criteria edit on navigation unmount', async () => {
    await mount('item'); setKeep('다른 에셋으로 가기 직전'); unmount()
    for (let n = 0; n < 25; n++) await Promise.resolve()
    expect(view().spec.criteria.mustKeep[0]?.text).toBe('다른 에셋으로 가기 직전')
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
    await mount(kind, false); store().writeGame({ version: 1, view: 'quarter', tileSize: 17 })
    click('만들기 시작'); await drain()
    expect(api.makerSend).not.toHaveBeenCalled()
    expect(getMake(store(), 'asset_test', NOW)).toBeNull()
    expect(textOf(harness.tree)).toContain('짝수')
  })
  it.each(['prop', 'material', 'tileset', 'map'] as const)('%s: invalid tile input cannot silently start with the previous valid value', async (kind) => {
    await mount(kind, false); change(labeled('한 칸 크기 (px)'), '0')
    ;(labeled('한 칸 크기 (px)').props.onBlur as () => void)(); await drain()
    expect(textOf(harness.tree)).toContain('8–64px')
    expect(button('만들기 시작').props.disabled).toBe(true)
  })
  it.each(kinds)('%s: draft roundtrip preserves style, palette and the settled game settings', async (kind) => {
    await mount(kind, false)
    click('그림체 지정 안 함 · 바꾸기')
    change(labeled(kind === 'character' ? ART_STYLES[0].label : '그림체'), ART_STYLES[0].id)
    const tiled = kind !== 'character' && kind !== 'item'
    if (tiled) {
      change(labeled('한 칸 크기 (px)'), '32')
      ;(labeled('한 칸 크기 (px)').props.onBlur as () => void)(); await drain()
    }
    if (kind !== 'character') {
      const quarter = elements(harness.tree).find((node) => node.type === 'label' && textOf(node).startsWith('쿼터뷰'))!
      ;(elements(quarter).find((node) => node.type === 'input')!.props.onChange as () => void)(); render(); await drain()
    }
    click('초안으로 저장하고 자세히 정하기'); await drain()
    expect(view().spec.criteria.artStyle).toBe(ART_STYLES[0].id)
    expect(view().spec.criteria.palette.colors).toHaveLength(4)
    if (kind === 'item') expect(getGameMake(store()).view).toBe('quarter')
    if (tiled) {
      expect(getGameMake(store())).toMatchObject({ view: 'quarter', tileSize: 32 })
      expect((view().spec as unknown as Record<string, unknown>)[kind]).toMatchObject({ view: 'quarter', tileSize: 32 })
    }
  })
  it.each(['', ' ', '한글', 'two words', '../escape', 'UPPER', 'a'.repeat(33)])('single filename rejects %j before creating', async (name) => {
    await mount('item', false); change(labeled('파일 ID'), name)
    expect(button('만들기 시작').props.disabled).toBe(true)
    expect(api.makerCreate).not.toHaveBeenCalled()
  })
  it('turns a hyphen in the file ID into an underscore', async () => {
    await mount('item', false); change(labeled('파일 ID'), 'a-b')
    expect(labeled('파일 ID').props.value).toBe('a_b')
  })
})
