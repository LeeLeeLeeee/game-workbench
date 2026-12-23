import type { ReactElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderOnce, resetHooks, unmountHooks } from '../fixtures/react-hooks'

vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(), ...(await import('../fixtures/react-hooks')).hookStandIns
}))
import { NumberInput } from '../../src/renderer/gym/NumberInput'

type Field = ReactElement<{ onChange: (event: unknown) => void; onBlur: (event: unknown) => void }>
function render(onCommit: (value: number) => void): Field['props'] {
  return (renderOnce(() => NumberInput({ value: 5, min: 0, max: 10, label: '값', onCommit })) as Field).props
}
const type = (field: Field['props'], value: string): void => field.onChange({ target: { value } })

beforeEach(() => { resetHooks(); vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('keeps a value typed just before the field goes away, once, with the newest handler', () => {
  const old = vi.fn(), now = vi.fn()
  type(render(old), '7')
  render(now)
  unmountHooks()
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
  unmountHooks()
  expect(now).toHaveBeenCalledOnce()
})
