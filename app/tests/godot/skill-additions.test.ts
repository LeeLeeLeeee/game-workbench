import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { runCombat } from '../../src/main/gym/combat'
import { DEFAULT_ARENA, type ArenaScene, type CombatEvent } from '../../src/shared/arena'
import { singleCast } from '../../src/shared/arenaCombat'
import { DEFAULT_COMBAT, DEFAULT_SCENE, type CaseActual, type SkillCase } from '../../src/shared/combat'
import { newSkill, type SkillFile } from '../../src/shared/playAssets'
import { directReach } from '../../src/shared/play/combatPrimitives'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

// W158: the values storage.md adds to a skill (warn, shots, aim). The preview and the game run the same input.
const repo = join(__dirname, '../../..')
const godot = requirePrereqs('godot').godot ?? ''
let game = ''
beforeAll(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-additions-'))
  for (const id of ['knight', 'slime_lava']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', id), join(game, 'assets/characters', id), { recursive: true })
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
})
afterAll(() => rmSync(game, { recursive: true, force: true }))

const made = newSkill('extra', '더한 값', 'knight', 'attack', 8, 1, 'melee')
const base: SkillFile = { ...made, activeStart: 1, activeEnd: 2, damage: 2, cooldownMs: 0, staging: { ...made.staging, hitstop: 0, knockback: 0 },
  hitboxes: [{ id: 'one', group: 1, from: 1, to: 2, box: { x: 0, y: -32, width: 52, height: 35 } }],
  combat: { ...DEFAULT_COMBAT, stunMs: 0, delivery: { kind: 'melee' } } }
const thrown = (more: Partial<NonNullable<SkillFile['combat']>>, life = 700): SkillFile => ({ ...base, hitboxes: [], anchors: { muzzle: [{ frame: 0, x: 10, y: -14 }, { frame: 3, x: 16, y: -20 }] },
  combat: { ...base.combat!, delivery: { kind: 'projectile', speed: 200, lifetimeMs: life, pierce: false, radius: 5, origin: 'muzzle' }, ...more } })
const attacker = { x: 110, y: 146 }
const target = (id: string, x: number, y: number) => ({ ...DEFAULT_ARENA.targets[0], id, x, y, hp: 60, defense: 'normal' as const })
const scene = (targets: ArenaScene['targets'], aim = { x: 200, y: 146 }, durationMs = 2200): ArenaScene =>
  ({ attacker, aim, targets, obstacles: [], durationMs, inputs: singleCast(aim) })

const run = async (skill: SkillFile, view: 'side' | 'top', at: ArenaScene, targetAsset = 'slime_lava'): Promise<CombatEvent[]> => {
  const row: SkillCase = { id: 'one', name: 'one', targetAsset, view, scene: at, expect: {} }
  const result = await runCombat({ id: 'additions', name: 'additions', path: game, godot, view }, repo,
    { bundle: { skill, effects: [] }, scene: DEFAULT_SCENE, target: row.targetAsset }, undefined, { scope: 'skill', checks: { version: 1, cases: [row] } })
  if (!result.ok) throw new Error(result.message)
  const check = result.checks[0], index = check.differenceIndex ?? -1
  const app = check.appActual as CaseActual, played = check.godotActual as CaseActual
  expect(check, JSON.stringify({ detail: check.detail, app: app.events[index], godot: played.events[index] })).toMatchObject({ parity: true })
  return played.events
}
const only = (events: CombatEvent[], kind: CombatEvent['kind']): CombatEvent[] => events.filter((event) => event.kind === kind)

it('limits each dash box separately, including a second hit on the same target', async () => {
  const first = { ...base.hitboxes![0], hitMs: 34 }
  const rush: SkillFile = { ...base, hitboxes: [first],
    combat: { ...base.combat!, delivery: { kind: 'dash' }, dashDistance: 80, dashMs: 180 } }
  const both = scene([target('near', 134, 146), target('late', 220, 146)])
  const hits = async (skill: SkillFile) => only(await run(skill, 'side', both), 'hit').map(event => event.targetId)
  expect(await hits(rush)).toEqual(['near'])
  const second = { ...first, id: 'two', group: 2, hitMs: 160 }
  expect(await hits({ ...rush, hitboxes: [first, second] })).toEqual(['near', 'near', 'late'])
})

