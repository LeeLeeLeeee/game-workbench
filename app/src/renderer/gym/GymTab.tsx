import { useGameLabel } from '../gameLabel'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { assetId } from '../assets/home/NewAsset'
import type { GymItemView, GymListRow, GymListView } from '../../shared/types'
import type { BugMemoEntry } from '../../shared/bugMemos'
import { NO_GODOT } from '../../shared/contracts/gym'
import { errorText } from '../input'
import { useNewest } from '../wb/useNewest'
import { Button, Icon, Keycap, ReviewListContext, ScreenHeader, ViewBar, type MoreItem, type ScreenStatus } from '../ui'
import { GymItemPage, type GymItemTab } from './GymItemPage'
import { ignoreKey } from './keys'
import { GymAddonCard, useGymAddon } from './PlayConnection'
import type { AssetLocation, RequestMotion } from '../assets/AssetsTab'
import { EffectsLab, type ExperimentStart, type PlayLocation } from './EffectsLab'
import { ExperimentSheet } from '../skills/ExperimentSheet'
import type { ExperimentFocus } from '../skills/AttemptStage'
import { reportGymMode } from '../control/appControl'
import { PlayLibrary, type PlayOpen } from '../assets/play/PlayLibrary'
import { CombatLab, type CombatLabStart } from './CombatLab'
import { GameCheck } from '../check/GameCheck'
import type { CheckPlace } from '../../shared/gameCheck'
import './gym.css'

export type SkillsMode = 'library' | 'experiments' | 'effects' | 'combat'

/** An experiment opened as its own page: by Workbench MCP (with the replay it asked for) or just set up in a lab. */
export interface ExperimentPage { id: string; attempt: string | null; stage: ExperimentFocus | null; justSavedMap?: boolean }

/**
 * 스킬·이펙트 (2026-11-15): the skill and effect list, each opened as one sheet. Besides it: one experiment as a page
 * (Workbench MCP's open_attempt, or an experiment set up in a lab), 자유 실험 (a registered motion's free trial, from
 * 에셋) and 스킬·피격 실험 (the full contact and map scene editor, from a skill sheet's Godot and map views).
 */
