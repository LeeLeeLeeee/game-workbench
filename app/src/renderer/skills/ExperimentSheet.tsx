import { useCallback, useEffect, useState } from 'react'
import { runBadge } from '../../shared/status'
import type { CharacterRow, ExperimentView, PlayAssetList, RunOutcome } from '../../shared/types'
import { errorText } from '../input'
import { Playhead } from '../gym/StageView'
import { Button, Icon, Spinner } from '../ui'
import { FeedbackBox, StagingReview, type ExperimentFocus } from './AttemptStage'
import { currentAttempt, RefinePanel } from './RefinePanel'
import { SkillSheet } from './SkillSheet'
import './skills.css'

/** Skills, effects and registered assets for a sheet opened outside 스킬·이펙트 (할 일), kept fresh from file changes. */
/** A check run's time as `11월 22일 16:47` (the record keeps ISO), and its outcome as the badge words. */
function when(at: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const OUTCOMES: readonly string[] = ['pass', 'fail', 'not_triggered', 'no_judge', 'error']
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
 * 스킬·이펙트); a logic experiment, or one without a target skill, with the same RefinePanel beside the attempt's replay
 * or what the agent reported. 할 일 decides with it (`decision`); 스킬·이펙트 opens it as a page for Workbench MCP's
 * open_attempt (`stage`) and for an experiment set up in 스킬·피격 실험 or 자유 실험.
 */
export function ExperimentSheet({ gameId, experimentId, attemptId, layout = 'decision', stage = null, onDecided, onLogic, onOpenSkill, onOpenSettings, onClose, onCombat }: {
  gameId: string; experimentId: string
  /** null: the latest attempt. */
  attemptId: string | null
  layout?: 'page' | 'decision'
  /** The replay Workbench MCP asked for. */
  stage?: ExperimentFocus | null
  onDecided?: () => void
  onLogic: (scene: string) => void; onOpenSkill: (id: string) => void; onOpenSettings: () => void
  onClose?: () => void
  onCombat?: (id: string) => void
}) {
  const [view, setView] = useState<ExperimentView | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // Only the latest read lands: an older one finishing late does not put back what a file change replaced.
  const [reads] = useState({ latest: 0 })
  const data = usePlayData(gameId)
  const load = useCallback(() => {
    const n = ++reads.latest
    window.wb.getExperiment(gameId, experimentId).then((next) => { if (n === reads.latest) { setView(next); setProblem(null) } },
      (e: unknown) => { if (n === reads.latest) setProblem(errorText(e)) })
  }, [gameId, experimentId, reads])
  useEffect(() => {
    load()
    return window.wb.onChanged((event) => { if (event.gameId === gameId && (event.scope === 'gym' || event.scope === 'effects')) load() })
  }, [gameId, load])

  if (problem) return <p role="alert" className="sk-problem">{problem}</p>
  if (!view || !data.plays) return <p className="sk-meta" role="status"><Spinner />결과를 불러오는 중…</p>
  const skill = view.experiment.kind === 'staging' && view.experiment.target.skill ? data.plays.skills.find((entry) => entry.id === view.experiment.target.skill) ?? null : null
  const attempt = attemptId ?? view.attempts.at(-1)?.record.id ?? ''
  if (skill) return <SkillSheet key={skill.id} gameId={gameId} entry={skill} plays={data.plays} characters={data.characters} layout={layout}
    focus={{ experiment: experimentId, attempt, stage }} onOpenSettings={onOpenSettings} onOpenSkill={() => onOpenSkill(skill.id)} onDecided={onDecided}
    onClose={onClose} onCombat={onCombat} />
  const other = <OtherExperiment gameId={gameId} view={view} attemptId={attempt} stage={stage} onChanged={load} onDecided={onDecided} onLogic={onLogic} decision={layout === 'decision'} />
  if (layout === 'decision') return other
  return <main className="sk-sheet" aria-label="실험 화면">
    <header className="sk-head"><div>
      {onClose && <Button variant="text" className="sk-back" icon={<Icon name="chevronLeft" />} onClick={onClose}>스킬·이펙트</Button>}
      <h1 className="sk-title">{view.experiment.name}</h1>
      <p className="sk-sub">{view.experiment.kind === 'logic' ? `로직 실험 · 장면 ${view.experiment.target.scene ?? ''}` : `연출 실험 · ${view.experiment.target.label}`}</p>
    </div></header>
    {other}
  </main>
}

