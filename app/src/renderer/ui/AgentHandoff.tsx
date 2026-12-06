import { useEffect, useState } from 'react'
import { AGENT_LABELS, deniedText, makeDidNotAdvance, MAKE_NO_PROGRESS, plainText, startFailed, type AgentCommands, type AgentId, type AgentRunLog, type AgentRunView, type AgentTarget, type QueuePosition, queuePositionLabel } from '../../shared/agents'
import type { JobStep } from '../../shared/maker/job'
import { makerStepFailure } from '../../shared/makerRunOutcome'
import { errorText } from '../input'
import { TeamHandoff } from './TeamHandoff'
import { AgentPicker, Destination, useDestination } from './AgentDestination'
import { useAgentSettingsHub } from '../wb/AgentSettingsContext'
import { Badge } from './Badge'
import { Button } from './Button'
import { useHelp } from './help'
import { FloatingPanel } from './FloatingPanel'
import { Spinner } from './Spinner'
import { useAgentRun, useMinutesSince } from './useAgentRun'
import './agent-handoff.css'

export type AgentSelection = [AgentId | null, (id: AgentId) => void]
export type HandoffCommands = AgentCommands & { prompt?: string }

const clock = (iso: string): string => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

const readyText = { make: '제작 결과', animation: '동작 결과', experiment: '실험 결과' } as const

function resultOf(run: AgentRunView, progressed: boolean, stepFailure: string | null): { text: string; tier: 'done' | 'attention' } {
  if (stepFailure !== null) return { text: '단계 실패', tier: 'attention' }
  if (progressed) return { text: '끝남', tier: 'done' }
  const blocked = Boolean(run.blockedReason) || (run.denied.length > 0 && (run.state === 'succeeded' || run.reason === run.warning))
  return { text: blocked ? '막힘' : '진행 없음', tier: 'attention' }
}

