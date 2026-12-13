import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { AGENT_EFFORTS, AGENT_IDS, AGENT_LABELS, readModel, type AgentId, type AgentUsage, type AgentModelsView, type AgentSettings, type AgentSettingsView } from '../../shared/agents'
import { AgentSettingsDescription, inheritedAccountLabel } from '../ui/AgentDestination'
import { Button, Spinner } from '../ui'

const pathKey = (agent: AgentId): `${AgentId}Path` => `${agent}Path`
const modelKey = (agent: AgentId): `${AgentId}Model` => `${agent}Model`
const effortKey = (agent: AgentId): `${AgentId}Effort` => `${agent}Effort`
const MODEL_EXAMPLES: Record<AgentId, string> = { claude: '예: opus, sonnet', codex: '예: gpt-6.1-sol', agy: '예: gemini-4-hydrogen-low' }
/** The 직접 입력… option's value: it has a space, so it is never a saved model (readModel refuses one). */
const CUSTOM = '직접 입력'

const two = (n: number): string => String(n).padStart(2, '0')
/** `11월 17일 23:51` (local time). */
function listTime(iso: string): string {
  const d = new Date(iso)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${two(d.getHours())}:${two(d.getMinutes())}`
}

/**
 * 기본 에이전트, CLI paths and each agent's model and thinking depth (app-wide). Paths are saved on blur, like
 * the Godot path. A model is picked from the list its CLI gave (최신화) and saved at once, or typed under 직접 입력… and
 * saved on blur; a typed model that would not be one argument is refused with why.
 */
export function AgentSettingsFields({ focusAgents = false, onSaved }: { focusAgents?: boolean; onSaved?: (view: AgentSettingsView) => void }) {
  const field = useRef<HTMLDivElement>(null)
  const [usage, setUsage] = useState<AgentUsage | null | undefined>(undefined)
  const id = useId()
  const [view, setView] = useState<AgentSettingsView | null>(null)
  const [paths, setPaths] = useState<Record<AgentId, string>>({ claude: '', codex: '', agy: '' })
  const [models, setModels] = useState<Record<AgentId, string>>({ claude: '', codex: '', agy: '' })
  const [modelProblems, setModelProblems] = useState<Record<AgentId, string | null>>({ claude: null, codex: null, agy: null })
  const [custom, setCustom] = useState<Record<AgentId, boolean>>({ claude: false, codex: false, agy: false })
  const [lists, setLists] = useState<AgentModelsView | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const refreshLists = (): void => {
    setRefreshing(true)
    window.wb.agentModelsRefresh().then(setLists, () => undefined).finally(() => setRefreshing(false))
  }

  useEffect(() => {
    let alive = true
    window.wb.getAgentUsage().then((next) => { if (alive) setUsage(next) }, () => { if (alive) setUsage(null) })
    window.wb.getAgentSettings().then((next) => {
      if (!alive) return
      setView(next)
      const settings = next.settings
      setPaths({ claude: settings.claudePath ?? '', codex: settings.codexPath ?? '', agy: settings.agyPath ?? '' })
      setModels({ claude: settings.claudeModel ?? '', codex: settings.codexModel ?? '', agy: settings.agyModel ?? '' })
    }, () => undefined)
    // Opening 설정 runs nothing, except once when no list was ever read.
    window.wb.agentModels().then((kept) => {
      if (!alive) return
      setLists(kept)
      if (kept.fetchedAt === null) refreshLists()
    }, () => undefined)
    return () => { alive = false }
  }, [])

  const ready = view !== null
  useEffect(() => { if (ready && focusAgents) field.current?.focus() }, [ready, focusAgents])

  if (view === null) return null
  const save = async (patch: Partial<AgentSettings>): Promise<void> => {
    const next = await window.wb.saveAgentSettings({ ...view.settings, ...patch })
    setView(next)
    onSaved?.(next)
  }
  const saveModel = (agent: AgentId): void => {
    const read = readModel(models[agent])
    setModelProblems((p) => ({ ...p, [agent]: 'problem' in read ? read.problem : null }))
    if ('problem' in read) return
    setModels((m) => ({ ...m, [agent]: read.model ?? '' }))
    if (read.model !== (view.settings[modelKey(agent)] ?? null)) void save({ [modelKey(agent)]: read.model })
  }
  const chooseModel = (agent: AgentId, value: string): void => {
    setCustom((c) => ({ ...c, [agent]: value === CUSTOM }))
    if (value === CUSTOM) return
    setModelProblems((p) => ({ ...p, [agent]: null }))
    setModels((m) => ({ ...m, [agent]: value }))
    if ((value || null) !== (view.settings[modelKey(agent)] ?? null)) void save({ [modelKey(agent)]: value || null })
  }
  const listCaption = (agent: AgentId): string => {
    if (lists === null || lists.fetchedAt === null) return refreshing ? '목록을 불러오는 중' : '목록 없음 · 다음: 목록 새로 받기'
    const list = lists.lists[agent]
    return list.problem ?? `목록: ${listTime(lists.fetchedAt)} · ${list.models.length}개`
  }

  /** One agent's fields together: account and executable, model, thinking depth. */
  const agentFields = (agent: AgentId): ReactNode => {
    const found = view.found[agent]
    const accounts = (view.accounts ?? []).filter((a) => a.kind === agent)
    const selected = accounts.find((a) => a.name === view.settings[`${agent}Account`])
    const inherited = accounts.find((a) => a.inherited)
    const active = selected ?? inherited
    const remaining = active && usage?.remaining[active.name]
    const left = usage === undefined ? '한도를 읽는 중' : remaining && usage ? `남은 한도 · ${remaining} (${new Date(usage.at).toLocaleString('ko-KR')} 기준)` : '한도를 읽지 못했습니다'
    const path = (
      <div className="field">
        {accounts.length > 0 && <>
          <label htmlFor={`${id}-${agent}-account`} className="field-label">{AGENT_LABELS[agent]} 계정</label>
          <select id={`${id}-${agent}-account`} className="input" value={selected?.name ?? ''} onChange={(e) => void save({ [`${agent}Account`]: e.target.value || null })}>
            <option value="">{inheritedAccountLabel(inherited)}</option>
            {accounts.map((a) => <option key={a.name}>{a.name}</option>)}
          </select>
          <p className="field-help settings-line" role="status" title={left}>{left}</p>
        </>}
        <label htmlFor={`${id}-${agent}`} className="field-label">{AGENT_LABELS[agent]} 실행 파일</label>
        <input
          id={`${id}-${agent}`}
          type="text"
          className="input mono"
          value={paths[agent]}
          placeholder="비우면 자동으로 찾습니다"
          aria-describedby={`${id}-${agent}-help`}
          onChange={(e) => setPaths((p) => ({ ...p, [agent]: e.target.value }))}
          onBlur={() => { if ((paths[agent].trim() || null) !== view.settings[pathKey(agent)]) void save({ [pathKey(agent)]: paths[agent].trim() || null }) }}
        />
        {/* One line each, the whole sentence in its title (V4b review P3: both warnings fit without a scroll). */}
        <p id={`${id}-${agent}-help`} className="field-help settings-line" title={found.path ? `사용: ${found.path}` : found.problem ?? undefined}>{found.path ? <>사용: <span className="mono">{found.path}</span></> : found.problem}</p>
      </div>
    )
    const saved = view.settings[modelKey(agent)] ?? ''
    const listed = lists?.lists[agent].models ?? []
    const model = (
      <div className="field">
        <label htmlFor={`${id}-${agent}-model`} className="field-label">{AGENT_LABELS[agent]} 모델</label>
        <select id={`${id}-${agent}-model`} className="input" value={custom[agent] ? CUSTOM : saved}
          aria-describedby={`${id}-${agent}-model-help`} onChange={(e) => chooseModel(agent, e.target.value)}>
          <option value="">기본값 (비워 두면 프로그램 기본)</option>
          {listed.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          {saved !== '' && !listed.some((m) => m.value === saved) && <option value={saved}>{saved} (저장된 값)</option>}
          <option value={CUSTOM}>직접 입력…</option>
        </select>
        {custom[agent] && (
          <input
            type="text"
            className="input mono"
            value={models[agent]}
            placeholder={MODEL_EXAMPLES[agent]}
            aria-label={`${AGENT_LABELS[agent]} 모델 직접 입력`}
            aria-invalid={modelProblems[agent] !== null}
            aria-describedby={`${id}-${agent}-model-help`}
            onChange={(e) => setModels((m) => ({ ...m, [agent]: e.target.value }))}
            onBlur={() => saveModel(agent)}
          />
        )}
        <p id={`${id}-${agent}-model-help`} className="field-help settings-line" role={modelProblems[agent] ? 'alert' : undefined} title={modelProblems[agent] ?? listCaption(agent)}>{modelProblems[agent] ?? listCaption(agent)}</p>
      </div>
    )
    return <Fragment key={agent}>
      {path}
      {model}
      <div className="field">
        <label htmlFor={`${id}-${agent}-effort`} className="field-label">{AGENT_LABELS[agent]} 생각하는 깊이(effort)</label>
        <select id={`${id}-${agent}-effort`} className="input" value={view.settings[effortKey(agent)] ?? ''}
          onChange={(e) => void save({ [effortKey(agent)]: e.target.value || null })}>
          <option value="">기본값</option>
          {AGENT_EFFORTS[agent].map((effort) => <option key={effort} value={effort}>{effort}</option>)}
        </select>
      </div>
    </Fragment>
  }
  const others = AGENT_IDS.filter((agent) => agent !== view.settings.defaultAgent)

  return (
    <>
      <div className="field wide" ref={field} tabIndex={-1} role="radiogroup" aria-labelledby={`${id}-default`}>
        <div id={`${id}-default`} className="field-label">어느 AI로 만들지</div>
        <div className="settings-agents">
          {AGENT_IDS.map((agent) => (
            <label key={agent} className="settings-agent">
              <input type="radio" name={`${id}-agent`} checked={view.settings.defaultAgent === agent} onChange={() => void save({ defaultAgent: agent })} />
              {AGENT_LABELS[agent]}
            </label>
          ))}
        </div>
      </div>
      {/* 2: whether a confirm starts the next run by itself is a first choice, not a detail. */}
      <div className="field wide">
        <label className="settings-agent"><input type="checkbox" checked={view.settings.autoContinue} onChange={(e) => void save({ autoContinue: e.target.checked })} />확정하면 자동으로 이어서 실행 <span className="field-help">· 모든 게임에 공통</span></label>
        <AgentSettingsDescription view={view} />
      </div>
      <details className="wide">
        <summary>자세히</summary>
        <div className="settings-grid">
          <div className="field wide">
            <Button onClick={refreshLists} disabled={refreshing} icon={refreshing ? <Spinner /> : undefined}>{refreshing ? '불러오는 중…' : '모델 목록 새로 받기'}</Button>
            <label className="settings-agent"><input type="checkbox" checked={view.settings.notify} onChange={(e) => void save({ notify: e.target.checked })} />확인할 것이 생기면 알림</label>
          </div>
          {agentFields(view.settings.defaultAgent)}
          {/* The others stay reachable: a run can pick another agent. */}
          <details className="wide">
            <summary>다른 AI 설정 ({others.map((agent) => AGENT_LABELS[agent]).join(', ')})</summary>
            <div className="settings-grid">{others.map(agentFields)}</div>
          </details>
        </div>
      </details>
    </>
  )
}
