import { useCallback, useEffect, useState } from 'react'
import type { ArenaScene } from '../../shared/arena'
import type { AgentId } from '../../shared/agents'
import type { CombatScene } from '../../shared/combat'
import { canonical, skillDefinition, type PlayBundle } from '../../shared/playAssets'
import type { SkillLookCapture, SkillLookDelivery, SkillLookReport } from '../../shared/skillAgentTools'
import type { CharacterView } from '../../shared/types'
import { ArenaReplay } from '../gym/ArenaReplay'
import { Playhead } from '../gym/playback'
import type { NamedStatuses } from '../gym/useSkillStatus'
import { errorText } from '../input'
import { Button, FloatingPanel, Spinner } from '../ui'
import { DELIVERY_WORDS } from './skillRange'
import './skillAgentTools.css'

interface LookScene {
  named: NamedStatuses
  bundle: PlayBundle
  scene: CombatScene
  attacker: CharacterView | null
  target: CharacterView | null
  map: CharacterView | null
  prop: CharacterView | null
  effectSheets: ReadonlyMap<string, string>
  author?: AgentId
}

const asFrame = (frame: number): string => `${frame + 1}번`
const way = (delivery: SkillLookDelivery): string => delivery === 'unknown' ? '구별 못 함' : DELIVERY_WORDS[delivery].name
const stamp = new Intl.DateTimeFormat('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })

function LookComparison({ report }: { report: SkillLookReport }) {
  const { comparison, read, expected } = report
  const shot = read.shot === null ? null : report.captures[read.shot - 1]
  const timing = shot?.frame != null ? asFrame(shot.frame) : shot ? `${shot.timeMs}ms` : '구별 못 함'
  const diffs = [
    comparison.delivery === 'different' ? `공격 방식 (${way(read.delivery)} ↔ ${way(expected.delivery)})` : null,
    comparison.timing === 'different' ? `맞는 시간 (${timing} ↔ ${asFrame(expected.frame)})` : null
  ].filter(Boolean)
  const unclear = [
    comparison.delivery === 'unclear' ? '공격 방식' : null,
    comparison.timing === 'unclear' ? '맞는 시간' : null
  ].filter(Boolean)
  return <>
    {diffs.length > 0 && <p><b>다름</b> · {diffs.join(' · ')}</p>}
    {unclear.length > 0 && <p className="sk-meta">그림에서 읽기 어려움 · {unclear.join(' · ')}</p>}
    {diffs.length === 0 && unclear.length === 0 && <p>설명과 같음</p>}
  </>
}

export function LookCard({ gameId, ...source }: LookScene & { gameId: string }) {
  const [report, setReport] = useState<SkillLookReport | null>(null)
  const [capture, setCapture] = useState<(LookScene & { scene: CombatScene & { arena: ArenaScene } }) | null>(null)
  const [looking, setLooking] = useState(false)
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [playhead] = useState(() => new Playhead())
  const skill = source.bundle.skill

  useEffect(() => {
    let active = true
    if (window.wb.gymSkillLook) void window.wb.gymSkillLook(gameId, skill.id).then(
      (result) => { if (active) setReport(result) },
      (error: unknown) => { if (active) setMessage(errorText(error)) }
    )
    return () => { active = false }
  }, [gameId, skill.id])
  useEffect(() => {
    if (!capture) return
    const timer = window.setTimeout(() => {
      setCapture(null)
      setMessage('맵 재생 그림 읽기 실패 · 캐릭터와 이펙트 확인')
    }, 20_000)
    return () => window.clearTimeout(timer)
  }, [capture])

  const onFrames = useCallback(async (captures: SkillLookCapture[]): Promise<void> => {
    if (!capture) return
    setCapture(null)
    if (captures.length < 2) { setMessage('맵 재생 캡처 부족'); return }
    setLooking(true)
    try {
      const result = await window.wb.gymReadSkillLook(gameId, { skill: capture.bundle.skill, captures, author: capture.author })
      if (!result.ok) throw new Error(result.message)
      setReport(result.report)
    } catch (error) { setMessage(errorText(error)) }
    finally { setLooking(false) }
  }, [capture, gameId])

  const start = (): void => {
    if (!source.scene.arena) return
    setMessage('')
    setCapture({ ...source, scene: { ...source.scene, arena: source.scene.arena } })
  }
  const stale = report !== null && report.basis !== canonical(skillDefinition(skill))
  return <section className="sk-card" aria-label="그림으로 읽은 공격">
    <div className="sk-card-head"><h2 className="sk-card-title">그림으로 읽은 공격</h2>
      {report && <span className="sk-meta">{stamp.format(new Date(report.at))} · 캡처 {report.captures.length}장</span>}</div>
    {report ? <>
      <p><span className="sk-meta">읽은 말</span><br />{report.read.description}</p>
      <p><span className="sk-meta">스킬 설명</span><br />{report.expected.description || '설명 없음'}</p>
      <LookComparison report={report} />
      {stale && <p className="sk-meta">고친 뒤의 결과가 아님</p>}
    </> : <p className="sk-meta">읽기 전</p>}
    <div className="sk-row">
      {report && <Button variant="text" onClick={() => setOpen(true)}>캡처 보기 ›</Button>}
      <Button disabled={!!capture || looking || !source.attacker || !source.target || !source.scene.arena} onClick={start}>{report ? '다시 읽기' : '그림 읽기'}</Button>
    </div>
    {(capture || looking) && <p className="sk-meta" role="status"><Spinner />{capture ? '맵 재생 캡처 중' : '읽는 중'}</p>}
    {message && <p className="sk-meta" role="status">{message}</p>}
    {capture && <ArenaReplay gameId={gameId} named={capture.named} bundle={capture.bundle} scene={capture.scene} attacker={capture.attacker}
      target={capture.target} map={capture.map} prop={capture.prop} playhead={playhead} effectSheets={capture.effectSheets} inspect onLookFrames={onFrames} />}
    {open && report && <FloatingPanel id="skill-look-captures" title="그림 판독에 쓴 캡처" onClose={() => setOpen(false)} size={{ width: 720, height: 580 }}>
      <div className="sk-look-captures">{report.captures.map(({ image, timeMs, frame }, i) =>
        <figure key={timeMs}><img src={image} alt={`맵 전투 캡처 ${i + 1}`} />
          <figcaption>{i + 1}장 · {timeMs}ms{frame !== null && ` · ${asFrame(frame)}`}</figcaption></figure>)}</div>
    </FloatingPanel>}
  </section>
}
