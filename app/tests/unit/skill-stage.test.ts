import { describe, expect, it } from 'vitest'
import { runFight, standing } from '../../src/renderer/skills/stage/skillFight'
import { arenaRules } from '../../src/shared/arenaCombat'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { newSkill, parseSkill, withDelivery } from '../../src/shared/playAssets'
import type { SkillFile } from '../../src/shared/play/types'
import * as stage from '../../src/shared/skillStage'

const CUTS = [100, 100, 100, 100]
const strike = (): SkillFile => newSkill('swing', '베기', 'hero', '베기', 4, 2, 'melee')
const thrown = (): SkillFile => newSkill('bow', '활', 'hero', '활', 4, 2, 'projectile')
const dash = (): SkillFile => newSkill('rush', '돌진', 'hero', '돌진', 4, 1, 'dash')
const valid = (skill: SkillFile): SkillFile => { const read = parseSkill(JSON.parse(JSON.stringify(skill))); expect(read.ok ? [] : read.problems).toEqual([]); return skill }

describe('the bands of the timeline', () => {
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
  it('takes a box as large as a boss, and one the size of a small body', () => {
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
  it.each(['side', 'top'] as const)('shows the picked result for every way to attack, seen from the %s', (view) => {
    const rules = arenaRules(view, DEFAULT_SCENE)
    const aimed = stage.setAim(stage.setMuzzle(thrown(), 14, -18), true)
    for (const skill of [newSkill('swing', '베기', 'hero', '베기', 4, 2, 'melee', view), thrown(), aimed, stage.setShots(aimed, { count: 3 }), newSkill('mud', '늪', 'hero', '늪', 4, 2, 'area')])
      for (const result of ['hit', 'block', 'kill', 'miss'] as const) for (const enemy of [false, true])
        expect(runFight({ skill, durations: CUTS, view, rules, gap: standing(skill, result, rules, enemy), result, enemy, pointer: null }).outcome, `${skill.id} ${result} ${enemy}`).toBe(result)
  })
})
