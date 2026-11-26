// V1 re-review P2-2: while the sound page reloads its sound (a save or a file change), the play mark is off and 재생
// starts nothing; the old sound is not played again. The page is rendered one level deep with a fake SoundAudio.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'

type Slot = { deps?: readonly unknown[]; value?: unknown; cleanup?: void | (() => void) }
interface FakeAudio {
  loading: boolean
  items: Map<string, { detail: unknown; buffer: object | null; analysis: unknown; problem: string | null }>
  unlock: () => void; stop: () => void; play: (...args: unknown[]) => boolean; isPlaying: () => boolean
}
const h = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], pending: [] as (() => void)[], updated: false, audio: null as FakeAudio | null }))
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
    useContext: () => null,
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
      const at = h.cursor++, old = h.slots[at]
      if (same(old?.deps, deps)) return
      h.pending.push(() => { old?.cleanup?.(); h.slots[at] = { deps, cleanup: effect() } })
    }
  }
})
vi.mock('../../src/renderer/assets/sound/useSoundAudio', () => ({ useSoundAudio: () => h.audio }))
import { SoundPage } from '../../src/renderer/assets/sound/SoundPage'

type Node = ReactElement<Record<string, unknown>>
let tree: ReactNode

function render(): void {
  for (let n = 0; n < 20; n++) {
    h.cursor = 0; h.pending = []; h.updated = false
    tree = SoundPage({ gameId: 'g', id: 'sound-1', onBack: vi.fn() })
    for (const effect of h.pending) effect()
    if (!h.updated) return
  }
  throw new Error('render did not settle')
}
function nodes(node: ReactNode = tree): Node[] {
  if (Array.isArray(node)) return node.flatMap((child) => nodes(child ?? null))
  if (typeof node !== 'object' || node === null || !('props' in node)) return []
  const element = node as Node
  const inside = [element.props.children ?? null, ...['head', 'view', 'stage', 'read', 'side', 'overlay'].map((slot) => (element.props[slot] ?? null) as ReactNode)]
  return [element, ...nodes(inside as ReactNode[])]
}
const playButton = (): Node => nodes().find((node) => node.props['aria-label'] === '재생')!
const playMark = (): Node | undefined => nodes().find((node) => node.props.className === 'sound-at')

const sound = { version: 1, id: 'sound-1', name: '타격', file: 'source.ogg', loop: true }
const analysis = { durationMs: 800, sampleRate: 48000, channels: 1, leadingMs: 0, peakDb: -6, waveform: [0.5, 0.4], silent: false, late: false, hot: false }
const loaded = (buffer: object) => new Map([['sound-1', { detail: { id: 'sound-1', dir: '', sound, audio: 'data:', problem: null }, buffer, analysis, problem: null }]])

beforeEach(() => {
  h.slots = []
  h.audio = { loading: false, items: loaded({ name: 'first' }), unlock: vi.fn(), stop: vi.fn(), play: vi.fn(() => true), isPlaying: () => false }
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
})
afterEach(() => { vi.unstubAllGlobals() })

describe('sound page during a reload', () => {
  it('hides the play mark and starts nothing until the new sound is decoded', () => {
    const audio = h.audio!
    render()
    ;(playButton().props.onClick as () => void)(); render()
    expect(audio.play).toHaveBeenCalledTimes(1)
    expect(playButton().props.pressed).toBe(true)
    expect(playMark()).toBeDefined()
    // A save or a file change starts the reload: the old buffer is still there, the sound has stopped.
    audio.loading = true; render()
    expect(playButton().props.pressed).toBe(false)
    expect(playButton().props.disabled).toBe(true)
    expect(playMark()).toBeUndefined()
    ;(playButton().props.onClick as () => void)(); render()
    expect(audio.play).toHaveBeenCalledTimes(1)
    // The new sound is in: play is on again and nothing is marked as playing.
    audio.loading = false; audio.items = loaded({ name: 'second' }); render()
    expect(playButton().props.disabled).toBe(false)
    expect(playButton().props.pressed).toBe(false)
    expect(playMark()).toBeUndefined()
  })
})
