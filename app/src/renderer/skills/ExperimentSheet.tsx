import type { CombatLabStart } from '../gym/CombatLab'
import { useEffect, useState, type ReactNode } from 'react'
import type { RequestMotion } from '../assets/AssetsTab'
import { runBadge } from '../../shared/gymStatus'
import type { CharacterRow, ExperimentView, PlayAssetList, RunOutcome } from '../../shared/types'
import { Playhead } from '../gym/playback'
import { errorText } from '../input'
import { Button, ReviewLayout, ScreenHeader, Spinner } from '../ui'
import { useAgentRun } from '../ui/useAgentRun'
import { useQueued } from '../todo/TodoContext'
import type { AgentTarget } from '../../shared/agents'
import { experimentStatus, runEnded } from './experimentStatus'
import { FeedbackBox, StagingReview, type ExperimentFocus, type StagingParts } from './AttemptStage'
import { currentAttempt, RefinePanel } from './RefinePanel'
import { SkillSheet } from './SkillSheet'
import { useWorkbenchQuery } from '../wb/useWorkbenchQuery'
import './skills.css'

/** Skills, effects and registered assets for a sheet opened outside 스킬·이펙트 (할 일), kept fresh from file changes. */
/** A check run's time as `11월 22일 16:47` (the record keeps ISO), and its outcome as the badge words. */
function when(at: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const OUTCOMES: readonly string[] = ['pass', 'pass_with_warnings', 'fail', 'not_triggered', 'no_judge', 'error']
const verdict = (outcome: string): string => (OUTCOMES.includes(outcome) ? runBadge(outcome as RunOutcome).text : outcome)

function usePlayData(gameId: string): { plays: PlayAssetList | null; characters: CharacterRow[] } {
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [characters, setCharacters] = useState<CharacterRow[]>([])
  useEffect(() => {
    let alive = true
    const loadPlays = (): void => { window.wb.listPlayAssets(gameId).then((next) => { if (alive) setPlays(next) }, () => { if (alive) setPlays({ effects: [], skills: [] }) }) }
    const loadList = (): void => { window.wb.listCharacters(gameId).then((next) => { if (alive) setCharacters(next.characters) }, () => undefined) }
    loadPlays()
    loadList()
    const off = window.wb.onChanged((event) => {
      if (event.gameId !== gameId) return
      if (event.scope === 'effects' || event.scope === 'settings') loadPlays()
      if (event.scope === 'assets' || event.scope === 'settings') loadList()
    })
    return () => { alive = false; off() }
  }, [gameId])
  return { plays, characters }
}

/**
 * One experiment: a skill's experiment is shown on that skill's own sheet (the same SkillSheet and RefinePanel as
 * 스킬·이펙트); a logic experiment, or one without a target skill, in the same frame (화면 머리, stage, side panel with
 * 다시 요청 at its foot) beside the attempt's replay or what the agent reported. 할 일 decides with it (`decision`);
 * 스킬·이펙트 opens it as a page for Workbench MCP's open_attempt (`stage`) and for an experiment set up in 스킬·피격
 * 실험 or 자유 실험.
 */
export function ExperimentSheet({ gameId, experimentId, attemptId, layout = 'decision', stage = null, justSavedMap = false, title, shell, onDecided, onLogic, onOpenSkill, onOpenSettings, onClose, onCombat, onRequestMotion }: {
  gameId: string; experimentId: string
  /** null: the latest attempt. */
  attemptId: string | null
  layout?: 'page' | 'decision'
  /** The replay Workbench MCP asked for. */
  stage?: ExperimentFocus | null
  justSavedMap?: boolean
  /** The 화면 머리's title (할 일 names its item); the experiment's name without it. */
  title?: string
  /** What holds the loading line or a read error (할 일: its frame with the item's head). */
  shell?: (body: ReactNode) => ReactNode
  onDecided?: () => void
  onRequestMotion?: RequestMotion
  onLogic: (scene: string) => void; onOpenSkill: (id: string) => void; onOpenSettings: () => void
  onClose?: () => void
  onCombat?: (id: string, start?: CombatLabStart) => void
}) {
  // Only the latest read lands: an older one finishing late does not put back what a file change replaced.
  const { data: view, error: problem, reload: load } = useWorkbenchQuery<ExperimentView>((wb) => wb.getExperiment(gameId, experimentId), [experimentId],
    { gameId, scopes: ['gym', 'effects'] })
  const data = usePlayData(gameId)
  const frame = shell ?? ((body: ReactNode): ReactNode => body)

  if (problem) return frame(<p role="alert" className="sk-problem">{problem}</p>)
  if (!view || !data.plays) return frame(<p className="sk-meta" role="status"><Spinner />결과 읽는 중…</p>)
  const skill = view.experiment.kind === 'staging' && view.experiment.target.skill ? data.plays.skills.find((entry) => entry.id === view.experiment.target.skill) ?? null : null
  const attempt = attemptId ?? view.attempts.at(-1)?.record.id ?? ''
  // The target skill's file cannot be read (V3 review P2): why and where, inside the frame (할 일 keeps its list and head).
  if (skill && !skill.skill) return frame(<>
    <p role="alert" className="sk-problem">대상 스킬 파일 읽기 실패 · {skill.problem}</p>
    <div><Button onClick={() => void window.wb.revealInFinder(gameId, `${skill.dir}/skill.json`)}>폴더 열기</Button></div>
  </>)
  if (skill) return <SkillSheet key={skill.id} gameId={gameId} entry={skill} plays={data.plays} characters={data.characters} layout={layout} title={title}
    focus={{ experiment: experimentId, attempt, stage, justSavedMap }} onOpenSettings={onOpenSettings} onOpenSkill={() => onOpenSkill(skill.id)} onDecided={onDecided}
    onClose={onClose} onCombat={onCombat} onRequestMotion={onRequestMotion} />
  return <OtherExperiment gameId={gameId} view={view} attemptId={attempt} stage={stage} title={title ?? view.experiment.name}
    back={layout === 'page' ? onClose ?? null : null} onChanged={load} onDecided={onDecided} onLogic={onLogic} decision={layout === 'decision'} />
}

type PrimaryState = { disabled: boolean; confirm: () => void; label: string }
type RunState = { disabled: boolean; start: () => void }

/**
 * A logic experiment (Todo-Experiment-Logic.dc.html) or a staging one with no skill to write (자유 실험's): the 상태 줄
 * says the attempt's state; the 주 버튼 is its next step (로직 검사에서 열기 before a Godot run, with 확정 off to its
 * left; then 확정; 실행 for a request not run). The stage shows the real check record or the agent's replay.
 */
function OtherExperiment({ gameId, view, attemptId, stage, title, back, onChanged, onDecided, onLogic, decision }: {
  gameId: string; view: ExperimentView; attemptId: string; stage: ExperimentFocus | null; title: string
  /** The page's back button (스킬·이펙트); none in 할 일. */
  back: (() => void) | null
  onChanged: () => void; onDecided?: () => void; onLogic: (scene: string) => void
  decision: boolean
}) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmState, setConfirmState] = useState<PrimaryState | null>(null)
  const [runState, setRunState] = useState<RunState | null>(null)
  const [footHost, setFootHost] = useState<HTMLElement | null>(null)
  const [requestState, setRequestState] = useState<{ disabled: boolean; send: () => void } | null>(null)
  const [playhead] = useState(() => new Playhead())
  const { experiment } = view
  const attempt = currentAttempt(view, attemptId)
  const target: AgentTarget = { kind: 'experiment', gameId, experiment: experiment.id, attempt: attempt?.record.id ?? '' }
  const run = useAgentRun(target)
  const running = run?.state === 'running'
  const inLine = useQueued(target)
  const queued = running ? null : inLine
  const logic = experiment.kind === 'logic'
  const wiring = experiment.kind === 'wiring'
  const staging = experiment.kind === 'staging'
  const [checking, setChecking] = useState(false)
  const check = attempt?.wiringCheck
  async function recheck(): Promise<void> {
    if (!attempt || checking) return
    setChecking(true)
    setNotice('')
    try {
      const result = await window.wb.gymWiringCheck(gameId, experiment.id, attempt.record.id)
      setNotice(result.passed ? '' : result.detail)
      onChanged()
    } catch (error) { setNotice(errorText(error)) }
    finally { setChecking(false) }
  }
  const changes = attempt?.result?.changes ?? []
  const working = attempt !== null && (running || (attempt.state === 'working' && !runEnded(attempt, run)) || queued !== null)
  const scene = experiment.target.scene
  const blocked = (attempt?.adoptBlock ?? null) !== null
  const saveAsSkill = async (): Promise<void> => {
    if (!attempt) return
    const result = await window.wb.applyExperimentAttempt(gameId, experiment.id, attempt.record.id, 'new', name)
    setMessage(result.ok ? `새 스킬로 저장함${result.message ? ` · ${result.message}` : ''}` : result.message)
  }

  const confirmButton = (primary: boolean) => <Button variant={primary ? 'primary' : 'ghost'} keycapAfter="Enter" disabled={!confirmState || confirmState.disabled || blocked || checking}
    title={blocked ? attempt?.adoptBlock ?? undefined : working ? '결과 기다리는 중' : undefined} onClick={() => confirmState?.confirm()}>{confirmState?.label ?? (logic || wiring ? '결과 선택 기록' : '스킬에 반영')}</Button>
  const logicButton = (primary: boolean) => scene ? <Button variant={primary ? 'primary' : 'ghost'} onClick={() => onLogic(scene)}>검사에서 열기</Button> : null
  const runButton = queued === null && runState ? <Button variant="primary" disabled={runState.disabled} onClick={runState.start}>실행</Button> : null
  // One white button: 실행 for a request not run, 확정 once it can be decided, else (logic) 로직 검사에서 열기.
  const canDecide = confirmState !== null && !blocked && !checking
  // Before the first request (V3 lead decision, audit-r2 68): 요청, off until something is written in the foot's field.
  const requestButton = requestState && <Button variant="primary" disabled={requestState.disabled} onClick={requestState.send}>요청</Button>
  const primary = requestButton ?? runButton ?? (canDecide ? confirmButton(true) : logic ? logicButton(true) : working ? confirmButton(true) : undefined)
  const actions = logic ? <>{(runButton || canDecide) && logicButton(false)}{!runButton && !canDecide && (confirmState || working) && confirmButton(false)}</> : undefined
  const n = attempt?.record.n
  const head = <ScreenHeader back={back ? { label: '스킬·이펙트', onClick: back } : undefined} title={title}
    meta={`${logic ? '로직 실험' : wiring ? '전투 잇기' : '연출 실험'}${n ? ` · 결과 ${n}` : ''}`}
    status={experimentStatus({ view, attempt, run, queued, changes: changes.length })} actions={actions} primary={primary} />

  const label = <span className="view-seg-label">{logic ? '실제 검사 기록' : wiring ? '전투 잇기 결과' : '에이전트 결과'}</span>
  const record = (label: string, value: ReactNode) => <div className="xp-record-row"><span className="xp-record-key">{label}</span><span>{value}</span></div>
  const logicStage = <div className="xp-record" role="region" aria-label="실제 Godot 검사">
    {record('장면', view.sceneDisplayName ?? scene ?? '—')}
    {record('에이전트가 한 일', attempt?.result?.summary ?? '아직 결과 없음')}
    {attempt?.result && record('에이전트가 바꾼 파일', attempt.result.files.length ? attempt.result.files.map((file) => file.path).join(', ') : '없음')}
    {record('Godot 검사', attempt?.runsAfter.length ? <ul className="sk-links">{attempt.runsAfter.map((item) => <li key={item.runId}>{when(item.at)} · {verdict(item.outcome)} · 입력 {item.input ?? '없음'}</li>)}</ul>
      : <b>아직 안 함</b>)}
  </div>

  const side = <div className="review-side sk-decision-side">
    {staging && changes.length > 0 && <section className="review-section sk-diff-list" aria-label="바뀐 곳">
      <div className="as-section-head"><h2 className="side-panel-title">바뀐 곳 {changes.length}</h2><span className="caption">에이전트가 적은 것</span></div>
      <ul>{changes.map((change, index) => <li key={index}>{change.frame !== null ? `프레임 ${change.frame} · ` : ''}{change.text}</li>)}</ul>
    </section>}
    {staging && attempt?.result?.bundle && <section className="review-section" aria-label="새 스킬로 저장">
      <div className="as-section-head"><h2 className="side-panel-title">새 스킬로 저장</h2><span className="caption">대상 스킬 없음</span></div>
      <div className="sk-row"><input className="input" aria-label="새 스킬 이름" placeholder="새 스킬 이름" value={name} onChange={(e) => setName(e.target.value)} />
        <Button onClick={() => void saveAsSkill()}>새 스킬로 저장</Button></div>
    </section>}
    {staging && attempt && <section className="review-section" aria-label="피드백"><FeedbackBox gameId={gameId} experiment={experiment.id} attempt={attempt} playhead={playhead} onSaved={onChanged} onMessage={setMessage} /></section>}
    {message && <p role="status" className="caption">{message}</p>}
    <RefinePanel gameId={gameId} view={view} attemptId={attemptId} plan={() => ({ experiment: experiment.id, from: attemptId || null })} apply={false} decision={decision}
      quiet onPrimary={setConfirmState} onFailure={setNotice} onRun={setRunState} footHost={footHost} onRequest={setRequestState} onChanged={onChanged} onDecided={onDecided} onLogic={onLogic} />
  </div>
  // A staging result that cannot be confirmed (its pictures changed): why, at the side panel's top (V3 review P2).
  const blockedWhy = !logic && attempt?.state === 'review' ? attempt.adoptBlock : null
  const notices = [blockedWhy, notice].filter((text): text is string => Boolean(text))
  const frame = (parts: StagingParts): ReactNode => <ReviewLayout rootLabel={decision ? undefined : '실험 화면'} label={decision ? '결정' : '실험 무대'} head={head}
    view={<>{label}{parts.view}</>} stage={parts.stage} read={parts.read} under={parts.under} side={side}
    foot={<div ref={setFootHost} className="sk-decision-foot" />} notice={notices.length ? <>{notices.map((text) => <p key={text}>{text}</p>)}</> : undefined} />
  if (logic) return frame({ view: null, stage: logicStage })
  if (wiring) return frame({ view: null, stage: <div className="xp-record" role="region" aria-label="전투 잇기 검사">
    {record('장면', attempt?.result?.scene ?? attempt?.input?.wiring?.scene ?? '—')}
    {record('에이전트가 한 일', attempt?.result?.summary ?? '아직 결과 없음')}
    {record('Godot 검사', checking ? '검사 중' : check ? `${check.passed ? '통과' : '실패'} · ${check.detail}` : '아직 안 함')}
    {attempt?.wiringFiles && record('바뀐 게임 파일', attempt.wiringFiles.length ? <ul className="sk-links">
      {attempt.wiringFiles.map(({ path, change }) => <li key={path}>{change === 'added' ? '새 파일' : change === 'deleted' ? '지움' : '바뀜'} · {path}</li>)}
    </ul> : '없음')}
    {attempt && <div className="sk-row">
      {attempt.result?.scene && <Button disabled={working || checking} onClick={() => void recheck()}>다시 검사</Button>}
      <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, attempt.dir)}>Finder에서 보기</Button>
    </div>}
  </div> })
  // 59, 60, 68 (V3 lead decision): the result's choices in the 보기 줄, the stage, its timeline and 바뀐 점 as tabs under it.
  if (!attempt) return frame({ view: null, stage: <p className="caption xp-empty">{experiment.target.label || experiment.name} · 아직 요청 없음</p> })
  // Not keyed by the result: StagingReview keys its stage only, so what is being written in the side panel stays.
  return <StagingReview gameId={gameId} view={view} attempt={attempt}
    playhead={playhead} onPlayAsset={() => undefined} focus={stage && stage.attemptId === attempt.record.id ? stage : null} layout={frame} />
}
