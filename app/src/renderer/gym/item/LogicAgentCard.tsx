import { useEffect, useState } from 'react'
import type { LogicAgentReport } from '../../../shared/gymAgent'
import { runBadge, runLogSummary } from '../../../shared/gymStatus'
import type { RunOutcome } from '../../../shared/types'
import { errorText } from '../../input'
import { Button, Card } from '../../ui'

const REPORT_LABELS: Partial<Record<RunOutcome, string>> = { error: '실행 오류', no_judge: '판정 없음', not_triggered: '조건을 타지 못함' }

/**
 * 에이전트에게 고쳐 달라고 하기: a logic experiment on this scene (it was made in 실험's 새 실험 before, 2026-11-15). The
 * agent runs as 자동 이어서 실행 says; its result is decided in 할 일 after a real Godot check here.
 */
export function LogicAgentCard({ gameId, item, gymRevision, canOpen, onOpen }: { gameId: string; item: string
  /** Counts this game's gym changes (LogicGym listens once for the page): a new value reads the report again. */
  gymRevision: number
  canOpen: (name: string) => boolean; onOpen: (name: string, runId: string) => void
}) {
  const [report, setReport] = useState<LogicAgentReport | null>(null)
  const [want, setWant] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true, serial = 0
    const load = (): void => {
      const revision = ++serial
      void window.wb.gymLogicAgentReport?.(gameId, item).then(
        (next) => { if (active && serial === revision) setReport(next) },
        () => { if (active && serial === revision) setReport(null) }
      )
    }
    load()
    return () => { active = false }
  }, [gameId, item, gymRevision])
  const save = async (): Promise<void> => {
    if (busy || !want.trim()) return
    setBusy(true)
    setNotice('')
    try {
      const result = await window.wb.gymSaveConditionRequest(gameId, item, want)
      if (result.ok) setWant('')
      setNotice(result.ok ? '조건 요청을 저장했습니다.' : result.message)
    } catch (error) { setNotice(errorText(error)) }
    finally { setBusy(false) }
  }
  const runs = report?.runs ?? []
  const exceptions = runs.filter((row) => row.verdict !== 'pass')
  return <Card aria-label="에이전트 보고">
    <div className="gym-card-head">
      <h2 className="h-card">에이전트 보고</h2>
      {runs.length > 0 && <span className="caption">대신 싸워 보기 {runs.length}건 중 {exceptions.length}건 확인 필요</span>}
    </div>
    {runs.length === 0 && <p className="gym-muted">이 장면의 실행 기록 없음</p>}
    {exceptions.map((row) => <div key={row.runId} className="gym-block">
      <div className="gym-line">
        <strong>{REPORT_LABELS[row.verdict] ?? runBadge(row.verdict).text}</strong>
        <span>{[
          row.error?.line,
          ...Object.entries(row.reason?.values ?? {}).map(([name, value]) => `${name} = ${value}`),
          row.input,
          row.judgeFrame === null ? null : `게임 프레임 ${row.judgeFrame}`,
          runLogSummary(row.logCounts)
        ].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="gym-actions">
        {row.capture?.frames.map(({ frame, path }) => <Button key={frame} onClick={() => void window.wb.revealInFinder(gameId, path)}>프레임 {frame} 캡처 ›</Button>)}
        {row.input && canOpen(row.input) && <Button onClick={() => { if (row.input) onOpen(row.input, row.runId) }}>이 기록 열기 ›</Button>}
      </div>
      {row.capture?.missing.map(({ frame, reason }) => <p key={frame} className="caption">프레임 {frame} · {reason}</p>)}
    </div>)}
    <form className="gym-logic-request" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <input className="input" aria-label="말로 조건 쓰기" value={want} maxLength={2000}
        placeholder="점프를 누르고 4프레임 안에 위로 움직여야 함" onChange={(event) => setWant(event.target.value)} />
      <Button type="submit" disabled={busy || !want.trim()}>말로 조건 쓰기</Button>
      {notice && <span role="status" className="caption">{notice}</span>}
    </form>
  </Card>
}
