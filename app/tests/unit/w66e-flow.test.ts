// W66e: after 「한꺼번에 가져오기」 the picked row and its detail say the same install state (A4-1); the settings dialog
// keeps no spare height between its rows (U1); 「잘 됐는지 보기」 can still see the profile write after the dialog is
// opened again (L4). Screens run with a small hook stand-in (no DOM) against the real import core.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isValidElement, type ReactElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyImport, planImport } from '../../src/main/aixel/importApi'
import { readLibraryView } from '../../src/main/aixel/library'
import { AixelImport } from '../../src/renderer/assets/aixel/AixelImport'
import { useAixelSettings } from '../../src/renderer/settings/AixelSettings'
import { aixelTorchFixture } from '../fixtures/aixel-torch'

type Slot = { value?: unknown; deps?: readonly unknown[] }
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], effects: [] as (() => void)[] }))
vi.mock('react', async (original) => {
  const slot = (): Slot => hooks.slots[hooks.cursor++] ??= {}
  const same = (state: Slot, deps?: readonly unknown[]): boolean =>
    !!deps && !!state.deps && deps.length === state.deps.length && deps.every((d, i) => Object.is(d, state.deps![i]))
  return { ...await original<typeof import('react')>(),
    useId: () => 'a',
    useContext: () => undefined,
    useState: (initial: unknown) => {
      const state = slot()
      if (!('value' in state)) state.value = typeof initial === 'function' ? (initial as () => unknown)() : initial
      return [state.value, (next: unknown) => { state.value = typeof next === 'function' ? (next as (v: unknown) => unknown)(state.value) : next }]
    },
    useRef: (initial: unknown) => {
      const state = slot()
      if (!('value' in state)) state.value = { current: initial }
      return state.value
    },
    useMemo: (fn: () => unknown, deps?: readonly unknown[]) => {
      const state = slot()
      if (!same(state, deps)) { state.value = fn(); state.deps = deps }
      return state.value
    },
    useCallback: (fn: unknown, deps?: readonly unknown[]) => {
      const state = slot()
      if (!same(state, deps)) { state.value = fn; state.deps = deps }
      return state.value
    },
    useEffect: (fn: () => void, deps?: readonly unknown[]) => {
      const state = slot()
      if (same(state, deps)) return
      state.deps = deps
      hooks.effects.push(fn)
    },
    useLayoutEffect: () => undefined
  }
})
vi.mock('../../src/renderer/ui', () => ({ Button: 'button' }))

type Element = ReactElement<Record<string, unknown>>
const elements = (root: unknown): Element[] => Array.isArray(root) ? root.flatMap(elements)
  : isValidElement<Record<string, unknown>>(root) ? [root, ...elements(root.props.children)] : []
const textOf = (root: unknown): string => Array.isArray(root) ? root.map(textOf).join('')
  : isValidElement<Record<string, unknown>>(root) ? textOf(root.props.children) : typeof root === 'string' || typeof root === 'number' ? String(root) : ''

let root = ''
beforeEach(() => { hooks.slots = []; hooks.effects = []; root = mkdtempSync(join(tmpdir(), 'w66e-')) })
afterEach(() => { vi.unstubAllGlobals(); rmSync(root, { recursive: true, force: true }) })

it('after 한꺼번에 가져오기 the detail of the picked bundle is compared again, so it no longer offers 가져오기 (A4-1)', async () => {
  const torch = aixelTorchFixture(root)
  torch.publish(1, 16)
  const library = join(root, 'library')
  const assetId = '337a34b3-6d1e-4fdb-9329-ebc676404a89'
  const plans: string[] = []
  const api: Record<string, unknown> = {
    aixelLibrary: vi.fn(async () => readLibraryView({ path: torch.game, aixelLibrary: library }, { gameId: 'g' })),
    aixelPlan: vi.fn(async (_game: string, bundle: string) => { const plan = planImport(bundle, torch.game); plans.push(plan.status); return plan }),
    aixelApply: vi.fn(async (_game: string, request: Parameters<typeof applyImport>[1]) => applyImport(torch.game, request)),
    aixelAffectedRooms: vi.fn(async () => []), aixelPlacedActors: vi.fn(async () => [])
  }
  vi.stubGlobal('window', Object.assign(new EventTarget(), { wb: new Proxy(api, { get: (target, key: string) => target[key] ?? (async () => null) }) }))
  let tree: unknown
  const render = (): void => {
    hooks.cursor = 0
    const screen = AixelImport({ gameId: 'g', focus: assetId, from: { label: '에셋', back: '돌아가기', onBack: () => undefined }, onRooms: () => undefined, onSkills: () => undefined } as unknown as Parameters<typeof AixelImport>[0])
    // AixelImport only keeps the picked library; the screen itself is the component it returns.
    tree = (screen.type as (props: unknown) => unknown)(screen.props)
    for (const effect of hooks.effects.splice(0)) effect()
  }
  const settle = async (): Promise<void> => { for (let n = 0; n < 12; n++) { await new Promise((done) => setTimeout(done, 0)); render() } }
  render(); await settle()
  expect(plans.at(-1)).toBe('first-install')
  const goButton = (): Element | undefined => elements(tree).find((e) => e.type === 'button' && e.props.className === 'ai-go')
  expect(textOf(goButton())).toBe('가져오기')

  const batch = elements(tree).find((e) => e.type === 'button' && textOf(e).includes('한꺼번에 가져오기'))
  expect(batch).toBeDefined()
  ;(batch!.props.onClick as () => void)()
  await settle()

  expect((api.aixelApply as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1)
  // The plan the detail shows now is read after the install: the same version, nothing more to import.
  expect(plans.at(-1)).toBe('same')
  // Review 8: what the screen shows — the list row and the detail agree, and the detail no longer offers 가져오기.
  const picked = elements(tree).find((e) => e.type === 'button' && e.props['aria-current'] === 'true')
  expect(textOf(picked)).toContain('같은 묶음')
  const detail = elements(tree).find((e) => e.type === 'footer' && e.props.className === 'ai-bar')
  expect(detail).toBeDefined()
  expect(textOf(detail)).toContain('같은 묶음')
  expect(goButton()).toBeUndefined()
})

it('the settings dialog grid starts its rows at the top instead of spreading the spare height between them (U1)', () => {
  const css = readFileSync(join(__dirname, '../../src/renderer/settings/settings.css'), 'utf8')
  const rule = css.match(/\.settings > \.settings-grid \{[^}]*row-gap[^}]*\}/)?.[0] ?? ''
  expect(rule).toMatch(/align-content:\s*start/)
})

