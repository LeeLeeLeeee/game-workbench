import { describe, expect, it } from 'vitest'
import { arenaRules } from '../../src/shared/arenaCombat'
import { CHARACTER_MOTION_DEFAULTS } from '../../src/shared/characterMotions'
import { fighterStats, readCharacterSettings, type CharacterSettings, type FighterTag } from '../../src/shared/characterSettings'
import * as stage from '../../src/shared/characterStage'
import { castSkill, enemyPlan, isSafe, stageBody, stepStage, type StageFighter, type StageInput, type StageWorld } from '../../src/shared/stageFight'
import { DEFAULT_SCENE } from '../../src/shared/combat'
import { parseSkill, skillDefinition } from '../../src/shared/playAssets'
import { DEFAULT_COMBAT, type SkillFile } from '../../src/shared/play/types'
import { edgeColor } from '../../src/renderer/assets/character/stagePicture'

const motion = (name: string, frameCount = 4, extra: Partial<stage.StageMotion> = {}): stage.StageMotion =>
  ({ name, fps: 10, durations: Array.from({ length: frameCount }, () => 100), sheet: { frameCount }, ...extra })
const skill = (id: string, name: string, character = 'hunter'): SkillFile => ({ ...stage.skillFromMotion(character, motion(name), 'side'), id })
const entry = (value: SkillFile, gameNames?: string[]) => ({ id: value.id, dir: '', skill: value, problem: null, missing: [], ...(gameNames ? { gameNames } : {}) })
const names = CHARACTER_MOTION_DEFAULTS

it('shows the stage bindings, including a custom motion and a skill without a game name', () => {
  const skills = [entry({ ...skill('hit', '불꽃치기'), name: '햇살 치기' }), entry(skill('other', '불꽃치기', 'other'))]
  const uses = stage.motionLabels(['살피기', '주저앉기', '불꽃치기'].map(name => motion(name)), {
    motions: { idle: '살피기', land: '주저앉기' }
  }, names, 'player', true, stage.ownSkills(skills, 'hunter'))
  expect([...uses]).toEqual([['살피기', ['서 있기']], ['주저앉기', ['착지']], ['불꽃치기', ['햇살 치기']]])
  expect(stage.skillKeys(skills, 'hunter', undefined)).toEqual(new Map([['hit', ['Z']]]))
  expect(stage.skillKeys(skills, 'hunter', {})).toEqual(new Map())
  expect(stage.skillKeys(skills, 'hunter', { MouseRight: 'hit' }).get('hit')).toEqual(['MouseRight'])
})
const picked = (state: Parameters<typeof stage.statePick>[0], motions: string[], tag: FighterTag = 'player', settings: CharacterSettings = {}, side = true) => {
  const { motion: found, own, instead } = stage.statePick(state, motions.map((name) => motion(name)), settings, names, tag, side)
  return [found?.name ?? null, own, instead]
}

describe('the motion of each state', () => {
  it('takes the character\'s own choice first and falls back when that motion is gone', () => {
    expect(picked('move', ['걷기', '뛰기', '살금'], 'player', { motions: { move: '살금' } })).toEqual(['살금', true, false])
    expect(picked('move', ['걷기', '뛰기'], 'player', { motions: { move: '살금' } })).toEqual(['뛰기', false, false])
  })
  it('runs as a hero, walks as an enemy, and only walks from above', () => {
    expect(picked('move', ['걷기', '뛰기'])[0]).toBe('뛰기')
    expect(picked('move', ['걷기', '뛰기'], 'enemy')[0]).toBe('걷기')
    expect(picked('move', ['걷기', '뛰기'], 'player', {}, false)[0]).toBe('걷기')
  })
  it('jumps with the moving picture when there is no jump, and knows the aixel names', () => {
    expect(picked('jump', ['걷기'])).toEqual(['걷기', false, true])
    expect(picked('jump', ['걷기', '점프'])).toEqual(['점프', false, false])
    expect(picked('hit', ['맞기'])[0]).toBe('맞기')
    expect(picked('defeat', ['쓰러지기'])[0]).toBe('쓰러지기')
    expect(picked('land', ['걷기'])[0]).toBe(null)
  })
})

