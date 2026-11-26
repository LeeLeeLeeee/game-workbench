import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newEffect, type AssetEffect } from '../../src/shared/assetEffects'
import type { ActionResult } from '../../src/shared/types'
import { EffectSaveQueue, type SaveProgress } from '../../src/renderer/assets/effects/effectSaveQueue'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

/** A file stand-in and a send whose answers the test can hold back and decide. */
function harness() {
  const file = new Map<string, string>()
  const sent: string[] = []
  const held: { target: string; answer: (result: ActionResult) => void }[] = []
  let hold = false
  let refuse = new Set<string>()
  const send = (target: string, list: AssetEffect[]): Promise<ActionResult> => {
    const ids = list.map((e) => e.id).join('+') || '-'
    sent.push(`${target}:${ids}`)
    const decide = (result: ActionResult): ActionResult => { if (result.ok) file.set(target, ids); return result }
    if (hold) return new Promise((resolve) => held.push({ target, answer: (result) => resolve(decide(result)) }))
    return Promise.resolve(decide(refuse.has(target) ? { ok: false, message: `${target} 실패` } : { ok: true }))
  }
  return { file, sent, held, send, setHold: (on: boolean) => { hold = on }, setRefuse: (targets: string[]) => { refuse = new Set(targets) } }
}

const fx = (id: string): AssetEffect[] => [newEffect('shake', id)]

