import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { GymItemView, GymListRow, GymListView } from '../../shared/types'
import type { BugMemoEntry } from '../../shared/bugMemos'
import { errorText } from '../input'
import { Button, Icon, Keycap, ReviewListContext, ScreenHeader, ViewBar, type MoreItem, type ScreenStatus } from '../ui'
import { GymItemPage, type GymItemTab } from './GymItemPage'
import { ignoreKey } from './keys'
import { ConnectionSteps, useConnection } from './PlayConnection'
import type { AssetLocation, RequestMotion } from '../assets/AssetsTab'
import { EffectsLab, type ExperimentStart, type PlayLocation } from './EffectsLab'
import { ExperimentSheet } from '../skills/ExperimentSheet'
import type { ExperimentFocus } from '../skills/AttemptStage'
import { reportGymMode } from '../control/appControl'
import { PlayLibrary, type PlayOpen } from '../assets/play/PlayLibrary'
import { CombatLab } from './CombatLab'
import './gym.css'

export type SkillsMode = 'library' | 'experiments' | 'effects' | 'combat'

/** An experiment opened as its own page: by Workbench MCP (with the replay it asked for) or just set up in a lab. */
export interface ExperimentPage { id: string; attempt: string | null; stage: ExperimentFocus | null }

/**
 * 스킬·이펙트 (2026-11-15): the skill and effect list, each opened as one sheet. Besides it: one experiment as a page
 * (Workbench MCP's open_attempt, or an experiment set up in a lab), 자유 실험 (a registered motion's free trial, from
 * 에셋) and 스킬·피격 실험 (the full contact and map scene editor, from a skill sheet's Godot and map views).
 */
