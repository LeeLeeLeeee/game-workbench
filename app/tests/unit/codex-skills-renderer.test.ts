import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'
import type { AttemptView, ChangedEvent, CharacterRow, ExperimentView, GymItemView, PlayAssetList, PlaySaveResult } from '../../src/shared/types'
import type { PlayBundle } from '../../src/shared/playAssets'
import type { BugMemoEntry } from '../../src/shared/bugMemos'
import type { QueuePosition } from '../../src/shared/agents'
import type { SoundDetail } from '../../src/shared/sounds'

type Slot = { deps?: readonly unknown[]; value?: unknown; cleanup?: void | (() => void) }
const h = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], pending: [] as (() => void)[], updated: false,
  run: null as null | { state: string }, queued: null as QueuePosition | null, characters: {}, startWhy: null as string | null,
  owner: null as unknown, hooks: 0 }))
vi.mock('react', async (original) => {
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  return { ...await original<typeof import('react')>(),
    useState: (initial: unknown) => {
      const at = h.cursor++
      if (!(at in h.slots)) h.slots[at] = { value: typeof initial === 'function' ? (initial as () => unknown)() : initial }
      return [h.slots[at].value, (next: unknown) => {
        const value = typeof next === 'function' ? (next as (old: unknown) => unknown)(h.slots[at].value) : next
        if (!Object.is(value, h.slots[at].value)) h.updated = true
        h.slots[at].value = value
      }]
    },
    useRef: (initial: unknown) => {
      const at = h.cursor++
      h.slots[at] ??= { value: { current: initial } }
      return h.slots[at].value
    },
    useMemo: (make: () => unknown, deps: readonly unknown[]) => {
      const at = h.cursor++
      if (!same(h.slots[at]?.deps, deps)) h.slots[at] = { deps, value: make() }
      return h.slots[at].value
    },
    useCallback: (fn: unknown, deps: readonly unknown[]) => {
      const at = h.cursor++
      if (!same(h.slots[at]?.deps, deps)) h.slots[at] = { deps, value: fn }
      return h.slots[at].value
    },
    useId: () => 'test-id',
    // No providers here: useWb falls back to window.wb (WP-1.5 WorkbenchClientContext).
    useContext: () => null,
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
      const at = h.cursor++, old = h.slots[at]
      if (same(old?.deps, deps)) return
      h.pending.push(() => { old?.cleanup?.(); h.slots[at] = { deps, cleanup: effect() } })
    }
  }
})
vi.mock('../../src/renderer/control/appControl', () => ({ useUnsaved: () => undefined }))
vi.mock('../../src/renderer/ui/useAgentRun', () => ({ useAgentRun: () => h.run }))
vi.mock('../../src/renderer/todo/TodoContext', () => ({ useQueued: () => h.queued }))
// (2026-11-15, Claude) bundleDiff and useCharacters moved from the removed gym/ExperimentsPanel to skills/AttemptStage.
vi.mock('../../src/renderer/skills/AttemptStage', async (original) => ({ ...await original<typeof import('../../src/renderer/skills/AttemptStage')>(), useCharacters: () => h.characters }))
vi.mock('../../src/renderer/gym/StageView', () => ({ StageView: () => null }))
// (2차 V3) 할 일's experiment screen hands 실행 up to its 화면 머리; the agent settings it reads live in the app's context.
vi.mock('../../src/renderer/ui/AgentHandoff', async (original) => ({ ...await original<typeof import('../../src/renderer/ui/AgentHandoff')>(),
  useStartRun: () => ({ agent: 'claude', start: async () => h.startWhy }) }))
vi.mock('../../src/renderer/gym/NumberInput', () => ({ NumberInput: () => null }))
vi.mock('../../src/renderer/gym/playback', () => ({
  Playhead: class { seek() {} }, useHitSound: () => ({ play: vi.fn(), unlock: vi.fn() })
}))
import { newEffectLayer, newSkill, TEMPLATES, withEffectLayers } from '../../src/shared/playAssets'
import { RefinePanel, type RequestPlan } from '../../src/renderer/skills/RefinePanel'
import { SkillSheet } from '../../src/renderer/skills/SkillSheet'
import { ExperimentSheet } from '../../src/renderer/skills/ExperimentSheet'
import { EffectSheet } from '../../src/renderer/skills/EffectSheet'
import { bundleDiff, StagingReview, type StagingParts } from '../../src/renderer/skills/AttemptStage'
import { SoundPage } from '../../src/renderer/assets/sound/SoundPage'
import { BugMemoPanel } from '../../src/renderer/gym/BugMemoPanel'
import { GodotView } from '../../src/renderer/gym/SkillViews'
import { FloatingPanel, ReviewLayout } from '../../src/renderer/ui'
import { AgentHandoff } from '../../src/renderer/ui/AgentHandoff'

