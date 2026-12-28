import { describe, expect, it } from 'vitest'
import { combatEffectEvents } from '../../src/renderer/gym/combatPlayback'
import { alignPeaks, weighted, weights } from '../../src/renderer/skills/stage/weight'
import { dragEffect, nextCastMs, runFight, standing, stateAt, swingEffect } from '../../src/renderer/skills/stage/skillFight'
import { tremorAt } from '../../src/shared/screenFeel'
import { boxEnd } from '../../src/shared/play/combatPrimitives'
import { createArena, DEFAULT_ARENA } from '../../src/shared/arena'
import { arenaRules, stepCombatArena } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { newSkill, parseSkill, skillIssues, withDelivery, type EffectFile, type SkillEffect } from '../../src/shared/playAssets'
import type { SkillFile } from '../../src/shared/play/types'
import * as stage from '../../src/shared/skillStage'

const CUTS = [100, 100, 100, 100]
const strike = (): SkillFile => newSkill('swing', '베기', 'hero', '베기', 4, 2, 'melee')
const thrown = (): SkillFile => newSkill('bow', '활', 'hero', '활', 4, 2, 'projectile')
const dash = (): SkillFile => newSkill('rush', '돌진', 'hero', '돌진', 4, 1, 'dash')
const valid = (skill: SkillFile): SkillFile => { const read = parseSkill(JSON.parse(JSON.stringify(skill))); expect(read.ok ? [] : read.problems).toEqual([]); return skill }

