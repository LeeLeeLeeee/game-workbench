import { beforeEach, expect, it, vi } from 'vitest'
import { renderOnce, resetHooks } from '../fixtures/react-hooks'

// 스킬·피격 실험: switching the 피격자 closed the old target's bitmaps while the replay could still paint them
// (renderer 7, docs/design/app-update/research/w26-poteto-renderer.md). A closed ImageBitmap throws in drawImage.

vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(), ...(await import('../fixtures/react-hooks')).hookStandIns
}))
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
  // React runs every cleanup of a commit before its effects; the effects here run in order, so check what a paint sees.
  shown = renderOnce(() => useOwnedBitmaps(sources))
}
const settle = async (): Promise<void> => { for (let n = 0; n < 5; n++) await Promise.resolve(); render() }
const closedShown = (): boolean => [...shown.values()].some((bitmap) => (bitmap as unknown as FakeBitmap).closed)

beforeEach(() => { resetHooks(); decoded.length = 0 })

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
