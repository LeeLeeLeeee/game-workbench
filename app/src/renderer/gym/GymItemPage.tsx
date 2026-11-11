import { useEffect, useRef, useState, type RefObject } from 'react'
import type { ActionResult, GymItemView, PlaySessionView, Verdict } from '../../shared/types'
import { blurOnEscape, errorText } from '../input'
import { Badge, Button, Card, Chip, Icon, Keycap, RichText, ValueChip } from '../ui'
import { ValueGraph } from './ValueGraph'

interface Props {
  gameId: string
  view: GymItemView
  /** Show this run in the result card; null = the default run. */
  selectRun: (runId: string | null) => void
  refresh: () => void
}

/** Keys never act while the user types or a dialog is open. */
export function ignoreKey(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return true
  const target = event.target
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target.closest('input, textarea, select, dialog, [role="dialog"]')) return true
  return false
}

/** One gym item page; Gym / Attempts / Result artboards are three states of it. */
export function GymItemPage({ gameId, view, selectRun, refresh }: Props) {
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState<number | null>(null)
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

  const judgment = useJudgment(gameId, view.name, session, refresh)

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
    <main className="detail-col gym-detail" aria-label={`${view.name} 항목`}>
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
        </div>
        <Button icon={<Icon name="folder" />} onClick={() => void window.wb.revealInFinder(gameId, view.scenePath)}>
          파일 위치 열기
        </Button>
      </div>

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

      <div className="gym-check-workspace" data-has-cards={view.showCards}>
        {view.showCards && (
          <div className="gym-check-main">
            <InputCard
              gameId={gameId}
              view={view}
              saving={saving}
              onSave={(s, n) => void save(s, n)}
              selectRun={selectRun}
              refresh={refresh}
              judgment={judgment}
              memoRef={memoRef}
              onReplay={(name) => void replay(name)}
            />
            <ResultCard gameId={gameId} view={view} selectRun={selectRun} />
          </div>
        )}
        <aside className="gym-check-inspector" aria-label="검사 구성">
          <ConfigCard view={view} primary={statusLine.primary === 'open_editor'} onOpenEditor={() => void openEditor()} />
        </aside>
      </div>
    </main>
  )
}

/** Actions that exclude each other: one Godot window; one headless check (R, save check) per item. */
type Lane = 'window' | 'check' | 'editor'

// ───────────────────────── 판단 (선택) ─────────────────────────

interface JudgmentState {
  verdict: Verdict | null
  memo: string
  toggle: (verdict: Verdict) => void
  setMemo: (memo: string) => void
}

/** Local draft of the session judgment (so refetches never clobber typing); every change saves at once, in order. */
function useJudgment(gameId: string, item: string, session: PlaySessionView | null, refresh: () => void): JudgmentState {
  const key = session ? `${item}/${session.session}` : null
  const [draft, setDraft] = useState<{ key: string | null; verdict: Verdict | null; memo: string } | null>(null)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const current = draft && draft.key === key ? draft : { key, verdict: session?.judgment.verdict ?? null, memo: session?.judgment.memo ?? '' }

  const write = (verdict: Verdict | null, memo: string): void => {
    if (!session) return
    setDraft({ key, verdict, memo })
    const sessionId = session.session
    chain.current = chain.current
      .then(() => window.wb.setGymJudgment(gameId, item, sessionId, verdict, memo))
      .then(refresh, refresh)
  }

  return {
    verdict: current.verdict,
    memo: current.memo,
    toggle: (verdict) => write(current.verdict === verdict ? null : verdict, current.memo),
    setMemo: (memo) => write(current.verdict, memo)
  }
}