function OtherExperiment({ gameId, view, attemptId, stage, onChanged, onDecided, onLogic, decision }: {
  gameId: string; view: ExperimentView; attemptId: string; stage: ExperimentFocus | null; onChanged: () => void; onDecided?: () => void; onLogic: (scene: string) => void
  decision: boolean
}) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [playhead] = useState(() => new Playhead())
  const { experiment } = view
  const attempt = currentAttempt(view, attemptId)
  const saveAsSkill = async (): Promise<void> => {
    if (!attempt) return
    const result = await window.wb.applyExperimentAttempt(gameId, experiment.id, attempt.record.id, 'new', name)
    setMessage(result.ok ? `새 스킬로 저장했습니다.${result.message ? ` ${result.message}` : ''}` : result.message)
  }
  return <div className="sk-body sk-decision">
    <section className="sk-stage sk-card" aria-label={experiment.kind === 'logic' ? '실제 Godot 검사' : '에이전트 결과'}>
      {experiment.kind === 'logic' ? <>
        <h2 className="sk-card-title">실제 검사 기록 · 장면 {experiment.target.scene}</h2>
        {attempt?.result ? <>
          <p className="sk-said">{attempt.result.summary}</p>
          {attempt.result.files.length > 0 && <p className="sk-meta">에이전트가 바꾼 파일: {attempt.result.files.map((file) => file.path).join(', ')}</p>}
          {attempt.runsAfter.length ? <ul className="sk-links">{attempt.runsAfter.map((run) => <li key={run.runId} className="sk-meta">{when(run.at)} · {verdict(run.outcome)} · 입력 {run.input ?? '없음'}</li>)}</ul>
            : <p className="sk-meta">에이전트가 결과를 낸 뒤 아직 Godot으로 검사하지 않았습니다. 에이전트가 고쳤다고 적은 것만으로는 확인된 것이 아닙니다. 아래 ‘로직 검사에서 열기’로 검사하세요.</p>}
        </> : <p className="sk-meta">에이전트 결과가 저장되면 로직 검사에서 실제로 실행해 확인합니다.</p>}
        {experiment.target.scene && <Button onClick={() => onLogic(experiment.target.scene ?? '')}>로직 검사에서 열기</Button>}
      </> : <>
        <h2 className="sk-card-title">{experiment.target.label || experiment.name}</h2>
        {attempt?.result ? <p className="sk-said">{attempt.result.summary}</p> : <p className="sk-meta">아직 결과가 없습니다.</p>}
        {attempt && <StagingReview key={`${attempt.record.id}:${attempt.result?.savedAt ?? 'waiting'}:${stage?.nonce ?? 0}`} gameId={gameId} view={view} attempt={attempt}
          playhead={playhead} onPlayAsset={() => undefined} focus={stage && stage.attemptId === attempt.record.id ? stage : null} />}
        {attempt && <FeedbackBox gameId={gameId} experiment={experiment.id} attempt={attempt} playhead={playhead} onSaved={onChanged} onMessage={setMessage} />}
        {attempt?.result?.changes.length ? <ul className="sk-links">{attempt.result.changes.map((change, index) => <li key={index} className="sk-meta">{change.frame !== null ? `프레임 ${change.frame} · ` : ''}{change.text}</li>)}</ul> : null}
        {attempt?.result?.bundle && <>
          <p className="sk-meta">{experiment.target.skill ? `대상 스킬 ${experiment.target.skill}이 없어` : '이 실험에는 대상 스킬이 없어'} 확정은 고른 기록만 남깁니다. 결과를 쓰려면 새 스킬로 저장하세요.</p>
          <div className="sk-row"><input className="input" aria-label="새 스킬 이름" placeholder="새 스킬 이름" value={name} onChange={(e) => setName(e.target.value)} />
            <Button onClick={() => void saveAsSkill()}>새 스킬로 저장</Button></div>
          {message && <p role="status" className="sk-meta">{message}</p>}
        </>}
      </>}
    </section>
    <aside className="sk-side" aria-label="다듬기">
      <RefinePanel gameId={gameId} view={view} attemptId={attemptId} plan={() => ({ experiment: experiment.id, from: attemptId || null })} apply={false} decision={decision}
        onChanged={onChanged} onDecided={onDecided} onLogic={onLogic} />
    </aside>
  </div>
}