export function SkillsTab({ gameId, initialMode, initialPlay, assetLocation, onAsset, onRequestMotion, experimentFocus, onLogic, onOpenSettings }: {
  gameId: string
  initialMode: SkillsMode
  /** Effect or skill to open in 목록 (id null: a new one), or the skill 스킬·피격 실험 starts from. */
  initialPlay: PlayOpen | null
  /** A registered character motion opened in 자유 실험 from 에셋 (에셋으로 돌아가기). */
  assetLocation: AssetLocation | null
  onAsset: (location: AssetLocation) => void
  onRequestMotion: RequestMotion
  /** Workbench MCP asked to show an attempt: its experiment page with that replay. */
  experimentFocus: ExperimentFocus | null
  onLogic: (scene: string) => void
  onOpenSettings: () => void
}) {
  const focused = experimentFocus && experimentFocus.gameId === gameId ? experimentFocus : null
  const [mode, setMode] = useState<SkillsMode>(focused ? 'experiments' : initialMode)
  const [library, setLibrary] = useState<{ play: PlayOpen | null; key: number }>({ play: initialMode === 'library' ? initialPlay : null, key: 0 })
  const [playLocation, setPlayLocation] = useState<PlayLocation | null>(initialMode !== 'library' && initialPlay?.id ? { kind: initialPlay.kind, id: initialPlay.id } : null)
  const [page, setPage] = useState<ExperimentPage | null>(focused ? { id: focused.experimentId, attempt: focused.attemptId, stage: focused } : null)
  const [problem, setProblem] = useState<string | null>(null)
  const focusNonce = focused?.nonce
  useEffect(() => {
    if (!focused) return
    setPage({ id: focused.experimentId, attempt: focused.attemptId, stage: focused })
    setMode('experiments')
  }, [focusNonce])
  useEffect(() => {
    reportGymMode(mode === 'library' ? null : mode)
    return () => reportGymMode(null)
  }, [mode])
  const openPlay = (location: PlayLocation): void => { setLibrary((current) => ({ play: location, key: current.key + 1 })); setMode('library') }
  const combat = (id: string): void => { setPlayLocation({ kind: 'skill', id }); setMode('combat') }
  // 실험으로 남기기 in a lab: the experiment is made with what the lab shows and opens as its page, where the request is written.
  const experiment = (start: ExperimentStart): void => {
    setProblem(null)
    void window.wb.createExperiment(gameId, { ...start, scene: null }).then((made) => {
      if (!made.ok) { setProblem(made.message); return }
      setPage({ id: made.id, attempt: null, stage: null })
      setMode('experiments')
    }, (e: unknown) => setProblem(errorText(e)))
  }
  if (mode === 'library') return <main className="gym-workspace"><div className="skills-library">
    <PlayLibrary key={library.key} gameId={gameId} initial={library.play} onRequestMotion={onRequestMotion} onOpenSettings={onOpenSettings} onCombat={combat} onFree={() => { setPlayLocation(null); setMode('effects') }} /></div></main>
  if (mode === 'experiments' && page) return <main className="gym-workspace"><div className="skills-library">
    <ExperimentSheet key={`${page.id}:${page.stage?.nonce ?? 0}`} gameId={gameId} experimentId={page.id} attemptId={page.attempt} layout="page" stage={page.stage}
      onLogic={onLogic} onRequestMotion={onRequestMotion} onOpenSkill={(id) => openPlay({ kind: 'skill', id })} onOpenSettings={onOpenSettings} onClose={() => setMode('library')} onCombat={combat} /></div></main>
  // 자유 실험 is a screen of its own (FX-Lab.dc.html): its 화면 머리 has the way back and where it was opened from.
  const returnTo = playLocation ? { label: playLocation.kind === 'skill' ? '스킬로 돌아가기' : '이펙트로 돌아가기', onClick: () => openPlay(playLocation) }
    : assetLocation ? { label: '에셋으로 돌아가기', onClick: () => onAsset(assetLocation) } : null
  if (mode === 'effects') return <main className="gym-workspace"><div className="skills-library">
    <EffectsLab gameId={gameId} assetLocation={assetLocation} onAsset={onAsset} onRequestMotion={onRequestMotion} playLocation={playLocation} onPlayAsset={openPlay} onExperiment={experiment}
      frame={{ onList: () => setMode('library'), returnTo, problem }} /></div></main>
  // 스킬·피격 실험 (V4) has the same frame as 자유 실험: its 화면 머리 has the way back and where it was opened from.
  if (mode === 'combat') return <main className="gym-workspace"><div className="skills-library">
    <CombatLab gameId={gameId} onRequestMotion={onRequestMotion} playLocation={playLocation} onPlayAsset={openPlay} onExperiment={experiment}
      frame={{ onList: () => setMode('library'), returnTo, problem }} /></div></main>
  return <main className="gym-workspace">
    <header className="gym-workspace-head"><div><div className="eyebrow">스킬·이펙트</div><h1 className="h-page">스킬·피격 실험</h1></div>
      {problem && <span role="alert" className="caption">{problem}</span>}
      <Button variant="text" onClick={() => setMode('library')}>스킬·이펙트 목록</Button>
      {playLocation && <Button onClick={() => openPlay(playLocation)}>{playLocation.kind === 'skill' ? '스킬로 돌아가기' : '이펙트로 돌아가기'}</Button>}
      {!playLocation && assetLocation && <Button onClick={() => onAsset(assetLocation)}>에셋으로 돌아가기</Button>}
    </header>
    {mode === 'experiments' && <p className="caption">열 실험이 없습니다.</p>}
  </main>
}

/** 로직 검사: the Gym's Godot logic items, now a menu of its own. */
export function LogicTab({ gameId, focus }: { gameId: string; focus: string | null }) {
  useEffect(() => {
    reportGymMode('logic')
    return () => reportGymMode(null)
  }, [])
  // Logic-Setup / Logic-Scene (V4): each state draws its own 화면 머리, 목록 칸 and stage.
  return <main className="gym-workspace"><div className="skills-library"><LogicGym key={focus ?? ''} gameId={gameId} focus={focus} /></div></main>
}

/** The game's name for 로직 검사's 화면 머리. */
function useGameName(gameId: string): string {
  const [name, setName] = useState('')
  useEffect(() => {
    let alive = true
    void window.wb.getState().then((state) => { if (alive) setName(state.games.find((game) => game.id === gameId)?.name ?? '') }, () => undefined)
    return () => { alive = false }
  }, [gameId])
  return name
}

