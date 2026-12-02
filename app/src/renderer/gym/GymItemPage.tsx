import { useEffect, useMemo, useRef, useState } from 'react'
import type { ActionResult, GymItemView } from '../../shared/types'
import { errorText } from '../input'
import { Button, FloatingPanel, ReviewLayout, RichText, ScreenHeader, useScreenHelp, type MoreItem, type ScreenHelp } from '../ui'
import { BugMemoPanel, type BugMemoSelection, type BugMemoStart } from './BugMemoPanel'
import { ConfigCard } from './item/ConfigCard'
import { InputCard } from './item/InputCard'
import { JudgmentRow, useJudgment } from './item/judgment'
import { LogicAgentCard } from './item/LogicAgentCard'
import { LogicRequest, type AskState } from './item/LogicRequest'
import { ResultCard } from './item/ResultCard'
import { ignoreKey } from './keys'
import { PlayConnection } from './PlayConnection'

export type GymItemTab = 'input' | 'result' | 'bugs'

interface Props {
  tab: GymItemTab
  setTab: (tab: GymItemTab) => void
  selectInput: (name: string) => void
  evidence: boolean
  resultNotice: string | null
  gameId: string
  view: GymItemView
  /** Show this run in the result card; null = the default run. */
  selectRun: (runId: string | null, evidence?: boolean) => void
  refresh: () => void
  /** Counts this game's gym changes (LogicGym listens once): the agent report and earlier requests read again. */
  gymRevision: number
}

