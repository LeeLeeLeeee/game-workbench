import { useEffect, useState } from 'react'
import { AGENT_IDS, AGENT_LABELS, deniedText, startFailed, type AgentId, type AgentRunLog, type AgentRunView, type AgentTarget } from '../../shared/agents'
import { errorText } from '../input'
import { TeamHandoff } from './TeamHandoff'
import { Destination, useDestination } from './AgentDestination'
import { useAgentSettingsHub } from '../wb/AgentSettingsContext'
import { Badge } from './Badge'
import { Button } from './Button'
import { useHelp } from './help'
import { FloatingPanel } from './FloatingPanel'
import { Spinner } from './Spinner'
import { useAgentRun, useMinutesSince } from './useAgentRun'
import './agent-handoff.css'

export type AgentSelection = [AgentId | null, (id: AgentId) => void]
export interface HandoffCommands { codex: string; claude: string; prompt?: string }

const RESULT: Record<Exclude<AgentRunView['state'], 'running'>, { text: string; tier: 'done' | 'attention' | 'review' }> = {
  succeeded: { text: '성공', tier: 'done' },
  failed: { text: '실패', tier: 'attention' },
  stopped: { text: '멈춤', tier: 'review' }
}

const clock = (iso: string): string => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

/** Refused commands: a problem when they blocked the work, otherwise a note (the same words as 할 일). */
function Denied({ run, progressed }: { run: AgentRunView; progressed: boolean }) {
  if (run.denied.length === 0) return null
  return <p className={progressed ? 'caption' : 'caption handoff-problem'}>{deniedText(run.denied.length, progressed)}: {run.denied.slice(0, 3).join(' · ')}{run.denied.length > 3 ? ' …' : ''}</p>
}

/** A run that ended successfully but was refused what it needed did not do the work: 막힘, as 할 일 lists it. */
const resultOf = (run: AgentRunView, progressed: boolean): { text: string; tier: 'done' | 'attention' | 'review' } | null =>
  run.state === 'running' ? null : run.state === 'succeeded' && run.denied.length > 0 && !progressed ? { text: '막힘', tier: 'attention' } : RESULT[run.state]

function Ended({ run, progressed, onOpenSettings }: { run: AgentRunView; progressed: boolean; onOpenSettings?: () => void }) {
  const result = resultOf(run, progressed)
  if (result === null) return null
  const minutes = run.endedAt ? Math.max(0, Math.round((Date.parse(run.endedAt) - Date.parse(run.startedAt)) / 60_000)) : 0
  return <div className="handoff-result">
    <span className="caption">지난 실행</span>
    <Badge text={result.text} tier={result.tier} />
    <span className="caption">{AGENT_LABELS[run.agent]} · {run.endedAt ? `${clock(run.endedAt)} 끝` : ''} · {minutes < 1 ? '1분 미만' : `${minutes}분`}{run.exitCode !== null && run.exitCode !== 0 ? ` · 종료 코드 ${run.exitCode}` : ''}</span>
    {/* A failed start fails the same way again until 설정 (the agent's path) is fixed: 설정 열기 beside its reason. */}
    {run.reason && (onOpenSettings && startFailed(run)
      ? <div className="handoff-reason-row"><p className="handoff-reason">{run.reason}</p><Button onClick={onOpenSettings}>설정 열기</Button></div>
      : <p className="handoff-reason">{run.reason}</p>)}
    {run.state !== 'failed' && <p className="handoff-activity">{run.activity}</p>}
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
export function AgentHandoff({ commands, target, returnTo = '결과가 저장되면 이 화면으로 돌아와 그림을 확인하세요.', compact = false, progressed = true, onOpenSettings, selection, showDestination = true, startInHead = false, hidePromptCopy = false }: {
  selection?: AgentSelection; showDestination?: boolean; hidePromptCopy?: boolean
  /** 실행 is the screen's 주 버튼 in its 화면 머리 (useStartRun): not repeated here. */
  startInHead?: boolean
  commands: HandoffCommands; target: AgentTarget; returnTo?: string
  /** 할 일: one line (지금 하는 일 · N분째 · 멈추기 · 작업 기록, or 실행), no heading box. */
  compact?: boolean
  /** The target moved on after the last run (a result to review): its refused commands were skipped, not blocking. */
  progressed?: boolean
  /** Opens 설정: shown beside the reason of a start that failed. */
  onOpenSettings?: () => void
}) {
  const run = useAgentRun(target)
  const running = run?.state === 'running'
  const minutes = useMinutesSince(running ? run.startedAt : null, running)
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
    // Re-read while the run writes new lines; the run id and activity change with each one.
  }, [showLog, run?.id, run?.activity, run?.state])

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

  const logButton = <Button pressed={showLog} onClick={() => setShowLog((v) => !v)}>작업 기록 보기</Button>

  const { prompt } = commands
  const terminalCopies = <div className="handoff-actions">
    {(['codex', 'claude'] as const).map((id) => <Button key={id} onClick={() => void copy(commands[id])}>{id === 'codex' ? 'Codex' : 'Claude'} 명령 복사</Button>)}
  </div>

  return <section className={compact ? 'agent-handoff compact' : 'agent-handoff'} aria-label="에이전트 실행">
    {!compact && <div className="handoff-head"><h2 className="h-card">에이전트 실행</h2><span className="caption">{running ? <><Spinner />에이전트 작업 중</> : run ? `지난 실행 · ${resultOf(run, progressed)?.text ?? ''}` : '요청 저장됨 · 아직 실행 안 함'}</span></div>}
    {running ? <div className="handoff-run" role="status" aria-label="에이전트 실행 상태">
      <p><Spinner /><strong>{AGENT_LABELS[run.agent]} 작업 중</strong><span className="caption"> · {minutes < 1 ? '1분 미만' : `${minutes}분째`}{run.stopping ? ' · 멈추는 중' : ''}</span></p>
      <p className="handoff-activity">{run.activity}</p>
      <Denied run={run} progressed />
      <div className="handoff-actions">
        {logButton}
        <Button disabled={busy || run.stopping} onClick={() => void act(() => window.wb.agentRunStop(target))}>멈추기</Button>
      </div>
    </div> : <div className="handoff-run">
      {run && <Ended run={run} progressed={progressed} onOpenSettings={onOpenSettings} />}
      {run && <Denied run={run} progressed={progressed} />}
      {showDestination && view && <Destination view={view} manual={agent} onChange={settingsHub.openAgentSettings} />}
      <div className="handoff-actions">
        {/* 실행 in the 화면 머리 is the screen's white button (U2 decision); here, beside the agent's choice, it is outlined
            so the screen keeps one white button (remeasure 29, U2-9). */}
        {!startInHead && <Button disabled={busy || agent === null} onClick={() => void act(() => window.wb.agentRunStart(target, agent ?? 'claude'))}>실행</Button>}
        <select className="input" aria-label="실행할 에이전트" value={agent ?? ''} disabled={busy || agent === null} onChange={(e) => setAgent(e.target.value as AgentId)}>
          {AGENT_IDS.map((id) => <option key={id} value={id}>{AGENT_LABELS[id]}</option>)}
        </select>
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
        {prompt && <div className="handoff-text"><pre>{prompt}</pre><p className="caption">Codex</p><pre>{commands.codex}</pre><p className="caption">Claude Code</p><pre>{commands.claude}</pre></div>}
      </details>
      {notice && <p role="status" className="caption">{notice}</p>}
    </details>
    {commands.prompt && <TeamHandoff key={commands.prompt} prompt={commands.prompt} />}</div>
  </section>
}
