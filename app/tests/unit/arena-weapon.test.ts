import { expect, it, vi } from 'vitest'
import { simulateArena } from '../../src/shared/arena'
import { arenaRules, laneArena } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { newEffectLayer, newSkill, TEMPLATES, type EffectFile, type SkillEffect, type SkillFile } from '../../src/shared/playAssets'
import { combatEffectEvents, combatLayerOptions, feedbackEffects } from '../../src/renderer/gym/combatPlayback'
import { drawEffect } from '../../src/renderer/gym/playDraw'

const ref: SkillEffect = { effect: 'sword', at: 'start', frame: 0, when: 'always', attach: 'weapon', offsetX: 3, offsetY: -2, scale: 1, flip: false }
const skill: SkillFile = {
  ...newSkill('strike', 'Strike', 'knight', 'attack', 2, 0, 'melee'), version: 2, activeStart: 0, activeEnd: 1,
  hitboxes: [{ id: 'strike', from: 0, to: 1, group: 1, box: { x: 5, y: -30, width: 25, height: 30 } }],
  anchors: { ground: [{ frame: 0, x: 40, y: 5 }] }, effects: [ref],
  feedbacks: [{ id: 'hit-effect', trigger: { kind: 'hit' }, delayMs: 0, kind: 'effect', effect: 'sword', attach: 'weapon', offsetX: 3, offsetY: -2, scale: 1, flip: false }]
}
const placement = { ...DEFAULT_SCENE, attackerX: 60, targetX: 80 }
const replay = () => simulateArena(skill, skill.combat!, laneArena(placement, 250), [100, 100], arenaRules('side', placement)).at(-1)!

it('keeps weapon out of combat events and resolves weapon effects during playback', () => {
  const final = replay()
  const log = final.eventsV2!
  const cast = log.find((event) => event.kind === 'cast')!
  const hit = log.find((event) => event.kind === 'hit')!
  expect(cast).toBeDefined()
  expect(hit).toBeDefined()
  expect(final.frameEntries?.length).toBeGreaterThan(0)
  for (const event of [...log, ...final.frameEntries!]) expect(event.anchors).not.toHaveProperty('weapon')
  expect(combatEffectEvents(skill, ref, log, final.frameEntries!)[0].origin).toEqual({ x: 63, y: 144 })
  expect(feedbackEffects(log)[0].origin).toEqual({ x: 63, y: 144 })
  const weaponAt = () => ({ x: 70, y: 125 })
  expect(combatEffectEvents(skill, ref, log, final.frameEntries!, weaponAt)[0].origin).toEqual({ x: 73, y: 123 })
  expect(feedbackEffects(log, weaponAt)[0].origin).toEqual({ x: 73, y: 123 })
})

it('follows the sampled weapon tip or attacker when the tip is unavailable', () => {
  const log = replay().eventsV2!
  const event = log.find((entry) => entry.kind === 'cast')!
  const options = combatLayerOptions(skill, ref, event, [event], () => ({ attacker: { x: 90, y: 150 }, target: null, frame: 0 }))
  const layer = { ...newEffectLayer('ring', TEMPLATES.ring), follow: 'anchor' as const }
  expect(options.layerOrigin(layer, null, 0)).toEqual({ x: 63, y: 144 })
  expect(options.layerOrigin(layer, null, 50)).toEqual({ x: 93, y: 148 })
  const withTip = combatLayerOptions(skill, ref, event, [event],
    () => ({ attacker: { x: 90, y: 150 }, weapon: { x: 100, y: 110 }, target: null, frame: 0 }), () => ({ x: 70, y: 125 }))
  expect(withTip.layerFollows({ ...layer, follow: 'world' })).toBe(true)
  expect(withTip.layerFollows({ ...layer, attach: 'attacker' })).toBe(true)
  expect(withTip.layerFollows({ ...layer, attach: 'ground' })).toBe(false)
  expect(withTip.layerOrigin(layer, null, 0)).toEqual({ x: 73, y: 123 })
  expect(withTip.layerOrigin(layer, null, 50)).toEqual({ x: 103, y: 108 })
  const untilEnd = combatLayerOptions(skill, ref, event, [event],
    (time) => ({ attacker: { x: time, y: 150 }, weapon: { x: time, y: 110 }, target: null, frame: 0 }),
    () => ({ x: 70, y: 125 }), () => 40)
  expect(untilEnd.layerOrigin(layer, null, 30)).toEqual({ x: 33, y: 108 })
  expect(untilEnd.layerOrigin(layer, null, 80)).toEqual({ x: 43, y: 108 })
})

it.each([1, 2])('draws version %s weapon effects at the sampled tip or attacker', (version) => {
  const sheet = { file: 'sheet.png' as const, frameWidth: 14, frameHeight: 10, frameCount: 1,
    durations: [200], loop: false, anchor: { x: 4, y: 8 } }
  const original: EffectFile = { version: 1, id: 'sword', name: 'Sword', description: '', style: 'sheet', sheet }
  const effect: EffectFile = version === 1 ? original : { ...original, version: 2, layers: [newEffectLayer('blade', { style: 'sheet', sheet })] }
  const event = replay().eventsV2!.find((entry) => entry.kind === 'cast')!
  const ctx = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: false }
  const draw = (weapon: { x: number; y: number } | null) => {
    const options = combatLayerOptions(skill, ref, event, [event],
      () => ({ attacker: { x: 90, y: 150 }, weapon, target: null, frame: 0 }), () => ({ x: 70, y: 125 }))
    drawEffect(ctx as unknown as CanvasRenderingContext2D, effect, 50, { x: 73, y: 123 },
      { ...options, seed: 1, scale: 1, flip: false, targetColors: [], sheet: {} as ImageBitmap })
  }
  draw({ x: 100, y: 110 })
  expect(ctx.translate).toHaveBeenLastCalledWith(99, 100)
  draw(null)
  expect(ctx.translate).toHaveBeenLastCalledWith(89, 140)
})
