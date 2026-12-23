import { DEFAULT_COMBAT } from '../../shared/combat'
import type { SkillFile } from '../../shared/playAssets'
import { usePlayhead, type Playhead } from '../gym/playback'
import { gameFrames, ms, readyReason, timingOf } from './skillRange'

// S3 프레임 미터: 준비·판정·회복을 게임 프레임(60분의 1초)으로, 맞았을 때 피격자의 정지·경직, 실제 다음 공격 시각. 높이 고정.

export function FrameMeter({ skill, durations, hit, playhead, lead: wait = 0 }: { /** The warning before the motion, which the meter leaves out. */ lead?: number; skill: SkillFile; durations: readonly number[]; hit: boolean; playhead: Playhead }) {
  const t = Math.max(0, usePlayhead(playhead) - wait)
  const timing = timingOf(skill, durations)
  const combat = skill.combat ?? DEFAULT_COMBAT
  const stop = skill.staging.hitstop
  const attackerStop = hit && combat.hitstopTarget !== 'target' ? stop : 0
  const targetStop = hit && combat.hitstopTarget !== 'attacker' ? stop : 0
  const hitAt = ms(durations, 0, skill.hitFrame)
  const f = { prep: gameFrames(timing.prep), active: gameFrames(timing.active), rec: gameFrames(timing.recovery), aStop: gameFrames(attackerStop),
    tStop: gameFrames(targetStop), stun: gameFrames(combat.stunMs), hit: gameFrames(hitAt) }
  const total = Math.max(f.prep + f.active + f.aStop + f.rec, hit ? f.hit + f.tStop + f.stun : 0, 1)
  const w = (n: number): string => `${(n / total) * 100}%`
  const ready = hit ? timing.readyHit : timing.readyMiss
  const free = hitAt + targetStop + combat.stunMs
  const lead = gameFrames(ready - free)
  const advantage = !hit ? '빗나감 · 유불리 셀 수 없음'
    : lead > 0 ? `공격자 불리 ${lead}프레임` : lead < 0 ? `공격자 유리 ${-lead}프레임` : '유불리 0프레임 · 같이 움직임'
  const cursor = `${Math.min(1, gameFrames(t) / total) * 100}%`
  return <section className="sk-meter" aria-label="프레임 미터">
    <div className="sk-meter-row"><span>프레임 미터</span><span className="sk-meta">60프레임 = 1초</span></div>
    <div className="sk-meter-row"><span>공격자</span>
      <div className="sk-meter-bar">
        <span className="sk-meter-seg pre" style={{ width: w(f.prep) }}>준비 {f.prep}</span>
        <span className="sk-meter-seg act" style={{ width: w(f.active + f.aStop) }}>판정 {f.active}{f.aStop ? ` + 정지 ${f.aStop}` : ''}</span>
        <span className="sk-meter-seg rec" style={{ width: w(f.rec) }}>회복 {f.rec}</span>
        <i className="sk-meter-cursor" style={{ left: cursor }} />
      </div></div>
    <div className="sk-meter-row"><span>피격자</span>
      <div className="sk-meter-bar">
        {hit ? <>
          <span className="sk-meter-seg none" style={{ width: w(f.hit) }} />
          {f.tStop > 0 && <span className="sk-meter-seg stop" style={{ width: w(f.tStop) }}>정지 {f.tStop}</span>}
          <span className="sk-meter-seg stun" style={{ width: w(f.stun) }}>경직 {f.stun}</span>
        </> : <span className="sk-meter-seg none" style={{ width: '100%' }}>맞지 않음</span>}
        <i className="sk-meter-cursor" style={{ left: cursor }} />
      </div></div>
    <p className="sk-meter-sum">{advantage} · 다음 공격까지 <b>{(ready / 1000).toFixed(2)}초</b> ({readyReason(skill, durations, hit)})</p>
  </section>
}
