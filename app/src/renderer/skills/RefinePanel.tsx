import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { agentQueueNotice, autoRunNotice, type AgentTarget } from '../../shared/agents'
import { ATTEMPT_LABEL } from '../../shared/experiments'
import type { AttemptView, ExperimentView, NewExperiment } from '../../shared/types'
import { useUnsaved } from '../control/appControl'
import { errorText } from '../input'
import { Button, Spinner } from '../ui'
import { AgentHandoff, useStartRun } from '../ui/AgentHandoff'
import type { AgentId } from '../../shared/agents'
import { decisionKeyIgnored } from '../ui/decisionKeys'
import { useAgentRun } from '../ui/useAgentRun'
import { useQueued } from '../todo/TodoContext'
import { runEnded } from './experimentStatus'

type Saved = { ok: true; id: string; message?: string } | { ok: false; message: string }

/** Where the next request goes: an attempt of an existing experiment (built on `from`), or a new experiment. */
export type RequestPlan = { experiment: string; from: string | null } | { create: NewExperiment } | { blocked: string }

/** The attempt to decide: the one asked for (할 일), else the latest. */
export const currentAttempt = (view: ExperimentView | null, attempt: string | null = null): AttemptView | null =>
  view?.attempts.find((item) => item.record.id === attempt) ?? view?.attempts.at(-1) ?? null

const BUSY_STATES: ReadonlySet<AttemptView['state']> = new Set(['waiting', 'working'])

/**
 * 에이전트와 다듬기 (Skill.dc.html): my requests and the agent's results as one history, 이 값으로 확정 (adopt and,
 * for a skill, write it to the skill file in the same step), 더 고칠 점 + 다시 요청, 제안 버리기. 할 일 decides an
 * experiment with this same panel. A request starts the agent as 자동 이어서 실행 says, 대기 included.
 */
