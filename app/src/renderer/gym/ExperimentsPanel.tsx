import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AttemptView, CharacterRow, CharacterView, ExperimentRow, ExperimentView, MotionView, PlayAssetList, StageTarget } from '../../shared/types'
import { useUnsaved } from '../control/appControl'
import { ATTEMPT_LABEL, EXPERIMENT_LABEL, KIND_LABEL, type ExperimentKind, type ExperimentRequest, type ExperimentState } from '../../shared/experiments'
import { AT_LABEL, ATTACH_LABEL, STAGING_SPECS, WHEN_LABEL, type PlayBundle } from '../../shared/playAssets'
import { errorText } from '../input'
import { Button, Icon } from '../ui'
import { AgentHandoff } from '../ui/AgentHandoff'
import { skillBundle, stagingToProfile } from './bundles'
import { defaultMotion } from './effects'
import type { ExperimentStart, PlayLocation } from './EffectsLab'
import { Playhead, StageView, usePlayhead, useHitSound, type StagePlay } from './StageView'
import { CombatReplay } from './CombatReplay'
import { DEFAULT_COMBAT } from '../../shared/combat'
import './experiments.css'

const EMPTY_REQUEST: ExperimentRequest = { want: '', problem: '', keep: '' }
const EXAMPLES: Record<ExperimentKind, ExperimentRequest> = {
  staging: { want: '예: 묵직한 내려찍기. 맞는 순간이 또렷하게 읽힘', problem: '예: 발동 순간이 약하고 먼지가 준비 구간에 먼저 나옴', keep: '예: 모션과 타이밍은 유지, 공용 이펙트 색은 그대로' },
  logic: { want: '예: 벽에 붙어 점프해도 파고들지 않기', problem: '예: 벽 옆에서 점프하면 2프레임 동안 벽 안에 들어감', keep: '예: 점프 높이와 코요테 타임은 유지' }
}
const STATE_FILTERS: ExperimentState[] = ['draft', 'waiting', 'working', 'review', 'failed', 'invalid', 'rejected', 'adopted']