describe('the bands of the timeline', () => {
  it('moves the hit onto a shorter motion', () => {
    const skill = newSkill('swing', '베기', 'hero', '베기', 6, 5, 'melee')
    const next = valid(stage.withMotion(skill, 'hero', '찌르기', 3))
    expect(next).toMatchObject({ motion: '찌르기', hitFrame: 2, activeStart: 2, activeEnd: 2, hitboxes: [{ from: 2, to: 2 }] })
    expect(skillIssues(next, 3, new Map())).toEqual([])
  })

  it('trims only the chosen box, snaps to a cut and restores the original bytes', () => {
    const cuts = [60, 320, 240, 100], skill = strike(), id = skill.hitboxes![0].id
    const original = JSON.stringify(skill)
    const short = valid(stage.dragHitEnd(skill, id, cuts, -140, 6))
    expect(short.hitboxes![0]).toMatchObject({ from: 2, to: 2, hitMs: 100 })
    expect(JSON.stringify(stage.dragHitEnd(short, id, cuts, 135, 6))).toBe(original)
    expect(stage.dragHitEnd(short, id, cuts, 180, 6).hitboxes![0]).toMatchObject({ to: 3, hitMs: 280 })
    expect(JSON.stringify(stage.setHitMs(short, id, null))).toBe(original)
    const combo = valid(stage.addBox(short, skill.hitbox, 3))
    expect(stage.setHitMs(combo, combo.hitboxes![1].id, 1).hitboxes!.map(b => b.hitMs)).toEqual([100, 34])
    expect(parseSkill({ ...short, hitboxes: [{ ...short.hitboxes![0], hitMs: 33 }] }).ok).toBe(false)
    expect(boxEnd(short.hitboxes![0], stage.cutStarts([60, 320, 70, 100]))).toBe(450)
    expect(boxEnd(short.hitboxes![0], stage.cutStarts(cuts))).toBe(480)
  })
  it('takes cuts shorter than the least time whole', () => {
    const cuts = [20, 20, 20, 20], skill = strike(), id = skill.hitboxes![0].id
    for (const by of [-10, -1, 1, 5]) expect(stage.dragHitEnd(skill, id, cuts, by, 6)).toBe(skill)
    const two = stage.setBoxCuts(skill, id, 2, 3, 4)
    expect(stage.dragHitEnd(two, id, cuts, -20, 6).hitboxes).toEqual(skill.hitboxes)
    expect(stage.dragHitEnd(skill, id, [60, 320, 20, 240], 30, 6).hitboxes![0]).toMatchObject({ from: 2, to: 3, hitMs: 50 })
  })
  it('keeps the end when the start moves, and steps the end from where it is', () => {
    const cuts = [60, 320, 240, 100], skill = strike(), id = skill.hitboxes![0].id, short = stage.setHitMs(skill, id, 100)
    const earlier = valid(stage.setHitStart(short, id, 1, cuts))
    expect(earlier.hitboxes![0]).toMatchObject({ from: 1, to: 2, hitMs: 420 })
    expect(stage.setHitStart(earlier, id, 2, cuts).hitboxes).toEqual(short.hitboxes)
    expect(stage.setHitStart(stage.setHitMs(earlier, id, 100), id, 2, cuts).hitboxes![0]).toMatchObject({ from: 1, hitMs: 100 })
    expect(stage.setHitStart(skill, id, 1, cuts).hitboxes).toEqual(stage.setBoxCuts(skill, id, 1, 2, 4).hitboxes)
    expect(stage.stepHitEnd(short, id, cuts, -1)).toBe(short)
    expect(stage.stepHitEnd(short, id, cuts, 1).hitboxes).toEqual(skill.hitboxes)
    expect(stage.stepHitEnd(skill, id, cuts, 1).hitboxes![0].to).toBe(3)
    expect(stage.stepHitEnd(earlier, id, cuts, -1).hitboxes![0]).toEqual({ ...skill.hitboxes![0], from: 1, to: 1 })
  })
  it.each([1, 2, 3])('finds the hit of a shortened dash from a miss, with the marked cut at %i', hitFrame => {
    const cuts = [100, 100, 100, 200], rush = dash(), rules = arenaRules('side', DEFAULT_SCENE)
    const skill = valid({ ...rush, activeStart: 1, activeEnd: 3, hitFrame, hitboxes: [{ ...rush.hitboxes![0], from: 1, to: 3, hitMs: 60 }],
      combat: { ...rush.combat!, dashDistance: 120, dashMs: 300 } })
    const fight = (result: 'hit' | 'miss') => runFight({ skill, durations: cuts, view: 'side', rules, gap: standing(skill, result, rules, false, cuts), result, enemy: false, pointer: null })
    expect(fight('hit').outcome).toBe('hit')
    expect(fight('miss').forPeaks!().hitAt).toBe(fight('hit').hitAt)
  })
  it('ends damage on the exact millisecond without shortening a dash', () => {
    const trial = (skill: SkillFile, ms: number | null, arrival: number) => {
      const attack = valid(stage.setHitMs(skill, skill.hitboxes![0].id, ms))
      const scene = structuredClone(DEFAULT_ARENA), rules = arenaRules('side', DEFAULT_SCENE)
      scene.obstacles = []
      scene.targets = [{ ...scene.targets[0], x: 300, y: scene.attacker.y }]
      const state = createArena(scene)
      for (let t = 0; t < 580; t++) {
        if (t === arrival) state.targets[0].x = state.x + 18
        const input = { time: t, dx: 0, dy: 0, fire: t === 0, aimX: 300, aimY: scene.attacker.y }
        stepCombatArena(state, scene, attack, attack.combat!, [60, 350, 240, 70], input, rules)
      }
      return state
    }
    expect(trial(strike(), 100, 509).targets[0].hits).toBe(1)
    expect(trial(strike(), 100, 510).targets[0].hits).toBe(0)
    expect(trial(strike(), null, 510).targets[0].hits).toBe(1)
    expect(trial(dash(), 34, 120).targets[0].hits).toBe(0)
    expect(trial(dash(), 34, 120).x).toBe(trial(dash(), null, 600).x)
  })
  it('matches the first damage to the impact cut without moving subsequent hits', () => {
    const swing = strike()
    const earlier = stage.setBoxCuts(swing, swing.hitboxes![0].id, 0, 2, 4)
    const skill = stage.addBox(earlier, swing.hitbox, 3)
    const aligned = valid(stage.alignHitStart({ ...skill, hitFrame: 2 }))
    expect(aligned.activeStart).toBe(2)
    expect(aligned.hitboxes?.map(({ from, to }) => [from, to])).toEqual([[2, 2], [3, 3]])
    expect(skill.hitboxes![0].from).toBe(0)
  })
  it('covers the dash through the last moving cut, even on an exact edge', () => {
    const rush = dash()
    const cuts = [100, 40, 140, 50]
    const next = valid(stage.firstDash(rush, cuts, 'dash'))
    expect(next.hitboxes?.[0]).toMatchObject({ from: 1, to: 2 })
    expect(next.activeEnd).toBe(2)
    expect(rush.activeEnd).toBe(1)
    expect(stage.firstDash(rush, [100, 40, 139, 50], 'dash').activeEnd).toBe(3)
    const combo = stage.addBox(rush, rush.hitbox, 3)
    expect(stage.firstDash(combo, cuts, 'dash')).toBe(combo)
  })
  it('dodges through the target without a hit, safe during the dash', () => {
    const skill = valid(stage.firstDash(stage.setDamage(dash(), 1, 4), CUTS, 'dodge'))
    expect(skill.combat?.safe).toEqual({ fromMs: 100, toMs: 280 })
    expect(skill.hitboxes).toEqual([])
    expect(skill.hits).toBeUndefined()
    const fight = runFight({ skill, durations: CUTS, view: 'side', rules: arenaRules('side', DEFAULT_SCENE),
      gap: 24, result: 'hit', enemy: false, pointer: null })
    expect(fight.hitAt).toBeNull()
    expect(stage.leaveDodge(skill).combat?.safe).toBeUndefined()
    const guarded = stage.setWindow(dash(), 'safe', { fromMs: 100, toMs: 200 })
    expect(stage.leaveDodge(guarded)).toBe(guarded)
  })
  it('keeps each band in its limits, at least 20 ms long and on round tens', () => {
    const safe = stage.setWindow(dash(), 'safe', { fromMs: 83, toMs: 318 })
    expect(valid(safe).combat?.safe).toEqual({ fromMs: 80, toMs: 320 })
    expect(stage.dragWindow(safe, 'safe', 'from', 900).combat?.safe).toEqual({ fromMs: 300, toMs: 320 })
    expect(stage.dragWindow(safe, 'safe', 'to', -900).combat?.safe).toEqual({ fromMs: 80, toMs: 100 })
    expect(stage.dragWindow(safe, 'safe', 'both', -200).combat?.safe).toEqual({ fromMs: 0, toMs: 240 })
    expect('safe' in stage.setWindow(safe, 'safe', null).combat!).toBe(false)
  })
  it('moves what hangs on the key press along with the wait, so it stays by the same cut', () => {
    const cast = { id: 's', trigger: { kind: 'cast' as const }, delayMs: 50, kind: 'shake' as const, amount: 2, ms: 100 }
    const hit = { ...cast, id: 'h', trigger: { kind: 'hit' as const } }
    const warned = stage.setWindow({ ...strike(), feedbacks: [cast, hit] }, 'warn', { fromMs: -300, toMs: 200 })
    expect(valid(warned).feedbacks?.map(({ delayMs }) => delayMs)).toEqual([350, 50])
    expect(stage.dragWindow(warned, 'warn', 'from', 200).feedbacks?.map(({ delayMs }) => delayMs)).toEqual([150, 50])
    expect(stage.setWindow(warned, 'warn', null).feedbacks?.map(({ delayMs }) => delayMs)).toEqual([50, 50])
    expect(stage.dragWindow(warned, 'warn', 'from', -9000).combat?.warn?.fromMs).toBe(-3000)
  })
  it('puts a new band where it is dropped, or where it is usually wanted', () => {
    expect(stage.newWindow(strike(), 'warn', CUTS, null)).toEqual({ fromMs: -300, toMs: 200 })
    expect(stage.newWindow(strike(), 'warn', CUTS, -120)).toEqual({ fromMs: -120, toMs: 200 })
    expect(stage.newWindow(dash(), 'safe', CUTS, null)).toEqual({ fromMs: 100, toMs: 280 })
    expect(stage.newWindow(strike(), 'trail', CUTS, 150)).toEqual({ fromMs: 150, toMs: 400 })
  })
})

