// 2026-11-17: 설정's model fields are selects filled from each CLI's list (목록 새로 받기), with the saved value kept when the
// list lacks it and 직접 입력… for any other name. The component runs with a small hook stand-in (no DOM).
import { cloneElement, createElement, isValidElement, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentModelsView, type AgentSettings, type AgentSettingsView } from '../../src/shared/agents'
import { AgentSettingsDescription, Destination } from '../../src/renderer/ui/AgentDestination'
import { TeamHandoff } from '../../src/renderer/ui/TeamHandoff'
import { AgentSettingsFields } from '../../src/renderer/settings/AgentSettingsFields'

type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }
type Instance = { slots: Slot[]; alive: boolean }
const hooks = vi.hoisted(() => ({ cursor: 0, instance: null as Instance | null, effects: [] as (() => void)[], dirty: false }))
vi.mock('react', async (original) => {
  const slot = (): Slot => hooks.instance!.slots[hooks.cursor++] ??= {}
  return { ...await original<typeof import('react')>(),
    useRef: () => { const s = slot(); return s.value ??= { current: null } },
    useId: () => { const s = slot(); s.value ??= 'f'; return s.value },
    useState: (initial: unknown) => {
      const state = slot(), instance = hooks.instance!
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
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Spinner: 'span' }))

type Element = ReactElement<Record<string, unknown>>
let showTeam: boolean
let tree: unknown
function render(): void {
  for (let n = 0; n < 10; n++) {
    hooks.dirty = false; hooks.cursor = 0
    const walk = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(walk)
      if (!isValidElement<Record<string, unknown>>(node)) return node
      if (node.type === AgentSettingsFields) return walk(AgentSettingsFields({}))
      return cloneElement(node, {}, walk(node.props.children) as never)
    }
    tree = showTeam ? TeamHandoff({ prompt: '작업 지시' }) : walk(createElement(AgentSettingsFields))
    for (const effect of hooks.effects.splice(0)) effect()
    if (!hooks.dirty) return
  }
  throw new Error('render did not settle')
}
const settle = async (): Promise<void> => { for (let n = 0; n < 10; n++) { await Promise.resolve(); render() } }
function elements(root: unknown): Element[] {
  if (Array.isArray(root)) return root.flatMap((child: unknown) => elements(child))
  return isValidElement<Record<string, unknown>>(root) ? [root, ...elements(root.props.children)] : []
}
function textOf(root: unknown): string {
  if (Array.isArray(root)) return root.map(textOf).join('')
  if (isValidElement<Record<string, unknown>>(root)) return textOf(root.props.children)
  return typeof root === 'string' || typeof root === 'number' ? String(root) : ''
}
/** The field a `<label>` names, or the one with that aria-label; undefined when not shown. */
function field(label: string): Element | undefined {
  const nodes = elements(tree)
  const direct = nodes.find((node) => node.props['aria-label'] === label)
  if (direct) return direct
  const named = nodes.find((node) => node.type === 'label' && textOf(node) === label)
  return named && nodes.find((node) => node.props.id === named.props.htmlFor)
}
const options = (label: string): string[] => elements(field(label)).filter((node) => node.type === 'option').map(textOf)
const help = (label: string): string => textOf(elements(tree).find((node) => node.props.id === field(label)?.props['aria-describedby']))
const button = (): Element => elements(tree).find((node) => node.type === 'button')!
const choose = (label: string, value: string): void => { (field(label)!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } }); render() }
const type = (label: string, value: string): void => { choose(label, value); (field(label)!.props.onBlur as () => void)(); render() }