it.each(['side', 'top'] as const)('keeps box times through hitstop and a launched target that is hit again, seen from the %s', async (view) => {
  const [box] = base.hitboxes!
  const skill: SkillFile = { ...base, staging: { ...base.staging, hitstop: 90, knockback: 10 },
    hitboxes: [{ ...box, hitMs: 40 }, { ...box, id: 'near', box: { ...box.box, width: 30 }, hitMs: 120 }, { ...box, id: 'two', group: 2, from: 2, hitMs: 34, box: { ...box.box, width: 90 } }],
    combat: { ...base.combat!, launch: { to: 'away', speed: 300, ms: 300, hit: { damage: 1, most: 3, pass: 50 }, wall: 'bounce', again: {} } } }
  const at = scene([target('A', 130, 146), target('B', 165, 146), target('C', 240, 146)])
  const timed = only(await run(skill, view, at), 'hit')
  expect(new Set(timed.map(({ group }) => group))).toEqual(new Set([1, 2, null])) // null: the launched body runs into another.
})

it('an enemy comes near enough for a dash that stops hitting early', async () => {
  const rush = testSkill('rush', 'rusher', { kind: 'dash', cooldownMs: 3000, combat: { dashDistance: 96, dashMs: 100 },
    hitboxes: [{ id: 'front', from: 1, to: 1, group: 1, box: { x: 0, y: -12, width: 34, height: 24 }, hitMs: 34 }] })
  const room = (view: TestRoom['view'], y: number): TestRoom => ({ view, actors: [{ asset: 'hero', at: [100, y], tag: 'player' }, { asset: 'rusher', at: [190, y], tag: 'enemy' }],
    pass: [...Array(8).fill('.'.repeat(40)), ...Array(2).fill((view === 'side' ? '#' : '.').repeat(40))] })
  const said = await playTestGame(godot, { characters: { hero: ['기준그림', '공격'], rusher: ['기준그림', '공격'] }, skills: [rush],
    settings: {}, rooms: { side: room('side', 128), top: room('top-down', 100) } }, 'enemy-hit-time.gd', 'HIT_TIME_OK')
  const app = directReach(rush as SkillFile, [100, 100, 100]).toFixed(3)
  expect([...said.matchAll(/REACH \w+ ([\d.]+)/g)].map(([, reach]) => reach)).toEqual([app, app])
})

it('a wait before the motion moves every cut later, and the cooldown still counts from the key', async () => {
  const near = scene([target('A', 136, 146)])
  const plain = await run({ ...base, cooldownMs: 1500, motionEvents: [{ id: 'start', frame: 0 }, { id: 'wind', frame: 1 }] }, 'side', near)
  const waits = await run({ ...base, cooldownMs: 1500, motionEvents: [{ id: 'start', frame: 0 }, { id: 'wind', frame: 1 }],
    combat: { ...base.combat!, warn: { fromMs: -300, toMs: 50 } } }, 'side', near)
  expect(waits.map((event) => [event.kind, event.time])).toEqual(plain.map((event) =>
    [event.kind, event.time + (event.kind === 'cast' || event.kind === 'ready' ? 0 : 300)]))
})