it('moves only effects on the hit cut in the same edit as the hit or box', () => {
  const effect: SkillFile['effects'][number] = { effect: 'star', at: 'frame', frame: 2, when: 'always', attach: 'weapon', offsetX: 0, offsetY: 0, scale: 1, flip: false }
  const skill = { ...strike(), effects: [effect, { ...effect, frame: 0 }] }
  const moved = stage.setBoxCuts(skill, skill.hitboxes![0].id, 3, 3, 4)
  expect([moved.hitFrame, ...moved.effects.map(e => e.frame)]).toEqual([3, 3, 0])
  expect(stage.hitFramePatch(skill, 1).effects?.map(e => e.frame)).toEqual([1, 0])
  expect(skill.effects.map(e => e.frame)).toEqual([2, 0])
})

describe('the boxes', () => {
  it('makes the active cuts follow the boxes and keeps every other box', () => {
    const two = stage.addBox(strike(), { x: 40, y: -20, width: 10, height: 10 }, 3)
    expect(valid(two).hitboxes?.map(({ from, to, group }) => [from, to, group])).toEqual([[strike().activeStart, strike().activeEnd, 1], [3, 3, 2]])
    const wide = stage.setBoxCuts(two, two.hitboxes![0].id, 0, 1, 4)
    expect([valid(wide).activeStart, wide.activeEnd, wide.hitFrame]).toEqual([0, 3, 2])
    const moved = stage.setBox(wide, two.hitboxes![1].id, { x: 1, y: 2, width: 3, height: 4 })
    expect(moved.hitboxes?.[0]).toBe(wide.hitboxes?.[0])
    expect(moved.hitboxes?.[1].box).toEqual({ x: 1, y: 2, width: 3, height: 4 })
  })
  it('lets a dash set off before its first box, and drops the damage of a hit that is gone', () => {
    const rush = stage.setStart(stage.setBoxCuts(dash(), dash().hitboxes![0].id, 2, 3, 4), 0, 4)
    expect([rush.activeStart, rush.activeEnd]).toEqual([0, 3])
    expect(stage.setStart(rush, 3, 4).activeStart).toBe(2)
    const hurt = stage.setDamage(rush, 1, rush.damage + 4)
    expect(valid(hurt).hits).toEqual([{ group: 1, damage: rush.damage + 4 }])
    const roll = stage.removeBox(hurt, hurt.hitboxes![0].id)
    expect([valid(roll).hitboxes, 'hits' in roll]).toEqual([[], false])
    expect(stage.removeBox(strike(), strike().hitboxes![0].id).hitboxes).toHaveLength(1)
    expect('hits' in stage.setDamage(hurt, 1, rush.damage)).toBe(false)
  })
  it('measures the whole motion when the striking cut is blank', () => {
    const data = new Uint8Array(8 * 4 * 4), sheet = { frameWidth: 4, frameHeight: 4, frameCount: 2 }
    data[(8 + 2) * 4 + 3] = 255
    expect(stage.paintedBounds(data, { width: 8, height: 4 }, sheet, 1)).toEqual({ x0: 2, y0: 1, x1: 3, y1: 2 })
  })
  it('takes a box as large as a boss, and one the size of a small body', () => {
    expect(stage.boxForBody({ front: 6, top: -320, bottom: 0 }, 'side', true).width).toBe(78)
    const boss = stage.boxForBody({ front: 300, top: -264, bottom: 0 }, 'side')
    expect(boss).toEqual({ x: 2, y: -260, width: 298, height: 258 })
    valid(stage.setBox(strike(), strike().hitboxes![0].id, boss))
    expect(stage.boxForBody({ front: 9, top: -16, bottom: 0 }, 'side')).toEqual({ x: 2, y: -14, width: 12, height: 13 })
    const floor = stage.boxForBody({ front: 42, top: -48, bottom: 0 }, 'top')
    expect(floor.y).toBe(-floor.height / 2)
  })
})