function Ended({ run, progressed, stepFailure, startBlocked, onOpenSettings }: { run: AgentRunView; progressed: boolean; stepFailure: string | null; startBlocked: boolean; onOpenSettings?: () => void }) {
  const result = resultOf(run, progressed, stepFailure)
  const minutes = run.endedAt ? Math.max(0, Math.round((Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 60_000)) : 0
  const denial = run.denied.length > 0 ? deniedText(run.denied.length, progressed) : null
  const noProgress = makeDidNotAdvance(run)
  const reason = stepFailure ?? run.blockedReason ?? (result.text === '막힘' && denial ? denial
    : run.reason === run.warning || /^종료 코드 /.test(run.reason ?? '') ? '작업 중 오류가 났습니다.'
      : run.reason ?? (run.warning ? '작업 중 오류가 났습니다.' : startBlocked ? '제작 화면에서 실패 이유를 확인하세요.' : '실행을 눌러 다시 시작하세요.'))
  const report = run.report ?? (/^(끝|실패): /.test(run.activity) ? run.activity : null)
  return <div className="handoff-result">
    <span className="caption">지난 실행</span>
    <Badge text={result.text} tier={result.tier} />
    <div className="handoff-reason-row">
      <p className="handoff-reason">{stepFailure ?? (progressed ? `${readyText[run.target.kind]}가 준비됐습니다 · 확인하세요` : noProgress ? MAKE_NO_PROGRESS : `단계가 끝나지 않았습니다 · ${reason}`)}</p>
      {!progressed && onOpenSettings && startFailed(run) && <Button onClick={onOpenSettings}>설정 열기</Button>}
    </div>
    <details className="handoff-result-details">
      <summary>자세히</summary>
      <p className="caption">{AGENT_LABELS[run.agent]} · {run.endedAt ? `${clock(run.endedAt)} 끝 · ` : ''}{minutes < 1 ? '1분 미만' : `${minutes}분`}</p>
      {run.exitCode !== null && <p className="caption">종료 코드 {run.exitCode}</p>}
      {denial && <p className="handoff-activity">{denial}. {run.denied.join(' · ')}</p>}
      {run.warning && (progressed || reason !== run.warning) && <p className="handoff-activity">도구 오류 · {run.warning}</p>}
      {run.reason && !noProgress && run.reason !== run.warning && (progressed || reason !== run.reason) && <p className="handoff-activity">{run.reason}</p>}
      {report && <p className="handoff-activity handoff-report">{plainText(report)}</p>}
    </details>
  </div>
}

function Log({ log }: { log: AgentRunLog | null }) {
  if (log === null) return <p className="caption">작업 기록이 없습니다.</p>
  return <div className="handoff-log-box">
    <ol className="handoff-log" aria-label="작업 기록">
      {log.lines.map((line, i) => <li key={i}><time>{clock(line.at)}</time>{line.text}</li>)}
    </ol>
    <p className="caption">원본 출력: <span className="mono">{log.outputFile}</span></p>
  </div>
}

/**
 * 실행 as the review screen's 주 버튼 (2026-11-25): starts the agent chosen in the side panel's run strip (or the
 * default one). Returns why it did not start, or null.
 */
export function useStartRun(target: AgentTarget, selection: AgentSelection): { agent: AgentId | null; start: () => Promise<string | null> } {
  const view = useDestination()
  const agent = selection[0] ?? view?.settings.defaultAgent ?? null
  // The reason a start failed shows in the side panel's body: the "?" help over it closes (U2 review: 옆 패널 본문에
  // 새로 보여야 할 것이 생기면 도움말을 닫는다).
  const closeHelp = useHelp()?.close
  const start = async (): Promise<string | null> => {
    const why = await (async (): Promise<string | null> => {
      try {
        const result = await window.wb.agentRunStart(target, agent ?? 'claude')
        return result.ok ? null : result.message
      } catch (e) {
        return errorText(e)
      }
    })()
    if (why !== null) closeHelp?.()
    return why
  }
  return { agent, start }
}

/**
 * 실행 starts the default (or chosen) agent in the app and follows it here; 직접 실행하기 keeps the copyable
 * commands for running it yourself. Saving a request never starts an agent.
 */
export function AgentHandoff({ commands, target, returnTo = '결과가 저장되면 이 화면으로 돌아와 그림을 확인하세요.', compact = false, progressed = true, makerStep = null, onOpenSettings, selection, showDestination = true, startInHead = false, startBlocked = false, hidePromptCopy = false, queued }: {
  selection?: AgentSelection; showDestination?: boolean; hidePromptCopy?: boolean
  /** 실행 is the screen's 주 버튼 in its 화면 머리 (useStartRun): not repeated here. */
  startInHead?: boolean
  startBlocked?: boolean
  queued?: QueuePosition
  commands: HandoffCommands; target: AgentTarget; returnTo?: string
  /** 할 일: one line (지금 하는 일 · N분째 · 멈추기 · 작업 기록, or 실행), no heading box. */
  compact?: boolean
  /** The target moved on after the last run (a result to review): its refused commands were skipped, not blocking. */
  progressed?: boolean
  makerStep?: JobStep | null
  /** Opens 설정: shown beside the reason of a start that failed. */
  onOpenSettings?: () => void
}) {
  const run = useAgentRun(target)
  const running = run?.state === 'running'
  const stepFailure = makerStepFailure(run, makerStep)
  const minutes = useMinutesSince(running ? run.startedAt : null, running)
  const quietMinutes = useMinutesSince(running ? run.movedAt ?? null : null, running && Boolean(run.movedAt))
  const waitingForTool = running && (run.activity === '그림 AI에 요청하는 중' || run.activity === '다른 모델에게 그림 보이는 중')
  const waitMinutes = useMinutesSince(waitingForTool ? run.activityAt ?? null : null, waitingForTool)
  const view = useDestination()
  const settingsHub = useAgentSettingsHub()
  const localSelection = useState<AgentId | null>(null)
  const [override, setAgent] = selection ?? localSelection
  const agent = override ?? view?.settings.defaultAgent ?? null
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [showLog, setShowLog] = useState(false)
  const [log, setLog] = useState<AgentRunLog | null>(null)

  useEffect(() => {
    if (!showLog) return
    let alive = true
    window.wb.agentRunLog(target).then((next) => { if (alive) setLog(next) }, () => undefined)
    return () => { alive = false }
    // Re-read while the run writes new lines; distinct commands can share the same screen text.
  }, [showLog, run])

  const act = async (call: () => Promise<{ ok: true } | { ok: false; message: string }>): Promise<void> => {
    setBusy(true)
    setProblem('')
    try {
      const result = await call()
      if (!result.ok) setProblem(result.message)
    } catch (e) {
      setProblem(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const copy = async (value: string): Promise<void> => {
    try { await navigator.clipboard.writeText(value); setNotice('복사했습니다. 에이전트에 전달해 실행하세요.') }
    catch { setNotice(commands.prompt ? '클립보드에 복사하지 못했습니다. 상세 보기에서 직접 복사하세요.' : '클립보드에 복사하지 못했습니다.') }
  }

  const picker = <AgentPicker agent={agent} busy={busy} onSelect={setAgent} />
  const logButton = <Button pressed={showLog} onClick={() => setShowLog((v) => !v)}>작업 기록 보기</Button>

  const { prompt } = commands
  const availableCommands = (['codex', 'claude', 'agy'] as const).filter((id) => commands[id])
  const terminalCopies = <div className="handoff-actions">
    {availableCommands.map((id) => <Button key={id} onClick={() => void copy(commands[id])}>{id === 'claude' ? 'Claude' : AGENT_LABELS[id]} 명령 복사</Button>)}
  </div>

  return <section className={compact ? 'agent-handoff compact' : 'agent-handoff'} aria-label="에이전트 실행">
    {!compact && <div className="handoff-head"><h2 className="h-card">에이전트 실행</h2><span className="caption">{running ? <><Spinner />에이전트 작업 중</> : run ? `지난 실행 · ${resultOf(run, progressed, stepFailure).text}` : '요청 저장됨 · 아직 실행 안 함'}</span></div>}
    {running ? <div className="handoff-run" role="status" aria-label="에이전트 실행 상태">
      <p><Spinner /><strong>{AGENT_LABELS[run.agent]} 작업 중</strong><span className="caption">{run.stage ? ` · ${run.stage}` : ''} · {minutes < 1 ? '1분 미만' : `${minutes}분째`}{run.typicalMinutes ? ` · 보통 ${run.typicalMinutes}분` : ''}{run.stopping ? ' · 멈추는 중' : ''}</span></p>
      <p className="handoff-activity">{run.activity}{waitMinutes >= 1 ? ` · ${waitMinutes}분째` : ''}</p>
      <p className="caption handoff-last-output">{quietMinutes >= 5 ? `마지막 출력 ${quietMinutes}분 전` : ''}</p>
      <div className="handoff-actions">
        {logButton}
        <Button disabled={busy || run.stopping} onClick={() => void act(() => window.wb.agentRunStop(target))}>멈추기</Button>
      </div>
    </div> : queued !== undefined ? <div className="handoff-run">
      <p role="status">{queuePositionLabel(queued)} · 앞 작업이 끝나면 시작합니다.</p>
      <div className="handoff-actions">
        <Button disabled={busy} onClick={() => void act(() => window.wb.agentRunStop(target))}>대기 취소</Button>
      </div>
    </div> : <div className="handoff-run">
      {run && <Ended run={run} progressed={progressed} stepFailure={stepFailure} startBlocked={startBlocked} onOpenSettings={onOpenSettings} />}
      {showDestination && view && <Destination view={view} manual={agent} picker={picker} onChange={settingsHub.openAgentSettings} />}
      <div className="handoff-actions">
        {/* 실행 in the 화면 머리 is the screen's white button (U2 decision); here, beside the agent's choice, it is outlined
            so the screen keeps one white button (remeasure 29, U2-9). */}
        {!startInHead && !startBlocked && <Button disabled={busy || agent === null} onClick={() => void act(() => window.wb.agentRunStart(target, agent ?? 'claude'))}>실행</Button>}
        {!view && picker}
        {run && logButton}
      </div>
    </div>}
    {problem && <p role="alert" className="caption handoff-problem">{problem}</p>}
    {/* The log floats over the screen (2026-11-17); it closes with the screen that owns this handoff. */}
    {showLog && <FloatingPanel id="agent-log" title="에이전트 작업 기록" onClose={() => setShowLog(false)}
      size={{ width: 560, height: 420, y: Math.max(64, window.innerHeight - 444) }}><Log log={log} /></FloatingPanel>}
    <div className="handoff-options"><details className="handoff-manual">
      <summary>직접 실행하기</summary>
      {prompt
        ? !hidePromptCopy && <div className="handoff-actions"><span className="handoff-number">A</span><Button onClick={() => void copy(prompt)}>작업 지시 복사</Button></div>
        : <div className="handoff-actions"><span className="handoff-number">A</span>{terminalCopies}</div>}
      <details className="handoff-details">
        <summary>상세 보기</summary>
        <div className="handoff-grid">
          {prompt && <div><span className="handoff-number">B</span><strong>터미널에서 실행</strong>{terminalCopies}</div>}
          <div><span className="handoff-number">↳</span><strong>실행 후 돌아오기</strong><p className="caption">{returnTo}</p><p className="caption">저장·복사만으로 에이전트가 실행되지는 않습니다.</p></div>
        </div>
        {prompt && <div className="handoff-text"><pre>{prompt}</pre>{availableCommands.map((id) => (
          <div key={id}><p className="caption">{AGENT_LABELS[id]}</p><pre>{commands[id]}</pre></div>
        ))}</div>}
      </details>
      {notice && <p role="status" className="caption">{notice}</p>}
    </details>
    {commands.prompt && <TeamHandoff key={commands.prompt} prompt={commands.prompt} />}</div>
  </section>
}