export function RefinePanel({ gameId, view, earlier = [], attemptId = null, plan, basis = null, reverts = [], apply = true, onChanged, onDecided, onLogic, onPast, past = null, decision = false, quiet = false, onPrimary, onReveal, onFailure, onRun, footHost, onRequest, confirmBlocked = false }: {
  gameId: string
  /** The experiment being refined; null before the first request. */
  view: ExperimentView | null
  /** Earlier experiments about the same skill, shown as history. */
  earlier?: readonly ExperimentView[]
  /** 지난 결과 비교: show a past result against the current values (read only). */
  onPast?: (experiment: string, attempt: string) => void
  past?: { experiment: string; attempt: string } | null
  attemptId?: string | null
  /** Asked when a request is sent. */
  plan: () => RequestPlan
  /** What the next request starts from, in words (다시 요청의 바탕). */
  basis?: string | null
  /** Values edited by hand since the proposal that 확정 would set to the proposal's (the agent changed them too). */
  reverts?: readonly string[]
  /** false: there is no skill to write (its target is gone), so 확정 records the choice only. */
  apply?: boolean
  onChanged: () => void
  /** A decision or a request was saved (할 일 moves on). */
  onDecided?: () => void
  onLogic?: (scene: string) => void
  /** 할 일: Enter confirms, R goes to 더 고칠 점, the run box is one line. */
  decision?: boolean
  /**
   * 스킬 한 장's 에이전트 tab (Skill-Godot.dc.html): the screen's one white button is in its 화면 머리, so 요청 and
   * 이 값으로 확정 are outlined, and the sentences that explain them are in the "?" help.
   */
  quiet?: boolean
  /**
   * 스킬 한 장 (U3 lead decision): while a proposal waits, 이 값으로 확정 is the 화면 머리's white button. The panel
   * hands it up (null when there is nothing to confirm) and shows no 확정 of its own.
   */
  onPrimary?: (state: { disabled: boolean; confirm: () => void } | null) => void
  /** 스킬 한 장 still has an edit to save: a later autosave would write the old values over the adopted proposal. */
  confirmBlocked?: boolean
  /** Shows this panel (its side-panel tab) before R moves the focus to 더 고칠 점. */
  onReveal?: () => void
  /** 확정 from the 화면 머리 failed: why, and what to do, for the side panel's notice (rule 4); '' when it is fine again. */
  onFailure?: (message: string) => void
  /**
   * 할 일's experiment screen (Todo-Experiment, V3): a request not run yet or one that failed has 실행 as the 화면 머리's
   * 주 버튼. The panel hands it up (null when there is none) and its run strip keeps only the agent to run with.
   */
  onRun?: (state: { disabled: boolean; start: () => void } | null) => void
  /** Where 더 고칠 점 and 다시 요청 go: the side panel's foot (Todo-Experiment); in the card without it. */
  footHost?: HTMLElement | null
  /**
   * An experiment page before its first request (V3 lead decision, audit-r2 68): 요청 is the 화면 머리's 주 버튼, off
   * until something is written; the foot keeps the field only. Handed up (null once asked).
   */
  onRequest?: (state: { disabled: boolean; send: () => void } | null) => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  // Set before the first await: a second click before the screen redraws is not a second decision.
  const inFlight = useRef(false)
  const attempt = currentAttempt(view, attemptId)
  const experiment = view?.experiment ?? null
  // 확정 writes the skill first and records the adoption after (V3 review P1): one that failed is still a proposal.
  const proposal = attempt?.state === 'review'
  const applies = apply && experiment?.kind === 'staging' && Boolean(attempt?.result?.bundle) && Boolean(experiment.target.skill)
  // No skill to write (none named, or it is gone): 확정 records the choice only, before a result as after (audit-r2 59/68).
  const recordsOnly = experiment?.kind === 'staging' && (!apply || !experiment.target.skill)
  // The app's own run of this attempt: 작업 중 before the agent's first gym.py call marks it.
  const target: AgentTarget = { kind: 'experiment', gameId, experiment: experiment?.id ?? '', attempt: attempt?.record.id ?? '' }
  const run = useAgentRun(target)
  const running = run?.state === 'running'
  // 대기 (AUTO_RUN_LIMIT): no plain 실행 here, which would start it past the limit; the wait can be cancelled instead.
  const inLine = useQueued(target)
  const queued = running ? null : inLine
  // A run the app started that ended without a result is not working any more (as 할 일's list says): 실행 again.
  const ended = runEnded(attempt, run)
  const working = attempt !== null && ((BUSY_STATES.has(attempt.state) && !ended) || running)
  const asked = view !== null && view.attempts.length > 0
  // 실행 in the 화면 머리 (V3): for a request not run yet (waiting) or one that failed, while no run is going or queued.
  const agentPick = useState<AgentId | null>(null)
  const startRun = useStartRun(target, agentPick)
  const runnable = onRun !== undefined && attempt !== null && !running && queued === null && (attempt.state === 'waiting' || attempt.state === 'failed' || ended)
  const startRef = useRef(startRun.start)
  startRef.current = startRun.start
  const failureRef = useRef(onFailure)
  failureRef.current = onFailure
  useEffect(() => {
    onRun?.(runnable ? { disabled: busy || startRun.agent === null, start: () => {
      setMessage('')
      failureRef.current?.('')
      // A 실행 from the 화면 머리 that is refused is told at the side panel's top (rule 4, V3 review P2).
      void startRef.current().then((why) => { if (why !== null) { if (failureRef.current) failureRef.current(why); else setMessage(why) } })
    } } : null)
  }, [onRun, runnable, busy, startRun.agent])
  useEffect(() => () => onRun?.(null), [onRun])
  useUnsaved(`refine:${experiment?.id ?? id}`, '에이전트에게 보낼 요청 작성 중', text.trim() !== '', { gameId, tab: decision ? 'todo' : 'skills' })

  /** The message it showed: null when it worked (or did not run). */
  /** `quiet`: a failure is the caller's to show (the side panel's notice), not this panel's message too. */
  const act = async (call: () => Promise<Saved>, done: (result: Extract<Saved, { ok: true }>) => string, quiet = false): Promise<{ ok: boolean; message: string | null }> => {
    if (inFlight.current) return { ok: false, message: null }
    inFlight.current = true
    setBusy(true)
    try {
      const result = await call()
      setMessage(result.ok ? done(result) : quiet ? '' : result.message)
      if (!result.ok) return { ok: false, message: result.message }
      setText('')
      onChanged()
      onDecided?.()
      return { ok: true, message: null }
    } catch (e) {
      setMessage(quiet ? '' : errorText(e))
      return { ok: false, message: errorText(e) }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  const confirm = (): void => {
    if (!experiment || !attempt || !proposal || running || confirmBlocked || attempt.adoptBlock !== null) return
    const chosen = attempt.record.id
    // One call: the skill file first, then the adoption (V3 review P1), so a skill that did not change is not adopted.
    void act(() => window.wb.adoptExperimentAttempt(gameId, experiment.id, chosen, applies),
      (result) => [applies ? '확정했습니다. 스킬 파일에 반영했습니다.' : '확정했습니다. 고른 기록만 남겼습니다.', result.message].filter(Boolean).join(' '), onFailure !== undefined)
      .then(({ ok, message }) => {
        if (ok) onFailure?.('')
        else if (message) onFailure?.(message)
      })
  }
  const request = (): void => {
    const want = text.trim()
    // Enter in the field is the same button: not while the agent runs or waits in line.
    if (want === '' || working || queued !== null) return
    void act(async () => {
      const next = plan()
      if ('blocked' in next) return { ok: false, message: next.blocked }
      let experimentId = 'experiment' in next ? next.experiment : null
      if ('create' in next) {
        const made = await window.wb.createExperiment(gameId, next.create)
        if (!made.ok) return made
        experimentId = made.id
      }
      if (experimentId === null) return { ok: false, message: '요청을 저장하지 못했습니다. 화면을 닫았다 다시 열어 보세요.' }
      const saved = await window.wb.saveExperimentRequest(gameId, experimentId, { want, problem: '', keep: '' }, 'from' in next ? next.from : null)
      return saved.ok ? { ...saved, message: autoRunNotice(saved.autoRun) ?? '요청을 저장했습니다.' } : saved
    }, (result) => result.message ?? '요청을 저장했습니다.')
  }
  const discard = (): void => {
    if (!experiment || !attempt || !proposal || running) return
    void act(() => window.wb.setExperimentVerdict(gameId, experiment.id, attempt.record.id, { kind: 'reject', reason: text.trim() || '제안을 쓰지 않기로 했습니다.' }),
      () => '제안을 버렸습니다. 지금 값은 그대로입니다.')
      .then(({ ok }) => { if (ok) onFailure?.('') })
  }

  const requestRef = useRef(request)
  requestRef.current = request
  const firstAsk = onRequest !== undefined && !asked && experiment?.kind !== 'wiring'
  const requestOff = busy || working || queued !== null || text.trim() === ''
  useEffect(() => { onRequest?.(firstAsk ? { disabled: requestOff, send: () => requestRef.current() } : null) }, [onRequest, firstAsk, requestOff])
  useEffect(() => () => onRequest?.(null), [onRequest])

  // A new result replaces what the last request said (요청을 저장했습니다 …).
  const arrived = proposal ? attempt?.record.id ?? null : null
  useEffect(() => { if (arrived !== null) setMessage('') }, [arrived])

  const confirmRef = useRef(confirm)
  confirmRef.current = confirm
  const confirmOff = busy || running || confirmBlocked || (attempt?.adoptBlock ?? null) !== null
  useEffect(() => { onPrimary?.(proposal ? { disabled: confirmOff, confirm: () => confirmRef.current() } : null) }, [onPrimary, proposal, confirmOff])
  useEffect(() => () => onPrimary?.(null), [onPrimary])

  // 할 일 keys: Enter 확정, R 더 고칠 점. 스킬 한 장 (quiet) has them while a proposal waits.
  useEffect(() => {
    if (!decision && !(quiet && proposal)) return
    const onKey = (e: KeyboardEvent): void => {
      if (decisionKeyIgnored(e)) return
      if (e.key === 'Enter' && proposal && !running && attempt?.adoptBlock === null) { e.preventDefault(); confirm(); return }
      if (e.code !== 'KeyR') return
      e.preventDefault()
      // R as on 제작 확인 (V3 review P2): with a reason written it asks again, as the button does; otherwise the cursor goes there.
      if (text.trim() !== '') { request(); return }
      const more = (): void => { document.getElementById(`${id}-more`)?.focus() }
      if (onReveal) { onReveal(); window.setTimeout(more, 0) } else more()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // 더 고칠 점 and 다시 요청: in the card, or in the side panel's foot (footHost).
  const form: ReactNode = experiment?.kind === 'wiring' && !asked ? null : <>
    <label className="sk-label" htmlFor={`${id}-more`}>{asked ? '더 고칠 점이 있다면' : '에이전트에게 부탁할 것'}</label>
    {/* Before the first request on a page whose 화면 머리 has 요청 (V3 re-review P2), Enter in the field sends nothing. */}
    <input id={`${id}-more`} className="input" value={text} placeholder={asked ? '예: 흔들림은 원래대로' : '예: 맞는 순간이 가볍다. 묵직하게.'}
      onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!firstAsk) request() } }} />
    <div className="sk-row">
      {footHost && proposal && <Button variant="text" disabled={busy || running} onClick={discard}>제안 버리기</Button>}
      {!firstAsk && <Button variant={proposal || quiet ? 'ghost' : 'primary'} disabled={requestOff} onClick={request}
        keycapAfter={footHost && asked ? 'R' : undefined}>{asked ? `다시 요청${decision && !footHost ? ' (R)' : ''}` : '요청'}</Button>}
      {!footHost && proposal && <Button variant="text" disabled={busy || running} onClick={discard}>제안 버리기</Button>}
    </div>
    {basis && !footHost && <p className="sk-meta">{basis}</p>}
    {working && !quiet && <p className="sk-meta"><Spinner />에이전트가 작업 중입니다. 결과가 오면 비교하고 다시 요청할 수 있습니다.</p>}
    {message && <p role="status" className="sk-meta">{message}</p>}
    {!quiet && <p className="sk-meta">{(experiment?.kind === 'logic' || experiment?.kind === 'wiring') ? '확정은 이 결과를 골랐다고 기록만 합니다. 게임 코드는 에이전트가 이미 바꿔 둔 그대로이고, 확정해도 더 바뀌지 않습니다.'
      : recordsOnly ? '확정은 고른 기록만 남깁니다. 스킬 파일은 바뀌지 않습니다.' : '확정하면 스킬 파일에 바로 반영됩니다.'}</p>}
    {/* A logic result that cannot be confirmed yet: why, here (the 상태 줄 says what to do; V3 review P2). */}
    {footHost && experiment?.kind === 'logic' && attempt?.state === 'review' && attempt.adoptBlock && <p className="caption" role="note">{attempt.adoptBlock}</p>}
    {/* The side panel's foot (Todo-Experiment): what 확정 does and what a new request builds on, in one short line. */}
    {footHost && <p className="caption">{[(experiment?.kind === 'logic' || experiment?.kind === 'wiring') ? '확정은 이 결과를 골랐다는 기록만 남김 · 게임 코드는 이미 바뀌어 있음'
      : recordsOnly ? '확정은 고른 기록만 남김 · 스킬 파일은 그대로' : '확정하면 스킬 파일에 반영', proposal && attempt ? `다시 요청은 결과 ${attempt.record.n}을 바탕으로` : null].filter(Boolean).join(' · ')}</p>}
  </>
  const latest = (item: AttemptView): boolean => item.record.id === attempt?.record.id
  return <section className="sk-card sk-refine" aria-label="에이전트와 다듬기" data-proposal={proposal}>
    {quiet ? <div className="sk-card-head"><h2 className="sk-card-title">에이전트와 다듬기</h2>{!asked && <span className="sk-meta">아직 요청 없음</span>}</div>
      : <h2 className="sk-card-title">에이전트와 다듬기</h2>}
    {asked ? <ol className="sk-history" aria-label="요청과 결과">
      {view.attempts.map((item) => <li key={item.record.id} data-current={latest(item)}>
        <span className="sk-meta">내 요청 {item.record.n}</span>
        <span className="sk-said">{item.input?.request.want || item.record.summary || '—'}</span>
        <span className="sk-meta">{latest(item) && !proposal && !item.record.rejected && running && <Spinner />}결과 {item.record.n} · {latest(item) && proposal ? (footHost ? '도착' : '도착 · 비교해 보세요') : item.record.rejected ? `버림 · ${item.record.rejected.reason}` : latest(item) && running ? '에이전트 작업 중' : latest(item) && queued !== null ? '대기' : latest(item) && ended ? '멈춤' : ATTEMPT_LABEL[item.state]}</span>
        {item.result && <span className={latest(item) ? 'sk-result' : 'sk-said'}>{item.result.summary}</span>}
        {onPast !== undefined && item.result?.bundle != null && !(latest(item) && proposal) && <button type="button" className="sk-link" aria-pressed={past?.attempt === item.record.id && past.experiment === view.experiment.id}
          onClick={() => onPast(view.experiment.id, item.record.id)}>결과 {item.record.n}을 지금 값과 비교</button>}
        {item.record.feedback.length > 0 && <ul className="sk-links" aria-label={`결과 ${item.record.n} 피드백`}>{item.record.feedback.map((note) => <li key={note.id} className="sk-meta">
          피드백{note.source === 'agent' ? ' · AI' : ''}{note.frame !== null ? ` · 프레임 ${note.frame}` : ''} · {note.text}</li>)}</ul>}
      </li>)}
    </ol> : !quiet && <p className="sk-meta">아직 요청이 없습니다. 바꾸고 싶은 점을 적으면 에이전트가 값을 고쳐 제안합니다.</p>}
    {earlier.length > 0 && <details className="sk-earlier"><summary className="sk-meta">이전 실험 {earlier.length}개의 요청과 결과</summary>
      {earlier.map((other) => <ol key={other.experiment.id} className="sk-history" aria-label={`${other.experiment.name} 요청과 결과`}>
        {other.attempts.map((item) => <li key={item.record.id}>
          <span className="sk-meta">{other.experiment.name} · 내 요청 {item.record.n} · {item.record.rejected ? '버림' : ATTEMPT_LABEL[item.state]}</span>
          <span className="sk-said">{item.input?.request.want || item.record.summary || '—'}</span>
          {item.result && <span className="sk-said">{item.result.summary}</span>}
          {onPast !== undefined && item.result?.bundle != null && <button type="button" className="sk-link" aria-pressed={past?.attempt === item.record.id && past.experiment === other.experiment.id}
            onClick={() => onPast(other.experiment.id, item.record.id)}>결과 {item.record.n}을 지금 값과 비교</button>}
        </li>)}
      </ol>)}
    </details>}
    {attempt?.resultProblem && <p role="alert" className="sk-problem">{attempt.resultProblem}</p>}
    {attempt?.changedFiles.length && !footHost ? <p role="alert" className="sk-problem">이 결과를 만든 뒤 캐릭터 그림이 바뀌었습니다: {attempt.changedFiles.join(', ')}. 지금 그림으로 다시 요청하세요.</p> : null}
    {queued !== null ? <div className="sk-queue" role="status">
      <p className="sk-said">{agentQueueNotice(queued)}</p>
      <Button disabled={busy} onClick={() => void window.wb.agentRunStop(target).then((result) => { if (!result.ok) setMessage(`대기를 취소하지 못했습니다: ${result.message}`) },
        (e: unknown) => setMessage(errorText(e)))}>대기 취소</Button>
    </div> : experiment && attempt && (working || ended || attempt.state === 'failed') && <AgentHandoff compact progressed={false} commands={attempt.commands}
      target={target} returnTo="결과가 저장되면 이 화면이 새로 고쳐집니다." selection={onRun ? agentPick : undefined} startInHead={runnable} />}
    {proposal && <div className="sk-confirm">
      {reverts.length > 0 && !onPrimary && <div role="alert" className="sk-problem">
        <p>제안이 온 뒤 직접 고친 값 중 에이전트도 바꾼 {reverts.length}곳은 확정하면 제안 값이 됩니다.</p>
        <ul className="sk-links">{reverts.map((line) => <li key={line} className="sk-meta">{line}</li>)}</ul>
      </div>}
      {!onPrimary && <Button variant={quiet ? 'ghost' : 'primary'} disabled={confirmOff} onClick={confirm}>이 값으로 확정{decision ? ' (Enter)' : ''}</Button>}
      {/* With the foot (Todo-Experiment-Logic) the 상태 줄 says why and 로직 검사에서 열기 is the 화면 머리's. */}
      {attempt.adoptBlock && !footHost && <span className="sk-meta" role="note">{attempt.adoptBlock}</span>}
      {attempt.adoptBlock && !footHost && experiment?.kind === 'logic' && experiment.target.scene && onLogic &&
        <Button variant="text" onClick={() => onLogic(experiment.target.scene ?? '')}>로직 검사에서 열기</Button>}
    </div>}
    {footHost ? createPortal(<section className="review-redo sk-refine-foot" aria-label="다시 요청">{form}</section>, footHost) : form}
  </section>
}