describe('the shots', () => {
  it('opens a fan with the second shot and forgets it with the last', () => {
    const two = stage.setShots(thrown(), { count: 2 })
    expect(valid(two).combat?.shots).toEqual({ count: 2, spreadDeg: 30 })
    expect(stage.setShots(stage.setShots(two, { spreadDeg: 0 }), { gapMs: 90 }).combat?.shots).toEqual({ count: 2, gapMs: 90 })
    expect(stage.setShots(two, { count: 40 }).combat?.shots?.count).toBe(16)
    expect('shots' in stage.setShots(two, { count: 1 }).combat!).toBe(false)
  })
  it('starts a new shot at the hand or the body, and leaves a place that was set', () => {
    const at = { x: 13.6, y: -31.5 }
    const side = stage.startShot(withDelivery(strike(), 'projectile'), at, 'side')
    expect(stage.muzzleOf(valid(side))).toMatchObject({ x: 14, y: -31 })
    expect(stage.startShot(side, { x: 0, y: -5 }, 'side')).toBe(side)
    // Back to shooting after another way: the place set before.
    expect(stage.muzzleOf(stage.startShot(withDelivery(withDelivery(side, 'melee'), 'projectile'), { x: 0, y: -5 }, 'side'))).toMatchObject({ x: 14, y: -31 })
    const top = stage.startShot(withDelivery(strike(), 'projectile', 'top'), at, 'top')
    expect(valid(top).combat).toMatchObject({ shotHeight: 32 })
    expect(stage.muzzleOf(top)).toMatchObject({ x: 0, y: 0 })
    const near = strike()
    expect(stage.startShot(near, at, 'side')).toBe(near)
  })
  it('writes one muzzle point, and moves the point a skill already uses', () => {
    const first = stage.setMuzzle(thrown(), 14.4, -18)
    expect(valid(first).anchors).toEqual({ muzzle: [{ frame: 0, x: 14, y: -18 }] })
    expect(first.combat?.delivery).toMatchObject({ origin: 'muzzle' })
    const hand: SkillFile = { ...stage.setDelivery(thrown(), { origin: 'hand' }), activeStart: 2, anchors: { ground: [{ frame: 0, x: 1, y: 0 }], hand: [{ frame: 0, x: 4, y: -4 }, { frame: 1, x: 6, y: -6 }, { frame: 3, x: 8, y: -8 }] } }
    expect(stage.muzzleOf(hand)).toMatchObject({ x: 6, y: -6 })
    expect(stage.setMuzzle(hand, 7, -7).anchors).toEqual({ ground: [{ frame: 0, x: 1, y: 0 }], hand: [{ frame: 0, x: 4, y: -4 }, { frame: 1, x: 7, y: -7 }, { frame: 3, x: 8, y: -8 }] })
  })
  it('keeps how far a shot flies when it gets faster', () => {
    const fast = stage.setShotSpeed(thrown(), 320), far = (skill: SkillFile): number => { const d = skill.combat!.delivery as { speed: number; lifetimeMs: number }; return d.speed * d.lifetimeMs / 1000 }
    expect(far(valid(fast))).toBeCloseTo(far(thrown()), 0)
    expect(far(stage.setShotRange(fast, 96))).toBeCloseTo(96, 0)
  })
})

describe('the marks', () => {
  const ref = { effect: 'spark', at: 'hit', frame: 2, when: 'hit', attach: 'contact', offsetX: 0, offsetY: 0, scale: 1, flip: false } as const
  it('sticks to the start, a cut or the hit', () => {
    expect(stage.moveCue(ref, 8, CUTS, 230, 2)).toMatchObject({ at: 'start', when: 'always' })
    expect(stage.moveCue(ref, 108, CUTS, 230, 2)).toMatchObject({ at: 'frame', frame: 1, when: 'always' })
    expect(stage.moveCue(ref, 300, CUTS, 230, 2)).toMatchObject({ at: 'frame', frame: 3, when: 'hit' })
    expect(stage.moveCue({ ...ref, at: 'start' }, 236, CUTS, 230, 2)).toMatchObject({ at: 'hit', when: 'hit' })
  })
  it('says when an effect waits for a touch that the moment does not have', () => {
    expect(stage.lostContactRef({ ...ref, at: 'start', when: 'always' }, 2)).toBe(true)
    expect(stage.lostContactRef(ref, 2)).toBe(false)
  })
})

it('changing the way and back keeps the additions', () => {
  const skill = stage.setShots(stage.setWindow(thrown(), 'trail', { fromMs: 0, toMs: 300 }), { count: 3 })
  expect(withDelivery(withDelivery(skill, 'melee'), 'projectile').combat).toMatchObject({ trail: { fromMs: 0, toMs: 300 }, shots: { count: 3 } })
})

