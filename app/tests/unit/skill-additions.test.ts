import { describe, expect, it } from 'vitest'
import { DEFAULT_SCENE, simulateCombat } from '../../src/shared/combat'
import { TOOL_ARGS } from '../../src/shared/mcpSchemas'
import { mergeSkillChanges, newSkill, parseSkill, skillDefinition, withDelivery } from '../../src/shared/playAssets'
import type { Delivery, SkillFile } from '../../src/shared/play/types'

const make = (kind: Delivery['kind']): SkillFile => newSkill('roll', '구르기', 'hunter', '구르기', 4, 1, kind)
const file = (skill: SkillFile) => JSON.parse(JSON.stringify(skillDefinition(skill)))
function read(raw: unknown): SkillFile {
  const parsed = parseSkill(raw)
  if (!parsed.ok) throw new Error(parsed.problems.join('\n'))
  return parsed.value
}
const additions = {
  safe: { fromMs: 80, toMs: 320 }, guard: { fromMs: 0, toMs: 500 }, warn: { fromMs: -500, toMs: 200 }, trail: { fromMs: 0, toMs: 300 },
  shots: { count: 3, spreadDeg: 30, gapMs: 0 }, shotHeight: 14, aim: 'mouse' as const
}

describe('values added to a skill', () => {
  it.each(['melee', 'dash', 'projectile', 'area'] as const)('leaves a %s skill without them as it was', (kind) => {
    const raw = file(make(kind))
    expect(JSON.stringify(skillDefinition(read(raw)))).toBe(JSON.stringify(raw))
    expect(Object.keys(raw.combat)).not.toEqual(expect.arrayContaining(['safe']))
  })

  it('saves the return penalty only when chosen and rejects invalid amounts', () => {
    const raw = file(make('melee'))
    const launch = { to: 'away', speed: 400, ms: 900, hit: { damage: 1, most: 5, pass: 80 }, wall: 'return' }
    raw.combat.launch = launch
    expect(file(read(raw)).combat.launch).toEqual(launch)
    raw.combat.launch = { ...launch, again: { missHurts: 1 } }
    expect(file(read(raw)).combat.launch.again).toEqual({ missHurts: 1 })
    for (const returning of ['all', 'last']) {
      raw.combat.launch.again = { returning, missHurts: 0 }
      expect(file(read(raw)).combat.launch.again).toEqual({ returning, missHurts: 0 })
    }
    raw.combat.launch.again = { returning: 'first', missHurts: 1 }
    expect(parseSkill(raw).ok).toBe(false)
    raw.combat.launch.again = { missHurts: -1 }
    expect(parseSkill(raw).ok).toBe(false)
  })

  it('keeps them through reading, a change of attack kind and a merge', () => {
    const raw = file(make('projectile'))
    Object.assign(raw.combat, additions)
    const skill = read(raw)
    expect(skill.combat).toMatchObject(additions)
    expect(withDelivery(withDelivery(skill, 'melee'), 'projectile').combat).toMatchObject(additions)
    expect(mergeSkillChanges(skill, skill, { ...skill, damage: 5 }).combat).toMatchObject(additions)
  })

  it.each([
    ['safe', { fromMs: 0, toMs: 19 }], ['safe', { fromMs: -10, toMs: 100 }], ['guard', { fromMs: 0 }], ['trail', { fromMs: 0, toMs: 15001 }],
    ['warn', { fromMs: -3001, toMs: 0 }], ['warn', 'soon'], ['shots', { count: 1 }], ['shots', { count: 17 }], ['shots', {}],
    ['shots', { count: 2, spreadDeg: 361 }], ['shots', { count: 2, gapMs: 1.5 }], ['shotHeight', -1], ['aim', 'keys']
  ])('refuses %s %j', (key, value) => {
    const raw = file(make('projectile'))
    raw.combat[key] = value
    const parsed = parseSkill(raw)
    expect(parsed.ok ? '' : parsed.problems.join()).toContain(`combat.${key}`)
  })

  it('reaches the skill an AI saves', () => {
    const { id: _id, ...raw } = file(make('projectile'))
    Object.assign(raw.combat, additions)
    const peak = { layer: 'star', frame: 3 }
    raw.effects = [{ effect: 'spark', at: 'hit', when: 'hit', attach: 'weapon', peak }]
    const saved = TOOL_ARGS.save_skill.parse({ gameId: 'game', skill: raw })
    expect(saved.skill.combat).toMatchObject(additions)
    expect(saved.skill.effects[0].peak).toEqual(peak)
    const { id: _strike, ...strike } = file(make('melee'))
    strike.hitboxes[0].hitMs = 100
    expect(TOOL_ARGS.save_skill.parse({ gameId: 'game', skill: strike }).skill.hitboxes[0].hitMs).toBe(100)
  })
})

describe('a dash without a box', () => {
  const roll = (): SkillFile => read({ ...file(make('dash')), hitboxes: [] })

  it('is saved and opened again without one', () => {
    const raw = file(roll())
    expect(raw.hitboxes).toEqual([])
    expect(file(read(raw))).toEqual(raw)
    expect(withDelivery(roll(), 'dash').hitboxes).toEqual([])
  })

  it('moves in the preview and hits nobody', () => {
    const replay = simulateCombat(roll(), { ...DEFAULT_SCENE, targetX: 80 }, [100, 100, 100, 100])
    expect(replay.hitAt).toBeNull()
    expect(replay.samples.at(-1)!.attackerX).toBeGreaterThan(DEFAULT_SCENE.attackerX)
  })

  it('gets a box as a melee, and a melee still needs one', () => {
    expect(withDelivery(roll(), 'melee').hitboxes).toHaveLength(1)
    expect(withDelivery(make('projectile'), 'dash').hitboxes).toHaveLength(1)
    expect(parseSkill({ ...file(make('melee')), hitboxes: [] }).ok).toBe(false)
  })

  it('does not merge into a melee without a box', () => {
    const base = make('dash')
    const unboxed = { ...base, hitboxes: [] }, melee = withDelivery(base, 'melee')
    for (const [mine, theirs] of [[unboxed, melee], [melee, unboxed]]) {
      const merged = mergeSkillChanges(base, mine, theirs)
      expect(parseSkill(file(merged)).ok).toBe(true)
      expect(merged.combat?.delivery?.kind).toBe(mine.combat?.delivery?.kind)
    }
  })

  it('cannot give damage to a group that has no box', () => {
    expect(parseSkill({ ...file(roll()), hits: [{ group: 1, damage: 2 }] }).ok).toBe(false)
  })
})

it('keeps several boxes and the damage of each group', () => {
  const raw = file(make('melee'))
  const box = { x: 4, y: -20, width: 12, height: 12 }
  Object.assign(raw, { activeStart: 0, activeEnd: 3 })
  raw.hitboxes = [{ id: 'a', from: 0, to: 1, group: 1, box }, { id: 'b', from: 1, to: 2, group: 1, box }, { id: 'c', from: 3, to: 3, group: 2, box }]
  raw.hits = [{ group: 2, damage: 3 }]
  expect(file(read(raw))).toEqual(raw)
})
