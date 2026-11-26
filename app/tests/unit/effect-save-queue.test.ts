import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newEffect } from '../../src/shared/assetEffects'
import type { ActionResult } from '../../src/shared/types'
import { EffectSaveQueue, type SaveProgress } from '../../src/renderer/assets/effects/effectSaveQueue'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('EffectSaveQueue (F1 review P2-1)', () => {
  it('saves every target changed together even when one fails, keeps the failed one to send again', async () => {
    const sent: string[] = []
    let refuse = true
    const send = async (target: string): Promise<ActionResult> => {
      sent.push(target)
      return target === '..walk' && refuse ? { ok: false, message: '에셋 폴더 밖의 대상입니다: ..walk' } : { ok: true }
    }
    let last: SaveProgress | null = null
    const queue = new EffectSaveQueue(send, (p) => { last = p })
    queue.change('..walk', [newEffect('shake', 'a')])
    queue.change('idle', [newEffect('shake', 'b')])
    expect(last!.saving).toBe(true)
    await vi.advanceTimersByTimeAsync(250)
    expect(sent).toEqual(['..walk', 'idle'])
    expect(last!.saving).toBe(false)
    expect([...last!.failures.keys()]).toEqual(['..walk'])
    expect(queue.hasFailures).toBe(true)

    // The next save sends the failed list again with what changed since.
    refuse = false
    queue.change('attack', [])
    await vi.advanceTimersByTimeAsync(250)
    expect(sent).toEqual(['..walk', 'idle', '..walk', 'attack'])
    expect(last!.failures.size).toBe(0)
    expect(await queue.whenDone()).toBe(true)
  })

  it('sends the latest list of a target once it rests', async () => {
    const sent: string[] = []
    const queue = new EffectSaveQueue(async (target, list) => { sent.push(`${target}:${list.length}`); return { ok: true } }, () => undefined)
    queue.change('walk', [newEffect('shake', 'a')])
    await vi.advanceTimersByTimeAsync(100)
    queue.change('walk', [newEffect('shake', 'a'), newEffect('glow', 'b')])
    await vi.advanceTimersByTimeAsync(250)
    expect(sent).toEqual(['walk:2'])
  })
})
