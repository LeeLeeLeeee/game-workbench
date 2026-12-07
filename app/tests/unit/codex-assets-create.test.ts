import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isValidElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { createAsset, getMake, newAssetDefaults, saveCriteria, saveOptions, saveSetup, saveSkeleton, sendToAgent } from '../../src/main/maker/usecases'
import { NewAsset, parseLine } from '../../src/renderer/assets/home/NewAsset'
import type { AssetSetup, SpecStart } from '../../src/shared/maker/spec'
import type { Skeleton } from '../../src/shared/maker/skeleton3d'
import type { Criteria, ManifestFile, SpecOptions } from '../../src/shared/maker/files'
import type { MakerActionResult, MakerView, StyleRefOption } from '../../src/shared/types'
import { DEFAULT_AGENT_SETTINGS, type AgentSettingsView } from '../../src/shared/agents'

// Invoke the real component's handlers with deterministic React state/effects; persistence is real.
// This does not claim DOM, browser focus or screen-reader coverage.
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], effects: [] as (() => void)[], deps: new Map<number, readonly unknown[]>() }))
vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(),
  useId: () => 'test', useMemo: (fn: () => unknown) => fn(), useContext: (context: { _currentValue: unknown }) => context._currentValue, // no provider here: React gives the default
  useCallback: (fn: unknown) => fn,
  useRef: (initial: unknown) => { const at = hooks.cursor++; if (!(at in hooks.slots)) hooks.slots[at] = { current: initial }; return hooks.slots[at] },
  useState: (initial: unknown) => {
    const at = hooks.cursor++
    if (!(at in hooks.slots)) hooks.slots[at] = typeof initial === 'function' ? initial() : initial
    return [hooks.slots[at], (value: unknown) => { hooks.slots[at] = typeof value === 'function' ? value(hooks.slots[at]) : value }]
  },
  useEffect: (fn: () => void, deps: readonly unknown[]) => {
    const at = hooks.cursor++, old = hooks.deps.get(at)
    if (old && deps.every((value, i) => Object.is(value, old[i]))) return
    hooks.deps.set(at, deps); hooks.effects.push(fn)
  }
}))
// The sentences the screen moved into "?" (2026-11-25), the last ones given.
const help = vi.hoisted(() => ({ items: [] as readonly string[] }))
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Icon: 'i', FloatingPanel: 'floating-panel', Spinner: 'span', ScreenHeader: 'header', SidePanel: 'aside', SideSlotHost: 'div', useSideSlot: () => null,
  useScreenHelp: (given: { items: readonly string[] }) => { help.items = given.items } }))
// 에셋 관리 (2026-11-25): the draft's management menu; its hooks are not what these tests render.
vi.mock('../../src/renderer/assets/maker/MakerActions', () => ({ useMakerActions: () => ({ items: [], aseprite: null, dialog: null }) }))
vi.mock('../../src/renderer/ui/useAutoContinue', () => ({ useAutoContinue: () => true }))