export function SkillsTab({ gameId, initialMode, initialPlay, assetLocation, character, onCharacter, onNewSkill, onAsset, onRequestMotion, experimentFocus, onLogic, onOpenSettings }: {
  gameId: string
  initialMode: SkillsMode
  /** Effect or skill to open in 목록, or the skill 스킬·피격 실험 starts from. */
  initialPlay: PlayOpen | null
  /** A registered character motion opened in 자유 실험 from 에셋 (에셋으로 돌아가기). */
  assetLocation: AssetLocation | null
  onAsset: (location: AssetLocation) => void
  /** The character whose stage opened the skill: closing it goes back there. */
  character: string | null
  onCharacter: (name: string) => void
  onNewSkill: (character: string | null) => void
  onRequestMotion: RequestMotion
  /** Workbench MCP asked to show an attempt: its experiment page with that replay. */
  experimentFocus: ExperimentFocus | null
  onLogic: (scene: string) => void
  onOpenSettings: (tab?: 'assetFolder') => void
}) {
  const focused = experimentFocus && experimentFocus.gameId === gameId ? experimentFocus : null
  const [mode, setMode] = useState<SkillsMode>(focused ? 'experiments' : initialMode)
  const [library, setLibrary] = useState<{ play: PlayOpen | null; key: number }>({ play: initialMode === 'library' ? initialPlay : null, key: 0 })
  const [playLocation, setPlayLocation] = useState<PlayLocation | null>(initialMode !== 'library' && initialPlay?.id ? { kind: initialPlay.kind, id: initialPlay.id } : null)
  const [combatStart, setCombatStart] = useState<CombatLabStart | null>(null)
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
  const combat = (id: string, start: CombatLabStart | null = null): void => { setPlayLocation({ kind: 'skill', id }); setCombatStart(start); setMode('combat') }
  // 실험으로 남기기 in a lab: the experiment is made with what the lab shows and opens as its page, where the request is written.
  const experiment = (start: ExperimentStart): void => {
    setProblem(null)
    void window.wb.createExperiment(gameId, { ...start, scene: null }).then((made) => {
      if (!made.ok) { setProblem(made.message); return }
      setPage({ id: made.id, attempt: null, stage: null, justSavedMap: Boolean(start.staging?.conditions?.combat?.arena) })
      setMode('experiments')
    }, (e: unknown) => setProblem(errorText(e)))
  }
  if (mode === 'library') return <main className="gym-workspace"><div className="skills-library">
    <PlayLibrary key={library.key} gameId={gameId} initial={library.play} onCharacter={character !== null && library.play?.id === initialPlay?.id ? () => onCharacter(character) : undefined} onShowCharacter={onCharacter} onNewSkill={onNewSkill} onRequestMotion={onRequestMotion} onOpenSettings={onOpenSettings} onCombat={combat} onOpenExperiment={(id, attempt) => { setPage({ id, attempt, stage: null }); setMode('experiments') }} onFree={() => { setPlayLocation(null); setMode('effects') }} /></div></main>
  if (mode === 'experiments' && page) return <main className="gym-workspace"><div className="skills-library">
    <ExperimentSheet key={`${page.id}:${page.stage?.nonce ?? 0}`} gameId={gameId} experimentId={page.id} attemptId={page.attempt} layout="page" stage={page.stage} justSavedMap={page.justSavedMap}
      onLogic={onLogic} onRequestMotion={onRequestMotion} onOpenSkill={(id) => openPlay({ kind: 'skill', id })} onOpenSettings={onOpenSettings} onClose={() => setMode('library')} onCombat={combat} /></div></main>
  // 자유 실험 is a screen of its own (FX-Lab.dc.html): its 화면 머리 has the way back and where it was opened from.
  const returnTo = playLocation ? { label: playLocation.kind === 'skill' ? '스킬로 돌아가기' : '이펙트로 돌아가기', onClick: () => openPlay(playLocation) }
    : assetLocation ? { label: '에셋으로 돌아가기', onClick: () => onAsset(assetLocation) } : null
  if (mode === 'effects') return <main className="gym-workspace"><div className="skills-library">
    <EffectsLab gameId={gameId} assetLocation={assetLocation} onAsset={onAsset} onRequestMotion={onRequestMotion} playLocation={playLocation} onPlayAsset={openPlay} onExperiment={experiment}
      frame={{ onList: () => setMode('library'), returnTo, problem }} /></div></main>
  // 스킬·피격 실험 (V4) has the same frame as 자유 실험: its 화면 머리 has the way back and where it was opened from.
  if (mode === 'combat') return <main className="gym-workspace"><div className="skills-library">
    <CombatLab gameId={gameId} onRequestMotion={onRequestMotion} playLocation={playLocation} start={combatStart} onPlayAsset={openPlay} onExperiment={experiment}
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

/** 검사: the Gym's Godot logic items, now a menu of its own. */
/** 검사: the whole game at once, or its check scenes. `scenes`: opened on a scene. */
export function LogicTab({ gameId, focus, scenes, onOpen }: { gameId: string; focus: string | null; scenes: boolean; onOpen: (place: CheckPlace) => void }) {
  const [view, setView] = useState<'game' | 'scenes'>(scenes ? 'scenes' : 'game')
  useEffect(() => {
    reportGymMode('logic')
    return () => reportGymMode(null)
  }, [])
  // Logic-Setup / Logic-Scene (V4): each state draws its own 화면 머리, 목록 칸 and stage.
  return <main className="gym-workspace">
    <ViewBar><div className="view-tabs">
      <button type="button" className="view-tab" aria-pressed={view === 'game'} onClick={() => setView('game')}>게임 전체</button>
      <button type="button" className="view-tab" aria-pressed={view === 'scenes'} onClick={() => setView('scenes')}>검사 장면</button>
    </div></ViewBar>
    {view === 'game' ? <GameCheck gameId={gameId} onOpen={onOpen} /> : <div className="skills-library"><LogicGym key={focus ?? ''} gameId={gameId} focus={focus} /></div>}
  </main>
}

/** The game's name for 검사's 화면 머리. */
function useGameName(gameId: string): string {
  const [name, setName] = useState('')
  useEffect(() => {
    let alive = true
    void window.wb.getState().then((state) => { if (alive) setName(state.games.find((game) => game.id === gameId)?.name ?? '') }, () => undefined)
    return () => { alive = false }
  }, [gameId])
  return useGameLabel() ?? name
}

function LogicSetup({ gameId, word, next, primary, more, list, children }: {
  gameId: string; word: string; next?: string; primary?: ReactNode
  more: MoreItem[]; list: ReactNode; children?: ReactNode
}) {
  const status: ScreenStatus = { word, rest: next ? `다음: ${next}` : '', live: true }
  const [message, setMessage] = useState<string | null>(null)
  return <div className="review-screen" role="region" aria-label="검사">
    <ScreenHeader title="검사" meta={useGameName(gameId)} status={status} more={more}
      actions={<Button onClick={() => void window.wb.openGodotEditor(gameId).then((r) => setMessage(r.ok ? null : r.message), (e: unknown) => setMessage(errorText(e)))}>Godot에서 열기</Button>}
      primary={primary} />
    <div className="workspace">
      {list}
      <main className="workspace-stage" aria-label="검사 준비">
        <div className="stage-area gym-setup-stage">
          {message && <p role="alert" className="sk-problem">{message}</p>}
          {children}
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
  const [itemError, setItemError] = useState<string | null>(null)
  const [bugsError, setBugsError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [runAllNotice, setRunAllNotice] = useState<string | null>(null)
  const [bugs, setBugs] = useState<BugMemoEntry[]>([])
  /** Counts this game's gym changes: the item page's agent report and earlier requests read again on it (one listener). */
  const [gymRevision, setGymRevision] = useState(0)
  const [fixedChecking, setFixedChecking] = useState(false)
  /** Created, but the editor did not open (e.g. no Godot path yet). */
  const [createdNotice, setCreatedNotice] = useState<{ name: string; notice: string } | null>(null)
  const addon = useGymAddon(gameId)
  const runAllPending = useRef(false)
  const listReq = useRef(0)
  const itemReq = useRef(0)
  const newestBugs = useNewest()
  const loadBugs = useCallback(async () => {
    const newest = newestBugs()
    try {
      const next = await window.wb.gymBugList(gameId)
      if (!newest()) return
      setBugs(next)
      setBugsError(null)
    } catch (e) { if (newest()) setBugsError(errorText(e)) }
  }, [gameId, newestBugs])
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
      if (req === listReq.current) setError(errorText(e))
    }
  }, [gameId])

  const selectedInput = resultSelection?.kind === 'input' ? resultSelection.name : null
  const inputRunId = selectedInput === null ? null : list?.items.find((row) => row.name === selected)?.inputs.find((input) => input.name === selectedInput)?.runId ?? null
  useEffect(() => {
    const refresh = (): void => { void loadList() }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [loadList])

  const requestedRunId = resultSelection?.kind === 'run' ? resultSelection.id : null
  const shownRunId = selectedInput === null ? requestedRunId : inputRunId
  const selection = useRef(selected)
  selection.current = selected

  const loadItem = useCallback(async () => {
    const req = ++itemReq.current
    setItemError(null)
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
      if (req === itemReq.current) setItemError(errorText(e))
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
        if (e.gameId === gameId && !e.addonStage) again()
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

  // 1-3: pick Godot right where it is missing, then open the scene just made.
  const pickGodot = async (name: string): Promise<void> => {
    const state = await window.wb.getState()
    const picked = await window.wb.pickGodotPath(state.godotPath === null ? null : gameId)
    if (!picked) return
    const opened = await window.wb.openGodotEditor(gameId, `res://gym/${name}.tscn`)
    setCreatedNotice(opened.ok ? null : { name, notice: opened.message })
  }

  const created = (name: string, notice: string | null): void => {
    setCreating(false)
    setCreatedNotice(notice === null ? null : { name, notice })
    select(name)
    refreshRef.current()
  }

  // List keys: Shift+R and ↑/↓. Item keys live in GymItemPage.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keys.current = (event) => {
    if (ignoreKey(event) || !list || !list.addonPresent) return
    if (event.code === 'KeyR' && event.shiftKey) {
      if (list.runAll?.running || event.repeat || !list.items.some((row) => row.autoCheck)) return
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
  /** Scenes 모두 자동 확인 would run: none, and the button says why instead of ending with 건너뜀. */
  const autoChecks = list.items.filter((row) => row.autoCheck).length
  // A judged scene that takes input runs only with a saved attempt: that is what to do, not adding a judge.
  const runAllWhy = autoChecks > 0 ? null : list.items.some((row) => row.judged)
    ? '저장한 시도 없음 · 「직접 해 보기」로 시도 저장'
    : '자동 판정이 있는 장면 없음 · 에이전트에게 판정 맡기기'
  // 목록 칸 (Logic-Scene.dc.html): 검사 장면 with their state words, 새 검사 장면, and the bug memos and the run of all at
  // its foot.
  const listColumn = <section aria-label="검사 장면 목록" className="workspace-list logic-list">
    <h2 className="todo-group-head">검사 장면 <span>{list.items.length}</span></h2>
    {list.addonPresent && <GymAddonCard gameId={gameId} addon={addon} mode="old" />}
    {list.items.map((row) => {
      const open = expanded[row.name] ?? row.name === selected
      return <div className="gym-tree-scene" key={row.name}>
        <div className="gym-tree-head">
          <button type="button" className="todo-row logic-row" aria-current={row.name === selected ? 'true' : undefined}
            title={row.sub.map((part) => part.text).join('')} onClick={() => select(row.name)}>
            <span className="todo-row-title">{row.displayName}</span><span className="todo-row-task">{row.badge.text}</span>
          </button>
          {row.inputs.length > 0 && <button className="gym-tree-toggle" type="button" aria-expanded={open}
            aria-label={`${row.displayName} 결과 ${open ? '접기' : '펼치기'}`}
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
    {createdNotice && <p className="caption gym-runall" role="alert">{createdNotice.notice}
      {createdNotice.notice === NO_GODOT && <Button onClick={() => void pickGodot(createdNotice.name)}>Godot 실행 파일 고르기</Button>}</p>}
    {[error, itemError, bugsError].map((problem, i) => problem && <p key={i} className="sk-problem" role="alert">{problem}</p>)}
    <span className="logic-list-gap" />
    {list.addonPresent && list.items.length > 0 && <div className="logic-list-foot">
      <span className="caption">버그 메모 {bugs.filter((entry) => entry.memo).length} · 고침 확인 {bugs.filter((entry) => entry.memo?.state === 'verified').length}</span>
      <Button disabled={fixedChecking || Boolean(runAllView?.running) || !verified} disabledReason={verified ? null : '고침 확인한 메모 없음'} onClick={() => void runAll(true)}>
        {fixedChecking ? '다시 확인 중' : '고친 버그 다시 확인'}
      </Button>
      {/* The button stays while it runs (off), and the line below keeps its place before the first run. */}
      <Button keycapAfter="Shift+R" disabled={autoChecks === 0 || Boolean(runAllView?.running)} disabledReason={runAllView?.running ? null : runAllWhy}
        onClick={() => void runAll()}>{autoChecks > 0 ? `모두 검사 (${autoChecks}개)` : '모두 검사'}</Button>
      <div className="gym-runall" role="status">
        <span className="caption gym-runall-summary">{runAllView ? runAllView.label.split(' · ').map((part, index) =>
          <span key={part}>{index > 0 && ' · '}{part}</span>) : '\u00a0'}</span>
        <Button style={{ visibility: runAllView?.running ? 'visible' : 'hidden' }} disabled={!runAllView?.running} onClick={() => void window.wb.gymCancelRunAll(gameId)}>취소</Button>
      </div>
      {runAllNotice && <p className="caption gym-runall" role="alert">{runAllNotice}</p>}
    </div>}
  </section>

  if (!list.addonPresent) {
    return <LogicSetup gameId={gameId} list={listColumn}
      word={addon.state?.installed ? '검사 애드온 파일만 있음 · 꺼짐' : '검사 애드온 없음'} next={addon.state?.installed ? '다시 켜기' : '검사 애드온 넣기'}
      more={[{ label: '애드온 폴더 열기', onSelect: () => void window.wb.revealAddon() }]}>
      <GymAddonCard gameId={gameId} addon={addon} mode="setup" onChanged={loadList} />
    </LogicSetup>
  }
  if (list.items.length === 0) {
    return <LogicSetup gameId={gameId} word="검사 장면 없음" next="새 검사 장면" list={listColumn} more={[]}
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
      }} resultNotice={waitingForRun ? '결과 읽는 중' : withoutRun ? '검사 결과 없음' : null}
      refresh={() => refreshRef.current()} gymRevision={gymRevision} />
      : <LogicSetup gameId={gameId} word={itemError ? '읽지 못함' : '불러오는 중'} list={listColumn} more={[]} />}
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

  // Keep the entered title while using an ASCII name for the scene and script files.
  const trimmed = name.trim()
  const file = /^[A-Za-z0-9_]+$/.test(trimmed) ? trimmed : assetId(trimmed)
  const submit = async (): Promise<void> => {
    if (!file || busy) return
    setBusy(true)
    try {
      const result = await window.wb.gymNewItem(gameId, file, trimmed)
      if (result.ok) {
        onDone(file, result.message)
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
        className="input"
        aria-label="새 검사 장면 이름"
        placeholder="예: 점프 시험"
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
      <span className="gym-new-actions">
        <Button disabled={!file || busy} onClick={() => void submit()}>만들기</Button>
        <span className="caption"><Keycap>Enter</Keycap> 만들기 · <Keycap>Esc</Keycap> 취소</span>
      </span>
      {message && (
        <span className="caption" role="alert">
          {message}
        </span>
      )}
    </div>
  )
}
