import { useEffect, useRef, useState } from 'react'
import type { ActionResult, GymItemView } from '../../shared/types'
import { errorText } from '../input'
import { Badge, Button, Card, FloatingPanel, Icon, RichText } from '../ui'
import { BugMemoPanel, type BugMemoSelection, type BugMemoStart } from './BugMemoPanel'
import { ConfigCard } from './item/ConfigCard'
import { InputCard } from './item/InputCard'
import { useJudgment } from './item/judgment'
import { LogicAgentCard } from './item/LogicAgentCard'
import { LogicRequest } from './item/LogicRequest'
import { ResultCard } from './item/ResultCard'
import { ignoreKey } from './keys'
import { PlayConnection } from './PlayConnection'

interface Props {
  gameId: string
  view: GymItemView
  /** Show this run in the result card; null = the default run. */
  selectRun: (runId: string | null) => void
  refresh: () => void
  /** Counts this game's gym changes (LogicGym listens once): the agent report and earlier requests read again. */
  gymRevision: number
}

/** One gym item page; Gym / Attempts / Result artboards are three states of it. */
export function GymItemPage({ gameId, view, selectRun, refresh, gymRevision }: Props) {
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState<number | null>(null)
  const [bugStart, setBugStart] = useState<BugMemoStart | null>(null)
  const [bug, setBug] = useState<BugMemoSelection>({ entry: null, dirty: false })
  const [configOpen, setConfigOpen] = useState(false)
  const [openedInput, setOpenedInput] = useState<string | null>(null)
  const inputCard = useRef<HTMLDivElement>(null)
  const memoRef = useRef<HTMLInputElement>(null)
  /** Actions still waiting for main: a double-click or a repeated key must not start them twice. */
  const pending = useRef(new Set<Lane>())
  const { statusLine, session } = view
  const runEnabled = statusLine.runDisabledReason === null
  const playEnabled = statusLine.playDisabledReason === null

  const act = async (lane: Lane, start: () => Promise<ActionResult>, resetRun: boolean): Promise<void> => {
    if (pending.current.has(lane)) return
    pending.current.add(lane)
    setNotice(null)
    if (resetRun) selectRun(null)
    try {
      const result = await start()
      if (!result.ok) setNotice(result.message)
    } catch (e) {
      setNotice(errorText(e))
    } finally {
      pending.current.delete(lane)
    }
    refresh()
  }

  const play = (): Promise<void> => act('window', () => window.wb.gymPlay(gameId, view.name), false)
  const replay = (inputName: string): Promise<void> => act('window', () => window.wb.gymReplay(gameId, view.name, inputName), false)
  const run = (): Promise<void> => act('check', () => window.wb.gymRun(gameId, view.name), true)
  const openEditor = (): Promise<void> => act('editor', () => window.wb.openGodotEditor(gameId, `res://${view.scenePath}`), false)
  const save = async (sessionId: string, attempt: number): Promise<void> => {
    if (pending.current.has('check')) return
    setSaving(attempt)
    await act('check', () => window.wb.gymSaveAttempt(gameId, view.name, sessionId, attempt), true)
    setSaving(null)
  }

  const judgment = useJudgment(gameId, view.name, session, refresh, setNotice)

  // Latest handlers for the key listener, without re-subscribing on every render.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keys.current = (event) => {
    // Held keys repeat: G/F would toggle back and forth, R / Enter would start again.
    if (ignoreKey(event) || event.repeat) return
    // event.code, not event.key: with the Korean input source R arrives as ㄱ.
    const key = event.code
    if (key === 'KeyR' && !event.shiftKey) {
      if (!runEnabled) return
      event.preventDefault()
      void run()
      return
    }
    if (event.shiftKey) return
    if ((key === 'KeyG' || key === 'KeyF') && session) {
      event.preventDefault()
      judgment.toggle(key === 'KeyG' ? 'good' : 'fix')
      return
    }
    if (key === 'KeyM' && session) {
      event.preventDefault()
      memoRef.current?.focus()
      return
    }
    if (event.key !== 'Enter') return
    if (event.target instanceof HTMLElement && event.target.closest('button, a')) return
    const primary = statusLine.primary
    if (primary === 'play' && playEnabled) void play()
    if (primary === 'run' && runEnabled) void run()
    if (primary === 'open_editor') void openEditor()
    const attempt = session?.attempts.find((a) => a.primary)
    if (primary === 'save' && session && attempt && !attempt.savedAs && saving === null) void save(session.session, attempt.n)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => keys.current(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <main className="detail-col gym-detail" aria-label={`${view.name} 검사 장면`}>
      <div className="gym-head">
        <div className="gym-head-text">
          <div className="eyebrow">{view.gameName} · gym</div>
          <h1 className="h-page">{view.name}</h1>
          {view.expect && (
            <div className="gym-expect">
              <span className="caption">기대 결과</span>
              <span>{view.expect}</span>
            </div>
          )}
          <div className="caption">
            <RichText value={view.headerLine} />
          </div>
          <p className="caption">직접 해 보기는 별도 Godot 창에서 진행합니다. 저장한 입력과 검사 결과는 이 화면에 모입니다.</p>
          <LogicRequest gameId={gameId} scene={view.name} bug={bug} gymRevision={gymRevision} />
        </div>
        <div className="gym-actions">
          <Button pressed={configOpen} onClick={() => setConfigOpen((open) => !open)}>장면 구성</Button>
          <Button icon={<Icon name="folder" />} onClick={() => void window.wb.revealInFinder(gameId, view.scenePath)}>
            파일 위치 열기
          </Button>
        </div>
      </div>

      <PlayConnection gameId={gameId} />

      <Card className="gym-status" aria-label="상태">
        <div className="gym-status-text">
          <div className="gym-line">
            {statusLine.badge && <Badge {...statusLine.badge} />}
            <span className="gym-sentence">{statusLine.sentence}</span>
          </div>
          {statusLine.sub && (
            <div className="gym-sub">
              <RichText value={statusLine.sub} />
            </div>
          )}
          {notice && (
            <div className="gym-sub" role="alert">
              {notice}
            </div>
          )}
        </div>
        <div className="gym-actions">
          {/* 항목 구성 floats in a panel now; its editor button stays here while it is this state's main action. */}
          {statusLine.primary === 'open_editor' && (
            <Button variant="primary" icon={<Icon name="external" />} onClick={() => void openEditor()}>
              Godot 에디터에서 장면 열기
            </Button>
          )}
          <Button
            variant={statusLine.primary === 'play' ? 'primary' : 'ghost'}
            icon={<Icon name="play" />}
            disabled={!playEnabled}
            disabledReason={statusLine.playDisabledReason}
            onClick={() => void play()}
          >
            직접 해 보기
          </Button>
          <Button
            variant={statusLine.primary === 'run' ? 'primary' : 'ghost'}
            keycap="R"
            disabled={!runEnabled}
            disabledReason={statusLine.runDisabledReason}
            onClick={() => void run()}
          >
            자동 확인
          </Button>
        </div>
      </Card>

      <div className="gym-check-main">
        {view.showCards && <>
        <InputCard
          gameId={gameId}
          view={view}
          saving={{ attempt: saving, onSave: (s, n) => void save(s, n) }}
          judgment={{ state: judgment, memoRef }}
          actions={{
            selectRun,
            refresh,
            onNotice: setNotice,
            onReplay: (name) => void replay(name),
            onBug: (input) => setBugStart((current) => ({ nonce: (current?.nonce ?? 0) + 1, input }))
          }}
          opened={{ name: openedInput, set: setOpenedInput }}
          cardRef={inputCard}
        />
        <ResultCard gameId={gameId} view={view} selectRun={selectRun} />
        </>}
        <LogicAgentCard gameId={gameId} item={view.name} gymRevision={gymRevision} canOpen={(name) => view.savedInputs.some((row) => row.name === name)}
          onOpen={(name, runId) => {
            setOpenedInput(name)
            selectRun(runId)
            inputCard.current?.scrollIntoView({ block: 'nearest' })
          }} />
        <BugMemoPanel gameId={gameId} view={view} start={bugStart} onSelect={setBug} onReplay={(input) => void replay(input)} />
      </div>
      {/* Inside the page, so its keys are ignored like the page's other dialogs (ignoreKey). */}
      {configOpen && (
        <FloatingPanel id="gym-item-config" title="장면 구성" onClose={() => setConfigOpen(false)} size={lowRight(600, 560)}>
          <ConfigCard view={view} onOpenEditor={() => void openEditor()} />
        </FloatingPanel>
      )}
    </main>
  )
}

/** A panel's first place: low on the right, clear of the head's buttons and the status card's actions. */
function lowRight(width: number, height: number): { width: number; height: number; y: number } {
  const fit = Math.min(height, window.innerHeight - 120)
  return { width, height: fit, y: Math.max(64, window.innerHeight - fit - 24) }
}

/** Actions that exclude each other: one Godot window; one headless check (R, save check) per item. */
type Lane = 'window' | 'check' | 'editor'