function JudgmentRow({ judgment, memoRef }: { judgment: JudgmentState; memoRef: RefObject<HTMLInputElement | null> }) {
  return (
    <div className="gym-block">
      <div className="gym-judge">
        <span className="caption">판단 (선택)</span>
        <div role="group" aria-label="판단" className="gym-judge-buttons">
          <Button keycap="G" pressed={judgment.verdict === 'good'} onClick={() => judgment.toggle('good')}>
            좋음
          </Button>
          <Button keycap="F" pressed={judgment.verdict === 'fix'} onClick={() => judgment.toggle('fix')}>
            수정 필요
          </Button>
        </div>
        <div className="gym-memo">
          <label htmlFor="gym-memo">
            <Keycap>M</Keycap>메모
          </label>
          <input
            id="gym-memo"
            ref={memoRef}
            type="text"
            className="input"
            value={judgment.memo}
            onChange={(e) => judgment.setMemo(e.target.value)}
            onKeyDown={blurOnEscape}
          />
        </div>
      </div>
      <p className="caption">입력하면 바로 저장합니다.</p>
    </div>
  )
}

// ───────────────────────── 입력 카드 ─────────────────────────

interface InputCardProps {
  gameId: string
  view: GymItemView
  saving: number | null
  onSave: (session: string, attempt: number) => void
  selectRun: (runId: string | null) => void
  refresh: () => void
  judgment: JudgmentState
  memoRef: RefObject<HTMLInputElement | null>
  onReplay: (inputName: string) => void
}