const FETCHED = new Date(2026, 10, 17, 23, 51).toISOString()
const KEPT: AgentModelsView = { fetchedAt: FETCHED, lists: {
  claude: { models: ['fable', 'opus', 'sonnet'].map((value) => ({ value, label: value })), problem: null },
  codex: { models: [], problem: 'Codex 목록을 불러오지 못했습니다: 30초 안에 끝나지 않았습니다.' },
  agy: { models: [{ value: 'gemini-4-hydrogen-low', label: 'Gemini 4' }], problem: null }
} }
const FOUND = { claude: { path: '/bin/claude', problem: null }, codex: { path: '/bin/codex', problem: null }, agy: { path: '/bin/agy', problem: null } }
let settings: AgentSettings
let kept: AgentModelsView
let refreshed: { resolve: (view: AgentModelsView) => void }[]
const api = {
  getTeamRoster: vi.fn(),
  getAgentUsage: vi.fn(async () => null),
  getAgentSettings: vi.fn(async (): Promise<AgentSettingsView> => ({ settings, found: FOUND })),
  saveAgentSettings: vi.fn(async (next: AgentSettings): Promise<AgentSettingsView> => { settings = next; return { settings, found: FOUND } }),
  agentModels: vi.fn(async () => kept),
  agentModelsRefresh: vi.fn(() => new Promise<AgentModelsView>((resolve) => { refreshed.push({ resolve }) }))
}

beforeEach(() => {
  hooks.instance = { slots: [], alive: true }; hooks.effects = []; vi.clearAllMocks()
  settings = { ...DEFAULT_AGENT_SETTINGS, claudeModel: 'my-model' }
  showTeam = false
  kept = KEPT; refreshed = []
  vi.stubGlobal('window', Object.assign(new EventTarget(), { wb: api }))
})
afterEach(() => { hooks.instance!.alive = false; vi.unstubAllGlobals() })

describe('the model select', () => {
  it('lists the kept models, keeps a saved one the list lacks, and runs nothing on opening', async () => {
    render(); await settle()
    expect(options('Claude Code 모델')).toEqual(['기본값 (비워 두면 프로그램 기본)', 'fable', 'opus', 'sonnet', 'my-model (저장된 값)', '직접 입력…'])
    expect(field('Claude Code 모델')!.props.value).toBe('my-model')
    expect(options('Codex 모델')).toEqual(['기본값 (비워 두면 프로그램 기본)', '직접 입력…'])
    expect(help('Claude Code 모델')).toBe('목록: 11월 17일 23:51 · 3개')
    expect(help('Codex 모델')).toBe('Codex 목록을 불러오지 못했습니다: 30초 안에 끝나지 않았습니다.')
    expect(field('Claude Code 모델 직접 입력')).toBeUndefined()
    expect(api.agentModelsRefresh).not.toHaveBeenCalled()
  })

  it('saves a listed model or the default as soon as it is picked', async () => {
    render(); await settle()
    choose('Claude Code 모델', 'opus'); await settle()
    expect(api.saveAgentSettings).toHaveBeenLastCalledWith(expect.objectContaining({ claudeModel: 'opus' }))
    expect(options('Claude Code 모델')).not.toContain('my-model (저장된 값)')
    choose('Claude Code 모델', ''); await settle()
    expect(api.saveAgentSettings).toHaveBeenLastCalledWith(expect.objectContaining({ claudeModel: null }))
    expect(field('Claude Code 모델')!.props.value).toBe('')
  })

  it('keeps the agy executable and saves its model and effort', async () => {
    render(); await settle()
    expect(options('agy 모델')).toContain('Gemini 4')
    choose('agy 모델', 'gemini-4-hydrogen-low'); await settle()
    choose('agy 생각하는 깊이(effort)', 'xhigh'); await settle()
    expect(api.saveAgentSettings).toHaveBeenLastCalledWith(expect.objectContaining({ agyModel: 'gemini-4-hydrogen-low', agyEffort: 'xhigh' }))
  })

  it('직접 입력… shows the text field: a name that is not one argument is refused, another saved on blur', async () => {
    render(); await settle()
    choose('Claude Code 모델', '직접 입력')
    expect(field('Claude Code 모델 직접 입력')!.props.value).toBe('my-model')
    type('Claude Code 모델 직접 입력', 'opus --permission-mode'); await settle()
    expect(help('Claude Code 모델')).toBe('모델 이름에는 띄어쓰기나 줄바꿈을 넣을 수 없습니다.')
    expect(api.saveAgentSettings).not.toHaveBeenCalled()
    type('Claude Code 모델 직접 입력', '  gpt-x '); await settle()
    expect(api.saveAgentSettings).toHaveBeenLastCalledWith(expect.objectContaining({ claudeModel: 'gpt-x' }))
    expect(field('Claude Code 모델 직접 입력')!.props.value).toBe('gpt-x')
    expect(help('Claude Code 모델')).toBe('목록: 11월 17일 23:51 · 3개')
    // Picking from the list again hides it.
    choose('Claude Code 모델', 'sonnet'); await settle()
    expect(field('Claude Code 모델 직접 입력')).toBeUndefined()
  })
})