describe('the fight on the stage', () => {
  it('moves only the picture during hitstop', () => {
    const rules = arenaRules('side', DEFAULT_SCENE)
    const skill = strike()
    const fight = () => runFight({ skill: valid(skill), durations: CUTS, view: 'side', rules,
      gap: standing(skill, 'hit', rules, false), result: 'hit', enemy: false, pointer: null })
    const before = fight()
    skill.combat!.tremor = 2
    const after = fight()
    expect(after.events).toEqual(before.events)
    expect(after.states.map((s) => s.targets[0].x)).toEqual(before.states.map((s) => s.targets[0].x))
    expect([-1, 0, 20, 40, 60, 70].map((ms) => tremorAt(2, ms, 70))).toEqual([0, 2, -2, 2, -2, 0])
    expect(tremorAt(undefined, 0, 70)).toBe(0)
  })
  it('offers one hit at the motion tempo without changing the saved skill or its contact', () => {
    const skill = strike(), original = JSON.stringify(skill)
    for (const cuts of [[20, 20, 25, 20, 20, 20, 20, 35, 25, 25], [100, 120, 120, 120]]) {
      const fitted = valid(stage.fitAttackTiming(skill, cuts)!)
      const rules = arenaRules('side', DEFAULT_SCENE)
      const ready = nextCastMs(fitted, runFight({ skill: fitted, durations: cuts, view: 'side', rules,
        gap: standing(fitted, 'hit', rules, false), result: 'hit', enemy: false, pointer: null }))
      expect(ready).toBe(cuts.length === 10 ? 300 : 530)
      expect(fitted.hitboxes).toEqual(skill.hitboxes)
      expect(stage.fitAttackTiming(fitted, cuts)).toBeNull()
    }
    expect(JSON.stringify(skill)).toBe(original)
    expect(stage.fitAttackTiming(stage.setCombat(skill, { hitstopTarget: 'target' }), CUTS)?.cooldownMs).toBe(400)
    for (const other of [dash(), thrown(), { ...skill, cooldownMs: 750 }, stage.setCombat(skill, { recoveryMs: 75 })])
      expect(stage.fitAttackTiming(other, CUTS)).toBeNull()
    expect(stage.fitAttackTiming(skill, [200, 200, 200, 180])).toBeNull()
    expect(stage.fitAttackTiming({ ...skill, version: 2, feedbacks: [{ id: 'stop', trigger: { kind: 'hit' }, delayMs: 0, kind: 'hitstop', target: 'both', ms: 150 }] }, CUTS)).toBeNull()
  })
  it('counts the attacker’s stop once, unless cooldown already lasts longer', () => {
    const rules = arenaRules('side', DEFAULT_SCENE)
    const skill = strike()
    skill.staging.hitstop = 70
    skill.combat!.recoveryMs = 180
    const ready = (): number => nextCastMs(skill, runFight({ skill, durations: [300, 300, 300, 515], view: 'side', rules,
      gap: standing(skill, 'hit', rules, false), result: 'hit', enemy: false, pointer: null }))
    expect(ready()).toBe(1665)
    skill.combat!.hitstopTarget = 'target'
    expect(ready()).toBe(1595)
    skill.cooldownMs = 3000
    expect(ready()).toBe(3000)
  })
  it.each(['side', 'top'] as const)('shows the picked result for every way to attack, seen from the %s', (view) => {
    const rules = arenaRules(view, DEFAULT_SCENE)
    const aimed = stage.setAim(stage.setMuzzle(thrown(), 14, -18), true)
    for (const skill of [newSkill('swing', '베기', 'hero', '베기', 4, 2, 'melee', view), thrown(), aimed, stage.setShots(aimed, { count: 3 }), newSkill('mud', '늪', 'hero', '늪', 4, 2, 'area')])
      for (const result of ['hit', 'block', 'kill', 'miss'] as const) for (const enemy of [false, true])
        expect(runFight({ skill, durations: CUTS, view, rules, gap: standing(skill, result, rules, enemy), result, enemy, pointer: null }).outcome, `${skill.id} ${result} ${enemy}`).toBe(result)
  })
})