const when = (iso: string): string => {
  if (!iso) return ''
  const date = new Date(iso)
  return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** An app-control request to show one attempt (Workbench MCP open/capture); a new nonce re-applies it. */
export type ExperimentFocus = StageTarget & { nonce: number }

export function ExperimentsPanel({ gameId, start, onStartUsed, onLogic, onPlayAsset, focus }: {
  gameId: string; start: ExperimentStart | null; onStartUsed: () => void; onLogic: (scene: string) => void; onPlayAsset: (location: PlayLocation) => void
  focus: ExperimentFocus | null
}) {
  const [rows, setRows] = useState<ExperimentRow[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [view, setView] = useState<ExperimentView | null>(null)
  const [creating, setCreating] = useState(start !== null)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<'all' | ExperimentKind>('all')
  const [state, setState] = useState<'all' | ExperimentState>('all')
  const [archived, setArchived] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  const loadRows = useCallback(async () => {
    try {
      const next = await window.wb.listExperiments(gameId)
      setRows(next)
      setError('')
      setSelected((current) => current ?? next.find((row) => !row.archived)?.id ?? null)
    } catch (reason) { setError(errorText(reason)) }
  }, [gameId])

  useEffect(() => { void loadRows() }, [loadRows])
  // Shown by app control: select that experiment and read it again (it may have just been written).
  const focusNonce = focus?.nonce
  const focusExperiment = focus?.experimentId
  useEffect(() => {
    if (focusNonce === undefined || !focusExperiment) return
    setSelected(focusExperiment)
    setCreating(false)
    setRevision((n) => n + 1)
  }, [focusNonce, focusExperiment])
  useEffect(() => window.wb.onChanged((event) => {
    if (event.gameId !== gameId || (event.scope !== 'gym' && event.scope !== 'effects' && event.scope !== 'assets')) return
    void loadRows()
    setRevision((n) => n + 1)
  }), [gameId, loadRows])

  useEffect(() => {
    if (!selected) { setView(null); return }
    let alive = true
    window.wb.getExperiment(gameId, selected).then((next) => { if (alive) setView(next) }, (reason: unknown) => { if (alive) setError(errorText(reason)) })
    return () => { alive = false }
  }, [gameId, selected, revision])

  const refresh = (): void => { void loadRows(); setRevision((n) => n + 1) }
  const search = query.trim().toLocaleLowerCase()
  const visible = (rows ?? []).filter((row) => row.archived === archived && (kind === 'all' || row.kind === kind) && (state === 'all' || row.state === state)
    && `${row.name} ${row.target}`.toLocaleLowerCase().includes(search))
  const attention = (rows ?? []).filter((row) => !row.archived && (row.state === 'review' || row.state === 'failed' || row.state === 'invalid')).length

  return <div className="xp-layout">
    <aside className="xp-list" aria-label="실험 목록">
      <div className="xp-list-head"><span className="eyebrow">실험</span><span className="caption">{(rows ?? []).filter((row) => !row.archived).length}{attention ? ` · 확인 필요 ${attention}` : ''}</span>
        <Button variant="primary" icon={<Icon name="plus" size={14} />} onClick={() => { setCreating(true) }}>새 실험</Button></div>
      <input className="input" type="search" aria-label="실험 검색" placeholder="이름·대상 검색" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="xp-filters">
        <select className="input" aria-label="실험 종류" value={kind} onChange={(event) => setKind(event.target.value === 'all' ? 'all' : event.target.value === 'logic' ? 'logic' : 'staging')}>
          <option value="all">모든 종류</option><option value="staging">연출</option><option value="logic">로직</option>
        </select>
        <select className="input" aria-label="실험 상태" value={state} onChange={(event) => setState(STATE_FILTERS.find((item) => item === event.target.value) ?? 'all')}>
          <option value="all">모든 상태</option>{STATE_FILTERS.map((item) => <option key={item} value={item}>{EXPERIMENT_LABEL[item]}</option>)}
        </select>
      </div>
      <label className="fx-check"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} />보관한 실험 보기</label>
      {error && <p className="caption fx-problem" role="alert">{error}</p>}
      <div className="xp-rows">
        {visible.map((row) => <button key={row.id} type="button" className="xp-row" aria-current={row.id === selected && !creating ? 'true' : undefined}
          onClick={() => { setSelected(row.id); setCreating(false) }}>
          <span className="xp-row-top"><b>{row.name}</b><span className={`xp-state st-${row.state}`}>{EXPERIMENT_LABEL[row.state]}</span></span>
          <span className="caption">{KIND_LABEL[row.kind]} · {row.target || '대상 없음'}</span>
          <span className="caption">시도 {row.attempts}{row.adopted ? ` · 채택 시도 ${row.adopted}` : ''} · {when(row.updatedAt)}</span>
          {row.problem && <span className="caption fx-problem">{row.problem}</span>}
        </button>)}
        {rows && visible.length === 0 && <p className="caption xp-empty">{rows.length === 0 ? '아직 실험이 없습니다. 새 실험을 만들거나 자유 실험에서 “이 조건으로 Gym 실험 만들기”를 누르세요.' : '조건에 맞는 실험이 없습니다.'}</p>}
      </div>
    </aside>
    <section className="xp-work" aria-label="실험 작업">
      {creating ? <NewExperiment gameId={gameId} start={start} onCancel={() => { setCreating(false); onStartUsed() }}
        onCreated={(id) => { setCreating(false); onStartUsed(); setSelected(id); refresh() }} />
        : view ? <Workspace key={view.experiment.id} gameId={gameId} view={view} onChanged={refresh} onLogic={onLogic} onPlayAsset={onPlayAsset}
          focus={focus && focus.experimentId === view.experiment.id ? focus : null}
          onDuplicated={(id) => { setSelected(id); refresh() }} />
          : <div className="xp-blank"><h2 className="h-section">실험을 고르거나 새로 만드세요</h2>
            <p className="caption">실험은 요청 → 에이전트 작업 → 재생·검토 → 피드백 → 다음 시도 → 채택을 파일(gym/experiments)로 쌓습니다.</p></div>}
    </section>
  </div>
}

// ───────────────────────── New experiment ─────────────────────────

function RequestFields({ kind, value, onChange }: { kind: ExperimentKind; value: ExperimentRequest; onChange: (next: ExperimentRequest) => void }) {
  const field = (key: keyof ExperimentRequest, title: string) => <label className="xp-field"><span className="fx-lbl">{title}</span>
    <textarea className="input" rows={2} aria-label={title} placeholder={EXAMPLES[kind][key]} value={value[key]} onChange={(event) => onChange({ ...value, [key]: event.target.value })} /></label>
  return <>{field('want', '원하는 결과')}{field('problem', '현재 문제')}{field('keep', '유지할 부분')}</>
}

function NewExperiment({ gameId, start, onCancel, onCreated }: { gameId: string; start: ExperimentStart | null; onCancel: () => void; onCreated: (id: string) => void }) {
  const [kind, setKind] = useState<ExperimentKind>(start?.kind ?? 'staging')
  const [name, setName] = useState(start?.name ?? '')
  const [request, setRequest] = useState<ExperimentRequest>(EMPTY_REQUEST)
  const [plays, setPlays] = useState<PlayAssetList | null>(null)
  const [skillId, setSkillId] = useState('')
  const [rows, setRows] = useState<CharacterRow[]>([])
  const [targetName, setTargetName] = useState('')
  const [targetView, setTargetView] = useState<CharacterView | null>(null)
  const [scenes, setScenes] = useState<string[] | null>(null)
  const [scene, setScene] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  useUnsaved('experiment:new', '새 실험 작성 중', name !== (start?.name ?? '') || Boolean(request.want || request.problem || request.keep),
    { gameId, tab: 'gym', gymMode: 'experiments', transient: true })

  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.listPlayAssets(gameId), window.wb.listCharacters(gameId), window.wb.listGymItems(gameId).catch(() => null)]).then(([list, chars, gym]) => {
      if (!alive) return
      setPlays(list)
      setRows(chars.characters)
      setSkillId(list.skills.find((entry) => entry.skill)?.id ?? '')
      setTargetName(chars.characters[1]?.name ?? chars.characters[0]?.name ?? '')
      setScenes(gym && gym.addonPresent ? gym.items.map((item) => item.name) : [])
      setScene(gym?.items[0]?.name ?? '')
    })
    return () => { alive = false }
  }, [gameId])
  useEffect(() => {
    if (!targetName) return
    let alive = true
    void window.wb.getCharacter(gameId, targetName).then((next) => { if (alive) setTargetView(next) })
    return () => { alive = false }
  }, [gameId, targetName])

  const skill = plays?.skills.find((entry) => entry.id === skillId)?.skill ?? null
  const create = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setProblem('')
    try {
      let staging = start?.staging ?? null
      if (kind === 'staging' && !staging) {
        if (!skill) { setProblem('대상 스킬을 고르세요. 스킬이 없으면 에셋에서 스킬을 만들거나 자유 실험에서 실험을 시작하세요.'); return }
        if (!targetView) { setProblem('피격자를 불러오는 중입니다.'); return }
        const effects = new Map((plays?.effects ?? []).flatMap((entry) => entry.effect ? [[entry.id, entry.effect] as const] : []))
        const motion = defaultMotion({ name: targetView.name, kind: 'character', motions: targetView.motions.map((m) => ({ name: m.name, frameCount: m.sheet.frameCount })) }, 'target')
        staging = { bundle: skillBundle(skill, effects), conditions: { target: { name: targetView.name, motion, facesLeft: false }, attackerFacesLeft: false, scene: 'hit', seed: 4172 } }
      }
      const created = await window.wb.createExperiment(gameId, {
        name, kind, scene: kind === 'logic' ? scene || null : null, importedFrom: start?.importedFrom ?? null,
        targetLabel: kind === 'logic' ? `장면 ${scene}` : start?.targetLabel ?? (skill ? `스킬 ${skill.name}` : ''), staging: kind === 'staging' ? staging : null
      })
      if (!created.ok) { setProblem(created.message); return }
      if (request.want.trim() || request.problem.trim()) {
        const saved = await window.wb.saveExperimentRequest(gameId, created.id, request, null)
        if (!saved.ok) setProblem(saved.message)
      }
      onCreated(created.id)
    } catch (reason) { setProblem(errorText(reason)) } finally { setBusy(false) }
  }

  return <div className="xp-new">
    <div className="xp-head"><div><div className="eyebrow">새 실험</div><h2 className="h-section">무엇을 개선할지 정하기</h2></div><Button onClick={onCancel}>그만두기</Button></div>
    <p className="caption">저장하면 요청과 시작 조건이 파일로 남습니다. 저장만으로 에이전트나 Godot 검사가 실행되지는 않습니다.</p>
    {start?.importedFrom && <p className="caption xp-note">자유 실험 기록 “{start.importedFrom.local}”에서 가져옵니다. 원래 기록은 이 앱에 그대로 남고, 같은 기록을 다시 가져오면 새 실험이 하나 더 생깁니다.</p>}
    <div className="xp-form">
      <label className="xp-field"><span className="fx-lbl">이름</span><input className="input" aria-label="실험 이름" maxLength={60} value={name} placeholder="예: 내려찍기 발동이 약함" onChange={(event) => setName(event.target.value)} /></label>
      <div className="xp-field"><span className="fx-lbl" id="xp-kind">종류</span>
        <div className="fx-seg" role="group" aria-labelledby="xp-kind">
          <Button variant="segment" pressed={kind === 'staging'} disabled={start !== null} onClick={() => setKind('staging')}>연출 실험</Button>
          <Button variant="segment" pressed={kind === 'logic'} disabled={start !== null} onClick={() => setKind('logic')}>로직 검사</Button>
        </div></div>
      {kind === 'staging' && (start ? <p className="caption">시작 조건: {start.targetLabel} · 피격자 {start.staging?.conditions.target.name} · {start.staging?.conditions.combat ? '위치와 공격 영역으로 명중 판정 · 거리·HP·벽·프롭 고정' : start.staging?.conditions.scene === 'miss' ? '빗나감' : '맞음'} · 시드 {start.staging?.conditions.seed}</p>
        : <>
          <label className="xp-field"><span className="fx-lbl">대상 스킬</span><select className="input" aria-label="대상 스킬" value={skillId} onChange={(event) => setSkillId(event.target.value)}>
            {(plays?.skills ?? []).filter((entry) => entry.skill).map((entry) => <option key={entry.id} value={entry.id}>{entry.skill?.name}</option>)}
            {plays && !plays.skills.some((entry) => entry.skill) && <option value="">스킬 없음</option>}
          </select></label>
          <label className="xp-field"><span className="fx-lbl">피격자</span><select className="input" aria-label="피격자" value={targetName} onChange={(event) => setTargetName(event.target.value)}>
            {rows.map((row) => <option key={row.name} value={row.name}>{row.displayName ?? row.name}</option>)}
          </select></label>
        </>)}
      {kind === 'logic' && <label className="xp-field"><span className="fx-lbl">Gym 장면</span>
        {scenes && scenes.length === 0 ? <span className="caption">연결된 Gym 장면이 없습니다. 로직 검사에서 애드온을 연결하고 장면을 만드세요(이름만 정하는 장면 만들기는 로직 검사의 “새 항목”).</span>
          : <select className="input" aria-label="Gym 장면" value={scene} onChange={(event) => setScene(event.target.value)}>{(scenes ?? []).map((item) => <option key={item} value={item}>{item}</option>)}</select>}
      </label>}
      <RequestFields kind={kind} value={request} onChange={setRequest} />
    </div>
    {problem && <p className="caption fx-problem" role="alert">{problem}</p>}
    <div className="xp-actions"><Button variant="primary" disabled={busy} onClick={() => void create()}>실험 만들기{request.want.trim() || request.problem.trim() ? ' · 요청 저장' : ''}</Button>
      <span className="caption">요청을 비워 두면 실험만 만들고 요청은 나중에 씁니다.</span></div>
  </div>
}