it('shots leave together in a fan, one by one, and around', async () => {
  const fan = await run(thrown({ shots: { count: 3, spreadDeg: 60 } }), 'top', scene([target('A', 180, 146)]))
  expect(only(fan, 'spawn').map((event) => [event.attackId, event.time])).toEqual([[1, only(fan, 'spawn')[0].time], [1000001, only(fan, 'spawn')[0].time], [2000001, only(fan, 'spawn')[0].time]])
  expect(only(fan, 'ready')).toHaveLength(1)
  expect(only(fan, 'hit').length).toBeGreaterThan(0)
  expect(only(fan, 'miss')).toHaveLength(0)

  // Three shots in a line hit one target three times; the last leaves after the motion is over.
  const line = await run({ ...thrown({ shots: { count: 3, gapMs: 600 } }), cooldownMs: 0 }, 'side', scene([target('A', 180, 146)], undefined, 2800))
  const [first, second, third] = only(line, 'spawn').map((event) => event.time)
  expect([second - first, third - second]).toEqual([600, 600])
  expect(only(line, 'hit').map((event) => [event.attackId, event.damage])).toEqual([[1, 2], [1000001, 2], [2000001, 2]])
  expect(only(line, 'ready')[0].time).toBeGreaterThan(third)

  const around = await run(thrown({ shots: { count: 4, spreadDeg: 360 } }), 'top', scene([target('A', 60, 132), target('B', 170, 132), target('C', 120, 80)]))
  expect(new Set(only(around, 'hit').map((event) => event.targetId))).toEqual(new Set(['A', 'B', 'C']))
})

it('one shot at a wall leaves the others flying', async () => {
  const at = { ...scene([target('A', 250, 146)], undefined, 1600), obstacles: [{ x: 150, y: 90, width: 10, height: 30, kind: 'terrain' as const }] }
  const events = await run(thrown({ shots: { count: 3, spreadDeg: 40 } }), 'top', at)
  expect(only(events, 'wall').map((event) => event.attackId)).toContain(1)
  expect(only(events, 'hit').map((event) => event.targetId)).toEqual(['A'])
})

it('the mouse aims a shot up and down in a side room, and the character looks that way', async () => {
  const up = scene([target('A', 60, 90)], { x: 60, y: 76 })
  expect(only(await run(thrown({}), 'side', up), 'hit')).toHaveLength(0) // Without it a side shot flies level.
  const aimed = await run(thrown({ aim: 'mouse' }), 'side', up)
  expect(only(aimed, 'hit').map((event) => [event.targetId, event.direction])).toEqual([['A', { x: -1, y: 0 }]])
  // The pointer between the body and the muzzle: the shot still leaves ahead.
  const near = await run(thrown({ aim: 'mouse' }), 'side', scene([target('A', 160, 146)], { x: 114, y: 132 }))
  expect(only(near, 'hit')).toHaveLength(1)
})

it.each(['side', 'top'] as const)('a shot that leaves farther ahead than the point aimed at still flies ahead (W176, %s)', async (view) => {
  const far: SkillFile = { ...thrown({}), anchors: { muzzle: [{ frame: 0, x: 45, y: -14 }] } }
  // The hero without a mouse aims 16px ahead (side_fight.gd `_aim`).
  expect(only(await run(far, view, scene([target('A', 200, view === 'top' ? 132 : 146)], { x: 126, y: 146 })), 'hit').length).toBeGreaterThan(0)
})

it('from above a hurt box with `turn: false` stays as it lies on the screen, and one without it turns (W176)', async () => {
  const file = (name: string) => join(game, 'assets/characters', name, 'asset.json')
  // A giant: 160px wide, 80px deep, its front at its feet.
  const box = { x: -80, y: -72, width: 160, height: 80 }
  for (const [name, more] of [['stays', { turn: false }], ['turns', {}]] as const) {
    cpSync(join(game, 'assets/characters/slime_lava'), join(game, 'assets/characters', name), { recursive: true })
    const asset = JSON.parse(readFileSync(file(name), 'utf8')) as { motions: Record<string, { frameCount: number; hurtboxes?: unknown }> }
    for (const motion of Object.values(asset.motions)) motion.hurtboxes = [{ id: 'body', from: 0, to: motion.frameCount - 1, box: { ...box, ...more } }]
    writeFileSync(file(name), JSON.stringify(asset))
  }
  // It looks down at a hero on the left whose shots fly right: `up` px above its feet.
  const hits = async (name: string, up: number) => {
    const giant = { ...target('A', 260, 146 + up), facing: { x: 0, y: 1 } }
    return only(await run(thrown({ shots: undefined }, 1500), 'top', scene([giant], { x: 400, y: 146 }), name), 'hit').length > 0
  }
  expect([await hits('stays', 40), await hits('stays', 100), await hits('stays', -40)]).toEqual([true, false, false])
  expect([await hits('turns', 40), await hits('turns', 100), await hits('turns', -40)]).toEqual([true, false, true])
})

