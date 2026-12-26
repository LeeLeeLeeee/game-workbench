import { useMemo } from 'react'
import { arenaRules } from '../../shared/arenaCombat'
import { combatSample, simulateCombat, type CombatScene, type CombatView } from '../../shared/combat'
import { DEFAULT_COMBAT } from '../../shared/play/types'
import type { SkillFile } from '../../shared/playAssets'
import type { SkillStatus } from '../../shared/status/status'
import type { CharacterView, MotionView, WeaponItem } from '../../shared/types'
import { motionDurations } from '../../shared/motionUse'
import { usePlayhead, type Playhead } from './playback'
import { propCollider } from './propCollider'

/** What happened on the lane, in words, and what both can do at the moment on show. */
export function LaneEvents({ skill, scene, view, attack, target, prop, item, status, playhead, go }: {
  skill: SkillFile; scene: CombatScene; view: CombatView; attack: MotionView | null; target: CharacterView | null; prop: CharacterView | null
  item: WeaponItem | null; status: SkillStatus | undefined; playhead: Playhead
  /** Stops the stage at this moment. */
  go: (time: number) => void
}) {
  const time = usePlayhead(playhead)
  const replay = useMemo(() => simulateCombat(skill, scene, attack ? motionDurations(attack) : [100], propCollider(scene, prop), 1, { ...arenaRules(view, scene, target, item?.combat?.damage), ...(status && { status }) }),
    [skill, scene, view, attack, target, prop, item, status])
  const sample = combatSample(replay, Math.min(replay.total, time)), intent = attack?.frameIntents?.[sample.frame]
  const picture = sample.targetState === 'dead' ? scene.reactions.death : sample.targetState === 'stunned' ? scene.reactions[(skill.combat ?? DEFAULT_COMBAT).reaction] : ''
  return <div className="combat-under" role="region" aria-label="사건">
    <div className="combat-events">{replay.events.map((event, index) => <button key={index} type="button" onClick={() => go(event.time)}>{event.label}<small>{event.time}ms</small></button>)}</div>
    <div className="combat-readout"><b>{sample.phase}</b><span>HP {sample.hp}/{scene.targetHp} · 재사용까지 {sample.cooldown}ms</span>
      <span>{sample.targetCanAct ? '대상 행동 가능' : sample.targetState === 'dead' ? '사망 · 행동 불가' : sample.hitstop ? '타격 정지 · 행동 불가' : '경직 · 행동 불가'}</span>
      <span>{[replay.hitAt === null ? '빗나감 · 피해와 밀림 없음' : `접촉 ${replay.hitAt}ms`, replay.wallAt !== null && `벽·소품 정지 ${replay.wallAt}ms`, picture === null && '피격 동작 미연결 · 지금 그림 유지'].filter(Boolean).join(' · ')}</span></div>
    <p className="caption">다음: {sample.next} · 공격 시작 뒤 {sample.attackerTime}ms · 맞은 뒤 {sample.targetTime}ms</p>
    <div className="combat-intent"><b>컷 {sample.frame + 1} · {intent?.intent ?? '적어 둔 것 없음'}</b>{intent?.next && <span>{intent.next}</span>}</div>
    {attack?.keyPoses && <details className="combat-poses"><summary>이 동작의 핵심 자세 · 컷 {attack.keyPoses.frames.join(', ')}</summary><img src={attack.keyPoses.image} alt="핵심 자세 원본" /></details>}
  </div>
}