describe('changing the settings', () => {
  it('writes the attack in use along with the first key', () => {
    const plain = stage.plainKeys([skill('skill-1', '공격')])
    expect(stage.putOnKey({}, plain, 'Shift', 'roll')).toEqual({ keys: { Z: 'skill-1', Shift: 'roll' } })
  })
  it('swaps two keys, moves to an empty one and takes a skill off', () => {
    const keys = { keys: { Z: 'a', X: 'b' } }
    expect(stage.putOnKey(keys, {}, 'X', 'a')).toEqual({ keys: { X: 'a', Z: 'b' } })
    expect(stage.putOnKey(keys, {}, 'C', 'a')).toEqual({ keys: { X: 'b', C: 'a' } })
    expect(stage.takeOff({}, { Z: 'a' }, 'a')).toEqual({ keys: {} })
  })
  it('keeps the keys when a loose skill goes by itself, and takes a key\'s skill off its key', () => {
    expect(stage.setAuto({}, { Z: 'a' }, 'b')).toEqual({ auto: 'b' })
    expect(stage.setAuto({}, { Z: 'a' }, 'a')).toEqual({ keys: {}, auto: 'a' })
    expect(stage.putOnKey({ auto: 'b' }, { Z: 'a' }, 'X', 'b')).toEqual({ keys: { Z: 'a', X: 'b' } })
  })
  it('leaves out a value put back to what the game uses', () => {
    expect(stage.setValue({ hp: 9, speed: 90 }, 'hp', 5, 5)).toEqual({ speed: 90 })
    expect(stage.setMotion({ motions: { move: '뛰기' } }, 'move', null)).toEqual({})
    expect(stage.setFlag({ shadow: true }, 'shadow', false)).toEqual({})
  })
  it('W176: numbers a skill whose name is taken', () => {
    expect(['공격', '구르기'].map((name) => stage.freeSkillName(name, [{ name: '공격' }, { name: '공격 2' }]))).toEqual(['공격 3', '구르기'])
  })
  it('gives a new close attack the box of the body, and a roll or a shot none', () => {
    const box = { x: 2, y: -260, width: 209, height: 258 }
    const made = (name: string): SkillFile => stage.skillFromMotion('giant', motion(name), 'side', box)
    expect(made('내려치기').hitboxes?.map((entry) => entry.box)).toEqual([box])
    expect(made('구르기').hitboxes).toEqual([])
    expect(made('쏘기').hitboxes).toEqual([])
  })
  it('keeps the bands in order and never past their neighbours', () => {
    const bands = [{ skill: 'a', to: 2 }, { skill: 'b', to: 6 }]
    expect(stage.moveDistance(bands, 0, 9)[0].to).toBe(5.5)
    expect(stage.moveDistance(bands, 1, 0)[1].to).toBe(2.5)
    expect(stage.putAtDistance(bands, 2, 'c', 3)).toEqual([...bands, { skill: 'c', to: 6.5 }])
    expect(stage.putAtDistance(bands, 0, 'c', 3)[0]).toEqual({ skill: 'c', to: 2 })
  })
  it('shortens a band to how far a close attack goes, only when it is put there', () => {
    const bands = [{ skill: 'a', to: 4 }, { skill: 'b', to: 12 }]
    expect(stage.putAtDistance(bands, 0, 'c', 3, 2.3)).toEqual([{ skill: 'c', to: 2 }, bands[1]])
    expect(stage.putAtDistance(bands, 0, 'c', 3, 6)[0].to).toBe(4)
    expect(stage.putAtDistance(bands, 1, 'c', 3, 2)[1].to).toBe(4.5)
    expect(stage.putAtDistance(bands.slice(0, 1), 1, 'c', 9, 6)[1].to).toBe(6)
    expect(stage.putAtDistance(bands, 0, 'a', 3, 2)).toEqual(bands)
  })
  it('knows how far a close attack goes, and nothing about a thrown one', () => {
    const skill = (kind: 'melee' | 'dash' | 'projectile'): SkillFile => ({ version: 2, hitboxes: [{ id: 'x', from: 0, to: 0, group: 1, box: { x: 4, y: -9, width: 36, height: 9 } }],
      combat: { ...DEFAULT_COMBAT, dashDistance: 64, delivery: { kind, speed: 1, radius: 1, lifetimeMs: 1, pierce: false } } } as unknown as SkillFile)
    expect(stage.closeReach(skill('melee'), 32)).toBe(1.25)
    expect(stage.closeReach(skill('dash'), 32)).toBe(3.25)
    expect(stage.closeReach(skill('projectile'), 32)).toBeUndefined()
    const rush = { ...skill('dash'), motion: 'rush', activeStart: 0 }
    rush.combat!.dashMs = 100
    expect(stage.closeReach(rush, 32, [{ ...motion('rush'), durations: [100] }])).toBe(3.25)
    rush.hitboxes![0].hitMs = 51
    expect(stage.closeReach(rush, 32, [{ ...motion('rush'), durations: [100] }])).toBe(2.25)
  })
  it('splits the health into at most three phases and copies the attacks in use', () => {
    const plain = [{ skill: 'a', to: 2 }]
    const two = stage.setPhase({}, 0, 20, 10, plain)
    expect(two).toEqual({ phases: [{ belowPercent: 50, attacks: plain }] })
    const three = stage.setPhase(two, 1, 20, 5, plain)
    expect(three.phases?.map((phase) => phase.belowPercent)).toEqual([50, 25])
    expect(stage.setPhase(three, 0, 20, 4, plain)).toEqual(three)
    expect(stage.setPhase(three, 2, 20, 2, plain)).toEqual(three)
    expect(stage.removePhase(two, 0)).toEqual({})
  })
  it('gives settings the game reads', () => {
    const problems: string[] = []
    readCharacterSettings(stage.setPhase({ attacks: [{ skill: 'a', to: 0.5 }] }, 0, 7, 3, []), problems)
    expect(problems).toEqual([])
  })
  it('finds a whole percent for every health of a small bar', () => {
    for (let max = 2; max <= 50; max++) for (let hp = 1; hp < max; hp++) expect(stage.percentAt(max, hp), `${hp}/${max}`).not.toBe(null)
  })
})