/** No add-on yet, or no scene yet (Logic-Setup.dc.html): 화면 머리, 목록 칸, and 게임과 연결's four steps on the stage. */
function LogicSetup({ gameId, addonPresent, onAddonChange, word, next, primary, more, list }: {
  gameId: string
  addonPresent: boolean
  onAddonChange: () => void
  /** The 상태 줄's word when the add-on is already on. */
  word?: string
  /** The next step when it is not a connection step (새 검사 장면), with its 주 버튼. */
  next?: string; primary?: ReactNode
  more: MoreItem[]; list: ReactNode
}) {
  const conn = useConnection(gameId)
  const addonEnabled = conn.connection?.gymInstalled
  const showSceneStatus = addonEnabled ?? addonPresent
  const step = (showSceneStatus ? next : undefined) ?? conn.next?.label
  const addonWord = !conn.data ? '연결 상태를 읽는 중'
    : conn.data.error ? '연결 상태를 읽을 수 없음'
      : addonEnabled ? '검사 애드온 파일 넣음 · Gym 켜짐'
        : conn.connection?.gymCopied ? '검사 애드온 파일 넣음 · Gym 꺼짐' : '검사 애드온 없음'
  const status: ScreenStatus = { word: (showSceneStatus ? word : undefined) ?? addonWord, rest: [step ? `다음: ${step}` : '', `게임과 연결 ${conn.done} / 4`].filter(Boolean).join(' · '), live: true }
  useEffect(() => {
    if (addonEnabled !== undefined && addonEnabled !== addonPresent) onAddonChange()
  }, [addonEnabled, addonPresent, onAddonChange])
  const [message, setMessage] = useState<string | null>(null)
  const connectMore: MoreItem[] = [
    { label: '연결 상태 다시 확인', onSelect: conn.recheck },
    ...(conn.connection?.runtimeInstalled ? [{ label: '잇기 안내 보기', onSelect: () => conn.act('open-guide') }] : []),
    // Before the connection is done too (V4b review P2): an existing combat scene can be picked any time.
    ...(conn.connection ? [{ label: conn.connection.scene ? '전투 장면 다시 고르기' : '전투 장면 고르기', onSelect: () => conn.act('pick-scene') }] : [])
  ]
  const head = <ScreenHeader title="로직 검사" meta={useGameName(gameId)} status={status} more={[...more, ...connectMore]}
    actions={<Button onClick={() => void window.wb.openGodotEditor(gameId).then((r) => setMessage(r.ok ? null : r.message))}>Godot에서 열기</Button>}
    primary={(showSceneStatus ? primary : undefined) ?? (conn.next && <Button variant="primary" disabled={conn.busy} onClick={() => conn.next && conn.act(conn.next.action)}>{conn.next.label}</Button>)} />
  const problem = message ?? (conn.notice && conn.notice.action !== 'pick-scene' ? conn.notice.message : null)
  return <div className="review-screen" role="region" aria-label="로직 검사">
    {head}
    <div className="workspace">
      {list}
      <main className="workspace-stage" aria-label="게임과 연결">
        <ViewBar><span className="view-seg-label">게임과 연결</span><span className="view-gap" /><span className="caption">{conn.done} / 4</span></ViewBar>
        <div className="stage-area gym-setup-stage">
          {problem && <p role="alert" className="sk-problem">{problem}</p>}
          <ConnectionSteps conn={conn} />
        </div>
      </main>
    </div>
  </div>
}


type ResultSelection =
  | { kind: 'input'; name: string }
  | { kind: 'run'; id: string; evidence: boolean }

