// W203: what a request wrote is looked for right after it, not when macOS signals it.
import { expect, it, vi } from 'vitest'
import { handle, onWritten } from '../../src/main/context'
import { IPC } from '../../src/shared/ipc'

const h = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>() }))
vi.mock('electron', () => ({ ipcMain: { handle: h.handlers.set.bind(h.handlers) } }))

it('tells after a request that writes, also one that failed halfway, and not after one that reads', async () => {
  const order: string[] = []
  onWritten(() => order.push('written'))
  handle('saveSkill', async () => { await Promise.resolve(); order.push('saved'); return { ok: false as const, message: '' } })
  handle('assetRestore', () => { throw new Error('반만 되돌림') })
  handle('removedAssets', () => ({ items: [], unread: [] }))
  const call = (method: keyof typeof IPC) => h.handlers.get(IPC[method])!(null, 'g')

  expect(await call('saveSkill')).toEqual({ ok: false, message: '' })
  expect(order).toEqual(['saved', 'written'])
  expect(() => call('assetRestore')).toThrow('반만 되돌림')
  expect(order).toEqual(['saved', 'written', 'written'])
  await call('removedAssets')
  expect(order).toHaveLength(3)
})
