import { useCallback, useEffect, useRef, useState } from 'react'
import type { GymItemView, GymListView } from '../../shared/types'
import { errorText } from '../input'
import { Badge, Button, Icon, Keycap, RichText } from '../ui'
import { GymItemPage, ignoreKey } from './GymItemPage'
import type { AssetLocation } from '../assets/AssetsTab'
import { EffectsLab, type ExperimentStart, type PlayLocation } from './EffectsLab'
import { ExperimentsPanel, type ExperimentFocus } from './ExperimentsPanel'
import { reportGymMode } from '../control/appControl'
import { CombatLab } from './CombatLab'
import './gym.css'

/** 실험 (file-backed requests and attempts), 자유 실험 (local sprite preview) and 로직 검사 (Godot). */
export function GymTab({ gameId, assetLocation, onAsset, playLocation, onPlayAsset, experimentFocus }: {
  gameId: string; assetLocation: AssetLocation | null; onAsset: (location: AssetLocation) => void
  playLocation: PlayLocation | null; onPlayAsset: (location: PlayLocation) => void
  /** Workbench MCP asked to show an attempt: open 실험 on it. */
  experimentFocus: ExperimentFocus | null
}) {
  const [mode, setMode] = useState<'experiments' | 'effects' | 'combat' | 'logic'>(experimentFocus ? 'experiments' : assetLocation || playLocation ? 'effects' : 'logic')
  const focusNonce = experimentFocus?.nonce
  useEffect(() => { if (focusNonce !== undefined) setMode('experiments') }, [focusNonce])
  useEffect(() => {
    reportGymMode(mode)
    return () => reportGymMode(null)
  }, [mode])
  const [start, setStart] = useState<ExperimentStart | null>(null)
  const [logicFocus, setLogicFocus] = useState<string | null>(null)
  return <main className="gym-workspace">
    <header className="gym-workspace-head"><div><div className="eyebrow">GYM</div><h1 className="h-page">움직임과 손맛을 확인하기</h1></div>
      <nav aria-label="Gym 종류" className="gym-modes">
        <Button variant="segment" pressed={mode === 'experiments'} onClick={() => setMode('experiments')}>실험</Button>
        <Button variant="segment" pressed={mode === 'effects'} onClick={() => setMode('effects')}>자유 실험</Button>
        <Button variant="segment" pressed={mode === 'combat'} onClick={() => setMode('combat')}>스킬·피격</Button>
        <Button variant="segment" pressed={mode === 'logic'} onClick={() => setMode('logic')}>로직 검사</Button>
      </nav>
      {playLocation && <Button onClick={() => onPlayAsset(playLocation)}>{playLocation.kind === 'skill' ? '스킬로 돌아가기' : '이펙트로 돌아가기'}</Button>}
      {!playLocation && assetLocation && <Button onClick={() => onAsset(assetLocation)}>에셋으로 돌아가기</Button>}
    </header>
    {mode === 'logic' && <div className="gym-logic"><LogicGym key={logicFocus ?? ''} gameId={gameId} focus={logicFocus} /></div>}
    {mode === 'effects' && <EffectsLab gameId={gameId} assetLocation={assetLocation} onAsset={onAsset} playLocation={playLocation} onPlayAsset={onPlayAsset}
      onExperiment={(next) => { setStart(next); setMode('experiments') }} />}
    {mode === 'combat' && <CombatLab gameId={gameId} playLocation={playLocation} onPlayAsset={onPlayAsset} onExperiment={(next) => { setStart(next); setMode('experiments') }} />}
    {mode === 'experiments' && <ExperimentsPanel gameId={gameId} start={start} onStartUsed={() => setStart(null)} onPlayAsset={onPlayAsset}
      onLogic={(scene) => { setLogicFocus(scene); setMode('logic') }} focus={experimentFocus && experimentFocus.gameId === gameId ? experimentFocus : null} />}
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
  /** Created, but the editor did not open (e.g. no Godot path yet). */
  const [createdNotice, setCreatedNotice] = useState<string | null>(null)
  const runAllPending = useRef(false)
  const listReq = useRef(0)
  const itemReq = useRef(0)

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
  }, [loadList, loadItem])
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
        const restored = focused ?? (last.gameId === gameId && last.tab === 'gym' && next.items.some((i) => i.name === last.item) ? last.item : null)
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
    void window.wb.setLast({ gameId, tab: 'gym', item: name })
  }

  const runAll = async (): Promise<void> => {
    if (runAllPending.current) return
    runAllPending.current = true
    setRunAllNotice(null)
    setRunId(null)
    try {
      const result = await window.wb.gymRunAll(gameId)
      if (!result.ok) setRunAllNotice(result.message)
    } catch (e) {
      setRunAllNotice(errorText(e))
    } finally {
      runAllPending.current = false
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
          <h1 className="h-sheet">게임의 로직을 연결하세요</h1>
          <p className="secondary">
            <span className="mono">addons/gym/</span>을 연결하면 Godot에서 입력을 기록하고 같은 조건으로 다시 검사할 수 있습니다.
          </p>
          <ol className="gym-connect-steps"><li><strong>01 · 애드온 복사</strong><span>아래 폴더의 gym을 게임의 addons/ 안에 넣으세요.</span></li><li><strong>02 · 검사 장면 만들기</strong><span>Godot에서 확인할 상황을 gym/ 장면으로 만드세요.</span></li><li><strong>03 · 입력 기록 → 자동 확인</strong><span>직접 조작한 기록으로 같은 상황을 두 번 실행합니다.</span></li></ol><Button variant="primary" icon={<Icon name="folder" />} onClick={() => void window.wb.revealAddon()}>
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
          <h1 className="h-sheet">gym 항목이 없습니다</h1>
          <p className="secondary">항목 하나는 이 맵에서 이렇게 하면 이렇게 되는지 확인하는 장면 하나입니다.</p>
          {!creating && (
            <Button variant="primary" icon={<Icon name="plus" />} onClick={() => setCreating(true)}>
              새 항목
            </Button>
          )}
          {creating && <NewItemForm gameId={gameId} onDone={created} onCancel={() => setCreating(false)} />}
          <p className="caption">코딩 에이전트가 gym/에 장면을 만들어도 여기에 바로 나옵니다.</p>
        </div>
      </main>
    )
  }

  const { runAll: runAllView } = list

  return (
    <>
      <section aria-label="gym 항목 목록" className="list-col">
        <div className="list-head">
          <span className="eyebrow">gym 항목</span>
          <span className="caption">{list.items.length}</span>
        </div>
        <div className="gym-list-controls">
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
            새 항목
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
        <GymItemPage key={view.name} gameId={gameId} view={view} selectRun={setRunId} refresh={() => refreshRef.current()} />
      ) : (
        <main className="detail-col gym-detail" />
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
      if (result.created) {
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
        aria-label="새 항목 이름"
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