const NOW = '2026-11-15T00:00:00Z'
const failure = (message: string): MakerActionResult => ({ ok: false, problems: [{ field: 'file', message }] })
let game = ''
const store = () => createMakeStore(game)
const view = (char: string): MakerView | null => {
  const made = getMake(store(), char, NOW)
  return made === null ? null : { ...made, runCommands: { claude: '', codex: '', agy: '' } }
}
const api = {
  getAgentSettings: async (): Promise<AgentSettingsView> => ({ settings: DEFAULT_AGENT_SETTINGS, found: { claude: { path: null, problem: null }, codex: { path: null, problem: null }, agy: { path: null, problem: null } } }),
  onChanged: vi.fn(() => () => undefined),
  makerDefaults: vi.fn(async () => ({ view: 'side', tileSize: 16, artStyle: null, palette: { file: null, colors: ['#000000', '#ffffff'] }, outline: 'darkest', from: { kind: 'game' } })),
  makerPresets: async () => [], makerMaterials: async () => [], makerMapAssets: async () => ({ tilesets: [], props: [] }),
  makerStyleRefs: vi.fn(async (): Promise<StyleRefOption[]> => []),
  makerSaveOptions: vi.fn(async (_game: string, char: string, options: SpecOptions) => saveOptions(store(), char, options)),
  makerCreate: vi.fn(async (_game: string, char: string, start: SpecStart, options?: SpecOptions) => createAsset(store(), char, start, NOW, options)),
  makerGet: vi.fn(async (_game: string, char: string) => view(char)),
  makerRename: vi.fn(async () => ({ ok: true } as const)),
  makerSaveSetup: vi.fn(async (_game: string, char: string, setup: AssetSetup) => saveSetup(store(), char, setup)),
  makerSaveSkeleton: vi.fn(async (_game: string, char: string, skeleton: Skeleton) => saveSkeleton(store(), char, skeleton)),
  makerSaveCriteria: vi.fn(async (_game: string, char: string, criteria: Criteria) => saveCriteria(store(), char, criteria)),
  makerSend: vi.fn(async (_game: string, char: string): Promise<MakerActionResult> => {
    const result = sendToAgent(store(), char, NOW)
    return result.ok ? { ...result, autoRun: { state: 'started' } } : result
  })
}
const opened = vi.fn()
type Element = ReactElement<Record<string, unknown>>
let tree: unknown
function render(): void {
  hooks.cursor = 0
  tree = NewAsset({ gameId: 'g', draft: null, onBack: () => undefined, onOpen: opened })
  for (const effect of hooks.effects.splice(0)) effect()
}
function elements(root: unknown): Element[] {
  if (Array.isArray(root)) return root.flatMap((child: unknown) => elements(child))
  if (!isValidElement<Record<string, unknown>>(root)) return []
  // 화면 머리 (ScreenHeader, mocked as <header>) holds its buttons in props (2026-11-25).
  return [root, ...elements(root.props.children), ...elements(root.props.actions), ...elements(root.props.primary)]
}
function textOf(root: unknown): string {
  if (Array.isArray(root)) return root.map(textOf).join('')
  if (isValidElement<Record<string, unknown>>(root)) return textOf(root.props.children)
  return typeof root === 'string' || typeof root === 'number' ? String(root) : ''
}
function button(label: string): Element {
  const found = elements(tree).find((e) => e.type === 'button' && (e.props['aria-label'] ?? textOf(e)) === label)
  if (!found) throw new Error(`missing button: ${label}`)
  return found
}
function click(label: string): void { (button(label).props.onClick as () => void)(); render() }
function fieldOf(label: string): Element {
  const nodes = elements(tree)
  const target = nodes.find((e) => e.type === 'label' && e.props.htmlFor && textOf(e) === label)
  const found = nodes.find((e) => e.props['aria-label'] === label || (target !== undefined && e.props.id === target.props.htmlFor))
  if (!found) throw new Error(`missing input: ${label}`)
  return found
}
function input(label: string, value: string): void {
  ;(fieldOf(label).props.onChange as (event: { target: { value: string } }) => void)({ target: { value } }); render()
}
const flush = async () => { for (let n = 0; n < 2_000; n++) await Promise.resolve(); render() }
async function mount(batch = false, lines = ''): Promise<void> {
  render(); await flush(); click('아이템')
  if (batch) { click('여러 개 한꺼번에 만들기'); input('한 줄에 하나씩', lines); return }
  input('파일 ID', 'potion'); input('설명', '빨간 물약')
}
async function start(label = '만들기 시작'): Promise<void> {
  expect(button(label).props.disabled).toBe(false)
  click(label); await flush()
}
beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'codex-assets-create-'))
  hooks.cursor = 0; hooks.slots = []; hooks.effects = []; hooks.deps.clear()
  vi.clearAllMocks()
  vi.stubGlobal('window', { wb: api })
})
afterEach(() => { rmSync(game, { recursive: true, force: true }); vi.unstubAllGlobals() })

