import { arenaRules } from '../../src/shared/arenaCombat'
import { fighterStats, type CharacterSettings, type FighterTag } from '../../src/shared/characterSettings'
import { skillFromMotion, type StageMotion } from '../../src/shared/characterStage'
import { DEFAULT_SCENE, type CombatView, type SkillFile } from '../../src/shared/play/types'
import type { stageBody, stepStage, StageFighter, StageWorld } from '../../src/shared/stageFight'

// How the stage played before a jump could be set (7ccf1204): stage-before.json is what `trace` said then.

interface Run { name: string; view: CombatView; strides: boolean; land: number; settle: number; settings: CharacterSettings; gap: number }
export const stageRuns: Run[] = [
  { name: '걷고 뛴다', view: 'side', strides: false, land: 0, settle: 0, settings: {}, gap: 1200 },
  { name: '착지 그림이 있다', view: 'side', strides: true, land: 200, settle: 0, settings: { speed: 160 }, gap: 1200 },
  { name: '착지 컷이 있다', view: 'side', strides: true, land: 0, settle: 130, settings: { speed: 160 }, gap: 1200 },
  { name: '적과 싸운다', view: 'side', strides: true, land: 120, settle: 0, settings: { speed: 160, keys: { Z: 'hit', X: 'roll' } }, gap: 90 },
  { name: '위에서 본다', view: 'top', strides: true, land: 0, settle: 0, settings: { speed: 160 }, gap: 400 }
]
/** [from, to, way] and the ms of each press of Space and of a skill. */
const WALKS = [[100, 900, 1], [1500, 1900, -1], [1900, 2600, 1], [3200, 4000, -1], [4600, 5600, 1]]
const JUMPS = [200, 700, 1010, 1300, 2000, 2790, 2795, 3300, 4700, 5520, 5530]
const SKILLS: Record<number, string> = { 1200: 'hit', 2100: 'roll', 3400: 'hit', 4800: 'roll', 5000: 'hit' }

export function trace(run: Run, body: typeof stageBody, step: typeof stepStage): (number | string)[][] {
  const motions = ['공격', '구르기'].map((name) => ({ name, fps: 10, sheet: { frameCount: 4 }, durations: [100, 100, 100, 100] })) satisfies StageMotion[]
  const skills = (who: string): SkillFile[] => [{ ...skillFromMotion(who, motions[0], 'side'), id: 'hit' }, { ...skillFromMotion(who, motions[1], 'side'), id: 'roll' }]
  const fighter = (tag: FighterTag, settings: CharacterSettings): StageFighter => ({ tag, settings, stats: fighterStats(tag, settings), skills: skills(tag), motions,
    rules: arenaRules(run.view, DEFAULT_SCENE), strides: run.strides, lengths: { land: run.land, settle: run.settle, fell: 0, hit: 150, defeat: 300 } })
  const at: StageWorld = { view: run.view, tile: 32, width: 2000, hero: body(fighter('player', run.settings), 500, 1), enemy: body(fighter('enemy', {}), 500 + run.gap, -1),
    awake: run.gap < 500, still: false }
  const rows: (number | string)[][] = []
  for (let ms = 0; ms < 6500; ms++) {
    step(at, { dx: WALKS.find(([from, to]) => ms >= from && ms < to)?.[2] ?? 0, jump: JUMPS.includes(ms), skill: SKILLS[ms] ?? null })
    const { x, y, vx, vy, walked, facing, moving, event, hp } = at.hero
    if (ms % 41 === 0) rows.push([...[x, y, vx, vy, walked].map((value) => Math.round(value * 1e6) / 1e6), facing, Number(moving), event ? `${event.kind}${event.ms}` : '', hp,
      Math.round(at.enemy.x * 1e6) / 1e6, at.enemy.hp])
  }
  return rows
}
