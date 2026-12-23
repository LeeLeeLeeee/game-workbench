import { expect, it } from 'vitest'
import { createArena, type ArenaShape } from '../../src/shared/arena'
import { arenaRules, stepCombatArena, warnShapes } from '../../src/shared/arenaCombat'
import { DEFAULT_COMBAT, DEFAULT_SCENE, type ArenaScene, type SkillFile } from '../../src/shared/play/types'
import { compareActual } from '../../src/main/gym/combatCases'
import { playTestGame, testSkill, type TestRoom } from '../fixtures/character-game'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const anchors = { muzzle: [{ frame: 0, x: 8, y: -10 }, { frame: 2, x: 12, y: -14 }] }
const shot = { kind: 'projectile', speed: 120, radius: 4, lifetimeMs: 900, pierce: false, origin: 'muzzle' }
const extra = (id: string, more: Parameters<typeof testSkill>[2]): SkillFile => testSkill(id, 'hero', more) as SkillFile
const warn = { fromMs: -200, toMs: 180 }
const warned = [
  extra('warn-hit', { combat: { warn }, activeEnd: 2, hitboxes: [{ id: 'a', from: 1, to: 1, group: 1, box: { x: 0, y: -12, width: 34, height: 24 } }, { id: 'b', from: 2, to: 2, group: 2, box: { x: 30, y: -30, width: 20, height: 20 } }] }),
  extra('warn-dash', { kind: 'dash', activeEnd: 2, combat: { warn, dashDistance: 60, dashMs: 150 } }),
  extra('warn-shots', { kind: 'projectile', anchors, combat: { warn, aim: 'mouse', shots: { count: 3, spreadDeg: 40, gapMs: 100 }, delivery: shot } }),
  extra('warn-area', { kind: 'area', combat: { warn, delivery: { kind: 'area', radius: 30, lifetimeMs: 200 } } })
]

it('warns of the same places as the preview, and aims, fans and leaves afterimages in every kind of room', async () => {
  const room = (view: TestRoom['view'], at: [number, number], foe: [number, number]): TestRoom => ({
    view, actors: [{ asset: 'hero', at, tag: 'player' }, { asset: 'foe', at: foe, tag: 'enemy' }],
    pass: [...Array(8).fill('.'.repeat(40)), ...Array(3).fill((view === 'side' ? '#' : '.').repeat(40))]
  })
  const full = { warn: { fromMs: -200, toMs: 100 }, trail: { fromMs: 0, toMs: 300 }, aim: 'mouse', shotHeight: 18, shots: { count: 3, spreadDeg: 20 }, delivery: shot }
  const output = await playTestGame(godot, {
    characters: { hero: ['기준그림', '공격'], foe: ['기준그림', '공격'] },
    skills: [...warned, extra('bow', { kind: 'projectile', anchors, combat: full }), testSkill('foe-bow', 'foe', { kind: 'projectile', combat: { aim: 'mouse', delivery: shot } })],
    settings: { hero: { keys: { Z: 'bow' } }, foe: { attacks: [{ skill: 'foe-bow', to: 1 }] } },
    rooms: { side: room('side', [200, 128], [600, 128]), 'top-down': room('top-down', [200, 120], [600, 160]), quarter: room('quarter', [400, 200], [500, 250]) }
  }, 'skill-extras.gd', 'EXTRAS_OK')

  const rows = output.split('\n').filter((line) => line.startsWith('WARN ')).map((line) => JSON.parse(line.slice(5)) as { view: 'side' | 'top'; skill: string; left: boolean; shown: ArenaShape[][] })
  expect(rows).toHaveLength(16)
  for (const row of rows) {
    const skill = warned.find(({ id }) => id === row.skill)!, aim = { x: row.left ? 60 : 300, y: 100 }
    const scene: ArenaScene = { attacker: { x: 200, y: 146 }, aim, targets: [], obstacles: [], inputs: [], durationMs: 700, area: { width: 100000, top: -100000 } }
    // The game's ground has no walls, but the preview's has a floor below and a side on the left.
    const state = createArena(scene), rules = arenaRules(row.view, DEFAULT_SCENE), shown: ArenaShape[][] = []
    for (let time = 0; time < 700; time++) {
      stepCombatArena(state, scene, skill, skill.combat ?? DEFAULT_COMBAT, [100, 100, 100], { time, dx: 0, dy: 0, fire: time === 0, aimX: aim.x, aimY: aim.y }, rules)
      if (time % 50 === 0) shown.push(warnShapes(state, scene, skill, [100, 100, 100], row.view))
    }
    expect(shown.filter((shapes) => shapes.length)).toHaveLength(8) // 380 ms, seen every 50.
    expect(compareActual(shown, row.shown), JSON.stringify({ ...row, app: shown })).toBe(true)
  }
})
