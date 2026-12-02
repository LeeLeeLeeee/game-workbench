import { useEffect, useState, type ReactNode } from 'react'
import type { GymPlayConnection, GymPlayConnectionAction } from '../../shared/gymPlayConnection'
import { errorText } from '../input'
import { Button } from '../ui'
import { PlayAddonUpdate, usePlayAddon } from './PlayAddonUpdate'
import './playConnection.css'

export function usePlayConnection(gameId: string, revision = 0) {
  const [loaded, setLoaded] = useState<{ gameId: string; connection?: GymPlayConnection; error?: string } | null>(null)
  useEffect(() => {
    let active = true
    let serial = 0
    const read = (): void => {
      const request = ++serial
      void window.wb.gymPlayConnection(gameId).then(
        (connection) => { if (active && serial === request) setLoaded({ gameId, connection }) },
        (error) => { if (active && serial === request) setLoaded({ gameId, error: errorText(error) }) }
      )
    }
    read()
    window.addEventListener('focus', read)
    const off = window.wb.onChanged((event) => {
      if (event.gameId === gameId && ['gym', 'settings'].includes(event.scope)) read()
    })
    return () => { active = false; off(); window.removeEventListener('focus', read) }
  }, [gameId, revision])
  return loaded?.gameId === gameId ? loaded : null
}

type ConnectionAction = GymPlayConnectionAction | 'editor'
export interface ConnectionStep { title: string; detail?: string | null; done?: boolean; pending?: string; complete: string }

/**
 * 게임과 연결's state and actions, shared by the side panel's steps (Logic-Scene) and 로직 검사's first screen
 * (Logic-Setup), whose 주 버튼 is the next step (`next`).
 */
export function useConnection(gameId: string) {
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [runtimeCopiedFor, setRuntimeCopiedFor] = useState<string>()
  const [notice, setNotice] = useState<{ action: ConnectionAction; message: string }>()
  const data = usePlayConnection(gameId, revision)
  const connection = data?.connection
  const act = async (action: ConnectionAction): Promise<void> => {
    setBusy(true)
    setNotice(undefined)
    try {
      const result = action === 'editor' ? await window.wb.openGodotEditor(gameId) : await window.wb.gymPlayConnect(gameId, action)
      if (!result.ok) setNotice({ action, message: result.message })
      else if (action !== 'open-guide') {
        if (action === 'install-runtime') setRuntimeCopiedFor(gameId)
        if (action === 'confirm-wiring') setRuntimeCopiedFor(undefined)
        setRevision((value) => value + 1)
      }
    } catch (error) { setNotice({ action, message: errorText(error) }) }
    finally { setBusy(false) }
  }
  const current = connection?.step
  const runtimeImport = runtimeCopiedFor === gameId && connection?.runtimeInstalled && !connection.wiringConfirmed
  const steps: ConnectionStep[] = [
    { title: '검사 애드온 넣기', detail: 'addons/gym', done: connection?.gymInstalled,
      pending: connection?.gymCopied ? '파일 넣음 · Gym 꺼짐' : undefined, complete: '파일 넣음 · Gym 켜짐' },
    { title: '실행 애드온 넣기', detail: 'addons/workbench_play', done: connection?.runtimeInstalled, complete: '넣음' },
    { title: '공격·피격·HP 잇기', detail: '게임 코드', done: connection?.wiringConfirmed, complete: '이었음' },
    { title: '내 게임 전투 장면 고르기', detail: connection?.scene, done: connection?.ready, complete: '연결됨' }
  ]
  const next: { label: string; action: ConnectionAction } | null = !connection || connection.ready ? null
    : current === 1 ? (connection.gymCopied ? { label: 'Godot 편집기 열기', action: 'editor' } : { label: '검사 애드온 넣기', action: 'install-gym' })
      : current === 2 ? { label: '실행 애드온 넣기', action: 'install-runtime' }
        : current === 3 && connection.runtimeInstalled ? { label: '공격·피격·HP를 이었음', action: 'confirm-wiring' }
          : current === 4 ? { label: '전투 장면 고르기', action: 'pick-scene' } : null
  const run = (action: ConnectionAction): void => void act(action)
  const recheck = (): void => setRevision((value) => value + 1)
  /** A step's own buttons (outlined; the screen's 주 버튼 is the next step): on the stage's rows and in the side panel. */
  const stepActions = (step: number): ReactNode => {
    if (!connection) return null
    if (step === 1 && current === 1) {
      return connection.gymCopied ? <>
        <Button variant="ghost" disabled={busy} onClick={() => run('editor')}>Godot 편집기 열기</Button>
        <Button disabled={busy} onClick={recheck}>다시 확인</Button>
      </> : <Button disabled={busy} onClick={() => run('install-gym')}>검사 애드온 넣기</Button>
    }
    if (step === 2 && current === 2) return <Button disabled={busy} onClick={() => run('install-runtime')}>실행 애드온 넣기</Button>
    if (step === 2 && runtimeImport) return <Button variant="ghost" disabled={busy} onClick={() => run('editor')}>Godot 편집기 열기</Button>
    if (step === 3 && connection.runtimeInstalled) return <>
      <Button variant="text" disabled={busy} onClick={() => run('open-guide')}>잇기 안내 보기 ›</Button>
      {current === 3 && <Button disabled={busy} onClick={() => run('confirm-wiring')}>공격·피격·HP를 이었음</Button>}
    </>
    if (step === 4 && (current === 4 || connection.ready)) return <Button variant={connection.ready ? 'text' : 'ghost'} disabled={busy}
      onClick={() => run('pick-scene')}>{connection.scene ? '전투 장면 다시 고르기' : '전투 장면 고르기'}</Button>
    return null
  }
  return { gameId, data, connection, busy, notice, current, steps, next, runtimeImport, done: steps.filter((step) => step.done).length, act: run, recheck, stepActions }
}
export type Connection = ReturnType<typeof useConnection>

