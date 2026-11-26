import { useCallback, useEffect, useRef, useState } from 'react'
import type { GymItemView, GymListView } from '../../shared/types'
import type { BugMemoEntry } from '../../shared/bugMemos'
import { errorText } from '../input'
import { Badge, Button, Icon, Keycap, RichText } from '../ui'
import { GymItemPage } from './GymItemPage'
import { ignoreKey } from './keys'
import { PlayConnection } from './PlayConnection'
import type { AssetLocation } from '../assets/AssetsTab'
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
export function SkillsTab({ gameId, initialMode, initialPlay, assetLocation, onAsset, experimentFocus, onLogic, onOpenSettings }: {
  gameId: string
  initialMode: SkillsMode
  /** Effect or skill to open in 목록 (id null: a new one), or the skill 스킬·피격 실험 starts from. */
  initialPlay: PlayOpen | null
  /** A registered character motion opened in 자유 실험 from 에셋 (에셋으로 돌아가기). */
  assetLocation: AssetLocation | null
  onAsset: (location: AssetLocation) => void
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
    <PlayLibrary key={library.key} gameId={gameId} initial={library.play} onOpenSettings={onOpenSettings} onCombat={combat} onFree={() => { setPlayLocation(null); setMode('effects') }} /></div></main>
  if (mode === 'experiments' && page) return <main className="gym-workspace"><div className="skills-library">
    <ExperimentSheet key={`${page.id}:${page.stage?.nonce ?? 0}`} gameId={gameId} experimentId={page.id} attemptId={page.attempt} layout="page" stage={page.stage}
      onLogic={onLogic} onOpenSkill={(id) => openPlay({ kind: 'skill', id })} onOpenSettings={onOpenSettings} onClose={() => setMode('library')} onCombat={combat} /></div></main>
  // 자유 실험 is a screen of its own (FX-Lab.dc.html): its 화면 머리 has the way back and where it was opened from.
  const returnTo = playLocation ? { label: playLocation.kind === 'skill' ? '스킬로 돌아가기' : '이펙트로 돌아가기', onClick: () => openPlay(playLocation) }
    : assetLocation ? { label: '에셋으로 돌아가기', onClick: () => onAsset(assetLocation) } : null
  if (mode === 'effects') return <main className="gym-workspace"><div className="skills-library">
    <EffectsLab gameId={gameId} assetLocation={assetLocation} onAsset={onAsset} playLocation={playLocation} onPlayAsset={openPlay} onExperiment={experiment}
      frame={{ onList: () => setMode('library'), returnTo, problem }} /></div></main>
  // 스킬·피격 실험 (V4) has the same frame as 자유 실험: its 화면 머리 has the way back and where it was opened from.
  if (mode === 'combat') return <main className="gym-workspace"><div className="skills-library">
    <CombatLab gameId={gameId} playLocation={playLocation} onPlayAsset={openPlay} onExperiment={experiment}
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
  const [message, setMessage] = useState<string | null>(null)
  return <main className="gym-workspace">
    <header className="gym-workspace-head"><div><div className="eyebrow">로직 검사</div><h1 className="h-page">맵 위에서 로직이 맞게 도는지 확인하기</h1></div>
      {message && <span role="status" className="caption">{message}</span>}
      <Button icon={<Icon name="external" />} onClick={() => void window.wb.openGodotEditor(gameId).then((r) => setMessage(r.ok ? null : r.message))}>Godot에서 열기</Button>
    </header>
    <div className="gym-logic"><LogicGym key={focus ?? ''} gameId={gameId} focus={focus} /></div>
  </main>
}

/** Real gym items, captured inputs and Godot run results. */
function LogicGym(props: { gameId: string; focus: string | null }) {
  const { gameId, focus } = props
  const [list, setList] = useState<GymListView | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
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

  const loadItem = useCallback(async () => {
    const req = ++itemReq.current
    if (!selected) {
      setView(null)
      return
    }
    try {
      const next = await window.wb.getGymItem(gameId, selected, runId)
      if (req !== itemReq.current) return
      setView(next)
    } catch (e) {
      setError(errorText(e))
    }
  }, [gameId, selected, runId])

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

  const select = (name: string): void => {
    setSelected(name)
    setRunId(null)
    void window.wb.setLast({ gameId, tab: 'logic', item: name })
  }

  const runAll = async (fixed = false): Promise<void> => {
    if (runAllPending.current) return
    runAllPending.current = true
    setRunAllNotice(null)
    setRunId(null)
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

  if (!list.addonPresent) {
    return (
      <main className="detail-col gym-empty">
        <div className="gym-empty-inner">
          <h1 className="h-sheet">로직 검사 애드온을 게임에 넣으세요</h1>
          <p className="secondary">
            게임의 <span className="mono">addons/</span>에 gym 폴더를 넣으면, Godot에서 한 조작을 기록해 두고 같은 조작으로 다시 검사할 수 있습니다.
          </p>
          <PlayConnection key={gameId} gameId={gameId} />
          <Button icon={<Icon name="folder" />} onClick={() => void window.wb.revealAddon()}>
            파일 위치 열기
          </Button>
        </div>
      </main>
    )
  }

  if (list.items.length === 0) {
    return (
      <main className="detail-col gym-empty">
        <div className="gym-empty-inner">
          <h1 className="h-sheet">검사 장면이 없습니다</h1>
          <p className="secondary">검사 장면 하나는 "이 맵에서 이렇게 하면 이렇게 된다"를 확인합니다.</p>
          {!creating && (
            <Button variant="primary" icon={<Icon name="plus" />} onClick={() => setCreating(true)}>
              새 검사 장면
            </Button>
          )}
          {creating && <NewItemForm gameId={gameId} onDone={created} onCancel={() => setCreating(false)} />}
          <p className="caption">에이전트가 게임의 gym 폴더에 장면을 만들어도 여기에 바로 나옵니다.</p>
          <PlayConnection key={gameId} gameId={gameId} />
        </div>
      </main>
    )
  }

  const { runAll: runAllView } = list

  return (
    <>
      <section aria-label="검사 장면 목록" className="list-col">
        <div className="list-head">
          <span className="eyebrow">검사 장면</span>
          <span className="caption">{list.items.length}</span>
        </div>
        <div className="gym-list-controls">
          <span className="caption">버그 메모 {bugs.filter((entry) => entry.memo).length}개 · 고침 확인 {bugs.filter((entry) => entry.memo?.state === 'verified').length}개</span>
          <Button disabled={fixedChecking || Boolean(runAllView?.running) || !bugs.some((entry) => entry.memo?.state === 'verified' && !entry.problem)}
            disabledReason={bugs.some((entry) => entry.memo?.state === 'verified' && !entry.problem) ? null : '고침 확인한 메모가 없습니다'} onClick={() => void runAll(true)}>
            {fixedChecking ? '다시 확인 중' : '고친 버그 다시 확인'}
          </Button>
          {!runAllView?.running && (
            <Button keycap="Shift+R" onClick={() => void runAll()}>
              모두 자동 확인
            </Button>
          )}
          {runAllView && (
            <div className="gym-runall" role="status">
              <span className="caption">{runAllView.label}</span>
              {runAllView.running && <Button onClick={() => void window.wb.gymCancelRunAll(gameId)}>취소</Button>}
            </div>
          )}
          {runAllNotice && (
            <p className="caption gym-runall" role="alert">
              {runAllNotice}
            </p>
          )}
          <Button variant="text" icon={<Icon name="plus" />} onClick={() => setCreating(true)} aria-expanded={creating}>
            새 검사 장면
          </Button>
          {createdNotice && (
            <p className="caption gym-runall" role="alert">
              {createdNotice}
            </p>
          )}
        </div>
        {creating && <NewItemForm gameId={gameId} onDone={created} onCancel={() => setCreating(false)} />}
        {list.items.map((row) => (
          <button
            key={row.name}
            type="button"
            className="list-row gym-list-row"
            aria-current={row.name === selected ? 'true' : undefined}
            onClick={() => select(row.name)}
          >
            <span className="gym-list-text">
              <span>{row.name}</span>
              <span className="caption">
                <RichText value={row.sub} />
              </span>
            </span>
            <Badge {...row.badge} />
          </button>
        ))}
      </section>

      {view && view.name === selected ? (
        <GymItemPage key={`${gameId}:${view.name}`} gameId={gameId} view={view} selectRun={setRunId} refresh={() => refreshRef.current()} gymRevision={gymRevision} />
      ) : (
        <main className="detail-col gym-detail"><PlayConnection key={gameId} gameId={gameId} /></main>
      )}
    </>
  )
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
