import { expect, it } from 'vitest'
import { attachedEffectEvents, eventTitle } from '../../src/renderer/gym/combatPlayback'
import type { CombatEvent } from '../../src/shared/arena'
import type { SkillEffect, SkillFile } from '../../src/shared/playAssets'

const event = (seq: number, kind: CombatEvent['kind'], timeMs: number, targetId: string | null): CombatEvent => ({
  seq, kind, timeMs, time: timeMs, label: kind, x: 0, y: 0, frame: null, animFrame: 2, castId: 1, skillId: 'skill-3',
  attackerId: 'player', attackId: 1, group: null, targetId, view: 'side', attackShape: null, hurtShape: null,
  attackShapeId: null, hurtShapeId: null, contact: targetId ? { x: 40, y: 10 } : null, direction: { x: 1, y: 0 },
  anchors: { target: targetId ? { x: 40, y: 0 } : null }, hpBefore: targetId ? 10 : null, hpAfter: targetId ? 7 : null
})
const lava: SkillEffect = { effect: 'lava_burst', at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }

it('names an effect attached to the skill as a row of the event list where it plays, without HP', () => {
  const log = [event(1, 'cast', 0, null), event(2, 'hit', 300, 'A'), event(3, 'hit', 340, 'B')]
  // Only the fields the rows read: the attached effects and the hit frame.
  const skill = { version: 2, effects: [lava], hitFrame: 2 } as unknown as SkillFile
  const rows = attachedEffectEvents(skill, log, [])
  expect(rows.map(eventTitle)).toEqual(['A · 이펙트 · 맞음 · lava_burst · 300ms', 'B · 이펙트 · 맞음 · lava_burst · 340ms'])
  expect(rows.map((row) => row.seq)).toEqual([4, 5])
  expect(rows.every((row) => row.hpBefore === null && row.hpAfter === null && row.kind === 'feedback')).toBe(true)
  expect(attachedEffectEvents({ ...skill, effects: [] } as SkillFile, log, [])).toEqual([])
})