it.each([
  ['side', '옆모습'],
  ['quarter', '쿼터뷰'],
  ['top-down', '탑다운']
])('keeps the %s game camera out of the character form', async (view, label) => {
  const defaults = await api.makerDefaults()
  api.makerDefaults.mockResolvedValueOnce({ ...defaults, view })
  render(); await flush()
  expect(textOf(tree)).not.toContain(`시점(${label})`)
})

describe('batch line parser boundaries', () => {
  it.each(['', ' ', 'aa:', 'aa:   ', 'aa'])('rejects %j', (line) => {
    expect(parseLine(line)).toHaveProperty('problem')
  })
  it('reads a name that is not a file ID as the visible name and makes the file ID from it', () => {
    expect(parseLine('Potion: 빨강')).toEqual({ char: 'potion', title: 'Potion', description: '빨강' })
    expect(parseLine('물약: 빨강')).toEqual({ char: 'mulyak', title: '물약', description: '빨강' })
    expect(parseLine(`${'a'.repeat(33)}: 빨강`)).toEqual({ char: 'a'.repeat(32), title: 'a'.repeat(33), description: '빨강' })
  })
  it('keeps parentheses and colons inside descriptions, trims fields and accepts a fullwidth colon', () => {
    expect(parseLine('  potion ( 물약 ) ： 빨강 (투명): 작은 병  ')).toEqual({ char: 'potion', title: '물약', description: '빨강 (투명): 작은 병' })
  })
  it('records that fullwidth parentheses stay in the visible name', () => {
    expect(parseLine('potion （물약）： 빨강')).toEqual({ char: 'potion_mulyak', title: 'potion （물약）', description: '빨강' })
  })
  it('handles a very long line without truncating or silently splitting it', () => {
    const description = '긴 설명: (물약) '.repeat(10_000)
    expect(parseLine(`potion: ${description}`)).toEqual({ char: 'potion', title: '', description: description.trim() })
  })
})