describe('a skill made from a motion', () => {
  it('reads the way of attacking from the name', () => {
    expect(['구르기', '회피', '돌진 베기', '대시 공격', '활쏘기', '공격', '새 공격'].map(stage.motionWay))
      .toEqual(['roll', 'roll', 'dash', 'dash', 'projectile', 'melee', 'melee'])
  })
  it.each(['구르기', '돌진 베기', '쏘기', '공격'])('makes a file the app accepts from 「%s」', (name) => {
    expect(parseSkill(JSON.parse(JSON.stringify(skillDefinition(skill('skill-1', name))))).ok).toBe(true)
  })
  it('rolls without a box and unhurt while it moves', () => {
    const roll = skill('roll', '구르기')
    expect(roll.hitboxes).toEqual([])
    expect(roll.combat?.safe).toEqual({ fromMs: 0, toMs: roll.combat?.dashMs })
    expect(stage.plainAttacks([roll, skill('skill-1', '공격')], 'player').map(({ id }) => id)).toEqual(['skill-1'])
  })
})

it('orders skills as the fight picks them', () => {
  const list = [entry(skill('skill-10', '공격')), entry(skill('skill-2', '공격')), entry(skill('skill-3', '공격'), ['bite']), entry(skill('skill-1', '공격', 'other'))]
  expect(stage.ownSkills(list, 'hunter').map(({ id }) => id)).toEqual(['skill-3', 'skill-2', 'skill-10'])
})

const fighter = (tag: FighterTag, skills: SkillFile[], settings: CharacterSettings = {}): StageFighter => ({
  tag, settings, stats: fighterStats(tag, settings), skills, motions: [...new Set(skills.map((one) => one.motion))].map((name) => motion(name)),
  rules: arenaRules('side', DEFAULT_SCENE), strides: false, lengths: { land: 0, settle: 0, fell: 0, hit: 0, defeat: 0 }
})
const world = (hero: StageFighter, enemy: StageFighter, gap: number): StageWorld =>
  ({ view: 'side', tile: 32, width: 2000, hero: stageBody(hero, 500, 1), enemy: stageBody(enemy, 500 + gap, -1), awake: true, still: false })
const idle: StageInput = { dx: 0, jump: false, skill: null }
const run = (at: StageWorld, ms: number, input: StageInput = idle): void => { for (let i = 0; i < ms; i++) stepStage(at, input) }

