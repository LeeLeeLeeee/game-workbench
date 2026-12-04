import { beforeEach, expect, it, vi } from 'vitest'

// 스킬·피격 실험: switching the 피격자 closed the old target's bitmaps while the replay could still paint them
// (renderer 7, docs/design/app-update/research/w26-poteto-renderer.md). A closed ImageBitmap throws in drawImage.
type Slot = { deps?: readonly unknown[]; value?: unknown; cleanup?: void | (() => void) }
const h = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], pending: [] as (() => void)[] }))
vi.mock('react', async (original) => {
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  return { ...await original<typeof import('react')>(),
    useState: (initial: unknown) => {
      const at = h.cursor++
      if (!(at in h.slots)) h.slots[at] = { value: initial }
      return [h.slots[at].value, (next: unknown) => { h.slots[at].value = next }]
    },
    useMemo: (make: () => unknown, deps: readonly unknown[]) => {
      const at = h.cursor++
      if (!same(h.slots[at]?.deps, deps)) h.slots[at] = { deps, value: make() }
      return h.slots[at].value
    },
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
      const at = h.cursor++, old = h.slots[at]
      if (same(old?.deps, deps)) return
      h.pending.push(() => { old?.cleanup?.(); h.slots[at] = { deps, cleanup: effect() } })
    }
  }
})
class FakeBitmap { closed = false; constructor(public src: string) {} close(): void { this.closed = true } }
const decoded: FakeBitmap[] = []
vi.mock('../../src/renderer/gym/playDraw', () => ({
  decodeImage: async (src: string) => { const bitmap = new FakeBitmap(src); decoded.push(bitmap); return bitmap }
}))
vi.mock('../../src/renderer/assets/sprite', () => ({ readPixels: () => null }))
import { useOwnedBitmaps } from '../../src/renderer/gym/stageAssets'

let sources: ReadonlyMap<string, string>
let shown: ReadonlyMap<string, ImageBitmap>
function render(): void {
  h.cursor = 0; h.pending = []
  shown = useOwnedBitmaps(sources)
  // React runs every cleanup of a commit before its effects; the effects here run in order, so check what a paint sees.
  for (const effect of h.pending) effect()
}
const settle = async (): Promise<void> => { for (let n = 0; n < 5; n++) await Promise.resolve(); render() }
const closedShown = (): boolean => [...shown.values()].some((bitmap) => (bitmap as unknown as FakeBitmap).closed)

beforeEach(() => { h.slots = []; decoded.length = 0 })

it('never hands a closed bitmap to the paint while the target changes, and closes the old set once replaced', async () => {
  sources = new Map([['t:idle', 'data:knight-idle']])
  render(); await settle()
  const knight = shown.get('t:idle') as unknown as FakeBitmap
  expect(knight.src).toBe('data:knight-idle')

  // Another 피격자 with the same motion name: until its pictures are read the replay gets nothing, not the closed knight.
  sources = new Map([['t:idle', 'data:slime-idle']])
  render()
  expect(closedShown()).toBe(false)
  expect(shown.has('t:idle')).toBe(false)

  await settle()
  expect((shown.get('t:idle') as unknown as FakeBitmap).src).toBe('data:slime-idle')
  expect(closedShown()).toBe(false)
  expect(knight.closed).toBe(true)
})

it('closes a set that finished reading after it was no longer wanted', async () => {
  sources = new Map([['t:idle', 'data:knight-idle']])
  render()
  sources = new Map([['t:idle', 'data:slime-idle']])
  render(); await settle()
  expect(decoded.find((bitmap) => bitmap.src === 'data:knight-idle')?.closed).toBe(true)
  expect(closedShown()).toBe(false)
})

it('reads another 피격자 whose picture has the same id, length and ending as the last one', async () => {
  // Review W26-1c-final 2: a key of id, length and the last 24 characters kept the first target's bitmap.
  const tail = 'A'.repeat(24)
  sources = new Map([['t:idle', `data:knight-${tail}`]])
  render(); await settle()
  const knight = shown.get('t:idle') as unknown as FakeBitmap
  sources = new Map([['t:idle', `data:slime!-${tail}`]])
  render(); await settle()
  expect((shown.get('t:idle') as unknown as FakeBitmap).src).toBe(`data:slime!-${tail}`)
  expect(closedShown()).toBe(false)
  expect(knight.closed).toBe(true)
})
