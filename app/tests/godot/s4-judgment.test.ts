import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runCombat } from '../../src/main/gym/combat'
import { DEFAULT_ARENA, type CombatEvent } from '../../src/shared/arena'
import { DEFAULT_COMBAT, DEFAULT_SCENE, type CaseActual, type SkillCase } from '../../src/shared/combat'
import { singleCast } from '../../src/shared/arenaCombat'
import { newSkill, type SkillFile } from '../../src/shared/playAssets'
import { requirePrereqs } from '../fixtures/test-prereqs'

const repo = join(__dirname, '../../..')
const godot = requirePrereqs('godot').godot ?? ''

it('G1 agrees on S4 motion, contact feedback and object age windows', async () => {
  const game = mkdtempSync(join(tmpdir(), 'wb-s4-'))
  try {
    for (const id of ['knight', 'slime_lava']) cpSync(join(repo, 'examples/sprite-lab/assets/characters', id), join(game, 'assets/characters', id), { recursive: true })
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    const run = async (skill: SkillFile, row: SkillCase): Promise<CombatEvent[]> => {
      const result = await runCombat({ id: 's4', name: 's4', path: game, godot }, repo, {
        bundle: { skill, effects: [] }, scene: DEFAULT_SCENE, target: row.targetAsset
      }, undefined, { scope: 'skill', checks: { version: 1, cases: [row] } })
      if (!result.ok) throw new Error(result.message)
      const check = result.checks[0]
      const godotActual = check.godotActual as CaseActual
      const appActual = check.appActual as CaseActual
      const index = check.differenceIndex ?? -1
      expect(check, JSON.stringify({ detail: check.detail, app: appActual.events[index], godot: godotActual.events[index], targets: godotActual.targets })).toMatchObject({ expectedPassed: true, parity: true })
      return godotActual.events
    }
    const base = newSkill('s4-strike', 'S4 strike', 'knight', 'attack', 8, 1, 'melee')
    if (base.version !== 2) throw new Error('Expected a v2 skill')
    const attacker = { x: 110, y: 146 }, aim = { x: 136, y: 146 }
    const target = { ...DEFAULT_ARENA.targets[0], ...aim }
    const row: SkillCase = { id: 's4', name: 'S4', targetAsset: 'slime_lava', view: 'side',
      scene: { attacker, aim, targets: [target], obstacles: [], durationMs: 1400, inputs: singleCast(aim) },
      expect: {} }
    const box = { x: 0, y: -32, width: 52, height: 35 }
    const direct = await run({ ...base, activeEnd: 2, damage: 2,
      staging: { ...base.staging, hitstop: 90, knockback: 0 }, combat: { ...DEFAULT_COMBAT, delivery: { kind: 'melee' } },
      hitboxes: [{ id: 'one', group: 1, from: 1, to: 1, box }, { id: 'duplicate', group: 1, from: 1, to: 1, box }, { id: 'two', group: 2, from: 2, to: 2, box }],
      hits: [{ group: 1, damage: 7 }, { group: 2, damage: 12 }],
      motionEvents: [{ id: 'start', frame: 0 }, { id: 'wind', frame: 1 }, { id: 'release', frame: 2 }],
      feedbacks: [
        { kind: 'hitstop', id: 'freeze', trigger: { kind: 'motion', id: 'start' }, delayMs: 0, target: 'attacker', ms: 5 },
        { kind: 'hitstop', id: 'block-stop', trigger: { kind: 'block' }, delayMs: 0, target: 'both', ms: 15 },
        { kind: 'shake', id: 'block-shake', trigger: { kind: 'block' }, delayMs: 0, amount: 2, ms: 18 },
        { kind: 'flash', id: 'death-flash', trigger: { kind: 'kill' }, delayMs: 3, target: 'target', color: '#aabbcc', ms: 40 }
      ]
    }, { ...row, scene: { ...row.scene, targets: [{ ...target, hp: 9, defense: 'block', blockPercent: 50 }] },
      expect: { targets: { A: { hpAfter: 0, blockCount: 2 } }, events: [
        { kind: 'motion', motionId: 'start', count: 1 }, { kind: 'motion', motionId: 'wind', count: 1 },
        { kind: 'motion', motionId: 'release', count: 1 }, { kind: 'kill', count: 1 }, { kind: 'feedback', count: 6 }
      ] } })
    const [first, second] = direct.filter((event) => event.kind === 'block')
    expect(first).toMatchObject({ group: 1, hpBefore: 9, hpAfter: 5, replaces: ['hitstop', 'shake'] })
    expect(second).toMatchObject({ group: 2, hpBefore: 5, hpAfter: 0, replaces: ['flash', 'hitstop', 'shake'] })
    expect(second.time - first.time).toBe(83 + 15) // Knight's second frame lasts 83ms.
    const kill = direct.find((event) => event.kind === 'kill')!
    expect(direct.find((event) => event.feedback?.id === 'death-flash')).toMatchObject({ causeSeq: kill.seq, time: kill.time + 3, hpBefore: null, hpAfter: null })
    for (const kind of ['projectile', 'area'] as const) {
      const events = await run({ ...base, damage: 3, hitboxes: [], staging: { ...base.staging, knockback: 0 },
        combat: { ...DEFAULT_COMBAT, delivery: kind === 'area'
          ? { kind, radius: 12, lifetimeMs: 160 }
          : { kind, speed: 200, lifetimeMs: 160, pierce: true, radius: 12 } },
        hits: [{ group: 1, damage: 2, fromAgeMs: 0, toAgeMs: 1 }, { group: 2, damage: 4, fromAgeMs: 100, toAgeMs: 101 }, { group: 3, fromAgeMs: 101, toAgeMs: 102 }]
      }, { ...row, expect: { targets: { A: { hitCount: kind === 'area' ? 3 : 2 } } } })
      const spawn = events.find((event) => event.kind === 'spawn')!
      expect(events.filter((event) => event.kind === 'hit' && event.group !== 1).map((event) => [event.group, event.time - spawn.time, event.damage])).toEqual([[2, 100, 4], [3, 101, 3]])
    }
    // W155: a block stops only what comes from where its target looks, and a roll that has no hit box misses nobody.
    for (const kind of ['melee', 'projectile'] as const) for (const [facing, result] of [[-1, 'block'], [1, 'hit']] as const) {
      const events = await run({ ...base, damage: 3, hitboxes: kind === 'melee' ? [{ id: 'one', group: 1, from: 1, to: 1, box }] : [],
        combat: { ...DEFAULT_COMBAT, delivery: kind === 'melee' ? { kind } : { kind, speed: 200, lifetimeMs: 400, pierce: false, radius: 6 } }
      }, { ...row, scene: { ...row.scene, targets: [{ ...target, hp: 9, facing: { x: facing, y: 0 }, defense: 'block', blockPercent: 100 }] },
        expect: { targets: { A: { hpAfter: result === 'block' ? 9 : 6 } } } })
      expect(events.filter((event) => ['hit', 'block'].includes(event.kind)).map((event) => event.kind)).toEqual([result])
    }
    const roll: SkillFile = { ...base, hitboxes: [], combat: { ...DEFAULT_COMBAT, dashDistance: 20, dashMs: 100, delivery: { kind: 'dash' } } }
    expect((await run(roll, row)).map((event) => event.kind)).toEqual(['cast', 'ready'])
    const usual = await runCombat({ id: 's4', name: 's4', path: game, godot }, repo,
      { bundle: { skill: roll, effects: [] }, scene: DEFAULT_SCENE, target: row.targetAsset }, undefined, { scope: 'skill' })
    // The other usual cases need a hit box, so only the empty floor has a result.
    expect(usual.ok && usual.checks.filter((check) => check.parity !== undefined).map((check) => [check.name, check.expectedPassed, check.parity])).toEqual([['빈 바닥', true, true]])
  } finally { rmSync(game, { recursive: true, force: true }) }
}, 20000)
