// W65c: linking an aixel library in 게임 설정 tells the dialog (so the 게임 팔레트 tab reads again) and says what the
// automatic profile write did, with its version or why it failed. The component runs with a small hook stand-in (no DOM).
import { isValidElement, type ReactElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAixelSettings } from '../../src/renderer/settings/AixelSettings'

type Slot = { value?: unknown; deps?: readonly unknown[] }
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], effects: [] as (() => void)[] }))
vi.mock('react', async (original) => {
  const slot = (): Slot => hooks.slots[hooks.cursor++] ??= {}
  return { ...await original<typeof import('react')>(),
    useId: () => 'a',
    useState: (initial: unknown) => {
      const state = slot()
      if (!('value' in state)) state.value = initial
      return [state.value, (next: unknown) => { state.value = typeof next === 'function' ? (next as (v: unknown) => unknown)(state.value) : next }]
    },
    useRef: (initial: unknown) => {
      const state = slot()
      if (!('value' in state)) state.value = { current: initial }
      return state.value
    },
    useEffect: (fn: () => void, deps?: readonly unknown[]) => {
      const state = slot()
      if (deps && state.deps && deps.every((d, i) => Object.is(d, state.deps![i]))) return
      state.deps = deps
      hooks.effects.push(fn)
    }
  }
})
vi.mock('../../src/renderer/ui', () => ({ Button: 'button' }))

type Element = ReactElement<Record<string, unknown>>
let onLinked: ReturnType<typeof vi.fn<() => void>>
let tree: unknown
const render = (): void => {
  hooks.cursor = 0
  const parts = useAixelSettings({ gameId: 'g', gameName: '녹슨 종탑', onLinked })
  tree = [parts.library, parts.details]
  for (const effect of hooks.effects.splice(0)) effect()
}
const settle = async (): Promise<void> => { for (let n = 0; n < 5; n++) { await Promise.resolve(); render() } }
const elements = (root: unknown): Element[] => Array.isArray(root) ? root.flatMap(elements)
  : isValidElement<Record<string, unknown>>(root) ? [root, ...elements(root.props.children)] : []
const textOf = (root: unknown): string => Array.isArray(root) ? root.map(textOf).join('')
  : isValidElement<Record<string, unknown>>(root) ? textOf(root.props.children) : typeof root === 'string' || typeof root === 'number' ? String(root) : ''
const status = (): string => textOf(elements(tree).find((e) => e.props.role === 'status'))
const details = (): string => textOf((tree as unknown[])[1])
const pressPick = async (): Promise<void> => {
  (elements(tree).find((e) => e.type === 'button' && textOf(e) === '폴더 고르기')!.props.onClick as () => void)()
  await settle()
}

const api = {
  aixelSettings: vi.fn(async () => ({ library: null, profileAuto: true, app: '/apps/aixel' })),
  aixelPickLibrary: vi.fn(),
  onChanged: () => () => undefined
}
beforeEach(() => {
  hooks.slots = []; hooks.effects = []; onLinked = vi.fn()
  vi.stubGlobal('window', { wb: api })
})
afterEach(() => vi.unstubAllGlobals())

it('tells the dialog a library was linked and names the profile version it wrote', async () => {
  api.aixelPickLibrary.mockResolvedValue({ library: '/lib/aixel', profile: { status: 'written', path: '/lib/aixel/profiles/g.json', version: 3 } })
  render(); await settle()
  await pressPick()
  expect(onLinked).toHaveBeenCalledTimes(1)
  expect(status()).toBe('라이브러리를 이었습니다 · 녹슨 종탑 프로필 3판을 aixel에 썼습니다.')
})

it('does not claim a profile it failed to write', async () => {
  api.aixelPickLibrary.mockResolvedValue({ library: '/lib/aixel', profile: { status: 'failed', why: '쓸 수 없는 폴더' } })
  render(); await settle()
  await pressPick()
  expect(status()).toBe('라이브러리를 이었지만 게임 프로필을 쓰지 못했습니다: 쓸 수 없는 폴더')
})

it('a refused folder links nothing', async () => {
  api.aixelPickLibrary.mockResolvedValue({ problem: 'aixel 라이브러리가 아닙니다' })
  render(); await settle()
  await pressPick()
  expect(onLinked).not.toHaveBeenCalled()
})

it('keeps the library in sight and puts the profile switch, writing by hand and the app folder in 자세히 (W65 review 5)', async () => {
  render(); await settle()
  expect(textOf((tree as unknown[])[0])).not.toContain('게임 프로필 지금 쓰기')
  expect(details()).toContain('게임 프로필 지금 쓰기')
  expect(details()).toContain('저절로 다시 씁니다')
  expect(details()).toContain('aixel 앱 폴더')
})
