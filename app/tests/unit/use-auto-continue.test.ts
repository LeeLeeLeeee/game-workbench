// WP-0.3 (2026-11-25): 확정하면 자동으로 이어서 실행 follows 설정 › 에이전트 as soon as it saves, not only when the
// screen opens. WP-1.5: the save reaches it through AgentSettingsContext instead of a window event. The hook runs with a
// small React stand-in (no DOM).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSettingsView } from '../../src/shared/agents'
import { useAutoContinue } from '../../src/renderer/ui/useAutoContinue'
import { createAgentSettingsHub, type AgentSettingsHub } from '../../src/renderer/wb/AgentSettingsContext'

type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], effects: [] as (() => void)[], hub: null as unknown }))
vi.mock('react', async (original) => {
  const slot = (): Slot => hooks.slots[hooks.cursor++] ??= {}
  return { ...await original<typeof import('react')>(),
    useContext: () => hooks.hub,
    useState: (initial: unknown) => {
      const state = slot()
      if (!('value' in state)) state.value = initial
      return [state.value, (next: unknown) => { state.value = next }]
    },
    useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
      const state = slot()
      if (deps && state.deps && deps.length === state.deps.length && deps.every((d, i) => Object.is(d, state.deps![i]))) return
      state.deps = deps
      hooks.effects.push(() => { state.cleanup?.(); state.cleanup = fn() || undefined })
    }
  }
})

const view = (autoContinue: boolean): AgentSettingsView => ({ settings: { ...DEFAULT_AGENT_SETTINGS, autoContinue } } as AgentSettingsView)
let resolveFirst: (value: AgentSettingsView) => void
function render(): boolean {
  hooks.cursor = 0
  const value = useAutoContinue()
  for (const effect of hooks.effects.splice(0)) effect()
  return value
}
const unmount = (): void => { for (const s of hooks.slots) s.cleanup?.() }
const saved = (next: AgentSettingsView): void => { (hooks.hub as AgentSettingsHub).saved(next) }

beforeEach(() => {
  hooks.slots = []
  hooks.effects = []
  hooks.hub = createAgentSettingsHub()
  vi.stubGlobal('window', { wb: { getAgentSettings: () => new Promise<AgentSettingsView>((resolve) => { resolveFirst = resolve }) } })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('useAutoContinue', () => {
  it('reads the saved setting when the screen opens', async () => {
    expect(render()).toBe(false)
    resolveFirst(view(true))
    await Promise.resolve()
    expect(render()).toBe(true)
  })

  it('follows 설정 as soon as it is saved', async () => {
    render()
    resolveFirst(view(false))
    await Promise.resolve()
    expect(render()).toBe(false)
    saved(view(true))
    expect(render()).toBe(true)
    saved(view(false))
    expect(render()).toBe(false)
  })

  it('keeps a save that lands before the first read answers', async () => {
    render()
    saved(view(true))
    resolveFirst(view(false))
    await Promise.resolve()
    expect(render()).toBe(true)
  })

  it('stops listening once the screen closes', () => {
    render()
    unmount()
    saved(view(true))
    expect(render()).toBe(false)
  })
})

describe('createAgentSettingsHub', () => {
  it('hands saves to subscribers until they leave and opens 설정 through the given opener', () => {
    const open = vi.fn()
    const hub = createAgentSettingsHub(open)
    const seen: boolean[] = []
    const leave = hub.subscribe((v) => seen.push(v.settings.autoContinue))
    hub.saved(view(true))
    leave()
    hub.saved(view(false))
    expect(seen).toEqual([true])
    hub.openAgentSettings()
    expect(open).toHaveBeenCalledOnce()
  })
})
