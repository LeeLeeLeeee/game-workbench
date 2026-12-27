import { expect, it } from 'vitest'
import { attachedEffectEvents, combatEffectEvents, eventTitle } from '../../src/renderer/gym/combatPlayback'
import type { CombatEvent } from '../../src/shared/arena'
import type { SkillEffect, SkillFile } from '../../src/shared/playAssets'

const event = (seq: number, kind: CombatEvent['kind'], timeMs: number, targetId: string | null): CombatEvent => ({
  seq, kind, timeMs, time: timeMs, label: kind, x: 0, y: 0, frame: null, animFrame: 2, castId: 1, skillId: 'skill-3',
  attackerId: 'player', attackId: 1, group: null, targetId, view: 'side', attackShape: null, hurtShape: null,
  attackShapeId: null, hurtShapeId: null, contact: targetId ? { x: 40, y: 10 } : null, direction: { x: 1, y: 0 },
  anchors: { target: targetId ? { x: 40, y: 0 } : null }, hpBefore: targetId ? 10 : null, hpAfter: targetId ? 7 : null
})
const lava: SkillEffect = { effect: 'lava_burst', at: 'hit', frame: 0, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false }

it('fires attached hit effects for blocks but never for misses, even with a saved always flag', () => {
  // The replay needs only the version and hit frame.
  const skill = { version: 2, hitFrame: 2 } as SkillFile
  const block = event(1, 'block', 300, 'A')
  const miss = event(2, 'miss', 350, null)
  const frames = [event(1, 'motion', 300, null)]
  for (const ref of [lava, { ...lava, when: 'always' as const }]) {
    expect(combatEffectEvents(skill, ref, [miss], frames)).toEqual([])
    expect(combatEffectEvents(skill, ref, [block], frames)).toEqual([{ event: block, origin: block.contact }])
  }
  const old = { ...skill, version: 1 as const }
  expect(combatEffectEvents(old, { ...lava, when: 'always' }, [miss], frames)[0].event).toBe(frames[0])
})

it('names an effect attached to the skill as a row of the event list where it plays, without HP', () => {
  const log = [event(1, 'cast', 0, null), event(2, 'hit', 300, 'A'), event(3, 'hit', 340, 'B')]
  // Only the fields the rows read: the attached effects and the hit frame.
  const skill = { version: 2, effects: [lava], hitFrame: 2 } as unknown as SkillFile
  const rows = attachedEffectEvents(skill, log, [])
  expect(rows.map((event) => eventTitle(event))).toEqual(['A · 이펙트 · 맞음 · lava_burst · 300ms', 'B · 이펙트 · 맞음 · lava_burst · 340ms'])
  expect(rows.map((row) => row.seq)).toEqual([4, 5])
  expect(rows.every((row) => row.hpBefore === null && row.hpAfter === null && row.kind === 'feedback')).toBe(true)
  expect(attachedEffectEvents({ ...skill, effects: [] } as SkillFile, log, [])).toEqual([])
  // An effect file in the bundle gives its name in place of the id (an aixel effect's id is generated).
  const named = attachedEffectEvents({ ...skill, effects: [{ ...lava, effect: 'aixel-2ohf' }] } as SkillFile, log, [], [{ id: 'aixel-2ohf', name: '용암 폭발 불꽃' }])
  expect(named.map((event) => eventTitle(event))).toEqual(['A · 이펙트 · 맞음 · 용암 폭발 불꽃 · 300ms', 'B · 이펙트 · 맞음 · 용암 폭발 불꽃 · 340ms'])
})