function RuntimeImportNotice() {
  return <p role="status" className="caption gym-play-reason">Godot 편집기에서 이 게임을 열고 새 애드온과 소리 가져오기를 마치세요.</p>
}

/** The four steps as rows (Logic-Setup's stage): number, step, where, and its state word. */
export function ConnectionSteps({ conn }: { conn: Connection }) {
  const { connection, current, notice } = conn
  return <div className="logic-connect">
    {!conn.data && <p className="caption">연결 상태를 읽는 중</p>}
    {conn.data?.error && <p role="alert" className="caption">{conn.data.error}</p>}
    {connection && <ol aria-label="게임과 연결">{conn.steps.map((entry, index) => {
      const step = index + 1
      const pickProblem = step === 4 && notice?.action === 'pick-scene' ? notice.message : undefined
      const reason = pickProblem ?? (current === step ? connection.problem : undefined)
      return <li key={entry.title} aria-current={current === step ? 'step' : undefined}>
        <span className="logic-connect-n">{String(step).padStart(2, '0')}</span>
        <span className="logic-connect-title">{entry.title}</span>
        {entry.detail && <span className="caption">{entry.detail}</span>}
        <span className="logic-connect-gap" />
        <span>{entry.done ? entry.complete : entry.pending ?? (reason ? '막힘' : current === step ? '다음' : '아직')}</span>
        {/* Each step keeps its own button here too (V4b review P2: with no scene the 주 버튼 is 새 검사 장면). */}
        <span className="gym-play-actions">{conn.stepActions(step)}</span>
        {reason && <p role={pickProblem ? 'alert' : undefined} className="caption gym-play-reason logic-connect-reason">{reason}</p>}
        {step === 2 && conn.runtimeImport && <RuntimeImportNotice />}
        {step === 2 && <PlayAddonUpdate gameId={conn.gameId} outside />}
      </li>
    })}</ol>}
  </div>
}

/** 게임과 연결 folded in the side panel (Logic-Scene): N / 4 and the next step in its line, the steps with their buttons inside. */
export function PlayConnection({ gameId }: { gameId: string }) {
  const conn = useConnection(gameId)
  const { connection, notice, current } = conn
  const [addon] = usePlayAddon(gameId)
  const addonOld = Boolean(addon?.interrupted || (connection?.runtimeInstalled && addon && (addon.old.length > 0 || !addon.outsideFloor)))
  const [updated, setUpdated] = useState<{ gameId: string; note: string } | null>(null)
  return <><details className="gym-play-connection" open={!connection?.ready || addonOld}>
    <summary>게임과 연결<span className="caption"> · {connection?.ready ? '연결됨' : `${conn.done} / 4${conn.next ? ` · 다음: ${conn.next.label}` : ''}`}
      {addonOld && (addon?.interrupted ? ' · 애드온 바꾸기가 멈춤' : ' · 실행 애드온이 옛 판')}</span></summary>
    {!conn.data && <p className="caption">연결 상태를 읽는 중</p>}
    {conn.data?.error && <p role="alert" className="caption">{conn.data.error}</p>}
    {connection && <ol>
      {conn.steps.map((entry, index) => {
        const step = index + 1
        const pickProblem = step === 4 && notice?.action === 'pick-scene' ? notice.message : undefined
        const reason = pickProblem ?? (current === step ? connection.problem : undefined)
        return <li key={entry.title}>
          <div><strong>{String(step).padStart(2, '0')} · {entry.title}</strong>
            {entry.detail && <div className="caption">{entry.detail}</div>}
            {reason && <p role={pickProblem ? 'alert' : undefined} className="caption gym-play-reason">{reason}</p>}
            {step === 2 && conn.runtimeImport && <RuntimeImportNotice />}
            {step === 2 && <PlayAddonUpdate gameId={gameId} outside onUpdated={(note) => setUpdated({ gameId, note })} />}
          </div>
          <div className="gym-play-actions">
            <span className="caption">{entry.done ? entry.complete : entry.pending ?? (reason ? '막힘' : '아직')}</span>
            {conn.stepActions(step)}
          </div>
        </li>
      })}
    </ol>}
    {notice && notice.action !== 'pick-scene' && <p role="alert" className="gym-play-reason">{notice.message}</p>}
  </details>
    {updated?.gameId === gameId && <p role="status" className="caption gym-play-reason">{updated.note}</p>}
  </>
}
