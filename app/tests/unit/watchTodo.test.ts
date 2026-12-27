import { expect, it, vi } from 'vitest'
import { watchTodo } from '../../src/renderer/todo/watchTodo'

it('clears old counts, backs off while writes continue and pauses when hidden', async () => {
  vi.useFakeTimers()
  const page = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', globalThis)
  const read = vi.fn().mockResolvedValueOnce(1).mockRejectedValue(new Error('changed'))
  const show = vi.fn()
  const reader = watchTodo(read, show)
  try {
    await vi.advanceTimersByTimeAsync(150)
    expect(show).toHaveBeenLastCalledWith(1)
    reader.load()
    expect(show).toHaveBeenLastCalledWith(null)
    for (const delay of [150, 300, 600, 1200, 2000, 2000]) {
      const n = read.mock.calls.length
      await vi.advanceTimersByTimeAsync(delay - 1)
      expect(read).toHaveBeenCalledTimes(n)
      await vi.advanceTimersByTimeAsync(1)
      expect(read).toHaveBeenCalledTimes(n + 1)
    }
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(read).toHaveBeenCalledTimes(7)
    read.mockResolvedValue(2)
    page.hidden = false
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(show).toHaveBeenLastCalledWith(2)
  } finally {
    reader.stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
