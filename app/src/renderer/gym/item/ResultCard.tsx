// 결과 카드: the checked run's verdict, values and graph.
import { useState } from 'react'
import { runLogSummary } from '../../../shared/gymStatus'
import type { GymItemView } from '../../../shared/types'
import { Badge, Button, Card, Chip, RichText } from '../../ui'
import { ValueGraph } from '../ValueGraph'
import { FailureReport } from './FailureReport'

export function ResultCard({ gameId, view, selectRun, onCheck, refresh, resultNotice }: { gameId: string; view: GymItemView; selectRun: (runId: string | null) => void; onCheck: () => void; refresh: () => void; resultNotice: string | null }) {
  const { result, running, history } = view
  const [log, setLog] = useState<{ runId: string; lines: string[] } | null>(null)
  const checking = running && running.activity !== 'play' && running.activity !== 'replay' ? running : null
  const logOpen = log !== null && log.runId === result?.runId
  const logSummary = runLogSummary(result?.logCounts)

  const toggleLog = async (runId: string): Promise<void> => {
    if (logOpen) {
      setLog(null)
      return
    }
    setLog({ runId, lines: await window.wb.gymLog(gameId, view.name, runId) })
  }

  const emptyText = view.usesInput
    ? '시도를 저장하면 창 없이 2번 돌려 같은 결과가 나오는지 봅니다. 결과와 값 그래프가 여기에 나옵니다.'
    : '자동 확인 R을 누르면 결과와 값 그래프가 여기에 나옵니다.'

  return (
    <Card aria-label="결과" className="gym-result">
      <div className="gym-card-head">
        <h2 className="h-card">결과</h2>
        {checking && (
          <span className="badge-group">
            <Badge text="확인 중" tier="notyet" />
            <span className="caption">{checking.label}</span>
          </span>
        )}
        {!checking && result && (
          <span className="caption">
            <RichText value={result.source} />
          </span>
        )}
      </div>

      {!result && (resultNotice || view.hasJudge) && <p className="gym-muted">{resultNotice ?? emptyText}</p>}
      {result && (
        <div className="gym-block">
          <div className="gym-line">
            <Badge {...result.badge} />
            {result.extraBadges.map((b) => (
              <Badge key={b.text} {...b} />
            ))}
            {result.judgeLabel && <span className="gym-sentence">{result.judgeLabel}</span>}
          </div>
          {result.reason.length > 0 && (
            <p className="gym-reason">
              <RichText value={result.reason} />
            </p>
          )}
          {result.stoppedNote && <p className="gym-reason">{result.stoppedNote}</p>}
          {logSummary && <p className="caption">{logSummary}</p>}
          {result.hasLog && (
            <div>
              <Button aria-expanded={logOpen} onClick={() => void toggleLog(result.runId)}>
                로그 보기
              </Button>
            </div>
          )}
          {logOpen && log && <pre className="gym-log">{log.lines.join('\n')}</pre>}
        </div>
      )}
      {result?.failure && <FailureReport key={result.runId} gameId={gameId} failure={result.failure} expect={view.expect}
        refresh={refresh} onCheck={onCheck} captureDisabled={result.captureDisabled} checkDisabled={view.statusLine.runDisabledReason} />}
      {result?.graph && (
        <div className="gym-graph">
          <ValueGraph graph={result.graph} highlight={result.cited} label={`${view.name} ${result.runLabel}`} />
        </div>
      )}

      {(result || view.hasJudge) && <div aria-hidden="true" className="divider" />}

      <div className="gym-block gym-runs">
        <div className="gym-count">
          <span className="eyebrow">기록</span>
          <Chip count={history.length} />
        </div>
        {history.length === 0 && <p className="gym-muted">아직 없습니다.</p>}
        {history.length > 0 && (
          <div className="gym-history">
            {history.map((row) => {
              const cells = (
                <>
                  <span className="gym-history-time">{row.time}</span>
                  <span className="gym-history-kind">{row.kindLabel}</span>
                  <span className="caption gym-history-detail">
                    <RichText value={row.detail} />
                  </span>
                  {row.badge && <Badge {...row.badge} />}
                </>
              )
              if (row.runId === null) {
                return (
                  <div key={row.id} className="gym-history-row">
                    {cells}
                  </div>
                )
              }
              const runId = row.runId
              return (
                <button
                  key={row.id}
                  type="button"
                  className="gym-history-row"
                  aria-current={runId === result?.runId ? 'true' : undefined}
                  onClick={() => selectRun(runId)}
                >
                  {cells}
                </button>
              )
            })}
          </div>
        )}
        {history.some((row) => row.runId !== null) && <p className="caption">확인한 줄을 누르면 그 실행의 그래프를 봅니다.</p>}
      </div>
    </Card>
  )
}

// ───────────────────────── 항목 구성 ─────────────────────────

/** 항목 구성 in its floating panel: what the scene holds; it is fixed in the Godot editor. */
