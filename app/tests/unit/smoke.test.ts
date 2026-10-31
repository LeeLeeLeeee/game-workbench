import { describe, expect, it } from 'vitest'
import { IPC } from '../../src/shared/ipc'

describe('smoke', () => {
  it('has unique IPC channel names', () => {
    const channels = Object.values(IPC)
    expect(new Set(channels).size).toBe(channels.length)
  })
})