describe('the stage fight', () => {
  it.each([[true, 100, 2], [true, 101, 1], [false, 100, 1]] as const)('buffers one key with earlyAttack %s and %ims left', (enabled, left, count) => {
    const swing = { ...skill('one', '공격'), cooldownMs: 800 }
    const at = world(fighter('player', [swing], enabled ? { earlyAttack: true } : {}), fighter('enemy', []), 1000)
    const press = { ...idle, skill: 'one' }
    let starts = 0
    for (let ms = 0; ms < 1000; ms++) {
      stepStage(at, ms === 0 || ms === 800 - left ? press : idle)
      if (at.hero.casts.some(({ state }) => state.time === 1)) starts++
    }
    expect(starts).toBe(count)
  })
  it('stands through the swing and recovery, then walks during the remaining cooldown', () => {
    const swing = { ...skill('one', '공격'), cooldownMs: 1000 }
    swing.combat = { ...swing.combat!, stand: true, recoveryMs: 100 }
    const at = world(fighter('player', [swing]), fighter('enemy', []), 1000)
    stepStage(at, { ...idle, skill: 'one' })
    run(at, 500, { ...idle, dx: 1 })
    expect(at.hero.x).toBe(500)
    run(at, 50, { ...idle, dx: 1 })
    expect(at.hero.x).toBeGreaterThan(500)
  })
  it('hits the enemy with the hero\'s skill', () => {
    const at = world(fighter('player', [skill('skill-1', '공격')]), fighter('enemy', []), 24)
    at.awake = false
    stepStage(at, { ...idle, skill: 'skill-1' })
    run(at, 600)
    expect(at.enemy.hp).toBe(2)
  })
  it('walks at the set speed and rolls the set distance', () => {
    const at = world(fighter('player', [skill('roll', '구르기')], { speed: 120 }), fighter('enemy', []), 1000)
    run(at, 1000, { ...idle, dx: 1 })
    expect(at.hero.x).toBeCloseTo(620, 3)
    stepStage(at, { ...idle, skill: 'roll' })
    run(at, 1000)
    expect(at.hero.x).toBeCloseTo(620 + (at.hero.fighter.skills[0].combat?.dashDistance ?? 0), 3)
  })
  it('is not hurt while rolling', () => {
    const hurtBy = (roll: boolean): number => {
      const at = world(fighter('player', [skill('roll', '구르기')]), fighter('enemy', [skill('skill-1', '공격', 'foe')]), 20)
      if (roll) { stepStage(at, { ...idle, skill: 'roll' }); expect(castSkill(at, at.hero, 'roll')).toBe(false) }
      run(at, 250)
      if (roll) expect(isSafe(at.hero)).toBe(true)
      return at.hero.hp
    }
    expect([hurtBy(false), hurtBy(true)]).toEqual([4, 5])
  })
  it('W216: is hurt once a second by an enemy set to hurt by touch, and only then', () => {
    const left = (settings: CharacterSettings, gap: number, ms: number, view: 'side' | 'top' = 'side'): number => {
      const at = world(fighter('player', []), fighter('enemy', [], settings), gap)
      Object.assign(at, { still: true, view })
      run(at, ms)
      return at.hero.hp
    }
    // Both bodies are the usual 24 px wide.
    expect([left({}, 0, 1500), left({ touch: true }, 25, 1500), left({ touch: true }, 0, 1500, 'top')]).toEqual([5, 5, 5])
    expect([left({ touch: true }, 23, 900), left({ touch: true }, 23, 1100)]).toEqual([4, 3])
    const rolls = world(fighter('player', [skill('roll', '구르기')]), fighter('enemy', [], { touch: true }), 60)
    rolls.still = true
    stepStage(rolls, { ...idle, skill: 'roll' })
    run(rolls, 150)
    expect([isSafe(rolls.hero), rolls.hero.hp]).toEqual([true, 5])
  })
  it('jumps three and a quarter cells and lands', () => {
    const at = world(fighter('player', []), fighter('enemy', []), 1000)
    let top = 0
    stepStage(at, { ...idle, jump: true })
    for (let i = 0; i < 1200; i++) { stepStage(at, idle); top = Math.min(top, at.hero.y) }
    expect(top).toBeCloseTo(-3.25 * 32, -1)
    expect(at.hero.y).toBe(0)
  })
  it('lets the attack that goes by itself run beside a key\'s', () => {
    const at = world(fighter('player', [skill('skill-1', '공격'), skill('skill-2', '새 공격')], { auto: 'skill-2' }), fighter('enemy', []), 1000)
    stepStage(at, { ...idle, skill: 'skill-1' })
    stepStage(at, idle)
    expect(at.hero.casts.map((cast) => [cast.skill.id, cast.auto])).toEqual([['skill-1', false], ['skill-2', true]])
  })
  it('chooses by distance and by the health left', () => {
    const boss = fighter('boss', [skill('near', '공격'), skill('far', '쏘기')], {
      attacks: [{ skill: 'near', to: 2 }, { skill: 'far', to: 6 }], phases: [{ belowPercent: 50, attacks: [{ skill: 'far', to: 6 }] }], sight: 8 })
    expect(enemyPlan(boss, 10, 60, 32)).toEqual({ act: 'strike', skill: 'near' })
    expect(enemyPlan(boss, 5, 60, 32)).toEqual({ act: 'strike', skill: 'far' })
    expect(enemyPlan(boss, 10, 7 * 32, 32)).toEqual({ act: 'come' })
    expect(enemyPlan(boss, 10, 9 * 32, 32)).toEqual({ act: 'patrol' })
  })
  it('flies at the hero and goes back when it loses sight', () => {
    const at = world(fighter('player', []), fighter('enemy', [skill('skill-1', '공격', 'foe')], { fly: true }), 120)
    at.enemy.y = at.enemy.homeY = -64
    run(at, 1000)
    expect(at.enemy.y).toBeGreaterThan(-64)
    at.hero.x = 1900
    run(at, 6000)
    expect(at.enemy.y).toBeCloseTo(-64, 3)
  })
  it('lets a shot leave from high above the floor', () => {
    const shot = skill('far', '쏘기')
    const tall: SkillFile = { ...shot, anchors: { mouth: [{ frame: 0, x: 40, y: -200 }] }, combat: { ...shot.combat!, delivery: { ...shot.combat!.delivery!, origin: 'mouth' } } }
    const at = world(fighter('player', [tall]), fighter('enemy', []), 1000)
    stepStage(at, { ...idle, skill: 'far' })
    run(at, 300)
    expect(at.hero.casts[0].state.shots).toHaveLength(1)
  })
})