// ───────────────────────── Workspace ─────────────────────────

const latest = (view: ExperimentView): AttemptView | null => view.attempts[view.attempts.length - 1] ?? null

function nextStep(view: ExperimentView): { step: 0 | 1 | 2; text: string } {
  const last = latest(view)
  if (!last) return { step: 0, text: '요청을 작성하세요. 원하는 결과·현재 문제·유지할 부분을 짧게 적습니다.' }
  const adopted = view.attempts.find((item) => item.record.id === view.experiment.adopted)
  const tail = adopted ? ` (채택 기준: 시도 ${adopted.record.n})` : ''
  switch (last.state) {
    case 'waiting': return { step: 1, text: `시도 ${last.record.n} 요청을 에이전트에 전달하세요. 저장만으로는 실행되지 않습니다.${tail}` }
    case 'working': return { step: 1, text: `에이전트가 시도 ${last.record.n}을 작업 중입니다. 결과가 저장되면 여기서 재생합니다.${tail}` }
    case 'failed': return { step: 2, text: `시도 ${last.record.n}이 실패했습니다. 이유를 보고 수정 요청을 만드세요.${tail}` }
    case 'invalid': return { step: 2, text: `시도 ${last.record.n}의 결과를 쓸 수 없습니다. 이유를 확인하고 새 시도를 만드세요.${tail}` }
    case 'review': return { step: 2, text: `시도 ${last.record.n} 결과를 재생해 보고 피드백·수정 요청·채택 중에 고르세요.${tail}` }
    case 'rejected': return { step: 0, text: `시도 ${last.record.n}은 쓰지 않기로 했습니다. 피드백을 담아 수정 요청을 만드세요.${tail}` }
    default: return { step: 2, text: `시도 ${last.record.n}을 채택했습니다. 필요하면 스킬에 반영하거나 새 시도로 더 다듬습니다.` }
  }
}

