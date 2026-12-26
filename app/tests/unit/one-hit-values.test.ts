import { describe, expect, it } from 'vitest'
import { simulateCombat, type CombatReplayData } from '../../src/shared/combat'
import { runLane } from '../../src/renderer/skills/stage/skillFight'
import { arenaRules } from '../../src/shared/arenaCombat'
import { CUTS, ONE_HITS, oneHitValues } from '../fixtures/one-hit'

// 「한 번 맞히기」 before it moved onto the skill stage (W232): these numbers were taken from the old replay.
describe.each(['side', 'top'] as const)('한 번 맞히기 · %s', (view) => {
  it.each(ONE_HITS)('$name', ({ skill, scene, obstacle }) => {
    expect(oneHitValues(simulateCombat(skill, scene, CUTS, obstacle, 1, arenaRules(view, scene)))).toMatchSnapshot()
  })
})

// The stage reads its own numbers off the fight, so they are taken from there again and not from the replay.
describe.each(['side', 'top'] as const)('스킬 무대의 한 번 맞히기 · %s', (view) => {
  it.each(ONE_HITS)('$name', ({ skill, scene, obstacle }) => {
    const old = oneHitValues(simulateCombat(skill, scene, CUTS, obstacle, 1, arenaRules(view, scene)))
    const { states, length, events, maxHp, outcome } = runLane(skill, CUTS, arenaRules(view, scene), { scene, obstacle })
    const samples = states.map((state) => {
      const target = state.targets[0], stopped = (state.stopUntil > 0 && state.time <= state.stopUntil) || (target.stopUntil > 0 && state.time <= target.stopUntil)
      const targetState = target.hp === 0 ? 'dead' as const : state.time < target.stunUntil ? 'stunned' as const : 'idle' as const
      return { time: state.time, attackerX: state.x, targetX: target.x, hp: target.hp, cooldown: Math.max(0, state.readyAt - state.time), active: !!state.attackShapes?.length, targetState, hitstop: stopped, targetCanAct: targetState === 'idle' && state.time >= target.stopUntil }
    })
    const at = (kind: string): number | null => events.find((event) => event.kind === kind)?.time ?? null
    // oneHitValues reads only these of a sample.
    expect(oneHitValues({ samples: samples as unknown as CombatReplayData['samples'], hitAt: at('hit'), wallAt: at('wall'), total: length, contacts: events })).toEqual(old)
    expect(maxHp).toBe(scene.targetHp)
    expect(outcome).toBe(old.hitAt === null ? 'miss' : old.hp.at(-1)![1] === 0 ? 'kill' : 'hit')
  })
})