it('방 그림 밖은 그림 가장자리의 색을 어둡게 한 한 색이다', () => {
  // 3×3: a red rim, one rim pixel missing, and a white middle that does not count.
  const data = new Uint8ClampedArray(3 * 3 * 4)
  for (let at = 0; at < 9; at++) data.set(at === 0 ? [0, 0, 0, 0] : at === 4 ? [255, 255, 255, 255] : [100, 0, 0, 255], at * 4)
  expect(edgeColor({ data, width: 3, height: 3 })).toEqual([31, 12, 16])
  expect(edgeColor({ data: new Uint8ClampedArray(4), width: 1, height: 1 })).toEqual([11, 15, 21])
})

it('adds, prices and takes away what an enemy leaves, writing no chance for one that always falls (W171)', () => {
  const two = stage.addDrop(stage.addDrop({ hp: 7 }, 'coin'), 'coin')
  expect(two).toEqual({ hp: 7, drops: [{ item: 'coin' }, { item: 'coin' }] })
  expect(stage.setChance(two, 1, 45).drops).toEqual([{ item: 'coin' }, { item: 'coin', chance: 45 }])
  expect(stage.setChance(two, 1, -3).drops?.[1]).toEqual({ item: 'coin', chance: 1 })
  expect(stage.setChance(stage.setChance(two, 1, 45), 1, 130)).toEqual(two)
  expect(stage.removeDrop(stage.removeDrop(two, 0), 0)).toEqual({ hp: 7 })
  const full = Array.from({ length: 8 }).reduce<CharacterSettings>((all) => stage.addDrop(all, 'coin'), {})
  expect(stage.addDrop(full, 'gem')).toBe(full)
})

describe('W170 the hands on a body', () => {
  it('puts on, moves, turns and takes off, and leaves no empty list', () => {
    const one = stage.addHand({ hp: 5 }, 'fist', 40.4, -12.6)
    expect(one).toEqual({ hp: 5, parts: [{ character: 'fist', at: [40, -13] }] })
    const two = stage.addHand(one, 'fist', -9999, 0)
    expect(two.parts?.[1].at).toEqual([-2000, 0])
    expect(stage.moveHand(two, 1, -50, 3).parts?.map(({ at }) => at)).toEqual([[40, -13], [-50, 3]])
    const turned = stage.flipHand(two, 1)
    expect(turned.parts?.map(({ facing }) => facing)).toEqual([undefined, 'left'])
    expect(stage.flipHand(turned, 0).parts?.map(({ facing }) => facing)).toEqual(['left', 'left'])
    expect(stage.flipHand(turned, 1)).toEqual(two)
    expect(stage.removeHands(one, () => true)).toEqual({ hp: 5 })
    expect(readCharacterSettings(turned)).toEqual(turned)
  })
  it('holds four at most', () => {
    const full = [1, 2, 3, 4].reduce((settings: CharacterSettings, x) => stage.addHand(settings, 'fist', x, 0), {})
    expect(stage.addHand(full, 'fist', 5, 0)).toBe(full)
  })
})
