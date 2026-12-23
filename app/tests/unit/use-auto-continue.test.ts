// WP-0.3 (2026-11-25): 확정하면 자동으로 이어서 실행 follows 설정 › 에이전트 as soon as it saves, not only when the
// screen opens. WP-1.5: the save reaches it through AgentSettingsContext instead of a window event. The hook runs with a
// small React stand-in (no DOM).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSettingsView } from '../../src/shared/agents'
import { useAutoContinue } from '../../src/renderer/ui/useAutoContinue'
import { createAgentSettingsHub, type AgentSettingsHub } from '../../src/renderer/wb/AgentSettingsContext'
import { hooks, renderOnce, resetHooks, unmountHooks } from '../fixtures/react-hooks'

vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(), ...(await import('../fixtures/react-hooks')).hookStandIns
}))

const view = (autoContinue: boolean): AgentSettingsView => ({ settings: { ...DEFAULT_AGENT_SETTINGS, autoContinue } } as AgentSettingsView)
let resolveFirst: (value: AgentSettingsView) => void
const render = (): boolean => renderOnce(useAutoContinue)
const saved = (next: AgentSettingsView): void => { (hooks.context as AgentSettingsHub).saved(next) }

beforeEach(() => {
  resetHooks()
  hooks.context = createAgentSettingsHub()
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
    unmountHooks()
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