function InputCard({ gameId, view, saving, onSave, selectRun, refresh, judgment, memoRef, onReplay }: InputCardProps) {
  const { session, savedInputs } = view

  if (!view.usesInput) {
    return (
      <Card aria-label="입력">
        <h2 className="h-card">입력</h2>
        <p className="gym-muted">입력 없이 시작 배치에서 그대로 돌립니다.</p>
        {session && <div aria-hidden="true" className="divider" />}
        {session && <JudgmentRow judgment={judgment} memoRef={memoRef} />}
      </Card>
    )
  }

  const remove = async (name: string): Promise<void> => {
    await window.wb.gymDeleteInput(gameId, view.name, name)
    selectRun(null)
    refresh()
  }

  return (
    <Card aria-label="입력">
      <div className="gym-card-head">
        <h2 className="h-card">입력</h2>
        {savedInputs.length > 0 && <span className="caption">R은 저장한 입력을 모두 돌립니다.</span>}
      </div>

      <div className="gym-block">
        <div className="gym-count">
          <span className="eyebrow">저장한 입력</span>
          <Chip count={savedInputs.length} />
        </div>
        {savedInputs.length === 0 && <p className="gym-muted">아직 없습니다. 직접 해 본 시도를 저장하면 여기에 생깁니다.</p>}
        {savedInputs.map((row) => (
          <div key={row.name} className="gym-block">
            <div className="gym-input-row" aria-current={row.latestRunId !== null && row.latestRunId === view.result?.runId ? 'true' : undefined}>
              <button
                type="button"
                className="gym-input-select"
                disabled={row.latestRunId === null}
                onClick={() => selectRun(row.latestRunId)}
              >
                <span className="gym-input-name">{row.name}</span>
                <span className="caption">{row.meta}</span>
                {row.repro === 'reproduced' && (
                  <span className="caption gym-repro">
                    <Icon name="check" size={14} />
                    재현됨
                  </span>
                )}
                {row.reproBadge && <Badge {...row.reproBadge} />}
                {row.mapBadge && <Badge {...row.mapBadge} />}
                {row.result && (
                  <span className="badge-group">
                    <Badge {...row.result} />
                    {row.resultDetail && <span className="caption">{row.resultDetail}</span>}
                  </span>
                )}
              </button>
              <span className="gym-row-actions">
                <Button icon={<Icon name="rewind" />} onClick={() => onReplay(row.name)}>
                  다시 보기
                </Button>
                <Button variant="icon" aria-label={`${row.name} 지우기`} icon={<Icon name="trash" size={18} />} onClick={() => void remove(row.name)} />
              </span>
            </div>
            {row.note && <p className="caption">{row.note}</p>}
          </div>
        ))}
        {savedInputs.length > 0 && <p className="caption">다시 보기는 이 입력을 지금 코드로 Godot 창에서 재생합니다. 지우면 휴지통으로 옮깁니다.</p>}
      </div>

      <div aria-hidden="true" className="divider" />

      {!session && (
        <div className="gym-block">
          <div className="eyebrow">직접 해 본 시도</div>
          <p className="gym-muted">Godot 창에서 F5를 누를 때마다 시도 하나가 끝납니다. 창을 닫으면 시도가 여기에 나옵니다.</p>
        </div>
      )}
      {session && (
        <div className="gym-block">
          <div className="eyebrow">{session.title}</div>
          <table className="gym-table">
            <thead>
              <tr>
                <th scope="col" style={{ width: 72 }}>
                  시도
                </th>
                <th scope="col" style={{ width: 96 }}>
                  길이
                </th>
                {session.hasJudge && <th scope="col">판정</th>}
                <th scope="col">저장</th>
              </tr>
            </thead>
            <tbody>
              {session.attempts.map((a) => (
                <tr key={a.n}>
                  <td>{a.n}</td>
                  <td style={{ color: 'var(--pearl)' }}>{a.length}</td>
                  {session.hasJudge && (
                    <td>
                      {a.judgeBadge && <Badge {...a.judgeBadge} />}
                      {!a.judgeBadge && a.judgeText && <span className="caption">{a.judgeText}</span>}
                    </td>
                  )}
                  <td>
                    {a.savedAs && (
                      <span className="caption">
                        저장함 → <span className="mono">{a.savedAs}</span>
                      </span>
                    )}
                    {!a.savedAs && (
                      <Button
                        variant={a.primary ? 'primary' : 'ghost'}
                        aria-label={`시도 ${a.n} 저장`}
                        disabled={saving !== null}
                        onClick={() => onSave(session.session, a.n)}
                      >
                        저장
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {session && <div aria-hidden="true" className="divider" />}
      {session && <JudgmentRow judgment={judgment} memoRef={memoRef} />}
    </Card>
  )
}

// ───────────────────────── 결과 카드 ─────────────────────────

function ResultCard({ gameId, view, selectRun }: { gameId: string; view: GymItemView; selectRun: (runId: string | null) => void }) {
  const { result, running, history } = view
  const [log, setLog] = useState<{ runId: string; lines: string[] } | null>(null)
  const checking = running && running.activity !== 'play' && running.activity !== 'replay' ? running : null
  const logOpen = log !== null && log.runId === result?.runId

  const toggleLog = async (runId: string): Promise<void> => {
    if (logOpen) {
      setLog(null)
      return
    }
    setLog({ runId, lines: await window.wb.gymLog(gameId, view.name, runId) })
  }

  const emptyText = view.usesInput
    ? '시도를 저장하면 창 없이 2번 돌려 같은 결과가 나오는지 봅니다. 결과와 값 그래프가 여기에 나옵니다.'
    : '자동 확인 R을 누르면 결과와 값 그래프가 여기에 나옵니다.'

  return (
    <Card aria-label="결과">
      <div className="gym-card-head">
        <h2 className="h-card">결과</h2>
        {checking && (
          <span className="badge-group">
            <Badge text="확인 중" tier="notyet" />
            <span className="caption">{checking.label}</span>
          </span>
        )}
        {!checking && result && (
          <span className="caption">
            <RichText value={result.source} />
          </span>
        )}
      </div>

      {!result && view.hasJudge && <p className="gym-muted">{emptyText}</p>}
      {result && (
        <div className="gym-block">
          <div className="gym-line">
            <Badge {...result.badge} />
            {result.extraBadges.map((b) => (
              <Badge key={b.text} {...b} />
            ))}
            {result.judgeLabel && <span className="gym-sentence">{result.judgeLabel}</span>}
          </div>
          {result.reason.length > 0 && (
            <p className="gym-reason">
              <RichText value={result.reason} />
            </p>
          )}
          {result.stoppedNote && <p className="gym-reason">{result.stoppedNote}</p>}
          {result.hasLog && (
            <div>
              <Button aria-expanded={logOpen} onClick={() => void toggleLog(result.runId)}>
                로그 보기
              </Button>
            </div>
          )}
          {logOpen && log && <pre className="gym-log">{log.lines.join('\n')}</pre>}
        </div>
      )}
      {result?.graph && (
        <div className="gym-graph">
          <ValueGraph graph={result.graph} highlight={result.cited} label={`${view.name} ${result.runLabel}`} />
        </div>
      )}

      {(result || view.hasJudge) && <div aria-hidden="true" className="divider" />}

      <div className="gym-block">
        <div className="gym-count">
          <span className="eyebrow">기록</span>
          <Chip count={history.length} />
        </div>
        {history.length === 0 && <p className="gym-muted">아직 없습니다.</p>}
        {history.length > 0 && (
          <div className="gym-history">
            {history.map((row) => {
              const cells = (
                <>
                  <span className="gym-history-time">{row.time}</span>
                  <span className="gym-history-kind">{row.kindLabel}</span>
                  <span className="caption gym-history-detail">
                    <RichText value={row.detail} />
                  </span>
                  {row.badge && <Badge {...row.badge} />}
                </>
              )
              if (row.runId === null) {
                return (
                  <div key={row.id} className="gym-history-row">
                    {cells}
                  </div>
                )
              }
              const runId = row.runId
              return (
                <button
                  key={row.id}
                  type="button"
                  className="gym-history-row"
                  aria-current={runId === result?.runId ? 'true' : undefined}
                  onClick={() => selectRun(runId)}
                >
                  {cells}
                </button>
              )
            })}
          </div>
        )}
        {history.some((row) => row.runId !== null) && <p className="caption">확인한 줄을 누르면 그 실행의 그래프를 봅니다.</p>}
      </div>
    </Card>
  )
}

// ───────────────────────── 항목 구성 ─────────────────────────

function ConfigCard({ view, primary, onOpenEditor }: { view: GymItemView; primary: boolean; onOpenEditor: () => void }) {
  const { config } = view
  const [override, setOverride] = useState<boolean | null>(null)
  const expanded = override ?? config.expanded

  if (!expanded) {
    return (
      <button type="button" className="gym-config-collapsed" aria-expanded="false" onClick={() => setOverride(true)}>
        <Icon name="chevronRight" />
        <span style={{ flex: 'none', fontWeight: 500 }}>항목 구성</span>
        <span className="caption" style={{ flex: '1 1 auto', minWidth: 0 }}>
          <RichText value={config.summary} />
        </span>
      </button>
    )
  }

  return (
    <Card className="gym-config" aria-labelledby="gym-config-title">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div className="gym-card-head" style={{ alignItems: 'center', gap: 12 }}>
          <h2 id="gym-config-title" className="h-card">
            <button
              type="button"
              className="gym-config-toggle"
              aria-expanded="true"
              aria-controls="gym-config-body"
              onClick={() => setOverride(false)}
            >
              <Icon name="chevronDown" size={18} />
              항목 구성
            </button>
          </h2>
          <Button variant={primary ? 'primary' : 'ghost'} icon={<Icon name="external" />} onClick={onOpenEditor}>
            Godot 에디터에서 장면 열기
          </Button>
        </div>
        <p className="caption">이 내용은 Godot 에디터와 코딩 에이전트에서 고칩니다. 저장하면 여기에 바로 반영됩니다.</p>
      </div>
      <div id="gym-config-body">
        <table className="gym-config-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: 136 }}>
                구성
              </th>
              <th scope="col">내용</th>
              <th scope="col">상태</th>
            </tr>
          </thead>
          <tbody>
            {config.rows.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                <td>
                  {row.content.length > 0 && (
                    <div>
                      <RichText value={row.content} />
                    </div>
                  )}
                  {row.chips.length > 0 && (
                    <ul className="gym-chips">
                      {row.chips.map((chip) => (
                        <li key={chip}>
                          <ValueChip>{chip}</ValueChip>
                        </li>
                      ))}
                    </ul>
                  )}
                  {row.note && (
                    <div className="caption" style={{ marginTop: row.chips.length > 0 ? 6 : 4 }}>
                      <RichText value={row.note} />
                    </div>
                  )}
                </td>
                <td>
                  {row.status && <Badge {...row.status} />}
                  {!row.status && row.statusText && <span className="caption gym-status-text-plain">{row.statusText}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
