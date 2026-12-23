/**
 * A small stand-in for React's hooks, so a test can call a hook or a component as a plain function without a DOM:
 *
 *   vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(), ...(await import('../fixtures/react-hooks')).hookStandIns }))
 *
 * One component at a time: its hooks take the slots in call order. This file must not import react itself.
 */
export interface HookSlot { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }

export const hooks = {
  cursor: 0,
  slots: [] as HookSlot[],
  /** Effects of the last call, waiting to run. */
  effects: [] as (() => void)[],
  /** A state changed since `settleRender` last called the component. */
  dirty: false,
  /** What `useContext` gives. */
  context: null as unknown
}

const slot = (): HookSlot => hooks.slots[hooks.cursor++] ??= {}
const same = (a?: readonly unknown[], b?: readonly unknown[]): boolean => !!a && !!b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]))

function useMemo(make: () => unknown, deps?: readonly unknown[]): unknown {
  const state = slot()
  if (!same(state.deps, deps)) { state.value = make(); state.deps = deps }
  return state.value
}
function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void {
  const state = slot()
  if (same(state.deps, deps)) return
  state.deps = deps
  hooks.effects.push(() => { state.cleanup?.(); state.cleanup = effect() || undefined })
}

export const hookStandIns = {
  useState(initial: unknown) {
    const state = slot()
    if (!('value' in state)) state.value = typeof initial === 'function' ? (initial as () => unknown)() : initial
    return [state.value, (next: unknown) => {
      const value = typeof next === 'function' ? (next as (old: unknown) => unknown)(state.value) : next
      if (Object.is(value, state.value)) return
      state.value = value
      hooks.dirty = true
    }]
  },
  useRef: (initial: unknown) => slot().value ??= { current: initial },
  useMemo,
  useCallback: (fn: unknown, deps?: readonly unknown[]) => useMemo(() => fn, deps),
  useEffect,
  useLayoutEffect: useEffect,
  useContext: () => hooks.context,
  useId: () => 'test-id'
}

export function resetHooks(): void {
  hooks.cursor = 0
  hooks.slots = []
  hooks.effects = []
  hooks.dirty = false
  hooks.context = null
}

/** Calls the component once and runs the effects it left. */
export function renderOnce<T>(component: () => T): T {
  hooks.cursor = 0
  const result = component()
  for (const effect of hooks.effects.splice(0)) effect()
  return result
}

/** Calls the component again until no state changes. */
export function settleRender<T>(component: () => T): T {
  for (let n = 0; n < 20; n++) {
    hooks.dirty = false
    const result = renderOnce(component)
    if (!hooks.dirty) return result
  }
  throw new Error('render did not settle')
}

export function unmountHooks(): void {
  for (const { cleanup } of hooks.slots) cleanup?.()
}
