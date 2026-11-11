import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { kindOf, type ReadyAssetKind } from '../../../shared/maker/kinds'
import type { MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Button } from '../../ui'
import { CriteriaForm } from './CriteriaForm'
import { KindPicker } from './KindPicker'
import { MakerActions } from './MakerActions'
import { Progress } from './Progress'
import { RequestPreview } from './RequestPreview'
import { screenOf } from './kindScreens'
import './maker.css'

type Phase = 'tune' | 'criteria' | 'requests' | 'progress'

const PHASES: { id: Phase; label: string }[] = [
  { id: 'tune', label: '1 뼈대' },
  { id: 'criteria', label: '2 기준' },
  { id: 'requests', label: '3 요청' },
  { id: 'progress', label: '4 제작' }
]

interface MakerPanelProps {
  gameId: string
  gameName: string
  /** null = a new asset (시점·종류 고르기). */
  char: string | null
  onCreated: (char: string) => void
  onUpdated: () => Promise<void>
  onDeleted: () => void
  registered: boolean
  onRegistered: (name: string) => Promise<void>
  onClose: () => void
  /** 새 에셋 → 이펙트/스킬: not image-making kinds; the asset tab opens their own editors. */
  onPlayAsset?: (kind: 'effect' | 'skill') => void
}

/**
 * 새 에셋 in the asset tab's detail column: 종류별 설정 → 기준 → 요청 → 제작.
 * Re-reads makerGet on every `maker` change (the agent writing status.json) and after each save.
 */
export function MakerPanel({ gameId, gameName, char, onCreated, onUpdated, onDeleted, registered, onRegistered, onClose, onPlayAsset }: MakerPanelProps) {
  const [view, setView] = useState<MakerView | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase | null>(null)
  /** 새 에셋: the kind picked (null = still choosing). */
  const [kind, setKind] = useState<ReadyAssetKind | null>(null)
  /** The setup's save chain: a step change waits for it, so the next screen opens on the saved view. */
  const saving = useRef<Promise<void>>(Promise.resolve())
  const page = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    if (char === null) return
    try {
      setView(await window.wb.makerGet(gameId, char))
      setError(null)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setLoaded(true)
    }
  }, [gameId, char])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(
    () =>
      window.wb.onChanged((event) => {
        if (event.gameId !== gameId || event.scope !== 'maker') return
        void load()
      }),
    [gameId, load]
  )

  // An asset with saved requests opens on 제작; otherwise on its setup screen.
  const shown: Phase = phase ?? (view?.job.sent ? 'progress' : 'tune')
  useLayoutEffect(() => {
    const resize = (): void => {
      const el = page.current
      if (el === null) return
      el.style.setProperty('--mk-page-height', `${Math.max(360, window.innerHeight - el.getBoundingClientRect().top - 40)}px`)
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [shown, loaded, view?.fileProblem, error])
  const screen = screenOf(view ? kindOf(view.spec) : kind ?? 'character')
  const Setup = screen?.setup
  const subtitle = view
    ? `${gameName} · ${screen?.summary(view) ?? ''}`
    : `${gameName} · ${kind === null ? '시점과 종류 고르기' : `${screen?.label ?? ''} 시작하기`}`

  // 기준 and 요청 stay off while the side view cannot be drawn, like the editor's 기준 정하기 (§3-7).
  const ready = view !== null && (screen?.ready(view) ?? false)
  const enabled = (id: Phase): boolean => {
    if (view === null) return id === 'tune'
    if (id === 'progress') return view.job.sent
    return id === 'tune' || ready
  }

  if (char !== null && !loaded) return <p role="status" className="placeholder">에셋을 불러오는 중…</p>

  const phaseNavigation = <nav aria-label="만들기 단계" className="mk-steps">
    <p className="eyebrow">제작 순서</p>
    <ol>
      {PHASES.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            className="mk-step"
            aria-current={p.id === shown ? 'step' : undefined}
            disabled={!enabled(p.id)}
            onClick={() => { void saving.current.then(() => setPhase(p.id)) }}
          >
            {p.id === 'tune' ? screen?.firstTab ?? p.label : p.label}
          </button>
        </li>
      ))}
    </ol>
  </nav>

  return (
    <>
      <div className="detail-head mk-head">
        <div className="detail-title">
          <div className="eyebrow">{subtitle}</div>
          <h1 className="h-section">{char !== null ? `새 ${screen?.label ?? '에셋'} · ${view?.displayName ?? char}` : kind === null ? '새 에셋' : `새 ${screen?.label ?? '에셋'}`}</h1>
        </div>
        {char === null && kind !== null && <Button onClick={() => setKind(null)}>종류 다시 고르기</Button>}
        {char === null && <Button onClick={onClose}>그만두기</Button>}
        {view && <MakerActions gameId={gameId} view={view} beforeAction={() => saving.current}
          onRenamed={async () => { await load(); await onUpdated() }} onDeleted={onDeleted} />}
      </div>

      <div className={`mk-workspace${shown === 'progress' ? ' mk-workspace-progress' : ''}`}>
      {shown !== 'progress' && phaseNavigation}

      <div className="mk-workarea">
      {view?.fileProblem && (
        <details className="mk-message">
          <summary>제작 기록을 읽을 수 없습니다. 자세히</summary>
          <p role="alert">{view.fileProblem}</p>
        </details>
      )}
      {error && <p className="placeholder">{error}</p>}
      {char === null && kind === null && <KindPicker gameId={gameId} onPick={setKind} onPlayAsset={onPlayAsset} />}
      {char === null && kind !== null && Setup && <Setup gameId={gameId} view={null} onCreated={onCreated} onSaved={load} saving={saving} onNext={() => setPhase('criteria')} />}
      {char !== null && loaded && view === null && !error && <p className="placeholder">이 에셋의 기준을 읽을 수 없습니다.</p>}
      {view && shown === 'tune' && Setup && (
        <Setup gameId={gameId} view={view} onCreated={onCreated} onSaved={load} saving={saving} onNext={() => setPhase('criteria')} />
      )}
      {view && shown !== 'tune' && <div ref={page} className="mk-page">
      {shown === 'criteria' && <CriteriaForm gameId={gameId} view={view} onSaved={load} onNext={() => setPhase('requests')} onSkeleton={() => setPhase('tune')} />}
      {shown === 'requests' && (
        <RequestPreview gameId={gameId} view={view} onSent={() => void load()} onProgress={() => setPhase('progress')} />
      )}
      {shown === 'progress' && <Progress gameId={gameId} view={view} navigation={phaseNavigation} registered={registered} onRegistered={onRegistered} onChanged={() => void load()} onRequests={() => setPhase('requests')} />}
      </div>}
      </div>
      </div>
    </>
  )
}