describe('single-button creation and batch failure recovery with real files', () => {
  it.each([false, true])('disables the start button while creation is pending (batch=%s)', async (batch) => {
    await mount(batch, 'potion: 빨간 물약')
    let finish: (() => void) | undefined
    api.makerCreate.mockImplementationOnce((_id, char, spec) => new Promise((resolve) => {
      finish = () => resolve(createAsset(store(), char, spec, NOW))
    }))
    const label = batch ? '1개 만들기 시작' : '만들기 시작'
    click(label)
    expect(button('시작하는 중…').props.disabled).toBe(true)
    // 2026-11-15 (final test #4): a start first waits for 자세히 정하기's saves (game tile size), so creation begins a few
    // microtasks after the click instead of in the same tick; what this checks (one creation while pending) is unchanged.
    for (let n = 0; n < 10; n++) await Promise.resolve()
    expect(api.makerCreate).toHaveBeenCalledTimes(1)
    finish!(); await flush()
    expect(api.makerCreate).toHaveBeenCalledTimes(1)
    expect(existsSync(join(game, 'art/make/potion/requests/manifest.json'))).toBe(true)
  })
  it('saves a request with no decisions and opens the asset after one click', async () => {
    await mount(); await start()
    expect(opened).toHaveBeenCalledWith('potion')
    expect(existsSync(join(game, 'art/make/potion/requests/manifest.json'))).toBe(true)
    const decisions = JSON.parse(readFileSync(join(game, 'art/make/potion/decisions.json'), 'utf8')) as { decisions: unknown[] }
    expect(decisions.decisions).toEqual([])
  })
  it.each(['create', 'criteria', 'send', 'setup'] as const)('recovers a returned %s failure on retry without duplicating the folder', async (phase) => {
    await mount()
    if (phase === 'create') api.makerCreate.mockResolvedValueOnce(failure('생성 실패'))
    if (phase === 'criteria' || phase === 'setup') api.makerSaveCriteria.mockResolvedValueOnce(failure('기준 저장 실패'))
    if (phase === 'send') api.makerSend.mockResolvedValueOnce(failure('요청 저장 실패'))
    await start()
    expect(opened).not.toHaveBeenCalled()
    expect(textOf(tree)).toContain('실패')
    if (phase === 'setup') {
      api.makerSaveSetup.mockResolvedValueOnce(failure('설정 저장 실패')); await start()
      expect(textOf(tree)).toContain('설정 저장 실패')
    }
    await start()
    expect(opened).toHaveBeenCalledWith('potion')
    expect(api.makerCreate).toHaveBeenCalledTimes(phase === 'create' ? 2 : 1)
  })
  it('resumes a created folder after an IPC read rejection rather than trying to create it again', async () => {
    await mount(); api.makerGet.mockRejectedValueOnce(new Error('읽기 연결 끊김'))
    await start(); expect(existsSync(join(game, 'art/make/potion/spec.json'))).toBe(true)
    await start()
    expect(opened).toHaveBeenCalledWith('potion')
  })
  it('shows the automatic launch failure on the single creation screen', async () => {
    await mount()
    api.makerSend.mockImplementationOnce(async (_id, char) => {
      const result = sendToAgent(store(), char, NOW)
      return result.ok ? { ...result, autoRun: { state: 'failed', message: '실행 파일이 없습니다' } } : result
    })
    await start()
    expect(textOf(tree)).toContain('실행 파일이 없습니다')
  })
  it('retries only the failed batch line after criteria saving failed; siblings still run', async () => {
    await mount(true, '\nfirst: 첫째\n\nsecond: 둘째\n')
    api.makerSaveCriteria.mockResolvedValueOnce(failure('디스크에 기준 저장 실패'))
    await start('2개 만들기 시작')
    expect(existsSync(join(game, 'art/make/first/spec.json'))).toBe(true)
    expect(existsSync(join(game, 'art/make/second/requests/manifest.json'))).toBe(true)
    await start('1개 만들기 시작')
    expect(existsSync(join(game, 'art/make/first/requests/manifest.json'))).toBe(true)
  })
  it('continues later batch entries after an IPC exception on one line', async () => {
    await mount(true, 'first: 첫째\nsecond: 둘째')
    api.makerSaveCriteria.mockRejectedValueOnce(new Error('IPC 저장 오류'))
    await start('2개 만들기 시작')
    expect(existsSync(join(game, 'art/make/second/requests/manifest.json'))).toBe(true)
  })
  it('locks the batch lines while they start and removes only the started lines afterwards', async () => {
    await mount(true, 'first: 첫째\nsecond: 둘째')
    const lock = () => elements(tree).find((e) => e.props.className === 'caption na-batch-lock')!
    expect(lock().props.style).toEqual({ visibility: 'hidden' })
    let finish: (() => void) | undefined
    api.makerCreate.mockImplementationOnce((_id, char, spec) => new Promise((resolve) => { finish = () => resolve(createAsset(store(), char, spec, NOW)) }))
    click('2개 만들기 시작')
    for (let n = 0; n < 10; n++) await Promise.resolve()
    render()
    const field = () => elements(tree).find((e) => e.props['aria-label'] === '한 줄에 하나씩')!
    expect(field().props.disabled).toBe(true)
    expect(lock().props.style).toEqual({ visibility: 'visible' })
    expect(textOf(lock())).toBe('만드는 중에는 목록을 고칠 수 없습니다')
    // A line typed at the top anyway (the box was editable before) is not one the start took.
    input('한 줄에 하나씩', 'third: 셋째\nfirst: 첫째\nsecond: 둘째')
    finish!(); await flush()
    expect(field().props.value).toBe('third: 셋째')
    expect(field().props.disabled).toBe(false)
  })
  it('locks the single name while the asset starts', async () => {
    await mount()
    api.makerCreate.mockImplementationOnce(() => new Promise(() => undefined))
    click('만들기 시작')
    for (let n = 0; n < 10; n++) await Promise.resolve()
    render()
    expect(fieldOf('파일 ID').props.disabled).toBe(true)
  })
  it('stops a duplicate line before starting and suggests another file ID', async () => {
    await mount(true, 'potion: 첫 설명\npotion: 다른 설명')
    expect(button('2개 만들기 시작').props.disabled).toBe(true)
    expect(textOf(tree)).toContain('이미 쓰는 ID입니다. 이 줄의 이름을 ‘potion_2’으로 바꿔 보세요.')
    expect(api.makerCreate).not.toHaveBeenCalled()
  })
  it('isolates an existing maker ID and still creates the other entry', async () => {
    createAsset(store(), 'existing', { kind: 'item', item: { size: 32, held: false } }, NOW)
    await mount(true, 'existing: 이미 있음\nsecond: 둘째'); await start('2개 만들기 시작')
    expect(textOf(tree)).toContain('이미')
    expect(existsSync(join(game, 'art/make/second/requests/manifest.json'))).toBe(true)
  })
  it('processes 100 valid lines, ignoring blanks, and never creates confirmations', async () => {
    await mount(true, Array.from({ length: 100 }, (_, n) => `item_${n}: 물약 ${n}`).join('\n\n'))
    await start('100개 만들기 시작')
    expect(api.makerCreate).toHaveBeenCalledTimes(100)
    expect(api.makerSend).toHaveBeenCalledTimes(100)
    expect(existsSync(join(game, 'art/make/item_99/requests/manifest.json'))).toBe(true)
  })
  it.each(['{broken', '{}', '{"version": 3, "kind": "item", "criteria": null}'])('skips malformed previous spec %s when choosing last-used defaults', (broken) => {
    mkdirSync(join(game, 'art/make/broken'), { recursive: true })
    writeFileSync(join(game, 'art/make/broken/spec.json'), broken)
    expect(newAssetDefaults(store(), null, (name) => name)).toMatchObject({ palette: null, from: null })
  })
})

