import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMakerView } from '../../src/renderer/assets/home/AssetPage'
import type { MakerView } from '../../src/shared/types'

const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], effects: [] as (() => void)[], deps: new Map<number, readonly unknown[]>() }))
vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    const at = hooks.cursor++
    if (!(at in hooks.slots)) hooks.slots[at] = initial
    return [hooks.slots[at], (value: unknown) => { hooks.slots[at] = value }]
  },
  useCallback: (fn: unknown, deps: readonly unknown[]) => {
    const at = hooks.cursor++, old = hooks.deps.get(at)
    if (!old || !deps.every((v, i) => Object.is(v, old[i]))) { hooks.deps.set(at, deps); hooks.slots[at] = fn }
    return hooks.slots[at]
  },
  useEffect: (fn: () => void, deps: readonly unknown[]) => {
    const at = hooks.cursor++, old = hooks.deps.get(at)
    if (old && deps.every((v, i) => Object.is(v, old[i]))) return
    hooks.deps.set(at, deps); hooks.effects.push(fn)
  }
}))
vi.mock('../../src/renderer/assets/maker/Progress', () => ({ Progress: () => null }))
vi.mock('../../src/renderer/assets/maker/MakerActions', () => ({ MakerActions: () => null }))
vi.mock('../../src/renderer/assets/maker/kindScreens', () => ({ screenOf: () => null }))
vi.mock('../../src/renderer/ui', () => ({ Button: 'button', Icon: 'i' }))
const requests: ((value: MakerView | null) => void)[] = []
let changed: () => void
function render() {
  hooks.cursor = 0
  const result = useMakerView('g', 'potion')
  for (const effect of hooks.effects.splice(0)) effect()
  return result
}
const view = (displayName: string) => ({ displayName } as MakerView)
beforeEach(() => {
  hooks.cursor = 0; hooks.slots = []; hooks.effects = []; hooks.deps.clear(); requests.length = 0
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), wb: {
    makerGet: () => new Promise<MakerView | null>((resolve) => requests.push(resolve)),
    onChanged: (cb: (event: { gameId: string; scope: string }) => void) => { changed = () => cb({ gameId: 'g', scope: 'maker' }); return () => undefined }
  } })
})
afterEach(() => vi.unstubAllGlobals())
describe('asset detail refresh ordering', () => {
  it('does not let a slower previous read replace the newer status', async () => {
    render(); changed()
    expect(requests).toHaveLength(2)
    requests[1](view('새 결과: 내 차례')); await Promise.resolve()
    expect(render().view?.displayName).toBe('새 결과: 내 차례')
    requests[0](view('이전 결과: 작업 중')); await Promise.resolve()
    expect(render().view?.displayName).toBe('새 결과: 내 차례')
  })
})