it('opened again, the settings name the profile version aixel reads, not only right after the pick (L4)', async () => {
  const listen: { changed: ((event: { gameId: string | null; scope: string }) => void) | null } = { changed: null }
  const settings = vi.fn(async () => ({ library: '/lib/aixel', profileAuto: true, app: '/apps/aixel', profile: { version: 5, writtenAt: '2026-12-13T02:29:00.000Z' } }))
  vi.stubGlobal('window', { wb: {
    aixelSettings: settings,
    onChanged: (fn: typeof listen.changed) => { listen.changed = fn; return () => { listen.changed = null } }
  } })
  let tree: unknown
  const render = (): void => {
    hooks.cursor = 0
    const parts = useAixelSettings({ gameId: 'g', gameName: '녹슨 종탑' })
    tree = [parts.library, parts.details]
    for (const effect of hooks.effects.splice(0)) effect()
  }
  render()
  for (let n = 0; n < 5; n++) { await Promise.resolve(); render() }
  const status = (): string => textOf(elements(tree).find((e) => e.props.role === 'status'))
  expect(status()).toContain('녹슨 종탑 프로필 5판을 aixel에 썼습니다')
  // Review 5: written again by itself while the dialog is open (another setting changed) — the line follows.
  settings.mockResolvedValue({ library: '/lib/aixel', profileAuto: true, app: '/apps/aixel', profile: { version: 6, writtenAt: '2026-12-13T02:40:00.000Z' } })
  listen.changed?.({ gameId: 'g', scope: 'settings' })
  for (let n = 0; n < 5; n++) { await Promise.resolve(); render() }
  expect(status()).toContain('녹슨 종탑 프로필 6판을 aixel에 썼습니다')
})

it('a room whose stages are all done reads 완성 in the list, and a stopped request before its first stage does not (T4-e, review 4)', async () => {
  const { roomsOf } = await import('../../src/renderer/assets/home/RoomList')
  const row = { title: '사본방', kind: 'map', task: '', updatedAt: '', queued: null, inGame: false }
  const rows = roomsOf({ makes: [{ ...row, char: 'done_room', stage: '완성', state: 'idle' }, { ...row, char: 'stale_room', stage: null, state: 'stopped' }], registered: [] } as unknown as Parameters<typeof roomsOf>[0])
  expect(rows.map((room) => room.stage)).toEqual(['완성', '방 콘셉트'])
})

it('an effect piece is named with its effect and where it plays, never its ID or attach code (T4-d)', async () => {
  const { pieceText } = await import('../../src/shared/skillFeedback')
  const piece = { id: 'p1', kind: 'effect', trigger: { kind: 'hit' }, delayMs: 20, effect: 'aixel-2s9uh31', attach: 'weapon', offsetX: 0, offsetY: 0, scale: 1, flip: false } as unknown as Parameters<typeof pieceText>[0]
  const named = pieceText(piece, [], (id) => id === 'aixel-2s9uh31' ? '녹 불똥' : undefined)
  expect(named).toContain('녹 불똥 · 무기 끝')
  expect(pieceText(piece)).not.toMatch(/aixel-|weapon/)
})

it('a tileset image list names its known files in words (A4-3)', async () => {
  const { staticFileLabel } = await import('../../src/renderer/assets/StaticAssetPreview')
  expect([staticFileLabel('tileset', 'tiles'), staticFileLabel('tileset', 'lower'), staticFileLabel('material', 'tiles')]).toEqual(['타일 시트', '아래 바탕', '재질 그림'])
  // W176: an aixel file is named after its id.
  expect(['', '.poses'].map((end) => staticFileLabel('item', 'aixel_7mjvqh1dcs9p39v4thufsj4msi' + end))).toEqual(['그림', '쥔 자세들'])
})