describe('무게 비교', () => {
  const body = { point: { x: 27, y: 0 }, edge: { x: 34, y: 0 }, gap: 7 }
  const tips = { cuts: Array.from({ length: 14 }, (_, frame) => ({ frame, travel: 27, body })), warn: body, suggest: 11 }
  const tol = newSkill('s', '꽂기', '톨', '꽂기', 14, 6, 'melee')
  const original = [...Array<number>(11).fill(50), 70, 110, 685]
  const golem = [90, 110, 150, 60, 130, 120, 110, 110]
  const lava = [100, 180, 60, 50, 150, 90, 120, 200]
  const knight = [100, 100, 100, 100, 100, 100]
  it.each([
    ['기사', knight, 3, 'melee', false], ['거미', [90, 90, 160, 60, 220, 110, 90, 90], 4, 'melee', true],
    ['골렘', golem, 3, 'melee', true], ['용암탄', lava, 2, 'projectile', true], ['용암 폭발', lava, 2, 'area', true],
    ['기사 베기', knight, 3, 'melee', false], ['골렘 내려찍기', golem, 3, 'melee', true], ['톨', original, 6, 'melee', false]
  ] as const)('%s의 무게 순서와 적을 피할 시간을 지킨다', (name, cuts, frame, kind, enemy) => {
    const source = newSkill('s', name, 'actor', 'attack', cuts.length, frame, kind)
    const rules = arenaRules('side', DEFAULT_SCENE)
    const results = weights.map((weight, i) => {
      const plan = weighted(source, cuts, name === '톨' ? tips : null, weight, enemy)
      const hit = stage.cutStarts(plan.durations)[valid(plan.skill).hitFrame]
      expect(hit).toBe(Math.max([220, 250, 410][i], enemy ? stage.cutStarts(cuts)[frame] : 0))
      const fight = runFight({ ...plan, view: 'side', rules, gap: standing(plan.skill, 'hit', rules, enemy), result: 'hit', enemy, pointer: null })
      const time = fight.events.find(event => event.kind === 'hit')?.time
      expect(time).toBeDefined()
      return { time, ready: nextCastMs(plan.skill, fight) }
    })
    for (const key of ['time', 'ready'] as const) {
      const values = results.map(result => result[key])
      expect(values).toEqual([...values].sort((a, b) => Number(a) - Number(b)))
    }
  })
  it('톨의 12번 컷에 판정과 내디딤을 맞추고 원본을 보존한다', () => {
    weights.forEach((weight, i) => {
      const { skill, durations } = weighted(tol, original, tips, weight)
      expect(valid(skill).hitboxes?.[0]).toMatchObject({ from: 11, to: 11 })
      expect(skill.combat?.dashDistance).toBe([6, 12, 18][i])
      expect(durations.slice(0, 11)).toEqual([
        [20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20],
        [20, 20, 20, 20, 20, 20, 50, 20, 20, 20, 20],
        [30, 30, 30, 30, 30, 40, 140, 20, 20, 20, 20]
      ][i])
      expect(stage.cutStarts(durations)[11]).toBe([220, 250, 410][i])
      expect(durations.reduce((sum, ms) => sum + ms, skill.staging.hitstop)).toBe([410, 580, 960][i])
    })
    expect(tol.hitFrame).toBe(6)
    expect(tol.combat?.delivery?.kind).toBe('melee')
  })
  it('첫 컷부터 맞는 스킬은 앞에 시간을 넣지 않는다', () => {
    const first = newSkill('s', '즉시', '톨', '꽂기', 14, 0, 'melee')
    expect(weighted(first, original, tips, '묵직하게', true).skill.hitFrame).toBe(0)
  })
  it('표시한 컷보다 일찍 나가는 적의 투사체도 피할 시간이 줄지 않는다', () => {
    const early = { ...newSkill('bow', '활', 'enemy', '활', 8, 7, 'projectile'), activeStart: 1 }
    const plan = weighted(early, lava, null, '가볍게', true)
    expect(plan.durations[0]).toBeGreaterThanOrEqual(lava[0])
  })
  it('안 맞음과 막기의 두 끝을 컷 안의 같은 자리로 옮긴다', () => {
    const source = newSkill('s', '막기', 'hero', 'attack', 6, 4, 'melee')
    const guarded = stage.setWindow(source, 'guard', { fromMs: 100, toMs: 400 })
    const { skill, durations } = weighted(stage.setWindow(guarded, 'safe', { fromMs: 200, toMs: 350 }), knight, null, '보통')
    expect(durations.slice(0, 4)).toEqual([190, 20, 20, 20])
    expect(valid(skill).combat?.guard).toEqual({ fromMs: 190, toMs: 250 })
    expect(skill.combat?.safe).toEqual({ fromMs: 210, toMs: 240 })
  })
  const effect: EffectFile = { version: 1, id: 'spark', name: '불꽃', description: '', style: 'sheet',
    sheet: { file: 'sheet.png', frameWidth: 32, frameHeight: 32, frameCount: 2, anchor: { x: 16, y: 16 }, loop: false, durations: [150, 100] } }
  const effects = new Map([[effect.id, effect]])
  const ref: SkillEffect = { effect: effect.id, at: 'frame', frame: 8, when: 'hit', attach: 'attacker', offsetX: 0, offsetY: 0, scale: 1, flip: false }
  it('centres a swing on the active box and aligns its peak even while previewing a miss', () => {
    const source = strike()
    const skill = stage.setBox(source, source.hitboxes![0].id, { x: 2, y: -45, width: 36, height: 42 })
    const rules = arenaRules('side', DEFAULT_SCENE)
    const fight = runFight({ skill, durations: CUTS, view: 'side', rules, gap: 300, result: 'miss', enemy: false, pointer: null })
    const made = swingEffect(skill, effect, fight, CUTS.length, 1)
    expect(made).toMatchObject({ attach: 'attacker', flip: true, offsetX: 20, offsetY: -24, when: 'always',
      at: 'frame', frame: 0, delayMs: 50, peak: { layer: 'layer-1', frame: 1 } })
    valid({ ...skill, effects: [made] })
  })
  it('맞는 때에서 8ms 안으로 끌거나 접촉점으로 돌려놓으면 늦추기를 지운다', () => {
    const cuts = Array(8).fill(60)
    const contact = { ...ref, at: 'hit', when: 'hit', attach: 'contact', frame: 4 } as const
    const moved = stage.moveEffect(contact, 225, cuts, 240, 4)
    expect(moved).toMatchObject({ frame: 3, delayMs: 45, when: 'always' })
    for (const at of [232, 240, 248]) expect(stage.moveEffect(moved, at, cuts, 240, 4)).toEqual(stage.atHit(moved))
    expect(stage.atHit(moved).delayMs).toBeUndefined()
    expect(stage.moveEffect(contact, 231, cuts, 240, 4).delayMs).toBe(51)
    expect(stage.moveEffect(contact, 249, cuts, 240, 4).delayMs).toBe(9)
  })
  it.each(weights)('%s에서도 정점이 없는 이펙트는 원래 컷 안의 비율을 지킨다', weight => {
    const source = newSkill('s', '베기', 'hero', 'attack', 9, 5, 'melee')
    source.effects = [3, 4, 6].map(frame => ({ ...ref, frame, when: 'always', delayMs: 80 }))
    const { skill, durations } = weighted(source, Array(9).fill(100), null, weight)
    const starts = stage.cutStarts(durations)
    for (const item of skill.effects) {
      expect(item.delayMs).toBe(Math.round(durations[item.frame] * 0.8))
      expect(starts[item.frame] + (item.delayMs ?? 0) < starts[skill.hitFrame]).toBe(item.frame < 5)
    }
  })
  it('돌진 중에는 두 표본 사이에 늦추기가 끝나도 그 순간의 몸을 쓴다', () => {
    const item = { ...ref, at: 'start', when: 'always', delayMs: 197 } as const
    const plan = weighted(tol, original, tips, '보통')
    const skill = { ...plan.skill, effects: [item] }
    const fight = runFight({ skill, durations: plan.durations, view: 'side', rules: arenaRules('side', DEFAULT_SCENE), gap: 44, result: 'hit', enemy: false, pointer: null })
    const pose = (time: number) => stateAt(fight.states, time)
    const [cue] = combatEffectEvents(skill, item, fight.events, fight.frames, undefined, pose)
    expect(pose(197).time).toBe(197)
    expect(cue.origin?.x).toBeGreaterThan(pose(192).x)
    expect(cue.origin?.x).toBe(pose(197).x)
  })
  it('몸과 바닥은 이펙트가 나오는 순간의 자리와 방향을 쓴다', () => {
    const plan = weighted(tol, original, tips, '보통')
    const fight = runFight({ ...plan, view: 'side', rules: arenaRules('side', DEFAULT_SCENE), gap: 44, result: 'hit', enemy: false, pointer: null })
    for (const attach of ['attacker', 'ground'] as const) {
      const item = { ...ref, attach, at: 'start', when: 'always', delayMs: 100, offsetX: 5 } as const
      const [cue] = combatEffectEvents(plan.skill, item, fight.events, fight.frames, undefined, time => ({ x: 4000 + time, y: 146, facing: { x: -1, y: 0 } }))
      expect(cue.origin?.x).toBe(4095)
      expect(cue.event.direction.x).toBe(-1)
    }
  })
  it('이펙트를 끌면 앞 컷에서 지난 시간만 남기고 컷에 맞으면 늦추기를 지운다', () => {
    const moved = stage.moveEffect(ref, 153, CUTS, 200, 2)
    expect(moved).toMatchObject({ at: 'frame', frame: 1, when: 'always', delayMs: 53 })
    const contact = stage.moveEffect(moved, 200, CUTS, 200, 2)
    expect(contact.at).toBe('hit')
    expect(contact.delayMs).toBeUndefined()
    expect(stage.moveEffect(contact, 230, CUTS, 200, 2)).toMatchObject({ at: 'hit', delayMs: 30 })
    const data = { ...strike(), effects: [moved] }
    const read = parseSkill(data)
    expect(read.ok && read.value.effects[0].delayMs).toBe(53)
    expect(parseSkill({ ...data, effects: [{ ...moved, delayMs: -1 }] }).ok).toBe(false)
  })
  it('맞거나 막히면 멈춤 중에도 기다린 뒤 나오고 빗나가거나 다음 시전으로 끊기면 나오지 않는다', () => {
    const plan = weighted(tol, original, tips, '보통')
    const delayed = { ...ref, at: 'hit' as const, delayMs: 30 }
    for (const result of ['hit', 'block', 'miss'] as const) {
      const fight = runFight({ ...plan, view: 'side', rules: arenaRules('side', DEFAULT_SCENE),
        gap: result === 'miss' ? 400 : 44, result, enemy: false, pointer: null })
      const times = (cue: SkillEffect) => combatEffectEvents(plan.skill, cue, fight.events, fight.frames).map(({ event }) => event.time)
      expect(times(delayed)).toEqual(result === 'miss' ? [] : [280])
      expect(times({ ...delayed, at: 'start', when: 'always' })).toEqual([30])
      const contact = { ...delayed, peak: { layer: 'layer-1', frame: 0 } }
      const aligned = alignPeaks({ ...plan.skill, effects: [contact] }, effects, fight, 14)
      expect(aligned.skill.effects[0].at).toBe('hit')
      expect(times(aligned.skill.effects[0])).toEqual(result === 'miss' ? [] : [250])
      const cast = fight.events.find(event => event.kind === 'cast')!
      fight.events.push({ ...cast, castId: cast.castId + 1, time: 270, timeMs: 270 })
      expect(times(delayed)).toEqual([])
    }
  })
  it('명중 조건에 관계없이 이펙트와 소리의 컷 차이를 지키고 끝을 넘지 않는다', () => {
    const source: SkillFile = { ...tol, effects: [ref, { ...ref, frame: 12 }],
      sounds: [{ sound: 'clang', at: 'frame', frame: 8, when: 'hit', volume: 70 }] }
    source.effects.push({ ...ref, when: 'always' })
    source.sounds!.push({ ...source.sounds![0], when: 'always' })
    for (const [suggest, moved] of [[11, 13], [3, 5]]) {
      const { skill } = weighted(source, original, { ...tips, suggest }, '보통')
      expect(skillIssues(valid(skill), 14, effects)).toEqual([])
      expect(skill.effects.map(r => r.frame)).toEqual([moved, Math.min(13, moved + 4), moved])
      expect(skill.sounds?.map(r => r.frame)).toEqual([moved, moved])
    }
  })
  it('맞음, 막힘, 죽임, 빗나감 중 어느 장면에서 고쳐도 정점과 직접 끈 차이를 똑같이 저장한다', () => {
    const source = { ...tol, effects: [{ ...ref, when: 'always' as const, frame: 3, peak: { layer: 'layer-1', frame: 1 } }] }
    const first = weighted(source, original, tips, '보통')
    const rules = arenaRules('side', DEFAULT_SCENE)
    const saved = (['hit', 'block', 'kill', 'miss'] as const).map(result => {
      const preview = (skill: SkillFile, durations: number[]) => runFight({ skill, durations, result,
        gap: standing(skill, result, rules, false), view: 'side', rules, enemy: false, pointer: null })
      const fight = preview(first.skill, first.durations)
      expect(fight.outcome).toBe(result)
      const drag = dragEffect(first.skill, first.skill.effects[0], 130, first.durations, fight, effect)
      const moved = stage.setBoxCuts(first.skill, first.skill.hitboxes![0].id, 9, 9, 14)
      const heavy = weighted(first.skill, first.durations, tips, '묵직하게')
      const align = (skill: SkillFile, durations: number[]) => {
        const aligned = alignPeaks(skill, effects, preview(skill, durations), durations.length)
        expect(aligned.peaks[0].delta, result).toBe(0)
        return valid(aligned.skill).effects[0]
      }
      return { drag, moved: align(moved, first.durations), heavy: align(heavy.skill, heavy.durations) }
    })
    expect(saved[0].drag.peak?.offsetMs).toBe(30)
    for (const values of saved) expect(values).toEqual(saved[0])
  })
  it.each([-14, 14])('끌어서 정점을 %ims 옮긴 뒤 컷 시간을 바꿔도 그 차이를 지킨다', offsetMs => {
    const peak = { layer: 'layer-1', frame: 1 }
    const first = weighted(tol, original, tips, '보통')
    const options = { view: 'side', rules: arenaRules('side', DEFAULT_SCENE), gap: 20, result: 'hit', enemy: false, pointer: null } as const
    const fight = runFight({ ...first, ...options })
    const moved = dragEffect(first.skill, { ...ref, when: 'always', peak }, 100 + offsetMs, first.durations, fight, effect)
    const saved = valid({ ...first.skill, effects: [moved] })
    expect(saved.effects[0].peak?.offsetMs).toBe(offsetMs)
    const plan = weighted(saved, first.durations, tips, '묵직하게')
    const aligned = alignPeaks(plan.skill, effects, runFight({ ...plan, ...options }), 14)
    expect(aligned.peaks[0].delta).toBe(offsetMs)
    expect(stage.atHit(moved).peak?.offsetMs).toBeUndefined()
  })
  it('손으로 정한 150ms 정점은 앞 컷에서 늦춰 정확히 맞춘다', () => {
    const source: SkillFile = { ...tol, effects: [{ ...ref, when: 'always', frame: 3, peak: { layer: 'layer-1', frame: 1 } }] }
    const rules = arenaRules('side', DEFAULT_SCENE)
    weights.forEach((weight, i) => {
      const plan = weighted(source, original, tips, weight)
      const fight = runFight({ ...plan, view: 'side', rules, gap: 20, result: 'hit', enemy: false, pointer: null })
      const { skill, peaks } = alignPeaks(plan.skill, effects, fight, 14)
      expect(valid(skill).effects[0].frame).toBe([3, 5, 6][i])
      expect(skill.effects[0].delayMs ?? 0).toBe([10, 0, 70][i])
      expect(peaks[0].delta).toBe(0)
      const slow: EffectFile = { ...effect, sheet: { ...effect.sheet, durations: [300, 100] } }
      const late = alignPeaks(plan.skill, new Map([[effect.id, slow]]), fight, 14)
      if (i < 2) expect(late.skill.effects[0].frame).toBe(0)
      expect(late.peaks[0].delta).toBe([80, 50, 0][i])
    })
  })
  it('이미 닿거나 끝을 모르면 내디디지 않고, 투사체와 여러 상자의 판정을 유지한다', () => {
    const touch = { ...tips, cuts: tips.cuts.map(cut => ({ ...cut, body: { ...body, gap: 0 } })) }
    expect(weighted(tol, original, touch, '보통').skill.combat?.delivery?.kind).toBe('melee')
    expect(weighted(tol, original, null, '보통').skill.combat?.delivery?.kind).toBe('melee')
    for (const source of [thrown(), stage.addBox(strike(), strike().hitbox, 3)]) {
      const next = weighted(source, CUTS, null, '가볍게')
      expect(valid(next.skill).hitboxes).toEqual(source.hitboxes)
      expect(next.skill.combat?.delivery).toEqual(source.combat?.delivery)
    }
  })
})