describe('부위로 움직일 캐릭터 and 그림체 참고 (2026-11-17)', () => {
  // Each step's two lines (what the agent does, what I do) without their 에이전트 / 나 tags (2026-11-25).
  const steps = (): string[] => elements(elements(tree).find((e) => e.type === 'aside')).filter((e) => e.type === 'li')
    .map((li) => elements(li).filter((e) => e.props.className === 'na-who').map((e) => textOf((e.props.children as unknown[])[0])).join(' '))
  const moving = (): Element => elements(tree).find((e) => e.type === 'input' && e.props.type === 'checkbox')!
  const manifest = (char: string): string[] => (JSON.parse(readFileSync(join(game, `art/make/${char}/requests/manifest.json`), 'utf8')) as ManifestFile).steps.map((s) => s.id)
  async function character(): Promise<void> {
    render(); await flush(); click('캐릭터')
    input('파일 ID', 'hero'); input('설명', '초록 망토 기사')
  }
  it('a new character is off: two stages, the pixel picture puts it in the game, and its request stops at 04', async () => {
    await character()
    expect(moving().props.checked).toBe(false)
    expect(steps()).toEqual(['디자인 세 안을 한 장에 그립니다. 하나를 고릅니다.', '픽셀 그림으로 옮깁니다. 확정하면 게임에 들어갑니다.'])
    expect(textOf(tree)).toContain('내가 할 일 2번')
    await start()
    expect(api.makerCreate.mock.calls[0][3]).toEqual({ parts: false, view: 'side', styleRef: null, weapon: 'none', directions: null, legCount: null })
    expect(manifest('hero')).toEqual(['01-design', '02-pixel', '03-clean', '04-touch'])
  })
  it('sends the chosen 보는 방향, keeps a moving character to 옆모습, and warns when the description names another view', async () => {
    const radio = (view: string): Element => elements(tree).find((e) => e.type === 'input' && e.props.type === 'radio' && e.props.name === 'test-view' && elements(tree).some((l) => l.type === 'label' && elements(l.props.children).includes(e) && textOf(l) === view))!
    await character()
    input('설명', 'A knight seen from the front')
    expect(textOf(tree)).toContain('고른 방향은 옆모습인데 설명에 다른 방향(‘from the front’)이 적혀 있습니다.')
    ;(radio('3/4').props.onChange as () => void)(); render()
    expect(radio('3/4').props.checked).toBe(true)
    expect(textOf(tree)).not.toContain('고른 방향은')
    ;(moving().props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } }); render()
    expect([radio('옆모습').props.checked, radio('3/4').props.disabled]).toEqual([true, true])
    expect(help.items).toContain('부위로 움직일 캐릭터는 옆모습 뼈대로 움직이므로 옆모습으로 그립니다.')
    ;(moving().props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: false } }); render()
    await start()
    expect(api.makerCreate.mock.calls[0][3]).toEqual({ parts: false, view: 'three-quarter', styleRef: null, weapon: 'none', directions: null, legCount: null })
  })
  it('on, it adds 관절 and 부위 (four stages) and requests them', async () => {
    await character()
    ;(moving().props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } }); render()
    expect(steps()).toHaveLength(4)
    expect(steps()[3]).toBe('부위로 나눕니다. 확정하면 게임에 들어갑니다.')
    await start()
    expect(manifest('hero')).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-joints', '06-parts'])
  })
  it('the 그림체 참고 choice is sent with the new asset, for every kind', async () => {
    api.makerStyleRefs.mockResolvedValueOnce([{ name: 'knight', title: '기사', kind: 'character' }])
    await mount()
    const select = elements(tree).find((e) => e.props['aria-label'] === '그림체 참고')!
    expect(select.props.options).toEqual([{ value: '', label: '없음' }, { value: 'knight', label: '기사', detail: '캐릭터' }])
    ;(select.props.onChange as (value: string) => void)('knight'); render()
    click('만들기 시작'); await flush()
    expect(api.makerCreate.mock.calls[0][3]).toEqual({ styleRef: 'knight' })
  })
  it('a name is enough for a draft; 뼈대 편집 saves it and opens 자세히 정하기 at the editor (2026-11-22)', async () => {
    render(); await flush(); click('캐릭터')
    const kind = (): Element => elements(tree).find((e) => typeof e.props.onEditSkeleton !== 'undefined')!
    const detail = (): Element => elements(tree).find((e) => typeof e.props.onPrepare !== 'undefined')!
    // No name: both stay off and say why.
    expect(kind().props.editReason).toBe('이름을 적으면 뼈대 편집이 열립니다.')
    expect(detail().props.onPrepare).toBeNull()
    expect(detail().props.prepareReason).toBe('이름을 적으면 켜집니다.')
    input('파일 ID', 'hero')
    // No description yet: a draft can still be saved; starting still waits for one.
    expect(kind().props.editReason).toBeNull()
    expect(typeof detail().props.onPrepare).toBe('function')
    expect(button('만들기 시작').props.disabled).toBe(true)
    const before = detail().props.openTo
    ;(kind().props.onEditSkeleton as () => void)(); await flush()
    expect(existsSync(join(game, 'art/make/hero/spec.json'))).toBe(true)
    expect(detail().props.openTo).toBe((before as number) + 1)
    expect(detail().props.view).not.toBeNull()
  })
  it('a skeleton to fix turns 만들기 시작 off and says what, in Korean, each bone opening the editor (2026-11-22)', async () => {
    render(); await flush(); click('캐릭터')
    // 몸의 뼈대's 거미 card (KindSettings, given this callback)
    ;(elements(tree).find((e) => typeof e.props.onEditSkeleton !== 'undefined')!.props.update as (k: string, v: unknown) => void)('template', { kind: 'template', id: 'spider' }); render()
    input('파일 ID', 'hero'); input('설명', '거미 마왕')
    const detail = (): Element => elements(tree).find((e) => typeof e.props.onPrepare !== 'undefined')!
    ;(detail().props.onPrepare as () => void)(); await flush()
    // A foot pushed under the ground in the editor (spec.json as 자세히 정하기 saves it), read back by its onSaved.
    const file = join(game, 'art/make/hero/spec.json')
    const spec = JSON.parse(readFileSync(file, 'utf8')) as { skeleton: { bones: { name: string; tail: number[] }[] } }
    spec.skeleton.bones.find((b) => b.name === 'leg1_far_lo')!.tail[1] = -6
    writeFileSync(file, JSON.stringify(spec))
    ;(detail().props.onSaved as () => Promise<void>)(); await flush()
    expect(button('만들기 시작').props.disabled).toBe(true)
    const text = textOf(tree)
    expect(text).toContain('시작할 수 없습니다 · 뼈대에 고칠 것 1개')
    expect(text).not.toContain('leg1_far_lo')
    const before = detail().props.openTo as number
    click('먼 1번 다리 아래')
    expect([detail().props.openTo, detail().props.openBone]).toEqual([before + 1, 'leg1_far_lo'])
    expect(api.makerSend).not.toHaveBeenCalled()
    // The fix in the box itself: 발을 바닥에 붙이기 saves the draft grounded, and one 되돌리기 puts it back.
    const foot = (): number => (JSON.parse(readFileSync(file, 'utf8')) as typeof spec).skeleton.bones.find((b) => b.name === 'leg1_far_lo')!.tail[1]
    click('발을 바닥에 붙이기'); await flush()
    expect(foot()).toBe(0)
    expect(button('만들기 시작').props.disabled).toBe(false)
    expect(textOf(tree)).toContain('발을 바닥에 붙였습니다.')
    click('되돌리기'); await flush()
    expect(foot()).toBe(-6)
    expect(textOf(tree)).toContain('시작할 수 없습니다 · 뼈대에 고칠 것 1개')
    expect(textOf(tree)).not.toContain('발을 바닥에 붙였습니다.')
  })
  it('a refused start says so where the button is, never silently', async () => {
    api.makerSend.mockResolvedValueOnce(failure('요청을 저장할 수 없습니다.'))
    render(); await flush(); click('캐릭터')
    input('파일 ID', 'hero'); input('설명', '초록 망토 기사')
    click('만들기 시작'); await flush()
    expect(textOf(tree)).toContain('시작하지 못했습니다: 요청을 저장할 수 없습니다.')
  })
  it('a draft sends only a changed choice', async () => {
    await character()
    // 자세히 정하기's 초안으로 저장하고 자세히 정하기 (its own component, given this callback).
    ;(elements(tree).find((e) => typeof e.props.onPrepare === 'function')!.props.onPrepare as () => void)(); await flush()
    expect(existsSync(join(game, 'art/make/hero/spec.json'))).toBe(true)
    expect(api.makerSaveOptions).not.toHaveBeenCalled()
    ;(moving().props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } }); render()
    // 자세히 정하기 saved something meanwhile: the draft is read again, the unsaved choice stays.
    ;(elements(tree).find((e) => typeof e.props.onPrepare !== 'undefined')!.props.onSaved as () => Promise<void>)(); await flush()
    expect(moving().props.checked).toBe(true)
    await start()
    expect(api.makerSaveOptions).toHaveBeenCalledWith('g', 'hero', { parts: true, view: 'side', styleRef: null, weapon: undefined, directions: null, legCount: null })
    expect(manifest('hero')).toHaveLength(6)
  })
})