describe('EffectSaveQueue (F1 review P2-1, re-review P2-1/2)', () => {
  it('saves every target changed together even when one fails, and sends the failed one again with the next save', async () => {
    const h = harness()
    let last: SaveProgress | null = null
    const queue = new EffectSaveQueue(h.send)
    queue.subscribe((p) => { last = p })
    h.setRefuse(['..walk'])
    queue.change('..walk', fx('a'))
    queue.change('idle', fx('b'))
    expect(last!.saving).toBe(true)
    await vi.advanceTimersByTimeAsync(250)
    expect(h.sent).toEqual(['..walk:a', 'idle:b'])
    expect(last!.saving).toBe(false)
    expect([...last!.failures.keys()]).toEqual(['..walk'])
    h.setRefuse([])
    queue.change('attack', [])
    await vi.advanceTimersByTimeAsync(250)
    expect(h.sent).toEqual(['..walk:a', 'idle:b', '..walk:a', 'attack:-'])
    expect(last!.failures.size).toBe(0)
    expect(await queue.whenDone()).toBe(true)
  })

  it('sends the latest list of a target once it rests', async () => {
    const h = harness()
    const queue = new EffectSaveQueue(h.send)
    queue.change('walk', fx('a'))
    await vi.advanceTimersByTimeAsync(100)
    queue.change('walk', [...fx('a'), ...fx('b')])
    await vi.advanceTimersByTimeAsync(250)
    expect(h.sent).toEqual(['walk:a+b'])
  })

  it('never lets an old retry that fails late write over a newer list (the re-review order)', async () => {
    const h = harness()
    const queue = new EffectSaveQueue(h.send)
    // 1. walk's edit fails.
    h.setRefuse(['walk'])
    queue.change('walk', fx('edit'))
    await vi.advanceTimersByTimeAsync(250)
    expect(queue.failedTarget('walk')).toBe(true)
    // 2. Editing idle starts the retry of walk; its answer is held.
    h.setRefuse([])
    h.setHold(true)
    queue.change('idle', fx('idle'))
    await vi.advanceTimersByTimeAsync(250)
    expect(h.held.map((x) => x.target)).toEqual(['walk'])
    // 3. walk is reverted (an empty list) before that answer comes.
    queue.change('walk', [])
    await vi.advanceTimersByTimeAsync(250)
    // 4. The old retry fails; 5. the rest goes through and the revert saves.
    h.held.shift()!.answer({ ok: false, message: '옛 재시도 실패' })
    await vi.advanceTimersByTimeAsync(0)
    while (h.held.length > 0) { h.held.shift()!.answer({ ok: true }); await vi.advanceTimersByTimeAsync(0) }
    h.setHold(false)
    expect(h.file.get('walk')).toBe('-')
    expect(queue.failedTarget('walk')).toBe(false)
    // 6. Another edit never sends walk's old list again.
    queue.change('attack', fx('atk'))
    await vi.advanceTimersByTimeAsync(250)
    expect(await queue.whenDone()).toBe(true)
    expect(h.file.get('walk')).toBe('-')
    expect(h.sent.filter((s) => s === 'walk:edit')).toHaveLength(2)
  })

  it('goes on after the screen leaves; opening again shows the failure and the list not in the file', async () => {
    const h = harness()
    const queue = new EffectSaveQueue(h.send)
    let screen: SaveProgress | null = null
    const leave = queue.subscribe((p) => { screen = p })
    h.setHold(true)
    queue.change('walk', fx('new'))
    await vi.advanceTimersByTimeAsync(250)
    // The screen closes while the save is on its way (it sends what waits; nothing does).
    leave()
    void queue.flush()
    h.held.shift()!.answer({ ok: false, message: '폴더에 쓸 수 없습니다' })
    await vi.advanceTimersByTimeAsync(0)
    // The flush on leaving tries walk once more after the screen is gone; that fails too.
    expect(h.held.map((x) => x.target)).toEqual(['walk'])
    h.held.shift()!.answer({ ok: false, message: '폴더에 쓸 수 없습니다' })
    await vi.advanceTimersByTimeAsync(0)
    expect(screen!.saving).toBe(true)
    // Opening the asset again: the failure and the unsaved list are there.
    let reopened: SaveProgress | null = null
    queue.subscribe((p) => { reopened = p })
    expect([...reopened!.failures]).toEqual([['walk', '폴더에 쓸 수 없습니다']])
    expect([...queue.unsaved().keys()]).toEqual(['walk'])
    expect(queue.unsaved().get('walk')![0].id).toBe('new')
    // The next save sends it again.
    h.setHold(false)
    expect(await queue.whenDone()).toBe(true)
    expect(h.file.get('walk')).toBe('new')
    expect(queue.unsaved().size).toBe(0)
  })

  it('drops an edit made in a folder the asset is no longer in, and says so (re-review 2 P2-1)', async () => {
    const sent: string[] = []
    const queue = new EffectSaveQueue(async (target) => {
      sent.push(target)
      return target === 'walk' ? { ok: false, message: '에셋 폴더가 바뀌어 저장하지 않았습니다.', folderChanged: true } : { ok: true }
    })
    let last: SaveProgress | null = null
    queue.subscribe((p) => { last = p })
    queue.change('walk', fx('old'))
    queue.change('idle', fx('i'))
    await vi.advanceTimersByTimeAsync(250)
    expect([...last!.dropped]).toEqual([['walk', '에셋 폴더가 바뀌어 저장하지 않았습니다.']])
    expect(last!.failures.size).toBe(0)
    expect(queue.unsaved().has('walk')).toBe(false)
    // Never sent again.
    queue.change('attack', [])
    await vi.advanceTimersByTimeAsync(250)
    expect(sent).toEqual(['walk', 'idle', 'attack'])
  })

  it('remembers a file change heard while saving and asks for a read once the saves are done (re-review 2 P2-3)', async () => {
    const h = harness()
    const queue = new EffectSaveQueue(h.send)
    let last: SaveProgress | null = null
    queue.subscribe((p) => { last = p })
    expect(queue.heardChange()).toBe(true)
    h.setHold(true)
    queue.change('walk', fx('a'))
    await vi.advanceTimersByTimeAsync(250)
    // The file changes outside while walk's save is on its way: not read now.
    expect(queue.heardChange()).toBe(false)
    expect(last!.rereads).toBe(0)
    h.held.shift()!.answer({ ok: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(last!.saving).toBe(false)
    expect(last!.rereads).toBe(1)
  })
})