function Workspace({ gameId, view, onChanged, onLogic, onPlayAsset, onDuplicated, focus }: {
  gameId: string; view: ExperimentView; onChanged: () => void; onLogic: (scene: string) => void; onPlayAsset: (location: PlayLocation) => void; onDuplicated: (id: string) => void
  focus: ExperimentFocus | null
}) {
  const { experiment } = view
  const [selected, setSelected] = useState<string | null>(focus?.attemptId ?? latest(view)?.record.id ?? null)
  const [composing, setComposing] = useState<{ from: string | null } | null>(view.attempts.length === 0 && !focus ? { from: null } : null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const focusNonce = focus?.nonce
  const focusAttempt = focus?.attemptId
  useEffect(() => {
    if (focusNonce === undefined || !focusAttempt) return
    setSelected(focusAttempt)
    setComposing(null)
  }, [focusNonce, focusAttempt])
  useUnsaved(`experiment-name:${experiment.id}`, '실험 이름 바꾸는 중', renaming !== null && renaming !== experiment.name,
    { gameId, tab: 'gym', gymMode: 'experiments', experimentId: experiment.id })
  const attempt = view.attempts.find((item) => item.record.id === selected) ?? latest(view)
  const step = nextStep(view)
  const act = async (run: () => Promise<{ ok: true; id: string; message?: string } | { ok: false; message: string }>, done: string): Promise<boolean> => {
    const result = await run()
    setMessage(result.ok ? result.message ?? done : result.message)
    if (result.ok) onChanged()
    return result.ok
  }

  return <div className="xp-workspace">
    <div className="xp-head">
      <div className="xp-title">
        <div className="eyebrow">{KIND_LABEL[experiment.kind]} 실험 · {experiment.target.label}{experiment.archived ? ' · 보관됨' : ''}</div>
        {renaming === null ? <h2 className="h-section">{experiment.name}</h2>
          : <input className="input" aria-label="새 실험 이름" autoFocus maxLength={60} value={renaming} onChange={(event) => setRenaming(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void act(() => window.wb.updateExperiment(gameId, experiment.id, { name: renaming }), '이름을 바꿨습니다.').then((ok) => { if (ok) setRenaming(null) }); if (event.key === 'Escape') setRenaming(null) }} />}
      </div>
      <div className="xp-head-actions">
        <Button variant="text" onClick={() => setRenaming(renaming === null ? experiment.name : null)}>{renaming === null ? '이름 변경' : '취소'}</Button>
        <Button variant="text" onClick={() => void window.wb.duplicateExperiment(gameId, experiment.id).then((result) => { if (result.ok) onDuplicated(result.id); else setMessage(result.message) })}>복제</Button>
        <Button variant="text" onClick={() => void act(() => window.wb.updateExperiment(gameId, experiment.id, { archived: !experiment.archived }), experiment.archived ? '보관을 해제했습니다.' : '보관했습니다. 목록의 “보관한 실험 보기”에서 찾을 수 있습니다.')}>{experiment.archived ? '보관 해제' : '보관'}</Button>
      </div>
    </div>
    <div className="xp-todo" role="status"><b>지금 할 일</b><span>{step.text}</span></div>
    <ol className="xp-steps" aria-label="진행 단계">{['요청 작성', '실행 전달', '결과 검토'].map((name, index) => <li key={name} aria-current={step.step === index ? 'step' : undefined}>{index + 1}. {name}</li>)}</ol>
    {message && <p className="caption xp-note" role="status">{message}</p>}

    <div className="xp-body">
      <div className="xp-main">
        {composing ? <Compose gameId={gameId} view={view} from={composing.from} onCancel={view.attempts.length ? () => setComposing(null) : null}
          onSaved={(id) => { setComposing(null); setSelected(id); onChanged() }} />
          : attempt ? <AttemptDetail key={attempt.record.id} gameId={gameId} view={view} attempt={attempt} onChanged={onChanged} onMessage={setMessage} onLogic={onLogic} onPlayAsset={onPlayAsset}
            focus={focus && focus.attemptId === attempt.record.id ? focus : null}
            onRevise={() => setComposing({ from: attempt.record.id })} act={act} />
            : null}
      </div>
      <aside className="xp-attempts" aria-label="시도 이력">
        <div className="xp-attempts-head"><span className="fx-lbl">시도 {view.attempts.length}</span>
          {!composing && view.attempts.length > 0 && <Button variant="text" onClick={() => setComposing({ from: null })}>처음 조건으로 새 요청</Button>}</div>
        <ol>{view.attempts.slice().reverse().map((item) => <li key={item.record.id}>
          <button type="button" className="xp-attempt" aria-current={!composing && attempt?.record.id === item.record.id ? 'true' : undefined} onClick={() => { setComposing(null); setSelected(item.record.id) }}>
            <span className="xp-row-top"><b>시도 {item.record.n}{item.record.from ? ` ← ${item.record.from.slice(1)}` : ''}</b><span className={`xp-state st-${item.state}`}>{ATTEMPT_LABEL[item.state]}</span></span>
            <span className="caption">{item.record.summary || '요청 요약 없음'}</span>
            <span className="caption">피드백 {item.record.feedback.length}{item.result ? ` · ${item.result.summary}` : ''}</span>
          </button></li>)}</ol>
      </aside>
    </div>
  </div>
}

function Compose({ gameId, view, from, onCancel, onSaved }: { gameId: string; view: ExperimentView; from: string | null; onCancel: (() => void) | null; onSaved: (attempt: string) => void }) {
  const base = from ? view.attempts.find((item) => item.record.id === from) ?? null : null
  const [initial] = useState<ExperimentRequest>(base?.input?.request ?? latest(view)?.input?.request ?? EMPTY_REQUEST)
  const [request, setRequest] = useState<ExperimentRequest>(initial)
  const [problem, setProblem] = useState('')
  useUnsaved('attempt:new', '새 시도 요청 작성 중', request.want !== initial.want || request.problem !== initial.problem || request.keep !== initial.keep,
    { gameId, tab: 'gym', gymMode: 'experiments', experimentId: view.experiment.id, transient: true })
  return <section className="xp-compose" aria-label="요청 작성">
    <h3 className="h-card">{base ? `시도 ${base.record.n}을 고치는 새 요청` : view.attempts.length ? '처음 조건으로 새 요청' : '첫 요청'}</h3>
    {base && <p className="caption">시도 {base.record.n}의 {base.result ? '결과 묶음' : '입력'}과 피드백 {base.record.feedback.length}개를 새 시도에 넘깁니다. 시도 {base.record.n}의 요청·결과·판정은 그대로 남습니다.</p>}
    {base && base.record.feedback.length > 0 && <ul className="xp-feedback">{base.record.feedback.map((item) => <li key={item.id}>{item.frame !== null && <span className="xp-at">애니 {item.frame}{item.phase ? ` · ${item.phase}` : ''}</span>}{item.text}</li>)}</ul>}
    <RequestFields kind={view.experiment.kind} value={request} onChange={setRequest} />
    {problem && <p className="caption fx-problem" role="alert">{problem}</p>}
    <div className="xp-actions">
      <Button variant="primary" onClick={() => void window.wb.saveExperimentRequest(gameId, view.experiment.id, request, from).then((result) => { if (result.ok) onSaved(result.id); else setProblem(result.message) })}>요청 저장</Button>
      {onCancel && <Button onClick={onCancel}>취소</Button>}
      <span className="caption">저장하면 실행 대기 상태가 됩니다. 실행은 아래 전달 명령으로 합니다.</span>
    </div>
  </section>
}

// ───────────────────────── One attempt ─────────────────────────

/** What differs between two bundles, in the words of the time line. */
function bundleDiff(before: PlayBundle, after: PlayBundle): string[] {
  const out: string[] = []
  for (const spec of STAGING_SPECS) {
    const a = before.skill.staging[spec.key]
    const b = after.skill.staging[spec.key]
    if (a !== b) out.push(`${spec.label} ${a}→${b}${spec.unit}`)
  }
  for (const key of ['damage', 'cooldownMs', 'activeStart', 'activeEnd'] as const) {
    const labels = { damage: '피해량', cooldownMs: '재사용 시간 (ms)', activeStart: '발동 시작 프레임', activeEnd: '발동 끝 프레임' }
    const offset = key === 'activeStart' || key === 'activeEnd' ? 1 : 0
    if (before.skill[key] !== after.skill[key]) out.push(`${labels[key]} ${before.skill[key] + offset}→${after.skill[key] + offset}`)
  }
  if (JSON.stringify(before.skill.hitbox) !== JSON.stringify(after.skill.hitbox)) out.push(`공격 영역 ${JSON.stringify(before.skill.hitbox)}→${JSON.stringify(after.skill.hitbox)}`)
  const combatLabels: Record<Exclude<keyof typeof DEFAULT_COMBAT, 'delivery'>, string> = {
    dashDistance: '돌진 거리 (px)', dashMs: '돌진 시간 (ms)', hitstopTarget: '정지 대상', stunMs: '피격 경직 (ms)',
    recoveryMs: '공격 회복 (ms)', knockMs: '밀림 시간 (ms)', knockEase: '감속', knockDirection: '밀림 방향',
    reaction: '피격 종류', flashColor: '번쩍임 색', flashStrength: '번쩍임 강도 (%)'
  }
  const valueLabels: Record<string, string> = { both: '양쪽', attacker: '공격자', target: '피격자', linear: '일정 속도', out: '점점 느리게', away: '공격에서 멀어짐', toward: '공격 쪽으로', light: '가벼운 피격', heavy: '강한 피격', down: '넘어짐' }
  for (const key of Object.keys(combatLabels) as (keyof typeof combatLabels)[]) {
    const a = (before.skill.combat ?? DEFAULT_COMBAT)[key], b = (after.skill.combat ?? DEFAULT_COMBAT)[key]
    if (a !== b) out.push(`${combatLabels[key]} ${valueLabels[a] ?? a}→${valueLabels[b] ?? b}`)
  }
  if (JSON.stringify(before.skill.combat?.delivery) !== JSON.stringify(after.skill.combat?.delivery)) out.push(`공격 전달 방식 ${JSON.stringify(before.skill.combat?.delivery ?? '기본')}→${JSON.stringify(after.skill.combat?.delivery ?? '기본')}`)
  if (before.skill.hitFrame !== after.skill.hitFrame) out.push(`맞는 프레임 ${before.skill.hitFrame + 1}→${after.skill.hitFrame + 1}`)
  const name = (bundle: PlayBundle, id: string): string => bundle.effects.find((effect) => effect.id === id)?.name ?? id
  const describe = (bundle: PlayBundle, index: number): string => {
    const item = bundle.skill.effects[index]
    return `${name(bundle, item.effect)}: ${AT_LABEL[item.at]}${item.at === 'frame' ? ` 애니 ${item.frame + 1}` : ''} · ${WHEN_LABEL[item.when]} · ${ATTACH_LABEL[item.attach]}`
  }
  const count = Math.max(before.skill.effects.length, after.skill.effects.length)
  for (let index = 0; index < count; index++) {
    const a = before.skill.effects[index] ? describe(before, index) : null
    const b = after.skill.effects[index] ? describe(after, index) : null
    if (a !== b) out.push(a && b ? `${a} → ${b.split(': ')[1]}` : a ? `빠짐 · ${a}` : `추가 · ${b}`)
  }
  for (const effect of after.effects) {
    const old = before.effects.find((item) => item.id === effect.id)
    if (old && JSON.stringify(old) !== JSON.stringify(effect)) out.push(`${effect.name} 정의 바뀜(이 시도 안의 사본)`)
  }
  return out
}

function AttemptDetail({ gameId, view, attempt, onChanged, onMessage, onLogic, onPlayAsset, onRevise, act, focus }: {
  gameId: string; view: ExperimentView; attempt: AttemptView; onChanged: () => void; onMessage: (text: string) => void; onLogic: (scene: string) => void
  onPlayAsset: (location: PlayLocation) => void; onRevise: () => void; focus: ExperimentFocus | null
  act: (run: () => Promise<{ ok: true; id: string; message?: string } | { ok: false; message: string }>, done: string) => Promise<boolean>
}) {
  const { experiment } = view
  const [playhead] = useState(() => new Playhead())
  const [reason, setReason] = useState('')
  const [newName, setNewName] = useState('')
  useUnsaved(`decision:${experiment.id}/${attempt.record.id}`, `시도 ${attempt.record.n} 판단 입력 중`, Boolean(reason.trim() || newName.trim()),
    { gameId, tab: 'gym', gymMode: 'experiments', experimentId: experiment.id, attemptId: attempt.record.id })
  const showHandoff = attempt.state === 'waiting' || attempt.state === 'working' || attempt.state === 'failed'
  const request = attempt.input?.request
  return <div className="xp-attempt-detail">
    <section className="xp-request" aria-label="이 시도의 요청">
      <div className="xp-row-top"><h3 className="h-card">시도 {attempt.record.n}</h3><span className={`xp-state st-${attempt.state}`}>{ATTEMPT_LABEL[attempt.state]}</span>
        {experiment.adopted === attempt.record.id && <span className="xp-adopted">채택한 버전</span>}</div>
      {request && <dl className="xp-req"><dt>원하는 결과</dt><dd>{request.want || '—'}</dd><dt>현재 문제</dt><dd>{request.problem || '—'}</dd><dt>유지할 부분</dt><dd>{request.keep || '—'}</dd></dl>}
      {attempt.agent?.status === 'failed' && <p className="caption fx-problem">에이전트 실패: {attempt.agent.reason}</p>}
      {attempt.resultProblem && <p className="caption fx-problem" role="alert">{attempt.resultProblem}</p>}
      {attempt.record.rejected && <p className="caption">쓰지 않음: {attempt.record.rejected.reason}</p>}
      {attempt.result && <div className="xp-result"><b>에이전트 결과</b><span>{attempt.result.summary}</span>
        {attempt.result.changes.length > 0 && <ul>{attempt.result.changes.map((change, index) => <li key={index}>{change.frame !== null && <span className="xp-at">애니 {change.frame}</span>}{change.text}</li>)}</ul>}
        <span className="caption">에이전트 완료는 사용자 채택이 아닙니다. 재생해 보고 판단하세요.</span></div>}
    </section>

    {showHandoff && <AgentHandoff commands={attempt.commands} returnTo={`결과가 ${attempt.dir}/result.json에 저장되면 이 화면이 자동으로 새로 고쳐집니다.`} />}

    {experiment.kind === 'staging' && <StagingReview key={`${attempt.record.id}:${attempt.result?.savedAt ?? 'waiting'}:${focus?.nonce ?? 0}`} gameId={gameId} view={view} attempt={attempt} playhead={playhead} onPlayAsset={onPlayAsset} focus={focus} />}
    {experiment.kind === 'logic' && <section className="xp-logic" aria-label="실제 Godot 검사">
      <h3 className="h-card">실제 검사 기록 · 장면 {experiment.target.scene}</h3>
      {attempt.result ? <>
        {attempt.result.files.length > 0 && <p className="caption">에이전트가 바꾼 파일: {attempt.result.files.map((file) => file.path).join(', ')}</p>}
        {attempt.runsAfter.length ? <ul>{attempt.runsAfter.map((run) => <li key={run.runId} className="caption">{when(run.at)} · {run.outcome} · 입력 {run.input ?? '없음'} · <span className="mono">{run.runId}</span></li>)}</ul>
          : <p className="caption">실행 전 · 결과 저장 뒤 Godot 검사 기록이 없습니다. 에이전트의 설명은 실행 결과가 아닙니다.</p>}
      </> : <p className="caption">에이전트 결과가 저장되면 로직 검사에서 실제로 실행해 확인합니다.</p>}
      <p className="caption">게임 코드의 과거 버전은 저장하지 않습니다. 기록은 그때 실행한 결과입니다.</p>
      {experiment.target.scene && <Button onClick={() => onLogic(experiment.target.scene ?? '')}>로직 검사에서 열기</Button>}
    </section>}

    <FeedbackBox gameId={gameId} experiment={experiment.id} attempt={attempt} playhead={experiment.kind === 'staging' ? playhead : null} onSaved={onChanged} onMessage={onMessage} />

    <section className="xp-decide" aria-label="판단">
      <h3 className="h-card">판단</h3>
      <div className="xp-actions">
        <Button onClick={onRevise}>수정 요청 (새 시도)</Button>
        <span className="btn-wrap">
          <Button variant="primary" disabled={attempt.adoptBlock !== null || experiment.adopted === attempt.record.id}
            onClick={() => void act(() => window.wb.setExperimentVerdict(gameId, experiment.id, attempt.record.id, { kind: 'adopt' }), `시도 ${attempt.record.n}을 채택했습니다. 스킬 파일은 아직 바뀌지 않았습니다.`)}>
            {experiment.adopted === attempt.record.id ? '채택됨' : '이 시도 채택'}</Button>
          {attempt.adoptBlock && <span className="caption" role="note">{attempt.adoptBlock}</span>}
        </span>
      </div>
      <div className="xp-actions">
        <input className="input xp-reason" aria-label="쓰지 않는 이유" placeholder="쓰지 않는 이유" value={reason} onChange={(event) => setReason(event.target.value)} />
        <Button onClick={() => void act(() => window.wb.setExperimentVerdict(gameId, experiment.id, attempt.record.id, { kind: 'reject', reason }), `시도 ${attempt.record.n}을 쓰지 않음으로 남겼습니다.`).then((ok) => { if (ok) setReason('') })}>쓰지 않음</Button>
      </div>
      {experiment.kind === 'staging' && attempt.result?.bundle && <div className="xp-apply">
        <p className="caption">스킬 파일 반영은 채택과 별개입니다. 바뀐 이펙트 정의는 새 이펙트 에셋으로 만들고 기존 이펙트는 고치지 않습니다.</p>
        <div className="xp-actions">
          <Button disabled={!experiment.target.skill} onClick={() => void act(() => window.wb.applyExperimentAttempt(gameId, experiment.id, attempt.record.id, 'skill', ''), '대상 스킬 파일에 반영했습니다.')}>스킬에 반영</Button>
          <input className="input xp-reason" aria-label="새 스킬 이름" placeholder="새 스킬 이름" value={newName} onChange={(event) => setNewName(event.target.value)} />
          <Button onClick={() => void act(() => window.wb.applyExperimentAttempt(gameId, experiment.id, attempt.record.id, 'new', newName), '새 스킬로 저장했습니다.')}>새 스킬로 저장</Button>
        </div>
      </div>}
    </section>
  </div>
}

function FeedbackBox({ gameId, experiment, attempt, playhead, onSaved, onMessage }: {
  gameId: string; experiment: string; attempt: AttemptView; playhead: Playhead | null; onSaved: () => void; onMessage: (text: string) => void
}) {
  const [text, setText] = useState('')
  const [linked, setLinked] = useState(playhead !== null)
  useUnsaved(`feedback:${experiment}/${attempt.record.id}`, `시도 ${attempt.record.n} 피드백 작성 중`, text.trim() !== '',
    { gameId, tab: 'gym', gymMode: 'experiments', experimentId: experiment, attemptId: attempt.record.id })
  return <section className="xp-feedback-box" aria-label="피드백 목록">
    <h3 className="h-card">피드백 {attempt.record.feedback.length}</h3>
    {attempt.record.feedback.length > 0 && <ul className="xp-feedback">{attempt.record.feedback.map((item) => <li key={item.id}>
      {item.source === 'agent' && <span className="xp-ai" title="Workbench MCP로 AI가 남긴 피드백">AI</span>}
      {item.frame !== null ? <span className="xp-at">애니 {item.frame}{item.phase ? ` · ${item.phase}` : ''}{item.timeMs !== null ? ` · ${item.timeMs}ms` : ''}</span> : <span className="xp-at">전체</span>}{item.text}</li>)}</ul>}
    <textarea className="input" rows={2} aria-label="피드백" placeholder="예: 발동 4프레임에 고리가 먼저 사라짐" value={text} onChange={(event) => setText(event.target.value)} />
    <div className="xp-actions">
      {playhead && <MomentToggle playhead={playhead} linked={linked} onLinked={setLinked} />}
      <Button onClick={() => {
        const moment = linked && playhead ? { frame: playhead.frame + 1, timeMs: Math.round(playhead.t), phase: playhead.phase || null } : { frame: null, timeMs: null, phase: null }
        void window.wb.addExperimentFeedback(gameId, experiment, attempt.record.id, { text, ...moment }).then((result) => {
          if (result.ok) { setText(''); onSaved() } else onMessage(result.message)
        })
      }}>피드백 남기기</Button>
    </div>
  </section>
}

function MomentToggle({ playhead, linked, onLinked }: { playhead: Playhead; linked: boolean; onLinked: (value: boolean) => void }) {
  usePlayhead(playhead)
  return <label className="fx-check"><input type="checkbox" checked={linked} onChange={(event) => onLinked(event.target.checked)} />지금 시점에 연결 (애니 {playhead.frame + 1})</label>
}

function useCharacters(gameId: string, names: string[]): Record<string, CharacterView | null> {
  const key = names.join('|')
  const [views, setViews] = useState<Record<string, CharacterView | null>>({})
  useEffect(() => {
    let alive = true
    void Promise.all(key.split('|').filter(Boolean).map(async (name) => [name, await window.wb.getCharacter(gameId, name).catch(() => null)] as const)).then((list) => {
      if (alive) setViews(Object.fromEntries(list))
    })
    return () => { alive = false }
  }, [gameId, key])
  return views
}

function StagingReview({ gameId, view, attempt, playhead, onPlayAsset, focus }: {
  gameId: string; view: ExperimentView; attempt: AttemptView; playhead: Playhead; onPlayAsset: (location: PlayLocation) => void; focus: ExperimentFocus | null
}) {
  const input = attempt.input?.staging ?? view.experiment.start.staging
  const mine = attempt.result?.bundle ?? null
  const others = view.attempts.filter((item) => item.record.id !== attempt.record.id && item.result?.bundle)
  const [compare, setCompare] = useState<string>(focus?.show === 'attempt' && focus.compareAttempt ? focus.compareAttempt : 'input')
  const [side, setSide] = useState<'mine' | 'other'>(focus ? (focus.show === 'result' ? 'mine' : 'other') : mine ? 'mine' : 'other')
  const [sheets, setSheets] = useState<ReadonlyMap<string, string>>(new Map())
  const [soundOn, setSoundOn] = useState(false)
  const sound = useHitSound()
  const other = compare === 'input' ? input?.bundle ?? null : others.find((item) => item.record.id === compare)?.result?.bundle ?? null
  const bundle = side === 'mine' && mine ? mine : other
  const conditions = input?.conditions
  const views = useCharacters(gameId, [bundle?.skill.character ?? '', conditions?.target.name ?? '', conditions?.combat?.map ?? '', conditions?.combat?.prop ?? ''])
  useEffect(() => {
    let alive = true
    void window.wb.listPlayAssets(gameId).then((list) => { if (alive) setSheets(new Map(list.effects.flatMap((entry) => entry.sheetImage ? [[entry.id, entry.sheetImage] as const] : []))) })
    return () => { alive = false }
  }, [gameId])
  const play: StagePlay | null = useMemo(() => bundle ? { skill: bundle.skill, effects: new Map(bundle.effects.map((effect) => [effect.id, effect])), sheets } : null, [bundle, sheets])
  if (!input || !conditions) return <p className="caption">시작 조건이 없어 재생할 수 없습니다.</p>
  const aView = bundle ? views[bundle.skill.character] ?? null : null
  const tView = views[conditions.target.name] ?? null
  const aMotion: MotionView | null = bundle ? aView?.motions.find((m) => m.name === bundle.skill.motion) ?? null : null
  const tMotion: MotionView | null = tView?.motions.find((m) => m.name === conditions.target.motion) ?? null
  const diff = mine && other ? bundleDiff(other, mine) : []
  const missing = bundle && aView === null && bundle.skill.character in views ? `${bundle.skill.character}를 찾을 수 없습니다. 원본 캐릭터가 바뀌거나 사라졌습니다.` : null
  return <section className="xp-review" aria-label="결과 재생">
    <div className="xp-compare">
      <div className="fx-seg" role="group" aria-label="재생할 쪽">
        <Button variant="segment" pressed={side === 'mine' && mine !== null} disabled={!mine} onClick={() => setSide('mine')}>시도 {attempt.record.n} 결과</Button>
        <Button variant="segment" pressed={side === 'other' || !mine} onClick={() => setSide('other')}>비교 대상</Button>
      </div>
      <select className="input" aria-label="비교 대상" value={compare} onChange={(event) => setCompare(event.target.value)}>
        <option value="input">이 시도의 시작 입력</option>
        {others.map((item) => <option key={item.record.id} value={item.record.id}>시도 {item.record.n} 결과</option>)}
      </select>
      {!conditions.combat && <label className="fx-check"><input type="checkbox" checked={soundOn} onChange={(event) => { if (event.target.checked) sound.unlock(); setSoundOn(event.target.checked) }} />합성 타격음</label>}
      {view.experiment.target.skill && <Button variant="text" onClick={() => onPlayAsset({ kind: 'skill', id: view.experiment.target.skill ?? '' })}>대상 스킬 열기</Button>}
    </div>
    {attempt.changedFiles.length > 0 && <p className="caption fx-problem" role="alert">결과가 쓰던 그림이 바뀌었습니다: {attempt.changedFiles.join(', ')}. 지금 화면은 저장 당시와 다를 수 있어 채택할 수 없습니다. 새 시도를 만드세요.</p>}
    {!mine && <p className="caption">아직 이 시도의 결과가 없어 시작 입력을 재생합니다.</p>}
    {conditions.combat && bundle ? <CombatReplay bundle={bundle} scene={conditions.combat} attacker={aView} target={tView} map={views[conditions.combat.map ?? ''] ?? null} prop={views[conditions.combat.prop ?? ''] ?? null} playhead={playhead} effectSheets={sheets}
      control={{ gameId, experimentId: view.experiment.id, attemptId: attempt.record.id, show: side === 'mine' && mine ? 'result' : compare === 'input' ? 'input' : 'attempt', compareAttempt: side === 'mine' && mine ? null : compare === 'input' ? null : compare }} /> : <StageView playhead={playhead} attacker={aMotion && bundle ? { title: aView?.displayName ?? bundle.skill.character, motion: aMotion, facesLeft: conditions.attackerFacesLeft } : null}
      target={tMotion ? { title: tView?.displayName ?? conditions.target.name, motion: tMotion, facesLeft: conditions.target.facesLeft } : null}
      waiting={missing} hitFrame={bundle?.skill.hitFrame ?? 0} scene={conditions.scene} seed={conditions.seed}
      profile={stagingToProfile(bundle?.skill.staging ?? input.bundle.skill.staging)} play={play} slot={null} soundOn={soundOn} onSound={sound.play}
      onSwap={() => setSide((current) => current === 'mine' ? 'other' : 'mine')} seekKey={`${bundle?.skill.character}|${bundle?.skill.motion}|${bundle?.skill.hitFrame}`}
      showHitbox tag={side === 'mine' && mine ? `시도 ${attempt.record.n} 결과` : compare === 'input' ? '시작 입력' : `비교: 시도 ${compare.slice(1)}`}
      control={{ gameId, experimentId: view.experiment.id, attemptId: attempt.record.id, show: side === 'mine' && mine ? 'result' : compare === 'input' ? 'input' : 'attempt',
        compareAttempt: side === 'mine' && mine ? null : compare === 'input' ? null : compare }} />}
    {mine && other && <div className="xp-diff" aria-label="바뀐 점"><b>비교 대상 → 시도 {attempt.record.n}</b>
      {diff.length ? <ul>{diff.map((line, index) => <li key={index}>{line}</li>)}</ul> : <span className="caption">정의 차이가 없습니다.</span>}</div>}
  </section>
}
