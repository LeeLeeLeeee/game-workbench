import { beforeEach, expect, it, vi } from 'vitest'
import type { AssetEffect } from '../../src/shared/assetEffects'
import type { ChangedEvent } from '../../src/shared/types'

type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], effects: [] as (() => void)[] }))
vi.mock('react', async (original) => {
  const slot = (): Slot => hooks.slots[hooks.cursor++] ??= {}
  const same = (a?: readonly unknown[], b?: readonly unknown[]): boolean => !!a && !!b && a.length === b.length && a.every((d, i) => Object.is(d, b[i]))
  const memo = (make: () => unknown, deps: readonly unknown[]): unknown => { const s = slot(); if (!same(s.deps, deps)) { s.deps = deps; s.value = make() } return s.value }
  return { ...await original<typeof import('react')>(),
    useState: (initial: unknown) => {
      const state = slot()
      if (!('value' in state)) state.value = typeof initial === 'function' ? (initial as () => unknown)() : initial
      return [state.value, (next: unknown) => { state.value = typeof next === 'function' ? (next as (v: unknown) => unknown)(state.value) : next }]
    },
    useRef: (initial: unknown) => slot().value ??= { current: initial },
    useMemo: memo,
    useCallback: (fn: unknown, deps: readonly unknown[]) => memo(() => fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]) => {
      const state = slot()
      if (same(deps, state.deps)) return
      state.deps = deps
      hooks.effects.push(() => { state.cleanup?.(); state.cleanup = fn() || undefined })
    }
  }
})
import { useAssetEffects } from '../../src/renderer/assets/effects/useAssetEffects'

const effect = (id: string): AssetEffect => ({ id, kind: 'shake' }) as unknown as AssetEffect
let file: AssetEffect[], reads: (() => void)[], listeners: Set<(event: ChangedEvent) => void>, asset = 0
const flush = async (): Promise<void> => { for (let n = 0; n < 20; n++) await Promise.resolve() }
function render(): ReturnType<typeof useAssetEffects> {
  for (let n = 0; ; n++) {
    hooks.cursor = 0
    const value = useAssetEffects('g', `asset-${asset}`)
    const effects = hooks.effects.splice(0)
    if (!effects.length || n > 20) return value
    for (const run of effects) run()
  }
}
const shown = (): string[] => render().list('walk').map(({ id }) => id)

beforeEach(async () => {
  hooks.slots = []; hooks.effects = []; reads = []; listeners = new Set(); file = [effect('a')]; asset++
  vi.stubGlobal('window', { wb: {
    // Reads the file as it is now; answers when the test says so.
    assetEffectsGet: () => { const targets = { walk: file }; return new Promise((resolve) => reads.push(() => resolve({ folder: '/f', problem: null, file: { targets } }))) },
    assetEffectsSave: async (_game: string, _asset: string, _target: string, list: AssetEffect[]) => { file = list; return { ok: true } },
    onChanged: (listener: (event: ChangedEvent) => void) => { listeners.add(listener); return () => listeners.delete(listener) }
  } })
  render()
  reads.shift()!()
  await flush()
  expect(shown()).toEqual(['a'])
})
const changedOutside = (): void => { for (const listener of listeners) listener({ gameId: 'g', scope: 'assetEffects' }) }

it('a read that began before an edit does not bring the old list back once the edit is saved', async () => {
  changedOutside()
  render().change('walk', [effect('a'), effect('b')])
  expect(await render().whenSaved('walk')).toBe(true)
  reads.shift()!()
  await flush()
  expect(shown()).toEqual(['a', 'b'])
  reads.shift()!()
  await flush()
  expect(shown()).toEqual(['a', 'b'])
})

it('an older read that answers last does not replace the newer one', async () => {
  changedOutside()
  file = [effect('c')]
  changedOutside()
  reads[1]()
  await flush()
  reads[0]()
  await flush()
  expect(shown()).toEqual(['c'])
})
