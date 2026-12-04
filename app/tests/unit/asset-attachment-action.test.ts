import { beforeEach, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import type { ChangedEvent, MakerAttachment } from '../../src/shared/types'

// 에셋 한 장's 「방향 세트 붙이기」: a read that failed once left its error beside the button after a later read worked
// (renderer 10, docs/design/app-update/research/w26-poteto-renderer.md).
type Slot = { deps?: readonly unknown[]; value?: unknown; cleanup?: void | (() => void) }
const h = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], pending: [] as (() => void)[] }))
vi.mock('react', async (original) => {
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  return { ...await original<typeof import('react')>(),
    useState: (initial: unknown) => {
      const at = h.cursor++
      if (!(at in h.slots)) h.slots[at] = { value: initial }
      return [h.slots[at].value, (next: unknown) => { h.slots[at].value = typeof next === 'function' ? (next as (old: unknown) => unknown)(h.slots[at].value) : next }]
    },
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
      const at = h.cursor++, old = h.slots[at]
      if (same(old?.deps, deps)) return
      h.pending.push(() => { old?.cleanup?.(); h.slots[at] = { deps, cleanup: effect() } })
    }
  }
})
import { AttachmentAction } from '../../src/renderer/assets/AssetsTab'

let tree: ReactNode
let changed: ((event: ChangedEvent) => void) | null = null
const makerAttachment = vi.fn<() => Promise<MakerAttachment | null>>()
function render(): void {
  h.cursor = 0; h.pending = []
  tree = AttachmentAction({ gameId: 'g', asset: 'knight', onOpen: vi.fn() })
  for (const effect of h.pending) effect()
}
const settle = async (): Promise<void> => { for (let n = 0; n < 5; n++) await Promise.resolve(); render() }
function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join('')
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (isValidElement<{ children?: ReactNode }>(node)) return text(node.props.children)
  return ''
}

beforeEach(() => {
  h.slots = []; changed = null; makerAttachment.mockReset()
  vi.stubGlobal('window', { wb: {
    makerAttachment,
    onChanged: (listener: (event: ChangedEvent) => void) => { changed = listener; return () => undefined },
    onAgentRun: () => () => undefined
  } })
})

it('drops the read error once a later read works', async () => {
  makerAttachment.mockRejectedValueOnce(new Error('writing'))
  render(); await settle()
  expect(text(tree)).toContain('붙일 수 있는지 확인하지 못했습니다.')

  makerAttachment.mockResolvedValueOnce({ kind: 'directions', reason: null })
  changed!({ gameId: 'g', scope: 'maker' }); await settle()
  expect(text(tree)).toContain('방향 세트 붙이기')
  expect(text(tree)).not.toContain('확인하지 못했습니다')
})