describe('목록 새로 받기', () => {
  it('runs once by itself when no list was ever read, and again when pressed', async () => {
    kept = { fetchedAt: null, lists: { claude: { models: [], problem: null }, codex: { models: [], problem: null }, agy: { models: [], problem: null } } }
    render(); await settle()
    expect(api.agentModelsRefresh).toHaveBeenCalledTimes(1)
    expect(textOf(button())).toBe('불러오는 중…')
    expect(button().props.disabled).toBe(true)
    expect(help('Codex 모델')).toBe('목록을 불러오는 중')
    refreshed[0].resolve(KEPT); await settle()
    expect(textOf(button())).toBe('모델 목록 새로 받기')
    expect(options('Claude Code 모델')).toContain('sonnet')
    expect(help('Claude Code 모델')).toBe('목록: 11월 17일 23:51 · 3개')

    ;(button().props.onClick as () => void)(); render()
    expect(api.agentModelsRefresh).toHaveBeenCalledTimes(2)
    expect(textOf(button())).toBe('불러오는 중…')
    refreshed[1].resolve({ ...KEPT, lists: { ...KEPT.lists, codex: { models: [{ value: 'gpt-6.1-sol', label: 'GPT-6.1-Sol (gpt-6.1-sol)' }], problem: null } } }); await settle()
    expect(options('Codex 모델')).toEqual(['기본값 (비워 두면 프로그램 기본)', 'GPT-6.1-Sol (gpt-6.1-sol)', '직접 입력…'])
    expect(help('Codex 모델')).toBe('목록: 11월 17일 23:51 · 1개')
  })
})

it('names the explicit or inherited account in the destination and the account picker', async () => {
  const view: AgentSettingsView = { settings: { ...settings, defaultAgent: 'claude', autoContinue: true, claudeModel: 'opus', claudeEffort: 'high' }, found: FOUND,
    accounts: [{ name: 'claude-a', kind: 'claude', standard: true, inherited: true }, { name: 'claude-b', kind: 'claude', standard: false, inherited: false }] }
  api.getAgentSettings.mockResolvedValueOnce(view)
  render(); await settle()
  expect(options('Claude Code 계정')).toEqual(['claude-a (따로 고르지 않음)', 'claude-a', 'claude-b'])
  expect(textOf(AgentSettingsDescription({ view }))).toContain('확정하면 Claude Code가 자동으로 이어서 합니다 · 계정 claude-a (따로 고르지 않음) · 모델 opus · 깊이 high')
  view.settings.claudeAccount = 'claude-b'
  expect(textOf(Destination({ view, manual: 'codex' }))).toMatch(/자동 실행 켜짐.*Codex.*기본 계정.*모델 기본값.*깊이 기본값/)
  view.settings.autoContinue = false
  expect(textOf(Destination({ view }))).toMatch(/자동 실행 꺼짐.*Claude Code.*계정 claude-b.*모델 opus.*깊이 high/)
})

it('shows team controls only when the roster has a team member', async () => {
  showTeam = true
  api.getTeamRoster.mockResolvedValueOnce({ members: [{ team: 'maker', name: 'reviewer' }] })
  render()
  expect(tree).toBeNull()
  await settle()
  expect(field('작업 지시를 받을 팀원')?.props.disabled).toBe(false)
})

it('hides team controls when the roster is empty', async () => {
  showTeam = true
  api.getTeamRoster.mockResolvedValueOnce({ members: [] })
  render(); await settle()
  expect(tree).toBeNull()
})
