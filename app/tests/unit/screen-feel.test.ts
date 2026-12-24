import { expect, it } from 'vitest'
import type { CombatEvent } from '../../src/shared/arena'
import { feedbackFlash, feedbackShake, hasFeel, screenFlash, skippedFlashes } from '../../src/shared/screenFeel'
import { DEFAULT_COMBAT, type Feedback } from '../../src/shared/play/types'

const touch = (time: number, targetId = 'A', more: Partial<CombatEvent> = {}): CombatEvent => ({ kind: 'hit', time, targetId, ...more }) as CombatEvent
const piece = (time: number, feedback: Partial<Feedback>, targetId: string | null = 'A'): CombatEvent => ({ kind: 'feedback', time, targetId, feedback }) as CombatEvent
const shows = (events: CombatEvent[], time: number, id: string | null = 'A'): boolean => feedbackFlash(events, time, id, 90, 0.5, '#ffffff').strength > 0

it('leaves out a flash that begins within 334 ms of the last one shown, not of one left out', () => {
  const events = [0, 200, 333, 334, 500, 700].map((time) => touch(time))
  expect(events.map(({ time }) => shows(events, time))).toEqual([true, false, false, true, false, true])
  expect(events.map(({ time }) => screenFlash(events, time, 40))).toEqual([0.4, 0, 0, 0.4, 0, 0.4])
  expect(skippedFlashes(events, { flash: 90, screenFlash: 0 }, DEFAULT_COMBAT).map(({ time }) => time)).toEqual([200, 333, 500])
  // Every touch still shakes.
  expect(events.every(({ time }) => feedbackShake(events, time + 3, 160, 6).x > 0)).toBe(true)
})

it('counts each body by itself and the screen once', () => {
  const events = [touch(0, 'A'), touch(0, 'B'), touch(100, 'C')]
  expect([shows(events, 5, 'A'), shows(events, 5, 'B'), shows(events, 105, 'C')]).toEqual([true, true, true])
  expect(screenFlash(events, 100, 40)).toBe(0)
  expect(skippedFlashes(events, { flash: 90, screenFlash: 40 }, DEFAULT_COMBAT)).toEqual([events[2]])
  expect(skippedFlashes(events, { flash: 90, screenFlash: 0 }, DEFAULT_COMBAT)).toEqual([])
})

it('counts a flash piece as the flash of the touch it replaces', () => {
  const flash = { kind: 'flash', target: 'target', color: '#ff0000', ms: 50 } as const
  const events = [touch(0, 'A', { replaces: ['flash'] }), piece(0, flash), touch(100, 'A', { replaces: ['flash'] }), piece(100, flash), piece(400, flash)]
  expect([0, 100, 400].map((time) => feedbackFlash(events, time, 'A', 90, 0.5, '#ffffff'))).toEqual([{ strength: 1, color: '#ff0000' }, { strength: 0, color: '#ffffff' }, { strength: 1, color: '#ff0000' }])
})

it('knows a skill with nothing to shake or flash', () => {
  const staging = { hitstop: 40, flash: 0, knockback: 0, shake: 0, shakeMs: 160, screenFlash: 0, soundOffset: 0, volume: 0 }
  expect(hasFeel({ staging })).toBe(false)
  expect(hasFeel({ staging: { ...staging, flash: 90 }, combat: { ...DEFAULT_COMBAT, flashStrength: 0 } })).toBe(false)
  expect(hasFeel({ staging: { ...staging, shake: 2 } })).toBe(true)
  expect(hasFeel({ staging, feedbacks: [{ id: 'a', trigger: { kind: 'hit' }, delayMs: 0, kind: 'shake', amount: 2, ms: 100 }] })).toBe(true)
})