/** One gym item page; Gym / Attempts / Result artboards are three states of it. */
export function GymItemPage({ gameId, view, selectRun, refresh, gymRevision, tab, setTab, selectInput, resultNotice, evidence }: Props) {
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
  const checkSelectedRun = (): void => {
    if (pending.current.has('check') || !view.result?.failure) return
    const input = view.result.failure.inputPath?.split('/').at(-1)?.slice(0, -5)
    if (!input || view.savedInputs.some(({ name }) => name === input)) selectInput(input ?? '입력 없음')
    else selectRun(null)
    void act('check', () => window.wb.gymRun(gameId, view.name), false)
  }
  const openEditor = (): Promise<void> => act('editor', () => window.wb.openGodotEditor(gameId, `res://${view.scenePath}`), false)
  const save = async (sessionId: string, attempt: number): Promise<void> => {
    if (pending.current.has('check')) return
    setSaving(attempt)
    await act('check', async () => {
      const saved = await window.wb.gymSaveAttempt(gameId, view.name, sessionId, attempt)
      if (saved.ok && saved.failureRunId) {
        selectRun(saved.failureRunId, true)
        setTab('result')
      }
      return saved
    }, true)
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
    // The screen's Enter runs the 주 버튼 (V4b re-review P3); in the request field Enter sends nothing.
    if (askFirst) { if (askReady) askState?.send() }
    else if (primary === 'run' && runEnabled) void run()
    if (primary === 'open_editor') void openEditor()
    const attempt = session?.attempts.find((a) => a.primary)
    if (primary === 'save' && session && attempt && !attempt.savedAs && saving === null) void save(session.session, attempt.n)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => keys.current(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Logic-Scene.dc.html (V4): the 상태 줄 says the next step and the 주 버튼 is it; its sentence and the page's own go
  // to "?". 입력, 결과 and 버그 메모 are the stage's tabs; 판단 is the 읽는 줄; the agent's report and 게임과 연결 are the
  // side panel, with 에이전트에게 맡길 것 at its foot.
  // A reproduced failure goes to the agent first (its sentence says so): 에이전트에게 맡기기 is the 주 버튼 then, and
  // 자동 확인 beside it (V4b review P2: the 상태 줄's 다음 is the 주 버튼).
  const askFirst = statusLine.primary === 'run' && statusLine.sentence.includes('에이전트에게')
  const [askState, setAskState] = useState<AskState | null>(null)
  const askReady = askState !== null && !askState.disabled
  const primaryAttempt = session?.attempts.find((a) => a.primary && !a.savedAs) ?? null
  const subText = (statusLine.sub ?? []).map((part) => part.text).join('')
  // Kept the same object while its sentences are the same (useScreenHelp sets it on every new one).
  const help: ScreenHelp = useMemo(() => ({ topic: 'gym', items: [
    statusLine.sentence, ...(subText ? [subText] : []),
    ...(statusLine.playDisabledReason ? [`직접 해 보기가 꺼진 이유: ${statusLine.playDisabledReason}`] : []),
    ...(statusLine.runDisabledReason ? [`자동 확인이 꺼진 이유: ${statusLine.runDisabledReason}`] : []),
    '직접 해 보기는 별도 Godot 창에서 진행합니다. 저장한 입력과 검사 결과는 이 화면에 모입니다.',
    'Godot 창에서 F5를 누를 때마다 시도 하나가 끝납니다. 창을 닫으면 시도가 입력 탭에 나옵니다. 실패한 시도를 저장하면 그 입력으로 자동 확인합니다.',
    'R은 저장한 입력을 모두 돌립니다. 다시 보기는 저장한 입력을 지금 코드로 Godot 창에서 재생합니다. 지우면 휴지통으로 옮깁니다.',
    '판단(G 좋음, F 수정 필요, M 메모)은 입력하면 바로 저장합니다.'
  ] }), [statusLine.sentence, subText, statusLine.playDisabledReason, statusLine.runDisabledReason])
  useScreenHelp(help)
  const nextStep = statusLine.primary === 'save' && primaryAttempt ? `다음: 시도 ${primaryAttempt.n} 저장 · 저장하면 이 입력으로 자동 확인`
    : statusLine.primary === 'play' ? '다음: 직접 해 보기'
      // A failure the agent is to fix first (its sentence says so): then R checks again.
      // A bug memo being edited is saved first (V4b re-review P3); else the field is empty.
      : askFirst ? (askReady ? '다음: 에이전트에게 맡기기 · 고친 뒤 자동 확인' : `다음: ${askState?.wait ?? '맡길 것 적기'}`)
      : statusLine.primary === 'run' ? '다음: 자동 확인'
        : statusLine.primary === 'open_editor' ? '다음: Godot 에디터에서 장면 열기'
          : statusLine.sentence.replace(/[.。]$/, '')
  // Why a button is off is its title and in "?" (lead decision), not a line under it. Enter runs whichever is the 주
  // 버튼 (as since round 1), so the 주 버튼 carries its keycap.
  const playButton = (primary: boolean) => <Button variant={primary ? 'primary' : 'ghost'} keycapAfter={primary ? 'Enter' : undefined} disabled={!playEnabled}
    title={statusLine.playDisabledReason ?? undefined} onClick={() => void play()}>직접 해 보기</Button>
  const runButton = (primary: boolean) => <Button variant={primary ? 'primary' : 'ghost'} keycap="R" keycapAfter={primary ? 'Enter' : undefined} disabled={!runEnabled}
    title={statusLine.runDisabledReason ?? undefined} onClick={() => void run()}>자동 확인</Button>
  const primary = statusLine.primary === 'save' && session && primaryAttempt
    ? <Button variant="primary" keycapAfter="Enter" disabled={saving !== null} onClick={() => void save(session.session, primaryAttempt.n)}>시도 {primaryAttempt.n} 저장</Button>
    : statusLine.primary === 'play' ? playButton(true)
      : askFirst ? <Button variant="primary" keycapAfter="Enter" disabled={!askReady} title={askState?.reason ?? undefined}
        onClick={() => askState?.send()}>에이전트에게 맡기기</Button>
      : statusLine.primary === 'run' ? runButton(true)
        : statusLine.primary === 'open_editor' ? <Button variant="primary" keycapAfter="Enter" onClick={() => void openEditor()}>Godot 에디터에서 장면 열기</Button> : undefined
  const more: MoreItem[] = [
    { label: '장면 구성', onSelect: () => setConfigOpen(true) },
    ...(statusLine.primary === 'open_editor' ? [] : [{ label: 'Godot 에디터에서 장면 열기', onSelect: () => void openEditor() }]),
    { label: '파일 위치 열기', onSelect: () => void window.wb.revealInFinder(gameId, view.scenePath) }
  ]
  const head = <ScreenHeader title={view.name} meta={`검사 장면 · ${view.gameName}`}
    status={{ word: statusLine.badge?.text ?? '검사 장면', rest: nextStep, live: true }}
    actions={<>{statusLine.primary !== 'play' && playButton(false)}{(statusLine.primary !== 'run' || askFirst) && runButton(false)}</>} more={more} primary={primary} />
  const tabs = [{ id: 'input', label: '입력' }, { id: 'result', label: `결과 ${view.history.length}` }, { id: 'bugs', label: '버그 메모' }] as const
  const viewBar = <>
    <div className="view-tabs" role="group" aria-label="검사 장면 보기">
      {tabs.map((item) => <button key={item.id} type="button" className="view-tab" aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}
    </div>
    <span className="view-gap" />
    <span className="caption"><RichText value={view.headerLine} /></span>
  </>
  const stage = <div className="gym-frame-stage">
    <div className="gym-frame-tab" hidden={tab !== 'input'} role="region" aria-label="입력 탭">
      {view.expect && <div className="gym-expect"><span className="caption">기대 결과</span><span>{view.expect}</span></div>}
      {view.showCards ? <InputCard
        gameId={gameId}
        view={view}
        saving={{ attempt: saving, onSave: (s, n) => void save(s, n) }}
        actions={{
          selectInput,
          clearResult: () => selectRun(null),
          refresh,
          onNotice: setNotice,
          onReplay: (name) => void replay(name),
          onBug: (input) => { setTab('bugs'); setBugStart((current) => ({ nonce: (current?.nonce ?? 0) + 1, input })) }
        }}
        opened={{ name: openedInput, set: setOpenedInput }}
        cardRef={inputCard}
      /> : <ConfigCard view={view} onOpenEditor={() => void openEditor()} />}
    </div>
    <div className="gym-frame-tab" hidden={tab !== 'result'} role="region" aria-label="결과 탭">
      {view.showCards ? <ResultCard gameId={gameId} view={view} selectRun={(id) => selectRun(id, true)} onCheck={checkSelectedRun} refresh={refresh} resultNotice={resultNotice} /> : <p className="caption">맵과 배치를 채우면 결과가 생김</p>}
    </div>
    <div className="gym-frame-tab" hidden={tab !== 'bugs'} role="region" aria-label="버그 메모 탭">
      <BugMemoPanel gameId={gameId} view={view} start={bugStart} onSelect={setBug} onReplay={(input) => void replay(input)} />
    </div>
  </div>
  const side = <div className="review-side gym-frame-side">
    <LogicAgentCard gameId={gameId} item={view.name} gymRevision={gymRevision} canOpen={(name) => view.savedInputs.some((row) => row.name === name)}
      onOpen={(name, runId) => {
        setTab('input')
        setOpenedInput(name)
        selectRun(runId)
        inputCard.current?.scrollIntoView({ block: 'nearest' })
      }} />
    <PlayConnection gameId={gameId} />
  </div>
  return <>
    <ReviewLayout rootLabel={`${view.name} 검사 장면`} label="검사 장면 무대" wide head={head} view={viewBar} stage={stage}
      read={session ? <JudgmentRow judgment={judgment} memoRef={memoRef} compact /> : undefined}
      side={side} foot={<LogicRequest gameId={gameId} scene={view.name} failure={evidence ? view.result?.failure ?? null : null} bug={bug} gymRevision={gymRevision} onRequest={askFirst ? setAskState : undefined} />}
      notice={notice ? <p>{notice}</p> : undefined}
      overlay={configOpen ? <FloatingPanel id="gym-item-config" title="장면 구성" onClose={() => setConfigOpen(false)} size={lowRight(600, 560)}>
        <ConfigCard view={view} onOpenEditor={() => void openEditor()} />
      </FloatingPanel> : undefined} />
  </>
}

/** A panel's first place: low on the right, clear of the head's buttons and the status card's actions. */
function lowRight(width: number, height: number): { width: number; height: number; y: number } {
  const fit = Math.min(height, window.innerHeight - 120)
  return { width, height: fit, y: Math.max(64, window.innerHeight - fit - 24) }
}

/** Actions that exclude each other: one Godot window; one headless check (R, save check) per item. */
type Lane = 'window' | 'check' | 'editor'
