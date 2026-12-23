import type { ReactElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: () => void }
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as Slot[], effects: [] as (() => void)[] }))
vi.mock('react', async (original) => {
  const slot = (): Slot => hooks.slots[hooks.cursor++] ??= {}
  return { ...await original<typeof import('react')>(),
    useState: (initial: unknown) => { const state = slot(); if (!('value' in state)) state.value = initial; return [state.value, (next: unknown) => { state.value = next }] },
    useRef: (initial: unknown) => slot().value ??= { current: initial },
    useEffect: (fn: () => void | (() => void)) => {
      const state = slot()
      if (state.deps) return
      state.deps = []
      hooks.effects.push(() => { state.cleanup = fn() || undefined })
    }
  }
})
import { NumberInput } from '../../src/renderer/gym/NumberInput'

type Field = ReactElement<{ onChange: (event: unknown) => void; onBlur: (event: unknown) => void }>
function render(onCommit: (value: number) => void): Field['props'] {
  hooks.cursor = 0
  const field = NumberInput({ value: 5, min: 0, max: 10, label: '값', onCommit }) as Field
  for (const effect of hooks.effects.splice(0)) effect()
  return field.props
}
const type = (field: Field['props'], value: string): void => field.onChange({ target: { value } })
const close = (): void => { for (const slot of hooks.slots) slot.cleanup?.() }

beforeEach(() => { hooks.slots = []; hooks.effects = []; vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('keeps a value typed just before the field goes away, once, with the newest handler', () => {
  const old = vi.fn(), now = vi.fn()
  type(render(old), '7')
  render(now)
  close()
  vi.advanceTimersByTime(1000)
  expect(old).not.toHaveBeenCalled()
  expect(now.mock.calls).toEqual([[7]])
})

it('uses the newest handler after the pause too, and leaves out what is out of range or already kept', () => {
  const old = vi.fn(), now = vi.fn()
  type(render(old), '7')
  render(now)
  vi.advanceTimersByTime(400)
  expect(old).not.toHaveBeenCalled()
  expect(now.mock.calls).toEqual([[7]])
  type(render(now), '70')
  close()
  expect(now).toHaveBeenCalledOnce()
})