/** Real gym items, captured inputs and Godot run results. */
function LogicGym(props: { gameId: string; focus: string | null }) {
  const { gameId, focus } = props
  const [list, setList] = useState<GymListView | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [resultSelection, setResultSelection] = useState<ResultSelection | null>(null)
  const [itemTab, setItemTab] = useState<GymItemTab>('input')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [view, setView] = useState<GymItemView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [runAllNotice, setRunAllNotice] = useState<string | null>(null)
  const [bugs, setBugs] = useState<BugMemoEntry[]>([])
  /** Counts this game's gym changes: the item page's agent report and earlier requests read again on it (one listener). */
  const [gymRevision, setGymRevision] = useState(0)
  const [fixedChecking, setFixedChecking] = useState(false)
  /** Created, but the editor did not open (e.g. no Godot path yet). */
  const [createdNotice, setCreatedNotice] = useState<string | null>(null)
  const runAllPending = useRef(false)
  const listReq = useRef(0)
  const itemReq = useRef(0)
  const loadBugs = useCallback(async () => {
    try { setBugs(await window.wb.gymBugList(gameId)) } catch { setBugs([]) }
  }, [gameId])
  useEffect(() => { void loadBugs() }, [loadBugs])

  const loadList = useCallback(async () => {
    const req = ++listReq.current
    try {
      const next = await window.wb.listGymItems(gameId)
      if (req !== listReq.current) return
      setList(next)
      setError(null)
      setSelected((cur) => (cur && next.items.some((i) => i.name === cur) ? cur : (next.items[0]?.name ?? null)))
    } catch (e) {
      setError(errorText(e))
    }
  }, [gameId])

  const selectedInput = resultSelection?.kind === 'input' ? resultSelection.name : null
  const inputRunId = selectedInput === null ? null : list?.items.find((row) => row.name === selected)?.inputs.find((input) => input.name === selectedInput)?.runId ?? null
  const requestedRunId = resultSelection?.kind === 'run' ? resultSelection.id : null
  const shownRunId = selectedInput === null ? requestedRunId : inputRunId
  const selection = useRef(selected)
  selection.current = selected

  const loadItem = useCallback(async () => {
    const req = ++itemReq.current
    if (!selected) {
      setView(null)
      return
    }
    try {
      const input = selectedInput === '입력 없음' ? null : selectedInput ?? undefined
      const next = await window.wb.getGymItem(gameId, selected, requestedRunId, input)
      if (req !== itemReq.current) return
      setView(next)
    } catch (e) {
      setError(errorText(e))
    }
  }, [gameId, selected, selectedInput, requestedRunId, inputRunId])

  const refresh = useCallback(() => {
    void loadList()
    void loadItem()
    void loadBugs()
  }, [loadList, loadItem, loadBugs])
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  // First load: restore the last item when the user left this game on the gym tab.
  useEffect(() => {
    let alive = true
    void Promise.all([window.wb.getState(), window.wb.listGymItems(gameId)])
      .then(([state, next]) => {
        if (!alive) return
        const { last } = state
        const focused = focus && next.items.some((i) => i.name === focus) ? focus : null
        const restored = focused ?? (last.gameId === gameId && (last.tab === 'logic' || last.tab === 'gym') && next.items.some((i) => i.name === last.item) ? last.item : null)
        setList(next)
        setSelected(restored ?? next.items[0]?.name ?? null)
      })
      .catch((e: unknown) => setError(errorText(e)))
    return () => {
      alive = false
    }
  }, [gameId])

  useEffect(() => {
    void loadItem()
  }, [loadItem])

  useEffect(() => {
    const again = (): void => refreshRef.current()
    const offs = [
      window.wb.onChanged((e) => {
        if (e.scope === 'assets') return
        if (e.gameId === gameId && e.scope === 'gym') setGymRevision((n) => n + 1)
        if (e.gameId === gameId || e.gameId === null) again()
      }),
      window.wb.onGymProgress((e) => {
        if (e.gameId === gameId) again()
      }),
      window.wb.onGymPlayEnded((e) => {
        if (e.gameId === gameId) again()
      })
    ]
    return () => offs.forEach((off) => off())
  }, [gameId])

  const select = (name: string, tab: GymItemTab = 'input', input: GymListRow['inputs'][number] | null = null): void => {
    selection.current = name
    setSelected(name)
    if (input?.runId) setResultSelection({ kind: 'run', id: input.runId, evidence: true })
    else setResultSelection(input ? { kind: 'input', name: input.name } : null)
    setItemTab(tab)
    void window.wb.setLast({ gameId, tab: 'logic', item: name })
  }

  const runAll = async (fixed = false): Promise<void> => {
    if (runAllPending.current) return
    runAllPending.current = true
    setRunAllNotice(null)
    setResultSelection(null)
    setFixedChecking(fixed)
    try {
      const result = await (fixed ? window.wb.gymRunFixedBugs(gameId) : window.wb.gymRunAll(gameId))
      if (!result.ok) setRunAllNotice(result.message)
    } catch (e) {
      setRunAllNotice(errorText(e))
    } finally {
      runAllPending.current = false
      setFixedChecking(false)
    }
    refreshRef.current()
  }

  const created = (name: string, notice: string | null): void => {
    setCreating(false)
    setCreatedNotice(notice)
    select(name)
    refreshRef.current()
  }

  // List keys: Shift+R and ↑/↓. Item keys live in GymItemPage.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keys.current = (event) => {
    if (ignoreKey(event) || !list || !list.addonPresent) return
    if (event.code === 'KeyR' && event.shiftKey) {
      if (list.runAll?.running || event.repeat) return
      event.preventDefault()
      void runAll()
      return
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const index = list.items.findIndex((i) => i.name === selected)
    const next = list.items[index + (event.key === 'ArrowUp' ? -1 : 1)]
    if (!next) return
    event.preventDefault()
    select(next.name)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => keys.current(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (error && !list) return <main className="detail-col placeholder">{error}</main>
  if (!list) return <main className="detail-col" />

  const { runAll: runAllView } = list
  const verified = bugs.some((entry) => entry.memo?.state === 'verified' && !entry.problem)
  // 목록 칸 (Logic-Scene.dc.html): 검사 장면 with their state words, 새 검사 장면, and the bug memos and the run of all at
  // its foot.
  const listColumn = <section aria-label="검사 장면 목록" className="workspace-list logic-list">
    <h2 className="todo-group-head">검사 장면 <span>{list.items.length}</span></h2>
    {list.items.map((row) => {
      const open = expanded[row.name] ?? row.name === selected
      return <div className="gym-tree-scene" key={row.name}>
        <div className="gym-tree-head">
          <button type="button" className="todo-row logic-row" aria-current={row.name === selected ? 'true' : undefined}
            title={row.sub.map((part) => part.text).join('')} onClick={() => select(row.name)}>
            <span className="todo-row-title">{row.name}</span><span className="todo-row-task">{row.badge.text}</span>
          </button>
          {row.inputs.length > 0 && <button className="gym-tree-toggle" type="button" aria-expanded={open}
            aria-label={`${row.name} 결과 ${open ? '접기' : '펼치기'}`}
            onClick={() => setExpanded((previous) => ({ ...previous, [row.name]: !open }))}>{open ? '▾' : '▸'}</button>}
        </div>
        {open && row.inputs.map((input) => <button type="button" className="gym-tree-input" key={input.name}
          aria-current={row.name === selected && itemTab === 'result' && (selectedInput === input.name || (selectedInput === null && input.runId !== null && input.runId === view?.result?.runId)) ? 'true' : undefined}
          title={input.name} onClick={() => select(row.name, 'result', input)}>
          <span className="gym-tree-name">{input.name}</span>
          <span className="caption gym-tree-meta">{input.badge?.text ?? '검사 안 함'}{input.durationMs !== null && ` · ${input.durationMs}ms`}</span>
        </button>)}
      </div>
    })}
    {list.addonPresent && <Button variant="text" icon={<Icon name="plus" />} onClick={() => setCreating(true)} aria-expanded={creating}>새 검사 장면</Button>}
    {creating && <NewItemForm gameId={gameId} onDone={created} onCancel={() => setCreating(false)} />}
    {createdNotice && <p className="caption gym-runall" role="alert">{createdNotice}</p>}
    <span className="logic-list-gap" />
    {list.addonPresent && list.items.length > 0 && <div className="logic-list-foot">
      <span className="caption">버그 메모 {bugs.filter((entry) => entry.memo).length} · 고침 확인 {bugs.filter((entry) => entry.memo?.state === 'verified').length}</span>
      <Button disabled={fixedChecking || Boolean(runAllView?.running) || !verified} disabledReason={verified ? null : '고침 확인한 메모가 없습니다'} onClick={() => void runAll(true)}>
        {fixedChecking ? '다시 확인 중' : '고친 버그 다시 확인'}
      </Button>
      {!runAllView?.running && <Button keycapAfter="Shift+R" onClick={() => void runAll()}>모두 자동 확인</Button>}
      {runAllView && <div className="gym-runall" role="status">
        <span className="caption gym-runall-summary">{runAllView.label.split(' · ').map((part, index) =>
          <span key={part}>{index > 0 && ' · '}{part}</span>)}</span>
        {runAllView.running && <Button onClick={() => void window.wb.gymCancelRunAll(gameId)}>취소</Button>}
      </div>}
      {runAllNotice && <p className="caption gym-runall" role="alert">{runAllNotice}</p>}
    </div>}
  </section>

  if (!list.addonPresent) {
    return <LogicSetup gameId={gameId} addonPresent={list.addonPresent} onAddonChange={loadList} list={listColumn}
      more={[{ label: '애드온 파일 위치 열기', onSelect: () => void window.wb.revealAddon() }]} />
  }
  if (list.items.length === 0) {
    return <LogicSetup gameId={gameId} addonPresent={list.addonPresent} onAddonChange={loadList} word="검사 장면 없음" next="새 검사 장면" list={listColumn} more={[]}
      primary={<Button variant="primary" onClick={() => setCreating(true)}>새 검사 장면</Button>} />
  }
  const current = view?.name === selected && view ? view : null
  const waitingForRun = shownRunId !== null && current?.result?.runId !== shownRunId
  const withoutRun = selectedInput !== null && inputRunId === null
  const shown = current && (waitingForRun || withoutRun ? { ...current, result: null } : current)
  return <ReviewListContext.Provider value={listColumn}>
    {shown ? <GymItemPage key={`${gameId}:${shown.name}`} gameId={gameId} view={shown}
      evidence={resultSelection?.kind === 'run' && resultSelection.evidence}
      selectRun={(id, evidence = false) => {
        if (selection.current === shown.name) setResultSelection(id === null ? null : { kind: 'run', id, evidence })
      }}
      tab={itemTab} setTab={(tab) => { if (selection.current === shown.name) setItemTab(tab) }}
      selectInput={(name) => {
        if (selection.current === shown.name) setResultSelection({ kind: 'input', name })
      }} resultNotice={waitingForRun ? '결과를 읽는 중입니다.' : withoutRun ? '이 입력의 검사 결과가 아직 없습니다.' : null}
      refresh={() => refreshRef.current()} gymRevision={gymRevision} />
      : <LogicSetup gameId={gameId} addonPresent={list.addonPresent} onAddonChange={loadList} word="불러오는 중" list={listColumn} more={[]} />}
  </ReviewListContext.Provider>
}

/** Inline name field for 새 항목 (Enter 만들기 · Esc 취소). */
function NewItemForm({
  gameId,
  onDone,
  onCancel
}: {
  gameId: string
  /** The scene exists; `notice` when the editor did not open. */
  onDone: (name: string, notice: string | null) => void
  onCancel: () => void
}) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed || busy) return
    setBusy(true)
    try {
      const result = await window.wb.gymNewItem(gameId, trimmed)
      if (result.ok) {
        onDone(trimmed, result.message)
        return
      }
      setMessage(result.message)
    } catch (e) {
      setMessage(errorText(e))
    }
    setBusy(false)
  }

  return (
    <div className="gym-new">
      <input
        className="input mono"
        aria-label="새 검사 장면 이름"
        autoFocus
        value={name}
        disabled={busy}
        onChange={(e) => {
          setName(e.target.value)
          setMessage(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit()
          if (e.key === 'Escape') onCancel()
        }}
      />
      <span className="caption">
        <Keycap>Enter</Keycap> 만들기 · <Keycap>Esc</Keycap> 취소
      </span>
      {message && (
        <span className="caption" role="alert">
          {message}
        </span>
      )}
    </div>
  )
}
