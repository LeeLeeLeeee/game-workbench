import { expect, it } from 'vitest'
import { simulateArena } from '../../src/shared/arena'
import { arenaRules, laneArena } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { newEffectLayer, newSkill, TEMPLATES, type SkillEffect, type SkillFile } from '../../src/shared/playAssets'
import { combatEffectEvents, combatLayerOptions, feedbackEffects } from '../../src/renderer/gym/combatPlayback'

const ref: SkillEffect = { effect: 'sword', at: 'start', frame: 0, when: 'always', attach: 'weapon', offsetX: 3, offsetY: -2, scale: 1, flip: false }
const skill: SkillFile = {
  ...newSkill('strike', 'Strike', 'knight', 'attack', 2, 0, 'melee'), version: 2, activeStart: 0, activeEnd: 1,
  hitboxes: [{ id: 'strike', from: 0, to: 1, group: 1, box: { x: 5, y: -30, width: 25, height: 30 } }],
  anchors: { ground: [{ frame: 0, x: 40, y: 5 }] }, effects: [ref],
  feedbacks: [{ id: 'hit-effect', trigger: { kind: 'hit' }, delayMs: 0, kind: 'effect', effect: 'sword', attach: 'weapon', offsetX: 3, offsetY: -2, scale: 1, flip: false }]
}
const placement = { ...DEFAULT_SCENE, attackerX: 60, targetX: 80 }
const replay = () => simulateArena(skill, skill.combat!, laneArena(placement, 250), [100, 100], arenaRules('side', placement)).at(-1)!

it('uses the attacker position for weapon effects on cast, hit and animation frames', () => {
  const final = replay()
  const log = final.eventsV2!
  const cast = log.find((event) => event.kind === 'cast')!
  const hit = log.find((event) => event.kind === 'hit')!
  expect(cast).toBeDefined()
  expect(hit).toBeDefined()
  expect(final.frameEntries?.length).toBeGreaterThan(0)
  for (const event of [...log, ...final.frameEntries!]) expect(event.anchors.weapon).toEqual(event.anchors.attacker)
  expect(combatEffectEvents(skill, ref, log, final.frameEntries!)[0].origin).toEqual({ x: 63, y: 144 })
  expect(feedbackEffects(log)[0].origin).toEqual({ x: 63, y: 144 })
})

it('keeps a following weapon layer on the sampled attacker even with a ground anchor', () => {
  const log = replay().eventsV2!
  const event = log.find((entry) => entry.kind === 'cast')!
  const withWeapon = { ...event, anchors: { ...event.anchors, weapon: event.anchors.attacker } }
  const options = combatLayerOptions(skill, ref, withWeapon, [withWeapon], () => ({ attacker: { x: 90, y: 150 }, target: null, frame: 0 }))
  const layer = { ...newEffectLayer('ring', TEMPLATES.ring), follow: 'anchor' as const }
  expect(options.layerOrigin(layer, null, 50)).toEqual({ x: 93, y: 148 })
})