const launch = { to: 'away' as const, speed: 400, ms: 700, wall: 'stop' as const, hit: { damage: 1, most: 1, pass: 80 } }
it('launch passes force once even on the last hit and counts defeat only on landing', async () => {
  const at = scene([{ ...target('A', 150, 146), hp: 1 }, target('B', 202, 146), target('C', 239, 146)])
  const events = await run({ ...base, combat: { ...base.combat!, launch } }, 'top', at)
  const hits = only(events, 'hit')
  expect(hits.map((e) => [e.targetId, e.hpAfter])).toEqual([['A', 0], ['B', 59]])
  expect(only(events, 'wall').map((e) => e.targetId)).toEqual(['A', 'B'])
  expect(only(events, 'kill').map((e) => e.time)).toEqual([only(events, 'wall')[0].time])
})
it('launch leaves one who is never pushed in its place, and still hurts it', async () => {
  const at = scene([target('A', 150, 146), { ...target('B', 202, 146), resistance: 100 }])
  const events = await run({ ...base, combat: { ...base.combat!, launch } }, 'top', at)
  expect(only(events, 'hit').map((e) => [e.targetId, e.hpAfter])).toEqual([['A', 58], ['B', 59]])
  expect(only(events, 'wall').map((e) => e.targetId)).toEqual(['A'])
})
it.each(['all', 'last'] as const)('launch return %s distinguishes a collision from a direct hit in both previews', async (returning) => {
  const at = scene([target('A', 150, 146), { ...target('B', 150, 173), hp: 1 }])
  at.inputs[0].dy = 1
  const events = await run({ ...base, combat: { ...base.combat!, launch: {
    ...launch, wall: 'return', to: 'keys', ms: 360, again: { returning }
  } } }, 'top', at)
  const [kill] = only(events, 'kill')
  expect(kill.targetId).toBe('B')
  if (returning === 'last') expect(kill.x).toBeCloseTo(150)
  else expect(kill.x).toBeLessThan(140)
})
it('launch return last still returns the last direct hit after its neighbour bumps it', async () => {
  // One swing hits both. A touches B on the next step and hands its own flight over.
  const at = scene([target('A', 145, 146), { ...target('B', 155, 146), hp: 3 }])
  at.inputs[0].dy = 1
  const events = await run({ ...base, combat: { ...base.combat!, launch: {
    ...launch, wall: 'return', to: 'keys', ms: 360, again: { returning: 'last' }
  } } }, 'top', at)
  expect(only(events, 'hit').map((e) => [e.targetId, e.hpAfter])).toEqual([['A', 58], ['B', 1], ['B', 0]])
  const [kill] = only(events, 'kill')
  expect(kill.targetId).toBe('B')
  expect(kill.x).toBeLessThan(150)
})
it('launch up lands on the original side floor', async () => {
  const events = await run({ ...base, combat: { ...base.combat!, launch: { ...launch, to: 'up', speed: 300, ms: 1200 } } },
    'side', scene([{ ...target('A', 150, 146), hp: 1 }]))
  const kill = only(events, 'kill')[0]
  expect(kill.time - only(events, 'hit')[0].time).toBeGreaterThan(900)
  expect(kill.y).toBeCloseTo(146)
})
it.each(['return', 'bounce'] as const)('launch %s uses the keys at cast even if released before contact', async (wall) => {
  const at = scene([{ ...target('A', 150, 146), hp: 1 }])
  at.inputs[0].dy = 1
  const events = await run({ ...base, combat: { ...base.combat!, launch: { ...launch, wall, to: 'keys', ms: 360 } } }, 'top', at)
  expect(only(events, 'wall')).toHaveLength(1)
  const kill = only(events, 'kill')[0]
  expect(kill.y).toBeLessThan(146)
  if (wall === 'return') expect(kill.x).toBeLessThan(110)
  else expect(kill.x).toBeCloseTo(150)
})