type Node = ReactElement<Record<string, unknown>>
let component: () => ReactNode, tree: ReactNode, view: ExperimentView, plays: PlayAssetList, base: PlayBundle
let changes: Set<(event: ChangedEvent) => void>, keys: Set<(event: KeyboardEvent) => void>
const wb = {
  getExperiment: vi.fn(), listExperiments: vi.fn(), getSettings: vi.fn(), listPlayAssets: vi.fn(), listCharacters: vi.fn(),
  onChanged: vi.fn(), setExperimentVerdict: vi.fn(), applyExperimentAttempt: vi.fn(), adoptExperimentAttempt: vi.fn(), saveExperimentRequest: vi.fn(),
  createExperiment: vi.fn(), saveSkill: vi.fn(), saveEffect: vi.fn(), importEffectSheet: vi.fn(), agentRunStop: vi.fn(),
  getSound: vi.fn(), saveSound: vi.fn(), gymBugList: vi.fn(), gymBugSave: vi.fn(), onGymProgress: vi.fn(),
  // (2차 V2) 이펙트 한 장 holds its bake itself: the 화면 머리 has Godot용 시트 굽기.
  effectBakeStatus: vi.fn(), bakeEffect: vi.fn()
}
function render(): ReactNode {
  for (let n = 0; n < 20; n++) {
    h.cursor = 0; h.pending = []; h.updated = false; tree = component()
    // React throws when one component's hook count changes between renders; this fake React does the same.
    if (h.owner === component && h.hooks !== h.cursor) throw new Error(`Rendered ${h.cursor > h.hooks ? 'more' : 'fewer'} hooks than during the previous render`)
    h.owner = component; h.hooks = h.cursor
    for (const effect of h.pending) effect()
    if (!h.updated) return tree
  }
  throw new Error('render did not settle')
}
async function flush(): Promise<void> { for (let n = 0; n < 8; n++) await Promise.resolve(); render() }
// (2026-11-25, ux-redesign U3) The sheet is a ReviewLayout: its head, stage and side panel are props, not children.
const SLOTS = ['head', 'view', 'stage', 'read', 'side', 'sideHead', 'overlay', 'actions', 'primary'] as const
const inside = (element: Node): ReactNode[] => [element.props.children ?? null, ...SLOTS.map((slot) => (element.props[slot] ?? null) as ReactNode)] as ReactNode[]
function nodes(node: ReactNode = tree): Node[] {
  if (Array.isArray(node)) return node.flatMap((child) => nodes(child ?? null))
  if (typeof node !== 'object' || node === null || !('props' in node)) return []
  const element = node as Node
  return [element, ...nodes(inside(element))]
}
function text(node: ReactNode = tree): string {
  if (Array.isArray(node)) return node.map((child) => text(child ?? null)).join('')
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (node && typeof node === 'object' && 'props' in node) return text(inside(node as Node))
  return ''
}
function find(label: string): Node {
  const found = nodes().find((node) => typeof node.props.onClick === 'function' && text(node).includes(label))
  if (!found) throw new Error(`missing button ${label}`)
  return found
}
const click = (label: string) => (find(label).props.onClick as () => void)()
const input = () => nodes().find((node) => node.type === 'input' && node.props.id === 'test-id-more')!
function type(value: string): void { (input().props.onChange as (event: unknown) => void)({ target: { value } }); render() }
function enter(composing = false): void { (input().props.onKeyDown as (event: unknown) => void)({ key: 'Enter', nativeEvent: { isComposing: composing }, preventDefault: vi.fn() }) }
function attempt(id: string, bundle: PlayBundle, state: AttemptView['state'] = 'review'): AttemptView {
  return { record: { id, n: Number(id.slice(1)), createdAt: '2026-11-15T00:00:00Z', from: null, summary: `request-${id}`, rejected: null, feedback: [] },
    input: null, agent: null, result: { version: 1, experiment: 'exp-1', attempt: id, inputHash: 'hash', summary: `result-${id}`, changes: [], bundle, files: [], savedAt: '2026-11-15T00:00:00Z' },
    resultProblem: null, changedFiles: [], runsAfter: [], state, adoptBlock: null, dir: '', commands: { codex: '', claude: '', agy: '', prompt: '' } }
}
function refine(): void { component = () => RefinePanel({ gameId: 'g', view, plan: () => ({ experiment: 'exp-1', from: 'a1' }), onChanged: vi.fn(), decision: true }); render() }
async function sheet(): Promise<void> {
  component = () => SkillSheet({ gameId: 'g', entry: plays.skills[0], plays, characters: [], onOpenSettings: vi.fn() })
  render(); await flush()
}
function plan(): RequestPlan { return (nodes().find((node) => node.type === RefinePanel)!.props.plan as () => RequestPlan)() }
class ElementStub { isContentEditable = false; constructor(public tagName: string) {} }
function press(tag: string, extra: Partial<KeyboardEvent> = {}): void {
  const event = { key: 'Enter', code: 'Enter', target: new ElementStub(tag), isComposing: false, repeat: false, preventDefault: vi.fn(), ...extra }
  for (const listener of keys) listener(event as unknown as KeyboardEvent)
}
beforeEach(() => {
  vi.useFakeTimers(); h.cursor = 0; h.slots = []; h.pending = []; h.run = null; h.queued = null; h.startWhy = null; changes = new Set(); keys = new Set()
  base = { skill: newSkill('skill-1', '시험', 'hero', 'idle', 8, 3, 'melee'), effects: [{ version: 1, id: 'effect-1', name: '고리', description: '', ...TEMPLATES.ring }] }
  base.skill.effects = [{ effect: 'effect-1', at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }]
  const proposed = structuredClone(base); proposed.skill.staging.hitstop = 130
  view = { experiment: { version: 1, id: 'exp-1', name: '실험', kind: 'staging', target: { skill: 'skill-1', scene: null, label: '시험' }, archived: false,
    createdAt: '', updatedAt: '', start: { staging: { bundle: structuredClone(base), conditions: { target: { name: 'target', motion: 'idle', facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 4172 }, files: [] }, logic: null },
    adopted: null, adoptions: [], importedFrom: null, attempts: [] }, attempts: [attempt('a1', proposed)] }
  plays = { skills: [{ id: base.skill.id, dir: '', skill: base.skill, problem: null, missing: [] }], effects: base.effects.map((effect) => ({ id: effect.id, dir: '', effect, problem: null, sheetImage: null, aseprite: null, usedBy: [] })) }
  for (const mock of Object.values(wb)) mock.mockReset()
  wb.getExperiment.mockImplementation(async () => view)
  wb.listExperiments.mockResolvedValue([{ id: 'exp-1', kind: 'staging', skill: 'skill-1', archived: false, updatedAt: '' }])
  wb.getSettings.mockResolvedValue({ godotPath: null, godotPathExists: false })
  wb.effectBakeStatus.mockResolvedValue({ latest: null, matches: false })
  wb.listPlayAssets.mockImplementation(async () => plays); wb.listCharacters.mockResolvedValue({ characters: [] })
  wb.onChanged.mockImplementation((listener: (event: ChangedEvent) => void) => { changes.add(listener); return () => changes.delete(listener) })
  wb.onGymProgress.mockReturnValue(() => undefined); wb.gymBugList.mockResolvedValue([])
  for (const name of ['setExperimentVerdict', 'applyExperimentAttempt', 'adoptExperimentAttempt', 'saveExperimentRequest', 'createExperiment', 'saveSkill', 'saveEffect', 'agentRunStop'] as const) wb[name].mockResolvedValue({ ok: true, id: 'saved' })
  vi.stubGlobal('HTMLElement', ElementStub)
  vi.stubGlobal('document', { getElementById: () => ({ focus: vi.fn() }) })
  vi.stubGlobal('window', { wb, addEventListener: (name: string, listener: (e: KeyboardEvent) => void) => { if (name === 'keydown') keys.add(listener) },
    removeEventListener: (name: string, listener: (e: KeyboardEvent) => void) => { if (name === 'keydown') keys.delete(listener) } })
})
afterEach(() => { for (const slot of h.slots) slot.cleanup?.(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('sound and bug memo edits during asynchronous work', () => {
  const field = (label: string) => nodes().find((node) => node.props['aria-label'] === label)!
  const change = (label: string, value: string): void => { (field(label).props.onChange as (event: unknown) => void)({ target: { value } }); render() }
  const loop = () => nodes().find((node) => node.type === 'input' && node.props.type === 'checkbox')!
  const sound: SoundDetail = { id: 'sound-1', dir: '', sound: { version: 1, id: 'sound-1', name: '타격', file: 'source.wav', loop: false }, audio: null, problem: '소리 파일이 없습니다' }
  async function soundPage(): Promise<void> {
    wb.getSound.mockImplementation(async () => structuredClone(sound))
    component = () => SoundPage({ gameId: 'g', id: 'sound-1', onBack: vi.fn() }); render(); await flush()
  }
  const refreshSound = async (): Promise<void> => { for (const listener of changes) listener({ gameId: 'g', scope: 'assets' }); await flush() }
  it('keeps an edited sound name and loop choice after an asset refresh', async () => {
    await soundPage(); change('소리 이름', '작성 중')
    ;(loop().props.onChange as (event: unknown) => void)({ target: { checked: true } }); render()
    await refreshSound()
    expect(field('소리 이름').props.value).toBe('작성 중'); expect(loop().props.checked).toBe(true)
  })
  it('merges external sound changes only into fields that are not being edited', async () => {
    await soundPage(); change('소리 이름', '작성 중')
    wb.getSound.mockResolvedValue({ ...sound, sound: { ...sound.sound!, name: '외부 이름', loop: true } })
    await refreshSound()
    expect(field('소리 이름').props.value).toBe('작성 중'); expect(loop().props.checked).toBe(true)
  })
  async function pendingMemo(): Promise<(value: PlaySaveResult) => void> {
    const entry: BugMemoEntry = { id: 'bug-old', memo: { version: 1, id: 'bug-old', item: 'coyote_time', input: null, expected: '기존 메모', actual: '기존 문제', state: 'open', createdAt: '', updatedAt: '' }, problem: null, verifyBlock: null, latestOutcome: null }
    wb.gymBugList.mockResolvedValue([entry])
    let complete: (value: PlaySaveResult) => void = () => undefined
    wb.gymBugSave.mockImplementation(() => new Promise<PlaySaveResult>((resolve) => { complete = resolve }))
    const onSelect = vi.fn()
    const gymView: GymItemView = {
      name: 'coyote_time', gameName: '시험', expect: null, scenePath: '', headerLine: [], usesInput: false, hasJudge: false,
      statusLine: { badge: null, sentence: '', sub: null, primary: null, playDisabledReason: null, runDisabledReason: null },
      showCards: true, savedInputs: [], session: null, result: null, history: [], config: { expanded: false, summary: [], rows: [] }, running: null
    }
    component = () => BugMemoPanel({ gameId: 'g', view: gymView, start: null, onSelect, onReplay: vi.fn() })
    render(); await flush(); click('버그 메모 추가'); render()
    change('기대했던 결과', '저장할 기대'); change('실제로 일어난 일', '저장할 문제'); click('메모 저장'); render()
    return complete
  }
  it('edits the memo in its floating panel, whose close is the same as 닫기', async () => {
    await pendingMemo()
    const panel = nodes().find((node) => node.type === FloatingPanel)!
    expect(panel.props).toMatchObject({ id: 'gym-bug-memo', title: '버그 메모' })
    expect(nodes(panel.props.children as ReactNode).some((node) => node.props['aria-label'] === '기대했던 결과')).toBe(true)
    ;(panel.props.onClose as () => void)(); render()
    expect(nodes().some((node) => node.type === FloatingPanel)).toBe(false)
  })
  it('keeps text entered while a memo save is pending', async () => {
    const complete = await pendingMemo(); change('기대했던 결과', '그 뒤에 입력한 내용')
    complete({ ok: true, id: 'bug-new' }); await flush()
    expect(field('기대했던 결과').props.value).toBe('그 뒤에 입력한 내용')
  })
  it.each(['choose', 'close', 'new'])('does not replace the current memo editor after saving another memo: %s', async (action) => {
    const complete = await pendingMemo()
    click(action === 'choose' ? '기존 메모' : action === 'close' ? '닫기' : '버그 메모 추가'); render()
    complete({ ok: true, id: 'bug-new' }); await flush()
    expect(field('기대했던 결과')?.props.value).toBe(action === 'choose' ? '기존 메모' : action === 'close' ? undefined : '')
  })
  it.each([[null, false], ['다시 검사한 뒤 확인하세요', true]] as const)('고침 확인 follows the main-side block %s', async (verifyBlock, disabled) => {
    const entry: BugMemoEntry = { id: 'bug-old', memo: { version: 1, id: 'bug-old', item: 'coyote_time', input: null, expected: '기존 메모', actual: '기존 문제', state: 'open', createdAt: '', updatedAt: '' }, problem: null, verifyBlock, latestOutcome: 'pass' }
    wb.gymBugList.mockResolvedValue([entry])
    const gymView: GymItemView = {
      name: 'coyote_time', gameName: '시험', expect: null, scenePath: '', headerLine: [], usesInput: false, hasJudge: true,
      statusLine: { badge: null, sentence: '', sub: null, primary: null, playDisabledReason: null, runDisabledReason: null },
      showCards: true, savedInputs: [], session: null, result: null, history: [], config: { expanded: false, summary: [], rows: [] }, running: null
    }
    component = () => BugMemoPanel({ gameId: 'g', view: gymView, start: null, onSelect: vi.fn(), onReplay: vi.fn() })
    render(); await flush(); click('기존 메모'); render()
    expect(Boolean(find('고침 확인').props.disabled)).toBe(disabled)
  })
})

describe('independent request base selection', () => {
  it('uses the latest matching non-rejected result among several attempts', async () => {
    view.attempts = [attempt('a1', structuredClone(base), 'adopted'), attempt('a2', structuredClone(base), 'adopted'), attempt('a3', view.attempts[0].result!.bundle!, 'rejected')]
    view.attempts[2].record.rejected = { reason: 'no', at: '' }
    await sheet(); expect(plan()).toEqual({ experiment: 'exp-1', from: 'a2' })
  })
  it('uses the start when no result matches it', async () => { view.attempts[0].state = 'adopted'; await sheet(); expect(plan()).toEqual({ experiment: 'exp-1', from: null }) })
  it('starts a new experiment from manually changed current values', async () => {
    view.attempts[0].state = 'adopted'; plays.skills[0].skill = { ...base.skill, damage: 7 }
    await sheet(); expect(plan()).toHaveProperty('create.staging.bundle.skill.damage', 7)
  })
  it('does not ignore current edits just because an old review proposal exists', async () => {
    plays.skills[0].skill = { ...base.skill, damage: 7 }
    // (2026-11-15, Claude) 다시 요청 refines the pending proposal, and 확정 now merges: a value edited by hand after the
    // proposal (damage 7) stays unless the agent changed it too (codex-skills-adoption "preserves a manually saved
    // field"). So the edit is not ignored though the request builds on the proposal, and the panel says so.
    await sheet(); expect(plan()).toEqual({ experiment: 'exp-1', from: 'a1' })
    expect(nodes().find((node) => node.type === RefinePanel)!.props.basis).toContain('내가 고친 값은 확정해도 남습니다')
  })
  it('treats different object key order as the same value', async () => {
    const reordered = structuredClone(base)
    reordered.skill = Object.fromEntries(Object.entries(reordered.skill).reverse()) as PlayBundle['skill']
    view.attempts = [attempt('a1', reordered, 'adopted')]
    await sheet(); expect(plan()).toEqual({ experiment: 'exp-1', from: 'a1' })
  })
  it('does not split numerically equivalent decimal inputs into a new experiment', async () => {
    const matching = structuredClone(base); matching.skill.effects[0].scale = 0.1 + 0.2
    view.experiment.start.staging!.bundle.skill.effects[0].scale = 0.4
    plays.skills[0].skill!.effects[0].scale = 0.3
    view.attempts = [attempt('a1', matching, 'adopted')]
    await sheet(); expect(plan()).toEqual({ experiment: 'exp-1', from: 'a1' })
  })
  it('blocks a request while a direct edit has not saved', async () => {
    await sheet(); click('피해와 재사용'); render()
    const fields = nodes().find((node) => typeof node.props.set === 'function' && 'draft' in node.props)!
    ;(fields.props.set as (patch: unknown) => void)({ damage: 7 }); render()
    expect(plan()).toHaveProperty('blocked')
  })
  it('does not overwrite an external file edit that arrived while the draft was dirty', async () => {
    await sheet(); click('피해와 재사용'); render()
    const fields = nodes().find((node) => typeof node.props.set === 'function' && 'draft' in node.props)!
    ;(fields.props.set as (patch: unknown) => void)({ damage: 7 }); render()
    plays = { ...plays, skills: [{ ...plays.skills[0], skill: { ...base.skill, cooldownMs: 888 } }] }
    render(); await vi.advanceTimersByTimeAsync(400)
    expect(wb.saveSkill).toHaveBeenCalledWith('g', expect.objectContaining({ damage: 7, cooldownMs: 888 }))
  })
})

describe('independent refine panel actions and keyboard', () => {
  it('shows request/result history in ascending attempt order', () => {
    view.attempts.push(attempt('a2', base)); refine()
    expect(text().indexOf('request-a1')).toBeLessThan(text().indexOf('request-a2'))
  })
  it('requires an explicit decision even after a proposal arrives', () => { refine(); expect(wb.setExperimentVerdict).not.toHaveBeenCalled(); expect(wb.adoptExperimentAttempt).not.toHaveBeenCalled() })
  it('does not confirm on input Enter/R or Korean composition', () => {
    refine(); press('INPUT'); press('TEXTAREA', { key: 'r', code: 'KeyR' }); press('DIV', { isComposing: true }); press('DIV', { repeat: true })
    expect(wb.setExperimentVerdict).not.toHaveBeenCalled()
    // (V3 re-review P3) 확정 is one call now: these keys start it neither.
    expect(wb.adoptExperimentAttempt).not.toHaveBeenCalled()
  })
  it('keeps the run area and says 멈춤 for an attempt whose app run ended without a result (V3 re-review P2)', () => {
    view.attempts[0].state = 'working'; view.attempts[0].result = null; h.run = { state: 'failed' }
    // 스킬 한 장 (no 화면 머리 실행): the run area with 실행 stays, so the same request can be run again.
    refine()
    expect(nodes().some((node) => node.type === AgentHandoff)).toBe(true)
    expect(text()).toContain('결과 1 · 멈춤')
    type('다시'); expect(find('다시 요청').props.disabled).toBe(false)
    // 할 일 (실행 handed up): the run area stays too, without its own 실행.
    for (const slot of h.slots) slot.cleanup?.(); h.slots = []
    const run = vi.fn()
    component = () => RefinePanel({ gameId: 'g', view, plan: () => ({ experiment: 'exp-1', from: 'a1' }), onChanged: vi.fn(), decision: true, quiet: true, onRun: run }); render()
    const handoff = nodes().find((node) => node.type === AgentHandoff)
    expect(handoff?.props.startInHead).toBe(true)
    expect((run.mock.calls.at(-1)?.[0] as { disabled: boolean } | null)?.disabled).toBe(false)
  })
  it('sends nothing on Enter in the field before the first request when the 화면 머리 has 요청 (V3 re-review P2)', async () => {
    view.attempts = []
    const ask = vi.fn()
    component = () => RefinePanel({ gameId: 'g', view, plan: () => ({ experiment: 'exp-1', from: null }), onChanged: vi.fn(), quiet: true, onRequest: ask }); render()
    expect(nodes().some((node) => text(node.props.children as ReactNode) === '요청')).toBe(false)
    type('묵직하게'); enter(); await flush()
    expect(wb.saveExperimentRequest).not.toHaveBeenCalled(); expect(wb.createExperiment).not.toHaveBeenCalled()
    const handed = ask.mock.calls.at(-1)?.[0] as { disabled: boolean; send: () => void } | null
    expect(handed?.disabled).toBe(false)
    handed?.send(); await flush()
    expect(wb.saveExperimentRequest).toHaveBeenCalledWith('g', 'exp-1', { want: '묵직하게', problem: '', keep: '' }, null)
  })
  it('does not request from an input while Korean is composing', async () => { refine(); type('바꾸기'); enter(true); await flush(); expect(wb.saveExperimentRequest).not.toHaveBeenCalled() })
  it('keeps running attempts from being requested again via input Enter', async () => {
    view.attempts[0].state = 'working'; h.run = { state: 'running' }; refine(); type('다시')
    expect(find('다시 요청').props.disabled).toBe(true)
    enter(); await flush(); expect(wb.saveExperimentRequest).not.toHaveBeenCalled()
  })
  it('keeps queued attempts from being requested again via input Enter', async () => {
    view.attempts[0].state = 'waiting'; h.queued = { game: 1, total: 1 }; refine(); type('다시')
    expect(find('다시 요청').props.disabled).toBe(true)
    enter(); await flush(); expect(wb.saveExperimentRequest).not.toHaveBeenCalled()
  })
  it('disables confirmation and rejection while an agent still runs', () => {
    h.run = { state: 'running' }; refine()
    expect({ confirm: find('이 값으로 확정').props.disabled, discard: find('제안 버리기').props.disabled }).toEqual({ confirm: true, discard: true })
  })
  it('does not confirm while the skill sheet still has an edit to save', async () => {
    // A late autosave would write the values from before 확정 over the adopted proposal.
    component = () => RefinePanel({ gameId: 'g', view, plan: () => ({ experiment: 'exp-1', from: 'a1' }), onChanged: vi.fn(), decision: true, confirmBlocked: true }); render()
    expect(find('이 값으로 확정').props.disabled).toBe(true)
    ;(find('이 값으로 확정').props.onClick as () => void)(); press('BODY'); await flush()
    expect(wb.adoptExperimentAttempt).not.toHaveBeenCalled()
  })
  it('holds 확정 on the skill sheet until its edit is saved', async () => {
    await sheet()
    const blocked = () => nodes().find((node) => node.type === RefinePanel)!.props.confirmBlocked
    expect(blocked()).toBe(false)
    click('피해와 재사용'); render()
    const fields = nodes().find((node) => typeof node.props.set === 'function' && 'draft' in node.props)!
    ;(fields.props.set as (patch: unknown) => void)({ damage: 7 }); render()
    expect(blocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(400); await flush()
    expect(blocked()).toBe(false)
  })
  it('holds 확정 while a save is under way, even after the value went back, until the save after it lands', async () => {
    // Review W26-1c-final 1: changing back to the saved value before the reply said 저장됨 while the write was still out.
    await sheet()
    const blocked = () => nodes().find((node) => node.type === RefinePanel)!.props.confirmBlocked
    click('피해와 재사용'); render()
    const fields = () => nodes().find((node) => typeof node.props.set === 'function' && 'draft' in node.props)!
    const set = (patch: unknown): void => { (fields().props.set as (patch: unknown) => void)(patch); render() }
    const before = (fields().props.draft as { damage: number }).damage
    const replies: ((value: unknown) => void)[] = []
    wb.saveSkill.mockImplementation(() => new Promise((resolve) => { replies.push(resolve) }))
    set({ damage: before + 4 })
    await vi.advanceTimersByTimeAsync(400); render()
    expect(replies).toHaveLength(1)
    set({ damage: before })
    expect(blocked()).toBe(true)
    replies[0]({ ok: true, id: 'saved' }); await flush()
    expect(blocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(400); render()
    expect(replies).toHaveLength(2)
    expect(wb.saveSkill).toHaveBeenLastCalledWith('g', expect.objectContaining({ damage: before }))
    expect(blocked()).toBe(true)
    replies[1]({ ok: true, id: 'saved' }); await flush()
    expect(blocked()).toBe(false)
  })
  it('submits one verdict for a double activation before rerender', async () => {
    refine(); const handler = find('이 값으로 확정').props.onClick as () => void
    handler(); handler(); await flush(); expect(wb.adoptExperimentAttempt).toHaveBeenCalledOnce()
  })
  it('confirms with one call that writes the skill first, and offers 확정 again when it failed', async () => {
    // (V3 review P1) main writes the skill, then records the adoption: a failure leaves the attempt a proposal.
    wb.adoptExperimentAttempt.mockResolvedValue({ ok: false, message: '스킬 파일에 반영하지 못해 확정하지 않았습니다: disk full' })
    refine(); click('이 값으로 확정'); await flush(); expect(text()).toContain('disk full')
    expect(wb.adoptExperimentAttempt).toHaveBeenCalledWith('g', 'exp-1', 'a1', true)
    expect(wb.setExperimentVerdict).not.toHaveBeenCalled(); expect(wb.applyExperimentAttempt).not.toHaveBeenCalled()
    render()
    expect(nodes().some((node) => typeof node.props.onClick === 'function' && text(node).includes('이 값으로 확정'))).toBe(true)
  })
  it('reports a resolved queue cancellation failure', async () => {
    view.attempts[0].state = 'waiting'; h.queued = { game: 2, total: 2 }; wb.agentRunStop.mockResolvedValue({ ok: false, message: 'cancel failed' })
    refine(); click('대기 취소'); await flush(); expect(wb.agentRunStop).toHaveBeenCalledOnce(); expect(text()).toContain('cancel failed')
  })
  it('permits another request after a proposal is discarded', async () => {
    refine(); click('제안 버리기'); await flush()
    expect(wb.setExperimentVerdict).toHaveBeenCalledWith('g', 'exp-1', 'a1', expect.objectContaining({ kind: 'reject' }))
    view.attempts[0].state = 'rejected'; view.attempts[0].record.rejected = { reason: 'no', at: '' }; render(); type('다르게'); click('다시 요청'); await flush()
    expect(wb.saveExperimentRequest).toHaveBeenCalledWith('g', 'exp-1', { want: '다르게', problem: '', keep: '' }, 'a1')
  })
  it('tells a refused 실행 from the 화면 머리 at the side panel top, not under the field (V3 review P2)', async () => {
    view.attempts[0].state = 'waiting'; h.startWhy = 'claude 실행 파일을 찾을 수 없습니다'
    const run = vi.fn(), failure = vi.fn()
    component = () => RefinePanel({ gameId: 'g', view, plan: () => ({ experiment: 'exp-1', from: 'a1' }), onChanged: vi.fn(), decision: true, quiet: true, onRun: run, onFailure: failure }); render()
    const handed = run.mock.calls.at(-1)?.[0] as { disabled: boolean; start: () => void } | null
    handed?.start(); await flush()
    expect(failure).toHaveBeenLastCalledWith('claude 실행 파일을 찾을 수 없습니다')
    expect(text()).not.toContain('claude 실행 파일을 찾을 수 없습니다')
  })
  it('saves a request without starting an agent when automatic running is off', async () => {
    wb.saveExperimentRequest.mockResolvedValue({ ok: true, id: 'a2', autoRun: { state: 'off' } })
    refine(); type('바꾸기'); click('다시 요청'); await flush()
    expect(text()).toContain('요청을 저장했습니다.'); expect(text()).not.toContain('에이전트가 이어서 작업합니다.')
  })
})

describe('independent bundle difference coverage', () => {
  it('counts effect reference array addition and deletion', () => {
    const next = structuredClone(base); next.skill.effects.push({ ...next.skill.effects[0], at: 'start' })
    expect(bundleDiff(base, next).some((line) => line.startsWith('추가'))).toBe(true)
    expect(bundleDiff(next, base).some((line) => line.startsWith('빠짐'))).toBe(true)
  })
  it.each(['offsetX', 'offsetY', 'scale', 'flip'] as const)('counts a changed effect reference %s', (key) => {
    const next = structuredClone(base)
    if (key === 'flip') next.skill.effects[0].flip = true
    else next.skill.effects[0][key] = 2
    expect(bundleDiff(base, next)).toHaveLength(1)
  })
  it('counts swapping different effects that happen to have the same name', () => {
    const next = structuredClone(base); next.effects[0].id = 'effect-2'; next.skill.effects[0].effect = 'effect-2'
    expect(bundleDiff(base, next)).toHaveLength(1)
  })
  it('does not report nested object key order as a changed value', () => {
    const next = structuredClone(base)
    next.skill.hitbox = Object.fromEntries(Object.entries(next.skill.hitbox).reverse()) as PlayBundle['skill']['hitbox']
    expect(bundleDiff(base, next)).toEqual([])
  })
  it('counts a changed nested effect definition and color array length', () => {
    base.effects[0] = { ...base.effects[0], ...structuredClone(TEMPLATES.sparks) }
    const next = structuredClone(base)
    if (next.effects[0].style !== 'sparks') throw new Error('fixture')
    next.effects[0].params.colors.push('#ff0000')
    expect(bundleDiff(base, next)).toHaveLength(1)
  })
  it('shows ms/px units and one-based animation frames', () => {
    const next = structuredClone(base); next.skill.staging.hitstop++; next.skill.staging.knockback++; next.skill.hitFrame++
    const lines = bundleDiff(base, next).join('|')
    expect(lines).toContain('ms'); expect(lines).toContain('px'); expect(lines).toContain(`맞는 프레임 ${base.skill.hitFrame + 1}→${next.skill.hitFrame + 1}`)
  })
  it('compares the current values, even when they differ from the proposal input', async () => {
    plays.skills[0].skill = { ...base.skill, damage: 7 }; await sheet()
    // (2026-11-15, Claude) 바뀐 곳 lists what 확정 writes over the current values. 확정 keeps the hand-edited damage the
    // proposal did not change (see the test above), so only the agent's hit-stop is a change; damage is not set back.
    expect(text()).not.toContain('피해량 7→1'); expect(text()).toContain('바뀐 곳 1개'); expect(text()).toContain('타격 정지')
  })
})

describe('independent experiment decision routing', () => {
  async function open(): Promise<void> {
    component = () => ExperimentSheet({ gameId: 'g', experimentId: 'exp-1', attemptId: 'a1', onDecided: vi.fn(), onLogic: vi.fn(), onOpenSkill: vi.fn(), onOpenSettings: vi.fn() })
    render(); await flush()
  }
  function other(): void {
    const child = tree as Node
    component = () => (child.type as (props: Record<string, unknown>) => ReactNode)(child.props)
    for (const slot of h.slots) slot.cleanup?.(); h.slots = []; render()
    // (V3 lead decision) A staging result hands the frame to StagingReview's layout: the frame is read with empty parts.
    const staged = tree as Node
    if (staged?.type === StagingReview) tree = (staged.props.layout as (parts: StagingParts) => ReactNode)({ view: null, stage: null })
  }
  it('uses exactly the normal SkillSheet for a valid target skill', async () => { await open(); expect((tree as Node).type).toBe(SkillSheet); expect((tree as Node).props.layout).toBe('decision') })
  it('supports a staging experiment without a target skill', async () => {
    view.experiment.target.skill = null; await open(); other()
    // (2차 V3) The side panel's 새 스킬로 저장 says why in its caption; what 확정 does is the foot's line.
    expect(text()).toContain('대상 스킬 없음'); expect(find('새 스킬로 저장')).toBeDefined()
    expect(nodes().find((node) => node.type === RefinePanel)).toBeDefined()
  })
  it('supports logic experiments and explains absent real run evidence', async () => {
    view.experiment.kind = 'logic'; view.experiment.target.scene = 'arena'; view.experiment.target.skill = null; view.attempts[0].result!.bundle = null
    // (2차 V3, Todo-Experiment-Logic) The stage's check record says it; 로직 검사에서 열기 is the 화면 머리's, once.
    await open(); other(); expect(text()).toContain('Godot 검사아직 안 함'); expect(find('로직 검사에서 열기')).toBeDefined()
    expect(nodes().filter((node) => text(node.props.children as ReactNode) === '로직 검사에서 열기' && node.props.onClick)).toHaveLength(1)
  })
  it('reports a malformed experiment read without offering confirmation', async () => {
    wb.getExperiment.mockRejectedValue(new Error('experiment.json 파싱 실패')); await open()
    expect(text()).toContain('experiment.json 파싱 실패'); expect(nodes().some((node) => node.type === RefinePanel)).toBe(false)
  })
  it('does not claim both record-only and immediate-apply for a deleted target skill', async () => {
    plays.skills = []; await open(); other()
    const panel = nodes().find((node) => node.type === RefinePanel)!
    expect(panel.props.apply).toBe(false)
    for (const slot of h.slots) slot.cleanup?.(); h.slots = []
    // In its card (no 화면 머리), its line says 확정 records the choice only (audit-r2 59/68).
    component = () => RefinePanel({ ...panel.props as Parameters<typeof RefinePanel>[0], quiet: false, onPrimary: undefined, onRun: undefined, onRequest: undefined, footHost: undefined, onChanged: vi.fn() })
    render(); expect(text()).toContain('확정은 고른 기록만 남깁니다')
    // (V3 review P3) The panel as the screen gives it: 확정 handed up to the 화면 머리 (onPrimary), records the choice only.
    // (The screen's own setters are replaced: this harness keeps one component's hooks at a time.)
    for (const slot of h.slots) slot.cleanup?.(); h.slots = []
    const primary = vi.fn()
    component = () => RefinePanel({ ...panel.props as Parameters<typeof RefinePanel>[0], onPrimary: primary, onRun: vi.fn(), onRequest: vi.fn(), onFailure: vi.fn(), onChanged: vi.fn() })
    render()
    const handed = primary.mock.calls.at(-1)?.[0] as { disabled: boolean; confirm: () => void } | null
    expect(handed?.disabled).toBe(false)
    handed?.confirm(); await flush()
    expect(wb.adoptExperimentAttempt).toHaveBeenCalledWith('g', 'exp-1', 'a1', false)
    expect(wb.applyExperimentAttempt).not.toHaveBeenCalled()
  })
  it('does not let a slower old experiment read replace the latest file event result', async () => {
    let resolveOld!: (value: ExperimentView) => void
    wb.getExperiment.mockImplementationOnce(() => new Promise<ExperimentView>((resolve) => { resolveOld = resolve }))
    await open()
    const latest = structuredClone(view); latest.experiment.target.skill = null
    wb.getExperiment.mockResolvedValue(latest)
    for (const listener of changes) listener({ gameId: 'g', scope: 'gym' })
    await flush(); expect((tree as Node).type).not.toBe(SkillSheet)
    resolveOld(view); await flush(); expect((tree as Node).type).not.toBe(SkillSheet)
  })
  it('cleans up decision keys when leaving', () => {
    refine(); expect(keys.size).toBe(1)
    for (const slot of h.slots) slot.cleanup?.()
    expect(keys.size).toBe(0)
  })
  it('cleans up experiment and asset file subscriptions when leaving', async () => {
    await open(); expect(changes.size).toBe(2)
    for (const slot of h.slots) slot.cleanup?.()
    expect(changes.size).toBe(0)
  })
})

describe('independent numeric field save boundary', () => {
  async function field() {
    const { NumberInput } = await vi.importActual<typeof import('../../src/renderer/gym/NumberInput')>('../../src/renderer/gym/NumberInput')
    const commit = vi.fn()
    component = () => NumberInput({ value: 1, min: 0, max: 100, label: '피해량', onCommit: commit })
    render()
    return commit
  }
  it('commits a typed number after the advertised autosave delay without requiring blur', async () => {
    const commit = await field()
    ;((tree as Node).props.onChange as (e: unknown) => void)({ target: { value: '12' } }); render()
    await vi.advanceTimersByTimeAsync(1000)
    expect(commit).toHaveBeenCalledWith(12)
  })
  it('does not commit Enter while the input is composing', async () => {
    const commit = await field()
    ;((tree as Node).props.onKeyDown as (e: unknown) => void)({ key: 'Enter', nativeEvent: { isComposing: true }, currentTarget: { value: '12' } })
    expect(commit).not.toHaveBeenCalled()
  })
  it('commits a valid number on blur and ignores a blank number', async () => {
    const commit = await field()
    ;((tree as Node).props.onBlur as (e: unknown) => void)({ target: { value: '' } })
    expect(commit).not.toHaveBeenCalled()
    ;((tree as Node).props.onBlur as (e: unknown) => void)({ target: { value: '12' } })
    expect(commit).toHaveBeenCalledWith(12)
  })
})

describe('independent effect sheet image save race', () => {
  it('retains an image imported while an older save is in flight', async () => {
    plays.effects[0].effect = withEffectLayers({ id: 'effect-1', name: '시트', description: '' }, [
      newEffectLayer('layer-1', { style: 'sheet',
        sheet: { file: 'sheet.png', frameWidth: 1, frameHeight: 1, frameCount: 1, durations: [100], loop: false, anchor: { x: 0, y: 0 } } })
    ])
    let complete!: (result: { ok: true; id: string }) => void
    wb.saveEffect.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
    component = () => EffectSheet({ gameId: 'g', entry: plays.effects[0], characters: [], onClose: vi.fn(), onOpenSkill: vi.fn(), onDuplicated: vi.fn(), onDeleted: vi.fn() })
    render()
    const imported = async (image: string) => {
      wb.importEffectSheet.mockResolvedValueOnce({ ok: true, width: 1, height: 1, image })
      click('PNG 시트 가져오기')
      await flush()
    }
    await imported('first-image')
    await vi.advanceTimersByTimeAsync(400)
    expect(wb.saveEffect).toHaveBeenCalledOnce()
    await imported('newer-image')
    complete({ ok: true, id: 'effect-1' }); await flush()
    // The stage's picture (its EffectCanvas, not the side panel's curves) shows the newer sheet, not the older one (V2 review P3-7).
    const layout = nodes().find((node) => node.type === ReviewLayout)!
    const canvas = nodes(layout.props.stage as ReactNode).find((node) => typeof node.type === 'function' && node.type.name === 'EffectCanvas')
    expect(canvas?.props.sheet).toBe('newer-image')
  })
})

describe('effect preview notes', () => {
  afterEach(() => { h.characters = {} })
  it('says a trail needs a registered character when the attacker has no motion (V2 review P3-10)', async () => {
    plays.effects[0].effect = withEffectLayers({ id: 'effect-1', name: '잔상', description: '' }, [newEffectLayer('layer-1', structuredClone(TEMPLATES.trail))])
    h.characters = { spider: { name: 'spider', motions: [] } }
    const spider: CharacterRow = { name: 'spider', kind: 'character', badge: { text: '', tier: 'done' }, thumb: null }
    component = () => EffectSheet({ gameId: 'g', entry: plays.effects[0], characters: [spider], onClose: vi.fn(), onOpenSkill: vi.fn(), onDuplicated: vi.fn(), onDeleted: vi.fn() })
    render()
    const layout = nodes().find((node) => node.type === ReviewLayout)!
    expect(text(layout.props.under as ReactNode)).toContain('잔상을 미리 보려면 등록 캐릭터가 필요합니다.')
  })
})

// (2026-11-17, Claude) 이펙트 원본 편집 and 소리 보기 open in floating panels over the sheet instead of the page.
// (2026-11-25, ux-redesign U3) 모든 값 opens its groups in place in the side panel's 값 tab (Skill-Values.dc.html).
// (2026-11-25, U3 review) The header's Godot로 검사 waits for the Godot view's plan; leaving the view drops the request,
// so picking the view again later does not start Godot by itself.
describe('the header Godot start', () => {
  it('is dropped when another view is picked before the plan is read', async () => {
    wb.getSettings.mockResolvedValue({ godotPath: '/godot', godotPathExists: true })
    await sheet()
    const pending = (): boolean | undefined => (nodes().find((node) => node.type === GodotView)?.props.primary as { pending: boolean } | undefined)?.pending
    click('Godot로 검사'); render()
    expect(pending()).toBe(true)
    click('앱에서 미리 보기'); render()
    expect(nodes().some((node) => node.type === GodotView)).toBe(false)
    click('Godot 검사'); render()
    expect(pending()).toBe(false)
  })
})

describe('a skill file that could not be read', () => {
  it('opens the editor once the file is fixed, without remounting the sheet', async () => {
    const skill = plays.skills[0].skill
    plays = { ...plays, skills: [{ ...plays.skills[0], skill: null, problem: 'JSON 오류' }] }
    await sheet()
    expect(text()).toContain('이 스킬 파일을 읽을 수 없습니다')
    // PlayLibrary reads the list again after the file is fixed elsewhere; the sheet keeps its key.
    plays = { ...plays, skills: [{ ...plays.skills[0], skill, problem: null }] }
    render(); await flush()
    expect(text()).not.toContain('이 스킬 파일을 읽을 수 없습니다')
  })
})

describe('skill and effect sheet panels', () => {
  const panel = (id: string): Node | undefined => nodes().find((node) => node.type === FloatingPanel && node.props.id === id)
  const close = (id: string): void => { (panel(id)!.props.onClose as () => void)(); render() }
  const frequent = (label: string): Node | undefined => nodes().find((node) => node.props.label === label && 'unit' in node.props)
  it('모든 값 opens a group in place; 자주 고치는 값 stay and both edit one draft', async () => {
    await sheet(); click('피해와 재사용'); render()
    expect(panel('skill-all-values')).toBeUndefined()
    expect(find('피해와 재사용').props['aria-expanded']).toBe(true)
    expect(frequent('피해량')).toBeDefined()
    const fields = nodes().find((node) => typeof node.props.set === 'function' && 'draft' in node.props)!
    ;(fields.props.set as (patch: unknown) => void)({ damage: 7 }); render()
    expect(frequent('피해량')!.props.value).toBe(7)
    await vi.advanceTimersByTimeAsync(400)
    expect(wb.saveSkill).toHaveBeenCalledWith('g', expect.objectContaining({ damage: 7 }))
    click('피해와 재사용'); render()
    expect(find('피해와 재사용').props['aria-expanded']).toBe(false)
  })
  it('이펙트 원본 편집 opens the effect sheet in a panel over the skill instead of leaving it', async () => {
    await sheet(); click('붙인 이펙트'); render()
    ;(nodes().find((node) => typeof node.props.onOpenEffect === 'function')!.props.onOpenEffect as (id: string) => void)('effect-1'); render()
    expect(panel('skill-effect-editor')!.props.title).toBe('이펙트 원본 편집 · 고리')
    const effect = nodes().find((node) => node.type === EffectSheet)!
    expect(effect.props).toMatchObject({ embedded: true, entry: plays.effects[0] })
    expect(nodes().some((node) => node.type === RefinePanel)).toBe(true)
    // Folding the group leaves the effect open; deleting the effect closes its panel.
    click('붙인 이펙트'); render()
    expect(panel('skill-effect-editor')).toBeDefined()
    ;(nodes().find((node) => node.type === EffectSheet)!.props.onDeleted as () => void)(); render()
    expect(panel('skill-effect-editor')).toBeUndefined()
  })
  it('소리 보기 opens the attached sound in a panel without the page back button', async () => {
    plays.sounds = [{ id: 'sound-1', dir: '', sound: { version: 1, id: 'sound-1', name: '타격', file: 'source.wav', loop: false }, problem: null }]
    await sheet(); click('붙인 소리'); render()
    ;(nodes().find((node) => typeof node.props.onShowSound === 'function')!.props.onShowSound as (id: string) => void)('sound-1'); render()
    expect(panel('skill-sound-detail')!.props.title).toBe('소리 상세 · 타격')
    expect(nodes().find((node) => node.type === SoundPage)!.props).toMatchObject({ id: 'sound-1', embedded: true })
    close('skill-sound-detail')
    expect(panel('skill-sound-detail')).toBeUndefined()
  })
  it('the embedded sound detail and effect sheet drop the page frame', async () => {
    wb.getSound.mockResolvedValue({ id: 'sound-1', dir: '', sound: { version: 1, id: 'sound-1', name: '타격', file: 'source.wav', loop: false }, audio: null, problem: null })
    component = () => SoundPage({ gameId: 'g', id: 'sound-1', embedded: true }); render(); await flush()
    expect((tree as Node).type).toBe('section'); expect(text()).not.toContain('에셋 목록')
    for (const slot of h.slots) slot.cleanup?.(); h.slots = []
    plays.effects[0].effect = withEffectLayers({ id: 'effect-1', name: '고리', description: '' }, [
      newEffectLayer('layer-1', TEMPLATES.ring)
    ])
    component = () => EffectSheet({ gameId: 'g', entry: plays.effects[0], characters: [], embedded: true, onDuplicated: vi.fn(), onDeleted: vi.fn() }); render()
    expect((tree as Node).type).toBe('section')
    expect(text()).not.toContain('에이전트와 다듬기'); expect(text()).not.toContain('스킬·이펙트')
    const card = nodes().filter((node) => typeof node.props.onCommit === 'function').length
    click('모든 값 펼치기'); render()
    expect(panel('effect-all-values')!.props.title).toBe('모든 값 · 고리')
    expect(nodes().filter((node) => typeof node.props.onCommit === 'function').length).toBe(card)
    expect(card).toBeGreaterThan(0)
  })
})
